import { describe, expect, it } from "vitest";
import { openDb } from "@/lib/db/client";
import { accounts, holdings } from "@/lib/db/schema";
import { classify, classKey } from "@/lib/investments/classes";
import { loadInvestments, setHoldingClass } from "@/lib/investments/load";
import { toHoldingRow } from "@/lib/investments/store";
import {
  listLinkedAccounts,
  mapAccount,
  setEnabled,
} from "@/lib/simplefin/store";
import { syncPayload } from "@/lib/simplefin/sync";
import type { SfinAccount, SfinHolding } from "@/lib/simplefin/types";

const NOW = new Date("2026-12-21T17:00:00Z");
const BAL_DATE = Math.floor(new Date("2026-12-20T12:00:00Z").getTime() / 1000);

const holding = (over: Partial<SfinHolding>): SfinHolding => ({
  id: "h",
  created: 0,
  currency: "",
  cost_basis: "0.00",
  description: "Example Fund",
  market_value: "100.00",
  purchase_price: "0.00",
  shares: "1",
  symbol: "EXFND",
  ...over,
});

const account = (
  id: string,
  name: string,
  list: SfinHolding[] | undefined,
): SfinAccount => ({
  id,
  org: { name: "Example Brokerage" },
  name,
  currency: "USD",
  balance: "0",
  "balance-date": BAL_DATE,
  transactions: [],
  ...(list ? { holdings: list } : {}),
});

describe("toHoldingRow", () => {
  it("uses cost basis when given, else shares × purchase price", () => {
    expect(
      toHoldingRow(1, holding({ cost_basis: "80.00" }), null)?.costBasisCents,
    ).toBe(8000);
    expect(
      toHoldingRow(1, holding({ shares: "2.5", purchase_price: "30.10" }), null)
        ?.costBasisCents,
    ).toBe(7525);
    expect(toHoldingRow(1, holding({}), null)?.costBasisCents).toBeNull();
  });

  it("labels a holding with no symbol by its description, and skips one with no value", () => {
    const r = toHoldingRow(
      1,
      holding({ symbol: "", description: "College Portfolio 2033" }),
      "2026-12-20",
    );
    expect(r).toMatchObject({
      symbol: null,
      description: "College Portfolio 2033",
      asOf: "2026-12-20",
    });
    expect(toHoldingRow(1, holding({ market_value: "" }), null)).toBeNull();
  });
});

describe("classify", () => {
  it("prefers your choice, then the built-in list, then patterns", () => {
    const none = new Map();
    expect(classify({ symbol: "fxaix", description: "" }, none)).toBe(
      "us_stock",
    );
    expect(classify({ symbol: "SPAXX", description: "" }, none)).toBe("cash");
    expect(classify({ symbol: "BTC/USD", description: "" }, none)).toBe(
      "crypto",
    );
    expect(
      classify({ symbol: null, description: "NH Portfolio 2033" }, none),
    ).toBe("mixed");
    expect(classify({ symbol: "ZZZZ", description: "" }, none)).toBeNull();
    const mine = new Map([
      [classKey({ symbol: "VTI", description: "" }), "bond" as const],
    ]);
    expect(classify({ symbol: "vti", description: "" }, mine)).toBe("bond");
  });
});

describe("holdings through sync", () => {
  function setup() {
    const db = openDb(":memory:");
    const [acct] = db
      .insert(accounts)
      .values({ name: "Brokerage", type: "investment" })
      .returning()
      .all();
    syncPayload(
      db,
      {
        accounts: [
          account("A", "Brokerage", [
            holding({
              id: "1",
              symbol: "FXAIX",
              market_value: "1200.00",
              shares: "10",
              purchase_price: "100",
            }),
            holding({ id: "2", symbol: "SPAXX", market_value: "50.00" }),
          ]),
          account("B", "401(k)", [
            holding({ id: "3", symbol: "ZZZZ", market_value: "500.00" }),
          ]),
          account("C", "Checking", []),
        ],
      },
      { now: NOW },
    );
    const links = listLinkedAccounts(db);
    const linkA = links.find((l) => l.sfinId === "A");
    if (linkA) mapAccount(db, linkA.sfinId, acct.id);
    return { db, links };
  }

  it("stores positions for every account and totals them", () => {
    const { db } = setup();
    const v = loadInvestments(db);
    expect(v.accounts.map((a) => a.name)).toEqual(["Brokerage", "401(k)"]);
    expect(v.accounts[0]).toMatchObject({
      tracked: true,
      valueCents: 125000,
      costBasisCents: 100000,
      gainCents: 20000,
      unknownBasisCents: 5000,
      asOf: "2026-12-20",
    });
    expect(v.accounts[1].tracked).toBe(false);
    expect(v.totals).toMatchObject({
      valueCents: 175000,
      gainCents: 20000,
      unknownBasisCents: 55000,
    });
    expect(v.allocation).toEqual([
      { assetClass: "us_stock", valueCents: 120000 },
      { assetClass: null, valueCents: 50000 },
      { assetClass: "cash", valueCents: 5000 },
    ]);
  });

  it("replaces positions on the next sync but keeps them when the feed errors", () => {
    const { db } = setup();
    syncPayload(
      db,
      {
        accounts: [
          account("A", "Brokerage", [
            holding({ id: "9", symbol: "VTI", market_value: "10.00" }),
          ]),
        ],
      },
      { now: NOW },
    );
    expect(db.select().from(holdings).all()).toHaveLength(2);
    syncPayload(
      db,
      {
        errors: ["Example Brokerage: Auth required"],
        accounts: [
          account("A", "Brokerage", []),
          account("B", "401(k)", undefined),
        ],
      },
      { now: NOW },
    );
    const left = db.select().from(holdings).all();
    expect(left.map((h) => h.symbol).sort()).toEqual(["VTI", "ZZZZ"]);
  });

  it("hides turned-off accounts and remembers a chosen class", () => {
    const { db } = setup();
    setEnabled(db, "B", false);
    setHoldingClass(db, "SPAXX", "bond");
    const v = loadInvestments(db);
    expect(v.accounts).toHaveLength(1);
    expect(
      v.accounts[0].holdings.find((h) => h.symbol === "SPAXX")?.assetClass,
    ).toBe("bond");
    setHoldingClass(db, "SPAXX", null);
    expect(
      loadInvestments(db).accounts[0].holdings.find((h) => h.symbol === "SPAXX")
        ?.assetClass,
    ).toBe("cash");
  });
});
