import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { localDay } from "@/lib/dates";
import { openDb } from "@/lib/db/client";
import { bumpRequests, getRequestState } from "@/lib/simplefin/store";

const NOW = new Date("2026-09-07T15:30:00Z");

describe("shared SimpleFIN request counter", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sfin-counter-"));
    file = path.join(dir, "requests.json");
    process.env.FINANCE_SIMPLEFIN_COUNTER = file;
  });
  afterEach(() => {
    delete process.env.FINANCE_SIMPLEFIN_COUNTER;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("counts both books' requests together", () => {
    const personal = openDb(":memory:");
    const business = openDb(":memory:");
    bumpRequests(personal, NOW, 3);
    bumpRequests(business, NOW, 2);
    const today = { day: localDay(NOW), count: 5 };
    expect(getRequestState(personal)).toEqual(today);
    expect(getRequestState(business)).toEqual(today);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual(today);
  });

  it("starts from the book's own count when the file is missing or broken", () => {
    delete process.env.FINANCE_SIMPLEFIN_COUNTER;
    const db = openDb(":memory:");
    bumpRequests(db, NOW, 4);
    process.env.FINANCE_SIMPLEFIN_COUNTER = file;
    expect(getRequestState(db).count).toBe(4);
    fs.writeFileSync(file, "{not json");
    expect(bumpRequests(db, NOW).count).toBe(5);
    expect(getRequestState(openDb(":memory:")).count).toBe(5);
  });
});
