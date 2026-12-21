import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  accounts,
  holdingClasses,
  holdings,
  simplefinAccounts,
} from "@/lib/db/schema";
import { type AssetClass, classify, classKey } from "./classes";

export type HoldingView = {
  id: number;
  symbol: string | null;
  description: string;
  shares: number | null;
  /** Market value ÷ shares, when both are known. */
  priceCents: number | null;
  valueCents: number;
  costBasisCents: number | null;
  gainCents: number | null;
  /** Gain as a fraction of cost basis (0.12 = 12%). */
  gainPct: number | null;
  key: string;
  assetClass: AssetClass | null;
};

export type InvestmentAccountView = {
  sfinAccountId: number;
  name: string;
  institution: string | null;
  /** True when the account is mapped into this book. */
  tracked: boolean;
  asOf: string | null;
  valueCents: number;
  /** Cost basis and gain over the holdings whose basis is known. */
  costBasisCents: number;
  gainCents: number;
  /** Value of holdings with no known cost basis. */
  unknownBasisCents: number;
  holdings: HoldingView[];
};

export type InvestmentsView = {
  accounts: InvestmentAccountView[];
  totals: {
    valueCents: number;
    costBasisCents: number;
    gainCents: number;
    unknownBasisCents: number;
  };
  allocation: { assetClass: AssetClass | null; valueCents: number }[];
};

export function loadClassChoices(db: Db): Map<string, AssetClass> {
  return new Map(
    db
      .select()
      .from(holdingClasses)
      .all()
      .map((r) => [r.key, r.assetClass]),
  );
}

export function setHoldingClass(
  db: Db,
  key: string,
  assetClass: AssetClass | null,
): void {
  if (assetClass === null) {
    db.delete(holdingClasses).where(eq(holdingClasses.key, key)).run();
    return;
  }
  db.insert(holdingClasses)
    .values({ key, assetClass })
    .onConflictDoUpdate({ target: holdingClasses.key, set: { assetClass } })
    .run();
}

/** Every SimpleFIN account with positions, largest first. */
export function loadInvestments(db: Db): InvestmentsView {
  const chosen = loadClassChoices(db);
  const rows = db
    .select({
      h: holdings,
      sfinName: simplefinAccounts.name,
      orgName: simplefinAccounts.orgName,
      accountId: simplefinAccounts.accountId,
      accountName: accounts.name,
    })
    .from(holdings)
    .innerJoin(
      simplefinAccounts,
      eq(simplefinAccounts.id, holdings.sfinAccountId),
    )
    .leftJoin(accounts, eq(accounts.id, simplefinAccounts.accountId))
    .where(eq(simplefinAccounts.enabled, true))
    .all();

  const byAccount = new Map<number, InvestmentAccountView>();
  const allocation = new Map<AssetClass | null, number>();
  for (const r of rows) {
    const h = r.h;
    let acct = byAccount.get(h.sfinAccountId);
    if (!acct) {
      acct = {
        sfinAccountId: h.sfinAccountId,
        name: r.accountName ?? r.sfinName,
        institution: r.orgName,
        tracked: r.accountId !== null,
        asOf: h.asOf,
        valueCents: 0,
        costBasisCents: 0,
        gainCents: 0,
        unknownBasisCents: 0,
        holdings: [],
      };
      byAccount.set(h.sfinAccountId, acct);
    }
    const gainCents =
      h.costBasisCents === null ? null : h.marketValueCents - h.costBasisCents;
    const key = classKey(h);
    const assetClass = classify(h, chosen);
    acct.holdings.push({
      id: h.id,
      symbol: h.symbol,
      description: h.description,
      shares: h.shares,
      priceCents:
        h.shares && h.shares > 0
          ? Math.round(h.marketValueCents / h.shares)
          : null,
      valueCents: h.marketValueCents,
      costBasisCents: h.costBasisCents,
      gainCents,
      gainPct:
        gainCents !== null && h.costBasisCents
          ? gainCents / h.costBasisCents
          : null,
      key,
      assetClass,
    });
    acct.valueCents += h.marketValueCents;
    if (h.costBasisCents === null) acct.unknownBasisCents += h.marketValueCents;
    else {
      acct.costBasisCents += h.costBasisCents;
      acct.gainCents += gainCents ?? 0;
    }
    if (h.asOf && (!acct.asOf || h.asOf > acct.asOf)) acct.asOf = h.asOf;
    allocation.set(
      assetClass,
      (allocation.get(assetClass) ?? 0) + h.marketValueCents,
    );
  }

  const list = [...byAccount.values()]
    .filter((a) => a.holdings.length > 0)
    .sort((a, b) => b.valueCents - a.valueCents);
  for (const a of list) a.holdings.sort((x, y) => y.valueCents - x.valueCents);
  const sum = (f: (a: InvestmentAccountView) => number) =>
    list.reduce((n, a) => n + f(a), 0);
  return {
    accounts: list,
    totals: {
      valueCents: sum((a) => a.valueCents),
      costBasisCents: sum((a) => a.costBasisCents),
      gainCents: sum((a) => a.gainCents),
      unknownBasisCents: sum((a) => a.unknownBasisCents),
    },
    allocation: [...allocation.entries()]
      .map(([assetClass, valueCents]) => ({ assetClass, valueCents }))
      .filter((s) => s.valueCents > 0)
      .sort((a, b) => b.valueCents - a.valueCents),
  };
}
