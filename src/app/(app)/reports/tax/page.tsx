import Link from "next/link";
import { PillLinks, ReportsNav } from "@/components/finance/reports/ReportsNav";
import { ReportTable } from "@/components/finance/reports/ReportTable";
import { Card } from "@/components/ui/card";
import { todayIso } from "@/lib/dates";
import { getDb } from "@/lib/db/client";
import { formatCents } from "@/lib/money";
import { yearsWithData } from "@/lib/reports/load";
import {
  contractorPayees,
  contractorThresholdCents,
  estimatedTaxDueDates,
  loadScheduleC,
  roughSelfEmploymentTax,
} from "@/lib/reports/tax";

export const dynamic = "force-dynamic";

const RATES = [15, 20, 25, 30, 35];

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

export default async function TaxPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; rate?: string }>;
}) {
  const sp = await searchParams;
  const db = getDb();
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const years = yearsWithData(db, thisYear);
  const year = years.includes(Number(sp.year)) ? Number(sp.year) : thisYear;
  const rate = RATES.includes(Number(sp.rate)) ? Number(sp.rate) : 25;
  const s = loadScheduleC(db, year);
  const seTax = roughSelfEmploymentTax(s.netProfitCents);
  const setAside = Math.max(0, Math.round((s.netProfitCents * rate) / 100));
  const payees = contractorPayees(db, year);
  const threshold = contractorThresholdCents(year);
  const href = (y: number, r: number) => `/reports/tax?year=${y}&rate=${r}`;
  return (
    <>
      <ReportsNav active="/reports/tax">
        <PillLinks
          label="Year"
          items={years.map((y) => ({
            href: href(y, rate),
            label: String(y),
            active: y === year,
          }))}
        />
      </ReportsNav>

      <div className="mb-4 flex items-center justify-between">
        <p className="text-caption text-ink-2">
          Schedule C (Form 1040) totals for {year}, cash basis, from the tax
          line on each business category. A starting point for your tax
          preparer, not a filed return.
        </p>
        <a
          href={`/api/export/schedule-c?year=${year}`}
          className="rounded-control bg-subtle px-3 py-1.5 text-caption font-medium text-ink hover:bg-line"
        >
          Download CSV
        </a>
      </div>
      {s.untaggedCount > 0 && (
        <p className="mb-6 rounded-control bg-subtle px-4 py-3 text-caption text-ink-2">
          {s.untaggedCount} transaction
          {s.untaggedCount === 1 ? " has" : "s have"} no tax line yet (
          {formatCents(s.untaggedInCents)} in, {formatCents(s.untaggedOutCents)}{" "}
          out), so they are left out below.{" "}
          <Link href="/review" className="font-medium text-accent">
            Categorize them
          </Link>
          .
        </p>
      )}

      <ReportTable
        title="Income"
        lines={s.income.map((l) => ({
          label: `Line ${l.line} · ${l.label}`,
          cents: l.line === "2" ? -l.cents : l.cents,
        }))}
        total={{ label: "Line 7 · Gross income", cents: s.grossIncomeCents }}
      />
      <ReportTable
        title="Expenses"
        lines={s.expenses.map((l) => ({
          label: `Line ${l.line} · ${l.label}`,
          cents: l.deductibleCents,
          note:
            l.deductibleCents !== l.cents
              ? `50% of ${formatCents(l.cents)}`
              : undefined,
        }))}
        total={{
          label: "Line 28 · Total expenses",
          cents: s.totalExpensesCents,
        }}
      />
      <Card className="mb-6 flex items-center justify-between">
        <div className="text-headline font-semibold">Line 31 · Net profit</div>
        <div className="tnum text-headline font-semibold">
          {formatCents(s.netProfitCents)}
        </div>
      </Card>

      <Card className="mb-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-headline font-semibold">Estimated taxes</h2>
          <PillLinks
            label="Set-aside rate"
            items={RATES.map((r) => ({
              href: href(year, r),
              label: `${r}%`,
              active: r === rate,
            }))}
          />
        </div>
        <div className="grid grid-cols-3 gap-6">
          <div>
            <div className="text-caption text-ink-2">
              Set aside at {rate}% of profit
            </div>
            <div className="tnum text-headline font-semibold">
              {formatCents(setAside)}
            </div>
          </div>
          <div>
            <div className="text-caption text-ink-2">
              Of which self-employment tax, roughly
            </div>
            <div className="tnum text-headline font-semibold">
              {formatCents(seTax)}
            </div>
          </div>
          <div>
            <div className="text-caption text-ink-2">
              Quarterly payments due
            </div>
            <ul className="text-body">
              {estimatedTaxDueDates(year).map((d) => (
                <li key={d} className={d < today ? "text-ink-3" : undefined}>
                  {fmtDate(d)}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-3 text-caption text-ink-3">
          Self-employment tax is about 15.3% of 92.35% of profit. Income tax
          depends on your whole household return, so pick a set-aside rate with
          your tax preparer.
        </p>
      </Card>

      <ReportTable
        title={`Contractors paid in ${year}`}
        lines={payees.map((p) => {
          const reportable = p.cents - p.byCardCents;
          return {
            label: p.name,
            cents: p.cents,
            note:
              reportable >= threshold
                ? `may need a 1099-NEC (${formatCents(reportable)} not by card)`
                : p.byCardCents > 0
                  ? `${formatCents(p.byCardCents)} by card`
                  : undefined,
          };
        })}
        footnote={`From the Subcontractors & freelancers category. A 1099-NEC is generally due for a contractor paid ${formatCents(threshold)} or more in ${year} other than by card or a payment app, which report on a 1099-K instead. Check corporations and your preparer's advice.`}
      />
    </>
  );
}
