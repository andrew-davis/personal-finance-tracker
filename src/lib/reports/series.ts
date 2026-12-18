import { monthEnd } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { loadLines } from "@/lib/insights/lines";
import { balanceAt, CASH_TYPES, cashFlow, listAccounts } from "./cash";
import { buildMonthlyPnl } from "./pnl";

/** The ranges offered by the chart dropdowns. */
export const CHART_RANGES = ["12m", "ytd", "last-year"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];
export const CHART_RANGE_LABEL: Record<ChartRange, string> = {
  "12m": "Last 12 months",
  ytd: "This year",
  "last-year": "Last year",
};

export function isChartRange(s: string | undefined): s is ChartRange {
  return (CHART_RANGES as readonly string[]).includes(s ?? "");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Calendar months (YYYY-MM), oldest first, for a chart range ending at `today`. */
export function chartMonths(range: ChartRange, today: string): string[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  if (range === "ytd")
    return Array.from({ length: m }, (_, i) => `${y}-${pad(i + 1)}`);
  if (range === "last-year")
    return Array.from({ length: 12 }, (_, i) => `${y - 1}-${pad(i + 1)}`);
  return Array.from({ length: 12 }, (_, i) => {
    const idx = m - 1 - (11 - i); // months from January of `y`, may be negative
    const yy = y + Math.floor(idx / 12);
    return `${yy}-${pad((((idx % 12) + 12) % 12) + 1)}`;
  });
}

export type MonthPoint = { month: string; a: number; b: number; net: number };

/** Income and expenses per month (P&L basis). `a` = income, `b` = expenses. */
export function incomeExpenseSeries(db: Db, months: string[]): MonthPoint[] {
  const lines = loadLines(db, {
    from: `${months[0]}-01`,
    to: monthEnd(months[months.length - 1]),
  });
  const p = buildMonthlyPnl(lines, months);
  return months.map((month, i) => ({
    month,
    a: p.incomeByMonth[i],
    b: p.expensesByMonth[i],
    net: p.netByMonth[i],
  }));
}

/** Cash in and out of the cash accounts per month. `a` = in, `b` = out (positive). */
export function cashFlowSeries(db: Db, months: string[]): MonthPoint[] {
  return months.map((month) => {
    const cf = cashFlow(db, { from: `${month}-01`, to: monthEnd(month) });
    return {
      month,
      a: cf.inCents,
      b: cf.outCents,
      net: cf.inCents - cf.outCents,
    };
  });
}

export type BalancePoint = { month: string; cash: number; cards: number };

/** Cash and card balances at the end of each month (today for the current one). */
export function balanceSeries(
  db: Db,
  months: string[],
  today: string,
): BalancePoint[] {
  const accts = listAccounts(db);
  return months.map((month) => {
    const end = monthEnd(month);
    const date = end > today ? today : end;
    let cash = 0;
    let cards = 0;
    for (const a of accts) {
      if (CASH_TYPES.has(a.type)) cash += balanceAt(db, a, date).cents;
      else if (a.isLiability) cards += balanceAt(db, a, date).cents;
    }
    return { month, cash, cards };
  });
}
