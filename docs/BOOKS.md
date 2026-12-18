# Personal and business books

The app can keep a second, fully separate **business book** next to your
personal one. Each book is its own copy of the server with its own database,
so business money can never show up in personal numbers (or the other way
round). A **Personal / Business** toggle at the top of the sidebar jumps
between them.

| | Personal | Business |
|---|---|---|
| Address | `http://localhost:3000` | `http://localhost:3001` |
| Database | `data/finance.db` | `data/business.db` |
| Sidebar | everything | hides Weekly review, Budget, Goals and Debt |

Both books sync through the **same SimpleFIN connection**. Each book only
imports the accounts mapped in it, so map business accounts in the business
book and leave them unmapped in the personal one. SimpleFIN allows about 24
requests a day per connection, so the two books share one request counter
(`data/simplefin-requests.json`) and together stay under the app's cap of 20.

## Set it up

1. Stop the app (Ctrl-C in its window).
2. Run `npm run book:business`. It creates `data/business.db` and copies the
   personal book's SimpleFIN connection into it. Running it again is safe.
3. Run `npm run app`. It now starts both books and opens Personal.
4. Click **Business** in the sidebar, open **Settings**, sync, and map the
   business accounts there. Leave them unmapped in Personal.

Delete or rename `data/business.db` and `npm run app` goes back to one book.

## Settings

The launcher sets these for you. Set them yourself only to run the servers by
hand (`npm run start -- -p 3001`).

| Variable | Meaning |
|---|---|
| `FINANCE_BOOK` | `business` for the business book; anything else is personal |
| `FINANCE_DB` | the book's database file |
| `FINANCE_OTHER_BOOK_PORT` | port of the other book on the same host; shows the switcher |
| `FINANCE_OTHER_BOOK_URL` | full address of the other book (e.g. a tunnel hostname); wins over the port |
| `FINANCE_SIMPLEFIN_COUNTER` | shared request-count file for books on one SimpleFIN connection |
| `FINANCE_BUSINESS_DB` | where `book:business` and the launcher look for the business book |

Settings → Backup downloads the book you are in. `npm run backup` backs up the personal book; for the business one, run it with `FINANCE_DB=data/business.db`.

## Business categories

The first time the business book opens, it switches to categories for a
sole-proprietor service business (`src/lib/book/business-categories.ts`):

- The personal default groups (Food, Home, Fun and so on) and the personal
  leaves under Income are **archived**, so they stay out of pickers, and the
  app's built-in personal rules are removed and not re-added. Rows those
  rules had filed go back to uncategorized; rows you reviewed keep theirs.
- Business groups are added: Income, Marketing & Sales, Contractors & Staff,
  Software & Hosting, Office & Equipment, Professional & Admin, Travel &
  Meals, Phone & Utilities, and Owner & Balance Sheet (owner contributions
  and draws, sales tax, loans, equipment purchases and estimated taxes,
  which are not profit or loss).
- Each profit-and-loss leaf carries its **Schedule C line** (`taxLineFor`),
  which the business reports use.
- Starting rules for common web-studio vendors (Stripe and PayPal payouts,
  Adobe, Figma, GitHub, hosting and domain companies, Upwork and so on) are
  added as ordinary rules you can edit or delete.

A transfer between a personal and a business account shows up as a transfer
in the business book. If it was really an owner contribution or draw, change
its category to the matching Owner & Balance Sheet leaf.

## Reports

The business book has a **Reports** page in the sidebar (`/reports`):

- **Profit & Loss** for this or last month, this or last quarter, year to
  date, or last year, next to the same span one period earlier. Each line
  shows its Schedule C line. Owner money, loans, sales tax, equipment and
  estimated taxes are listed under "Not in profit and loss". Uncategorized
  transactions stay in the totals under their own heading, with a link to
  Review.
- **By month**: the year's P&L with one column per month.
- **Cash flow**: starting cash, money in and out, and ending cash in
  checking and savings, split into operating (customers, expenses, card
  payments, sales tax), investing (equipment) and financing (owner money,
  estimated taxes, loans, transfers out of the book). Moves between the
  book's own cash accounts cancel out.
- **Balances**: a simple balance sheet on a date. Account balances are walked
  from the last balance the bank reported, sales tax owed is collected minus
  paid, and owner's equity (assets minus liabilities) is explained by owner
  money, profit to date and an opening balance from before the book's
  history.

Reports are cash basis: income counts when money reaches the bank, not when
an invoice is sent, so they can differ from an accrual report in Wave by
unpaid invoices.

- **Taxes**: Schedule C totals by line for a year (meals at 50%), with a CSV
  download, a set-aside estimate at a rate you pick (15 to 35%), a rough
  self-employment tax figure, the four quarterly due dates, and contractors
  paid in the year. A contractor paid $2,000 or more (from 2026; $600 before)
  other than by card is flagged as possibly needing a 1099-NEC. Card payments
  are noted separately because the card company reports those. These are
  planning aids for your tax preparer, not tax advice.
- **Customers & vendors**: income by customer and spending by vendor for a
  period, largest first.

## Importing Wave history

`npm run import:wave -- "<path to Wave's Account Transactions CSV>"` loads a
Wave ledger into the business book, with Wave's own categories.

1. Export **Accounting → Reports → Account Transactions** from Wave, with the
   date range set to everything (start in 2020 or earlier), as CSV.
2. Stop the app, then run the command. Add `--dry-run` first to see what it
   would do without changing anything.
3. Start the app and open Reports.

How it works: Wave lists each bank or card row twice, once under the bank
account and once under the Wave account it was filed in (Computer – Software,
Sales and so on). The importer joins the two, so each bank row gets its
category exactly. Only the bank rows are imported. Wave's invoices,
receivables and sales tax entries are bookkeeping, not money that moved.

- Accounts are matched by the last four digits in Wave's section titles
  (for example `Studio Checking (1111)`). If your account names don't include
  them, pass `--account "Studio Checking (1111)=<id>"`; the command lists your
  account ids when a match fails.
- Rows already in the book (matched by amount and date within three days,
  for example from SimpleFIN) are left alone, and only get Wave's category if
  they had none.
- Wave payouts go to *Retainers & recurring*. They are net of Wave's card
  fees, so cash-basis income and payment processing fees are each a little
  lower than in Wave; net profit is the same.
- Card payments are paired with the checking side as transfers. Owner
  investment and drawings keep their owner categories.
- Rows with no Wave category are left for Review. Running the same file twice
  is refused, and the book is copied to `<db>.before-wave-import` first.
- Balance snapshots from Wave's running balance are added for days where the
  bank hasn't reported one.
