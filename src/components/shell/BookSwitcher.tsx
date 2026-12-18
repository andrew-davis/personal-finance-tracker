"use client";
import { useEffect, useState } from "react";
import {
  BOOK_LABEL,
  type Book,
  type BookSwitch,
  otherBookHref,
} from "@/lib/book";
import { cn } from "@/lib/utils";

/**
 * Personal / Business toggle. Each book is its own server, so the other
 * side is a plain link to the other book's Home page. The link is built
 * after mount because it depends on the host the page was opened from
 * (localhost, the desktop's LAN name, or a tunnel hostname).
 */
export function BookSwitcher({ sw }: { sw: BookSwitch }) {
  const [otherHref, setOtherHref] = useState<string | null>(null);
  useEffect(() => {
    setOtherHref(otherBookHref(sw, new URL(window.location.href)));
  }, [sw]);
  const order: Book[] = ["personal", "business"];
  return (
    <nav
      aria-label="Book"
      className="mb-4 flex rounded-control bg-subtle p-1 text-caption font-medium"
    >
      {order.map((b) =>
        b === sw.book ? (
          <span
            key={b}
            aria-current="true"
            className="flex-1 rounded-control bg-card px-3 py-1 text-center text-ink shadow-card"
          >
            {BOOK_LABEL[b]}
          </span>
        ) : (
          <a
            key={b}
            href={otherHref ?? undefined}
            aria-disabled={otherHref === null}
            className={cn(
              "flex-1 rounded-control px-3 py-1 text-center text-ink-2 hover:text-ink",
              otherHref === null && "pointer-events-none",
            )}
          >
            {BOOK_LABEL[b]}
          </a>
        ),
      )}
    </nav>
  );
}
