import { MonthlyBarsChart } from "@/components/finance/charts/MonthlyBarsChart";
import { PillLinks, ReportsNav } from "@/components/finance/reports/ReportsNav";
import { Card } from "@/components/ui/card";
import { todayIso } from "@/lib/dates";
import { getDb } from "@/lib/db/client";
import { formatCents } from "@/lib/money";
import { loadMonthlyPnl, yearsWithData } from "@/lib/reports/load";
import type { MonthlyRow } from "@/lib/reports/pnl";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Whole dollars keep twelve columns readable; the P&L tab has cents. */
const dollars = (cents: number) =>
  cents === 0
    ? "–"
    : formatCents(Math.round(cents / 100) * 100).replace(/\.00$/, "");

const monthLabel = (m: string) =>
  new Date(`${m}-15T00:00:00`).toLocaleDateString("en-US", { month: "short" });

function Row({
  label,
  sub,
  values,
  total,
  strong,
}: {
  label: string;
  sub?: string;
  values: number[];
  total: number;
  strong?: boolean;
}) {
  return (
    <tr
      className={cn(
        "border-b border-line",
        strong && "border-t-2 font-semibold",
      )}
    >
      <th scope="row" className="py-1.5 pr-3 text-left font-normal">
        <span className={cn(strong && "font-semibold")}>{label}</span>
        {sub && <span className="block text-micro text-ink-3">{sub}</span>}
      </th>
      {values.map((v, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: one cell per month, fixed order
        <td key={i} className="tnum px-1.5 py-1.5 text-right">
          {dollars(v)}
        </td>
      ))}
      <td className="tnum py-1.5 pl-3 text-right font-semibold">
        {dollars(total)}
      </td>
    </tr>
  );
}

function Block({
  title,
  rows,
  totals,
}: {
  title: string;
  rows: MonthlyRow[];
  totals: number[];
}) {
  return (
    <>
      <tr>
        <th
          colSpan={14}
          scope="colgroup"
          className="pt-4 pb-1 text-left text-headline font-semibold"
        >
          {title}
        </th>
      </tr>
      {rows.map((r) => (
        <Row
          key={r.key}
          label={r.label}
          sub={r.group}
          values={r.byMonth}
          total={r.total}
        />
      ))}
      <Row
        label={`Total ${title.toLowerCase()}`}
        values={totals}
        total={totals.reduce((s, v) => s + v, 0)}
        strong
      />
    </>
  );
}

export default async function MonthlyReportPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year: raw } = await searchParams;
  const db = getDb();
  const thisYear = Number(todayIso().slice(0, 4));
  const years = yearsWithData(db, thisYear);
  const asked = Number(raw);
  const year = years.includes(asked) ? asked : thisYear;
  const m = loadMonthlyPnl(db, year);
  const chart = m.months.map((month, i) => ({
    month,
    a: m.incomeByMonth[i],
    b: m.expensesByMonth[i],
    net: m.netByMonth[i],
  }));
  return (
    <>
      <ReportsNav active="/reports/monthly">
        <PillLinks
          label="Year"
          items={years.map((y) => ({
            href: `/reports/monthly?year=${y}`,
            label: String(y),
            active: y === year,
          }))}
        />
      </ReportsNav>
      <Card className="mb-6">
        <h2 className="mb-3 text-headline font-semibold">
          Income and expenses, {year}
        </h2>
        <MonthlyBarsChart
          data={chart}
          aLabel="Income"
          bLabel="Expenses"
          showNet
        />
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full text-caption">
          <thead>
            <tr className="text-ink-2">
              <th className="text-left font-medium">{year}, in dollars</th>
              {m.months.map((mo) => (
                <th key={mo} className="px-1.5 text-right font-medium">
                  {monthLabel(mo)}
                </th>
              ))}
              <th className="pl-3 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            <Block title="Income" rows={m.income} totals={m.incomeByMonth} />
            <Block
              title="Expenses"
              rows={m.expenses}
              totals={m.expensesByMonth}
            />
            <tr>
              <td colSpan={14} className="pt-2" />
            </tr>
            <Row
              label="Net profit"
              values={m.netByMonth}
              total={m.netByMonth.reduce((s, v) => s + v, 0)}
              strong
            />
          </tbody>
        </table>
      </Card>
    </>
  );
}
