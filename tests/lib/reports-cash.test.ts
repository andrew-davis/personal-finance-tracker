import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  businessSeedKey,
  ensureBusinessCategories,
} from "@/lib/book/business-categories";
import {
  ensureDefaultCategories,
  findCategoryId,
} from "@/lib/categories/ensure";
import { openDb } from "@/lib/db/client";
import {
  accounts,
  balanceSnapshots,
  categories,
  transactions,
  transferPairs,
} from "@/lib/db/schema";
import {
  balanceAt,
  balanceSummary,
  cashFlow,
  listAccounts,
} from "@/lib/reports/cash";
import { profitToDate } from "@/lib/reports/load";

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
    date: string,
    cents: number,
    categoryId: number | null,
    isTransfer = false,
  ) =>
    db
      .insert(transactions)
      .values({
        accountId,
        date,
        amountCents: cents,
        rawDescription: `r${++n}`,
        merchant: `r${n}`,
        dedupeHash: `h${n}`,
        categoryId,
        isTransfer,
      })
      .returning()
      .all()[0].id;
  // Before the period: opening cash 1,000.00 (no transaction explains it).
  // In the period:
  add(chk, "2026-02-01", 500000, cat("income", "Client projects"));
  add(chk, "2026-02-02", -10000, cat("tech", "Hosting, domains & cloud"));
  add(card, "2026-02-03", -20000, cat("tech", "Software & SaaS")); // card charge
  const transfer = findCategoryId(db, "Transfer") ?? null;
  const payOut = add(chk, "2026-02-20", -20000, transfer, true);
  const payIn = add(card, "2026-02-20", 20000, transfer, true);
  db.insert(transferPairs).values({ fromTxnId: payOut, toTxnId: payIn }).run();
  add(chk, "2026-02-21", -100000, cat("owner", "Owner draw"));
  add(chk, "2026-02-22", -150000, cat("owner", "Equipment & asset purchases"));
  add(chk, "2026-02-23", 3000, cat("owner", "Sales tax collected"));
  // The bank reports 3,230.00 in checking and 50.00 owed on the card at the end.
  db.insert(balanceSnapshots)
    .values([
      { accountId: chk, date: "2026-02-28", balanceCents: 323000 },
      { accountId: card, date: "2026-02-28", balanceCents: 5000 },
    ])
    .run();
  return { db, chk, card };
}

describe("cash flow", () => {
  it("sorts cash movements and reconciles start to end", () => {
    const { db } = setup();
    const cf = cashFlow(db, { from: "2026-02-01", to: "2026-02-28" });
    expect(cf.startCents).toBe(100000);
    expect(cf.endCents).toBe(323000);
    const rows = (s: keyof typeof cf.sections) =>
      Object.fromEntries(cf.sections[s].rows.map((r) => [r.key, r.cents]));
    expect(rows("operating")).toEqual({
      customers: 500000,
      expenses: -10000,
      cardPayments: -20000,
      salesTax: 3000,
    });
    expect(rows("investing")).toEqual({ equipment: -150000 });
    expect(rows("financing")).toEqual({ draws: -100000 });
    const net =
      cf.sections.operating.cents +
      cf.sections.investing.cents +
      cf.sections.financing.cents;
    expect(cf.startCents + net).toBe(cf.endCents);
  });
});

describe("balance summary", () => {
  it("walks balances from the bank's figure", () => {
    const { db } = setup();
    const [card, chk] = listAccounts(db);
    expect(chk.name).toBe("Biz checking");
    expect(balanceAt(db, chk, "2026-01-31")).toEqual({
      cents: 100000,
      anchored: true,
    });
    // Before the charge and payment, the card owed 50.00.
    expect(balanceAt(db, card, "2026-01-31").cents).toBe(5000);
    expect(balanceAt(db, card, "2026-02-10").cents).toBe(25000);
  });

  it("explains equity with owner money, profit and an opening balance", () => {
    const { db } = setup();
    const b = balanceSummary(db, "2026-02-28", profitToDate(db, "2026-02-28"));
    expect(b.assetsCents).toBe(323000);
    // Card 50.00 plus 30.00 sales tax still owed.
    expect(b.liabilitiesCents).toBe(8000);
    expect(b.equityCents).toBe(315000);
    const eq = Object.fromEntries(b.equity.map((e) => [e.label, e.cents]));
    expect(eq["Owner draws and tax payments"]).toBe(-100000);
    expect(eq["Profit to date"]).toBe(500000 - 10000 - 20000);
    expect(b.equity.reduce((s, e) => s + e.cents, 0)).toBe(b.equityCents);
  });
});
