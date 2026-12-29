import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openDb } from "@/lib/db/client";
import { accounts, imports, transactions } from "@/lib/db/schema";
import {
  importHistory,
  matchSynced,
  planHistory,
  syncedAccounts,
} from "@/lib/import/history";

const FROM = "2026-02-01";
const CARD_HEAD =
  "Transaction Date,Post Date,Description,Category,Type,Amount,Memo";
// SimpleFIN's rows for the made-up card, dated by posting.
const SYNCED: [string, number, string][] = [
  ["2026-03-10", -1000, "CORNER CAFE"],
  ["2026-03-11", -2000, "BOOK NOOK"],
  ["2026-03-12", -3000, "GARDEN SHED"],
  ["2026-03-13", -4000, "PET PLACE"],
  ["2026-03-14", -5000, "TOY TOWN"],
  ["2026-03-15", 7500, "Payment Thank You"],
];
// The same rows as the bank exports them, bought a day or two earlier.
const OVERLAP = [
  "03/08/2026,03/10/2026,CORNER CAFE,Food & Drink,Sale,-10.00,",
  "03/10/2026,03/11/2026,BOOK NOOK,Shopping,Sale,-20.00,",
  "03/11/2026,03/12/2026,GARDEN SHED,Home,Sale,-30.00,",
  "03/12/2026,03/13/2026,PET PLACE,Shopping,Sale,-40.00,",
  "03/13/2026,03/14/2026,TOY TOWN,Shopping,Sale,-50.00,",
  "03/15/2026,03/15/2026,Payment Thank You,,Payment,75.00,",
];
const OLDER = [
  "01/30/2026,01/31/2026,TOO OLD,Shopping,Sale,-1.00,",
  "01/31/2026,02/01/2026,FIRST DAY,Shopping,Sale,-2.00,",
  "02/14/2026,02/15/2026,VENDING,Food & Drink,Sale,-3.00,",
  "02/14/2026,02/15/2026,VENDING,Food & Drink,Sale,-3.00,",
  "03/07/2026,03/09/2026,LAST DAY,Shopping,Sale,-4.00,",
];
const csv = (...lines: string[]) => [CARD_HEAD, ...lines].join("\n");
const file = (text: string, filename = "card.csv") => ({ filename, text });

function book() {
  const db = openDb(":memory:");
  const mk = (name: string, type: "checking" | "credit") =>
    db.insert(accounts).values({ name, type }).returning().all()[0].id;
  const card = mk("Made-up Card", "credit");
  const checking = mk("Made-up Checking", "checking");
  const sync = (accountId: number, rows: [string, number, string][]) => {
    for (const [i, [date, amountCents, raw]] of rows.entries())
      db.insert(transactions)
        .values({
          accountId,
          date,
          amountCents,
          rawDescription: raw,
          merchant: raw,
          externalId: `x${accountId}-${i}`,
          dedupeHash: `h${accountId}-${i}`,
        })
        .run();
  };
  sync(card, SYNCED);
  sync(checking, [
    ["2026-03-10", -999, "OTHER"],
    ["2026-03-15", 123456, "PAY"],
  ]);
  const count = () => db.select().from(transactions).all().length;
  return { db, card, checking, count };
}

describe("older history import", () => {
  it("recognizes the account and keeps only rows between the start and SimpleFIN", () => {
    const { db, card } = book();
    const { plans, skipped } = planHistory(
      db,
      [file(csv(...OLDER, ...OVERLAP))],
      { from: FROM },
    );
    expect(skipped).toEqual([]);
    expect(plans[0].account.id).toBe(card);
    // Dated by posting: a purchase on Jan 31 that posted Feb 1 is in.
    expect(plans[0].rows.map((r) => [r.date, r.rawDescription])).toEqual([
      ["2026-02-01", "FIRST DAY"],
      ["2026-02-15", "VENDING"],
      ["2026-02-15", "VENDING"],
      ["2026-03-09", "LAST DAY"],
    ]);
    expect(plans[0]).toMatchObject({ beforeStart: 1, alreadySynced: 6 });
  });

  it("does not import a row the file dates just before SimpleFIN's first one", () => {
    const { db } = book();
    const early = OVERLAP.map((l) => l.replace("03/10/2026,C", "03/09/2026,C"));
    const { plans } = planHistory(db, [file(csv(...early))], { from: FROM });
    expect(plans[0].rows).toEqual([]);
    expect(plans[0].alreadySynced).toBe(6);
  });

  it("reports rows missing from SimpleFIN and rows after the last sync", () => {
    const { db } = book();
    const { plans } = planHistory(
      db,
      [
        file(
          csv(
            ...OVERLAP,
            "03/12/2026,03/12/2026,MISSING,Shopping,Sale,-8.88,",
            "03/20/2026,03/20/2026,NEWER,Shopping,Sale,-9.99,",
          ),
        ),
      ],
      { from: FROM },
    );
    expect(plans[0].notInSync.map((r) => r.rawDescription)).toEqual([
      "MISSING",
    ]);
    expect(plans[0].afterSync).toBe(1);
    expect(plans[0].rows).toEqual([]);
  });

  it("skips files of another book, unknown formats and unreadable rows", () => {
    const { db } = book();
    const stranger = Array.from(
      { length: 8 },
      (_, i) => `03/1${i}/2026,03/1${i}/2026,ELSE,Shopping,Sale,-${i}.77,`,
    );
    const { plans, skipped } = planHistory(
      db,
      [
        file(csv(...stranger), "stranger.csv"),
        file("a,b\n1,2", "odd.csv"),
        file(csv(...OVERLAP, "x,not a date,BAD,,Sale,-1.00,"), "bad.csv"),
      ],
      { from: FROM },
    );
    expect(plans).toEqual([]);
    expect(skipped.map((s) => s.filename)).toEqual([
      "stranger.csv",
      "odd.csv",
      "bad.csv",
    ]);
  });

  it("goes by the digits in the name when a file ends before SimpleFIN starts", () => {
    const { db, card } = book();
    db.update(accounts)
      .set({ name: "Made-up Card (1111)" })
      .where(eq(accounts.id, card))
      .run();
    const plan = (text: string, name: string) =>
      planHistory(db, [file(text, name)], { from: FROM }).plans;
    const old = csv(...OLDER);
    expect(plan(old, "Card1111_Activity_2025.csv")[0].account.id).toBe(card);
    expect(plan(old, "Card2222_Activity_2025.csv")).toEqual([]);
    // It reaches SimpleFIN's dates but disagrees with them: don't trust the name.
    const wrong = csv(
      ...OLDER,
      "03/12/2026,03/12/2026,ELSE,Shopping,Sale,-7.77,",
    );
    expect(plan(wrong, "Card1111_Activity_2025.csv")).toEqual([]);
  });

  it("takes an account given by hand when a file has no overlap", () => {
    const { db, card } = book();
    const files = [file(csv(...OLDER))];
    expect(planHistory(db, files, { from: FROM }).plans).toEqual([]);
    const { plans } = planHistory(db, files, {
      from: FROM,
      accountFor: { "card.csv": card },
    });
    expect(plans[0].rows).toHaveLength(4);
  });

  it("reads Ally and Target exports with the right sign", () => {
    const { db, checking } = book();
    const accountFor = { "a.csv": checking, "t.csv": checking };
    const { plans } = planHistory(
      db,
      [
        file(
          "Date, Time, Amount, Type, Description\n2026-02-02,01:02:03,-5.00,Withdrawal,SHOP",
          "a.csv",
        ),
        file(
          '\uFEFF"Transaction Date","Posting Date","Ref#","Amount","Description","Last 4 of Card/Account","Transaction Type"\n"2026-02-02","2026-02-03","R1","5.00","SHOP","","Sale"\n"2026-02-04","2026-02-04","R2","-2.00","SHOP","","Return"',
          "t.csv",
        ),
      ],
      { from: FROM, accountFor },
    );
    expect(
      plans.map((p) => p.rows.map((r) => [r.date, r.amountCents])),
    ).toEqual([
      [["2026-02-02", -500]],
      [
        ["2026-02-03", -500],
        ["2026-02-04", 200],
      ],
    ]);
  });

  it("imports once, keeps true repeats, and counts a row in two files once", () => {
    const { db, card, count } = book();
    const files = [
      file(csv(...OLDER, ...OVERLAP), "a.csv"),
      file(csv(...OLDER.slice(2), ...OVERLAP), "b.csv"),
    ];
    const plan = () => planHistory(db, files, { from: FROM }).plans;
    const before = count();
    const dry = importHistory(db, plan(), { from: FROM, dryRun: true });
    expect(dry.imported).toBe(4);
    expect(count()).toBe(before);
    expect(db.select().from(imports).all()).toEqual([]);

    expect(importHistory(db, plan(), { from: FROM })).toEqual(dry);
    expect(count()).toBe(before + 4);
    expect(
      db
        .select()
        .from(transactions)
        .where(eq(transactions.rawDescription, "VENDING"))
        .all(),
    ).toHaveLength(2);
    expect(syncedAccounts(db).find((a) => a.id === card)?.first).toBe(
      "2026-03-10",
    );

    expect(importHistory(db, plan(), { from: FROM }).imported).toBe(0);
    // An earlier start date later on adds only the extra rows.
    const earlier = { from: "2026-01-01" };
    const more = planHistory(db, files, earlier).plans;
    expect(importHistory(db, more, earlier).imported).toBe(1);
  });

  it("matches repeat charges one to one, nearest date first", () => {
    const rows = ["2026-03-10", "2026-03-11"].map((date) => ({
      date,
      amountCents: -500,
    }));
    expect([
      ...matchSynced(rows, [{ date: "2026-03-11", amountCents: -500 }]),
    ]).toEqual([1]);
  });
});
