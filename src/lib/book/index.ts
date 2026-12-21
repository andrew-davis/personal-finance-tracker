/**
 * Books: one copy of the app per set of accounts. Each book is its own
 * process with its own database (`FINANCE_DB`); `FINANCE_BOOK` says which
 * one this process serves. With neither set the app is the single personal
 * book it has always been. See docs/BOOKS.md.
 */
export type Book = "personal" | "business";

type Env = Record<string, string | undefined>;

export const BOOK_LABEL: Record<Book, string> = {
  personal: "Personal",
  business: "Business",
};

/** Pages that only make sense for household money; hidden in a business book. */
export const PERSONAL_ONLY_PATHS = [
  "/weekly",
  "/budget",
  "/goals",
  "/debt",
  "/investments",
];

export function currentBook(env: Env = process.env): Book {
  return env.FINANCE_BOOK?.trim().toLowerCase() === "business"
    ? "business"
    : "personal";
}

/** Where the other book lives; null when only one book runs. */
export type BookSwitch = {
  book: Book;
  other: Book;
  /** Full URL of the other book, when set explicitly (e.g. behind a tunnel). */
  otherUrl: string | null;
  /** Port of the other book on the same host, used when no URL is set. */
  otherPort: number | null;
};

export function bookSwitch(env: Env = process.env): BookSwitch | null {
  const book = currentBook(env);
  const other: Book = book === "business" ? "personal" : "business";
  const url = env.FINANCE_OTHER_BOOK_URL?.trim() || null;
  const otherUrl = url && /^https?:\/\//i.test(url) ? url : null;
  const portRaw = Number(env.FINANCE_OTHER_BOOK_PORT);
  const otherPort =
    Number.isInteger(portRaw) && portRaw > 0 && portRaw < 65536
      ? portRaw
      : null;
  if (!otherUrl && otherPort === null) return null;
  return { book, other, otherUrl, otherPort };
}

/** The other book's Home page, as seen from `here` (the current page's URL). */
export function otherBookHref(sw: BookSwitch, here: URL): string {
  if (sw.otherUrl) return new URL("/home", sw.otherUrl).toString();
  const target = new URL("/home", here);
  target.port = String(sw.otherPort);
  return target.toString();
}

export function isPersonalOnly(path: string): boolean {
  return PERSONAL_ONLY_PATHS.some(
    (p) => path === p || path.startsWith(`${p}/`),
  );
}
