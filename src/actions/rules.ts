"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import {
  createAlias,
  deleteAlias,
  reapplyMerchants,
} from "@/lib/normalize/aliases";
import { refreshRecurring } from "@/lib/recurring/refresh";
import { applyRules } from "@/lib/rules/engine";
import {
  type AliasTest,
  applyRuleNow,
  createRule,
  deleteRule,
  type RuleTest,
  setRuleEnabled,
  testAlias,
  testRule,
  updateAlias,
  updateRule,
} from "@/lib/rules/manage";

type Fail = { ok: false; error: string };

const id = z.number().int().positive();
const cents = z.number().int().nonnegative().nullable();

const ruleSchema = z.object({
  pattern: z.string().trim().min(2).max(200),
  field: z.enum(["merchant", "raw"]),
  matchType: z.enum(["contains", "regex"]),
  direction: z.enum(["in", "out", "any"]),
  categoryId: id,
  accountId: id.nullable(),
  minCents: cents,
  maxCents: cents,
  priority: z.number().int().min(0).max(1000),
});
export type RuleForm = z.infer<typeof ruleSchema>;

const aliasSchema = z.object({
  pattern: z.string().trim().min(2).max(200),
  matchType: z.enum(["contains", "regex"]),
  merchant: z.string().trim().min(1).max(60),
});
export type AliasForm = z.infer<typeof aliasSchema>;

const BAD_RULE: Fail = {
  ok: false,
  error: "Fill in the text to look for (2+ characters) and a category.",
};
const BAD_ALIAS: Fail = {
  ok: false,
  error: "Fill in the text to look for (2+ characters) and the merchant name.",
};

function refresh() {
  revalidatePath("/rules");
  revalidatePath("/review");
  revalidatePath("/transactions");
  revalidatePath("/home");
  revalidatePath("/insights");
  revalidatePath("/bills");
}

export async function testRuleAction(
  input: RuleForm,
  opts: { includeReviewed: boolean },
): Promise<({ ok: true } & RuleTest) | Fail> {
  const p = ruleSchema.safeParse(input);
  if (!p.success) return BAD_RULE;
  return {
    ok: true,
    ...testRule(getDb(), p.data, p.data.categoryId, opts),
  };
}

export async function saveRuleAction(
  ruleId: number | null,
  input: RuleForm,
): Promise<{ ok: true; id: number } | Fail> {
  const p = ruleSchema.safeParse(input);
  if (!p.success) return BAD_RULE;
  const db = getDb();
  if (ruleId === null) {
    const r = createRule(db, p.data);
    if (r.ok) refresh();
    return r;
  }
  const r = updateRule(db, ruleId, p.data);
  if (!r.ok) return r;
  refresh();
  return { ok: true, id: ruleId };
}

export async function setRuleEnabledAction(
  ruleId: number,
  enabled: boolean,
): Promise<{ ok: true } | Fail> {
  if (!id.safeParse(ruleId).success) return { ok: false, error: "Invalid id." };
  const r = setRuleEnabled(getDb(), ruleId, enabled);
  if (r.ok) refresh();
  return r;
}

export async function deleteRuleAction(
  ruleId: number,
): Promise<{ ok: true } | Fail> {
  if (!id.safeParse(ruleId).success) return { ok: false, error: "Invalid id." };
  const r = deleteRule(getDb(), ruleId);
  if (r.ok) refresh();
  return r;
}

export async function applyRuleAction(
  ruleId: number,
  opts: { includeReviewed: boolean },
): Promise<{ ok: true; changed: number } | Fail> {
  if (!id.safeParse(ruleId).success) return { ok: false, error: "Invalid id." };
  const db = getDb();
  const r = applyRuleNow(db, ruleId, opts);
  if (r.ok && r.changed) {
    refreshRecurring(db);
    refresh();
  }
  return r;
}

export async function testAliasAction(
  input: AliasForm,
  replaceId: number | null,
): Promise<({ ok: true } & AliasTest) | Fail> {
  const p = aliasSchema.safeParse(input);
  if (!p.success) return BAD_ALIAS;
  return {
    ok: true,
    ...testAlias(getDb(), p.data, { replaceId: replaceId ?? undefined }),
  };
}

export async function saveAliasAction(
  aliasId: number | null,
  input: AliasForm,
): Promise<{ ok: true; updated: number } | Fail> {
  const p = aliasSchema.safeParse(input);
  if (!p.success) return BAD_ALIAS;
  const db = getDb();
  let updated: number;
  if (aliasId === null) {
    try {
      updated = createAlias(db, p.data).updated;
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  } else {
    const r = updateAlias(db, aliasId, p.data);
    if (!r.ok) return r;
    updated = reapplyMerchants(db);
  }
  // A new merchant name can bring uncategorized rows under an existing rule.
  applyRules(db);
  refreshRecurring(db);
  refresh();
  return { ok: true, updated };
}

export async function deleteAliasAction(
  aliasId: number,
): Promise<{ ok: true; updated: number } | Fail> {
  if (!id.safeParse(aliasId).success)
    return { ok: false, error: "Invalid id." };
  const db = getDb();
  const updated = deleteAlias(db, aliasId);
  refreshRecurring(db);
  refresh();
  return { ok: true, updated };
}
