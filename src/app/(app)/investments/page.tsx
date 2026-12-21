import Link from "next/link";
import { InvestmentsView } from "@/components/finance/investments/InvestmentsView";
import { getDb } from "@/lib/db/client";
import { loadInvestments } from "@/lib/investments/load";

export const dynamic = "force-dynamic";

export default async function InvestmentsPage() {
  const view = loadInvestments(getDb());
  return (
    <>
      <h1 className="mb-2 text-title font-semibold">Investments</h1>
      <p className="mb-6 max-w-3xl text-body text-ink-2">
        What each investment account holds, as of its last sync. Gain is value
        minus what you paid; accounts that do not report a cost (most workplace
        plans) show value only.
      </p>
      {view.accounts.length === 0 ? (
        <p className="text-body text-ink-2">
          No holdings yet. They arrive with the next bank sync from{" "}
          <Link href="/settings" className="underline">
            Settings → Connections
          </Link>
          , for institutions that report positions.
        </p>
      ) : (
        <InvestmentsView view={view} />
      )}
    </>
  );
}
