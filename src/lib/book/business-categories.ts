import { and, eq, inArray, or } from "drizzle-orm";
import { DEFAULT_CATEGORIES } from "@/lib/categories/defaults";
import { PARENT_COLORS } from "@/lib/categories/palette";
import type { Db } from "@/lib/db/client";
import { categories, rules, transactions } from "@/lib/db/schema";
import { applyRules } from "@/lib/rules/engine";
import { getSetting, setSetting } from "@/lib/settings";

/**
 * Categories for a sole-proprietor service business (web design and
 * development), each leaf tagged with the Schedule C line it rolls up to.
 *
 * The business book keeps the app's personal defaults in the database,
 * because upstream code relies on them (the Transfer and Uncategorized
 * groups, the shared Income group, the seed sweep). They are archived
 * instead, so they stay out of pickers, and the business set below is added
 * next to them. Nothing in upstream files has to change for that.
 */

/** Schedule C (Form 1040) line a category rolls up to. */
export type TaxLine = {
  line: string;
  label: string;
};

export const SCHEDULE_C: Record<string, TaxLine> = {
  "1": { line: "1", label: "Gross receipts or sales" },
  "2": { line: "2", label: "Returns and allowances" },
  "6": { line: "6", label: "Other income" },
  "8": { line: "8", label: "Advertising" },
  "9": { line: "9", label: "Car and truck expenses" },
  "10": { line: "10", label: "Commissions and fees" },
  "11": { line: "11", label: "Contract labor" },
  "15": { line: "15", label: "Insurance (other than health)" },
  "16b": { line: "16b", label: "Interest (other)" },
  "17": { line: "17", label: "Legal and professional services" },
  "18": { line: "18", label: "Office expense" },
  "20a": {
    line: "20a",
    label: "Rent or lease: vehicles, machinery, equipment",
  },
  "20b": { line: "20b", label: "Rent or lease: other business property" },
  "21": { line: "21", label: "Repairs and maintenance" },
  "22": { line: "22", label: "Supplies" },
  "23": { line: "23", label: "Taxes and licenses" },
  "24a": { line: "24a", label: "Travel" },
  "24b": { line: "24b", label: "Deductible meals" },
  "25": { line: "25", label: "Utilities" },
  "26": { line: "26", label: "Wages" },
  "27a": { line: "27a", label: "Other expenses" },
};

type Kind = "income" | "expense" | "transfer";
type BizLeaf = { name: string; line?: string; isFixed?: boolean };
type BizGroup = {
  key: string;
  name: string;
  kind: Kind;
  color: string;
  icon: string;
  leaves: BizLeaf[];
};

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Seed key of a business leaf: `biz/<group>/<leaf-slug>`. */
export function businessSeedKey(groupKey: string, leafName: string): string {
  return `biz/${groupKey}/${slug(leafName)}`;
}

/**
 * The Income group is shared with the personal defaults (same seed key,
 * "income"), so the app's income handling keeps working. Every other group
 * is new. Groups of kind "transfer" hold money that moves without being
 * profit or loss (owner money, loans, sales tax, equipment).
 */
export const BUSINESS_GROUPS: BizGroup[] = [
  {
    key: "income",
    name: "Income",
    kind: "income",
    color: PARENT_COLORS.income,
    icon: "banknote",
    leaves: [
      { name: "Client projects", line: "1" },
      { name: "Retainers & recurring", line: "1" },
      { name: "Refunds to clients", line: "2" },
      { name: "Other business income", line: "6" },
    ],
  },
  {
    key: "marketing",
    name: "Marketing & Sales",
    kind: "expense",
    color: PARENT_COLORS.shopping,
    icon: "megaphone",
    leaves: [
      { name: "Advertising & marketing", line: "8" },
      { name: "Payment processing fees", line: "10" },
    ],
  },
  {
    key: "people",
    name: "Contractors & Staff",
    kind: "expense",
    color: PARENT_COLORS.gifts,
    icon: "users",
    leaves: [
      { name: "Subcontractors & freelancers", line: "11" },
      { name: "Wages", line: "26", isFixed: true },
    ],
  },
  {
    key: "tech",
    name: "Software & Hosting",
    kind: "expense",
    color: PARENT_COLORS.bills,
    icon: "server",
    leaves: [
      { name: "Software & SaaS", line: "27a", isFixed: true },
      { name: "Hosting, domains & cloud", line: "27a", isFixed: true },
      { name: "Stock assets, fonts & plugins", line: "27a" },
    ],
  },
  {
    key: "office",
    name: "Office & Equipment",
    kind: "expense",
    color: PARENT_COLORS.home,
    icon: "monitor",
    leaves: [
      { name: "Office expense", line: "18" },
      { name: "Supplies & small equipment", line: "22" },
      { name: "Equipment rental", line: "20a" },
      { name: "Office & coworking rent", line: "20b", isFixed: true },
      { name: "Repairs & maintenance", line: "21" },
    ],
  },
  {
    key: "admin",
    name: "Professional & Admin",
    kind: "expense",
    color: PARENT_COLORS.debt,
    icon: "briefcase",
    leaves: [
      { name: "Legal & professional", line: "17" },
      { name: "Business insurance", line: "15", isFixed: true },
      { name: "Taxes & licenses", line: "23" },
      { name: "Bank fees", line: "27a" },
      { name: "Business interest", line: "16b" },
      { name: "Dues & memberships", line: "27a" },
      { name: "Training & education", line: "27a" },
    ],
  },
  {
    key: "travel",
    name: "Travel & Meals",
    kind: "expense",
    color: PARENT_COLORS.fun,
    icon: "plane",
    leaves: [
      { name: "Travel", line: "24a" },
      { name: "Business meals (50%)", line: "24b" },
      { name: "Car & mileage", line: "9" },
    ],
  },
  {
    key: "utilities",
    name: "Phone & Utilities",
    kind: "expense",
    color: PARENT_COLORS.transport,
    icon: "phone",
    leaves: [
      { name: "Phone & internet", line: "25", isFixed: true },
      { name: "Utilities", line: "25", isFixed: true },
    ],
  },
  {
    key: "owner",
    name: "Owner & Balance Sheet",
    kind: "transfer",
    color: PARENT_COLORS.savings,
    icon: "landmark",
    leaves: [
      { name: "Owner contribution" },
      { name: "Owner draw" },
      { name: "Sales tax collected" },
      { name: "Sales tax paid" },
      { name: "Loan proceeds" },
      { name: "Loan principal payments" },
      { name: "Equipment & asset purchases" },
      { name: "Estimated tax payments" },
    ],
  },
];

/** Seed key of a business group's parent row (Income reuses the personal one). */
function groupSeedKey(g: BizGroup): string {
  return g.key === "income" ? "income" : `biz/${g.key}`;
}

/** Tax line for a category's seed key, or null for non-P&L and personal ones. */
export function taxLineFor(seedKey: string | null): TaxLine | null {
  if (!seedKey) return null;
  for (const g of BUSINESS_GROUPS)
    for (const l of g.leaves)
      if (l.line && businessSeedKey(g.key, l.name) === seedKey)
        return SCHEDULE_C[l.line] ?? null;
  return null;
}

type BizRule = {
  pattern: string;
  leaf: [group: string, leaf: string];
  direction?: "in" | "out" | "any";
  priority?: number;
};

/**
 * Starting rules for common web-studio vendors, matched on the bank's raw
 * text. They are ordinary (non-builtin) rules, so they show up in Settings
 * and can be edited or deleted like any rule the user made.
 */
export const BUSINESS_RULES: BizRule[] = [
  // money in
  { pattern: "stripe", leaf: ["income", "Client projects"], direction: "in" },
  { pattern: "paypal", leaf: ["income", "Client projects"], direction: "in" },
  {
    pattern: "square inc",
    leaf: ["income", "Client projects"],
    direction: "in",
  },
  {
    pattern: "interest paid",
    leaf: ["income", "Other business income"],
    direction: "in",
  },
  // fees and interest
  {
    pattern: "stripe",
    leaf: ["marketing", "Payment processing fees"],
    direction: "out",
  },
  {
    pattern: "monthly service fee",
    leaf: ["admin", "Bank fees"],
    priority: 15,
  },
  { pattern: "overdraft", leaf: ["admin", "Bank fees"], priority: 15 },
  {
    pattern: "interest charge",
    leaf: ["admin", "Business interest"],
    priority: 15,
  },
  // software
  ...[
    "adobe",
    "figma",
    "github",
    "google workspace",
    "gsuite",
    "microsoft",
    "canva",
    "webflow",
    "notion",
    "slack",
    "zoom",
    "dropbox",
    "1password",
    "lastpass",
    "jetbrains",
    "openai",
    "chatgpt",
    "anthropic",
    "claude.ai",
    "mailchimp",
    "calendly",
    "quickbooks",
    "intuit",
    "loom",
    "miro",
  ].map(
    (pattern): BizRule => ({
      pattern,
      leaf: ["tech", "Software & SaaS"],
      direction: "out",
    }),
  ),
  // hosting
  ...[
    "godaddy",
    "namecheap",
    "cloudflare",
    "digitalocean",
    "amazon web services",
    "aws",
    "vercel",
    "netlify",
    "wpengine",
    "wp engine",
    "kinsta",
    "siteground",
    "bluehost",
    "hostgator",
    "dreamhost",
    "squarespace",
    "wix.com",
    "linode",
    "heroku",
    "google cloud",
    "hover.com",
  ].map(
    (pattern): BizRule => ({
      pattern,
      leaf: ["tech", "Hosting, domains & cloud"],
      direction: "out",
    }),
  ),
  // assets
  ...[
    "envato",
    "themeforest",
    "shutterstock",
    "adobe stock",
    "creative market",
    "fonts.com",
    "elegant themes",
  ].map(
    (pattern): BizRule => ({
      pattern,
      leaf: ["tech", "Stock assets, fonts & plugins"],
      direction: "out",
      priority: 90,
    }),
  ),
  // people
  ...["upwork", "fiverr", "toptal", "gusto"].map(
    (pattern): BizRule => ({
      pattern,
      leaf: ["people", "Subcontractors & freelancers"],
      direction: "out",
    }),
  ),
  // marketing
  ...[
    "google ads",
    "facebk",
    "facebook ads",
    "meta ads",
    "linkedin ads",
    "vistaprint",
  ].map(
    (pattern): BizRule => ({
      pattern,
      leaf: ["marketing", "Advertising & marketing"],
      direction: "out",
      priority: 90,
    }),
  ),
  // taxes
  {
    pattern: "irs usataxpymt",
    leaf: ["owner", "Estimated tax payments"],
    direction: "out",
    priority: 20,
  },
  {
    pattern: "franchise tax",
    leaf: ["owner", "Estimated tax payments"],
    direction: "out",
    priority: 20,
  },
];

/** Bumped whenever BUSINESS_GROUPS or BUSINESS_RULES change. */
export const BUSINESS_SEED_VERSION = 1;
const VERSION_KEY = "business_seed_version";
/** The personal seed version last archived, so new personal leaves get archived too. */
const PERSONAL_SEEN_KEY = "business_personal_seed_seen";

function findBySeedKey(db: Db, seedKey: string): number | undefined {
  return db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.seedKey, seedKey))
    .get()?.id;
}

function nextSort(db: Db): number {
  return (
    db
      .select({ s: categories.sort })
      .from(categories)
      .all()
      .reduce((m, r) => Math.max(m, r.s), 0) + 1
  );
}

/** Personal default seed keys the business book hides (system groups and Income stay). */
function personalSeedKeys(): string[] {
  const keys: string[] = [];
  for (const p of DEFAULT_CATEGORIES) {
    if (p.kind === "system" || p.kind === "transfer") continue;
    if (p.seedKey !== "income") keys.push(p.seedKey);
    for (const l of p.leaves) keys.push(l.seedKey);
  }
  return keys;
}

/**
 * Archive the personal default categories and clear them off transactions
 * and rules, so a business book never files anything under Groceries or
 * Paycheck. Rows the user reviewed keep their category.
 */
function hidePersonalDefaults(db: Db): void {
  const keys = personalSeedKeys();
  const ids = db
    .select({ id: categories.id })
    .from(categories)
    .where(inArray(categories.seedKey, keys))
    .all()
    .map((r) => r.id);
  if (ids.length === 0) return;
  db.update(categories)
    .set({ archived: true })
    .where(inArray(categories.id, ids))
    .run();
  db.delete(rules)
    .where(or(eq(rules.builtin, true), inArray(rules.categoryId, ids)))
    .run();
  db.update(transactions)
    .set({ categoryId: null })
    .where(
      and(
        inArray(transactions.categoryId, ids),
        eq(transactions.reviewed, false),
      ),
    )
    .run();
}

function seedGroups(db: Db): void {
  let sort = nextSort(db);
  for (const g of BUSINESS_GROUPS) {
    const gKey = groupSeedKey(g);
    let parentId = findBySeedKey(db, gKey);
    if (parentId === undefined) {
      [{ id: parentId }] = db
        .insert(categories)
        .values({
          name: g.name,
          seedKey: gKey,
          kind: g.kind,
          color: g.color,
          icon: g.icon,
          isFixed: false,
          sort: sort++,
        })
        .returning({ id: categories.id })
        .all();
    } else {
      db.update(categories)
        .set({ archived: false })
        .where(eq(categories.id, parentId))
        .run();
    }
    for (const l of g.leaves) {
      const key = businessSeedKey(g.key, l.name);
      if (findBySeedKey(db, key) !== undefined) continue;
      db.insert(categories)
        .values({
          parentId,
          name: l.name,
          seedKey: key,
          kind: g.kind,
          color: g.color,
          icon: g.icon,
          isFixed: l.isFixed ?? false,
          sort: sort++,
        })
        .run();
    }
  }
  // Keep Transfer and Uncategorized at the bottom of the list, as in a
  // personal book.
  for (const key of ["transfer", "uncategorized"]) {
    const id = findBySeedKey(db, key);
    if (id !== undefined)
      db.update(categories)
        .set({ sort: sort++ })
        .where(eq(categories.id, id))
        .run();
  }
}

function seedRules(db: Db): void {
  for (const r of BUSINESS_RULES) {
    const categoryId = findBySeedKey(db, businessSeedKey(r.leaf[0], r.leaf[1]));
    if (categoryId === undefined) continue;
    const exists = db
      .select({ id: rules.id })
      .from(rules)
      .where(
        and(eq(rules.pattern, r.pattern), eq(rules.categoryId, categoryId)),
      )
      .get();
    if (exists) continue;
    db.insert(rules)
      .values({
        pattern: r.pattern,
        matchType: "contains",
        field: "raw",
        priority: r.priority ?? 50,
        direction: r.direction ?? "any",
        categoryId,
        builtin: false,
      })
      .run();
  }
}

/**
 * Make this database a business book: hide the personal defaults, add the
 * business groups and starting rules, then categorize what's waiting.
 * Cheap after the first run: it only works again when either seed changes.
 */
export function ensureBusinessCategories(db: Db): boolean {
  const personalVersion = getSetting<number>(db, "categories_seed_version", 0);
  const upToDate =
    getSetting<number>(db, VERSION_KEY, 0) === BUSINESS_SEED_VERSION &&
    getSetting<number>(db, PERSONAL_SEEN_KEY, -1) === personalVersion;
  if (upToDate) return false;
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    hidePersonalDefaults(t);
    seedGroups(t);
    seedRules(t);
    setSetting(t, VERSION_KEY, BUSINESS_SEED_VERSION);
    setSetting(t, PERSONAL_SEEN_KEY, personalVersion);
  });
  applyRules(db);
  return true;
}
