import { describe, expect, it } from "vitest";
import type { Line } from "@/lib/insights/lines";
import { categoryStack } from "@/lib/insights/stack";

const line = (
  month: string,
  cents: number,
  parent: string,
  kind: Line["parentKind"] = "expense",
  seedKey: string | null = null,
): Line => ({
  txnId: Math.random(),
  date: `${month}-05`,
  month,
  amountCents: cents,
  merchant: "m",
  accountId: 1,
  categoryId: 1,
  leafName: parent,
  leafSeedKey: seedKey,
  isFixed: false,
  parentId: 1,
  parentName: parent,
  parentSeedKey: null,
  parentKind: kind,
  color: "#123456",
});

describe("categoryStack", () => {
  it("keeps the top categories and folds the rest into Other", () => {
    const lines = [
      line("2026-06", -500, "Housing"),
      line("2026-07", -400, "Housing"),
      line("2026-07", -300, "Food"),
      line("2026-07", -50, "Pets"),
      line("2026-07", -60, "Gifts"),
    ];
    const s = categoryStack(lines, ["2026-06", "2026-07"], 2);
    expect(s.series.map((x) => x.name)).toEqual(["Housing", "Food", "Other"]);
    expect(s.rows[1]).toMatchObject({ Housing: 400, Food: 300, Other: 110 });
    expect(s.rows[0].Other).toBe(0);
  });

  it("leaves out income, savings and months outside the window", () => {
    const lines = [
      line("2026-07", 9000, "Pay", "income"),
      line("2026-07", -700, "Savings", "expense", "savings/savings-investing"),
      line("2026-01", -100, "Food"),
      line("2026-07", -100, "Food"),
    ];
    const s = categoryStack(lines, ["2026-07"]);
    expect(s.series.map((x) => x.name)).toEqual(["Food"]);
    expect(s.rows).toEqual([{ month: "2026-07", Food: 100, Other: 0 }]);
  });

  it("nets a refund against its category", () => {
    const s = categoryStack(
      [line("2026-07", -500, "Shopping"), line("2026-07", 200, "Shopping")],
      ["2026-07"],
    );
    expect(s.rows[0].Shopping).toBe(300);
  });
});
