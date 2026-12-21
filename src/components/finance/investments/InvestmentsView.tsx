"use client";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { setHoldingClassAction } from "@/actions/investments";
import { CategoryDonut } from "@/components/finance/charts/CategoryDonut";
import { Card } from "@/components/ui/card";
import {
  ASSET_CLASS_COLOR,
  ASSET_CLASS_LABEL,
  ASSET_CLASSES,
  type AssetClass,
} from "@/lib/investments/classes";
import type {
  HoldingView,
  InvestmentAccountView,
  InvestmentsView as View,
} from "@/lib/investments/load";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

const classLabel = (c: AssetClass | null) =>
  c ? ASSET_CLASS_LABEL[c] : "Unclassified";
const classColor = (c: AssetClass | null) =>
  ASSET_CLASS_COLOR[c ?? "unclassified"];

const pct = (x: number) =>
  `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;

const sharesText = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 4 });

function Gain({ cents, of }: { cents: number | null; of?: number | null }) {
  if (cents === null) return <span className="text-ink-3">—</span>;
  return (
    <span className={cn(cents >= 0 ? "text-positive" : "text-negative")}>
      {formatCents(cents, { sign: "always" })}
      {of ? <span className="ml-1 text-micro">{pct(cents / of)}</span> : null}
    </span>
  );
}

function Tile({
  label,
  children,
  note,
}: {
  label: string;
  children: React.ReactNode;
  note?: string;
}) {
  return (
    <Card>
      <div className="text-caption text-ink-2">{label}</div>
      <div className="tnum text-title font-semibold">{children}</div>
      {note && <div className="mt-1 text-micro text-ink-3">{note}</div>}
    </Card>
  );
}

function ClassPicker({ h }: { h: HoldingView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <select
      aria-label={`Asset class for ${h.symbol ?? h.description}`}
      className={cn(
        "h-8 rounded-control border border-line bg-card px-2 text-caption",
        h.assetClass === null && "text-ink-3",
      )}
      value={h.assetClass ?? ""}
      disabled={busy}
      onChange={async (e) => {
        setBusy(true);
        try {
          const r = await setHoldingClassAction(h.key, e.target.value || null);
          if (!r.ok) toast.error(r.error);
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      <option value="">Unclassified</option>
      {ASSET_CLASSES.map((c) => (
        <option key={c} value={c}>
          {ASSET_CLASS_LABEL[c]}
        </option>
      ))}
    </select>
  );
}

function AccountCard({ a }: { a: InvestmentAccountView }) {
  const [open, setOpen] = useState(false);
  const known = a.costBasisCents > 0;
  return (
    <Card className="p-0">
      <button
        type="button"
        className="flex w-full items-center gap-3 px-5 py-4 text-left"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? (
          <ChevronDown className="size-4 text-ink-3" />
        ) : (
          <ChevronRight className="size-4 text-ink-3" />
        )}
        <span className="mr-auto">
          <span className="font-semibold">{a.name}</span>
          <span className="ml-2 text-micro text-ink-3">
            {[
              a.institution,
              `${a.holdings.length} holding${a.holdings.length === 1 ? "" : "s"}`,
              a.asOf && `as of ${a.asOf}`,
              !a.tracked && "not in this book",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <span className="tnum w-40 text-right text-caption">
          {known ? (
            <Gain cents={a.gainCents} of={a.costBasisCents} />
          ) : (
            <span className="text-ink-3">no cost reported</span>
          )}
        </span>
        <span className="tnum w-36 text-right font-semibold">
          {formatCents(a.valueCents)}
        </span>
      </button>
      {open && (
        <div className="overflow-x-auto border-t border-line px-5 pb-4">
          <table className="w-full text-caption">
            <thead>
              <tr className="border-b border-line text-left text-ink-2">
                <th className="py-2 pr-2 font-medium">Holding</th>
                <th className="py-2 pr-2 text-right font-medium">Shares</th>
                <th className="py-2 pr-2 text-right font-medium">Price</th>
                <th className="py-2 pr-2 text-right font-medium">Value</th>
                <th className="py-2 pr-2 text-right font-medium">Cost</th>
                <th className="py-2 pr-2 text-right font-medium">Gain</th>
                <th className="py-2 font-medium">Asset class</th>
              </tr>
            </thead>
            <tbody>
              {a.holdings.map((h) => (
                <tr key={h.id} className="border-b border-line last:border-0">
                  <td className="py-2 pr-2">
                    <span className="font-medium">
                      {h.symbol ?? h.description}
                    </span>
                    {h.symbol && (
                      <span className="block text-micro text-ink-3">
                        {h.description}
                      </span>
                    )}
                  </td>
                  <td className="tnum py-2 pr-2 text-right">
                    {sharesText(h.shares)}
                  </td>
                  <td className="tnum py-2 pr-2 text-right">
                    {h.priceCents === null ? "—" : formatCents(h.priceCents)}
                  </td>
                  <td className="tnum py-2 pr-2 text-right font-medium">
                    {formatCents(h.valueCents)}
                  </td>
                  <td className="tnum py-2 pr-2 text-right text-ink-2">
                    {h.costBasisCents === null
                      ? "—"
                      : formatCents(h.costBasisCents)}
                  </td>
                  <td className="tnum py-2 pr-2 text-right">
                    <Gain cents={h.gainCents} of={h.costBasisCents} />
                  </td>
                  <td className="py-2">
                    <ClassPicker h={h} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function InvestmentsView({ view }: { view: View }) {
  const { totals } = view;
  const slices = view.allocation.map((s) => ({
    name: classLabel(s.assetClass),
    value: s.valueCents,
    color: classColor(s.assetClass),
  }));
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 md:grid-cols-3">
        <Tile label="Total value">{formatCents(totals.valueCents)}</Tile>
        <Tile
          label="Gain where cost is known"
          note={`On ${formatCents(totals.costBasisCents)} paid`}
        >
          <Gain cents={totals.gainCents} />
          {totals.costBasisCents > 0 && (
            <span className="ml-2 text-body font-normal text-ink-2">
              {pct(totals.gainCents / totals.costBasisCents)}
            </span>
          )}
        </Tile>
        <Tile
          label="Value with no cost reported"
          note="Mostly workplace plans; gain can't be worked out."
        >
          {formatCents(totals.unknownBasisCents)}
        </Tile>
      </div>

      <Card>
        <h2 className="mb-2 text-headline font-semibold">Allocation</h2>
        <div className="grid items-center gap-6 md:grid-cols-[minmax(0,320px)_1fr]">
          <CategoryDonut
            slices={slices}
            totalCents={totals.valueCents}
            centerLabel="Invested"
          />
          <table className="w-full text-body">
            <tbody>
              {view.allocation.map((s) => (
                <tr
                  key={s.assetClass ?? "unclassified"}
                  className="border-b border-line last:border-0"
                >
                  <td className="py-1.5">
                    <span
                      className="mr-2 inline-block size-2.5 rounded-full"
                      style={{ backgroundColor: classColor(s.assetClass) }}
                    />
                    {classLabel(s.assetClass)}
                  </td>
                  <td className="tnum py-1.5 text-right text-ink-2">
                    {((s.valueCents / totals.valueCents) * 100).toFixed(1)}%
                  </td>
                  <td className="tnum w-36 py-1.5 text-right">
                    {formatCents(s.valueCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {view.allocation.some((s) => s.assetClass === null) && (
          <p className="mt-3 text-caption text-ink-2">
            Set the asset class of unclassified holdings in the accounts below.
            The choice applies to that fund everywhere.
          </p>
        )}
      </Card>

      <div className="grid gap-3">
        <h2 className="text-headline font-semibold">Accounts</h2>
        {view.accounts.map((a) => (
          <AccountCard key={a.sfinAccountId} a={a} />
        ))}
      </div>
    </div>
  );
}
