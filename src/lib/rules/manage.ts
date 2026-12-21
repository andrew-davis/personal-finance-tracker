import { and, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { todayIso } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import {
  accounts,
  categories,
  merchantAliases,
  rules,
  transactions,
} from "@/lib/db/schema";
import {
  type AliasRow,
  loadAliases,
  resolveMerchant,
  validateAlias,
} from "@/lib/normalize/aliases";
import { loadCities } from "@/lib/normalize/cities";
import { matchRule, type RuleSpec } from "./engine";
import type {
  AliasTest,
  RuleInput,
  RuleListRow,
  RuleMatch,
  RuleTest,
} from "./types";

export { DEFAULT_USER_PRIORITY } from "./types";
export type { AliasTest, RuleInput, RuleListRow, RuleMatch, RuleTest };

export function listRules(db: Db): RuleListRow[] {
  const parent = alias(categories, "parent");
  return db
    .select({
      id: rules.id,
      priority: rules.priority,
      matchType: rules.matchType,
      pattern: rules.pattern,
      field: rules.field,
      direction: rules.direction,
      minCents: rules.minCents,
      maxCents: rules.maxCents,
      accountId: rules.accountId,
      accountName: accounts.name,
      categoryId: rules.categoryId,
      categoryName: categories.name,
      categoryColor: sql<string>`coalesce(${parent.color}, ${categories.color})`,
      parentName: parent.name,
      builtin: rules.builtin,
      enabled: rules.enabled,
      hitCount: rules.hitCount,
      lastHit: rules.lastHit,
    })
    .from(rules)
    .innerJoin(categories, eq(categories.id, rules.categoryId))
    .leftJoin(parent, eq(parent.id, categories.parentId))
    .leftJoin(accounts, eq(accounts.id, rules.accountId))
    .orderBy(rules.builtin, rules.priority, desc(rules.hitCount), rules.id)
    .all() as RuleListRow[];
}

/** The first problem with a rule as typed, or null when it can be saved. */
export function validateRule(
  input: Pick<RuleInput, "pattern" | "matchType" | "minCents" | "maxCents">,
): string | null {
  const p = input.pattern.trim();
  if (p.length < 2) return "Text to look for must be at least 2 characters.";
  if (input.matchType === "regex") {
    try {
      new RegExp(p, "i");
    } catch {
      return "That pattern is not a valid regular expression.";
    }
  }
  if (
    input.minCents != null &&
    input.maxCents != null &&
    input.minCents > input.maxCents
  )
    return "The smallest amount is larger than the largest.";
  return null;
}

function categoryExists(db: Db, id: number): boolean {
  return (
    db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, id))
      .get() !== undefined
  );
}

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export function createRule(db: Db, input: RuleInput): Result<{ id: number }> {
  const error = validateRule(input);
  if (error) return { ok: false, error };
  if (!categoryExists(db, input.categoryId))
    return { ok: false, error: "Pick a category." };
  const [row] = db
    .insert(rules)
    .values({ ...input, pattern: input.pattern.trim(), builtin: false })
    .returning({ id: rules.id })
    .all();
  return { ok: true, id: row.id };
}

function getRule(db: Db, id: number) {
  return db.select().from(rules).where(eq(rules.id, id)).get();
}

/** Built-in rules ship with the app and can only be turned on or off. */
export function updateRule(db: Db, id: number, input: RuleInput): Result {
  const rule = getRule(db, id);
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (rule.builtin)
    return { ok: false, error: "Built-in rules can only be turned off." };
  const error = validateRule(input);
  if (error) return { ok: false, error };
  if (!categoryExists(db, input.categoryId))
    return { ok: false, error: "Pick a category." };
  db.update(rules)
    .set({ ...input, pattern: input.pattern.trim() })
    .where(eq(rules.id, id))
    .run();
  return { ok: true };
}

export function setRuleEnabled(db: Db, id: number, enabled: boolean): Result {
  const res = db.update(rules).set({ enabled }).where(eq(rules.id, id)).run();
  return res.changes
    ? { ok: true }
    : { ok: false, error: "That rule no longer exists." };
}

/** Deletes a user rule; transactions it categorized keep their category. */
export function deleteRule(db: Db, id: number): Result {
  const rule = getRule(db, id);
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (rule.builtin)
    return {
      ok: false,
      error: "Built-in rules can be turned off, not deleted.",
    };
  db.delete(rules).where(eq(rules.id, id)).run();
  return { ok: true };
}

function matchingRows(
  db: Db,
  spec: RuleSpec,
  categoryId: number,
  includeReviewed: boolean,
) {
  const rows = db
    .select({
      id: transactions.id,
      date: transactions.date,
      merchant: transactions.merchant,
      rawDescription: transactions.rawDescription,
      amountCents: transactions.amountCents,
      accountId: transactions.accountId,
      accountName: accounts.name,
      categoryId: transactions.categoryId,
      categoryName: categories.name,
      reviewed: transactions.reviewed,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(eq(transactions.isTransfer, false))
    .orderBy(desc(transactions.date), desc(transactions.id))
    .all();
  return rows
    .filter((t) => matchRule(spec, t))
    .map(({ accountId: _a, ...t }) => ({
      ...t,
      wouldChange:
        t.categoryId !== categoryId && (includeReviewed || !t.reviewed),
    }));
}

/**
 * What a rule would do, without saving or applying it. Rows already marked
 * as transfers are never touched by a rule, so they are not counted.
 */
export function testRule(
  db: Db,
  spec: RuleSpec,
  categoryId: number,
  opts: { includeReviewed?: boolean; limit?: number } = {},
): RuleTest {
  const rows = matchingRows(db, spec, categoryId, !!opts.includeReviewed);
  const reviewedChanges = rows.filter(
    (t) => t.reviewed && t.categoryId !== categoryId,
  ).length;
  return {
    total: rows.length,
    changes: rows.filter((t) => t.wouldChange).length,
    reviewedChanges,
    sample: rows.slice(0, opts.limit ?? 25),
  };
}

/**
 * Puts every transaction a saved rule matches into its category, right now.
 * Rows you categorized by hand (`reviewed`) are left alone unless
 * `includeReviewed`; split transactions keep their splits either way.
 */
export function applyRuleNow(
  db: Db,
  id: number,
  opts: { includeReviewed?: boolean } = {},
): Result<{ changed: number }> {
  const rule = getRule(db, id);
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (!rule.enabled)
    return { ok: false, error: "Turn the rule on before applying it." };
  const rows = matchingRows(
    db,
    rule,
    rule.categoryId,
    !!opts.includeReviewed,
  ).filter((t) => t.wouldChange);
  db.transaction((tx) => {
    for (const t of rows)
      tx.update(transactions)
        .set({ categoryId: rule.categoryId })
        .where(eq(transactions.id, t.id))
        .run();
    if (rows.length)
      tx.update(rules)
        .set({
          hitCount: sql`${rules.hitCount} + ${rows.length}`,
          lastHit: todayIso(),
        })
        .where(eq(rules.id, id))
        .run();
  });
  return { ok: true, changed: rows.length };
}

/** A transaction's fields, to start a new rule from it. */
export function ruleDraftFromTransaction(
  db: Db,
  txnId: number,
): Partial<RuleInput> | null {
  const t = db
    .select({
      merchant: transactions.merchant,
      amountCents: transactions.amountCents,
      categoryId: transactions.categoryId,
    })
    .from(transactions)
    .where(eq(transactions.id, txnId))
    .get();
  if (!t) return null;
  return {
    pattern: t.merchant,
    field: "merchant",
    matchType: "contains",
    direction: t.amountCents < 0 ? "out" : "in",
    categoryId: t.categoryId ?? undefined,
  };
}

// ---- Merchant cleanup (merchant_aliases) -----------------------------------

export type AliasListRow = AliasRow & {
  /** Transactions whose merchant is this alias's name right now. */
  uses: number;
};

export function listAliases(db: Db): AliasListRow[] {
  const counts = new Map(
    db
      .select({ merchant: transactions.merchant, n: sql<number>`count(*)` })
      .from(transactions)
      .groupBy(transactions.merchant)
      .all()
      .map((r) => [r.merchant, r.n]),
  );
  return loadAliases(db).map((a) => ({
    ...a,
    uses: counts.get(a.merchant) ?? 0,
  }));
}

export type AliasInput = {
  pattern: string;
  matchType: "contains" | "regex";
  merchant: string;
};

/**
 * Which transactions would get a new merchant name if this cleanup were
 * saved (or, with `replaceId`, if that one were changed to this).
 */
export function testAlias(
  db: Db,
  input: AliasInput,
  opts: { replaceId?: number; limit?: number } = {},
): AliasTest {
  const draft: AliasRow = {
    id: opts.replaceId ?? -1,
    pattern: input.pattern.trim(),
    matchType: input.matchType,
    merchant: input.merchant.trim(),
    builtin: false,
  };
  const current = loadAliases(db);
  const next =
    opts.replaceId === undefined
      ? [draft, ...current]
      : current.map((a) => (a.id === opts.replaceId ? draft : a));
  const cities = loadCities(db);
  const rows = db
    .select({
      id: transactions.id,
      date: transactions.date,
      rawDescription: transactions.rawDescription,
      merchant: transactions.merchant,
    })
    .from(transactions)
    .orderBy(desc(transactions.date), desc(transactions.id))
    .all();
  const changed = [];
  for (const r of rows) {
    const to = resolveMerchant(r.rawDescription, next, cities);
    if (to !== r.merchant)
      changed.push({
        id: r.id,
        date: r.date,
        rawDescription: r.rawDescription,
        from: r.merchant,
        to,
      });
  }
  return {
    changes: changed.length,
    sample: changed.slice(0, opts.limit ?? 25),
  };
}

export function updateAlias(db: Db, id: number, input: AliasInput): Result {
  const row = db
    .select({ builtin: merchantAliases.builtin })
    .from(merchantAliases)
    .where(eq(merchantAliases.id, id))
    .get();
  if (!row) return { ok: false, error: "That cleanup no longer exists." };
  if (row.builtin)
    return { ok: false, error: "Built-in cleanups cannot be edited." };
  const error = validateAlias(input);
  if (error) return { ok: false, error };
  if (input.merchant.trim().length === 0)
    return { ok: false, error: "Give the merchant a name." };
  db.update(merchantAliases)
    .set({
      pattern: input.pattern.trim(),
      matchType: input.matchType,
      merchant: input.merchant.trim(),
    })
    .where(and(eq(merchantAliases.id, id), eq(merchantAliases.builtin, false)))
    .run();
  return { ok: true };
}
