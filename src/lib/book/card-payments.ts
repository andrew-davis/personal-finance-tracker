import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { findCategoryId } from "@/lib/categories/ensure";
import { addDays, todayIso } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { transactions } from "@/lib/db/schema";

/**
 * Card payments are one transfer seen from two accounts. The app pairs the two
 * legs when both are present and dated within a few days of each other. A leg
 * whose partner is missing (older history, a card that never exported the
 * payment, a payment dated a week apart) is left uncategorized and lands in
 * Review, even though it can only be a transfer: the other side is one of the
 * owner's own accounts.
 *
 * This marks those stranded legs as transfers. It waits a week first so a
 * normal pair, whose second leg arrives with the next sync, is left to the
 * regular pairing.
 */
const CARD_PAYMENT_LIKE = [
  "%payment%thank%you%",
  "%automatic payment%",
  "%chase credit crd%",
  "%created transfer%",
  "%autopay%",
];
export const STRANDED_AFTER_DAYS = 7;

export function markStrandedCardPayments(
  db: Db,
  today: string = todayIso(),
): number {
  const transferCat = findCategoryId(db, "Transfer");
  if (transferCat === undefined) return 0;
  // Date strings are ISO, so a string compare is a date compare.
  const cutoff = addDays(today, -STRANDED_AFTER_DAYS);
  const looksLikeCardPayment = or(
    ...CARD_PAYMENT_LIKE.map(
      (p) => sql`lower(${transactions.rawDescription}) like ${p}`,
    ),
  );
  return db
    .update(transactions)
    .set({ isTransfer: true, categoryId: transferCat, reviewed: true })
    .where(
      and(
        eq(transactions.isTransfer, false),
        isNull(transactions.categoryId),
        lt(transactions.date, cutoff),
        looksLikeCardPayment,
      ),
    )
    .run().changes;
}
