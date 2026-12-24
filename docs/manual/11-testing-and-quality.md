# 11. Testing and quality

**Rule 1: the real site is for looking only.** Anything that saves, pays, closes, cancels or deletes is tested on a
throwaway copy. The copy is deleted afterwards. The scripts refuse to run tests against the real site.

## 11.1 The layers of proof

| Layer | What it proves | Where |
|---|---|---|
| **Type check and lint** | The screens compile; no raw HTML controls where a shared component exists; the main bundle is small | Run by the build (`yarn build`) |
| **Python tests** | The server rules: money, stock, refunds, kitchen, guest ordering, offers | `trevo/trevo/api/test_*.py` (31 files, about 430 tests; the tax-office app has 25 more) |
| **Browser tests** | The real screens, as real staff, end to end | `e2e/tests/*.spec.ts` (100 tests, Playwright; some test blocks run once per page or role) |
| **Random-click tester** | Nothing crashes under odd input, per role | `e2e/monkey.mjs` |
| **Real-world checklist** | Printer, phone, bank, a real day. Machines cannot do this. | `docs/GO_LIVE_CHECKLIST.md` |

## 11.2 The one-command round

```sh
sh e2e/full_round.sh
```

About 25 minutes. Keep the Mac awake (a sleeping Mac pauses Docker, and every test then times out for no Trevo reason). It:

1. makes a copy of the real site (`trevo-e2e.localhost`), migrates it, makes test users, turns tests on for the copy only;
2. runs all Python tests;
3. runs the browser suite;
4. runs the random-click tester for manager, waiter, cashier and kitchen (90 seconds each);
5. deletes the copy.

If it says the copy already exists, run `sh e2e/drop_copy.sh` first.

**Read the result like this:** every Python line ends with `OK`; the browser line says `100 passed`; every monkey line says
`0 different problems`. Anything else: do not ship.

## 11.2a Fresh install check

`sh e2e/fresh_install.sh` makes a brand-new throwaway site and installs ERPNext, HRMS and Trevo on it, the same steps as
`INSTALLATION.md`. It must end with `FRESH-INSTALL-DONE`. Run it after you add a settings screen or a default value: a
default that points at a record only a used site has (for example a Mode of Payment) passes on a copy of a real site and
stops a new customer's install. `sh e2e/fresh_install.sh drop` removes the site.

## 11.2b The quick check while you work

`sh e2e/quick_round.sh` runs every Python test module one after another (about 4 minutes in all). The first time it makes the
throwaway copy and keeps a snapshot of it clean (10 minutes, once). Every later run restores that snapshot and migrates
it first (about 1 minute), so data left by browser tests, the money tests or the monkey cannot fail a test for no reason.
Add words to also run the matching browser specs: `sh e2e/quick_round.sh owner receipt`.
The modules must not run side by side: they share one database and would fail each other.
Use it while you change things; the full `sh e2e/full_round.sh` is still the proof before a push.
Why the full round is slow: the browser tests share one till and one set of open orders, so they run one at a time
(`workers: 1`) by design; about 10 minutes go to making and migrating the copy.

## 11.3 Python tests

| Module | Tests | Covers |
|---|---:|---|
| `self_ordering` | 27 | The guest API: tokens, sessions, menu, order, limits |
| `trevo_guest_orders` | 27 | Table must be open, waiter accepts or declines, expiry, limits, who may do what, rules page |
| `trevo_dashboard` | 29 | Dashboard numbers and the needs-attention list |
| `trevo_kitchen_flow` | 8 | The kitchen steps as a Frappe Workflow |
| `trevo_kot_display`, `trevo_kot_reprint` | 8, 4 | The kitchen screen API, reprint |
| `trevo_refunds` | 3 | Refund rules |
| `trevo_service_line`, `trevo_waiter_print` | 12, 19 | Service lines, waiter slip |
| `trevo_readiness`, `trevo_menu_import` | 8, 8 | Ready to open?, CSV import |
| `trevo_fonepay` | 41 | Fonepay against a pretend Fonepay |
| `trevo_stock`, `trevo_pnl` | 18, 11 | Stock, recipes, profit and day costs |
| `trevo_stations` | 14 | Kitchen stations, dishes that reach no kitchen, a branch with no kitchen |
| `trevo_receipt` | 5 | The printed bill: summary lines, discount, credit note, no copy line |
| `trevo_pan` | 14 | Where the PAN comes from (company, else the tax-office setup), the Tax office block on Restaurant details, auto-send rules, per-branch kitchen-ticket prefix |
| `trevo_books_access` | 9 | A branch manager or accountant sees the books of their own branch only (ledger, stock ledger, the app's branch scope); an owner sees all; hand-typed permissions are kept |
| `trevo_print` | 4 | Who may ask the server to sign a QZ print job; the old Desk print endpoints are gone |
| `trevo_loyalty_offers` | 47 | Offers, codes, guest points |

Run one by hand (turn tests on for the **copy** only):

```sh
bench --site trevo-e2e.localhost set-config allow_tests true
bench --site trevo-e2e.localhost run-tests --lightmode --skip-before-tests --module trevo.trevo.api.test_self_ordering
```

`--lightmode --skip-before-tests` are needed on a copy of a real site: Frappe otherwise tries to create a fiscal year
that overlaps the real one and stops before any test runs. A few modules (Fonepay, stock, profit, guest orders, readiness,
menu import, offers) run as plain Python from `sites/`:

```sh
../env/bin/python -m trevo.trevo.api.test_trevo_stock trevo-e2e.localhost
```

Tests that must save for real (guest ordering opens a session and commits) put the settings back in `tearDown`.

## 11.4 Browser tests (100)

| File | Checks |
|---|---|
| `smoke.spec.ts` | 17 manager pages open with no script errors and no failed requests; Profit; waiter, cashier and kitchen cannot read Profit; the waiter POS opens on a phone |
| `day.spec.ts` | A day with three new staff: waiter order on a phone, kitchen Ready, cashier payment, 13% VAT on the bill; opens the day |
| `go-live.spec.ts` | Ready to open?, the First-day guide, menu import |
| `guest-ordering.spec.ts` | A closed table refuses; the waiter opens it; the guest order waits; accept; decline with a reason; the rules page saves |
| `offline.spec.ts` | A phone with no internet: banner, saved order, reload, sent once when back, Pay off |
| `restaurant.spec.ts` | A restaurant from simple to hard (take-away, tables, split, discounts, cancels, refund with PIN, a busy evening) |
| `guest-points-offers.spec.ts` | Offers lower a bill and stop when off; Buy 1 get 1; points earned and used |
| `kitchen-less.spec.ts` | A cafe: the sample cafe sends cakes and bottles to the counter; cake-only and mixed orders; a waiter clears a table (reason needed, kitchen food refused, stuck table freed); Recall (paid bill refused, the setting); Close day is findable; the POS Clear table menu |
| `kitchen-steps.spec.ts` | Kitchen kinds, saved as the Frappe Workflow; your own step stays after reload |
| `discount.spec.ts` | Percent and amount discount at payment, the limits, the discount on the printed slip |
| `ready-notifications.spec.ts` | A ready dish rings the waiter; Taken clears only that one |
| `kitchen-stations.spec.ts` | The manager picks a station for a dish; each station's screen shows only its own ticket; a dish that reaches no kitchen is named |
| `tutorial.spec.ts` | The README tutorial steps (sample = 42 dishes, 6 tables; Stock tabs; Fonepay fields) |
| `zz-cafe-branches.spec.ts` | Runs after z-close: three no-kitchen cafes added by the owner in one step each, their own staff, selling, a cafe cannot reach another's tables or till, closing cancels unpaid orders and frees tables, Bring them back, the dashboard goes to Open POS Session, and the books per cafe (cost center, VAT, closing) |
| `zz-restaurant-details.spec.ts` | Restaurant info: the kitchen-ticket prefix, the own tax-invoice numbers, the PAN and the tax-office block are saved even when they are the only change; the password is never shown again |
| `z-close.spec.ts` | Runs last: every bill is in a Sales Invoice or credit note, each balances in the ledger, each cooked dish took its ingredients (cakes and bottles have no recipe), a day cost is a Journal Entry |

Notes you will otherwise trip over:

- **Use a fresh copy each time.** Re-running on a used copy collides with what the last run left (for example offers named the
  same).
- Test managers can create but not delete Items, so specs use names made unique per run.
- The suite runs in file order; `z-close` is last because it closes the day.
- If you changed Python, **restart the bench container first** (chapter 10.2).

## 11.5 The random-click tester

```sh
cd e2e && E2E_BASE_URL=http://trevo-e2e.localhost:8050 node monkey.mjs 90 7 waiter
```

It clicks and types at random (odd text, huge numbers, Escape, Enter, Tab) for 90 seconds as the given role, and lists every
page error, console error, server error and blank screen. The same seed repeats the same run. It refuses to run on the real
site. Its first runs found the refund screen asking for more than was sold; it now says "Only N can be returned" itself.

## 11.5a Money, load and attack tests (`e2e/money`, `e2e/security`)

Run on the throwaway copy only (each script refuses the real site). All are part of `sh e2e/full_round.sh`.

| Script | What it does | Pass means |
|---|---|---|
| `money/money_fuzz.py [bills] [seed]` | Random bills through the real HTTP API: 1-4 dishes, 1-5 each, no / % / Rs discount, cash or split payment. An independent calculator (price list only; the client sends a rate of 1) checks every bill. | Price = price list x qty whatever rate the client sent; grand total, VAT, discount and change correct; a second payment on a paid bill refused; qty 0, negative, over 1000, unknown dish, unknown way to pay, negative payment all refused; the till expects exactly the cash taken. |
| `money/concurrency.py [workers] [bills]` | Several cashiers sell and pay at once; three people pay the same bill at the same moment. | No error, no repeated bill number, exactly one winner per contested bill, one payment row. |
| `security/authz_matrix.py` | Calls every server endpoint as guest, cashier, waiter, manager and owner. | Printed matrix, reviewed by hand. |
| `security/guest_http.py` | Over HTTP with no login, every endpoint that is not marked for guests. | All answer 403 (208 of 229 endpoints; the 21 guest ones are the QR ordering, public menu and site name). |
| `security/attacks.py` | A cashier asking for other people's data or for more rights, SQL in list fields and sorting, forged QR sessions, repeated wrong passwords, response headers, files that must not be public. | 0 HOLE lines. Accepted and printed as INFO: a cashier can read role names and the company name and PAN (printed on every receipt). |
| `money/screen_timing.py` | Times 41 manager screens (reports, P&L, IRD registers, dashboard) for 1 day / 1 month / 1 year on the demo copy (`sh e2e/make_demo.sh`, a year of bills). | Nothing over 2 s. Last result on 4,360 bills: slowest is the IRD sales register for a whole year (892 KB, 0.4 s); everything else under 0.2 s. |

Measured 21 Dec 2026: 8 cashiers selling and paying at once, 48 bills in 8 s, no repeated numbers; one order or payment takes about 0.15 s alone.
Browser size (gzip): POS 497 KB, manager app 574 KB, guest QR ordering 337 KB; all cached by the service worker after the first load.

Python `test_trevo_security` keeps the rules in place: the exact list of guest endpoints, the setup steps owner-only,
a cashier sees only their own User record (the POS asks the server for captain names), security headers.
Passwords: Frappe locks an account for 60 seconds after repeated wrong passwords.

Found and fixed by these tests: setup steps (create user, company, branch) could be called by any signed-in person;
an order of 1,000,000,000 portions was accepted (now 1,000 a line); a cashier could read every coworker's email, last login
and last IP; no browser protection headers; open-redirect guards on two server-supplied links; 11 npm advisories
(10 fixed; React Router 6 still lists one that is fixed only in version 7 and does not apply: the app never navigates to a typed address).

## 11.6 What the tests cannot check

Real printers, real Fonepay (needs the bank's test access), installing on an iPhone, offline on a real phone, a real
busy night. Do `docs/GO_LIVE_CHECKLIST.md` for these, **with cash only on the first day**.

## 11.7 Last full result (21 Dec 2026, a clean copy of the real site)

- Python: all 31 modules `OK` (loyalty and offers 47, fonepay 41, dashboard 29, self ordering 27, guest orders 27, stock 18, reports 17, counter items 16, readiness 15, pan 14, stations 14, books access 10, receipt header 8, security 6, ...).
- Browser: 100 of 100 passed (22 Dec 2026), including the kitchen stations, discounts, ready-dish notifications, three cafes in one company (a branch with its own PAN is refused), and the day close.
- A brand-new site installs the app with `sh e2e/fresh_install.sh` (ERPNext, HRMS, Trevo, migrate).
- Random clicks, 90 s each as manager, waiter, cashier and kitchen: 0 problems.
- Known rare event: a payment can meet the background job that posts the previous bill and the database rolls the payment back whole
  (error 1213, deadlock). Pressing Pay again works; nothing is half saved.

## 11.8 Code review rules we keep

`docs/CODE_REVIEW.md` lists 16 bugs found in review and how they were fixed (money, security, speed). The rules behind it:

1. **Money and stock first.** A silent mistake there is the worst kind. Fail loudly.
2. **No half-saves.** No `commit()` in the middle of a request, except where a real reason is written next to it (a guest session
   must exist before the reply; Fonepay marks).
3. **Check types at the door.** A value that should be text but arrives as a filter list can bypass a check.
4. **Lock before you change money.** Pay, cancel, mark-paid and accept all lock the row.
5. **Each fix gets a test that failed before it and passes after.**
6. **Never trust the phone** for a price, a branch or a user.
7. **Remove what nothing uses**, because dead code hides real bugs. Removing it is part of the work.

## 11.9 Keeping the training PDF true

`sh docs/training/make_training.sh` makes a throwaway copy, walks a whole day, takes the pictures and rebuilds
`Trevo-Training.pdf`, then deletes the copy. Rebuild it after any screen change.
