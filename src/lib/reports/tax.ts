import { SCHEDULE_C, taxLineFor } from "@/lib/book/business-categories";
import type { Db } from "@/lib/db/client";
import { accounts } from "@/lib/db/schema";
import { type Line, loadLines } from "@/lib/insights/lines";
import { LIABILITY_TYPES } from "@/lib/networth/types";
import type { Range } from "./periods";

/** Lines whose total is income on Schedule C (line 2 is subtracted). */
const INCOME_LINES = new Set(["1", "2", "6"]);
/** Only half of business meals is deductible. */
const MEALS_LINE = "24b";

export type ScheduleCLine = {
  line: string;
  label: string;
  /** What was spent or received. */
  cents: number;
  /** What goes on the form (meals at 50%). */
  deductibleCents: number;
};

export type ScheduleC = {
  year: number;
  income: ScheduleCLine[];
  expenses: ScheduleCLine[];
  grossIncomeCents: number;
  totalExpensesCents: number;
  netProfitCents: number;
  /** Money in P&L categories without a tax line (uncategorized or archived personal ones). */
  untaggedInCents: number;
  untaggedOutCents: number;
  untaggedCount: number;
};

function lineOrder(a: string, b: string): number {
  const n = (s: string) => Number.parseInt(s, 10);
  return n(a) - n(b) || a.localeCompare(b);
}

/**
 * Totals by Schedule C line for a range, from the business categories' tax
 * lines. Income on lines 1 and 6 keeps its sign; refunds to clients (line 2)
 * are shown as a positive amount and subtracted. Expenses are positive
 * spend. Meals count at 50% in the deductible column.
 */
export function scheduleC(lines: Line[], year: number): ScheduleC {
  const byLine = new Map<string, number>();
  let untaggedInCents = 0;
  let untaggedOutCents = 0;
  let untaggedCount = 0;
  for (const l of lines) {
    if (l.parentKind === "transfer") continue;
    const tl = taxLineFor(l.leafSeedKey);
    if (!tl) {
      untaggedCount++;
      if (l.amountCents > 0) untaggedInCents += l.amountCents;
      else untaggedOutCents -= l.amountCents;
      continue;
    }
    const v =
      INCOME_LINES.has(tl.line) && tl.line !== "2"
        ? l.amountCents
        : -l.amountCents;
    byLine.set(tl.line, (byLine.get(tl.line) ?? 0) + v);
  }
  const mk = (line: string, cents: number): ScheduleCLine => ({
    line,
    label: SCHEDULE_C[line]?.label ?? `Line ${line}`,
    cents,
    deductibleCents: line === MEALS_LINE ? Math.round(cents / 2) : cents,
  });
  const keys = [...byLine.keys()].sort(lineOrder);
  const income = keys
    .filter((k) => INCOME_LINES.has(k))
    .map((k) => mk(k, byLine.get(k) ?? 0));
  const expenses = keys
    .filter((k) => !INCOME_LINES.has(k))
    .map((k) => mk(k, byLine.get(k) ?? 0));
  const grossIncomeCents = income.reduce(
    (s, l) => s + (l.line === "2" ? -l.cents : l.cents),
    0,
  );
  const totalExpensesCents = expenses.reduce(
    (s, l) => s + l.deductibleCents,
    0,
  );
  return {
    year,
    income,
    expenses,
    grossIncomeCents,
    totalExpensesCents,
    netProfitCents: grossIncomeCents - totalExpensesCents,
    untaggedInCents,
    untaggedOutCents,
    untaggedCount,
  };
}

export function loadScheduleC(db: Db, year: number): ScheduleC {
  return scheduleC(
    loadLines(db, { from: `${year}-01-01`, to: `${year}-12-31` }),
    year,
  );
}

/** Federal estimated-tax due dates for a tax year (the 4th falls in January of the next year). */
export function estimatedTaxDueDates(year: number): string[] {
  return [
    `${year}-04-15`,
    `${year}-06-15`,
    `${year}-09-15`,
    `${year + 1}-01-15`,
  ];
}

/**
 * Self-employment tax on a profit, ignoring the Social Security wage cap:
 * 15.3% on 92.35% of net earnings. A rough guide for setting money aside,
 * not a tax calculation.
 */
export function roughSelfEmploymentTax(profitCents: number): number {
  if (profitCents <= 0) return 0;
  return Math.round(profitCents * 0.9235 * 0.153);
}

/** 1099-NEC/MISC reporting threshold: $600 through 2025, $2,000 from 2026. */
export function contractorThresholdCents(year: number): number {
  return year >= 2026 ? 200000 : 60000;
}

export type Payee = {
  name: string;
  cents: number;
  count: number;
  /** Part of it was paid by card or a payment app's card rail, which the card network reports instead. */
  byCardCents: number;
};

/**
 * Contractors paid in a year, by payee, from the Subcontractors leaf (Schedule
 * C line 11). Card payments are listed apart: those are reported on a
 * 1099-K by the card company, not by you.
 */
export function contractorPayees(db: Db, year: number): Payee[] {
  const typeOf = new Map(
    db
      .select({ id: accounts.id, type: accounts.type })
      .from(accounts)
      .all()
      .map((a) => [a.id, a.type]),
  );
  const out = new Map<string, Payee>();
  for (const l of loadLines(db, {
    from: `${year}-01-01`,
    to: `${year}-12-31`,
  })) {
    if (taxLineFor(l.leafSeedKey)?.line !== "11") continue;
    const p = out.get(l.merchant) ?? {
      name: l.merchant,
      cents: 0,
      count: 0,
      byCardCents: 0,
    };
    p.cents -= l.amountCents;
    p.count++;
    if (LIABILITY_TYPES.has(typeOf.get(l.accountId) ?? ""))
      p.byCardCents -= l.amountCents;
    out.set(l.merchant, p);
  }
  return [...out.values()].sort((a, b) => b.cents - a.cents);
}

export type Party = { name: string; cents: number; count: number };

/** Income by payer and expenses by vendor for a range, largest first. */
export function partiesFor(
  db: Db,
  range: Range,
): { customers: Party[]; vendors: Party[] } {
  const customers = new Map<string, Party>();
  const vendors = new Map<string, Party>();
  for (const l of loadLines(db, range)) {
    if (l.parentKind === "transfer") continue;
    const income =
      l.parentKind === "income" || (l.categoryId === null && l.amountCents > 0);
    const target = income ? customers : vendors;
    const p = target.get(l.merchant) ?? {
      name: l.merchant,
      cents: 0,
      count: 0,
    };
    p.cents += income ? l.amountCents : -l.amountCents;
    p.count++;
    target.set(l.merchant, p);
  }
  const sorted = (m: Map<string, Party>) =>
    [...m.values()]
      .filter((p) => p.cents !== 0)
      .sort((a, b) => b.cents - a.cents);
  return { customers: sorted(customers), vendors: sorted(vendors) };
}
