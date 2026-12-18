import { getDb } from "@/lib/db/client";
import { toCsv } from "@/lib/export/csv";
import { loadScheduleC } from "@/lib/reports/tax";

export const dynamic = "force-dynamic";

const dollars = (cents: number) => (cents / 100).toFixed(2);

/** GET /api/export/schedule-c?year=2026: Schedule C totals by line as CSV. */
export async function GET(request: Request): Promise<Response> {
  const raw = new URL(request.url).searchParams.get("year") ?? "";
  const year = Number(raw);
  if (!/^\d{4}$/.test(raw) || year < 1900 || year > 2999)
    return new Response(`Invalid year: ${raw}`, { status: 400 });
  const s = loadScheduleC(getDb(), year);
  const rows = [
    ...s.income.map((l) => [
      "Income",
      l.line,
      l.label,
      dollars(l.cents),
      dollars(l.deductibleCents),
    ]),
    ["Income", "7", "Gross income", "", dollars(s.grossIncomeCents)],
    ...s.expenses.map((l) => [
      "Expenses",
      l.line,
      l.label,
      dollars(l.cents),
      dollars(l.deductibleCents),
    ]),
    ["Expenses", "28", "Total expenses", "", dollars(s.totalExpensesCents)],
    ["Net", "31", "Net profit", "", dollars(s.netProfitCents)],
  ];
  const body = toCsv(
    ["section", "line", "description", "amount", "on_form"],
    rows,
  );
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="schedule-c-${year}.csv"`,
    },
  });
}
