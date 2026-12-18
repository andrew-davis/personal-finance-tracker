import { and, eq, gte, lte } from "drizzle-orm";
import { ensureBusinessCategories } from "@/lib/book/business-categories";
import { ensureDefaultCategories } from "@/lib/categories/ensure";
import { addDays, daysBetween, localStamp } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import {
  accounts,
  balanceSnapshots,
  categories,
  imports,
  transactions,
} from "@/lib/db/schema";
import { loadAliases, resolveMerchant } from "@/lib/normalize/aliases";
import { loadCities } from "@/lib/normalize/cities";
import { postProcessImport } from "./commit";
import { dedupeHash, fileHash, normalizeForHash } from "./dedupe";

/**
 * Import of a Wave "Account Transactions" report (the full ledger as CSV).
 *
 * The report lists each real bank or card row twice, once under the bank
 * account and once under the Wave account it was filed in (Computer –
 * Software, Sales, Transfer Clearing and so on). Joining the two gives every
 * bank row its category exactly, with no guessing. Only the bank rows are
 * imported; Wave's own bookkeeping entries (invoices, receivables, sales
 * tax) are not money that moved at the bank.
 */

export type WaveBankRow = {
  /** Section title in the report, e.g. "Studio Checking (1111)". */
  section: string;
  date: string;
  description: string;
  /** Statement convention: money in is positive, spending is negative. */
  amountCents: number;
  /** The Wave account the row was filed under, or null if no entry matched. */
  counterAccount: string | null;
  /** Balance after the row as Wave shows it (cards: what is owed). */
  balanceCents: number | null;
};

function money(s: string): number | null {
  const t = s.replace(/[$,\s]/g, "");
  if (!t) return null;
  const neg = t.startsWith("-") || (t.startsWith("(") && t.endsWith(")"));
  const n = Number(t.replace(/[-()]/g, ""));
  if (!Number.isFinite(n)) return null;
  return (neg ? -1 : 1) * Math.round(n * 100);
}

/** Minimal RFC 4180 reader: quoted fields, doubled quotes, CRLF. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** A section whose title looks like "Name (1234)" is a bank or card account. */
export const isBankSection = (title: string): boolean =>
  /\(\d{4}\)\s*$/.test(title);

type Entry = {
  section: string;
  date: string;
  description: string;
  /** Debit minus credit, as printed. */
  net: number;
  balanceCents: number | null;
};

export function parseWaveLedger(text: string): {
  rows: WaveBankRow[];
  /** Bank sections found, in file order. */
  sections: string[];
} {
  const grid = parseCsv(text);
  const entries: Entry[] = [];
  let section: string | null = null;
  let header = false;
  for (const r of grid) {
    if (r.length >= 6 && r[0] === "ACCOUNT NUMBER") {
      header = true;
      continue;
    }
    if (!header || r.length < 6) continue;
    if (r[0] === "" && r[1] && !r[2] && !r[3] && !r[4]) {
      section = r[1].trim();
      continue;
    }
    if (!section || !/^\d{4}-\d{2}-\d{2}$/.test(r[1])) continue;
    entries.push({
      section,
      date: r[1],
      description: r[2].trim(),
      net: (money(r[3]) ?? 0) - (money(r[4]) ?? 0),
      balanceCents: money(r[5]),
    });
  }
  // Index every non-bank entry by what it would have to look like to be the
  // other half of a bank row: same day, same text, same size, opposite sign.
  const other = new Map<string, string[]>();
  for (const e of entries.filter((e) => !isBankSection(e.section))) {
    const k = `${e.date}|${e.description}|${Math.abs(e.net)}`;
    other.set(k, [...(other.get(k) ?? []), e.section]);
  }
  const sections: string[] = [];
  const rows: WaveBankRow[] = [];
  for (const e of entries) {
    if (!isBankSection(e.section)) continue;
    if (!sections.includes(e.section)) sections.push(e.section);
    const k = `${e.date}|${e.description}|${Math.abs(e.net)}`;
    const pool = other.get(k);
    const counterAccount = pool?.shift() ?? null;
    rows.push({
      section: e.section,
      date: e.date,
      description: e.description,
      amountCents: e.net,
      counterAccount,
      balanceCents: e.balanceCents,
    });
  }
  return { rows, sections };
}

/** Wave's junk suffix on bank text: "~ Future Amount: 18.8 ~ Tran: ACHDW". */
export function cleanDescription(d: string): string {
  return d.replace(/\s*~.*$/, "").trim() || d.trim();
}

const CARD_PAYMENT =
  /payment\s*[-–]?\s*thank\s*you|automatic payment|chase credit crd|created transfer|autopay/i;

/** Seed key of the business category a Wave row belongs in, or null to leave it for review. */
export function waveCategory(row: WaveBankRow): string | null {
  const d = row.description;
  // Card payments are two halves of one transfer; the app pairs them itself.
  if (CARD_PAYMENT.test(d)) return null;
  const counter = (row.counterAccount ?? "").replace(/[–—]/g, "-").trim();
  switch (counter) {
    case "Computer - Software":
      return "biz/tech/software-saas";
    case "Computer - Internet":
    case "Telephone - Wireless":
      return "biz/utilities/phone-internet";
    case "Computer - Hardware":
      return "biz/office/supplies-small-equipment";
    case "Office Supplies":
    case "Postage & Delivery":
      return "biz/office/office-expense";
    case "Advertising":
      return "biz/marketing/advertising-marketing";
    case "Accounting Fees":
      return "biz/admin/legal-professional";
    case "Professional Fees":
      return /city of|county of|license|permit/i.test(d)
        ? "biz/admin/taxes-licenses"
        : "biz/admin/legal-professional";
    case "Credit card fee":
      return "biz/admin/bank-fees";
    case "Freelancer - design":
      return "biz/people/subcontractors-freelancers";
    case "Merchant Account Fees":
      return "biz/marketing/payment-processing-fees";
    case "Interest":
      return "biz/income/other-business-income";
    case "Sales":
    case "Consolidated Customer Credits":
      return "biz/income/retainers-recurring";
    case "Owner Investment / Drawings":
      return row.amountCents >= 0
        ? "biz/owner/owner-contribution"
        : "biz/owner/owner-draw";
    case "Transfer Clearing":
      // Payouts from Wave's payment processor: every sale behind them is a subscription.
      return /wave/i.test(d) ? "biz/income/retainers-recurring" : null;
    default:
      return null;
  }
}

export type WaveImportOptions = {
  /** Map each bank section title to an app account id. */
  accountIds: Record<string, number>;
  filename: string;
};

export type WaveImportResult = {
  rowsInFile: number;
  imported: number;
  /** Rows already in the book (matched by amount and date), not imported again. */
  alreadyThere: number;
  /** Existing rows that had no category and were given Wave's. */
  categorizedExisting: number;
  uncategorized: number;
  perAccount: Record<string, number>;
};

/**
 * Write Wave's bank rows into a business book. Rows already in the book
 * (typically from SimpleFIN) are matched by amount and date within three days
 * and left alone, apart from filling in a missing category. New rows arrive
 * reviewed, so a re-run of rules never overwrites Wave's categories.
 */
export function importWaveLedger(
  db: Db,
  text: string,
  opts: WaveImportOptions,
): WaveImportResult {
  const fh = fileHash(text);
  if (
    db
      .select({ id: imports.id })
      .from(imports)
      .where(eq(imports.fileHash, fh))
      .get()
  )
    throw new Error("already-imported");
  const { rows } = parseWaveLedger(text);
  ensureDefaultCategories(db);
  ensureBusinessCategories(db);
  const catId = new Map(
    db
      .select({ id: categories.id, key: categories.seedKey })
      .from(categories)
      .all()
      .filter((c) => c.key !== null)
      .map((c) => [c.key as string, c.id]),
  );
  const aliases = loadAliases(db);
  const cities = loadCities(
    db,
    rows.map((r) => r.description),
  );
  const result: WaveImportResult = {
    rowsInFile: rows.length,
    imported: 0,
    alreadyThere: 0,
    categorizedExisting: 0,
    uncategorized: 0,
    perAccount: {},
  };

  return db.transaction((tx) => {
    const t = tx as unknown as Db;
    const freshIds: number[] = [];
    /** Owner money Wave filed as such; transfer detection must not turn it into a plain transfer. */
    const ownerRows = new Map<number, number>();
    let hashStored = false;
    for (const [section, accountId] of Object.entries(opts.accountIds)) {
      const mine = rows.filter((r) => r.section === section);
      if (mine.length === 0) continue;
      const [imp] = t
        .insert(imports)
        .values({
          accountId,
          filename: opts.filename,
          // One import row per account; the file hash is only stored on the
          // first so the whole file can't be imported twice.
          fileHash: hashStored ? `${fh}:${accountId}` : fh,
          rowCount: mine.length,
          newCount: 0,
          dupCount: 0,
          importedAt: localStamp(),
        })
        .returning({ id: imports.id })
        .all();
      hashStored = true;

      const first = mine.reduce(
        (m, r) => (r.date < m ? r.date : m),
        mine[0].date,
      );
      const last = mine.reduce(
        (m, r) => (r.date > m ? r.date : m),
        mine[0].date,
      );
      const existing = t
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.accountId, accountId),
            gte(transactions.date, addDays(first, -3)),
            lte(transactions.date, addDays(last, 3)),
          ),
        )
        .all();
      const taken = new Set<number>();
      const occurrences = new Map<string, number>();
      let imported = 0;
      let already = 0;

      for (const r of mine) {
        const match = existing.find(
          (e) =>
            !taken.has(e.id) &&
            e.amountCents === r.amountCents &&
            Math.abs(daysBetween(e.date, r.date)) <= 3,
        );
        const key = waveCategory(r);
        const categoryId = key ? (catId.get(key) ?? null) : null;
        if (match) {
          taken.add(match.id);
          already++;
          if (match.categoryId === null && !match.isTransfer && categoryId) {
            t.update(transactions)
              .set({ categoryId, reviewed: true })
              .where(eq(transactions.id, match.id))
              .run();
            result.categorizedExisting++;
          }
          continue;
        }
        const raw = cleanDescription(r.description);
        const occKey = `${r.date}|${r.amountCents}|${normalizeForHash(raw)}`;
        const occ = occurrences.get(occKey) ?? 0;
        occurrences.set(occKey, occ + 1);
        const [row] = t
          .insert(transactions)
          .values({
            accountId,
            importId: imp.id,
            date: r.date,
            amountCents: r.amountCents,
            rawDescription: raw,
            merchant: resolveMerchant(raw, aliases, cities),
            categoryId,
            // Categorized by Wave: keep it. Others stay open for Review.
            reviewed: categoryId !== null,
            dedupeHash: dedupeHash(
              accountId,
              { date: r.date, amountCents: r.amountCents, rawDescription: raw },
              occ,
            ),
          })
          .returning({ id: transactions.id })
          .all();
        freshIds.push(row.id);
        if (key?.startsWith("biz/owner/") && categoryId !== null)
          ownerRows.set(row.id, categoryId);
        imported++;
        if (categoryId === null) result.uncategorized++;
      }
      t.update(imports)
        .set({ newCount: imported, dupCount: already })
        .where(eq(imports.id, imp.id))
        .run();
      result.imported += imported;
      result.alreadyThere += already;
      result.perAccount[section] = imported;

      // Wave's running balance on each day's last row, kept only where the
      // bank hasn't reported a balance for that day itself.
      const lastOfDay = new Map<string, number>();
      for (const r of mine)
        if (r.balanceCents !== null) lastOfDay.set(r.date, r.balanceCents);
      for (const [date, balanceCents] of lastOfDay)
        t.insert(balanceSnapshots)
          .values({ accountId, date, balanceCents })
          .onConflictDoNothing()
          .run();
    }
    // Pair card payments with the checking side and refresh recurring.
    postProcessImport(t, freshIds);
    for (const [id, categoryId] of ownerRows)
      t.update(transactions)
        .set({ categoryId, isTransfer: false, reviewed: true })
        .where(eq(transactions.id, id))
        .run();
    return result;
  });
}

/** Which app account a Wave section belongs to, by the last four digits in its title. */
export function matchAccounts(
  sections: string[],
  apps: { id: number; name: string; institution: string | null }[],
): { matched: Record<string, number>; unmatched: string[] } {
  const matched: Record<string, number> = {};
  const unmatched: string[] = [];
  for (const s of sections) {
    const last4 = /\((\d{4})\)\s*$/.exec(s)?.[1];
    const hits = apps.filter((a) =>
      last4 ? `${a.name} ${a.institution ?? ""}`.includes(last4) : false,
    );
    if (hits.length === 1) matched[s] = hits[0].id;
    else unmatched.push(s);
  }
  return { matched, unmatched };
}

/** Accounts of this book, for listing when a match fails. */
export function listAppAccounts(db: Db) {
  return db
    .select({
      id: accounts.id,
      name: accounts.name,
      institution: accounts.institution,
      type: accounts.type,
    })
    .from(accounts)
    .all();
}
