import { bucketOf } from "./aggregate";
import type { Line } from "./lines";

export type FlowItem = {
  txnId: number;
  date: string;
  merchant: string;
  /** Money in is positive, money out negative, as in the bank feed. */
  cents: number;
};

export type FlowNode = {
  key: string;
  name: string;
  color: string;
  cents: number;
  items: FlowItem[];
};

export type FlowGroup = FlowNode & { leaves: FlowNode[] };

export type Flow = {
  month: string;
  /** Real income for the month. */
  incomeCents: number;
  /** Everything that left: spending plus savings contributions. */
  outCents: number;
  /** Spending only (savings contributions left out). */
  spentCents: number;
  sources: FlowNode[];
  groups: FlowGroup[];
  /** Money out beyond income, drawn as a "From savings" source. */
  shortfallCents: number;
  /** Income beyond money out, drawn as a "Left over" output. */
  leftoverCents: number;
  /** (income - spent) / income, or null with no income. */
  savingsRate: number | null;
};

const SOURCE_COLOR = "#22a9c4";
const SHORTFALL_COLOR = "#e86a6a";
const LEFTOVER_COLOR = "#4ec27a";

/** Bank text like "Future Amount Tran Ddir" is long and noisy; keep it readable. */
function tidy(merchant: string): string {
  const t = merchant.replace(/\s+/g, " ").trim();
  return t.length > 28 ? `${t.slice(0, 27)}…` : t || "Unknown";
}

function item(l: Line): FlowItem {
  return {
    txnId: l.txnId,
    date: l.date,
    merchant: l.merchant,
    cents: l.amountCents,
  };
}

function node(
  map: Map<string, FlowNode>,
  key: string,
  name: string,
  color: string,
): FlowNode {
  let n = map.get(key);
  if (!n) {
    n = { key, name, color, cents: 0, items: [] };
    map.set(key, n);
  }
  return n;
}

/**
 * Where a month's money came from and where it went, for the Sankey.
 * Income is grouped by income category (uncategorized deposits by cleaned
 * merchant text), spending by top-level category with leaf categories for
 * the zoomed view. Savings contributions count as money out, in their own
 * group. Groups whose net is zero or a refund are left out so the bands
 * always add up to money out.
 */
export function buildFlow(lines: Line[], month: string): Flow {
  const sources = new Map<string, FlowNode>();
  const groups = new Map<string, FlowGroup>();
  const leafMaps = new Map<string, Map<string, FlowNode>>();
  let spent = 0;
  for (const l of lines) {
    if (l.month !== month) continue;
    const b = bucketOf(l);
    if (b === "income") {
      const uncat = l.categoryId === null;
      const name = uncat ? tidy(l.merchant) : l.leafName;
      const s = node(
        sources,
        uncat ? `m:${name}` : `c:${l.categoryId}`,
        name,
        SOURCE_COLOR,
      );
      s.cents += l.amountCents;
      s.items.push(item(l));
      continue;
    }
    const gName = l.parentName;
    let g = groups.get(gName);
    if (!g) {
      g = {
        key: gName,
        name: gName,
        color: l.color,
        cents: 0,
        items: [],
        leaves: [],
      };
      groups.set(gName, g);
      leafMaps.set(gName, new Map());
    }
    g.cents -= l.amountCents;
    g.items.push(item(l));
    const lf = node(
      leafMaps.get(gName) as Map<string, FlowNode>,
      l.leafName,
      l.leafName,
      l.color,
    );
    lf.cents -= l.amountCents;
    lf.items.push(item(l));
    if (b !== "savings") spent -= l.amountCents;
  }
  const keep = <T extends FlowNode>(xs: T[]) =>
    xs.filter((x) => x.cents > 0).sort((a, b) => b.cents - a.cents);
  const outGroups = keep([...groups.values()]).map((g) => ({
    ...g,
    leaves: keep([...(leafMaps.get(g.key) ?? []).values()]),
  }));
  const inSources = keep([...sources.values()]);
  const income = inSources.reduce((s, n) => s + n.cents, 0);
  const out = outGroups.reduce((s, n) => s + n.cents, 0);
  return {
    month,
    incomeCents: income,
    outCents: out,
    spentCents: spent,
    sources: inSources,
    groups: outGroups,
    shortfallCents: Math.max(out - income, 0),
    leftoverCents: Math.max(income - out, 0),
    savingsRate: income > 0 ? (income - spent) / income : null,
  };
}

export const FLOW_COLORS = {
  source: SOURCE_COLOR,
  shortfall: SHORTFALL_COLOR,
  leftover: LEFTOVER_COLOR,
};
