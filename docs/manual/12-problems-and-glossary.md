# 12. Problems, questions and words

## 12.1 If something goes wrong

### What staff see

| What you see | Why | What to do |
|---|---|---|
| **Access Denied. You need the Restaurant Manager role** (manager app) | A cashier, waiter or cook opened `/trevo`. Managers and owners (Trevo Admin or System Manager) get in | Use the POS at `/pos`, or ask the owner for a manager role |
| **Cannot open the POS: You are not added to any branch yet** | The person is not listed as staff of any branch (an owner on a site with one branch is let in anyway) | The owner adds them under Staff, with a branch |
| **Item ... cannot be more than 1000 on one line** | A typo, or a quantity above the limit | Enter the right quantity (split a very large order into lines) |
| **A session from an earlier day is still open** | Yesterday's POS session was never closed. ERPNext refuses orders on it | The person who opened it, a manager or the owner taps **Close old session**, counts the cash, then opens today's. (Before 24 Dec 2026 the person who opened it was wrongly told to ask a manager.) |
| A dish never reaches the kitchen (the waiter saw a yellow note naming it) | Its item group belongs to no kitchen and it has no kitchen station | Settings → Kitchens & printers → **Fix these dishes**, or Menu → the dish → **Kitchen station** |
| The table is still **occupied** after payment | A merged group or another unpaid order still holds it | Check Orders for another open bill on that table or its merged tables |
| **Not enough money** | Payments add up to less than the bill | Take the rest, or for a named guest switch on Pay later |
| *"QR and card payments add up to ... more than the bill"* | Non-cash money is over the total | Put the extra in the Cash row so change can be given |
| **Pay is grey / "waiting to send"** | The phone has no connection | Orders are saved on the phone. Pay needs the server. Wait for the connection. |
| A red item in the outbox | The table got another order meanwhile | Tap retry, or discard and take it on another table |
| *"Too late to recall"* in the kitchen | Recall only works within the recall time after Ready (30 minutes by default) | The waiter adds the dish again as a new order. A manager can lengthen the time (Settings → Kitchen to table). |
| *"This bill is already paid or cancelled"* on Recall | The bill is closed, so the ticket cannot return | The waiter adds the dish again as a new order |
| The guests left and the table is still busy | Nobody paid | Waiter: Tables → ⋮ → **Clear table (no payment)**. If the kitchen already has the order: a cashier or manager clears it. |
| *"The kitchen already has the order"* | A waiter cannot cancel food already sent | A cashier or manager clears the table |
| The orders I left open were cancelled when I closed the day | By design: a closed day leaves no open order and no busy table | **Bring them back** (after closing, or on the Open the day screen). Only for the last closing. |
| I cannot find where to close the day | It was in the user menu | POS → Dashboard → **Close day** card, or manager app Dashboard → **Close day** |
| A cake or bottle shows an orange *"not in any production"* note | Its item group is in no kitchen and not marked counter | Menu → the dish → switch **Needs the kitchen** off (or on if it must be cooked) |
| *"has no attribute clear_table"* (or any new button fails) | The server still runs the old Python | Backup, then restart (chapter 10.4) |
| Cannot cancel an order | Waiters cannot cancel | Ask a cashier or manager. A reason is required. |
| *"Only N can be returned"* | A refund asks for more than was sold | Lower the quantity |
| Refund PIN refused | Wrong PIN, or the manager has no PIN | Five wrong tries lock it for five minutes. A manager sets a PIN in Settings → Staff. |
| Fonepay: *"Cannot reach Fonepay right now"* | Internet or Fonepay problem | Wait. Trevo never cancels a QR it could not check. |
| Fonepay: *"This QR has run out"* | The time ran out | Tap **New QR**. Trevo asks Fonepay first, so nobody pays twice. |
| Fonepay: *"confirmed only 0"* | Fonepay has not said the QR was paid | Wait or take cash. Never type it in as paid. |
| A staff member cannot see a page | Their role does not allow it | A manager changes the role (Settings → Staff) |
| A guest cannot order from the table QR | The table is not open, the profile is off, or the token is wrong | Waiter: **Let guests order**. Manager: Settings → Guest ordering. Technician: the Self Ordering Profile (chapter 7.5). |
| A guest order sits and then expires | No waiter answered in time | Keep the Tables page open on a waiter's phone. Raise the waiting minutes. |
| Stock says *bills could not update* | A stock job failed (often: a dish has no recipe) | Stock & recipes → **Retry**. Check recipes. |
| Profit looks too high | Missing recipes, wrong ingredient prices, or no day costs | Add recipes, check prices, **Add a cost** for the day |
| Negative stock | Sales went through before the purchase was entered | Add the purchase, then **Count** the shelf. Stock never blocks a sale. |

### What the technician sees

| Symptom | Cause | Fix |
|---|---|---|
| A Python change does nothing | The web server holds the old code | Backup, then `docker restart trevo-v16-bench-1` (chapter 10.4) |
| A React change does nothing | Not built, or the phone has the old service worker | Rebuild the app; reload twice |
| `bench ... run-tests` says tests are disabled | Tests are off by default | `bench --site <copy> set-config allow_tests true` (copy only) |
| Tests fail with timeouts after minutes | The Mac slept, Docker paused | Keep the Mac awake; re-run on a **fresh** copy |
| *"copy already exists"* | An earlier copy was not dropped | `sh e2e/drop_copy.sh` |
| The browser suite fails on a re-run | It collides with data left on the used copy | Always use a fresh copy |
| `migrate` fails after removing a file | A listed patch file is missing, or a DocType was removed | Restore the file, or remove it from `patches.txt` only if no site still needs it |
| Web container restarts forever | One site's database login is broken | Read `docker logs trevo-v16-bench-1`; `init.sh` now warns and continues |
| *"Not permitted"* for a role you expect to work | The DocType permission or a branch User Permission | Check the role in Desk → Role Permissions; check User Permissions on Branch |
| Closing the session fails | Bills still being posted, or a failed earlier closing | Retry the close; the earlier failed one is retried first |
| Phones show "not secure" | The address is plain http | Chapter 10.9 |

**When to stop and call the developer:** a bill is marked paid but the money is not in the bank; the same order reaches the
kitchen twice; a total or VAT on a bill is wrong; a red error that stays.

## 12.2 Questions people ask

**Is my data safe if the phone breaks?** Orders already sent are on the server. An order still in the phone's outbox is
lost with the phone, so do not leave orders waiting.

**Can a waiter change a price?** No. The server uses the price list, not the phone's price.

**Can I delete a dish?** Not once it is on a bill. Switch it off (*On the menu* off).

**Why does the bill show a different number from the ledger?** In *Right after payment* mode the printed bill carries the POS
Invoice number while ERPNext's ledger uses the Sales Invoice number. This is a known open point (chapter 13).

**Why is there both an estimate and a bill?** The estimate is a courtesy slip before payment. Only after payment is there a
real bill, so a bill number always means money was taken.

**Can guests pay from their phone?** The guest page has *Pay online* and *Ask for the bill* switches, off by default.
Fonepay at the table is not built yet.

**Do I need Frappe Desk?** Not for daily work. The technician uses it for the error logs and a few advanced pages.

**Why is the real site called `ury.localhost`?** Trevo started as the open-source URY app. The site kept its name when the
app was renamed, because renaming a live site is risky. The old `/ury` addresses still redirect to `/trevo`.

**What happens at midnight?** Nothing, unless your day end is 0. With *Day end 3*, sales until 3 am belong to the evening
before.

## 12.3 Glossary

| Word | Meaning |
|---|---|
| **Aggregator** | A delivery app (Foodmandu, Pathao) that sends you orders |
| **Backup** | A copy of the database and files. Without one, a dead disk is the end. |
| **Bench** | Frappe's command-line tool and folder that holds apps and sites |
| **Billing counter** | A till's settings. Inside, a *POS Profile*. |
| **Branch** | One restaurant location |
| **BOM** | Bill of Materials: a recipe, in ERPNext's words |
| **BS** | Bikram Sambat, the Nepali calendar |
| **Captain** | The code's word for a waiter (role `Trevo Captain`) |
| **CBMS** | The tax office's system that receives bills |
| **Course** | A group of dishes; it also decides the kitchen |
| **Credit note** | A negative bill that cancels part of a paid bill (a refund) |
| **Day end** | The hour your business day ends |
| **Desk** | Frappe's own admin screens (`/desk`) |
| **DocType** | A kind of record (Trevo Table, POS Invoice). Each has a database table. |
| **ERPNext** | The accounting and stock system Trevo is built on |
| **Estimate** | A slip before payment; not a tax invoice |
| **Fixture** | A record exported into the app so every site gets it (roles, custom fields) |
| **Frappe** | The framework under ERPNext and Trevo |
| **Guest order** | An order a guest sent from the table QR, waiting for a waiter |
| **IRD** | Nepal's Inland Revenue Department, the tax office |
| **KOT** | Kitchen Order Ticket |
| **Ledger** | The accounting book of every money movement |
| **Material Issue** | An ERPNext stock entry that takes stock out |
| **Merge Log** | ERPNext's tool that turns POS Invoices into a Sales Invoice |
| **Migrate** | `bench migrate`: bring the database up to date with the code |
| **Mode of Payment** | A way to pay (cash, Fonepay) with its own account |
| **Outbox** | Orders saved on a phone while it has no connection |
| **PAN** | Permanent Account Number, nine digits, printed on bills |
| **Patch** | A one-time data fix that runs during migrate |
| **POS Invoice** | The bill while the order runs and after payment |
| **POS profile** | See Billing counter |
| **POS session** | One shift at a till: Opening Entry to Closing Entry |
| **Pricing Rule** | ERPNext's rule for a price or discount; how offers work |
| **Production unit** | A kitchen or bar |
| **PWA** | A website that can be installed like an app |
| **QZ Tray** | A small program that lets a browser print to a local printer |
| **Realtime** | Messages pushed to screens at once (Socket.IO) |
| **Request id** | The id the phone puts on every send so a repeat makes no second order |
| **Role** | What a user may do: Manager, Cashier, Waiter, Kitchen |
| **Sales Invoice** | The accounting bill made from POS Invoices |
| **Scheduler** | The timer that runs jobs every minute, hour or day |
| **Service worker** | The part of a web app that lets it open with no internet |
| **Session (guest)** | A guest phone's temporary ordering context at a table |
| **Site** | One database plus its files on a bench (for example `ury.localhost`) |
| **Token (QR)** | A signed code in the ordering QR that names the profile and table |
| **UPS** | A battery that keeps the server on during a short power cut |
| **VAT** | Value added tax, 13% in Nepal |
| **Walk-in guest** | The shared guest record for people with no name on file |
| **Worker** | A background process that runs queued jobs |
