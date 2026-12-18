import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/reports", label: "Profit & Loss" },
  { href: "/reports/monthly", label: "By month" },
  { href: "/reports/cash-flow", label: "Cash flow" },
  { href: "/reports/balance", label: "Balances" },
  { href: "/reports/tax", label: "Taxes" },
  { href: "/reports/parties", label: "Customers & vendors" },
] as const;

/** Tabs across the report pages, plus the page's own controls on the right. */
export function ReportsNav({
  active,
  children,
}: {
  active: (typeof TABS)[number]["href"];
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-6">
      <h1 className="mb-4 text-title font-semibold">Reports</h1>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav
          aria-label="Reports"
          className="flex gap-1 rounded-control bg-subtle p-1"
        >
          {TABS.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              aria-current={t.href === active ? "page" : undefined}
              className={cn(
                "rounded-control px-3 py-1 text-caption font-medium text-ink-2 hover:text-ink",
                t.href === active && "bg-card text-ink shadow-card",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </div>
  );
}

/** A row of link pills, one per choice; the current one is highlighted. */
export function PillLinks({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; active: boolean }[];
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.active ? "true" : undefined}
          className={cn(
            "rounded-pill px-3 py-1 text-caption font-medium text-ink-2 hover:bg-subtle",
            i.active && "bg-ink text-white hover:bg-ink",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
