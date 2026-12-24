# 5. Money

This chapter follows one rupee from the guest's pocket to the books.

## 5.1 Payment first, then the bill

The owner decided (7 Dec 2026): **payment first, then the bill.**

| When | What can be printed |
|---|---|
| Before payment | An **estimate** only. It says *ESTIMATE – NOT A TAX INVOICE*. |
| After payment | The real **bill** (tax invoice). It can be reprinted any time under *Orders → recently paid*. |

The rule is kept by the **server** (`check_paid_before_bill`), not only by the button. Payment frees the table. Printing
never does. This keeps the bill number clean: a bill number exists only for money that was really taken.

## 5.2 VAT

Settings → **Tax (VAT)** has three modes:

| Mode | Meaning | Example, rate 13% |
|---|---|---|
| **Included in prices** | The menu price already contains VAT. The bill splits it out. | Rs 180 = Rs 159.29 + Rs 20.71 VAT |
| **Added on top** | VAT is added to the menu price | Rs 180 becomes Rs 203.40 |
| **Off** | No VAT (a restaurant that is not VAT-registered) | Rs 180 stays Rs 180 |

Maths for *included*: price ÷ 1.13 gives the amount before VAT; the rest is VAT.

How Trevo picks the tax for an order: the restaurant's own tax template if it is switched on; otherwise the company's
default template; otherwise no tax. A change applies to **new** orders only. Bills already made keep their tax.

## 5.3 What "paid" means in ERPNext

While the guest eats, the order is a **draft POS Invoice**. Nothing is in the accounts yet. When the cashier taps
**Pay**, the POS Invoice is **submitted**. A submitted POS Invoice holds the payment rows (cash 500, Fonepay 300...) but
ERPNext still has not posted anything to the ledger: POS Invoices carry no ledger or stock entries by design.

ERPNext turns POS Invoices into **Sales Invoices** through a *POS Invoice Merge Log*. This is what posts the sale to the
accounts: money into the cash or bank account of each way to pay, sales income, and VAT payable. Each billing counter
chooses *when* (Settings → Billing counters → **Create Sales Invoice**):

| Choice | What happens | Use it when |
|---|---|---|
| **Right after payment** | Each paid bill becomes its own Sales Invoice in a background job, within seconds | You want live accounts and, later, live tax-office sending |
| **At day close** | Bills wait and are merged into the day's Sales Invoice when the till closes | The classic ERPNext way. Registers show daily lumps. |

Either way, closing the till posts every bill of that counter that is still a POS Invoice. Nothing is left behind.

**Known open point:** in "right after payment" mode the customer's printed bill shows the POS Invoice number while the
ledger uses the Sales Invoice number. One number must be used everywhere before going live with the tax office (chapter 13).

## 5.4 Ways to pay

Settings → **Payments**. Every way to pay is an ERPNext **Mode of Payment**, with one ledger account per company and
a row on the billing counter's payment table. One switch does all three.

| Way | How it is checked |
|---|---|
| **Cash** | Counted at day end. Change is handed out of cash only. |
| **Fonepay QR** | Trevo shows the QR and Fonepay itself confirms (5.7) |
| **eSewa, Khalti, card, bank transfer** | The cashier looks at the guest's phone or the card machine, then saves. Checked against the statement later. |
| **Pay later** | Only for a named guest (5.6) |

Rule: QR and card money may not be **more** than the bill (because change can only be given from cash). The server
refuses a bill whose non-cash payments exceed the total by more than Rs 1 (rounding room).

## 5.5 Discounts, offers, codes, points

**Discount** (a percentage typed at payment). Needs the counter's *Enable discount*, and a manager or cashier. The server
refuses it otherwise, and refuses over 100%.

**Offers** (Settings → Offers) are ERPNext **Pricing Rules**. The bill applies them by itself.
Kinds: *Buy 1 get 1*, *Free dish with a dish*, *Happy hour*, *Day of the week*, *Percent off*, *Rupees off*,
*Spend and save*, *Spend and get a free dish*. An offer has dishes (or a whole course), days, hours and dates.
A free plate is added at Rs 0, is on the kitchen ticket, and counts in stock.
Because they are Pricing Rules, the accounts and tax registers show the real price and the discount.

**Guest codes** are ERPNext **Coupon Codes** attached to a money-off offer (percent, rupees, special price, spend and
save). At payment, type the code under *Guest code*. A code counts once per bill. Trevo says plainly when a code is unknown,
used up, out of date, or gives nothing on this bill.

**Guest points** (Settings → Guest points) are an ERPNext **Loyalty Program**, one per company:

- A **named** guest earns points on each paid bill. The shared **walk-in** guest never does, because anyone at the till
  could spend points piled on that one record.
- At payment, the screen shows the guest's points. **Use** pays part of the bill with them.
- You set how much a guest spends for one point and what a point is worth in rupees.
- ERPNext books the points against the program's expense account and carries them into the day's Sales Invoice.

## 5.6 Pay later and guest accounts

For a **named** guest (name and phone, never the walk-in guest), the cashier can switch on **Pay later** when the guest
pays part or nothing now. The rest stays on the guest's account. Rules the server keeps:

- Pay later must be switched on for the counter (Settings → Payments).
- It is refused for the walk-in guest, because nobody would know who owes.
- It is refused on a joined (merged) bill.

Manager app → **Guest accounts** lists who owes how much, and **Receive payment** records it as an ERPNext Payment Entry
in the cash or bank mode chosen. Managers, owners and cashiers can collect.

## 5.7 Fonepay QR in detail

Fonepay is Nepal's QR payment network. Trevo makes a **dynamic QR** for the exact amount of the bill part.

**Set up (manager, once).** Settings → Payments → Fonepay: merchant code, API username, password and secret key from the
bank. The password and secret key are stored encrypted and never shown again. **Test mode** points at the bank's test
address (the bank gives it with the test account).

**At the till.** Type the Fonepay amount in the Fonepay row, tap **Show Fonepay QR**. The guest scans it in a banking
app. The screen polls Fonepay and says **Payment received** by itself. Then the bill closes.

**The rules that make it safe** (written at the top of `trevo_fonepay.py`):

1. A QR is finished only when **Fonepay says so**. "Paid" comes only from Fonepay's status call. The browser's word is
   never enough, and a bill with a Fonepay payment cannot be submitted until Fonepay confirmed enough money.
2. Closing or cancelling a QR in Trevo does **not** cancel it at Fonepay: the guest could still scan it until it runs
   out. So Cancelled and Expired QRs are asked about again (when the cashier reopens the screen, when the bill is
   settled, and by a job every 10 minutes for a day). If money came, the QR becomes **Paid**. Paid is final.
3. Before a QR is replaced, Fonepay is asked if the old one was paid, so nobody is charged twice.
4. If Fonepay cannot be reached, Trevo does not know, so it cancels or expires nothing on that evidence and asks again.
5. Each QR check is throttled (the same QR at most once per 3 seconds across all tills).
6. Every request and answer is saved in **Trevo Fonepay Log** with passwords and keys removed, and the log is deleted
   after 120 days.
7. Marking Paid locks the row, so two checks at the same time cannot both act.

**Refunds.** Trevo cannot refund a Fonepay payment. If you cancel or refund a bill paid by Fonepay, Trevo warns you.
Give the money back in the Fonepay merchant portal by hand.

**Not ready until the bank agrees.** The code and 49 tests work against a pretend Fonepay. Fonepay is one merchant account for the whole site, so only the **owner** (or a manager of every branch) can save its settings; a manager of one branch is refused with a clear message. Real use needs the bank's
test access, then one small real payment (`docs/TREVO_FONEPAY_TESTING.md`, `docs/GO_LIVE_CHECKLIST.md` section G).

## 5.8a Cancelling an unpaid order

An unpaid order (nothing paid yet, so nothing in the books) is cancelled from the order screen (**⋯ → Cancel order**) or
the Orders screen. A reason is required. Then:

1. The kitchen gets a *Cancelled* ticket, the table is freed, and the order stays visible, with its reason and who did
   it, in **Reports → IRD → Cancellation** and the cancelled-orders list.
2. **Fonepay.** If a Fonepay QR was shown for the order, Fonepay is asked first. If the guest already paid, the cancel
   is **refused**: take the payment to finish the bill, or refund it in the Fonepay merchant portal first. If Fonepay
   cannot be reached while a QR is still on screen, the cancel waits ("try again in a moment"). An unpaid QR is closed.
3. **Closing the day** cancels the orders left unpaid ("Day closed (…)"). It never waits for Fonepay, but if Fonepay
   money was received for one of them, it is written to the **Error Log** as *Fonepay: money on an order cancelled at
   day close*. Money that arrives later on a cancelled order is reported the same way (*money on a cancelled order*).
4. A paid bill cannot be cancelled; it is refunded (5.8).

## 5.8 Refunds

A paid bill is never cancelled; it is **refunded** with a *credit note*:

1. Open the paid bill and choose **Refund**. Pick dishes and quantities (never more than were sold).
2. A manager of the branch types their **PIN** (4 to 6 digits; five wrong tries lock it for five minutes).
3. A return reason (**up to 140 characters**, the screen counts them) is saved on the credit note. The IRD return register shows it. Allowed for **7 days** after the bill date.
4. The credit note is tied to the cashier's session, so the day's cash count matches.
5. Ingredients are **not** put back (the food was cooked). A **cancelled** unpaid bill does put them back.

## 5.9 The session and the closing

The session is the cash box's life. *Opening* counts money in; *closing* counts money out and compares:

```
expected   = what the till started with + what the bills of the session paid (refunds count as minus)
difference = what you counted - expected
```

The closing screen shows expected and counted for each way to pay, and the difference. A big difference is not an error:
it is information that is saved. Trevo makes the **POS Closing Entry**, which posts the day's bills and records the counted amounts and differences.

## 5.10 The business day

A restaurant open until 3 am wants a sale at 1 am to belong to the evening before. Settings → **Day end** stores the
hour (0 to 6) per branch. Reports, the dashboard and the "unclosed session" check all use it. Hour 0 is the ordinary
calendar day.

## 5.11 Expenses and profit

Manager app → Reports → **Profit** (financial reports; see Report access):

```
profit = sales (without VAT) - food used - food wasted - costs you add
```

**Add a cost** for salary, rent, electricity or gas: each is a **Trevo Day Expense**, saved together with an ERPNext
Journal Entry (expense account debited, cash credited), so ERPNext's own Profit and Loss shows the same cost. Removing
a cost cancels its entry (the cancelled entry stays as history). Food used comes from the recipes
of the dishes sold; food wasted comes from waste entries (chapter 6). Pick a branch to see food cost.

## 5.12 The tax office (IRD)

What exists in Trevo:

- **IRD fields on bills**: buyer name and PAN when the guest gives one, and a *return reason* on credit notes. The cancel
  reason already existed.
- **Bikram Sambat (BS) dates**: the Nepali calendar and Nepali fiscal-year helpers (`utils/nepali_date.py`).
- **Five reports** (Reports → IRD / VAT, financial access): *Sales register*, *Sales return register*,
  *Cancellation register*, *Materialized view*, *Monthly VAT summary*, with BS dates and Excel export.
- **trevo_compliance** (a separate app on the same server) is the layer that will send bills to the tax office (CBMS).
  Chapter 5a explains it fully.

Live sending is built and was tested against the IRD's **test server** (chapter 5a.3). On the real site it is still switched off:
it needs your own PAN, username and password and the IRD's approval. Do not turn it on without the developer.

## 5.13 What lands in the ERPNext books, in one table

| Event | Document | Ledger effect |
|---|---|---|
| Order taken | Draft POS Invoice | none |
| Order paid | Submitted POS Invoice | none by itself |
| Sales Invoice made (now or at close) | Sales Invoice (via Merge Log) | Cash/bank accounts up, Sales income, VAT payable |
| Paid bill, recipes | Stock Entry (Material Issue) | Stock down, cost of goods sold up (chapter 6) |
| Refund | Credit note against the bill | Reverses the sale for the returned dishes |
| Pay later | The unpaid part stays outstanding on the customer | Receivable |
| Guest pays their account | Payment Entry | Receivable down, cash/bank up |
| Close session | POS Closing Entry | Posts the bills and records the cash difference |
| Day cost added | Journal Entry (from Trevo Day Expense) | Expense (salary, rent, utilities, other) up, cash down |
