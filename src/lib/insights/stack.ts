import { bucketOf } from "./aggregate";
import type { Line } from "./lines";

export type StackSeries = { name: string; color: string };

export type StackData = {
  months: string[];
  /** Top categories first, then "Other" when anything is left over. */
  series: StackSeries[];
  /** One row per month: `month` plus cents per series name. */
  rows: Array<{ month: string } & Record<string, number | string>>;
};

export const OTHER_NAME = "Other";
const OTHER_COLOR = "#9aa3ad";

/**
 * Spending per month by top-level category, for stacked bars. Uses the same
 * lines as the rest of Insights (income and savings left out), so each bar
 * equals that month's "Spent". The `topN` categories by total over the
 * window get their own segment; the rest are summed into "Other".
 */
export function categoryStack(
  lines: Line[],
  months: string[],
  topN = 6,
): StackData {
  const inWindow = new Set(months);
  const totals = new Map<string, { color: string; total: number }>();
  const perMonth = new Map<string, Map<string, number>>();
  for (const l of lines) {
    if (!inWindow.has(l.month)) continue;
    const b = bucketOf(l);
    if (b === "income" || b === "savings") continue;
    const cents = -l.amountCents;
    const t = totals.get(l.parentName) ?? { color: l.color, total: 0 };
    t.total += cents;
    totals.set(l.parentName, t);
    const m = perMonth.get(l.month) ?? new Map<string, number>();
    m.set(l.parentName, (m.get(l.parentName) ?? 0) + cents);
    perMonth.set(l.month, m);
  }
  const top = [...totals.entries()]
    .filter(([, t]) => t.total > 0)
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, topN);
  const topNames = new Set(top.map(([n]) => n));
  const series: StackSeries[] = top.map(([name, t]) => ({
    name,
    color: t.color,
  }));
  let hasOther = false;
  const rows = months.map((month) => {
    const row: { month: string } & Record<string, number | string> = { month };
    let other = 0;
    for (const [name, cents] of perMonth.get(month) ?? []) {
      if (topNames.has(name)) row[name] = cents;
      else other += cents;
    }
    if (other !== 0) hasOther = true;
    row[OTHER_NAME] = other;
    return row;
  });
  if (hasOther) series.push({ name: OTHER_NAME, color: OTHER_COLOR });
  return { months, series, rows };
}
