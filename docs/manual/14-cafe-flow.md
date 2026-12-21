# 14. A cafe, day by day

The flow for an everyday cafe: coffee and tea made at the counter, a few light bites, and cakes, cookies and bottles
taken straight from the shelf. It also explains the parts added on 17 Dec 2026: dishes that do not need the kitchen,
clearing a table without payment, the Recall setting, and where to close the day.

## 14.1 The idea in one picture

```
Guest orders  ->  Waiter or cashier takes the order on the POS
                      |
          +-----------+-------------------------------+
          | needs making (coffee, toast)              | served from the counter (cake, cookie, bottle)
          v                                           v
   Ticket on the kitchen (barista) screen        NO ticket. The waiter hands it over.
   Barista taps Ready                                  |
          \_______________________________________/
                      |
                 Guest pays (payment first)  ->  bill prints  ->  table is free
                      |
            End of day: Close day (count the cash)  ->  the day goes into the books
```

## 14.2 Set up once (about 30 minutes)

1. **Setup wizard** (`/trevo/setup-wizard`): company, branch, tables, staff, VAT, ways to pay.
2. **Menu**: in Manager app → Settings → **Sample restaurant** press **Add sample cafe** to try it with 26 items and 6 tables
   (coffee, tea, light bites, 4 cakes, 4 cookies and pastries, 3 bottled drinks). Change the prices, then **Remove sample** and
   enter your own, or use **Import menu** (a CSV with a *Kitchen* column, see 14.4).
3. **Kitchen**: one kitchen (the barista) is enough. Settings → **Kitchens & printers**: name it, pick the item groups it
   makes. A cafe with no kitchen at all is fine too, if every dish is marked as served from the counter.
4. **Kitchen to table**: Settings → Kitchen to table → pick **Counter or cafe**. A ticket then has only *Ordered* and *Ready*;
   nobody has to confirm that the coffee reached the table.
5. **Ready to open?** shows a line **Dishes reach a kitchen or the counter**. It must be green.
6. **Staff**: a cashier (takes money, closes the day) and waiters (take orders). In a very small cafe one person is both:
   give them the Cashier role.

## 14.3 Dishes that do not need the kitchen

**What it is.** Some items never need cooking: cakes, cookies, bottled drinks. They must not make a kitchen ticket, and
the waiter must not see a warning every time.

**How it works.** Trevo cooks by **item group**: a kitchen is told about the item groups it makes. An item group can be marked
**Served from the counter (no kitchen ticket)**. Dishes in such a group are simply never sent to a kitchen.

| The dish's group is... | What happens at ordering |
|---|---|
| in a kitchen | A ticket for that kitchen |
| marked "served from the counter" | No ticket, no message |
| in neither (and the dish has no kitchen station) | No ticket. The waiter sees a yellow note naming the dish; the sale is not blocked (almost always a forgotten setting; see 14.3a) |

**What you do.** You never touch item groups. In **Menu**, add or edit a dish and use the switch **Needs the kitchen**
(off for cakes, bottles). New dishes you add are put in the kitchen's group by default, so tickets reach the screen. Behind the
switch, Trevo files the dish under the shared group **Counter Items** (made the first time you need it). Size variants of a dish
move together with it.

**Mixed orders.** Cappuccino + cake on one table: the kitchen gets a ticket for the Cappuccino only. Adding more cake later
sends nothing to the kitchen. Cancelling a cake sends nothing either.

**An order of only counter items** has no ticket at all. It is paid like any other, the table frees on payment, and stock,
VAT and the books work as for every bill.

**No kitchen at all.** "Needs the kitchen" counts **per branch**. A branch with no kitchen switched on treats every dish as a
counter dish: no ticket, no red error, no retry in the background. This holds even when the same dish has **Needs the kitchen**
on for another branch (for example Cappuccino with a barista at Cafe Brew and none at Cafe Counter). Switch a kitchen on in
**Settings -> Kitchens & printers** and tickets start again.

**Safety net.** *Ready to open?* lists, per branch, the dishes that need the kitchen but reach no station ("N dishes need the
kitchen but reach no station: ..."). It treats a branch with no kitchen on as a counter, which is fine.

## 14.3a Kitchen stations

**What it is.** A kitchen (a "station": Momo and Tandoor, Drinks bar) normally gets the dishes of its item groups. If two
stations cook from the same group, or you simply want one dish at one station, give the dish its own station.

**Where a dish goes** (first match wins):

1. the dish's **Kitchen station**, if that station is on and belongs to the branch of the order;
2. the kitchen that is told about the dish's item group (as before);
3. nowhere (a counter dish, or the warning below).

**What you do.** Menu -> open the dish -> **Kitchen station** (shown under *Needs the kitchen*). "Automatic" keeps the old
behaviour (by item group). Size variants follow the dish. Switching **Needs the kitchen** off clears the station.
**Settings -> Kitchens & printers** has a **Dishes** column: *Sent here by name* (dishes that chose this station) and
*By item group*.

**Two stations in one order.** Four dishes, two for each station, make two tickets: each station's screen shows its own two.

**A dish that goes nowhere.** If a dish needs the kitchen but its group is in no kitchen and it has no station, the order is
still saved and sold, but no kitchen gets it. Trevo tells you three times: *Ready to open?* names the dish, **Kitchens & printers**
shows a yellow notice "N dishes need the kitchen but go nowhere" with **Fix these dishes** (send only those dishes to a kitchen,
or the whole item group), and at order time the waiter sees a yellow note naming the dishes, so they can tell the kitchen.

## 14.4 CSV import for a cafe

Add a column **Kitchen** (also named "needs kitchen"). **No**, **n**, **0**, **counter** or **none** means served from the counter.
Empty or anything else means the kitchen. The check screen shows a **Goes to** column (Kitchen or Counter) before you press Import.

```
Dish,Course,Price,Food type,Kitchen
Cappuccino,Coffee,200,,
Chocolate Cake Slice,Cakes,180,Veg,No
Water 1L,Drinks,30,,No
```

An existing dish only gets its new price, course and food type; its kitchen choice is changed in Menu.

## 14.5 A normal day

| When | Who | What |
|---|---|---|
| Morning | Cashier | Open the POS. **Open the day**: enter the opening cash (a float) and tick the opening checklist. |
| Morning | Manager | **Ready to open?** is green; the stock count is done (Stock). |
| Service | Waiter / cashier | Take-away: pick dishes, **Take Away**, send. Dine-in: pick the table, dishes, send. Counter items are handed over at once. |
| Service | Barista | Kitchen screen: tap **Ready** when the drink is made (the *Counter or cafe* template has no other step). The waiter is told. |
| Service | Cashier | **Pay**: cash, Fonepay QR or card. The bill prints **after** payment. The table frees. |
| Service | Waiter | Guests leave without paying: **Clear table** (14.6). |
| Service | Barista | Pressed Ready by mistake: **Recall** (14.7). |
| Evening | Cashier | **Close day** (14.8): count the cash, press Close. |
| Evening | Manager | Dashboard and **Reports → Today's Sales**, **Profit**; add day costs (gas, rent); Stock count if needed. |

## 14.6 Clear a table without payment

**When.** The guests left before paying, or an order was opened on the wrong table.

**Where.** POS → **Tables** → the **⋮** menu on the table → **Clear table (no payment)**. Pick *Guests left*, *Opened by
mistake* or *Wrong table*, or type a reason, then **Clear table**. The table is free at once.

**Who and what is allowed**

| Situation | Waiter | Cashier or manager |
|---|---|---|
| A table marked busy with no order (it got stuck) | Frees it | Frees it |
| An order, nothing sent to the kitchen yet (only cakes, or not sent) | Cancels it with the reason, frees the table | Same |
| An order the kitchen already has | **Refused**: "The kitchen already has the order... Ask a cashier or a manager." | Cancels it. The kitchen gets a *Cancelled* ticket. |
| A paid bill | Nothing to clear (payment freed the table). Refunds have their own steps. | Same |

The reason is required when the table has dishes (up to 140 characters) and is kept on the order, with who cleared it and when,
in the **Cancelled Invoices** report. A merged group of tables is cleared together. Why waiters cannot clear food already
sent: cooked food that disappears from the bill is lost money, so a cashier or manager must see it.

If the Clear table button gives "...has no attribute clear_table", the server has not been restarted since the update
(chapter 10.4).

## 14.7 Recall: when it works

**What it does.** The barista pressed **Ready** by mistake, or the drink must be remade at once. **Recall** (top of the kitchen
screen) puts the ticket back on the board.

**It works only when all of these are true**
1. The ticket was marked **Ready** (state *Served* in the data).
2. Less than the **recall time** has passed since Ready. The default is **30 minutes**. A manager changes it in
   Settings → **Kitchen to table** → **Recall time (minutes)**, from 5 to 240.
3. The bill is **still open**. Once it is paid or cancelled, Recall is refused: "This bill is already paid or cancelled. If it
   must be cooked again, the waiter adds it as a new order."
4. The ticket is on the kitchen screen of the same branch, within three hours of its creation.

**After the window**, the dish has left the pass: the waiter adds it again as a new order. A recalled ticket does not ring the
waiter a second time. The Recall list shows only the tickets that can still be recalled.

## 14.8 Close day: where it is

Closing the day counts the cash, posts the bills into the books (Sales Invoices) and ends the till session. It used to be
hidden in the user menu; now it is in three places:

1. **POS → Dashboard**: a card at the top, **The till is open since 10:32**, with paid bills, money sold, unpaid orders, and the
   **Close day** button. This is the main place.
2. **Manager app → Dashboard**: a **Close day** button next to *Open POS*. It opens the POS dashboard with the close screen ready
   (`/pos/dashboard?close=1`).
3. **POS → your name (top right) → Close day (count the cash)**, as before.

**On the close screen:** the expected cash is the opening cash plus today's cash bills. Type what you counted for each way to
pay. A difference is recorded, not blocked. Only the cashier who opened the day, or a manager, can close it.

**Orders still unpaid when the day is closed.** A closed day leaves no open order and no busy table:
1. The close screen says first: *"2 orders (Rs 650) are not paid. When you close the day they are cancelled and their tables are freed.
   You can bring them back right after."*
2. When you close, every unpaid order of that counter is **cancelled** with the reason *Day closed (POS-CLO-...)* (it shows in
   **Cancelled Invoices**), and every table of the branch is freed. Nothing was posted for an unpaid order, so the books do not change.
   The kitchen is told only for an order it may still be cooking.
3. A screen then shows *"The day is closed. 2 unpaid orders were cancelled and their tables are free."* with two buttons:
   **Bring them back** and **Done**.
4. After the day is closed, the POS leaves the dashboard at once and shows **Open POS Session** (no old numbers, no old tables). This also
   holds when the day is closed from the **Close day** card on the dashboard. **Bring them back** is also on the **Open the day** screen next morning ("The last closing cancelled 2 unpaid orders... Bring
   them back if it was a mistake."). It makes the orders open again and the tables busy again.

**Rules of "Bring them back"**: only for the **last** closing of that counter; only the cashier who closed it or a manager; an order
whose table has a new order on it meanwhile stays cancelled (it is listed as skipped); the kitchen is not told again, so send the
dishes again if they must be cooked. Orders cancelled by hand with a different reason are never touched.

## 14.9 Weekly and monthly

Weekly: Stock count (Stock), Reports → Item Wise Sales (what sells; take dead items off the menu), Profit. Monthly: Monthly
VAT summary (Reports → IRD / VAT), refunds and cancelled orders for the manager, a restore test of the backup (chapter 10).

## 14.10 What the server does for each action (for the technician)

| Action | Server call (module) | Notes |
|---|---|---|
| Add a dish, kitchen or counter | `trevo_counter_items.get_dish_group`, `set_needs_kitchen`, `get_needs_kitchen` | Manager only. Custom field `Item Group.custom_no_kitchen`. |
| Make a ticket | `trevo_kot_generate.process_items_for_kot` | Skips counter groups; throws only if a kitchen dish has no kitchen. |
| Load the sample cafe | `trevo_sample.load_sample(branch, kind="cafe")` | `CAFE_DISHES` in `sample_menu.py`. |
| Clear a table | `trevo_order.clear_table(table, reason)` | Row locks; branch scope; roles Captain, Cashier, Manager, Admin. |
| Recall | `trevo_kot_display.recall_kot`, `can_recall`, `bill_is_open` | Window from `Trevo Workflow Settings.recall_minutes`. |
| Change the recall time | `trevo_workflow.save_recall_minutes` | 5 to 240. |
| Close day | `trevo_closing.get_till_session`, `get_closing_summary`, `close_session` | Unchanged; the screens now show it. |

## 14.11 Several cafes (owner and accountant view)

A group of cafes was tested on a copy of the real site: **three cafes in two companies** (Hotel A and Hotel B in one company,
Hotel C in a second company with its own chart of accounts and VAT). Each had its own tables, menu, prices, counter,
kitchen, warehouse, **cost center**, bill prefix and three users (manager, cashier, waiter). Cakes and bottles (counter items)
were part of the mix. The tests are `test_trevo_multi_branch.py` (9 checks, run on every full round).

**What works (checked with numbers)**

| Check | Result |
|---|---|
| Every Sales Invoice, credit note, stock entry, purchase and day cost goes to the right company, branch, warehouse and cost center | Yes: 18 invoices, 35 lines, none wrong |
| Profit per cafe equals the sum of that cafe's invoices; "All" equals the sum of the cafes | Yes (A 1,181.41; B 2,019.03; C 1,371.69) |
| VAT 13%: invoice tax = ledger VAT = tax-office register, per cafe | Yes, to the paisa |
| Cash and Fonepay per cafe equal that cafe's POS Closing Entry | Yes, difference 0 |
| Trial Balance per company | Debit = credit |
| Stock value: stock balance = stock ledger = ledger account | Yes |
| Refund of a discounted item gives back what was paid; cancelled unpaid orders leave no ledger line | Yes |
| A cafe's manager, cashier or waiter cannot see or touch another cafe's bills, sessions, tables, reports or costs | Yes (after the fixes below) |

**Seven bugs found and fixed in this round**

1. A **day cost** of Hotel C was booked in the other company's books on the main cost center. The branch now decides the company.
2. **VAT lines** of bills, credit notes and day-close invoices went to the main cost center. They now follow the counter's cost center.
3. A **stock purchase** went to the main cost center, and purchase VAT was refused for managers. Both fixed.
4. A **manager limited to one cafe could read other cafes**: the tax-office registers, sales, item, customer and employee reports and the
   dashboards. Reports now give a limited user only their cafe (chosen one, or they must pick if they have several).
5. The **tax-office register** used one default company. It now uses the company of the picked cafe (name and PAN).
6. **Profit for "All"** lost the food cost when cafes had different warehouses. It now adds cafe by cafe.
7. The **POS opening screen** showed the default company and currency to a cashier of the other company.

**What the owner must still decide or ask a technician (open)**

- Adding a **second cafe** is now one step in the app (14.12). It copies the first branch, in the **same company**; a branch in a second
  company (own chart of accounts) is still a technician job.
- **Settings → Tax** changes the VAT of the first company only.
- The tax-office "All" for an unlimited owner shows the default company only; the tax-office file is per PAN, so pick a cafe of the other company.
- A manager given 2 of 3 cafes must pick one; there is no combined view for them.
- A user in several cafes gets an arbitrary one in the POS until a branch switch exists.
- Sales Invoice numbers are one series across companies; the bill number for the tax office needs the decision in chapter 5a.
- *Ready to open?* checks the first company only. Items, recipes and suppliers are shared by all companies (fine in one currency).

## 14.12 Adding a cafe branch (one step)

**Where:** manager app → **Branches** → **Add branch**. Type the **name** and the **number of tables**. The bill prefix is made from the
name (Lakeside Cafe becomes LC-) unless you type one. Only the owner (Trevo Admin or System Manager) can add a branch.

**What the one step makes**, copied from your first branch, in one go (all or nothing):

| Made | Why |
|---|---|
| The **branch** | Who works where, and every report's filter |
| A **cost center** `<name> - <abbr>` | Its sales, VAT and costs stay apart in the books |
| A **stock room** (warehouse) | Its bottles and ingredients, counted separately |
| A **room** and the **tables** (`<name> T1`, `T2`, ...) | Dine-in, 4 seats each |
| A **menu** `<name> Menu`, a copy of the first branch's menu | Prices can differ per branch afterwards |
| The **restaurant** with its own bill prefix and the same VAT | Bill numbers never mix between branches |
| The **billing counter** (POS profile): taxes, ways to pay, print formats, who may bill | Its own till and its own day close |

**No kitchen is made.** Dishes in the group *Counter Items* (or marked *served from the counter*) need none (14.3). Staff are added in
**Staff** with the branch picked: a person works in the branch they were added to, and sees only that branch.

**Order of work for a new group of cafes:** (1) load the menu in the first branch (Settings → Sample restaurant → *Add sample cafe (no kitchen)*,
or Import menu); (2) add the other branches, so they copy that menu; (3) add staff per branch; (4) Ready to open?; (5) open the day in each branch.

## 14.13 The tested group (17 Dec 2026)

Three cafes with no kitchen were built the way an owner would, on a copy of the real site, with `zz-cafe-branches.spec.ts`
(7 steps, run three times in a row): the owner adds three branches; each branch gets its own staff who sign in to their own branch
only; cakes, bottles and coffee sell with **no kitchen ticket**; a cafe cannot read or touch another cafe's tables, counter or session;
closing each day cancels the unpaid order and frees the table; **Bring them back** works once, only for the last closing, and skips a table
that has a new order; and in the books every Sales Invoice line and VAT line sits on that cafe's cost center, the ledger balances, VAT is
13%, and the closing equals the bills. The test also found and fixed a real double posting: see 14.14.

## 14.14 A bill posted twice (found and fixed)

With *Sales Invoice: Right after payment*, a background job turns each paid bill into a Sales Invoice a few seconds after payment. If the
cashier closed the day in those same seconds, the closing and the job could both post the same bill (its sales counted twice). Now the day
close **locks the unpaid bills** and reads them as they are at that moment, and the job locks the bill first and skips it if it is already
posted or if a closing is still posting the day.

## 14.15 What was set up on the real site (17 Dec 2026)

Done once, after a backup, by the same steps that passed on a test copy first:

1. The open POS day was **closed** (2 unpaid orders were cancelled with the reason *Day closed*; they can be brought back from the Open the day screen).
2. The **sample Nepali restaurant** was removed (60 records removed; 24 dishes already used on old bills were hidden, not deleted: old bills stay intact).
3. The **sample cafe menu with no kitchen** was loaded: 26 items, all served from the counter, 6 tables.
4. The old **kitchen was switched off**. *Ready to open?* shows no kitchen problem.
5. Two branches were added in one step each, copied from the first: **Cafe Lakeside** and **Cafe Patan** (each with its own cost center, stock room,
   6 tables, a copy of the menu, its own counter and bill prefix: CL- and CP-). The first branch stays **Nepal Street**.
6. For each of the three branches: a **Manager**, a **Cashier** and a **Waiter** (9 accounts, e.g. `cashier.cafepatan@cafe.example.com`).
   The passwords are in a private file, never in the code: change them at the first sign-in, and change the addresses to real ones if you wish.

Still yours to do: put your own dishes and prices in (the sample prices are guesses), type the PAN, count and enter the real opening cash on the first
day, and add a backup schedule (*Ready to open?* lists these).

## 14.16 No kitchen, or a small one (coffee only)

**Selling with no kitchen works** (tested: order, pay, close the day, books). A dish served from the counter makes no ticket, and an order
of only such dishes needs no kitchen at all.

**When a branch has no kitchen switched on, the POS hides the kitchen:** the **Kitchen** link is gone from the navigation, and the order
button says **Place order** instead of *Send to kitchen*. Kitchen links elsewhere (the manager Dashboard) are for branches that have one.
The rule is simple: a branch "has a kitchen" when it has at least one kitchen (Settings → Kitchens & printers) that is switched **On**.

**Switching a kitchen off and on again.** Settings → **Kitchens & printers** has a **Kitchen is On / Off** switch for every kitchen. Off: no tickets are
made for it, the POS hides the Kitchen link and the order button says *Place order*. Nothing is deleted (printers and item groups stay), so **On** brings
the kitchen back exactly as it was. On the manager **Dashboard**, a branch with no kitchen that is on shows **Turn on a kitchen** instead of *Open Kitchen*.

**One cafe with a small kitchen, for coffee and a few items only.** Cafe Lakeside, for example, starts with no kitchen. To give it a barista
screen: (1) Settings → **Kitchens & printers** → add a kitchen for that branch (name it *Barista*), and pick the item group of the coffee
dishes; (2) in **Menu**, switch **Needs the kitchen** on for the coffee and tea dishes (cakes and bottles stay off); (3) the POS of that
branch now shows the **Kitchen** link, coffee makes a ticket on the Barista screen, and cakes still make none. The other branches are not
changed: kitchens belong to one branch each.

## 14.17 Cafe stock and accounting: cakes and bottles are bought, coffee and tea are made

A cafe has two kinds of goods, and the books treat them differently:

| | Examples | How it is counted | What a sale does |
|---|---|---|---|
| **Bought ready-made** | cake slices, cookies, croissant, bottled water, cans, packed juice | in **pieces**, with the buying cost of one piece, as an item "Chocolate Cake Slice (bought)" | takes **one piece** out of the branch's stock at its buying cost |
| **Made from ingredients** | espresso, cappuccino, tea, hot chocolate, sandwiches | ingredients in **g, ml or pieces** (coffee powder, milk, sugar, tea leaf, bread...) with a recipe | takes the cup's **grams and millilitres** out of the branch's stock |

*Add sample cafe* (Settings → Sample) now loads both: 11 bought items with placeholder buying costs and opening stock, the cafe ingredients, and a recipe for each
coffee, tea and light bite. **The prices and costs are guesses: replace them with your own.**

**Per branch.** Each branch has its **own stock room (warehouse)** and its **own cost center**. Buying stock for a branch (*Stock & recipes → Add purchase*)
puts the pieces into that branch's stock room and books the purchase on that branch's cost center. Selling takes the cost out of the same stock room
and books **Cost of Goods Sold on the same cost center**. So profit per branch is real: sales minus cost of goods minus day costs, branch by branch.

**What the tests check** (three cafes in one company): buy cakes, bottles, coffee, milk, sugar into each cafe; sell a cake, a bottle and a
cappuccino; close the day; then: stock left is exactly bought minus sold in that cafe only (12 cakes, 2 sold, 10 left; coffee powder 1000 g, 18 g used, 982 left),
the purchase and the cost of goods are on that cafe's cost center and warehouse, the cakes are valued at what they cost (Rs 100), and every ledger entry balances.

## 14.18 One site, one company, one PAN

A **PAN (tax id) belongs to a company** in the books, and one Trevo site is **one company with one PAN**. Every branch is a **cost center** and a **stock room**
inside that company, so profit is still shown branch by branch, while VAT, the PAN on the bills and the tax-office reports (IRD) are one for the whole company.

- Type the PAN once: *Branches → your branch → Restaurant info → PAN*. It is saved on the company and, when `trevo_compliance` is installed, also as the seller PAN
  in its CBMS Setting, so the bills, our IRD registers and the compliance registers all show the same one. While **VAT is off** an empty PAN is only information
  in *Ready to open?*; once VAT is on it becomes a to-do.
- **Tax office (IRD).** The same page has a *Tax office* block (only when `trevo_compliance` is installed): environment (Test or Live), the tax-office user name and
  password, and *Send every bill to the tax office as it is made*. You never need to open the compliance app's own settings page. The password is never shown
  again (leave it blank to keep the saved one). Turning the sending on needs a PAN, a user name and a password; with no PAN nothing is sent, and that is fine.
  An old site that already set the seller PAN in CBMS Setting does not have to type it again: it fills an empty company PAN.
- *Add branch* makes the cost center, stock room, tables, menu, counter and bill prefix. It never makes a company and never changes the PAN.
- A branch with a **different PAN is not supported**. The server refuses it with a clear message (an old script that still asks for it gets the same answer).
  A taxpayer with its own PAN needs its own Trevo site.
- A site made before this rule may still have a branch on a company of its own. *Ready to open?* shows a line **One company** naming it, so you can move it.
- Settings → Tax and the IRD reports therefore always speak for the same company.

## 14.18b Every branch counts its own numbers

One company and one PAN does not mean one book of numbers. Each branch has its own:

| Number | Where it is set | New branch gets |
|---|---|---|
| Bills (the order's bill) | Restaurant info → Invoice Series Prefix | the initials of the branch name, for example `CL-` |
| Delivery-app orders | Restaurant info → Aggregator Series Prefix | `CL-AGG-` |
| Kitchen tickets | Restaurant info → Kitchen Ticket Prefix | `CL-KOT-` (and `CNCL-CL-KOT-` for cancelled ones) |
| Tax invoices (made when the day is closed, sent to the tax office) | Restaurant info → *This branch has its own tax-invoice numbers* | on: `SINV-CL-00001` |

- A prefix is used by one branch only. Typing one that another branch uses is refused, so the numbers never mix.
- *Ready to open?* shows **Bill numbers per branch**: a to-do that names the shared prefix when two branches share one (an older site where every branch shares `AGG-` or `KOT-`), a tick when every branch has its own.
- An older branch keeps what it has until someone edits it; nothing is renumbered, old documents keep their names.

## 14.18c Who sees which branch's books

A branch manager should see their own branch, not the whole company. Trevo does this with Frappe's own **User Permission** on the **branch**, its **cost center**
and its **stock room (warehouse)**. The one on the branch limits the reports of the manager app (IRD, profit, sales); the other two limit in every list and report that respects permissions: General Ledger, Trial Balance, Profit and Loss,
Balance Sheet, Stock Ledger, Sales Register and Item-wise Sales Register in the back office. A person who works in several branches must pick one branch first in a report.

| Person | Sees |
|---|---|
| Owner (System Manager or Trevo Admin), Administrator | every branch |
| Trevo Manager, Accounts User or Accounts Manager who works in one or more branches | only the cost centers and stock rooms of those branches |
| Accountant who works in no branch | the whole company |
| Cashier, waiter, kitchen | not limited (they never open the books) |

- Nothing to type: when you add a person to a branch, or take them off, or change their roles, Trevo keeps the permissions in step (Trevo marks the ones it made; permissions
  you typed by hand are never changed). They are also brought up to date at every update (`bench migrate`).
- The old desk reports (Daywise Sales, Time Wise Sales and the others) read the database directly and could not be limited, so they are for owners only now.
  Branch managers use the Reports in the manager app, which are limited to the branch.
- **Known limit:** ERPNext's own **Stock Balance** report does not follow the warehouse limit, so a branch manager who opens it in the back office sees all warehouses.
  The stock screens in the manager app (Stock & recipes) are limited to the branch.

## 14.19 Phone numbers (Nepali SIMs) and changing the customer

**Phone numbers.** Wherever the POS asks for a phone number (new customer, table reservation), the number must be a Nepali mobile number: **10 digits starting
with 96, 97 or 98** (+977, spaces and dashes are accepted and removed). The screen drops letters as you type and shows the rule under the field; the **server refuses**
anything else too ("call me", 8 digits, +1 numbers, 99...), so a text can never be saved as a phone number or passed on to an SMS service.

**Changing the customer.** Press **Change** on the customer of an order: the search opens at once and the current customer is kept until you pick another (or press
*Cancel*). Before, a counter that starts every order with the *Walk-in* customer put the walk-in straight back, so Change seemed to do nothing.

## 14.20 "Open Session Elsewhere" and a stale counter

This screen is shown only when **you** (this login) have an open day on **another counter** than the one this screen is for. One person can have only one open day,
so the screen names both counters and offers **Close the other day** (count the cash, close it, then open this counter). It no longer offers *Continue*, because
orders sent from a counter with no open day for you are refused. The POS keeps your counter in the browser tab for a few minutes only, and per user, so a
login or branch change in the same tab no longer compares your day with the wrong counter. The *Close the other day* button looks for the session on **that**
counter (it used to look on this one and say there was nothing to close).

## 14.21 Looks

Tabs and chips scroll sideways with a soft edge fade on narrow screens and are 44 px tall on touch; the dish options box is a small sheet (notes behind one row, add-ons
as chips, total and button pinned); the cart is one tight row per dish; the kitchen screen uses the same frame, header and filters as the POS screens.
