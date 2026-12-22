# 0. Start here: a guided tour

Read this first. It explains the whole system in plain words, in the order a restaurant lives it. Every later chapter
goes deeper into one part; this one tells you where each part fits and what to trust.

## The one-minute picture

Trevo is a restaurant system for Nepal that runs in a web browser. A **waiter** takes an order on a phone, the
**kitchen** sees it on a screen, the **cashier** takes the money, and the **manager** and **owner** see sales, stock,
profit and the tax books. Under the screens it uses **ERPNext**, a real accounting system, so every bill is a normal
ERPNext bill that an accountant can open. Nothing is hidden in a private table.

| Address | Screen | Who |
|---|---|---|
| `/pos` | Tables, orders, payment, estimates, bills, closing the day | waiter, cashier, manager |
| `/kitchen` | Live kitchen tickets and a Ready button | kitchen |
| `/trevo` | Dashboard, menu, stock, staff, reports, settings | manager, owner |
| `/order` | The public menu, and ordering from the table QR | guests |

## Who is who

| Person | Role in Trevo | Sees and can do |
|---|---|---|
| Waiter | Trevo Captain | Takes orders for their branch, sends them to the kitchen, asks for the bill |
| Cashier | Trevo Cashier | Everything a waiter does, plus takes payment, discounts, opens and closes the till |
| Cook | Trevo Kitchen | The kitchen screen only |
| Manager | Trevo Manager | The manager app for **their branch**: staff, menu, stock, reports. A manager limited to one branch sees only that branch, in Trevo and in the ERPNext ledgers |
| Owner | Trevo Admin and System Manager | Everything, every branch, the tax settings, adding branches. The owner opens the manager app too |

A waiter or cashier sees only **their own** user record, not the email, last login or address of a coworker.

## Setting up (once)

1. **Company and PAN.** One site is **one company with one PAN**. If a branch needs a different PAN, it is a different
   company and a different site. The PAN is typed once, in Restaurant details; the tax-office app (`trevo_compliance`)
   uses the same one.
2. **Branches.** Each branch is its own place: its own cost centre, warehouse, till, menu, tables and **bill number
   series**. The owner adds branches in the manager app (the **Branches** page in the side menu, shown when the site has more than one branch); a new branch starts with its own
   numbers, so two branches never give out the same bill number.
3. **Menu, tables, staff.** Dishes with prices, courses, tables and rooms, then the people and their roles.
4. **Settings → Ready to open?** A checklist that says what is still missing (PAN, tax office, printers, prices).
   Fix every red line before the first real day.
5. **Printers.** Receipts print through QZ Tray, signed by the server. This needs a real printer test (see the end).

## One day, step by step

1. **Open the till.** The cashier opens a *session* with the starting cash. Orders are refused on an old session, with
   a clear message ("close the POS and open a new one").
2. **Take the order.** The waiter picks a table, adds dishes, and sends it. The **price always comes from the price
   list on the server**; whatever the phone sends as a price is ignored. A line over 1,000 portions is refused. The
   order is saved once even if the phone sends it twice.
3. **The kitchen.** The ticket appears on the kitchen screen (and prints at the right station: kitchen, bar, cafe
   counter). The cook taps Start cooking, then Ready; the waiter is told. Dishes with no kitchen (cakes, bottled
   drinks) skip this step.
4. **The estimate.** Before payment the guest gets an **estimate** ("not a tax invoice"). A real tax bill exists only
   after payment: **payment first, then the bill**.
5. **Payment.** The cashier can give a percent or amount discount (if the till allows it), use guest points or a
   coupon, and pay with **one or several ways to pay** (for example Rs 200 cash and the rest by Fonepay or card). A
   bill can also be **split** into two bills, each paid on its own. Paying the same bill twice is impossible: the
   second attempt is refused and no money is taken.
6. **The receipt.** It prints the **branch's own name, address and phone**, the company name, the PAN, the dishes,
   VAT, the total and the amount in words. Change a name, an address or the PAN and the next receipt shows it.
7. **Cancel and refund.** An unpaid order can be cancelled with a reason. A paid bill is never edited or deleted: it
   is reversed with a **refund** (credit note), which needs the refund PIN.
8. **No internet.** The phone keeps taking orders and sends them when the internet is back, without making a second
   order. Payment needs the internet and is switched off, with a message, while offline.
9. **Close the day.** The cashier counts the cash; Trevo shows what was expected. All paid bills are merged into
   ERPNext Sales Invoices, with the ledger entries and stock movement. The manager then reads the day's profit.

## The money rules (what you can rely on)

- Price = price list × quantity. Discounts never go below zero. VAT is either **inside** the price or **added**,
  as set in Settings → Tax.
- The till's expected cash equals the cash taken minus change, to the rupee.
- A bill number is never given twice, even when eight cashiers work at the same moment.
- A paid bill cannot change or be cancelled without a refund. A cancelled bill cannot be paid.
- The general ledger always balances, and what the dashboard says matches what the ledger says.

## Branches and the books

Each branch has its own cost centre and warehouse, so ERPNext's own reports (general ledger, stock, profit and loss)
can be filtered by branch. A **branch manager** is limited to their branch: they see only that branch's ledger
entries, stock and Trevo reports. The **owner, System Manager and Administrator see every branch.** Accountants do not
yet have a read-only report role (chapter 13).

## Guests ordering from their phone

A QR code on the table opens `/order`. A guest can browse the public menu; to order, a waiter must **open the table
for guests** first, and the first order waits for the waiter to accept it. The guest page can show nothing about other
tables, staff, costs or stock.

## What has been tested, and what has not

| Proven (on a throw-away copy of the real site, never the real one) | How |
|---|---|
| 31 Python test files, 100 browser tests | Every push: `sh e2e/full_round.sh` (about 35 minutes). While working: `sh e2e/quick_round.sh` (2 minutes) |
| Money | 60 random bills checked against an independent calculator; eight cashiers at once; three people paying one bill at once: one winner |
| Security | Every server endpoint called as guest and each role; SQL injection, role escalation, forged QR sessions, brute-force lockout, secrets, dependency advisories |
| Random clicking | A monkey tester clicks and types odd text as every role, including the owner and a guest |
| Speed | 41 manager screens on a year of 4,360 bills: all under half a second |

**Not proven yet, and you must check by hand:**
a real receipt printer and cash drawer; real Fonepay payments; a real iPhone install; a real busy night; the tax
office (IRD) sending, which was tested on the IRD's **test** server (both published test logins, bills, repeats, credit notes, a whole day) but is switched off on the real site until you have your own login and the IRD's approval; the real site's three
branches getting their branch-limited permissions at the next migrate. Use `docs/GO_LIVE_CHECKLIST.md` and take
**cash only on the first day**.

## Where to read next

| You want to... | Chapter |
|---|---|
| Understand how it is built | 1 and 9 |
| Set up a restaurant | 3, then 2 |
| Run the daily work | 4 |
| Understand tax and money | 5 and 5a |
| Kitchen, stock, recipes, profit, printing | 6 |
| Guest QR ordering | 7 |
| Every settings page and report | 8 |
| Look after the server | 10 |
| Prove it still works | 11 |
| Something went wrong | 12 |
| A cafe with no kitchen, branches and PAN | 14 |
