import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

/**
 * Backups are named after the database they copy: `finance-…` for
 * `data/finance.db`, `business-…` for `data/business.db`. Both books share
 * `data/backups`, so the name keeps each book's copies (and its "keep the
 * last 20" pruning) apart.
 */
export function backupPrefix(file: string): string {
  const base = path.basename(file).replace(/\.db$/i, "");
  return /^[A-Za-z0-9_-]+$/.test(base) ? base : "finance";
}

const backupPattern = (prefix: string) =>
  new RegExp(`^${prefix}-\\d{8}-\\d{6}(-\\d+)?\\.db$`);

export function defaultBackupsDir(file: string): string {
  return path.join(path.dirname(file), "backups");
}

function stamp(): string {
  return new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\..+/, "")
    .replace("T", "-");
}

export function backupDb(
  file: string,
  backupsDir = defaultBackupsDir(file),
  keep = 20,
): string {
  fs.mkdirSync(backupsDir, { recursive: true });
  const prefix = backupPrefix(file);
  let dest = path.join(backupsDir, `${prefix}-${stamp()}.db`);
  // Two backups in the same second (a restore right after an import) must
  // not overwrite each other.
  for (let n = 2; fs.existsSync(dest); n++)
    dest = path.join(backupsDir, `${prefix}-${stamp()}-${n}.db`);
  const src = new Database(file, { readonly: false });
  try {
    src.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    src.close();
  }
  fs.copyFileSync(file, dest);
  const all = fs
    .readdirSync(backupsDir)
    .filter((f) => backupPattern(prefix).test(f))
    .sort()
    .reverse();
  for (const old of all.slice(keep)) fs.unlinkSync(path.join(backupsDir, old));
  return dest;
}

/** What a backup file holds, read without changing it. */
export type BackupInfo = {
  transactions: number;
  accounts: number;
  /** Newest transaction date, `YYYY-MM-DD`, or null when there are none. */
  lastTransaction: string | null;
  /** Which book it came from: a business book has `biz/` categories. */
  book: "personal" | "business";
};

/**
 * Opens `file` read-only and checks it is a database from this app. Returns
 * what it holds, or a reason it cannot be restored.
 */
export function inspectBackup(
  file: string,
): { ok: true; info: BackupInfo } | { ok: false; error: string } {
  let db: Database.Database | undefined;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    const tables = new Set(
      (
        db
          .prepare("select name from sqlite_master where type = 'table'")
          .all() as { name: string }[]
      ).map((r) => r.name),
    );
    for (const t of ["transactions", "accounts", "categories", "settings"])
      if (!tables.has(t))
        return {
          ok: false,
          error: "That file is not a backup from this app.",
        };
    const one = <T>(sql: string) => db?.prepare(sql).get() as T;
    return {
      ok: true,
      info: {
        transactions: one<{ n: number }>("select count(*) n from transactions")
          .n,
        accounts: one<{ n: number }>("select count(*) n from accounts").n,
        lastTransaction: one<{ d: string | null }>(
          "select max(date) d from transactions",
        ).d,
        book: one<{ n: number }>(
          "select count(*) n from categories where seed_key like 'biz/%'",
        ).n
          ? "business"
          : "personal",
      },
    };
  } catch {
    return {
      ok: false,
      error: "That file is not a database the app can read.",
    };
  } finally {
    db?.close();
    // A read-only open of a WAL database still leaves -wal/-shm files beside
    // it. Backups and uploads are single files (backupDb checkpoints first),
    // so these are only what this open made: remove them.
    for (const ext of ["-wal", "-shm"])
      fs.rmSync(`${file}${ext}`, { force: true });
  }
}

export type BackupEntry = {
  name: string;
  /** ISO time the file was written. */
  modified: string;
  bytes: number;
  info: BackupInfo | null;
};

/** This book's backups, newest first. */
export function listBackups(
  file: string,
  backupsDir = defaultBackupsDir(file),
): BackupEntry[] {
  if (!fs.existsSync(backupsDir)) return [];
  const pattern = backupPattern(backupPrefix(file));
  return fs
    .readdirSync(backupsDir)
    .filter((f) => pattern.test(f))
    .sort()
    .reverse()
    .map((name) => {
      const full = path.join(backupsDir, name);
      const st = fs.statSync(full);
      const inspected = inspectBackup(full);
      return {
        name,
        modified: st.mtime.toISOString(),
        bytes: st.size,
        info: inspected.ok ? inspected.info : null,
      };
    });
}

/** The full path of a listed backup, or null for any other name. */
export function backupPath(
  file: string,
  name: string,
  backupsDir = defaultBackupsDir(file),
): string | null {
  if (name !== path.basename(name)) return null;
  if (!backupPattern(backupPrefix(file)).test(name)) return null;
  const full = path.join(backupsDir, name);
  return fs.existsSync(full) ? full : null;
}

/**
 * Replaces the database at `file` with the backup at `source`. The current
 * database is backed up first, so a restore can itself be undone. The caller
 * must close its own connection to `file` before calling (see `closeDb`);
 * the next `getDb()` reopens it and applies any newer migrations.
 */
export function restoreDb(
  file: string,
  source: string,
  opts: { backupsDir?: string; close: () => void },
): { ok: true; safetyBackup: string } | { ok: false; error: string } {
  const checked = inspectBackup(source);
  if (!checked.ok) return checked;
  const safetyBackup = backupDb(file, opts.backupsDir);
  opts.close();
  const tmp = `${file}.restoring`;
  fs.copyFileSync(source, tmp);
  for (const ext of ["-wal", "-shm"])
    fs.rmSync(`${file}${ext}`, { force: true });
  fs.renameSync(tmp, file);
  return { ok: true, safetyBackup };
}
