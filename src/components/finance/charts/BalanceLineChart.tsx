"use client";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useReducedMotion } from "@/lib/hooks/useReducedMotion";
import { formatCents } from "@/lib/money";

export type BalanceLinePoint = { month: string; cash: number; cards: number };

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** Month-end cash and card balances over the last year. */
export function BalanceLineChart({ data }: { data: BalanceLinePoint[] }) {
  const reduce = useReducedMotion();
  const rows = data.map((d) => ({
    ...d,
    label: `${MONTHS[Number(d.month.slice(5)) - 1]} '${d.month.slice(2, 4)}`,
  }));
  if (rows.length === 0) return null;
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer>
        <LineChart
          data={rows}
          margin={{ top: 12, right: 24, left: 0, bottom: 0 }}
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
            width={56}
            fontSize={11}
            tickFormatter={(v: number) => formatCents(v).replace(/\.00$/, "")}
          />
          <Tooltip
            formatter={(v, name) => [formatCents(Number(v)), String(name)]}
            contentStyle={{
              borderRadius: 12,
              border: "1px solid var(--color-line)",
            }}
          />
          <Legend verticalAlign="top" align="left" height={32} />
          <Line
            type="monotone"
            dataKey="cash"
            name="Cash"
            stroke="var(--color-positive)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={!reduce}
          />
          <Line
            type="monotone"
            dataKey="cards"
            name="Card balance owed"
            stroke="var(--color-negative)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={!reduce}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
