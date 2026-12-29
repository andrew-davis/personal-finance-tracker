import { and, eq, isNotNull } from "drizzle-orm";
import { addDays, daysBetween, localStamp } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { accounts, imports, transactions } from "@/lib/db/schema";
import { loadAliases, resolveMerchant } from "@/lib/normalize/aliases";
import { loadCities } from "@/lib/normalize/cities";
import { postProcessImport } from "./commit";
import { dedupeHash, fileHash, normalizeForHash } from "./dedupe";
import { buildPreview } from "./preview";
import { headerSignature } from "./profiles";
import type { BankProfile, ParsedRow } from "./types";

/**
 * Import of older bank CSVs behind a SimpleFIN connection.
 *
 * SimpleFIN only reaches back about 90 days, and a bank's own export overlaps
 * those days. The Import page would add most of the overlap a second time,
 * because it dates card rows by purchase while SimpleFIN dates them by
 * posting. Here every row is dated by posting, and only rows older than the
 * account's first SimpleFIN transaction are imported.
 */

const profile = (
  name: string,
  headers: string[],
  cols: Pick<
    BankProfile,
    "dateCol" | "descCol" | "amountCol" | "dateFormat" | "signConvention"
  >,
): BankProfile => ({
  name,
  headerSignature: headerSignature(headers),
  debitCol: null,
  creditCol: null,
  balanceCol: null,
  skipRows: 0,
  builtin: true,
  ...cols,
});

/** Formats this import reads, always by posting date where there are two. */
export const HISTORY_PROFILES: BankProfile[] = [
  profile(
    "Chase card",
    [
      "Transaction Date",
      "Post Date",
      "Description",
      "Category",
      "Type",
      "Amount",
      "Memo",
    ],
    {
      dateCol: "Post Date",
      descCol: "Description",
      amountCol: "Amount",
      dateFormat: "MDY",
      signConvention: "outflow_negative",
    },
  ),
  profile("Ally", ["Date", "Time", "Amount", "Type", "Description"], {
    dateCol: "Date",
    descCol: "Description",
    amountCol: "Amount",
    dateFormat: "YMD",
    signConvention: "outflow_negative",
  }),
  profile(
    "Target card",
    [
      "Transaction Date",
      "Posting Date",
      "Ref#",
      "Amount",
      "Description",
      "Last 4 of Card/Account",
      "Transaction Type",
    ],
    {
      dateCol: "Posting Date",
      descCol: "Description",
      amountCol: "Amount",
      dateFormat: "YMD",
      signConvention: "outflow_positive",
    },
  ),
];

/** How far apart a file and SimpleFIN may date the same transaction. */
const MATCH_DAYS = 3;
/** Share of the overlapping rows that must agree before a file is matched to an account. */
const MIN_AGREEMENT = 0.8;
/** Fewer matching rows than this is not enough to recognize an account. */
const MIN_MATCHES = 5;

type SyncedRow = { date: string; amountCents: number };
export type SyncedAccount = {
  id: number;
  name: string;
  /** Dates of the first and last SimpleFIN transaction. */
  first: string;
  last: string;
  rows: SyncedRow[];
};

/** Accounts of this book that have SimpleFIN transactions. */
export function syncedAccounts(db: Db): SyncedAccount[] {
  const out: SyncedAccount[] = [];
  for (const a of db.select().from(accounts).all()) {
    const rows = db
      .select({
        date: transactions.date,
        amountCents: transactions.amountCents,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.accountId, a.id),
          isNotNull(transactions.externalId),
        ),
      )
      .all()
      .sort((x, y) => x.date.localeCompare(y.date));
    if (rows.length)
      out.push({
        id: a.id,
        name: a.name,
        first: rows[0].date,
        last: rows[rows.length - 1].date,
        rows,
      });
  }
  return out;
}

/**
 * Pair file rows with SimpleFIN rows one to one, by amount and nearest date.
 * Returns the indexes of the file rows that have a partner.
 */
export function matchSynced(
  rows: Pick<ParsedRow, "date" | "amountCents">[],
  synced: SyncedRow[],
): Set<number> {
  const byAmount = new Map<number, { date: string; taken: boolean }[]>();
  for (const s of synced) {
    const list = byAmount.get(s.amountCents) ?? [];
    list.push({ date: s.date, taken: false });
    byAmount.set(s.amountCents, list);
  }
  const matched = new Set<number>();
  // Closest dates settle first, so a repeat charge can't take its neighbour's
  // partner.
  for (let dist = 0; dist <= MATCH_DAYS; dist++)
    rows.forEach((r, i) => {
      if (matched.has(i)) return;
      const hit = byAmount
        .get(r.amountCents)
        ?.find(
          (s) => !s.taken && Math.abs(daysBetween(s.date, r.date)) === dist,
        );
      if (!hit) return;
      hit.taken = true;
      matched.add(i);
    });
  return matched;
}

export type HistoryFile = { filename: string; text: string };

export type FilePlan = HistoryFile & {
  account: SyncedAccount;
  /** Rows to import: from the start date up to the first SimpleFIN one. */
  rows: ParsedRow[];
  beforeStart: number;
  /** Rows SimpleFIN already brought in. */
  alreadySynced: number;
  /** Rows inside SimpleFIN's dates that it does not have. Reported, not imported. */
  notInSync: ParsedRow[];
  /** Rows newer than the last sync. */
  afterSync: number;
};
export type SkippedFile = { filename: string; reason: string };

/**
 * The account whose SimpleFIN rows agree with the file's, if one clearly does.
 * A file that ends before SimpleFIN starts (last year's export) has nothing to
 * compare, so it goes by the last four digits in its name.
 */
function recognize(
  filename: string,
  rows: ParsedRow[],
  synced: SyncedAccount[],
): SyncedAccount | null {
  const hits = synced.filter((a) => {
    const overlap = rows.filter((r) => r.date >= a.first && r.date <= a.last);
    const n = matchSynced(overlap, a.rows).size;
    return n >= MIN_MATCHES && n / overlap.length >= MIN_AGREEMENT;
  });
  if (hits.length) return hits.length === 1 ? hits[0] : null;
  const digits: string[] = filename.match(/(?<!\d)\d{4}(?!\d)/g) ?? [];
  const named = synced.filter((a) =>
    digits.some((d) => a.name.includes(`(${d})`)),
  );
  if (named.length !== 1) return null;
  return rows.some((r) => r.date >= named[0].first) ? null : named[0];
}

/**
 * Work out what each file would add. `accountFor` names the account of a file
 * by hand; otherwise the file is recognized from its own contents and name.
 */
export function planHistory(
  db: Db,
  files: HistoryFile[],
  opts: { from: string; accountFor?: Record<string, number> },
): { plans: FilePlan[]; skipped: SkippedFile[] } {
  const synced = syncedAccounts(db);
  const plans: FilePlan[] = [];
  const skipped: SkippedFile[] = [];
  for (const f of files) {
    const skip = (reason: string) =>
      skipped.push({ filename: f.filename, reason });
    const preview = buildPreview(f.filename, f.text, HISTORY_PROFILES);
    if (!preview.detectedProfile) {
      skip("not a format this import reads");
      continue;
    }
    // A row that can't be read would leave a silent hole in the history.
    if (preview.errors.length) {
      const e = preview.errors[0];
      skip(
        `${preview.errors.length} unreadable rows, first at row ${e.rowIndex + 2}: ${e.reason}`,
      );
      continue;
    }
    const wanted = opts.accountFor?.[f.filename];
    const account =
      wanted === undefined
        ? recognize(f.filename, preview.rows, synced)
        : (synced.find((a) => a.id === wanted) ?? null);
    if (!account) {
      skip(
        wanted === undefined
          ? "does not match any SimpleFIN account in this book"
          : `account ${wanted} has no SimpleFIN transactions in this book`,
      );
      continue;
    }
    const plan: FilePlan = {
      ...f,
      account,
      rows: [],
      beforeStart: 0,
      alreadySynced: 0,
      notInSync: [],
      afterSync: 0,
    };
    // Rows a few days before the cutoff are matched too: a transaction the
    // file dates just before it may be SimpleFIN's first one.
    const near = preview.rows.filter(
      (r) => r.date >= addDays(account.first, -MATCH_DAYS),
    );
    const matched = matchSynced(near, account.rows);
    const inSync = new Set(near.filter((_, i) => matched.has(i)));
    for (const r of preview.rows) {
      if (inSync.has(r)) plan.alreadySynced++;
      else if (r.date < opts.from) plan.beforeStart++;
      else if (r.date < account.first) plan.rows.push(r);
      else if (r.date <= account.last) plan.notInSync.push(r);
      else plan.afterSync++;
    }
    plans.push(plan);
  }
  return { plans, skipped };
}

export type HistoryResult = {
  files: { filename: string; imported: number; alreadyThere: number }[];
  imported: number;
  /** Of the imported rows, after transfer pairing and rules. */
  transfers: number;
  categorized: number;
  uncategorized: number;
};

class DryRun extends Error {
  constructor(readonly result: HistoryResult) {
    super("dry-run");
  }
}

/**
 * Write the planned rows, all files or none. Running it again adds nothing
 * new. With `dryRun` everything is done, counted, and rolled back.
 */
export function importHistory(
  db: Db,
  plans: FilePlan[],
  opts: { from: string; dryRun?: boolean },
): HistoryResult {
  const run = () =>
    db.transaction((tx) => {
      const t = tx as unknown as Db;
      const aliases = loadAliases(t);
      const cities = loadCities(
        t,
        plans.flatMap((p) => p.rows.map((r) => r.rawDescription)),
      );
      const known = new Set(
        t
          .select({ h: transactions.dedupeHash })
          .from(transactions)
          .all()
          .map((x) => x.h),
      );
      const freshIds: number[] = [];
      const files: HistoryResult["files"] = [];
      for (const p of plans) {
        // Counted per file, so a row that two exports both hold gets the same
        // hash from each and is kept once.
        const occurrences = new Map<string, number>();
        const fresh: { row: ParsedRow; hash: string }[] = [];
        for (const row of p.rows) {
          const key = `${row.date}|${row.amountCents}|${normalizeForHash(row.rawDescription)}`;
          const k = occurrences.get(key) ?? 0;
          occurrences.set(key, k + 1);
          const hash = dedupeHash(p.account.id, row, k);
          if (known.has(hash)) continue;
          known.add(hash);
          fresh.push({ row, hash });
        }
        files.push({
          filename: p.filename,
          imported: fresh.length,
          alreadyThere: p.rows.length - fresh.length,
        });
        if (fresh.length === 0) continue;
        const importedAt = localStamp();
        const [imp] = t
          .insert(imports)
          .values({
            accountId: p.account.id,
            filename: p.filename,
            // Not the plain file hash: the same file may be imported again
            // with an earlier start date to add more of it.
            fileHash: fileHash(
              `history|${opts.from}|${p.account.first}|${importedAt}|${p.text}`,
            ),
            rowCount: p.rows.length,
            newCount: fresh.length,
            dupCount: p.rows.length - fresh.length,
            importedAt,
          })
          .returning({ id: imports.id })
          .all();
        for (const { row, hash } of fresh) {
          const [ins] = t
            .insert(transactions)
            .values({
              accountId: p.account.id,
              importId: imp.id,
              date: row.date,
              amountCents: row.amountCents,
              rawDescription: row.rawDescription,
              merchant: resolveMerchant(row.rawDescription, aliases, cities),
              dedupeHash: hash,
            })
            .returning({ id: transactions.id })
            .all();
          freshIds.push(ins.id);
        }
      }
      if (freshIds.length) postProcessImport(t, freshIds);

      const mine = new Set(freshIds);
      const after = t
        .select({
          id: transactions.id,
          isTransfer: transactions.isTransfer,
          categoryId: transactions.categoryId,
        })
        .from(transactions)
        .all()
        .filter((r) => mine.has(r.id));
      const transfers = after.filter((r) => r.isTransfer).length;
      const uncategorized = after.filter(
        (r) => !r.isTransfer && r.categoryId === null,
      ).length;
      const result: HistoryResult = {
        files,
        imported: freshIds.length,
        transfers,
        categorized: freshIds.length - transfers - uncategorized,
        uncategorized,
      };
      if (opts.dryRun) throw new DryRun(result);
      return result;
    });
  try {
    return run();
  } catch (e) {
    if (e instanceof DryRun) return e.result;
    throw e;
  }
}
