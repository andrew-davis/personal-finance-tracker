import Link from "next/link";
import { MonthlyBarsChart } from "@/components/finance/charts/MonthlyBarsChart";
import { ChartRangePills } from "@/components/finance/reports/ChartRangePills";
import { PillLinks, ReportsNav } from "@/components/finance/reports/ReportsNav";
import { Card } from "@/components/ui/card";
import { todayIso } from "@/lib/dates";
import { getDb } from "@/lib/db/client";
import { formatCents } from "@/lib/money";
import { loadPnl } from "@/lib/reports/load";
import {
  isPeriodKey,
  PERIOD_KEYS,
  PERIOD_LABEL,
  resolvePeriod,
} from "@/lib/reports/periods";
import type { PnlGroup, PnlSection } from "@/lib/reports/pnl";
import {
  cashFlowSeries,
  chartMonths,
  incomeExpenseSeries,
  isChartRange,
} from "@/lib/reports/series";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

function Money({ cents, strong }: { cents: number; strong?: boolean }) {
  return (
    <span className={cn("tnum", strong && "font-semibold")}>
      {formatCents(cents)}
    </span>
  );
}

function Change({ now, before }: { now: number; before: number }) {
  const d = now - before;
  if (d === 0) return <span className="text-ink-3">–</span>;
  return (
    <span className="tnum text-ink-2">
      {formatCents(d, { sign: "always" })}
    </span>
  );
}

function Cells({
  cents,
  prior,
  strong,
}: {
  cents: number;
  prior: number;
  strong?: boolean;
}) {
  return (
    <>
      <td className="py-1.5 text-right">
        <Money cents={cents} strong={strong} />
      </td>
      <td className="py-1.5 text-right text-ink-2">
        <span className="tnum">{formatCents(prior)}</span>
      </td>
      <td className="py-1.5 text-right">
        <Change now={cents} before={prior} />
      </td>
    </>
  );
}

function GroupRows({ g }: { g: PnlGroup }) {
  return (
    <>
      <tr>
        <th
          colSpan={5}
          scope="colgroup"
          className="pt-4 pb-1 text-left text-caption font-semibold text-ink-2"
        >
          <span
            className="mr-2 inline-block size-2 rounded-pill"
            style={{ backgroundColor: g.color }}
          />
          {g.name}
        </th>
      </tr>
      {g.rows.map((r) => (
        <tr key={r.key} className="border-b border-line last:border-0">
          <td className="py-1.5 pl-4">{r.label}</td>
          <td className="py-1.5 text-micro text-ink-3">
            {r.taxLine ? `Sch C ${r.taxLine}` : ""}
          </td>
          <Cells cents={r.cents} prior={r.priorCents} />
        </tr>
      ))}
    </>
  );
}

function SectionTable({
  title,
  s,
  totalLabel,
}: {
  title: string;
  s: PnlSection;
  totalLabel: string;
}) {
  return (
    <Card className="mb-6">
      <table className="w-full text-body">
        <thead>
          <tr className="text-caption text-ink-2">
            <th className="text-left text-headline font-semibold text-ink">
              {title}
            </th>
            <th className="w-24" />
            <th className="w-36 text-right font-medium">This period</th>
            <th className="w-36 text-right font-medium">Prior period</th>
            <th className="w-32 text-right font-medium">Change</th>
          </tr>
        </thead>
        <tbody>
          {s.groups.length === 0 && (
            <tr>
              <td colSpan={5} className="py-3 text-ink-3">
                Nothing in this period.
              </td>
            </tr>
          )}
          {s.groups.map((g) => (
            <GroupRows key={g.key} g={g} />
          ))}
          <tr className="border-t-2 border-line">
            <td className="pt-3 font-semibold" colSpan={2}>
              {totalLabel}
            </td>
            <Cells cents={s.cents} prior={s.priorCents} strong />
          </tr>
        </tbody>
      </table>
    </Card>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; range?: string }>;
}) {
  const { period: raw, range: rawRange } = await searchParams;
  const key = isPeriodKey(raw) ? raw : "ytd";
  const period = resolvePeriod(key, todayIso());
  const p = loadPnl(getDb(), period);
  const range = isChartRange(rawRange) ? rawRange : "12m";
  const months = chartMonths(range, todayIso());
  const cashSeries = cashFlowSeries(getDb(), months);
  const pnlSeries = incomeExpenseSeries(getDb(), months);
  const margin =
    p.income.cents > 0 ? Math.round((p.netCents / p.income.cents) * 100) : null;
  return (
    <>
      <ReportsNav active="/reports">
        <PillLinks
          label="Period"
          items={PERIOD_KEYS.map((k) => ({
            href: `/reports?period=${k}&range=${range}`,
            label: PERIOD_LABEL[k],
            active: k === key,
          }))}
        />
      </ReportsNav>
      <div className="mb-6 grid grid-cols-2 gap-6">
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-headline font-semibold">Cash flow</h2>
              <p className="text-caption text-ink-2">Cash basis (paid)</p>
            </div>
            <Link
              href="/reports/cash-flow"
              className="text-caption font-medium text-accent"
            >
              View report
            </Link>
          </div>
          <MonthlyBarsChart
            data={cashSeries}
            aLabel="Inflow"
            bLabel="Outflow"
            mirror
            showNet
          />
        </Card>
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-headline font-semibold">Profit and loss</h2>
              <p className="text-caption text-ink-2">Cash basis</p>
            </div>
            <Link
              href="/reports/monthly"
              className="text-caption font-medium text-accent"
            >
              View report
            </Link>
          </div>
          <MonthlyBarsChart
            data={pnlSeries}
            aLabel="Income"
            bLabel="Expenses"
          />
        </Card>
        <div className="col-span-2 -mt-3 flex justify-end">
          <ChartRangePills
            path="/reports"
            active={range}
            keep={{ period: key }}
          />
        </div>
      </div>
      <p className="mb-4 text-caption text-ink-2">
        {fmtDate(period.from)} to {fmtDate(period.to)}, compared with{" "}
        {fmtDate(period.prior.from)} to {fmtDate(period.prior.to)}. Cash basis:
        income counts when the money arrives.
      </p>
      <div className="mb-6 grid grid-cols-3 gap-6">
        <Card>
          <div className="text-caption text-ink-2">Income</div>
          <div className="tnum text-display font-semibold">
            {formatCents(p.income.cents)}
          </div>
        </Card>
        <Card>
          <div className="text-caption text-ink-2">Expenses</div>
          <div className="tnum text-display font-semibold">
            {formatCents(p.expenses.cents)}
          </div>
        </Card>
        <Card>
          <div className="text-caption text-ink-2">
            Net profit{margin !== null ? ` · ${margin}% margin` : ""}
          </div>
          <div
            className={cn(
              "tnum text-display font-semibold",
              p.netCents < 0 && "text-negative",
            )}
          >
            {formatCents(p.netCents)}
          </div>
          <div className="text-caption text-ink-2">
            Prior period {formatCents(p.priorNetCents)}
          </div>
        </Card>
      </div>
      {p.uncategorizedCount > 0 && (
        <p className="mb-6 rounded-control bg-subtle px-4 py-3 text-caption text-ink-2">
          {p.uncategorizedCount} transaction
          {p.uncategorizedCount === 1 ? " is" : "s are"} not categorized yet, so
          the totals below are rough.{" "}
          <Link href="/review" className="font-medium text-accent">
            Review them
          </Link>
          .
        </p>
      )}
      <SectionTable title="Income" s={p.income} totalLabel="Total income" />
      <SectionTable
        title="Expenses"
        s={p.expenses}
        totalLabel="Total expenses"
      />
      <Card className="mb-6">
        <table className="w-full text-body">
          <tbody>
            <tr>
              <td className="text-headline font-semibold" colSpan={2}>
                Net profit
              </td>
              <td className="w-36 py-1.5 text-right text-headline">
                <Money cents={p.netCents} strong />
              </td>
              <td className="w-36 py-1.5 text-right text-ink-2">
                <span className="tnum">{formatCents(p.priorNetCents)}</span>
              </td>
              <td className="w-32 py-1.5 text-right">
                <Change now={p.netCents} before={p.priorNetCents} />
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      {p.other.rows.length > 0 && (
        <Card>
          <table className="w-full text-body">
            <thead>
              <tr className="text-caption text-ink-2">
                <th className="text-left text-headline font-semibold text-ink">
                  Not in profit and loss
                </th>
                <th className="w-24" />
                <th className="w-36 text-right font-medium">This period</th>
                <th className="w-36 text-right font-medium">Prior period</th>
                <th className="w-32 text-right font-medium">Change</th>
              </tr>
            </thead>
            <tbody>
              {p.other.rows.map((r) => (
                <tr key={r.key} className="border-b border-line last:border-0">
                  <td className="py-1.5 pl-4" colSpan={2}>
                    {r.label}
                  </td>
                  <Cells cents={r.cents} prior={r.priorCents} />
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-caption text-ink-3">
            Owner money, loans, sales tax, equipment and estimated taxes move
            cash but aren&apos;t profit or loss. Money in is positive.
          </p>
        </Card>
      )}
    </>
  );
}
