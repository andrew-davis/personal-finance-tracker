import { PillLinks } from "@/components/finance/reports/ReportsNav";
import {
  CHART_RANGE_LABEL,
  CHART_RANGES,
  type ChartRange,
} from "@/lib/reports/series";

/** Range choice for the charts, kept in the `range` query parameter. */
export function ChartRangePills({
  path,
  active,
  keep = {},
}: {
  path: string;
  active: ChartRange;
  keep?: Record<string, string>;
}) {
  return (
    <PillLinks
      label="Chart range"
      items={CHART_RANGES.map((r) => ({
        href: `${path}?${new URLSearchParams({ ...keep, range: r })}`,
        label: CHART_RANGE_LABEL[r],
        active: r === active,
      }))}
    />
  );
}
