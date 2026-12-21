/** Rule shapes shared by the Rules page (client) and src/lib/rules/manage.ts. */
import type { RuleDirection } from "./engine";

/** A rule as the Rules page lists it, with the names it points at. */
export type RuleListRow = {
  id: number;
  priority: number;
  matchType: "contains" | "regex";
  pattern: string;
  field: "merchant" | "raw";
  direction: RuleDirection;
  minCents: number | null;
  maxCents: number | null;
  accountId: number | null;
  accountName: string | null;
  categoryId: number;
  categoryName: string;
  categoryColor: string;
  parentName: string | null;
  builtin: boolean;
  enabled: boolean;
  hitCount: number;
  lastHit: string | null;
};

/** What the form sends for a new or edited user rule. */
export type RuleInput = {
  pattern: string;
  field: "merchant" | "raw";
  matchType: "contains" | "regex";
  direction: RuleDirection;
  categoryId: number;
  accountId: number | null;
  minCents: number | null;
  maxCents: number | null;
  priority: number;
};

/** Rules the user writes sort ahead of the built-in ones (priority 100). */
export const DEFAULT_USER_PRIORITY = 40;

/** One transaction a rule matches, as the test panel shows it. */
export type RuleMatch = {
  id: number;
  date: string;
  merchant: string;
  rawDescription: string;
  amountCents: number;
  accountName: string;
  categoryId: number | null;
  categoryName: string | null;
  reviewed: boolean;
  /** Apply would change this row's category. */
  wouldChange: boolean;
};

export type RuleTest = {
  /** Every non-transfer transaction the rule matches. */
  total: number;
  /** Matches whose category Apply would change. */
  changes: number;
  /** Of `changes`, the rows you categorized by hand (skipped unless asked). */
  reviewedChanges: number;
  /** Newest first, at most `limit`. */
  sample: RuleMatch[];
};

export type AliasTest = {
  /** Transactions whose merchant would change. */
  changes: number;
  /** Newest first, at most `limit`. */
  sample: {
    id: number;
    date: string;
    rawDescription: string;
    from: string;
    to: string;
  }[];
};
