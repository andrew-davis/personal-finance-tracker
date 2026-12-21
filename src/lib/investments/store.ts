import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { holdings } from "@/lib/db/schema";
import { amountToCents, utcDate } from "@/lib/simplefin/map";
import type { SfinAccount, SfinHolding } from "@/lib/simplefin/types";

export type HoldingRow = typeof holdings.$inferInsert;

function num(s: string | null | undefined): number | null {
  if (s == null || s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function cents(s: string | null | undefined): number | null {
  if (s == null || s.trim() === "") return null;
  return amountToCents(s);
}

/**
 * One SimpleFIN holding as a row, or null when it carries no value. Cost
 * basis comes from `cost_basis` when that is above zero, else from
 * shares × `purchase_price` (Fidelity sends an average price per share and
 * leaves cost basis at 0), else it stays unknown.
 */
export function toHoldingRow(
  sfinAccountId: number,
  h: SfinHolding,
  asOf: string | null,
): HoldingRow | null {
  const value = cents(h.market_value);
  if (value === null) return null;
  const shares = num(h.shares);
  const basis = cents(h.cost_basis);
  const price = num(h.purchase_price);
  let costBasisCents: number | null = null;
  if (basis !== null && basis > 0) costBasisCents = basis;
  else if (price !== null && price > 0 && shares !== null && shares > 0)
    costBasisCents = Math.round(price * shares * 100);
  const symbol = h.symbol?.trim() || null;
  return {
    sfinAccountId,
    externalId: h.id ?? null,
    symbol,
    description: h.description?.trim() || symbol || "Unnamed holding",
    shares,
    marketValueCents: value,
    costBasisCents,
    currency: h.currency?.trim() || "USD",
    asOf,
  };
}

/**
 * Replace the stored positions of one SimpleFIN account with what this
 * payload reports. An account whose payload has no `holdings` key at all
 * (an older bridge) keeps what it had.
 */
export function replaceHoldings(
  db: Db,
  sfinAccountId: number,
  account: Pick<SfinAccount, "holdings" | "balance-date">,
): number | null {
  if (!Array.isArray(account.holdings)) return null;
  const asOf = account["balance-date"]
    ? utcDate(account["balance-date"])
    : null;
  const rows = account.holdings
    .map((h) => toHoldingRow(sfinAccountId, h, asOf))
    .filter((r): r is HoldingRow => r !== null);
  db.transaction((tx) => {
    tx.delete(holdings).where(eq(holdings.sfinAccountId, sfinAccountId)).run();
    if (rows.length) tx.insert(holdings).values(rows).run();
  });
  return rows.length;
}
