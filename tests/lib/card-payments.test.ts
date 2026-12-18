import { describe, expect, it } from "vitest";
import { markStrandedCardPayments } from "@/lib/book/card-payments";
import { ensureDefaultCategories } from "@/lib/categories/ensure";
import { openDb } from "@/lib/db/client";
import { accounts, categories, transactions } from "@/lib/db/schema";

function setup() {
  const db = openDb(":memory:");
  ensureDefaultCategories(db);
  const acct = db
    .insert(accounts)
    .values({ name: "Studio Checking", type: "checking" })
    .returning()
    .all()[0].id;
  let n = 0;
  const add = (date: string, desc: string, cents: number) =>
    db
      .insert(transactions)
      .values({
        accountId: acct,
        date,
        amountCents: cents,
        rawDescription: desc,
        merchant: desc,
        dedupeHash: `h${++n}`,
      })
      .returning()
      .all()[0].id;
  const get = (id: number) =>
    db
      .select()
      .from(transactions)
      .all()
      .find((t) => t.id === id);
  return { db, add, get };
}

describe("markStrandedCardPayments", () => {
  it("marks old card payments whose other leg never paired as transfers", () => {
    const { db, add, get } = setup();
    const old = add("2023-12-05", "CHASE CREDIT CRD AUTOPAYBUS", -1880);
    const thanks = add("2024-01-02", "Payment Thank You-Mobile", 5000);
    const other = add("2024-01-02", "ADOBE *CREATIVE CLOUD", -5499);
    expect(markStrandedCardPayments(db, "2026-12-18")).toBe(2);
    expect(get(old)).toMatchObject({ isTransfer: true, reviewed: true });
    expect(get(old)?.categoryId).not.toBeNull();
    expect(get(thanks)).toMatchObject({ isTransfer: true });
    expect(get(other)).toMatchObject({ isTransfer: false, categoryId: null });
  });

  it("leaves a recent payment alone so the normal pairing can find its other leg", () => {
    const { db, add, get } = setup();
    const recent = add("2026-12-15", "CHASE CREDIT CRD EPAY", -21081);
    expect(markStrandedCardPayments(db, "2026-12-18")).toBe(0);
    expect(get(recent)).toMatchObject({ isTransfer: false, categoryId: null });
  });

  it("does not touch rows that already have a category or are already transfers", () => {
    const { db, add, get } = setup();
    const cat = db.select().from(categories).all()[0].id;
    const done = add("2024-02-01", "AUTOPAY TO CARD", -1000);
    db.update(transactions).set({ categoryId: cat }).run();
    expect(markStrandedCardPayments(db, "2026-12-18")).toBe(0);
    expect(get(done)?.categoryId).toBe(cat);
  });
});
