"use client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useReducedMotion } from "@/lib/hooks/useReducedMotion";
import type { StackData } from "@/lib/insights/stack";
import { formatCents } from "@/lib/money";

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

function label(month: string, first: boolean): string {
  const [y, m] = month.split("-");
  const name = MONTHS[Number(m) - 1];
  return m === "01" || first ? `${name} '${y.slice(2)}` : name;
}

/** Monthly spending as stacked bars, one segment per top category. */
export function CategoryStackChart({
  data,
  height = 288,
  onSelectMonth,
}: {
  data: StackData;
  height?: number;
  /** Called with a `YYYY-MM` month when its bar is clicked. */
  onSelectMonth?: (month: string) => void;
}) {
  const reduce = useReducedMotion();
  if (data.series.length === 0) return null;
  const rows = data.rows.map((r, i) => ({
    ...r,
    label: label(r.month, i === 0),
  }));
  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer>
        <BarChart
          data={rows}
          margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
          accessibilityLayer={false}
          onClick={(s) => {
            const i = Number(s?.activeTooltipIndex);
            if (Number.isInteger(i) && data.months[i])
              onSelectMonth?.(data.months[i]);
          }}
        >
          <CartesianGrid
            horizontal
            vertical={false}
            stroke="var(--color-line)"
          />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            interval={0}
            fontSize={11}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={48}
            fontSize={11}
            tickFormatter={(v: number) =>
              formatCents(v, { sign: "never" }).replace(/\.00$/, "")
            }
          />
          <Tooltip
            formatter={(v: unknown, name: unknown) => [
              formatCents(Number(v), { sign: "never" }),
              String(name),
            ]}
            contentStyle={{
              borderRadius: 12,
              border: "1px solid var(--color-line)",
            }}
          />
          <Legend verticalAlign="top" align="left" iconType="square" />
          {data.series.map((s) => (
            <Bar
              key={s.name}
              dataKey={s.name}
              stackId="spend"
              fill={s.color}
              isAnimationActive={!reduce}
              className={onSelectMonth ? "cursor-pointer" : undefined}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
