"use client";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import {
  type AliasForm,
  deleteAliasAction,
  saveAliasAction,
  testAliasAction,
} from "@/actions/rules";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AliasListRow } from "@/lib/rules/manage";
import type { AliasTest } from "@/lib/rules/types";

const sel =
  "h-10 rounded-control border border-line bg-card px-3 text-body text-ink";

function AliasEditor({
  aliasId,
  initial,
  onDone,
}: {
  aliasId: number | null;
  initial: AliasForm;
  onDone: () => void;
}) {
  const uid = useId();
  const router = useRouter();
  const [d, setD] = useState(initial);
  const [test, setTest] = useState<AliasTest | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof AliasForm>(k: K, v: AliasForm[K]) => {
    setD((prev) => ({ ...prev, [k]: v }));
    setTest(null);
  };

  async function runTest() {
    setBusy(true);
    try {
      const r = await testAliasAction(d, aliasId);
      if (!r.ok) return toast.error(r.error);
      setTest(r);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    try {
      const r = await saveAliasAction(aliasId, d);
      if (!r.ok) return toast.error(r.error);
      toast.success(
        `Saved. ${r.updated} transaction${r.updated === 1 ? "" : "s"} renamed.`,
      );
      router.refresh();
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-6 rounded-control border border-line p-4">
      <div className="grid gap-3 md:grid-cols-3">
        <label htmlFor={`${uid}-1`} className="grid gap-1 text-caption">
          When the bank text contains
          <Input
            id={`${uid}-1`}
            value={d.pattern}
            onChange={(e) => set("pattern", e.target.value)}
            placeholder="e.g. pennymac"
            autoFocus
          />
        </label>
        <label className="grid gap-1 text-caption">
          Match
          <select
            className={sel}
            value={d.matchType}
            onChange={(e) =>
              set("matchType", e.target.value as AliasForm["matchType"])
            }
          >
            <option value="contains">Contains these words</option>
            <option value="regex">Pattern (regular expression)</option>
          </select>
        </label>
        <label htmlFor={`${uid}-2`} className="grid gap-1 text-caption">
          Show the merchant as
          <Input
            id={`${uid}-2`}
            value={d.merchant}
            onChange={(e) => set("merchant", e.target.value)}
            placeholder="e.g. PennyMac"
          />
        </label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={runTest}>
          Test
        </Button>
        <Button disabled={busy} onClick={save}>
          Save
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
      </div>
      {test && (
        <div className="mt-4 rounded-control border border-line p-3">
          <p className="mb-2 text-body">
            Would rename <b>{test.changes}</b> transaction
            {test.changes === 1 ? "" : "s"}.
          </p>
          <table className="w-full text-caption">
            <tbody>
              {test.sample.map((t) => (
                <tr key={t.id} className="border-b border-line last:border-0">
                  <td className="tnum w-24 py-1 text-ink-2">{t.date}</td>
                  <td className="py-1 text-ink-2">{t.rawDescription}</td>
                  <td className="py-1">
                    {t.from} → <b>{t.to}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AliasesCard({ aliases }: { aliases: AliasListRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{
    id: number | null;
    initial: AliasForm;
  } | null>(null);
  const [showBuiltin, setShowBuiltin] = useState(false);
  const shown = aliases.filter((a) => showBuiltin || !a.builtin);

  async function remove(a: AliasListRow) {
    const r = await deleteAliasAction(a.id);
    if (!r.ok) return toast.error(r.error);
    toast.success(
      `Deleted. ${r.updated} transaction${r.updated === 1 ? "" : "s"} renamed back.`,
    );
    router.refresh();
  }

  return (
    <Card>
      <div className="mb-1 flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-headline font-semibold">
          Merchant cleanup
        </h2>
        <label className="flex items-center gap-2 text-caption">
          <input
            type="checkbox"
            checked={showBuiltin}
            onChange={(e) => setShowBuiltin(e.target.checked)}
          />
          Show built-in
        </label>
        <Button
          onClick={() =>
            setEditing({
              id: null,
              initial: { pattern: "", matchType: "contains", merchant: "" },
            })
          }
        >
          New cleanup
        </Button>
      </div>
      <p className="mb-4 text-caption text-ink-2">
        Turns messy bank text into a clean merchant name, so rules and reports
        group it properly. Runs before the category rules.
      </p>
      {editing && (
        <AliasEditor
          key={editing.id ?? "new"}
          aliasId={editing.id}
          initial={editing.initial}
          onDone={() => setEditing(null)}
        />
      )}
      <table className="w-full text-body">
        <thead>
          <tr className="border-b border-line text-left text-caption text-ink-2">
            <th className="py-2 pr-2 font-medium">Bank text contains</th>
            <th className="py-2 pr-2 font-medium">Shown as</th>
            <th className="py-2 pr-2 text-right font-medium">Transactions</th>
            <th className="py-2 font-medium" />
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr>
              <td colSpan={4} className="py-3 text-ink-3">
                No cleanups of your own yet.
              </td>
            </tr>
          )}
          {shown.map((a) => (
            <tr key={a.id} className="border-b border-line last:border-0">
              <td className="py-2 pr-2">
                {a.pattern}
                <span className="ml-2 text-micro text-ink-3">
                  {a.matchType === "regex" && "pattern"}
                  {a.builtin && " built-in"}
                </span>
              </td>
              <td className="py-2 pr-2 font-medium">{a.merchant}</td>
              <td className="tnum py-2 pr-2 text-right text-caption text-ink-2">
                {a.uses}
              </td>
              <td className="py-2 text-right whitespace-nowrap">
                {!a.builtin && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setEditing({
                          id: a.id,
                          initial: {
                            pattern: a.pattern,
                            matchType: a.matchType,
                            merchant: a.merchant,
                          },
                        })
                      }
                    >
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(a)}>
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
