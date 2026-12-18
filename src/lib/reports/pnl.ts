import { taxLineFor } from "@/lib/book/business-categories";
import type { Line } from "@/lib/insights/lines";

/**
 * Cash-basis profit and loss from categorized transaction lines (see
 * `loadLines`, which already leaves out transfers). Income keeps its sign,
 * so a refund to a client reduces income; expenses are shown as positive
 * spend, so a vendor refund reduces them. Categories in groups of kind
 * "transfer" (owner money, loans, sales tax, equipment) are not profit or
 * loss and are listed separately. Uncategorized money is kept in the totals,
 * under its own heading, so net profit always matches the cash that moved.
 */
export type PnlRow = {
  key: string;
  label: string;
  taxLine: string | null;
  cents: number;
  priorCents: number;
};

export type PnlGroup = {
  key: string;
  name: string;
  color: string;
  rows: PnlRow[];
  cents: number;
  priorCents: number;
};

export type PnlSection = {
  groups: PnlGroup[];
  cents: number;
  priorCents: number;
};

export type Pnl = {
  income: PnlSection;
  expenses: PnlSection;
  netCents: number;
  priorNetCents: number;
  /** Money that moved but isn't profit or loss (signed: in is positive). */
  other: PnlGroup;
  uncategorizedCount: number;
};

type Section = "income" | "expenses" | "other";

export const UNCATEGORIZED_GROUP = "uncategorized";

function sectionOf(l: Line): Section {
  if (l.categoryId === null) return l.amountCents > 0 ? "income" : "expenses";
  if (l.parentKind === "income") return "income";
  if (l.parentKind === "transfer") return "other";
  return "expenses";
}

/** Contribution of a line to its section's total. */
function lineValue(l: Line, section: Section): number {
  return section === "expenses" ? -l.amountCents : l.amountCents;
}

type Acc = Map<
  string,
  {
    name: string;
    color: string;
    order: number;
    rows: Map<string, PnlRow & { order: number }>;
  }
>;

function add(acc: Acc, l: Line, section: Section, prior: boolean): void {
  const uncategorized = l.categoryId === null;
  const gKey = uncategorized
    ? UNCATEGORIZED_GROUP
    : String(l.parentId ?? l.categoryId);
  let g = acc.get(gKey);
  if (!g) {
    g = {
      name: uncategorized
        ? section === "income"
          ? "Not yet categorized (money in)"
          : "Not yet categorized (money out)"
        : l.parentName,
      color: l.color,
      order: uncategorized ? Number.MAX_SAFE_INTEGER : acc.size,
      rows: new Map(),
    };
    acc.set(gKey, g);
  }
  const rKey = uncategorized ? UNCATEGORIZED_GROUP : String(l.categoryId);
  let r = g.rows.get(rKey);
  if (!r) {
    r = {
      key: rKey,
      label: uncategorized ? "Uncategorized" : l.leafName,
      taxLine: taxLineFor(l.leafSeedKey)?.line ?? null,
      cents: 0,
      priorCents: 0,
      order: g.rows.size,
    };
    g.rows.set(rKey, r);
  }
  const v = lineValue(l, section);
  if (prior) r.priorCents += v;
  else r.cents += v;
}

function toGroups(acc: Acc): PnlGroup[] {
  return [...acc.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([key, g]) => {
      const rows = [...g.rows.values()]
        .sort((a, b) => a.order - b.order)
        .map(({ order: _o, ...r }) => r);
      return {
        key,
        name: g.name,
        color: g.color,
        rows,
        cents: rows.reduce((s, r) => s + r.cents, 0),
        priorCents: rows.reduce((s, r) => s + r.priorCents, 0),
      };
    });
}

function section(groups: PnlGroup[]): PnlSection {
  return {
    groups,
    cents: groups.reduce((s, g) => s + g.cents, 0),
    priorCents: groups.reduce((s, g) => s + g.priorCents, 0),
  };
}

/** Lines are ordered by category sort order upstream; groups keep first-seen order. */
export function buildPnl(current: Line[], prior: Line[] = []): Pnl {
  const accs: Record<Section, Acc> = {
    income: new Map(),
    expenses: new Map(),
    other: new Map(),
  };
  for (const l of current) {
    const s = sectionOf(l);
    add(accs[s], l, s, false);
  }
  for (const l of prior) {
    const s = sectionOf(l);
    add(accs[s], l, s, true);
  }
  const income = section(toGroups(accs.income));
  const expenses = section(toGroups(accs.expenses));
  const otherGroups = toGroups(accs.other);
  const otherRows = otherGroups.flatMap((g) => g.rows);
  return {
    income,
    expenses,
    netCents: income.cents - expenses.cents,
    priorNetCents: income.priorCents - expenses.priorCents,
    other: {
      key: "other",
      name: "Not in profit and loss",
      color: otherGroups[0]?.color ?? "#8E8E93",
      rows: otherRows,
      cents: otherRows.reduce((s, r) => s + r.cents, 0),
      priorCents: otherRows.reduce((s, r) => s + r.priorCents, 0),
    },
    uncategorizedCount: current.filter((l) => l.categoryId === null).length,
  };
}

export type MonthlyRow = {
  key: string;
  label: string;
  group: string;
  byMonth: number[];
  total: number;
};

export type MonthlyPnl = {
  months: string[];
  income: MonthlyRow[];
  expenses: MonthlyRow[];
  incomeByMonth: number[];
  expensesByMonth: number[];
  netByMonth: number[];
};

/** P&L with one column per month (YYYY-MM), rows per category. */
export function buildMonthlyPnl(lines: Line[], months: string[]): MonthlyPnl {
  const idx = new Map(months.map((m, i) => [m, i]));
  const rows: Record<"income" | "expenses", Map<string, MonthlyRow>> = {
    income: new Map(),
    expenses: new Map(),
  };
  for (const l of lines) {
    const i = idx.get(l.month);
    if (i === undefined) continue;
    const s = sectionOf(l);
    if (s === "other") continue;
    const key =
      l.categoryId === null ? UNCATEGORIZED_GROUP : String(l.categoryId);
    let r = rows[s].get(key);
    if (!r) {
      r = {
        key,
        label: l.categoryId === null ? "Not yet categorized" : l.leafName,
        group: l.categoryId === null ? "" : l.parentName,
        byMonth: months.map(() => 0),
        total: 0,
      };
      rows[s].set(key, r);
    }
    const v = lineValue(l, s);
    r.byMonth[i] += v;
    r.total += v;
  }
  const list = (m: Map<string, MonthlyRow>) =>
    [...m.values()].sort(
      (a, b) =>
        Number(a.key === UNCATEGORIZED_GROUP) -
          Number(b.key === UNCATEGORIZED_GROUP) || 0,
    );
  const income = list(rows.income);
  const expenses = list(rows.expenses);
  const sumCol = (rs: MonthlyRow[]) =>
    months.map((_, i) => rs.reduce((s, r) => s + r.byMonth[i], 0));
  const incomeByMonth = sumCol(income);
  const expensesByMonth = sumCol(expenses);
  return {
    months,
    income,
    expenses,
    incomeByMonth,
    expensesByMonth,
    netByMonth: months.map((_, i) => incomeByMonth[i] - expensesByMonth[i]),
  };
}
