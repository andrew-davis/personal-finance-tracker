import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  businessSeedKey,
  ensureBusinessCategories,
} from "@/lib/book/business-categories";
import { ensureDefaultCategories } from "@/lib/categories/ensure";
import { openDb } from "@/lib/db/client";
import { accounts, categories, transactions } from "@/lib/db/schema";
import {
  contractorPayees,
  contractorThresholdCents,
  estimatedTaxDueDates,
  loadScheduleC,
  partiesFor,
  roughSelfEmploymentTax,
} from "@/lib/reports/tax";

function setup() {
  const db = openDb(":memory:");
  ensureDefaultCategories(db);
  ensureBusinessCategories(db);
  const mk = (name: string, type: "checking" | "credit") =>
    db.insert(accounts).values({ name, type }).returning().all()[0].id;
  const chk = mk("Biz checking", "checking");
  const card = mk("Biz card", "credit");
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
    accountId: number,
    merchant: string,
    cents: number,
    categoryId: number | null,
    date = "2026-05-01",
  ) =>
    db
      .insert(transactions)
      .values({
        accountId,
        date,
        amountCents: cents,
        rawDescription: merchant,
        merchant,
        dedupeHash: `h${++n}`,
        categoryId,
      })
      .run();
  const sub = cat("people", "Subcontractors & freelancers");
  add(chk, "Acme Client", 800000, cat("income", "Client projects"));
  add(chk, "Beta Client", 200000, cat("income", "Client projects"));
  add(chk, "Beta Client", -50000, cat("income", "Refunds to clients"));
  add(card, "Cafe", -10000, cat("travel", "Business meals (50%)"));
  add(card, "Figma", -4500, cat("tech", "Software & SaaS"));
  add(chk, "Jane Dev", -150000, sub);
  add(chk, "Jane Dev", -100000, sub);
  add(card, "Sam Design", -300000, sub);
  add(chk, "Owner", -100000, cat("owner", "Owner draw"));
  add(chk, "Mystery", -999, null);
  add(
    chk,
    "Old Client",
    100000,
    cat("income", "Client projects"),
    "2025-05-01",
  );
  return { db };
}

describe("tax reports", () => {
  it("totals Schedule C lines with meals at 50% and refunds subtracted", () => {
    const { db } = setup();
    const s = loadScheduleC(db, 2026);
    const line = (l: string) =>
      [...s.income, ...s.expenses].find((x) => x.line === l);
    expect(line("1")?.cents).toBe(1000000);
    expect(line("2")?.cents).toBe(50000);
    expect(s.grossIncomeCents).toBe(950000);
    expect(line("24b")).toMatchObject({ cents: 10000, deductibleCents: 5000 });
    expect(line("11")?.cents).toBe(550000);
    expect(s.totalExpensesCents).toBe(5000 + 4500 + 550000);
    expect(s.netProfitCents).toBe(950000 - 559500);
    expect(s.untaggedCount).toBe(1);
    expect(s.untaggedOutCents).toBe(999);
    expect(s.expenses.map((e) => e.line)).toEqual(["11", "24b", "27a"]);
  });

  it("lists contractors with card payments apart", () => {
    const { db } = setup();
    expect(contractorPayees(db, 2026)).toEqual([
      { name: "Sam Design", cents: 300000, count: 1, byCardCents: 300000 },
      { name: "Jane Dev", cents: 250000, count: 2, byCardCents: 0 },
    ]);
    expect(contractorThresholdCents(2025)).toBe(60000);
    expect(contractorThresholdCents(2026)).toBe(200000);
  });

  it("groups income by customer and spending by vendor", () => {
    const { db } = setup();
    const p = partiesFor(db, { from: "2026-01-01", to: "2026-12-31" });
    expect(p.customers.map((c) => [c.name, c.cents])).toEqual([
      ["Acme Client", 800000],
      ["Beta Client", 150000],
    ]);
    expect(p.vendors[0]).toMatchObject({ name: "Sam Design", cents: 300000 });
    expect(p.vendors.find((v) => v.name === "Owner")).toBeUndefined();
  });

  it("gives rough estimated-tax helpers", () => {
    expect(estimatedTaxDueDates(2026)).toEqual([
      "2026-04-15",
      "2026-06-15",
      "2026-09-15",
      "2027-01-15",
    ]);
    expect(roughSelfEmploymentTax(1000000)).toBe(141296);
    expect(roughSelfEmploymentTax(-5)).toBe(0);
  });
});
