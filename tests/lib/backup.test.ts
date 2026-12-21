import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import {
  ensureDefaultCategories,
  findCategoryId,
} from "@/lib/categories/ensure";
import {
  backupDb,
  backupPath,
  backupPrefix,
  inspectBackup,
  listBackups,
  restoreDb,
} from "@/lib/db/backup";
import { type Db, openDb } from "@/lib/db/client";
import { accounts, transactions } from "@/lib/db/schema";

/**
 * `openDb` returns the Drizzle wrapper, not the underlying `better-sqlite3`
 * handle it holds open — but on Windows that handle keeps a lock on the file
 * until closed, and this test removes its temp directory when it's done.
 */
function closeDb(db: Db): void {
  (db as unknown as { $client: Database.Database }).$client.close();
}

describe("backupDb (export reuse)", () => {
  it("copies a seeded database to a named file with a matching transaction count", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pft-backup-"));
    try {
      const dbFile = path.join(dir, "finance.db");
      const db = openDb(dbFile);
      ensureDefaultCategories(db);
      const [a] = db
        .insert(accounts)
        .values({ name: "Chk", type: "checking" })
        .returning()
        .all();
      const groceries = findCategoryId(db, "Groceries") as number;
      db.insert(transactions)
        .values([
          {
            accountId: a.id,
            date: "2026-03-01",
            amountCents: -1000,
            rawDescription: "A",
            merchant: "A",
            dedupeHash: "bk1",
            categoryId: groceries,
          },
          {
            accountId: a.id,
            date: "2026-03-02",
            amountCents: -2000,
            rawDescription: "B",
            merchant: "B",
            dedupeHash: "bk2",
          },
        ])
        .run();

      const backupsDir = path.join(dir, "backups");
      const dest = backupDb(dbFile, backupsDir);
      closeDb(db);

      expect(path.dirname(dest)).toBe(backupsDir);
      expect(path.basename(dest)).toMatch(/^finance-\d{8}-\d{6}\.db$/);

      const copy = openDb(dest);
      expect(copy.select().from(transactions).all()).toHaveLength(2);
      closeDb(copy);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

function seedFile(file: string, n: number): Db {
  const db = openDb(file);
  ensureDefaultCategories(db);
  const [a] = db
    .insert(accounts)
    .values({ name: "Chk", type: "checking" })
    .returning()
    .all();
  for (let i = 0; i < n; i++)
    db.insert(transactions)
      .values({
        accountId: a.id,
        date: `2026-03-${String(i + 1).padStart(2, "0")}`,
        amountCents: -100 * (i + 1),
        rawDescription: `T${i}`,
        merchant: `T${i}`,
        dedupeHash: `${file}-${i}`,
      })
      .run();
  return db;
}

function withDir(fn: (dir: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pft-restore-"));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("backups per book", () => {
  it("names backups after the database and prunes each book on its own", () => {
    withDir((dir) => {
      expect(backupPrefix(path.join(dir, "finance.db"))).toBe("finance");
      expect(backupPrefix(path.join(dir, "business.db"))).toBe("business");
      const personal = path.join(dir, "finance.db");
      const business = path.join(dir, "business.db");
      closeDb(seedFile(personal, 1));
      closeDb(seedFile(business, 2));
      const bdir = path.join(dir, "backups");
      for (let i = 0; i < 3; i++) backupDb(personal, bdir, 2);
      backupDb(business, bdir, 2);
      const names = fs.readdirSync(bdir).filter((f) => f.endsWith(".db"));
      expect(names.filter((n) => n.startsWith("finance-"))).toHaveLength(2);
      expect(names.filter((n) => n.startsWith("business-"))).toHaveLength(1);
      // Reading a backup leaves no -wal/-shm files beside it.
      listBackups(business, bdir);
      expect(fs.readdirSync(bdir).every((f) => f.endsWith(".db"))).toBe(true);
      expect(listBackups(personal, bdir)).toHaveLength(2);
      expect(listBackups(business, bdir)[0].info).toMatchObject({
        transactions: 2,
        accounts: 1,
        lastTransaction: "2026-03-02",
      });
    });
  });

  it("only resolves this book's listed backup names", () => {
    withDir((dir) => {
      const personal = path.join(dir, "finance.db");
      closeDb(seedFile(personal, 1));
      const name = path.basename(backupDb(personal));
      expect(backupPath(personal, name)).toBe(path.join(dir, "backups", name));
      expect(backupPath(personal, `../${name}`)).toBeNull();
      expect(backupPath(path.join(dir, "business.db"), name)).toBeNull();
    });
  });
});

describe("restoreDb", () => {
  it("rejects a file that is not from this app", () => {
    withDir((dir) => {
      const junk = path.join(dir, "junk.db");
      fs.writeFileSync(junk, "not a database");
      expect(inspectBackup(junk).ok).toBe(false);
    });
  });

  it("swaps in the backup after saving the current database", () => {
    withDir((dir) => {
      const file = path.join(dir, "finance.db");
      const live = seedFile(file, 3);
      const old = backupDb(file);
      live
        .insert(transactions)
        .values({
          accountId: 1,
          date: "2026-04-01",
          amountCents: -1,
          rawDescription: "new",
          merchant: "new",
          dedupeHash: "new",
        })
        .run();
      const r = restoreDb(file, old, { close: () => closeDb(live) });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const reopened = openDb(file);
      expect(reopened.select().from(transactions).all()).toHaveLength(3);
      closeDb(reopened);
      // The safety copy holds the 4 rows that were there before the restore.
      expect(inspectBackup(r.safetyBackup)).toMatchObject({
        ok: true,
        info: { transactions: 4 },
      });
    });
  });
});
