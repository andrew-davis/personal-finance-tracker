"use client";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import {
  applyRuleAction,
  deleteRuleAction,
  type RuleForm,
  saveRuleAction,
  setRuleEnabledAction,
  testRuleAction,
} from "@/actions/rules";
import { CategoryChip } from "@/components/finance/CategoryChip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatCents, parseAmountToCents } from "@/lib/money";
import {
  DEFAULT_USER_PRIORITY,
  type RuleInput,
  type RuleListRow,
  type RuleTest,
} from "@/lib/rules/types";

type CategoryOption = {
  id: number;
  name: string;
  color: string;
  parentName: string | null;
};
type AccountOption = { id: number; name: string };

const sel =
  "h-10 rounded-control border border-line bg-card px-3 text-body text-ink";

const DIRECTION_LABEL = { in: "Money in", out: "Money out", any: "Either" };
const FIELD_LABEL = { merchant: "Merchant", raw: "Bank text" };

/** The form's text fields, before they are parsed into a rule. */
type Draft = {
  pattern: string;
  field: "merchant" | "raw";
  matchType: "contains" | "regex";
  direction: "in" | "out" | "any";
  categoryId: string;
  accountId: string;
  min: string;
  max: string;
  priority: string;
};

const centsText = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2));

function draftFrom(r: Partial<RuleInput> | null): Draft {
  return {
    pattern: r?.pattern ?? "",
    field: r?.field ?? "merchant",
    matchType: r?.matchType ?? "contains",
    direction: r?.direction ?? "out",
    categoryId: r?.categoryId ? String(r.categoryId) : "",
    accountId: r?.accountId ? String(r.accountId) : "",
    min: centsText(r?.minCents ?? null),
    max: centsText(r?.maxCents ?? null),
    priority: String(r?.priority ?? DEFAULT_USER_PRIORITY),
  };
}

function parseDraft(d: Draft): RuleForm | string {
  const categoryId = Number(d.categoryId);
  if (!categoryId) return "Pick a category.";
  const amount = (s: string) => {
    if (s.trim() === "") return null;
    const c = parseAmountToCents(s);
    return c === null ? undefined : Math.abs(c);
  };
  const minCents = amount(d.min);
  const maxCents = amount(d.max);
  if (minCents === undefined || maxCents === undefined)
    return "Amounts must be numbers, like 25 or 25.00.";
  const priority = Number(d.priority);
  if (!Number.isInteger(priority) || priority < 0 || priority > 1000)
    return "Priority is a whole number from 0 to 1000.";
  return {
    pattern: d.pattern.trim(),
    field: d.field,
    matchType: d.matchType,
    direction: d.direction,
    categoryId,
    accountId: d.accountId ? Number(d.accountId) : null,
    minCents,
    maxCents,
    priority,
  };
}

function describeAmount(r: RuleListRow): string | null {
  if (r.minCents == null && r.maxCents == null) return null;
  if (r.minCents != null && r.maxCents != null)
    return r.minCents === r.maxCents
      ? formatCents(r.minCents)
      : `${formatCents(r.minCents)} to ${formatCents(r.maxCents)}`;
  return r.minCents != null
    ? `${formatCents(r.minCents)} or more`
    : `up to ${formatCents(r.maxCents ?? 0)}`;
}

function TestResult({ test }: { test: RuleTest }) {
  return (
    <div className="mt-4 rounded-control border border-line p-3">
      <p className="mb-2 text-body">
        Matches <b>{test.total}</b> transaction{test.total === 1 ? "" : "s"}.
        Apply would change <b>{test.changes}</b>
        {test.reviewedChanges > 0 &&
          `, plus ${test.reviewedChanges} you categorized by hand`}
        .
      </p>
      {test.sample.length > 0 && (
        <table className="w-full text-caption">
          <tbody>
            {test.sample.map((t) => (
              <tr key={t.id} className="border-b border-line last:border-0">
                <td className="tnum w-24 py-1 text-ink-2">{t.date}</td>
                <td className="py-1">
                  {t.merchant}
                  <span className="ml-2 text-micro text-ink-3">
                    {t.accountName}
                  </span>
                </td>
                <td className="py-1 text-ink-2">
                  {t.categoryName ?? "Uncategorized"}
                  {t.wouldChange && " → changes"}
                </td>
                <td className="tnum w-28 py-1 text-right">
                  {formatCents(t.amountCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {test.total > test.sample.length && (
        <p className="mt-1 text-micro text-ink-3">
          Showing the newest {test.sample.length}.
        </p>
      )}
    </div>
  );
}

function RuleEditor({
  ruleId,
  initial,
  categories,
  accounts,
  onDone,
}: {
  ruleId: number | null;
  initial: Draft;
  categories: CategoryOption[];
  accounts: AccountOption[];
  onDone: () => void;
}) {
  const uid = useId();
  const router = useRouter();
  const [d, setD] = useState(initial);
  const [includeReviewed, setIncludeReviewed] = useState(false);
  const [test, setTest] = useState<RuleTest | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((prev) => ({ ...prev, [k]: v }));
    setTest(null);
  };

  async function runTest() {
    const form = parseDraft(d);
    if (typeof form === "string") return toast.error(form);
    setBusy(true);
    try {
      const r = await testRuleAction(form, { includeReviewed });
      if (!r.ok) return toast.error(r.error);
      setTest(r);
    } finally {
      setBusy(false);
    }
  }

  async function save(apply: boolean) {
    const form = parseDraft(d);
    if (typeof form === "string") return toast.error(form);
    setBusy(true);
    try {
      const saved = await saveRuleAction(ruleId, form);
      if (!saved.ok) return toast.error(saved.error);
      if (apply) {
        const r = await applyRuleAction(saved.id, { includeReviewed });
        if (!r.ok) return toast.error(r.error);
        toast.success(
          `Rule saved and applied to ${r.changed} transaction${r.changed === 1 ? "" : "s"}.`,
        );
      } else toast.success("Rule saved.");
      router.refresh();
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-6 rounded-control border border-line p-4">
      <h3 className="mb-3 text-body font-semibold">
        {ruleId === null ? "New rule" : "Edit rule"}
      </h3>
      <div className="grid gap-3 md:grid-cols-2">
        <label htmlFor={`${uid}-1`} className="grid gap-1 text-caption">
          Text to look for
          <Input
            id={`${uid}-1`}
            value={d.pattern}
            onChange={(e) => set("pattern", e.target.value)}
            placeholder="e.g. PennyMac"
            autoFocus
          />
        </label>
        <label className="grid gap-1 text-caption">
          Category
          <select
            className={sel}
            value={d.categoryId}
            onChange={(e) => set("categoryId", e.target.value)}
          >
            <option value="">Pick a category…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.parentName ? `${c.parentName} › ${c.name}` : c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-caption">
          Look in
          <select
            className={sel}
            value={d.field}
            onChange={(e) => set("field", e.target.value as Draft["field"])}
          >
            <option value="merchant">Merchant name (cleaned up)</option>
            <option value="raw">Bank text (as the bank sent it)</option>
          </select>
        </label>
        <label className="grid gap-1 text-caption">
          Match
          <select
            className={sel}
            value={d.matchType}
            onChange={(e) =>
              set("matchType", e.target.value as Draft["matchType"])
            }
          >
            <option value="contains">Contains these words</option>
            <option value="regex">Pattern (regular expression)</option>
          </select>
        </label>
        <label className="grid gap-1 text-caption">
          Money
          <select
            className={sel}
            value={d.direction}
            onChange={(e) =>
              set("direction", e.target.value as Draft["direction"])
            }
          >
            <option value="out">Money out (spending)</option>
            <option value="in">Money in (deposits)</option>
            <option value="any">Either</option>
          </select>
        </label>
        <label className="grid gap-1 text-caption">
          Account (optional)
          <select
            className={sel}
            value={d.accountId}
            onChange={(e) => set("accountId", e.target.value)}
          >
            <option value="">Any account</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label htmlFor={`${uid}-2`} className="grid gap-1 text-caption">
            Amount from (optional)
            <Input
              id={`${uid}-2`}
              inputMode="decimal"
              value={d.min}
              onChange={(e) => set("min", e.target.value)}
            />
          </label>
          <label htmlFor={`${uid}-3`} className="grid gap-1 text-caption">
            Amount to (optional)
            <Input
              id={`${uid}-3`}
              inputMode="decimal"
              value={d.max}
              onChange={(e) => set("max", e.target.value)}
            />
          </label>
        </div>
        <label htmlFor={`${uid}-4`} className="grid gap-1 text-caption">
          Priority (lower runs first; built-in rules are 100)
          <Input
            id={`${uid}-4`}
            inputMode="numeric"
            value={d.priority}
            onChange={(e) => set("priority", e.target.value)}
          />
        </label>
      </div>
      <label className="mt-3 flex items-center gap-2 text-caption">
        <input
          type="checkbox"
          checked={includeReviewed}
          onChange={(e) => {
            setIncludeReviewed(e.target.checked);
            setTest(null);
          }}
        />
        When applying, also change transactions I categorized by hand
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={runTest}>
          Test
        </Button>
        <Button disabled={busy} onClick={() => save(false)}>
          Save
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => save(true)}>
          Save and apply now
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
      </div>
      {test && <TestResult test={test} />}
    </div>
  );
}

export function RulesCard({
  rules,
  categories,
  accounts,
  draft,
}: {
  rules: RuleListRow[];
  categories: CategoryOption[];
  accounts: AccountOption[];
  /** Pre-filled from a transaction (`/rules?txn=…`). */
  draft: Partial<RuleInput> | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<{
    id: number | null;
    initial: Draft;
  } | null>(draft ? { id: null, initial: draftFrom(draft) } : null);
  const [showBuiltin, setShowBuiltin] = useState(false);
  const [q, setQ] = useState("");

  const needle = q.trim().toLowerCase();
  const shown = rules.filter(
    (r) =>
      (showBuiltin || !r.builtin) &&
      (!needle ||
        `${r.pattern} ${r.parentName ?? ""} ${r.categoryName}`
          .toLowerCase()
          .includes(needle)),
  );
  const builtinCount = rules.filter((r) => r.builtin).length;

  async function toggle(r: RuleListRow) {
    const res = await setRuleEnabledAction(r.id, !r.enabled);
    if (!res.ok) return toast.error(res.error);
    router.refresh();
  }
  async function remove(r: RuleListRow) {
    const res = await deleteRuleAction(r.id);
    if (!res.ok) return toast.error(res.error);
    toast.success(`Deleted the rule for “${r.pattern}”.`);
    router.refresh();
  }
  async function apply(r: RuleListRow) {
    const res = await applyRuleAction(r.id, { includeReviewed: false });
    if (!res.ok) return toast.error(res.error);
    toast.success(
      `Applied to ${res.changed} transaction${res.changed === 1 ? "" : "s"}.`,
    );
    router.refresh();
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-headline font-semibold">Category rules</h2>
        <Input
          className="w-56"
          placeholder="Search rules"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label className="flex items-center gap-2 text-caption">
          <input
            type="checkbox"
            checked={showBuiltin}
            onChange={(e) => setShowBuiltin(e.target.checked)}
          />
          Show {builtinCount} built-in
        </label>
        <Button
          onClick={() => setEditing({ id: null, initial: draftFrom(null) })}
        >
          New rule
        </Button>
      </div>
      {editing && (
        <RuleEditor
          key={editing.id ?? "new"}
          ruleId={editing.id}
          initial={editing.initial}
          categories={categories}
          accounts={accounts}
          onDone={() => setEditing(null)}
        />
      )}
      <table className="w-full text-body">
        <thead>
          <tr className="border-b border-line text-left text-caption text-ink-2">
            <th className="py-2 pr-2 font-medium">On</th>
            <th className="py-2 pr-2 font-medium">Looks for</th>
            <th className="py-2 pr-2 font-medium">Category</th>
            <th className="py-2 pr-2 font-medium">Limits</th>
            <th className="py-2 pr-2 text-right font-medium">Matched</th>
            <th className="py-2 font-medium" />
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr>
              <td colSpan={6} className="py-3 text-ink-3">
                {needle
                  ? "No rules match."
                  : "No rules of your own yet. Categorize something in Review, or add one here."}
              </td>
            </tr>
          )}
          {shown.map((r) => (
            <tr
              key={r.id}
              className={`border-b border-line last:border-0 ${r.enabled ? "" : "opacity-50"}`}
            >
              <td className="py-2 pr-2">
                <input
                  type="checkbox"
                  aria-label={r.enabled ? "Turn rule off" : "Turn rule on"}
                  checked={r.enabled}
                  onChange={() => toggle(r)}
                />
              </td>
              <td className="py-2 pr-2">
                <span className="font-medium">{r.pattern}</span>
                <span className="ml-2 text-micro text-ink-3">
                  {FIELD_LABEL[r.field]}
                  {r.matchType === "regex" && " · pattern"}
                  {r.builtin && " · built-in"}
                </span>
              </td>
              <td className="py-2 pr-2">
                <CategoryChip
                  name={
                    r.parentName
                      ? `${r.parentName} › ${r.categoryName}`
                      : r.categoryName
                  }
                  color={r.categoryColor}
                />
              </td>
              <td className="py-2 pr-2 text-caption text-ink-2">
                {[
                  DIRECTION_LABEL[r.direction],
                  r.accountName,
                  describeAmount(r),
                  r.priority !== DEFAULT_USER_PRIORITY &&
                    `priority ${r.priority}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </td>
              <td className="tnum py-2 pr-2 text-right text-caption text-ink-2">
                {r.hitCount}
                {r.lastHit && (
                  <span className="block text-micro text-ink-3">
                    last {r.lastHit}
                  </span>
                )}
              </td>
              <td className="py-2 text-right whitespace-nowrap">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!r.enabled}
                  onClick={() => apply(r)}
                >
                  Apply
                </Button>
                {!r.builtin && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setEditing({ id: r.id, initial: draftFrom(r) })
                      }
                    >
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(r)}>
                      Delete
                    </Button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
