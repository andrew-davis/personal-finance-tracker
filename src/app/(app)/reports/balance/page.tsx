import { BalanceLineChart } from "@/components/finance/charts/BalanceLineChart";
import { PillLinks, ReportsNav } from "@/components/finance/reports/ReportsNav";
import { ReportTable } from "@/components/finance/reports/ReportTable";
import { Card } from "@/components/ui/card";
import { isIsoDate, monthEnd, todayIso } from "@/lib/dates";
import { getDb } from "@/lib/db/client";
import { formatCents } from "@/lib/money";
import { balanceSummary } from "@/lib/reports/cash";
import { profitToDate } from "@/lib/reports/load";
import { shiftDate } from "@/lib/reports/periods";
import { balanceSeries, chartMonths } from "@/lib/reports/series";

export const dynamic = "force-dynamic";

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

function presets(today: string) {
  const lastMonthEnd = monthEnd(shiftDate(today, -1).slice(0, 7));
  const m = Number(today.slice(5, 7));
  const q0 = Math.floor((m - 1) / 3) * 3; // months before this quarter
  const y = Number(today.slice(0, 4));
  const lastQuarterEnd =
    q0 === 0
      ? `${y - 1}-12-31`
      : monthEnd(`${y}-${String(q0).padStart(2, "0")}`);
  return [
    { date: today, label: "Today" },
    { date: lastMonthEnd, label: "End of last month" },
    { date: lastQuarterEnd, label: "End of last quarter" },
    { date: `${y - 1}-12-31`, label: "End of last year" },
  ];
}

export default async function BalancePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const { date: raw } = await searchParams;
  const today = todayIso();
  const date = raw && isIsoDate(raw) && raw <= today ? raw : today;
  const db = getDb();
  const b = balanceSummary(db, date, profitToDate(db, date));
  const series = balanceSeries(db, chartMonths("12m", today), today);
  const estimated = [...b.assets, ...b.liabilities].some((a) => !a.anchored);
  const pills = presets(today).filter(
    (p, i, all) => all.findIndex((q) => q.date === p.date) === i,
  );
  return (
    <>
      <ReportsNav active="/reports/balance">
        <PillLinks
          label="As of"
          items={pills.map((p) => ({
            href: `/reports/balance?date=${p.date}`,
            label: p.label,
            active: p.date === date,
          }))}
        />
      </ReportsNav>
      <p className="mb-4 text-caption text-ink-2">
        As of {fmtDate(date)}. A simple balance sheet: what the business has,
        what it owes, and what's left for you.
      </p>
      <Card className="mb-6">
        <h2 className="mb-3 text-headline font-semibold">
          Cash and card balances, last 12 months
        </h2>
        <BalanceLineChart data={series} />
      </Card>
      <div className="mb-6 grid grid-cols-3 gap-6">
        {[
          ["Assets", b.assetsCents],
          ["Liabilities", b.liabilitiesCents],
          ["Owner's equity", b.equityCents],
        ].map(([label, cents]) => (
          <Card key={label as string}>
            <div className="text-caption text-ink-2">{label}</div>
            <div className="tnum text-display font-semibold">
              {formatCents(cents as number)}
            </div>
          </Card>
        ))}
      </div>
      <ReportTable
        title="Assets"
        lines={b.assets.map((a) => ({
          label: a.name,
          cents: a.cents,
          note: a.anchored ? undefined : "estimated",
        }))}
        total={{ label: "Total assets", cents: b.assetsCents }}
      />
      <ReportTable
        title="Liabilities"
        lines={b.liabilities.map((a) => ({
          label: a.name,
          cents: a.cents,
          note: a.anchored ? undefined : "estimated",
        }))}
        total={{ label: "Total liabilities", cents: b.liabilitiesCents }}
      />
      <ReportTable
        title="Owner's equity"
        lines={b.equity}
        total={{ label: "Total owner's equity", cents: b.equityCents }}
        footnote={`Equity is assets minus liabilities. "Opening balance and other" is what was already in the business before the history in this book begins.${estimated ? " Estimated balances add up transactions only, because the bank never reported a balance for that account." : ""}`}
      />
    </>
  );
}
