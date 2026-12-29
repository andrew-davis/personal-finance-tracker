/**
 * Adds older bank history from CSV exports to the personal book, up to where
 * SimpleFIN takes over. Stop the app first.
 *
 *   npm run import:history -- "C:\path\to\folder" --from 2025-07-01 --dry-run
 *   npm run import:history -- "C:\path\to\folder" --from 2025-07-01
 *   npm run import:history -- one.csv two.csv --from 2025-07-01
 *   npm run import:history -- one.csv --from 2025-07-01 --account "one.csv=3"
 *
 * Give it CSV files or a folder of them. Each file is matched to an account by
 * comparing its recent rows with what SimpleFIN already brought in, or by the
 * last four digits in its name when it ends before that; files that match
 * nothing in this book are skipped. The database is backed up first.
 */
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { isIsoDate } from "../src/lib/dates";
import { backupDb } from "../src/lib/db/backup";
import { dbPath, openDb } from "../src/lib/db/client";
import {
  importHistory,
  planHistory,
  syncedAccounts,
} from "../src/lib/import/history";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: "string" },
    db: { type: "string" },
    account: { type: "string", multiple: true },
    "dry-run": { type: "boolean" },
  },
});
const from = values.from;
if (!positionals.length || !from || !isIsoDate(from))
  fail(
    'Usage: npm run import:history -- <folder or files> --from YYYY-MM-DD [--dry-run] [--db file] [--account "file.csv=id"]',
  );

const paths = positionals.flatMap((p) => {
  if (!fs.existsSync(p)) fail(`Not found: ${p}`);
  if (!fs.statSync(p).isDirectory()) return [p];
  return fs
    .readdirSync(p)
    .filter((f) => /\.csv$/i.test(f))
    .sort()
    .map((f) => path.join(p, f));
});
if (!paths.length) fail("No CSV files there.");

const dbFile = values.db ?? dbPath();
if (!fs.existsSync(dbFile)) fail(`No database at ${dbFile}.`);
const db = openDb(dbFile);

const accountFor: Record<string, number> = {};
for (const spec of values.account ?? []) {
  const m = /^(.*)=(\d+)$/.exec(spec);
  if (!m || !paths.some((p) => path.basename(p) === m[1]))
    fail(`Bad --account value: ${spec}`);
  accountFor[m[1]] = Number(m[2]);
}

const { plans, skipped } = planHistory(
  db,
  paths.map((p) => ({
    filename: path.basename(p),
    text: fs.readFileSync(p, "utf8"),
  })),
  { from, accountFor },
);

for (const p of plans) {
  const dates = p.rows.map((r) => r.date).sort();
  console.log(`${p.filename}\n  -> ${p.account.name}`);
  console.log(
    `  ${p.rows.length} rows to import${dates.length ? ` (${dates[0]} to ${dates[dates.length - 1]})` : ""}; SimpleFIN starts ${p.account.first}`,
  );
  console.log(
    `  left out: ${p.beforeStart} before ${from}, ${p.alreadySynced} already synced, ${p.afterSync} newer than the last sync`,
  );
  if (p.notInSync.length) {
    console.log(
      `  CHECK: ${p.notInSync.length} rows fall inside SimpleFIN's dates but are not in the app (not imported):`,
    );
    for (const r of p.notInSync.slice(0, 10))
      console.log(
        `    ${r.date}  ${(r.amountCents / 100).toFixed(2)}  ${r.rawDescription}`,
      );
  }
}
for (const s of skipped) console.log(`${s.filename}\n  SKIPPED: ${s.reason}`);
if (skipped.length) {
  console.log("Accounts with SimpleFIN transactions, for --account:");
  for (const a of syncedAccounts(db)) console.log(`  ${a.id}  ${a.name}`);
}
if (!plans.length) fail("Nothing to import.");

const dryRun = values["dry-run"] ?? false;
const backup = dryRun ? null : backupDb(dbFile);
const r = importHistory(db, plans, { from, dryRun });
const already = r.files.reduce((n, f) => n + f.alreadyThere, 0);
console.log(
  `\n${dryRun ? "Would import" : "Imported"} ${r.imported} rows${already ? ` (${already} were already imported)` : ""}: ${r.categorized} categorized by your rules, ${r.transfers} transfers, ${r.uncategorized} left for Review.`,
);
console.log(
  dryRun
    ? "Dry run: nothing written."
    : `A backup from before the import is at ${backup}. To undo, restore it in Settings > Data.`,
);
