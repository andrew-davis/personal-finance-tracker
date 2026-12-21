import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  ensureDefaultCategories,
  findCategoryId,
} from "@/lib/categories/ensure";
import { openDb } from "@/lib/db/client";
import { accounts, rules, transactions } from "@/lib/db/schema";
import { createAlias } from "@/lib/normalize/aliases";
import { ensureBuiltinRules } from "@/lib/rules/builtin";
import {
  applyRuleNow,
  createRule,
  DEFAULT_USER_PRIORITY,
  deleteRule,
  listAliases,
  listRules,
  type RuleInput,
  ruleDraftFromTransaction,
  setRuleEnabled,
  testAlias,
  testRule,
  updateAlias,
  updateRule,
  validateRule,
} from "@/lib/rules/manage";

type Db = ReturnType<typeof openDb>;

function cat(db: Db, name: string): number {
  const id = findCategoryId(db, name);
  if (id === undefined) throw new Error(`missing category ${name}`);
  return id;
}

function seed() {
  const db = openDb(":memory:");
  ensureDefaultCategories(db);
  const [chk] = db
    .insert(accounts)
    .values({ name: "Checking", type: "checking" })
    .returning()
    .all();
  const groceries = cat(db, "Groceries");
  db.insert(transactions)
    .values([
      {
        accountId: chk.id,
        date: "2026-03-01",
        amountCents: -180000,
        rawDescription: "ACME MORTGAGE ~ Future Amount ~ Tran: ACHDW",
        merchant: "Acme Mortgage Future Amount Tran Achdw",
        dedupeHash: "1",
      },
      {
        accountId: chk.id,
        date: "2026-04-01",
        amountCents: -180000,
        rawDescription: "ACME MORTGAGE ~ Future Amount ~ Tran: ACHDW",
        merchant: "Acme Mortgage Future Amount Tran Achdw",
        dedupeHash: "2",
        // Categorized by hand: rules leave it alone unless asked.
        categoryId: groceries,
        reviewed: true,
      },
      {
        accountId: chk.id,
        date: "2026-04-02",
        amountCents: 5000,
        rawDescription: "ACME MORTGAGE ESCROW REFUND",
        merchant: "Acme Mortgage Escrow Refund",
        dedupeHash: "3",
      },
      {
        accountId: chk.id,
        date: "2026-04-03",
        amountCents: -2500,
        rawDescription: "CORNER STORE",
        merchant: "Corner Store",
        dedupeHash: "4",
      },
    ])
    .run();
  return { db, chk };
}

function input(db: Db, over: Partial<RuleInput> = {}): RuleInput {
  return {
    pattern: "acme mortgage",
    field: "merchant",
    matchType: "contains",
    direction: "out",
    categoryId: cat(db, "Rent/Mortgage"),
    accountId: null,
    minCents: null,
    maxCents: null,
    priority: DEFAULT_USER_PRIORITY,
    ...over,
  };
}

describe("validateRule", () => {
  it("needs two characters, a valid regex and a sane amount range", () => {
    const base = { matchType: "contains", minCents: null, maxCents: null };
    expect(validateRule({ ...base, pattern: " a " } as never)).toMatch(/2/);
    expect(
      validateRule({ ...base, pattern: "a(b", matchType: "regex" } as never),
    ).toMatch(/regular expression/);
    expect(
      validateRule({
        ...base,
        pattern: "ok",
        minCents: 10,
        maxCents: 5,
      } as never),
    ).toMatch(/larger/);
    expect(validateRule({ ...base, pattern: "ok" } as never)).toBeNull();
  });
});

describe("rule CRUD", () => {
  it("creates, lists, edits, disables and deletes a user rule", () => {
    const { db } = seed();
    const made = createRule(db, input(db));
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    let row = listRules(db).find((r) => r.id === made.id);
    expect(row).toMatchObject({
      pattern: "acme mortgage",
      categoryName: "Rent/Mortgage",
      builtin: false,
      enabled: true,
    });
    expect(updateRule(db, made.id, input(db, { pattern: "acme" })).ok).toBe(
      true,
    );
    expect(setRuleEnabled(db, made.id, false).ok).toBe(true);
    row = listRules(db).find((r) => r.id === made.id);
    expect(row).toMatchObject({ pattern: "acme", enabled: false });
    expect(deleteRule(db, made.id).ok).toBe(true);
    expect(listRules(db).some((r) => r.id === made.id)).toBe(false);
  });

  it("refuses to edit or delete a built-in rule but can turn it off", () => {
    const { db } = seed();
    ensureBuiltinRules(db);
    const builtin = listRules(db).find((r) => r.builtin);
    if (!builtin) throw new Error("no builtin rules");
    expect(updateRule(db, builtin.id, input(db)).ok).toBe(false);
    expect(deleteRule(db, builtin.id).ok).toBe(false);
    expect(setRuleEnabled(db, builtin.id, false).ok).toBe(true);
  });

  it("user rules list before built-in ones", () => {
    const { db } = seed();
    ensureBuiltinRules(db);
    createRule(db, input(db));
    expect(listRules(db)[0].builtin).toBe(false);
  });
});

describe("testRule and applyRuleNow", () => {
  it("counts matches, respects direction, and skips hand-categorized rows", () => {
    const { db } = seed();
    const spec = input(db);
    const t = testRule(db, spec, spec.categoryId);
    // The escrow refund is money in, so a money-out rule skips it.
    expect(t.total).toBe(2);
    expect(t.changes).toBe(1);
    expect(t.reviewedChanges).toBe(1);
    expect(t.sample[0].date).toBe("2026-04-01");
    const all = testRule(db, spec, spec.categoryId, { includeReviewed: true });
    expect(all.changes).toBe(2);
  });

  it("applies a saved rule and bumps its hit count", () => {
    const { db } = seed();
    const made = createRule(db, input(db));
    if (!made.ok) throw new Error(made.error);
    const r = applyRuleNow(db, made.id);
    expect(r).toEqual({ ok: true, changed: 1 });
    const mortgage = cat(db, "Rent/Mortgage");
    const cats = db
      .select({ c: transactions.categoryId, d: transactions.date })
      .from(transactions)
      .all();
    expect(cats.find((x) => x.d === "2026-03-01")?.c).toBe(mortgage);
    expect(cats.find((x) => x.d === "2026-04-01")?.c).toBe(
      cat(db, "Groceries"),
    );
    const rule = db.select().from(rules).where(eq(rules.id, made.id)).get();
    expect(rule?.hitCount).toBe(1);

    const again = applyRuleNow(db, made.id, { includeReviewed: true });
    expect(again).toEqual({ ok: true, changed: 1 });
  });

  it("will not apply a rule that is turned off", () => {
    const { db } = seed();
    const made = createRule(db, input(db));
    if (!made.ok) throw new Error(made.error);
    setRuleEnabled(db, made.id, false);
    expect(applyRuleNow(db, made.id).ok).toBe(false);
  });

  it("drafts a rule from a transaction", () => {
    const { db } = seed();
    const t = db.select().from(transactions).all()[0];
    expect(ruleDraftFromTransaction(db, t.id)).toMatchObject({
      pattern: t.merchant,
      field: "merchant",
      direction: "out",
    });
    expect(ruleDraftFromTransaction(db, 9999)).toBeNull();
  });
});

describe("merchant cleanup", () => {
  it("previews and edits a cleanup", () => {
    const { db } = seed();
    const preview = testAlias(db, {
      pattern: "acme mortgage",
      matchType: "contains",
      merchant: "Acme Mortgage",
    });
    expect(preview.changes).toBe(3);
    expect(preview.sample[0].to).toBe("Acme Mortgage");

    const { id } = createAlias(db, {
      pattern: "acme mortgage",
      merchant: "Acme Mortgage",
    });
    expect(listAliases(db).find((a) => a.id === id)?.uses).toBe(3);
    expect(
      updateAlias(db, id, {
        pattern: "acme mortgage",
        matchType: "contains",
        merchant: "Acme Home Loans",
      }).ok,
    ).toBe(true);
    const edited = testAlias(
      db,
      { pattern: "acme mortgage", matchType: "contains", merchant: "Acme" },
      { replaceId: id },
    );
    expect(edited.changes).toBe(3);
  });
});
