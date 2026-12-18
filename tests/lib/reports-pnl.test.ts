import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  businessSeedKey,
  ensureBusinessCategories,
} from "@/lib/book/business-categories";
import { ensureDefaultCategories } from "@/lib/categories/ensure";
import { openDb } from "@/lib/db/client";
import { accounts, categories, transactions } from "@/lib/db/schema";
import { loadMonthlyPnl, loadPnl } from "@/lib/reports/load";
import { resolvePeriod, shiftDate } from "@/lib/reports/periods";

function bizDb() {
  const db = openDb(":memory:");
  ensureDefaultCategories(db);
  ensureBusinessCategories(db);
  const [acct] = db
    .insert(accounts)
    .values({ name: "Biz checking", type: "checking" })
    .returning()
    .all();
  const cat = (group: string, leaf: string) => {
    const id = db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.seedKey, businessSeedKey(group, leaf)))
      .get()?.id;
    if (id === undefined) throw new Error(`no ${group}/${leaf}`);
    return id;
  };
  let n = 0;
  const add = (
    date: string,
    cents: number,
    categoryId: number | null,
    isTransfer = false,
  ) =>
    db
      .insert(transactions)
      .values({
        accountId: acct.id,
        date,
        amountCents: cents,
        rawDescription: `row ${++n}`,
        merchant: `row ${n}`,
        dedupeHash: `h${n}`,
        categoryId,
        isTransfer,
      })
      .run();
  return { db, cat, add };
}

describe("periods", () => {
  it("resolves presets and their prior spans", () => {
    const ytd = resolvePeriod("ytd", "2026-12-18");
    expect(ytd).toMatchObject({ from: "2026-01-01", to: "2026-12-18" });
    expect(ytd.prior).toEqual({ from: "2025-01-01", to: "2025-12-18" });
    const lm = resolvePeriod("last-month", "2026-03-10");
    expect(lm).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(lm.prior).toEqual({ from: "2026-01-01", to: "2026-01-31" });
    const lq = resolvePeriod("last-quarter", "2026-01-15");
    expect(lq).toMatchObject({ from: "2025-10-01", to: "2025-12-31" });
    expect(lq.prior).toEqual({ from: "2025-07-01", to: "2025-09-30" });
    expect(resolvePeriod("this-month", "2026-03-31").prior).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });

  it("keeps month ends as month ends", () => {
    expect(shiftDate("2026-11-30", -1)).toBe("2026-10-31");
    expect(shiftDate("2026-03-30", -1)).toBe("2026-02-28");
    expect(shiftDate("2026-01-15", -12)).toBe("2025-01-15");
  });
});

describe("profit and loss", () => {
  it("adds up income, expenses and net, leaving transfers and owner money out", () => {
    const { db, cat, add } = bizDb();
    const projects = cat("income", "Client projects");
    const refunds = cat("income", "Refunds to clients");
    const software = cat("tech", "Software & SaaS");
    const draw = cat("owner", "Owner draw");
    add("2026-12-02", 300000, projects);
    add("2026-12-03", -20000, refunds);
    add("2026-12-04", -5999, software);
    add("2026-12-05", 1000, software); // vendor refund
    add("2026-12-06", -100000, draw);
    add("2026-12-07", -7500, null); // uncategorized spend
    add("2026-12-08", -50000, null, true); // card payment: transfer
    add("2025-12-02", 100000, projects); // prior year

    const p = loadPnl(db, resolvePeriod("ytd", "2026-12-18"));
    expect(p.income.cents).toBe(280000);
    expect(p.income.priorCents).toBe(100000);
    expect(p.expenses.cents).toBe(4999 + 7500);
    expect(p.netCents).toBe(280000 - 12499);
    expect(p.priorNetCents).toBe(100000);
    expect(p.uncategorizedCount).toBe(1);
    expect(p.other.rows).toEqual([
      expect.objectContaining({ label: "Owner draw", cents: -100000 }),
    ]);
    const tech = p.expenses.groups.find((g) => g.name === "Software & Hosting");
    expect(tech?.rows[0]).toMatchObject({
      label: "Software & SaaS",
      taxLine: "27a",
      cents: 4999,
    });
    // Uncategorized comes last.
    expect(p.expenses.groups.at(-1)?.name).toMatch(/Not yet categorized/);
  });

  it("splits a year by month", () => {
    const { db, cat, add } = bizDb();
    const projects = cat("income", "Client projects");
    const software = cat("tech", "Software & SaaS");
    add("2026-01-10", 100000, projects);
    add("2026-03-10", 50000, projects);
    add("2026-03-11", -2000, software);
    const m = loadMonthlyPnl(db, 2026);
    expect(m.months).toHaveLength(12);
    expect(m.incomeByMonth.slice(0, 3)).toEqual([100000, 0, 50000]);
    expect(m.expensesByMonth[2]).toBe(2000);
    expect(m.netByMonth[2]).toBe(48000);
    expect(m.income[0]).toMatchObject({
      label: "Client projects",
      total: 150000,
    });
  });
});
