import { describe, expect, it } from "vitest";
import { ensureDefaultCategories } from "@/lib/categories/ensure";
import { openDb } from "@/lib/db/client";
import { accounts, categories, transactions } from "@/lib/db/schema";
import {
  balanceSeries,
  cashFlowSeries,
  chartMonths,
  incomeExpenseSeries,
} from "@/lib/reports/series";

describe("chartMonths", () => {
  it("lists the last 12 months across a year boundary", () => {
    const m = chartMonths("12m", "2026-12-18");
    expect(m).toHaveLength(12);
    expect(m[0]).toBe("2026-01");
    expect(m[11]).toBe("2026-12");
    const early = chartMonths("12m", "2026-03-05");
    expect(early[0]).toBe("2025-04");
    expect(early[11]).toBe("2026-03");
  });
  it("covers this year so far and last year", () => {
    expect(chartMonths("ytd", "2026-03-05")).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
    expect(chartMonths("last-year", "2026-03-05")[0]).toBe("2025-01");
  });
});

describe("monthly series", () => {
  function setup() {
    const db = openDb(":memory:");
    ensureDefaultCategories(db);
    const acct = db
      .insert(accounts)
      .values({ name: "Checking", type: "checking" })
      .returning()
      .all()[0].id;
    const cats = db.select().from(categories).all();
    const income = cats.find((c) => c.kind === "income" && c.parentId);
    const expense = cats.find((c) => c.kind === "expense" && c.parentId);
    if (!income || !expense) throw new Error("missing categories");
    let n = 0;
    const add = (date: string, cents: number, categoryId: number) =>
      db
        .insert(transactions)
        .values({
          accountId: acct,
          date,
          amountCents: cents,
          rawDescription: `r${++n}`,
          merchant: `r${n}`,
          dedupeHash: `h${n}`,
          categoryId,
        })
        .run();
    add("2026-01-10", 100000, income.id);
    add("2026-01-12", -30000, expense.id);
    add("2026-02-03", -5000, expense.id);
    return db;
  }
  const months = ["2026-01", "2026-02", "2026-03"];

  it("splits income and expenses by month", () => {
    const s = incomeExpenseSeries(setup(), months);
    expect(s.map((p) => [p.a, p.b, p.net])).toEqual([
      [100000, 30000, 70000],
      [0, 5000, -5000],
      [0, 0, 0],
    ]);
  });
  it("splits cash in and out by month", () => {
    const s = cashFlowSeries(setup(), months);
    expect(s.map((p) => [p.a, p.b])).toEqual([
      [100000, 30000],
      [0, 5000],
      [0, 0],
    ]);
  });
  it("walks month-end cash balances, capping at today", () => {
    const s = balanceSeries(setup(), months, "2026-03-15");
    expect(s.map((p) => p.cash)).toEqual([70000, 65000, 65000]);
  });
});
