import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openDb } from "@/lib/db/client";
import {
  accounts,
  balanceSnapshots,
  categories,
  transactions,
  transferPairs,
} from "@/lib/db/schema";
import {
  cleanDescription,
  importWaveLedger,
  matchAccounts,
  parseWaveLedger,
} from "@/lib/import/wave";

// A made-up ledger in the shape of Wave's "Account Transactions" report.
const LEDGER = `\uFEFFAccount Transactions
Example Studio
Date Range: 2020-01-01 to 2026-12-18
Report Type: Accrual (Paid & Unpaid)
ACCOUNT NUMBER,DATE,DESCRIPTION,DEBIT (In Business Currency),CREDIT (In Business Currency),BALANCE (In Business Currency)
,Studio Checking (1111),,,,
Starting Balance,,,,,$0.00
,2026-01-05,Wave PAYOUT,"$1,000.00",,"$1,000.00"
,2026-01-10,CARD CO EPAY~ Future Amount: 50 ~ Tran: ACHDW,,$50.00,$950.00
,2026-01-12,Internet transfer from Savings account XXXX,"$2,000.00",,"$2,950.00"
,2026-01-15,Interest Paid,$0.14,,"$2,950.14"
Totals and Ending Balance,,,"$3,000.14",$50.00,"$2,950.14"
Balance Change,,,"$2,950.14",,
,Studio Card (2222),,,,
Starting Balance,,,,,$0.00
,2026-01-02,ACME HOSTING,,$30.00,$30.00
,2026-01-03,ADOBE *CREATIVE CLOUD,,$54.99,$84.99
,2026-01-10,Payment Thank You-Mobile,$50.00,,$34.99
,2026-01-20,MYSTERY SHOP,,$9.99,$44.98
Totals and Ending Balance,,,$50.00,$94.98,$44.98
Balance Change,,,,$44.98,
,Transfer Clearing,,,,
Starting Balance,,,,,$0.00
,2026-01-05,Wave PAYOUT,,"$1,000.00",
,2026-01-10,CARD CO EPAY,$50.00,,
,2026-01-10,Payment Thank You-Mobile,,$50.00,
,Interest,,,,
Starting Balance,,,,,$0.00
,2026-01-15,Interest Paid,,$0.14,
,Computer – Software,,,,
Starting Balance,,,,,$0.00
,2026-01-03,ADOBE *CREATIVE CLOUD,$54.99,,
,2026-01-02,ACME HOSTING,$30.00,,
,Owner Investment / Drawings,,,,
Starting Balance,,,,,$0.00
,2026-01-12,Internet transfer from Savings account XXXX,,"$2,000.00",
,Uncategorized Expense,,,,
Starting Balance,,,,,$0.00
,2026-01-20,MYSTERY SHOP,$9.99,,
`;

function book() {
  const db = openDb(":memory:");
  const mk = (name: string, type: "checking" | "credit") =>
    db.insert(accounts).values({ name, type }).returning().all()[0].id;
  return {
    db,
    chk: mk("Studio Checking (1111)", "checking"),
    card: mk("Studio Card (2222)", "credit"),
  };
}

describe("Wave ledger import", () => {
  it("reads bank rows and joins each to its category account", () => {
    const { rows, sections } = parseWaveLedger(LEDGER);
    expect(sections).toEqual(["Studio Checking (1111)", "Studio Card (2222)"]);
    expect(rows).toHaveLength(8);
    const by = (d: string) => rows.find((r) => r.description.startsWith(d));
    // Money in is positive, card charges negative.
    expect(by("Wave PAYOUT")).toMatchObject({
      amountCents: 100000,
      counterAccount: "Transfer Clearing",
    });
    expect(by("ADOBE")).toMatchObject({
      amountCents: -5499,
      counterAccount: "Computer – Software",
      balanceCents: 8499,
    });
    expect(by("Payment Thank You")).toMatchObject({ amountCents: 5000 });
    expect(by("MYSTERY")?.counterAccount).toBe("Uncategorized Expense");
    expect(
      cleanDescription("CARD CO EPAY~ Future Amount: 50 ~ Tran: ACHDW"),
    ).toBe("CARD CO EPAY");
  });

  it("matches accounts by the last four digits", () => {
    expect(
      matchAccounts(
        ["Studio Checking (1111)", "Other (9999)"],
        [{ id: 7, name: "Studio Checking (1111)", institution: null }],
      ),
    ).toEqual({
      matched: { "Studio Checking (1111)": 7 },
      unmatched: ["Other (9999)"],
    });
  });

  it("imports with Wave's categories, pairs card payments and skips rows already there", () => {
    const { db, chk, card } = book();
    // SimpleFIN already brought in the Adobe charge, uncategorized, under different text and a day later.
    db.insert(transactions)
      .values({
        accountId: card,
        date: "2026-01-04",
        amountCents: -5499,
        rawDescription: "SQ *STUDIO TOOLS SAN JOSE CA",
        merchant: "Adobe",
        dedupeHash: "sf1",
      })
      .run();
    const r = importWaveLedger(db, LEDGER, {
      accountIds: { "Studio Checking (1111)": chk, "Studio Card (2222)": card },
      filename: "ledger.csv",
    });
    expect(r).toMatchObject({
      rowsInFile: 8,
      imported: 7,
      alreadyThere: 1,
      categorizedExisting: 1,
      uncategorized: 3, // both card payment legs wait for transfer pairing; MYSTERY stays open
    });

    const keyOf = (accountId: number, desc: string) => {
      const row = db
        .select()
        .from(transactions)
        .where(eq(transactions.accountId, accountId))
        .all()
        .find((t) => t.rawDescription.startsWith(desc));
      const cat = row?.categoryId
        ? db
            .select()
            .from(categories)
            .where(eq(categories.id, row.categoryId))
            .get()?.seedKey
        : null;
      return { row, cat };
    };
    expect(keyOf(chk, "Wave PAYOUT").cat).toBe(
      "biz/income/retainers-recurring",
    );
    expect(keyOf(chk, "Interest").cat).toBe("biz/income/other-business-income");
    expect(keyOf(chk, "Internet transfer").cat).toBe(
      "biz/owner/owner-contribution",
    );
    expect(keyOf(card, "ACME").cat).toBe("biz/tech/software-saas");
    // The SimpleFIN row got Wave's category instead of a duplicate.
    expect(keyOf(card, "SQ *STUDIO").cat).toBe("biz/tech/software-saas");
    expect(
      db
        .select()
        .from(transactions)
        .where(eq(transactions.accountId, card))
        .all(),
    ).toHaveLength(4);
    expect(keyOf(card, "MYSTERY").cat).toBeNull();
    // The two halves of the card payment are paired as a transfer.
    expect(db.select().from(transferPairs).all()).toHaveLength(1);
    expect(keyOf(chk, "CARD CO EPAY").row?.isTransfer).toBe(true);
    // Wave's balance after the last row of each day is kept.
    expect(
      db
        .select()
        .from(balanceSnapshots)
        .where(eq(balanceSnapshots.accountId, chk))
        .all()
        .find((s) => s.date === "2026-01-15")?.balanceCents,
    ).toBe(295014);
  });

  it("refuses to import the same file twice", () => {
    const { db, chk, card } = book();
    const opts = {
      accountIds: { "Studio Checking (1111)": chk, "Studio Card (2222)": card },
      filename: "l.csv",
    };
    importWaveLedger(db, LEDGER, opts);
    expect(() => importWaveLedger(db, LEDGER, opts)).toThrow(
      "already-imported",
    );
  });
});
