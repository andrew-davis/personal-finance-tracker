import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUSINESS_GROUPS,
  BUSINESS_RULES,
  businessSeedKey,
  ensureBusinessCategories,
  taxLineFor,
} from "@/lib/book/business-categories";
import { ensureDefaultCategories } from "@/lib/categories/ensure";
import { openDb } from "@/lib/db/client";
import { accounts, categories, rules, transactions } from "@/lib/db/schema";
import { ensureBuiltinRules } from "@/lib/rules/builtin";
import { applyRules } from "@/lib/rules/engine";

/** A business database as it looks after a first sync: personal defaults, builtin rules, rule-filed rows. */
function personalSeeded() {
  const db = openDb(":memory:");
  ensureDefaultCategories(db);
  ensureBuiltinRules(db);
  const [acct] = db
    .insert(accounts)
    .values({ name: "Biz checking", type: "checking" })
    .returning()
    .all();
  const add = (raw: string, cents: number, reviewed = false) =>
    db
      .insert(transactions)
      .values({
        accountId: acct.id,
        date: "2026-12-01",
        amountCents: cents,
        rawDescription: raw,
        merchant: raw,
        dedupeHash: `${raw}-${cents}`,
        reviewed,
      })
      .returning()
      .all()[0];
  const kroger = add("KROGER #123", -4200);
  const payroll = add("ACME PAYROLL DIRECT DEP", 150000);
  const adobe = add("ADOBE *CREATIVE CLOUD 800-833-6687", -5999);
  const stripeIn = add("STRIPE TRANSFER ST-ABC123", 125000);
  applyRules(db);
  return { db, kroger, payroll, adobe, stripeIn };
}

const catOf = (db: ReturnType<typeof openDb>, id: number) =>
  db
    .select({ seedKey: categories.seedKey })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(eq(transactions.id, id))
    .get()?.seedKey ?? null;

describe("business categories", () => {
  afterEach(() => {
    delete process.env.FINANCE_BOOK;
  });

  it("replaces personal categories and rules with the business set", () => {
    const { db, kroger, payroll, adobe, stripeIn } = personalSeeded();
    expect(catOf(db, kroger.id)).toBe("food/groceries");

    process.env.FINANCE_BOOK = "business";
    expect(ensureBusinessCategories(db)).toBe(true);

    // Personal leaves are archived and off the rows; system groups stay.
    const groceries = db
      .select()
      .from(categories)
      .where(eq(categories.seedKey, "food/groceries"))
      .get();
    expect(groceries?.archived).toBe(true);
    const transfer = db
      .select()
      .from(categories)
      .where(eq(categories.seedKey, "transfer"))
      .get();
    expect(transfer?.archived).toBe(false);
    expect(
      db.select().from(rules).where(eq(rules.builtin, true)).all(),
    ).toEqual([]);

    expect(catOf(db, kroger.id)).toBeNull();
    expect(catOf(db, payroll.id)).toBeNull();
    expect(catOf(db, adobe.id)).toBe(
      businessSeedKey("tech", "Software & SaaS"),
    );
    expect(catOf(db, stripeIn.id)).toBe(
      businessSeedKey("income", "Client projects"),
    );

    // Builtin personal rules are not re-seeded in a business book.
    ensureBuiltinRules(db);
    expect(
      db.select().from(rules).where(eq(rules.builtin, true)).all(),
    ).toEqual([]);
    // Second run is a no-op.
    expect(ensureBusinessCategories(db)).toBe(false);
  });

  it("keeps a category the user reviewed", () => {
    const { db, kroger } = personalSeeded();
    db.update(transactions)
      .set({ reviewed: true })
      .where(eq(transactions.id, kroger.id))
      .run();
    ensureBusinessCategories(db);
    expect(catOf(db, kroger.id)).toBe("food/groceries");
  });

  it("seeds every business leaf once, with unique names in each group", () => {
    const { db } = personalSeeded();
    ensureBusinessCategories(db);
    for (const g of BUSINESS_GROUPS) {
      const names = g.leaves.map((l) => l.name);
      expect(new Set(names).size).toBe(names.length);
      for (const l of g.leaves) {
        const rows = db
          .select()
          .from(categories)
          .where(eq(categories.seedKey, businessSeedKey(g.key, l.name)))
          .all();
        expect(rows).toHaveLength(1);
        expect(rows[0].archived).toBe(false);
        expect(rows[0].kind).toBe(g.kind);
      }
    }
    // No business leaf may be called "Transfer": transfers find theirs by name.
    expect(
      db.select().from(categories).where(eq(categories.name, "Transfer")).all(),
    ).toHaveLength(1);
  });

  it("every starting rule points at a real business leaf", () => {
    const keys = new Set(
      BUSINESS_GROUPS.flatMap((g) =>
        g.leaves.map((l) => businessSeedKey(g.key, l.name)),
      ),
    );
    for (const r of BUSINESS_RULES)
      expect(keys.has(businessSeedKey(r.leaf[0], r.leaf[1]))).toBe(true);
  });

  it("maps P&L leaves to Schedule C lines", () => {
    expect(taxLineFor(businessSeedKey("tech", "Software & SaaS"))?.line).toBe(
      "27a",
    );
    expect(
      taxLineFor(businessSeedKey("travel", "Business meals (50%)"))?.line,
    ).toBe("24b");
    expect(taxLineFor(businessSeedKey("owner", "Owner draw"))).toBeNull();
    expect(taxLineFor("food/groceries")).toBeNull();
    expect(taxLineFor(null)).toBeNull();
  });
});
