import { PillLinks, ReportsNav } from "@/components/finance/reports/ReportsNav";
import { Card } from "@/components/ui/card";
import { todayIso } from "@/lib/dates";
import { getDb } from "@/lib/db/client";
import { formatCents } from "@/lib/money";
import {
  isPeriodKey,
  PERIOD_KEYS,
  PERIOD_LABEL,
  resolvePeriod,
} from "@/lib/reports/periods";
import { type Party, partiesFor } from "@/lib/reports/tax";

export const dynamic = "force-dynamic";

function PartyTable({ title, parties }: { title: string; parties: Party[] }) {
  const total = parties.reduce((s, p) => s + p.cents, 0);
  return (
    <Card>
      <h2 className="mb-2 text-headline font-semibold">{title}</h2>
      <table className="w-full text-body">
        <thead>
          <tr className="text-caption text-ink-2">
            <th className="text-left font-medium">Name</th>
            <th className="w-16 text-right font-medium">Count</th>
            <th className="w-32 text-right font-medium">Amount</th>
            <th className="w-16 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody>
          {parties.length === 0 && (
            <tr>
              <td colSpan={4} className="py-1.5 text-ink-3">
                Nothing in this period.
              </td>
            </tr>
          )}
          {parties.map((p) => (
            <tr key={p.name} className="border-b border-line last:border-0">
              <td className="py-1.5">{p.name}</td>
              <td className="tnum py-1.5 text-right text-ink-2">{p.count}</td>
              <td className="tnum py-1.5 text-right">{formatCents(p.cents)}</td>
              <td className="tnum py-1.5 text-right text-ink-2">
                {total > 0 ? `${Math.round((p.cents / total) * 100)}%` : ""}
              </td>
            </tr>
          ))}
          {parties.length > 0 && (
            <tr className="border-t-2 border-line font-semibold">
              <td className="pt-3">Total</td>
              <td />
              <td className="tnum pt-3 text-right">{formatCents(total)}</td>
              <td />
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  );
}

export default async function PartiesPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const { period: raw } = await searchParams;
  const key = isPeriodKey(raw) ? raw : "ytd";
  const period = resolvePeriod(key, todayIso());
  const { customers, vendors } = partiesFor(getDb(), period);
  return (
    <>
      <ReportsNav active="/reports/parties">
        <PillLinks
          label="Period"
          items={PERIOD_KEYS.map((k) => ({
            href: `/reports/parties?period=${k}`,
            label: PERIOD_LABEL[k],
            active: k === key,
          }))}
        />
      </ReportsNav>
      <div className="grid grid-cols-2 gap-6">
        <PartyTable title="Income by customer" parties={customers} />
        <PartyTable title="Expenses by vendor" parties={vendors} />
      </div>
    </>
  );
}
