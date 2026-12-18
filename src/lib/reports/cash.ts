import { and, eq, gt, lte } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Db } from "@/lib/db/client";
import {
  accounts,
  balanceSnapshots,
  categories,
  transactions,
  transferPairs,
} from "@/lib/db/schema";
import { LIABILITY_TYPES } from "@/lib/networth/types";
import type { Range } from "./periods";

/** Accounts whose balance is cash on hand. */
export const CASH_TYPES = new Set(["checking", "savings", "cash"]);

export type AccountRow = {
  id: number;
  name: string;
  type: string;
  isLiability: boolean;
};

export function listAccounts(db: Db): AccountRow[] {
  return db
    .select({ id: accounts.id, name: accounts.name, type: accounts.type })
    .from(accounts)
    .orderBy(accounts.name)
    .all()
    .map((a) => ({ ...a, isLiability: LIABILITY_TYPES.has(a.type) }));
}

function sumBetween(
  db: Db,
  accountId: number,
  after: string | null,
  upTo: string,
): number {
  const row = db
    .select({ s: transactions.amountCents })
    .from(transactions)
    .where(
      and(
        eq(transactions.accountId, accountId),
        after === null ? undefined : gt(transactions.date, after),
        lte(transactions.date, upTo),
      ),
    )
    .all();
  return row.reduce((s, r) => s + r.s, 0);
}

export type BalanceAt = {
  /** Asset: money held. Liability: money owed (positive). */
  cents: number;
  /** False when no bank balance was ever recorded, so the figure only sums transactions. */
  anchored: boolean;
};

/**
 * An account's balance at the end of `date`, walked from the bank balance
 * recorded closest to it (on or before, else the earliest after) through the
 * transactions in between. Liabilities are stored as what is owed, so a
 * charge (negative amount) raises them.
 */
export function balanceAt(db: Db, a: AccountRow, date: string): BalanceAt {
  const sign = a.isLiability ? -1 : 1;
  const snaps = db
    .select({
      date: balanceSnapshots.date,
      cents: balanceSnapshots.balanceCents,
    })
    .from(balanceSnapshots)
    .where(eq(balanceSnapshots.accountId, a.id))
    .all()
    .sort((x, y) => x.date.localeCompare(y.date));
  if (snaps.length === 0)
    return { cents: sign * sumBetween(db, a.id, null, date), anchored: false };
  const before = snaps.filter((s) => s.date <= date).at(-1);
  if (before)
    return {
      cents: before.cents + sign * sumBetween(db, a.id, before.date, date),
      anchored: true,
    };
  const after = snaps[0];
  return {
    cents: after.cents - sign * sumBetween(db, a.id, date, after.date),
    anchored: true,
  };
}

/** The day before an ISO date. */
export function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export type CashSection = "operating" | "investing" | "financing";

export const CASH_ROW_LABEL = {
  customers: "Money from customers",
  expenses: "Business expenses paid",
  cardPayments: "Credit card payments",
  salesTax: "Sales tax",
  uncategorized: "Not yet categorized",
  equipment: "Equipment & asset purchases",
  contributions: "Owner contributions",
  draws: "Owner draws",
  estimatedTax: "Estimated tax payments",
  loans: "Loans",
  otherTransfers: "Transfers to accounts outside this book",
} as const;
export type CashRowKey = keyof typeof CASH_ROW_LABEL;

const SECTION_OF: Record<CashRowKey, CashSection> = {
  customers: "operating",
  expenses: "operating",
  cardPayments: "operating",
  salesTax: "operating",
  uncategorized: "operating",
  equipment: "investing",
  contributions: "financing",
  draws: "financing",
  estimatedTax: "financing",
  loans: "financing",
  otherTransfers: "financing",
};

const OWNER_ROW: Record<string, CashRowKey> = {
  "biz/owner/owner-contribution": "contributions",
  "biz/owner/owner-draw": "draws",
  "biz/owner/sales-tax-collected": "salesTax",
  "biz/owner/sales-tax-paid": "salesTax",
  "biz/owner/loan-proceeds": "loans",
  "biz/owner/loan-principal-payments": "loans",
  "biz/owner/equipment-asset-purchases": "equipment",
  "biz/owner/estimated-tax-payments": "estimatedTax",
};

export type CashRow = { key: CashRowKey; label: string; cents: number };
export type CashFlow = {
  startCents: number;
  endCents: number;
  inCents: number;
  outCents: number;
  sections: Record<CashSection, { rows: CashRow[]; cents: number }>;
  accounts: { name: string; start: number; end: number; anchored: boolean }[];
};

/**
 * Where the cash went: every movement in a cash account during the range,
 * sorted into operating, investing and financing. Moves between two cash
 * accounts of this book cancel out and are left out; a payment to a credit
 * card of this book counts as spending, because that is when the card's
 * charges leave the bank.
 */
export function cashFlow(db: Db, range: Range): CashFlow {
  const all = listAccounts(db);
  const cash = all.filter((a) => CASH_TYPES.has(a.type));
  const cashIds = new Set(cash.map((a) => a.id));
  const typeOf = new Map(all.map((a) => [a.id, a.type]));

  // Each transaction's transfer partner, either side of the pair.
  const partner = new Map<number, number>();
  for (const p of db.select().from(transferPairs).all()) {
    partner.set(p.fromTxnId, p.toTxnId);
    partner.set(p.toTxnId, p.fromTxnId);
  }
  const accountOfTxn = new Map(
    db
      .select({ id: transactions.id, accountId: transactions.accountId })
      .from(transactions)
      .all()
      .map((t) => [t.id, t.accountId]),
  );

  const parent = alias(categories, "parent");
  const rows = db
    .select({
      id: transactions.id,
      accountId: transactions.accountId,
      amountCents: transactions.amountCents,
      isTransfer: transactions.isTransfer,
      seedKey: categories.seedKey,
      kind: categories.kind,
      parentKind: parent.kind,
    })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(parent, eq(parent.id, categories.parentId))
    .where(
      and(
        gt(transactions.date, dayBefore(range.from)),
        lte(transactions.date, range.to),
      ),
    )
    .all()
    .filter((r) => cashIds.has(r.accountId));

  const totals = new Map<CashRowKey, number>();
  let inCents = 0;
  let outCents = 0;
  for (const r of rows) {
    let key: CashRowKey | null;
    const other = partner.get(r.id);
    const otherAccount =
      other === undefined ? undefined : accountOfTxn.get(other);
    if (r.isTransfer) {
      if (otherAccount !== undefined && cashIds.has(otherAccount)) key = null;
      else if (
        otherAccount !== undefined &&
        LIABILITY_TYPES.has(typeOf.get(otherAccount) ?? "")
      )
        key = "cardPayments";
      else if (r.seedKey && OWNER_ROW[r.seedKey]) key = OWNER_ROW[r.seedKey];
      else key = "otherTransfers";
    } else if (r.seedKey && OWNER_ROW[r.seedKey]) {
      key = OWNER_ROW[r.seedKey];
    } else if (r.kind === null) {
      key = "uncategorized";
    } else {
      const kind = r.parentKind ?? r.kind;
      if (kind === "income") key = "customers";
      else if (kind === "expense") key = "expenses";
      else if (kind === "system") key = "uncategorized";
      else key = "otherTransfers";
    }
    if (key === null) continue;
    totals.set(key, (totals.get(key) ?? 0) + r.amountCents);
    if (r.amountCents > 0) inCents += r.amountCents;
    else outCents -= r.amountCents;
  }

  const sections: CashFlow["sections"] = {
    operating: { rows: [], cents: 0 },
    investing: { rows: [], cents: 0 },
    financing: { rows: [], cents: 0 },
  };
  for (const key of Object.keys(CASH_ROW_LABEL) as CashRowKey[]) {
    const cents = totals.get(key);
    if (cents === undefined) continue;
    const s = sections[SECTION_OF[key]];
    s.rows.push({ key, label: CASH_ROW_LABEL[key], cents });
    s.cents += cents;
  }

  const startDay = dayBefore(range.from);
  const perAccount = cash.map((a) => {
    const start = balanceAt(db, a, startDay);
    const end = balanceAt(db, a, range.to);
    return {
      name: a.name,
      start: start.cents,
      end: end.cents,
      anchored: start.anchored && end.anchored,
    };
  });
  return {
    startCents: perAccount.reduce((s, a) => s + a.start, 0),
    endCents: perAccount.reduce((s, a) => s + a.end, 0),
    inCents,
    outCents,
    sections,
    accounts: perAccount,
  };
}

export type BalanceSummary = {
  date: string;
  assets: { name: string; cents: number; anchored: boolean }[];
  liabilities: { name: string; cents: number; anchored: boolean }[];
  assetsCents: number;
  liabilitiesCents: number;
  equity: { label: string; cents: number }[];
  equityCents: number;
};

function sumBySeedKeys(db: Db, keys: string[], upTo: string): number {
  return db
    .select({ a: transactions.amountCents, k: categories.seedKey })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .where(lte(transactions.date, upTo))
    .all()
    .filter((r) => r.k !== null && keys.includes(r.k))
    .reduce((s, r) => s + r.a, 0);
}

/**
 * A simple balance sheet without double-entry: account balances on a date,
 * sales tax still owed, and owner's equity as what's left (assets minus
 * liabilities), explained by owner money, profit to date and whatever was
 * there before the history in this book begins.
 */
export function balanceSummary(
  db: Db,
  date: string,
  profitToDateCents: number,
): BalanceSummary {
  const all = listAccounts(db);
  const assets = all
    .filter((a) => !a.isLiability)
    .map((a) => ({ name: a.name, ...balanceAt(db, a, date) }));
  const liabilities = all
    .filter((a) => a.isLiability)
    .map((a) => ({ name: a.name, ...balanceAt(db, a, date) }));
  // Collected is money in (positive), paid is money out (negative).
  const salesTaxOwed = sumBySeedKeys(
    db,
    ["biz/owner/sales-tax-collected", "biz/owner/sales-tax-paid"],
    date,
  );
  if (salesTaxOwed !== 0)
    liabilities.push({
      name: "Sales tax owed",
      cents: salesTaxOwed,
      anchored: true,
    });
  const assetsCents = assets.reduce((s, a) => s + a.cents, 0);
  const liabilitiesCents = liabilities.reduce((s, a) => s + a.cents, 0);
  const equityCents = assetsCents - liabilitiesCents;
  const contributions = sumBySeedKeys(
    db,
    ["biz/owner/owner-contribution"],
    date,
  );
  const draws = sumBySeedKeys(
    db,
    ["biz/owner/owner-draw", "biz/owner/estimated-tax-payments"],
    date,
  );
  const explained = contributions + draws + profitToDateCents;
  return {
    date,
    assets,
    liabilities,
    assetsCents,
    liabilitiesCents,
    equity: [
      { label: "Owner contributions", cents: contributions },
      { label: "Owner draws and tax payments", cents: draws },
      { label: "Profit to date", cents: profitToDateCents },
      {
        label: "Opening balance and other",
        cents: equityCents - explained,
      },
    ],
    equityCents,
  };
}
