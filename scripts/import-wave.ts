/**
 * Imports a Wave "Account Transactions" CSV into the business book, with
 * Wave's categories. Stop the app first.
 *
 *   npm run import:wave -- "C:\path\to\Account_Transactions.csv"
 *   npm run import:wave -- file.csv --dry-run     # show what would happen
 *   npm run import:wave -- file.csv --db data\business.db
 *   npm run import:wave -- file.csv --account "Studio Checking (1111)=3" --account "Studio Card (2222)=4"
 *
 * Accounts are matched by the last four digits in Wave's section titles
 * against your accounts' names. Pass --account when a match fails. The
 * database is copied to <db>.before-wave-import first.
 */
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../src/lib/db/client";
import {
  importWaveLedger,
  listAppAccounts,
  matchAccounts,
  parseWaveLedger,
  waveCategory,
} from "../src/lib/import/wave";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const values = (name: string) =>
  args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]] : []));
const file = args.find(
  (a, i) =>
    !a.startsWith("--") &&
    !values("--db").includes(a) &&
    !values("--account").includes(a) &&
    args[i - 1] !== "--db" &&
    args[i - 1] !== "--account",
);
if (!file) {
  console.error(
    'Usage: npm run import:wave -- <wave-ledger.csv> [--dry-run] [--db file] [--account "Section (1234)=id"]',
  );
  process.exit(1);
}
const dbFile =
  values("--db")[0] ??
  process.env.FINANCE_BUSINESS_DB ??
  path.join("data", "business.db");
if (!fs.existsSync(dbFile)) {
  console.error(
    `No business book at ${dbFile}. Run \`npm run book:business\` first.`,
  );
  process.exit(1);
}
const text = fs.readFileSync(file, "utf8");
const { rows, sections } = parseWaveLedger(text);
if (rows.length === 0) {
  console.error(
    "No bank rows found. Is this Wave's Account Transactions report?",
  );
  process.exit(1);
}

const db = openDb(dbFile);
const apps = listAppAccounts(db);
const { matched, unmatched } = matchAccounts(sections, apps);
for (const spec of values("--account")) {
  const m = /^(.*)=(\d+)$/.exec(spec);
  if (!m) {
    console.error(`Bad --account value: ${spec}`);
    process.exit(1);
  }
  matched[m[1]] = Number(m[2]);
}
const missing = sections.filter((s) => matched[s] === undefined);
if (missing.length) {
  console.error(`Could not match: ${missing.join(", ")}`);
  console.error("Your accounts:");
  for (const a of apps) console.error(`  ${a.id}  ${a.name} (${a.type})`);
  console.error('Pass --account "Section title=id" for each.');
  process.exit(1);
}
void unmatched;

console.log(`${rows.length} bank rows in ${sections.length} accounts:`);
for (const s of sections) {
  const mine = rows.filter((r) => r.section === s);
  const none = mine.filter((r) => waveCategory(r) === null).length;
  console.log(
    `  ${s} -> app account ${matched[s]}: ${mine.length} rows (${mine[0].date} to ${mine[mine.length - 1].date}), ${none} without a category (transfers and unknowns)`,
  );
}
if (flag("--dry-run")) {
  console.log("Dry run: nothing written.");
  process.exit(0);
}
const backup = `${dbFile}.before-wave-import`;
fs.copyFileSync(dbFile, backup);
try {
  const r = importWaveLedger(db, text, {
    accountIds: matched,
    filename: path.basename(file),
  });
  console.log(
    `Imported ${r.imported} rows; ${r.alreadyThere} were already in the book (${r.categorizedExisting} of those got a category). ${r.uncategorized} imported rows are left for Review.`,
  );
  console.log(`A copy of the book from before the import is at ${backup}.`);
} catch (e) {
  if (e instanceof Error && e.message === "already-imported") {
    console.error("This exact file was already imported.");
    process.exit(1);
  }
  throw e;
}
