# Trevo: real-world checklist (what the tests cannot check)

The automated tests ran on a copy of the site with pretend payments. These checks need your real printer, phone, bank and a real day. Do them in order. Tick each box. If one fails, write what you saw and tell the developer.

**Rule:** do the first day with **cash only**. Switch Fonepay on only in section G.

## A. Before the first real day
- [ ] A manager has made a backup of the site and knows where it is saved.
- [ ] Menu prices are your real prices (the sample prices are only guesses). Dishes have the right course and kitchen.
- [ ] Ingredient prices and recipes are entered, so Profit and stock numbers can be trusted.
- [ ] Staff accounts are made: one manager, at least one cashier, one waiter, one kitchen. Each person signs in and sees only their own screens.
- [ ] **Settings → Day end** shows the hour your business day ends (for example 3 am if you close late).
- [ ] The sample restaurant is removed (**Settings → Sample restaurant → Remove sample**).

## B. Open the day
- [ ] POS says nothing about "Yesterday's session"; if it does, a manager closes it first.
- [ ] Open the session with the real cash in the drawer.

## C. One full order, cash (do this with a real table)
- [ ] Waiter takes an order on a **phone**: two dishes, one with a note. Taps **Send to kitchen**.
- [ ] The **kitchen screen** shows it (and the paper kitchen ticket prints if you use a kitchen printer).
- [ ] Kitchen taps **Ready**. The waiter gets one notice and a **Ready** button on the table.
- [ ] Waiter adds one more dish to the same table: **only the new dish** reaches the kitchen.
- [ ] Cashier opens the table: the estimate slip prints and says *ESTIMATE – NOT A TAX INVOICE*.
- [ ] Cashier takes cash. **Then** the real bill prints. VAT 13% is inside the price (Rs 180 = Rs 159.29 + Rs 20.71).
- [ ] The table turns free.
- [ ] Manager: the sale is in **Reports → Today's Sales**, and ingredients went down in **Stock & recipes**.

## D. Printers
- [ ] Bill printer: bill prints once, readable, correct total, correct VAT line.
- [ ] Kitchen printer(s): a dish goes to the right kitchen only.
- [ ] Unplug or switch off a printer, take an order: you get a clear message and the order is **not lost**.

## E. Phone and internet
- [ ] Waiter phone: add Trevo to the home screen (iPhone and Android), open it from there.
- [ ] Turn the phone's internet **off**, take an order: it is kept on the phone and **Pay** is off. *(The computer test does this with a switched-off network; here check it on your real phone and real Wi-Fi.)*
- [ ] Turn the internet back on: the order reaches the kitchen without asking again; it is not sent twice.
- [ ] Open Trevo on a phone over the shop Wi-Fi from the address you will really use. (Some phone features need `https`, a proper secure address. If something is missing, tell the developer.)

## F. Money and the end of the day
- [ ] Cancel a **test** order with a reason: the table is freed; it shows in cancelled bills.
- [ ] If the day-end stock check is on: count the shelf (**Stock & recipes → Day-end count**) and read the difference.
- [ ] Manager closes the POS session, counts the cash, and the numbers agree with **Today's Sales**.
- [ ] **Reports → Profit**: add the day's costs (gas, rent, wages) and see that profit looks believable.

## G. Fonepay (only after your bank gives you test access)
The bank must give you: merchant code, API username, password, secret key, the **test address**, and permission for your internet address.
- [ ] **Settings → Payments**: turn Fonepay on, type the keys, switch **Test mode** on, type the test address, Save.
- [ ] Take a small test order. In **Payment** type an amount in the **Fonepay** row. Tap **Show Fonepay QR**.
- [ ] Pay it from the bank's **test** app. The screen says **Payment received** by itself. Bill closes.
- [ ] Show a QR and **do not pay**: after the time runs out it says the QR has run out. Tap **New QR**: it works.
- [ ] Show a QR, pay it, but **close the QR screen first**: open the bill again a minute later. It shows as paid.
- [ ] Switch the Wi-Fi off for a moment while a QR is open: the screen says it cannot reach Fonepay and keeps trying; nothing is cancelled.
- [ ] Cancel a bill that was paid by Fonepay: Trevo warns you to refund it in the Fonepay merchant portal. Do the refund there.
- [ ] Only now: switch **Test mode** off, type the live keys, and make one small real payment.

If Fonepay does not work in section G, **do not use it with guests**. Send the developer the screen and the time. Every request and answer is kept in *Trevo Fonepay Log* (secrets removed), so the developer can see exactly what Fonepay said.

## H. IRD (tax office)
- [ ] Bills carry the IRD fields. Live sending is **off** until you have the IRD's approval.
- [ ] Sending was tested on the IRD **test** server (done by the developer, 22 Dec 2026, both published test logins).
- [ ] Every till is set to create the Sales Invoice **Right after payment** (Settings, Ready to open? shows a to-do if not).
- [ ] When the IRD approves you: in CBMS Setting choose **Live**, type **your own** PAN, username and password, switch auto-send on.
- [ ] Pay one small real bill. The Sales Invoice shows **CBMS Status = Success**, and the number the IRD got is the one on the paper bill.
- [ ] Stop the internet for a minute and pay a bill: it shows Failed, then goes through by itself after the internet returns (it tries 3 times, waiting longer each time).
- [ ] Settings, Ready to open? has a green tax-office line and no stuck bills.

## When to stop and call the developer
- A bill is marked paid but the money is not in your bank.
- The same order reaches the kitchen twice.
- A total or VAT on the bill is wrong.
- Any screen shows a red error that stays.
