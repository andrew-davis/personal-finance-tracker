# Andrew's changes

This is the guide to what is different in this copy (the
`andrew-davis/personal-finance-tracker` fork) compared with the upstream
project. Upstream docs still describe the base app; this file covers setup on
the Windows machine that runs it, the two books, the import commands, and the
features added here. It uses no real figures or account numbers.

## Setup on Windows

1. Install Node 24 and the **Visual Studio C++ build tools**. `npm install`
   compiles `better-sqlite3`, which needs them.
2. Clone the repo to a local disk. The live copy is
   `D:\Users\andrewd\Finance App\personal-finance-tracker`.
3. Run `npm install`, then `npm run app`.

**Keep the live database off Google Drive.** `data/finance.db` and
`data/business.db` are SQLite files, and a sync client that copies them while
the app writes can corrupt them. Keep the whole clone on the local disk. Make
copies of backups elsewhere if you want them in Drive. `data/` is gitignored,
so a pull never touches your data.

## Local only

`npm run app` listens on this computer only (`127.0.0.1`), so other devices on
the network cannot open the app, which has no login. To allow the home network
again, set `FINANCE_HOST=0.0.0.0` before starting it.

## Two books

A second, fully separate **business book** runs next to the personal one:

| | Personal | Business |
|---|---|---|
| Address | `http://localhost:3000` | `http://localhost:3001` |
| Database | `data/finance.db` | `data/business.db` |
| Command | `npm run app` starts both | `npm run book:business` creates it once |

- First time: stop the app, run `npm run book:business` (it copies the
  SimpleFIN connection into `data/business.db`; safe to repeat), then
  `npm run app`. Use the **Personal / Business** toggle at the top of the
  sidebar to move between them.
- Map each bank account in one book only. Map business accounts in the
  business book and leave them unmapped in Personal.
- Both books use the same SimpleFIN connection and share one request counter
  (`data/simplefin-requests.json`) so together they stay under the daily cap.
- Settings → Backup downloads the book you are in. `npm run backup` backs up
  the personal book; for the business one run it with
  `FINANCE_DB=data/business.db`.

Details, environment variables and the business category list are in
[BOOKS.md](BOOKS.md).

## Business categories and Reports

The business book switches to Schedule C style categories (marketing,
contractors, software and hosting, and so on) and gets a **Reports** page:
Profit & Loss with prior period, by month, cash flow, balances, taxes
(Schedule C lines, CSV, set-aside estimate, 1099 contractor list) and
customers & vendors. Reports are cash basis, so they can differ from Wave by
unpaid invoices. Wave stays the official books and invoicing tool; this is a
reporting layer. See [BOOKS.md](BOOKS.md) for what each report shows.

## Import commands

| Command | What it does |
|---|---|
| `npm run book:business` | Creates the business book |
| `npm run import:wave -- "<Wave Account Transactions CSV>"` | Loads Wave history into the business book |
| `npm run import:wave -- "<file>" --dry-run` | Shows what it would do and changes nothing |
| `npm run import:history -- "<folder of bank CSVs>" --from 2025-07-01` | Adds older history to the personal book |
| `npm run backup` | Snapshots the personal book into `data/backups/` |

Before importing, stop the app. `import:wave` copies the book to
`<db>.before-wave-import` first, refuses to import the same file twice, and
matches accounts by the last four digits (or `--account "Name=<id>"`). Run the
`--dry-run` first. Statement imports in the app also make an automatic backup
in `data/backups/` (last 20 kept) and can be undone from the toast.

### Older history from bank CSVs

SimpleFIN only reaches back about 90 days. `import:history` adds what came
before from Chase card, Ally and Target card exports. Stop the app, run it with
`--dry-run` to see what it would do, then run it without.

- Use this instead of the Import page for files that overlap SimpleFIN's dates.
  The Import page dates card rows by purchase and SimpleFIN dates them by
  posting, so most of the overlap would be added twice.
- It imports rows from `--from` up to each account's first SimpleFIN
  transaction. Pick the first month for which you have every account.
- Files are matched to accounts by comparing their recent rows with SimpleFIN's,
  or by the last four digits in the file name when a file ends before SimpleFIN
  starts. Files that match nothing in the book (business accounts, for example)
  are skipped. Use `--account "file.csv=<id>"` to say which account it is.
- It backs up to `data/backups/` first. Running it twice adds nothing, and
  running it later with an earlier `--from` adds only the extra rows.

## Charts

- Reports (`/reports`, monthly, cash flow, balances): cash flow and profit and
  loss bars, and month-end balance lines, with range pills (last 12 months,
  this year, last year).
- Home (personal): income and spending for the last 12 months.
- Insights, both books: a **Money flow** Sankey (income into spending groups,
  click to zoom into categories and list transactions) and **Spending by
  category** stacked bars for 12 months.

## Investments

The **Investments** page (personal book) shows what each investment account
holds: shares, price, value, cost, gain, and an allocation donut by asset
class. Positions come with every SimpleFIN sync (SimpleFIN sends them on
full requests, not balances-only ones) and are kept for every enabled
SimpleFIN account, mapped into the book or not.

- Gain uses SimpleFIN's cost basis when it has one, else shares × the average
  purchase price. Fidelity sends a purchase price for brokerage, IRA, Roth and
  529 accounts; workplace plans usually send neither, so they show value only.
- Common funds have a built-in asset class. Pick one for any "Unclassified"
  holding in its account's table; the choice is remembered for that symbol.
- A sync whose feed reports an error does not wipe positions it got empty.
- Values are as of the last sync; there are no live prices.

## Rules

The **Rules** page (sidebar) lists every category rule. Rules are also still
created for you when you pick a category in Review.

- **New rule / Edit:** text to look for (merchant name or the bank's raw
  text, plain words or a regular expression), category, money in or out, and
  optional account, amount range and priority. Lower priority runs first; the
  first matching rule wins. Built-in rules can be turned off, not edited.
- **Test** shows the transactions a rule would match and how many would
  change. **Apply** (or **Save and apply now**) categorizes the existing
  matches. Rows you categorized by hand are skipped unless you tick the box.
- **Make a rule…** on a transaction (Transactions page, expand the row) opens
  the form pre-filled from it.
- **Merchant cleanup** turns messy bank text into one merchant name (for
  example a mortgage servicer's "~ Future Amount ~" text). Saving one renames
  matching transactions and then runs the rules over uncategorized ones.

## Transfers

A transfer is a flag on a transaction, not a category, and the business book
archives the default categories, so "Transfer" is not in its category lists.

- Review: the category picker offers "Transfer between my accounts" (same as
  the T key and the "Mark as transfer" button).
- Transactions page: the category dropdown has "Transfer (between my
  accounts)" for rows that are not already transfers.
- In the business book, old uncategorized card payments (autopay, payment
  thank you and similar), more than 7 days old, are marked as transfers
  automatically on page load. Newer ones wait so the normal pairing can match
  both sides.
- A transfer that was really an owner contribution or draw should be changed
  to the matching Owner & Balance Sheet category.

## Starting from a desktop shortcut

`Finance.bat` in the repo root runs `npm run app` from the right folder, so no
terminal is needed.

1. In File Explorer, right-click `Finance.bat`, choose **Show more options**
   (Windows 11) then **Send to > Desktop (create shortcut)**. On Windows Server
   without that menu, right-click the desktop, **New > Shortcut**, and browse
   to `Finance.bat`.
2. Rename the shortcut to "Finance". Optionally right-click it, **Properties >
   Change Icon**, to pick an icon.
3. Double-click it. A console window opens and stays open while the app runs,
   then the app window appears. If the servers are already up it just reopens
   the window.
4. To stop the app, close the console window with its **X**. Closing the app
   window alone leaves the servers running.

After a pull, close the console, run `npm run build`, then use the shortcut.

## Updating after a pull

1. Stop the app: close its window and press Ctrl-C in the terminal running it.
   If a server is still up, `npm run app` only reopens a window.
2. `git pull`, then `npm install` if `package.json` changed.
3. `npm run build`, **with the app stopped**. Building while the app runs
   replaces the files the running server is using. `npm run app` also rebuilds
   when source is newer than the last build, but building explicitly shows
   errors sooner.
4. `npm run app`. Database migrations apply on start.

## Restoring from a backup

Settings → Data → **Restore** lists this book's backups (date, transaction
count, newest transaction) and restores one after a confirm. You can also
pick a backup file you downloaded earlier. Before restoring, the app saves
what is there now as a new backup, so a restore can be undone the same way.
A personal backup cannot be restored into the business book, or the other
way round.

Backups are named after their book: `data/backups/finance-…` for personal and
`data/backups/business-…` for business, and each book keeps its own last 20.
Business backups made before this change are named `finance-…` too; the
personal list leaves them out because their contents show they are business.

By hand, if the app will not start: stop it, then replace `data/finance.db`
or `data/business.db` with the backup copy and delete any `-wal`/`-shm` file
next to it. For a bad Wave import, copy `<db>.before-wave-import` over the
database.
