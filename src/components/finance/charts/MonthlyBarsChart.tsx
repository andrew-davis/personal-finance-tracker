"use client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useReducedMotion } from "@/lib/hooks/useReducedMotion";
import { formatCents } from "@/lib/money";

export type BarPoint = { month: string; a: number; b: number; net: number };

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "Jan" with the year added on January, so twelve ticks still fit. */
function label(month: string, first: boolean): string {
  const [y, m] = month.split("-");
  const name = MONTHS[Number(m) - 1];
  return m === "01" || first ? `${name} '${y.slice(2)}` : name;
}

const GREEN = "var(--color-positive)";
const GRAY = "#8e9aa6";

/**
 * Twelve-month bars in the Wave style: green for money in or income, hatched
 * gray for money out or expenses. `mirror` draws the second series below the
 * zero line (cash flow); otherwise the two bars sit side by side (P&L).
 * `showNet` adds the net change as a line.
 */
export function MonthlyBarsChart({
  data,
  aLabel,
  bLabel,
  mirror = false,
  showNet = false,
  height = 256,
}: {
  data: BarPoint[];
  aLabel: string;
  bLabel: string;
  mirror?: boolean;
  showNet?: boolean;
  height?: number;
}) {
  const reduce = useReducedMotion();
  const rows = data.map((d, i) => ({
    label: label(d.month, i === 0),
    a: d.a,
    b: mirror ? -d.b : d.b,
    net: d.net,
  }));
  const tooltip = (v: unknown, name: unknown) => [
    formatCents(Math.abs(Number(v)), { sign: "never" }),
    String(name),
  ];
  const hatch = "url(#hatch)";
  const children = [
    <CartesianGrid
      key="grid"
      horizontal
      vertical={false}
      stroke="var(--color-line)"
    />,
    <XAxis
      key="x"
      dataKey="label"
      tickLine={false}
      axisLine={false}
      interval={0}
      fontSize={11}
    />,
    <YAxis
      key="y"
      tickLine={false}
      axisLine={false}
      width={48}
      fontSize={11}
      tickFormatter={(v: number) =>
        formatCents(Math.abs(v), { sign: "never" }).replace(/\.00$/, "")
      }
    />,
    mirror ? (
      <ReferenceLine key="zero" y={0} stroke="var(--color-ink-2)" />
    ) : null,
    <Tooltip
      key="tip"
      formatter={tooltip}
      contentStyle={{
        borderRadius: 12,
        border: "1px solid var(--color-line)",
      }}
    />,
    <Legend
      key="legend"
      verticalAlign="top"
      align="left"
      iconType="square"
      height={32}
    />,
    <Bar
      key="a"
      dataKey="a"
      name={aLabel}
      fill={GREEN}
      stackId={mirror ? "s" : undefined}
      isAnimationActive={!reduce}
    />,
    <Bar
      key="b"
      dataKey="b"
      name={bLabel}
      fill={hatch}
      stroke={GRAY}
      strokeWidth={1}
      stackId={mirror ? "s" : undefined}
      isAnimationActive={!reduce}
    />,
    showNet ? (
      <Line
        key="net"
        type="linear"
        dataKey="net"
        name="Net change"
        stroke="var(--color-accent)"
        strokeWidth={2}
        dot={{ r: 3 }}
        isAnimationActive={!reduce}
      />
    ) : null,
  ];
  const margin = { top: 12, right: 8, left: 0, bottom: 0 };
  if (data.length === 0) return null;
  return (
    <div className="w-full" style={{ height }}>
      <svg width="0" height="0" aria-hidden="true" className="absolute">
        <defs>
          <pattern
            id="hatch"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" fill="#eef1f4" />
            <line x1="0" y1="0" x2="0" y2="6" stroke={GRAY} strokeWidth="1.5" />
          </pattern>
        </defs>
      </svg>
      <ResponsiveContainer>
        {showNet ? (
          <ComposedChart data={rows} margin={margin} stackOffset="sign">
            {children}
          </ComposedChart>
        ) : (
          <BarChart data={rows} margin={margin} stackOffset="sign">
            {children}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
