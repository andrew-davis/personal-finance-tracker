import type { Db } from "@/lib/db/client";
import { categories, transactions } from "@/lib/db/schema";
import { type Line, loadLines } from "@/lib/insights/lines";
import type { Period } from "./periods";
import { buildMonthlyPnl, buildPnl, type MonthlyPnl, type Pnl } from "./pnl";

/** Lines in the order categories are listed in Settings, so groups and rows read the same way. */
function sortByCategory(db: Db, lines: Line[]): Line[] {
  const sort = new Map(
    db
      .select({ id: categories.id, sort: categories.sort })
      .from(categories)
      .all()
      .map((c) => [c.id, c.sort]),
  );
  const key = (id: number | null) =>
    id === null ? Number.MAX_SAFE_INTEGER : (sort.get(id) ?? 0);
  return [...lines].sort(
    (a, b) =>
      key(a.parentId ?? a.categoryId) - key(b.parentId ?? b.categoryId) ||
      key(a.categoryId) - key(b.categoryId),
  );
}

export function loadPnl(db: Db, period: Period): Pnl {
  return buildPnl(
    sortByCategory(db, loadLines(db, period)),
    sortByCategory(db, loadLines(db, period.prior)),
  );
}

/** Years that have any transactions, newest first. */
export function yearsWithData(db: Db, fallback: number): number[] {
  const dates = db
    .select({ date: transactions.date })
    .from(transactions)
    .all()
    .map((t) => Number(t.date.slice(0, 4)));
  const years = [...new Set([...dates, fallback])];
  return years.sort((a, b) => b - a);
}

export function loadMonthlyPnl(db: Db, year: number): MonthlyPnl {
  const months = Array.from(
    { length: 12 },
    (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`,
  );
  const lines = loadLines(db, { from: `${year}-01-01`, to: `${year}-12-31` });
  return buildMonthlyPnl(sortByCategory(db, lines), months);
}

/** Net profit from the first transaction through `date`, for owner's equity. */
export function profitToDate(db: Db, date: string): number {
  return buildPnl(loadLines(db, { to: date })).netCents;
}
