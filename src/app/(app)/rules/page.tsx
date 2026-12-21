import { listAccounts } from "@/actions/accounts";
import { listCategoryOptions } from "@/actions/transactions";
import { AliasesCard } from "@/components/finance/rules/AliasesCard";
import { RulesCard } from "@/components/finance/rules/RulesCard";
import { getDb } from "@/lib/db/client";
import {
  listAliases,
  listRules,
  ruleDraftFromTransaction,
} from "@/lib/rules/manage";
import { parseIdParam } from "@/lib/sqlLike";

export const dynamic = "force-dynamic";

export default async function RulesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const db = getDb();
  const txnId = parseIdParam(sp.txn);
  const draft =
    txnId === undefined ? null : ruleDraftFromTransaction(db, txnId);
  const [categories, accounts] = await Promise.all([
    listCategoryOptions(),
    listAccounts(),
  ]);
  return (
    <>
      <h1 className="mb-2 text-title font-semibold">Rules</h1>
      <p className="mb-6 max-w-3xl text-body text-ink-2">
        Rules put new transactions into a category as they arrive. The first
        matching rule wins, lowest priority number first. Rows you categorized
        by hand are left alone unless you ask.
      </p>
      <div className="grid gap-6">
        <RulesCard
          rules={listRules(db)}
          categories={categories}
          accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
          draft={draft}
        />
        <AliasesCard aliases={listAliases(db)} />
      </div>
    </>
  );
}
