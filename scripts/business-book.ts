/**
 * Creates the business book (data/business.db) and gives it the personal
 * book's SimpleFIN connection, so both books sync through the one connection
 * you already set up. Safe to run again: an existing business book keeps its
 * data, and its connection is only replaced with --force.
 *
 *   npm run book:business            # personal = data/finance.db
 *   npm run book:business -- --force # re-copy the connection
 *
 * Stop the app first. Then `npm run app` starts both books.
 */
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../src/lib/db/client";
import { getAccessUrl, setAccessUrl } from "../src/lib/simplefin/store";

const dataDir = path.join(process.cwd(), "data");
const personalFile = process.env.FINANCE_DB ?? path.join(dataDir, "finance.db");
const businessFile =
  process.env.FINANCE_BUSINESS_DB ?? path.join(dataDir, "business.db");
const force = process.argv.includes("--force");

if (path.resolve(personalFile) === path.resolve(businessFile)) {
  console.error("The personal and business books must be different files.");
  process.exit(1);
}
if (!fs.existsSync(personalFile)) {
  console.error(`No personal book at ${personalFile}.`);
  process.exit(1);
}

const existed = fs.existsSync(businessFile);
const personal = openDb(personalFile);
const business = openDb(businessFile);

const accessUrl = getAccessUrl(personal);
if (!accessUrl) {
  console.log(
    `${existed ? "Found" : "Created"} ${businessFile}. The personal book has no SimpleFIN connection to copy; connect one in the business book's Settings.`,
  );
} else if (getAccessUrl(business) && !force) {
  console.log(
    `${businessFile} already has a SimpleFIN connection; left as is (use --force to replace it).`,
  );
} else {
  setAccessUrl(business, accessUrl, new Date());
  console.log(
    `${existed ? "Found" : "Created"} ${businessFile} and copied the SimpleFIN connection.`,
  );
}
console.log(
  "Next: run `npm run app`, switch to Business, and map the business accounts in Settings → SimpleFIN. Leave them unmapped in Personal.",
);
