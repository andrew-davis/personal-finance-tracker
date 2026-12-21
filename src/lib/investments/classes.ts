export const ASSET_CLASSES = [
  "us_stock",
  "intl_stock",
  "bond",
  "cash",
  "crypto",
  "mixed",
  "other",
] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  us_stock: "US stocks",
  intl_stock: "International stocks",
  bond: "Bonds",
  cash: "Cash",
  crypto: "Crypto",
  mixed: "Mixed (target date, balanced)",
  other: "Other",
};

/** Palette order matches the classes above; unclassified is grey. */
export const ASSET_CLASS_COLOR: Record<AssetClass | "unclassified", string> = {
  us_stock: "#0A84FF",
  intl_stock: "#5E5CE6",
  bond: "#30B0C7",
  cash: "#34C759",
  crypto: "#FF9F0A",
  mixed: "#BF5AF2",
  other: "#8E8E93",
  unclassified: "#C7C7CC",
};

/**
 * Funds whose class is not in doubt. Anything else starts unclassified and
 * is set once on the Investments page; that choice is remembered per symbol.
 */
const KNOWN: Record<string, AssetClass> = {
  // Fidelity core / money market positions.
  SPAXX: "cash",
  FDRXX: "cash",
  FZFXX: "cash",
  SPRXX: "cash",
  FCASH: "cash",
  CORE: "cash",
  // Broad US stock index and dividend funds.
  FXAIX: "us_stock",
  FSKAX: "us_stock",
  FZROX: "us_stock",
  FSMDX: "us_stock",
  FSSNX: "us_stock",
  VTI: "us_stock",
  VOO: "us_stock",
  VFIAX: "us_stock",
  VTSAX: "us_stock",
  SPY: "us_stock",
  IVV: "us_stock",
  ITOT: "us_stock",
  SCHB: "us_stock",
  VYM: "us_stock",
  DGRO: "us_stock",
  SCHD: "us_stock",
  VIG: "us_stock",
  VPU: "us_stock",
  JEPI: "us_stock",
  DODGX: "us_stock",
  JLGMX: "us_stock",
  // International stock funds.
  FTIHX: "intl_stock",
  FZILX: "intl_stock",
  FSPSX: "intl_stock",
  VXUS: "intl_stock",
  VEA: "intl_stock",
  VWO: "intl_stock",
  IXUS: "intl_stock",
  RERGX: "intl_stock",
  // Bond funds.
  FXNAX: "bond",
  FUAMX: "bond",
  BND: "bond",
  AGG: "bond",
  VBTLX: "bond",
  BNDX: "bond",
};

/** The key a remembered class is stored under. */
export function classKey(h: {
  symbol: string | null;
  description: string;
}): string {
  return h.symbol
    ? h.symbol.trim().toUpperCase()
    : `desc:${h.description.trim().toLowerCase()}`;
}

/**
 * The class a holding falls in: your choice first, then the built-in list,
 * then a few safe patterns (crypto pairs, dated 529/target-date portfolios).
 */
export function classify(
  h: { symbol: string | null; description: string },
  chosen: ReadonlyMap<string, AssetClass>,
): AssetClass | null {
  const key = classKey(h);
  const mine = chosen.get(key);
  if (mine) return mine;
  if (h.symbol) {
    const sym = h.symbol.trim().toUpperCase();
    if (KNOWN[sym]) return KNOWN[sym];
    if (/^[A-Z0-9]+\/USD$/.test(sym)) return "crypto";
  }
  if (
    /\b(portfolio|target|freedom|lifepath)\b.*\b20\d\d\b/i.test(h.description)
  )
    return "mixed";
  if (/\bmoney market\b/i.test(h.description)) return "cash";
  return null;
}
