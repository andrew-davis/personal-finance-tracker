import { MonthlyBarsChart } from "@/components/finance/charts/MonthlyBarsChart";
import { PillLinks, ReportsNav } from "@/components/finance/reports/ReportsNav";
import { ReportTable } from "@/components/finance/reports/ReportTable";
import { Card } from "@/components/ui/card";
import { todayIso } from "@/lib/dates";
import { getDb } from "@/lib/db/client";
import { formatCents } from "@/lib/money";
import { cashFlow } from "@/lib/reports/cash";
import {
  isPeriodKey,
  PERIOD_KEYS,
  PERIOD_LABEL,
  resolvePeriod,
} from "@/lib/reports/periods";
import { cashFlowSeries, chartMonths } from "@/lib/reports/series";

export const dynamic = "force-dynamic";

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

export default async function CashFlowPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const { period: raw } = await searchParams;
  const key = isPeriodKey(raw) ? raw : "ytd";
  const period = resolvePeriod(key, todayIso());
  const cf = cashFlow(getDb(), period);
  const series = cashFlowSeries(getDb(), chartMonths("12m", todayIso()));
  const net =
    cf.sections.operating.cents +
    cf.sections.investing.cents +
    cf.sections.financing.cents;
  const gap = cf.endCents - cf.startCents - net;
  const estimated = cf.accounts.some((a) => !a.anchored);
  return (
    <>
      <ReportsNav active="/reports/cash-flow">
        <PillLinks
          label="Period"
          items={PERIOD_KEYS.map((k) => ({
            href: `/reports/cash-flow?period=${k}`,
            label: PERIOD_LABEL[k],
            active: k === key,
          }))}
        />
      </ReportsNav>
      <p className="mb-4 text-caption text-ink-2">
        Cash in checking and savings from {fmtDate(period.from)} to{" "}
        {fmtDate(period.to)}. Card purchases count when the card is paid.
      </p>
      <Card className="mb-6">
        <h2 className="mb-3 text-headline font-semibold">Last 12 months</h2>
        <MonthlyBarsChart
          data={series}
          aLabel="Inflow"
          bLabel="Outflow"
          mirror
          showNet
        />
      </Card>
      <div className="mb-6 grid grid-cols-4 gap-6">
        {[
          ["Starting cash", cf.startCents],
          ["Money in", cf.inCents],
          ["Money out", -cf.outCents],
          ["Ending cash", cf.endCents],
        ].map(([label, cents]) => (
          <Card key={label as string}>
            <div className="text-caption text-ink-2">{label}</div>
            <div className="tnum text-headline font-semibold">
              {formatCents(cents as number)}
            </div>
          </Card>
        ))}
      </div>
      <ReportTable
        title="Operating"
        lines={cf.sections.operating.rows}
        total={{
          label: "Net cash from operating",
          cents: cf.sections.operating.cents,
        }}
      />
      <ReportTable
        title="Investing"
        lines={cf.sections.investing.rows}
        total={{
          label: "Net cash from investing",
          cents: cf.sections.investing.cents,
        }}
      />
      <ReportTable
        title="Financing"
        lines={cf.sections.financing.rows}
        total={{
          label: "Net cash from financing",
          cents: cf.sections.financing.cents,
        }}
      />
      <ReportTable
        title="Cash by account"
        lines={cf.accounts.flatMap((a) => [
          {
            label: `${a.name}, start`,
            cents: a.start,
            note: a.anchored ? undefined : "estimated",
          },
          {
            label: `${a.name}, end`,
            cents: a.end,
            note: a.anchored ? undefined : "estimated",
          },
        ])}
        total={{
          label: "Net change in cash",
          cents: cf.endCents - cf.startCents,
        }}
        footnote={
          [
            gap !== 0
              ? `${formatCents(gap)} of the change isn't explained by transactions: the bank's recorded balance and the imported history don't line up yet.`
              : "",
            estimated
              ? "Estimated balances add up transactions only, because the bank never reported a balance for that account."
              : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
      />
    </>
  );
}
