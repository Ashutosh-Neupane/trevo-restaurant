# 4. Daily work

Pictures of every screen are in `docs/training/Trevo-Training.pdf`. This chapter explains what happens behind each
action, and what the rules are, so you can answer "why did it do that?".

## 4.1 Opening the day (cashier or manager)

1. Open **POS** (`/pos`). The POS looks for an open **POS session** of the billing counter.
2. If an older session is still open, it shows **Close old session**. Close it first (section 4.6).
3. Type the **cash in the drawer** for each way to pay (cash, and any others you count) and open the session.
   A zero balance needs a second tap to confirm, so nobody opens a day with 0 by accident.
4. If the counter has **Checklist items**, the app shows them now (and again when closing).

What it creates: an ERPNext **POS Opening Entry**. Every bill of the day is tied to it. Without an open session the POS
does not take orders.

With **Multiple cashier**, each cashier opens their own session; the *main cashier's* session is the one that closes the day.

## 4.2 The order types

| Type | What it is |
|---|---|
| **Dine In** | An order on a table. The table becomes occupied. |
| **Take Away** | A counter order with no table |
| **Phone In** | Ordered by phone, collected or served later |
| **Delivery** | Sent out by your own rider |
| **Aggregators** | Orders from a delivery app (Foodmandu, Pathao). Settings → **Delivery apps** lists them; each has its own dish prices and number series. |

The type is saved on the bill and appears in **Service Wise Sales**. The *order type menu* option lets a type use its own prices.

## 4.3 The waiter

The waiter works on a phone at `/pos`. The bar at the bottom (a rail on the side of a big screen) has **Dashboard**, **POS**, **Tables**, **Reservations** (only if reservations are switched on), **Orders** and **Kitchen**.

**Taking an order**

1. Open **Tables**. Each card shows the table, seats, status, how long the order has run and the amount. A table that
   needs attention (older than the counter's *Table attention time*) turns red.
2. Tap a free table. If the counter needs it, enter the number of guests.
3. Tap **+** on dishes. Dishes with variants ask which variant. Add a **note** ("no onion") to a dish if needed.
4. Tap **View**, check, then **Send to kitchen**.

**What happens on Send**

- The phone makes a **request id** and calls the server (`sync_order`).
- The server saves a **draft POS Invoice** for the table, with the waiter's name, number of guests, order type and a
  daily **order number**.
- It compares the dishes with what the kitchen already got and makes a **KOT** only for the **new** dishes (so adding a
  dish later never re-sends the old ones). Each dish goes to the kitchen that owns its item group.
- The table is marked occupied, and a live message tells kitchen screens.
- If the same request id comes again (lost reply), the server answers with the order it already made. No double order.

**Adding dishes later:** open the same table, add dishes, Send. Only the new dishes reach the kitchen.

**Free plates from offers** ("Buy 1 get 1") are added by ERPNext at Rs 0 and appear on the kitchen ticket with a note.

**Ready alert.** When the kitchen taps Ready, the waiter gets one toast, a short vibration and a chime, and the table
card shows a **Ready** button. The waiter carries the food and taps it. (With a stricter kitchen flow, they tap **Served**.)

**Who sees what:** a waiter sees only their own orders, in their own rooms, unless an elevated or billing role is set
(chapter 2).

## 4.4 Tables: merge, split, move, hand over, reserve

| Action | What it does | Rules |
|---|---|---|
| **Merge tables** | Two or more tables become one party. One bill covers all. The tables are linked in both directions. | Tables must be free and in the same room, and not already merged. Tables with separate running orders cannot be merged. A merged group cannot be transferred; unmerge first. |
| **Unmerge** | Breaks the link | Only when allowed by the order state |
| **Transfer table** | Moves a running order to a free table | Needs the transfer role; the new table must be free and in the same branch; merged tables must be unmerged first |
| **Hand over to another waiter** (captain transfer) | Changes the waiter of the order | Needs the transfer role; the new waiter must belong to this branch and room |
| **Split bill** | Moves chosen dishes onto a new sibling bill so the party can pay in parts | Only after the estimate was printed; every part is paid on its own; the parts stay linked as one group |
| **Merge bills** | Joins separate bills into one payment | Pay later is not possible on a joined bill |
| **Reserve** | Books a table for a time | Status goes *Requested → Confirmed → Completed*, or *Cancelled* or *No Show* |

**Reservations in detail.** Each branch can switch reservations on and set a **buffer time** (minutes before the
booking when the table is locked) and a **grace period** (minutes after the booking before it counts as a no-show). A
background job runs **every minute** and turns a *Confirmed* reservation into *No Show* when the grace period has passed.

## 4.5 The kitchen

The kitchen screen (`/kitchen`) shows one **ticket** per order and kitchen. It updates live.

- The ticket shows table, order number, dishes with notes, a timer in mm:ss, and turns urgent when it is late.
- The left button takes the **next step** of your kitchen flow (chapter 6): for a restaurant that is *Start cooking*,
  then *Ready*. The step is written at the top of the ticket.
- A step marked "chef only" stays grey for ordinary kitchen staff until the head chef or a manager passes it.
- **Ready** tells the waiter at once.
- **Recall** (top of the screen) brings back an order marked Ready, within the recall time (30 minutes by default; a manager can change
  it in Settings → Kitchen to table). It does not work once the bill is paid or cancelled (chapter 14.7).
- If a kitchen has several screens, a picker asks which kitchen to show, and remembers the choice.

## 4.6 The cashier

1. Tap the table (or find the order in **Orders**). Check the bill.
2. **Estimate.** Before payment you may print an *estimate*. Its title says *ESTIMATE – NOT A TAX INVOICE*.
3. Tap **Payment**. Choose the way: cash, Fonepay, eSewa, Khalti, card, bank transfer. You may mix (part cash, part card).
4. For a **named regular guest** (picked by name or phone) the screen also offers **Guest points** and **Pay later**.
5. Tap **Pay**. The server checks, in this order: discount rights, that QR and card money is not more than the bill,
   that enough money is paid (or pay later is allowed and the guest is named), and that the kitchen steps are finished
   if the strict flow is on (a bill can be paid only after *Served*).
6. After payment: the table is freed, ingredients go down, the Sales Invoice is made (now or at day end), and
   **Print bill** appears. The real bill can only be printed after payment. The server refuses otherwise.

**Discount.** A percentage, only if the counter has Enable discount on, and only for managers and cashiers.
**Offers** apply by themselves. A **guest code** (for example WELCOME10) can be typed under *Guest code*.

**Guests leave without paying.** Any waiter can free the table: Tables → ⋮ → **Clear table (no payment)** with a reason. It works while the
kitchen has not been sent the order; after that a cashier or manager cancels it (chapter 14.6).

**Cancelling an unpaid order.** A cashier or manager taps Cancel and must type a **reason**. The server locks the
order first, so a payment and a cancel at the same instant cannot both win. The kitchen gets a *Cancelled* ticket, the
table is freed, and the bill shows in **Cancelled Invoices** with its reason. A paid bill is never cancelled: it is
*refunded*.

**Refund.** From a paid bill, choose the dishes and quantities to return, then a manager types their PIN (chapter 2).
It makes a credit note for the cashier's session and puts the amounts back in the day count. Allowed for 7 days.

## 4.7 Closing the day

Where: **POS → Dashboard → the card "The till is open since..." → Close day**; or the manager app's Dashboard → **Close day**; or your
name (top right) → **Close day (count the cash)**.

1. If **Day-end stock check** is on (Settings → Kitchen to table), count the shelf first (Stock & recipes → Day-end count).
2. Tap **Close day**. Count the cash for each way to pay and type it. The screen shows the *expected* amount next
   to it, and the difference. **Unpaid orders are cancelled and their tables freed when you close** (the screen says so first); **Bring them back**
   on the next screen, or on the Open the day screen, undoes it (chapter 14.8).
3. Confirm. The server checks that the number of paid bills equals what you saw (if another bill was paid during the
   count, it asks you to check again).
4. Trevo makes and submits the ERPNext **POS Closing Entry**, which posts every unposted bill of the counter. With ten
   or more bills, a background worker posts them and the POS waits for it.

A failed closing can be retried. Half-made closings of the same session are removed so they can never be submitted by mistake.

## 4.8 No internet

The waiter's phone keeps one job alive without the server: **taking an order**.

| Job | Offline |
|---|---|
| Open the app, see menu, tables, rooms | Yes, from what the phone saved the last time it was online |
| Take a new order | Yes. It goes into an **outbox** saved on the phone and shows *Waiting to send*. |
| Add dishes to an order already on the server | Yes. It is queued as "add these dishes" and never replaces the order. |
| Print an estimate | Yes, from the phone |
| Pay, Fonepay, final bill, refund, cancel, discount, split, merge, transfer | **No.** They change money or other people's orders. |

When the connection returns, the outbox sends the orders **oldest first, one at a time**. Each order carries its
request id, so a send that already arrived is never made twice. If the table now has another order, the item turns
**red** with a plain message, and the waiter chooses to retry or discard. Nothing is dropped silently.

**Numbers never repeat.** An order taken offline has no bill number yet. The server gives every number (bill, delivery-app, kitchen ticket, tax invoice) from the
branch's own series, one at a time, when the order arrives or is paid, so two phones can never be given the same one. The only slip printed offline is the
estimate, which says it is not a tax invoice and carries no number.

Limits: if the **server** itself is down (not just the phone's Wi-Fi), the kitchen cannot receive tickets either.
Two waiters taking the same table offline will conflict: the second gets the red message.

## 4.9 The manager's day

- **Dashboard**: today's sales and orders, busy tables, and **needs attention**, a list of things going wrong right now
  that you can fix with one tap: orders waiting for payment for over 15 minutes, tables occupied for over 60 minutes,
  kitchen-ticket errors in the last hour, and a POS session left open from a previous day. Shift numbers are
  compared with your usual.
- **Reports**: sales, dishes, customers, staff, profit, IRD / VAT (chapter 8).
- **Stock & recipes**: what to buy ("Running low"), waste, counts.
- **Guest accounts**: who owes you (pay-later guests) and receiving their payments.
