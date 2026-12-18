import { describe, expect, it } from "vitest";
import {
  bookSwitch,
  currentBook,
  isPersonalOnly,
  otherBookHref,
} from "@/lib/book";

describe("books", () => {
  it("is the personal book unless told otherwise", () => {
    expect(currentBook({})).toBe("personal");
    expect(currentBook({ FINANCE_BOOK: "nonsense" })).toBe("personal");
    expect(currentBook({ FINANCE_BOOK: " Business " })).toBe("business");
  });

  it("shows no switcher when only one book runs", () => {
    expect(bookSwitch({})).toBeNull();
    expect(bookSwitch({ FINANCE_OTHER_BOOK_PORT: "0" })).toBeNull();
    expect(bookSwitch({ FINANCE_OTHER_BOOK_URL: "javascript:x" })).toBeNull();
  });

  it("links to the other book on the same host by port", () => {
    const sw = bookSwitch({ FINANCE_OTHER_BOOK_PORT: "3001" });
    expect(sw).toEqual({
      book: "personal",
      other: "business",
      otherUrl: null,
      otherPort: 3001,
    });
    if (!sw) throw new Error("no switch");
    expect(
      otherBookHref(sw, new URL("http://desktop:3000/transactions?x=1")),
    ).toBe("http://desktop:3001/home");
  });

  it("prefers an explicit URL, e.g. behind a tunnel", () => {
    const sw = bookSwitch({
      FINANCE_BOOK: "business",
      FINANCE_OTHER_BOOK_PORT: "3000",
      FINANCE_OTHER_BOOK_URL: "https://finance.example.com",
    });
    if (!sw) throw new Error("no switch");
    expect(sw.other).toBe("personal");
    expect(otherBookHref(sw, new URL("https://biz.example.com/home"))).toBe(
      "https://finance.example.com/home",
    );
  });

  it("knows which pages are personal-only", () => {
    expect(isPersonalOnly("/budget")).toBe(true);
    expect(isPersonalOnly("/budget/setup")).toBe(true);
    expect(isPersonalOnly("/budgets")).toBe(false);
    expect(isPersonalOnly("/transactions")).toBe(false);
  });
});
