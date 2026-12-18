import { monthEnd } from "@/lib/dates";

export const PERIOD_KEYS = [
  "this-month",
  "last-month",
  "this-quarter",
  "last-quarter",
  "ytd",
  "last-year",
] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  "this-month": "This month",
  "last-month": "Last month",
  "this-quarter": "This quarter",
  "last-quarter": "Last quarter",
  ytd: "Year to date",
  "last-year": "Last year",
};

export type Range = { from: string; to: string };
export type Period = Range & {
  key: PeriodKey;
  label: string;
  /** The same span one period earlier (a partial period is compared to the same number of days). */
  prior: Range;
};

export function isPeriodKey(s: string | undefined): s is PeriodKey {
  return (PERIOD_KEYS as readonly string[]).includes(s ?? "");
}

const pad = (n: number) => String(n).padStart(2, "0");

function ym(year: number, month0: number): string {
  const y = year + Math.floor(month0 / 12);
  const m = ((month0 % 12) + 12) % 12;
  return `${y}-${pad(m + 1)}`;
}

/** The same calendar date `n` months earlier, clamped to that month's end; a month end stays a month end. */
export function shiftDate(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const target = ym(y, m - 1 + months);
  const end = monthEnd(target);
  if (iso === monthEnd(iso.slice(0, 7))) return end;
  const lastDay = Number(end.slice(8));
  return `${target}-${pad(Math.min(d, lastDay))}`;
}

/** Resolve a preset against today's date (YYYY-MM-DD). */
export function resolvePeriod(key: PeriodKey, today: string): Period {
  const [y, m] = today.split("-").map(Number);
  const q0 = Math.floor((m - 1) / 3) * 3; // first month of this quarter, 0-based
  let from: string;
  let to: string;
  let span: number;
  switch (key) {
    case "this-month":
      from = `${ym(y, m - 1)}-01`;
      to = today;
      span = 1;
      break;
    case "last-month":
      from = `${ym(y, m - 2)}-01`;
      to = monthEnd(ym(y, m - 2));
      span = 1;
      break;
    case "this-quarter":
      from = `${ym(y, q0)}-01`;
      to = today;
      span = 3;
      break;
    case "last-quarter":
      from = `${ym(y, q0 - 3)}-01`;
      to = monthEnd(ym(y, q0 - 1));
      span = 3;
      break;
    case "ytd":
      from = `${y}-01-01`;
      to = today;
      span = 12;
      break;
    case "last-year":
      from = `${y - 1}-01-01`;
      to = `${y - 1}-12-31`;
      span = 12;
      break;
  }
  return {
    key,
    label: PERIOD_LABEL[key],
    from,
    to,
    prior: { from: shiftDate(from, -span), to: shiftDate(to, -span) },
  };
}
