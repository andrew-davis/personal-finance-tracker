import { describe, expect, it } from "vitest";
import { buildFlow } from "@/lib/insights/flow";
import type { Line } from "@/lib/insights/lines";

let id = 0;
const line = (
  cents: number,
  o: Partial<Line> & { parent?: string; leaf?: string } = {},
): Line => ({
  txnId: ++id,
  date: "2026-07-05",
  month: "2026-07",
  amountCents: cents,
  merchant: "m",
  accountId: 1,
  categoryId: o.categoryId === undefined ? 1 : o.categoryId,
  leafName: o.leaf ?? "Leaf",
  leafSeedKey: o.leafSeedKey ?? null,
  isFixed: false,
  parentId: 1,
  parentName: o.parent ?? "Group",
  parentSeedKey: o.parentSeedKey ?? null,
  parentKind: o.parentKind ?? "expense",
  color: "#111111",
});

describe("buildFlow", () => {
  it("groups income by category and spending by group with leaves", () => {
    const f = buildFlow(
      [
        line(500000, { parentKind: "income", leaf: "Paycheck", categoryId: 2 }),
        line(-100000, { parent: "Housing", leaf: "Mortgage" }),
        line(-30000, { parent: "Housing", leaf: "Utilities" }),
        line(-20000, { parent: "Food", leaf: "Groceries" }),
      ],
      "2026-07",
    );
    expect(f.incomeCents).toBe(500000);
    expect(f.outCents).toBe(150000);
    expect(f.groups.map((g) => g.name)).toEqual(["Housing", "Food"]);
    expect(f.groups[0].leaves.map((l) => l.name)).toEqual([
      "Mortgage",
      "Utilities",
    ]);
    expect(f.leftoverCents).toBe(350000);
    expect(f.shortfallCents).toBe(0);
  });

  it("adds a shortfall when money out exceeds income", () => {
    const f = buildFlow(
      [
        line(100000, { parentKind: "income", leaf: "Pay", categoryId: 2 }),
        line(-250000, { parent: "Housing" }),
      ],
      "2026-07",
    );
    expect(f.shortfallCents).toBe(150000);
    expect(f.leftoverCents).toBe(0);
  });

  it("counts savings as money out but not as spent", () => {
    const f = buildFlow(
      [
        line(300000, { parentKind: "income", categoryId: 2 }),
        line(-50000, {
          parent: "Savings",
          parentSeedKey: "savings",
          leaf: "Savings & Investing",
        }),
        line(-100000, { parent: "Food" }),
      ],
      "2026-07",
    );
    expect(f.outCents).toBe(150000);
    expect(f.spentCents).toBe(100000);
    expect(f.savingsRate).toBeCloseTo(2 / 3);
  });

  it("names uncategorized deposits by tidy merchant and skips other months", () => {
    const f = buildFlow(
      [
        line(10000, {
          categoryId: null,
          parentKind: "system",
        }),
        {
          ...line(99999, { parentKind: "income", categoryId: 2 }),
          month: "2026-06",
        },
      ],
      "2026-07",
    );
    expect(f.sources).toHaveLength(1);
    expect(f.sources[0].name).toBe("m");
    expect(f.incomeCents).toBe(10000);
  });
});
