import { Card } from "@/components/ui/card";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

export type ReportLine = {
  label: string;
  cents: number;
  note?: string;
  strong?: boolean;
  indent?: boolean;
};

/** A titled card of label / amount rows, with an optional total row. */
export function ReportTable({
  title,
  lines,
  total,
  footnote,
}: {
  title: string;
  lines: ReportLine[];
  total?: { label: string; cents: number };
  footnote?: string;
}) {
  return (
    <Card className="mb-6">
      <h2 className="mb-2 text-headline font-semibold">{title}</h2>
      <table className="w-full text-body">
        <tbody>
          {lines.length === 0 && (
            <tr>
              <td className="py-1.5 text-ink-3">Nothing here.</td>
            </tr>
          )}
          {lines.map((l) => (
            <tr key={l.label} className="border-b border-line last:border-0">
              <td
                className={cn(
                  "py-1.5",
                  l.indent && "pl-4",
                  l.strong && "font-semibold",
                )}
              >
                {l.label}
                {l.note && (
                  <span className="ml-2 text-micro text-ink-3">{l.note}</span>
                )}
              </td>
              <td
                className={cn(
                  "tnum w-40 py-1.5 text-right",
                  l.strong && "font-semibold",
                )}
              >
                {formatCents(l.cents)}
              </td>
            </tr>
          ))}
          {total && (
            <tr className="border-t-2 border-line">
              <td className="pt-3 font-semibold">{total.label}</td>
              <td className="tnum pt-3 text-right font-semibold">
                {formatCents(total.cents)}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {footnote && <p className="mt-3 text-caption text-ink-3">{footnote}</p>}
    </Card>
  );
}
