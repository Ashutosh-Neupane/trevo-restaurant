# 13. Not built yet, and known limits

Honest list. Nothing here is hidden in the code as a half-working feature.

## 13.1 Waiting for someone outside

| What | Waiting for | State |
|---|---|---|
| **Fonepay live** | The bank's test (UAT) access, then live keys | The whole flow is built and tested against a pretend Fonepay (`docs/TREVO_FONEPAY_TESTING.md` lists the real steps). Keep **Test mode** on until the bank confirms. |
| **IRD CBMS sending** | CBMS credentials from the tax office | `trevo_compliance` sends, logs, retries (and stops after 3 tries) and was tested on the IRD **test** server on 22 Dec 2026 (chapter 5a.3); Settings, Ready to open? shows its state. Only the real login and the IRD's approval are missing, so it stays switched off on the real site. |
| **Real printers** | The restaurant's devices | Network printing and QZ Tray are built; they must be tried on the real printer (`docs/GO_LIVE_CHECKLIST.md`). |
| **A real busy day** | The restaurant | Run one with cash only before trusting any other way to pay. |

## 13.2 Known limits (decided, not forgotten)

- **Two bill numbers in "Right after payment" mode.** The printed bill carries the POS Invoice number while the ledger uses the
  Sales Invoice number. In "At day close" mode the Sales Invoice is made later. If the tax office needs one number, this
  must be settled before CBMS sending.
- **Guest ordering QR has no print screen.** A technician makes the ordering token (chapter 7.5). The menu QR has a
  print page.
- **Guest ordering rules cover table QR only.** Pickup, delivery and home orders from a guest phone are left out on purpose.
- **Joining a running table skips "first order of a table"** (chapter 7.3). Use *Every order* if that matters.
- **Guests cannot pay at the table by Fonepay yet.** The *Pay online* switch exists and is off.
- **No Nepali translation** of the POS yet (English, French and Arabic exist).
- **Stock never blocks a sale.** A dish with no stock still sells; the numbers then go negative until a purchase or count.
- **Offers: percent and free-dish rules only** in the screen. More complex ERPNext rules are possible in Desk but not
  shown in Trevo's page.
- **Reservations are per branch** and show only if the branch switched them on. No reminder messages.
- **No SMS or email to guests** (birthdays, win-back, feedback).
- **Offline covers the waiter's orders only.** Paying, refunding and closing need the server.
- **The test runner for screen logic** (Vitest) is not set up. The browser tests cover the screens end to end.
- **Frappe and ERPNext are not auto-updated.** Updating is a planned half day (chapter 10.8).

## 13.3 The plan, in order

From `docs/TREVO_PHASE2_PLAN.md`. Track A (go-live) is done except what needs outside help. Track B1 (guest ordering
protections) is done.

| Track | Left to do |
|---|---|
| **A, Go-live** | Fonepay live test, CBMS sending, real devices |
| **B, Grow sales** | Online and delivery orders in one list with a rider; table reservations with reminders; guest feedback after payment; win-back and birthday messages |
| **C, Owner tools** | Several branches side by side; a daily summary to the owner's phone; supplier purchase orders from low stock; staff attendance and wages into Profit; monthly expenses (rent, gas, repairs) |
| **D, Code health** | Split the 2,200-line `trevo_order.py` into small files with tests around each part; review the places that skip Frappe's permission check; one price query per order instead of one per dish; cancel unpaid orders through Frappe's normal path |

## 13.3a Open items for a group of cafes (found 17 Dec 2026)

A kitchen for a new branch made in the same step as **Add branch** (the branch, cost center, stock room, tables, menu and counter are done: chapter 14.12); **Settings → Tax** per company;
a branch switch for a user who works in several cafes; a combined tax-office view across companies; *Ready to open?* per company.
Details and why: chapter 14.11.

## 13.4 Ideas not yet decided

- **A server in the restaurant** (chapter 10.10), with a cloud copy of the backups. This is the main protection against an
  internet cut and the next thing to decide before the first real day.
- **Supplier credit** (buy now, pay later) in Stock.
- **Coupon batches** printed on a card for a campaign.
- **A real Nepali date picker** in every filter.
