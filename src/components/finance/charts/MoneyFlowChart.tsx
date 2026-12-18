"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ResponsiveContainer, Sankey } from "recharts";
import { Card } from "@/components/ui/card";
import { FLOW_COLORS, type Flow, type FlowNode } from "@/lib/insights/flow";
import { formatCents } from "@/lib/money";

type Kind = "source" | "out" | "group" | "leftover";
type N = {
  name: string;
  kind: Kind;
  color: string;
  cents: number;
  /** Transactions behind this block, shown when it is clicked. */
  node: FlowNode | null;
  /** Share of income (overview) or of the zoomed group, as a label. */
  pct: string;
};
type FlowLink = { source: number; target: number; value: number };

const pct = (cents: number, of: number) =>
  of > 0 ? `${((cents / of) * 100).toFixed(1)}%` : "";

function overview(f: Flow): { nodes: N[]; links: FlowLink[] } {
  const nodes: N[] = [];
  const links: FlowLink[] = [];
  const base = f.incomeCents + f.shortfallCents;
  for (const s of f.sources)
    nodes.push({
      name: s.name,
      kind: "source",
      color: s.color,
      cents: s.cents,
      node: s,
      pct: pct(s.cents, base),
    });
  if (f.shortfallCents > 0)
    nodes.push({
      name: "From savings",
      kind: "source",
      color: FLOW_COLORS.shortfall,
      cents: f.shortfallCents,
      node: null,
      pct: pct(f.shortfallCents, base),
    });
  const outIdx = nodes.length;
  nodes.push({
    name: "Money out",
    kind: "out",
    color: FLOW_COLORS.source,
    cents: f.outCents,
    node: null,
    pct: `${pct(f.outCents, f.incomeCents)} of income`,
  });
  for (let i = 0; i < outIdx; i++)
    links.push({ source: i, target: outIdx, value: nodes[i].cents });
  for (const g of f.groups) {
    links.push({ source: outIdx, target: nodes.length, value: g.cents });
    nodes.push({
      name: g.name,
      kind: "group",
      color: g.color,
      cents: g.cents,
      node: g,
      pct: pct(g.cents, f.incomeCents),
    });
  }
  if (f.leftoverCents > 0) {
    links.push({
      source: outIdx,
      target: nodes.length,
      value: f.leftoverCents,
    });
    nodes.push({
      name: "Left over",
      kind: "leftover",
      color: FLOW_COLORS.leftover,
      cents: f.leftoverCents,
      node: null,
      pct: pct(f.leftoverCents, f.incomeCents),
    });
  }
  return { nodes, links };
}

function zoomed(g: Flow["groups"][number]): { nodes: N[]; links: FlowLink[] } {
  const nodes: N[] = [
    {
      name: g.name,
      kind: "source",
      color: g.color,
      cents: g.cents,
      node: g,
      pct: "",
    },
    ...g.leaves.map(
      (l): N => ({
        name: l.name,
        kind: "group",
        color: g.color,
        cents: l.cents,
        node: l,
        pct: pct(l.cents, g.cents),
      }),
    ),
  ];
  return {
    nodes,
    links: g.leaves.map((l, i) => ({
      source: 0,
      target: i + 1,
      value: l.cents,
    })),
  };
}

const money = (c: number) => formatCents(c, { sign: "never" });

export function MoneyFlowChart({
  flow,
  height = 380,
}: {
  flow: Flow;
  height?: number;
}) {
  const [zoom, setZoom] = useState<string | null>(null);
  const [picked, setPicked] = useState<FlowNode | null>(null);
  const group = zoom ? flow.groups.find((g) => g.key === zoom) : undefined;
  const data = useMemo(
    () => (group ? zoomed(group) : overview(flow)),
    [group, flow],
  );
  if (flow.outCents === 0 && flow.incomeCents === 0) {
    return (
      <p className="text-caption text-ink-3">No money moved this month.</p>
    );
  }
  const select = (n: N | undefined) => {
    if (!n) return;
    if (n.kind === "group" && !group && n.node) setZoom(n.node.key);
    setPicked(n.node);
  };
  const nodeAt = (i: number) => data.nodes[i];

  const stat = (label: string, value: string, tone = "text-ink") => (
    <Card className="px-4 py-3" key={label}>
      <div className="text-caption text-ink-2">{label}</div>
      <div className={`tnum text-headline font-semibold ${tone}`}>{value}</div>
    </Card>
  );
  const over = flow.shortfallCents > 0;
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stat("Income", money(flow.incomeCents))}
        {stat("Spent", money(flow.spentCents))}
        {over
          ? stat("Overspent", money(flow.shortfallCents), "text-negative")
          : stat("Left over", money(flow.leftoverCents), "text-positive")}
        {stat(
          "Savings rate",
          flow.savingsRate === null
            ? "–"
            : `${Math.round(flow.savingsRate * 100)}%`,
          flow.savingsRate !== null && flow.savingsRate < 0
            ? "text-negative"
            : "text-ink",
        )}
      </div>
      <div className="mb-2 flex items-center gap-3 text-caption text-ink-3">
        {group ? (
          <button
            type="button"
            className="rounded-control px-2 py-1 text-accent hover:bg-subtle"
            onClick={() => {
              setZoom(null);
              setPicked(null);
            }}
          >
            ← All spending
          </button>
        ) : null}
        <span>
          Click a spending group to zoom in and break it down; click any band or
          block to list its transactions below.
        </span>
      </div>
      <div className="w-full" style={{ height }}>
        <ResponsiveContainer>
          <Sankey
            data={{
              nodes: data.nodes.map((n) => ({ ...n })),
              links: data.links,
            }}
            nodePadding={14}
            nodeWidth={10}
            margin={{ top: 8, right: 150, bottom: 8, left: 150 }}
            sort={false}
            accessibilityLayer={false}
            onClick={(item, type) => {
              if (type === "node") {
                select(nodeAt((item as { index: number }).index));
              } else {
                const p = (
                  item as unknown as { payload: { source: N; target: N } }
                ).payload;
                // A band picks the block that is not the hub.
                select(p.target.kind === "out" ? p.source : p.target);
              }
            }}
            node={(p) => {
              const n = nodeAt(p.index);
              if (!n) return <g />;
              const left = n.kind === "source";
              const hub = n.kind === "out";
              const tx = hub
                ? p.x + p.width + 8
                : left
                  ? p.x - 8
                  : p.x + p.width + 8;
              const anchor = left && !hub ? "end" : "start";
              const clickable = n.node !== null || n.kind === "group";
              return (
                <g className={clickable ? "cursor-pointer" : undefined}>
                  <title>{`${n.name}: ${money(n.cents)}`}</title>
                  <rect
                    x={p.x}
                    y={p.y}
                    width={p.width}
                    height={Math.max(p.height, 1)}
                    fill={n.color}
                    rx={2}
                  />
                  {p.height >= 14 ? (
                    <text
                      x={tx}
                      y={
                        p.height >= 30
                          ? p.y + p.height / 2 - 5
                          : p.y + p.height / 2 + 4
                      }
                      textAnchor={anchor}
                      fontSize={12}
                      fontWeight={600}
                      fill="var(--color-ink)"
                    >
                      {n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}
                    </text>
                  ) : null}
                  {p.height >= 30 ? (
                    <text
                      x={tx}
                      y={p.y + p.height / 2 + 9}
                      textAnchor={anchor}
                      fontSize={11}
                      fill="var(--color-ink-2)"
                    >
                      {`${money(n.cents)}${n.pct ? ` · ${n.pct}` : ""}`}
                    </text>
                  ) : null}
                </g>
              );
            }}
            link={(p) => {
              const s = p.payload.source as unknown as N;
              const t = p.payload.target as unknown as N;
              const color = (
                t?.kind === "group" || t?.kind === "leftover" ? t : s
              )?.color;
              // Recharts already hands us the band's center line.
              const y1 = p.sourceY;
              const y2 = p.targetY;
              return (
                <path
                  d={`M${p.sourceX},${y1}C${p.sourceControlX},${y1} ${p.targetControlX},${y2} ${p.targetX},${y2}`}
                  fill="none"
                  stroke={color ?? "#9aa3ad"}
                  strokeOpacity={0.35}
                  strokeWidth={Math.max(p.linkWidth, 1)}
                  className="cursor-pointer hover:[stroke-opacity:0.55]"
                />
              );
            }}
          />
        </ResponsiveContainer>
      </div>
      {picked ? (
        <div className="mt-4">
          <h3 className="mb-1 text-body font-semibold">
            {picked.name} · {money(picked.cents)}
          </h3>
          <table className="w-full text-caption">
            <tbody>
              {[...picked.items]
                .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
                .slice(0, 50)
                .map((t) => (
                  <tr
                    key={`${t.txnId}-${t.cents}`}
                    className="border-t border-line"
                  >
                    <td className="tnum py-1 pr-3 text-ink-2">{t.date}</td>
                    <td className="py-1">
                      <Link
                        href={`/transactions?q=${encodeURIComponent(t.merchant)}&from=${flow.month}-01&to=${flow.month}-31`}
                        className="hover:underline"
                      >
                        {t.merchant}
                      </Link>
                    </td>
                    <td className="tnum py-1 text-right">
                      {formatCents(t.cents)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {picked.items.length > 50 ? (
            <p className="mt-1 text-caption text-ink-3">
              Showing the 50 largest of {picked.items.length}.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
