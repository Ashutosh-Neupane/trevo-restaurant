# 5a. The tax office app (trevo_compliance) and how it joins Trevo

`trevo_compliance` is a **separate app**, not part of the Trevo repository. It does the Nepal tax-office (IRD / CBMS)
side. Trevo works without it. On the real site it is installed and **switched off**. It was tested against the IRD's **test** server on 22 Dec 2026 with fake bills (5a.3); only your own IRD login and the IRD's approval are missing.

| | |
|---|---|
| Where it lives | `trevo_v16/apps/trevo_compliance`, mounted into the Docker stack. Its own git repository (`DnDTS-Tech-NEPAL/trevo-compliance`). |
| Installed version | 0.0.1 ("local-fixes") |
| Works on | ERPNext **Sales Invoice** (not Trevo's POS Invoice) |
| Trevo requires it? | No. `hooks.py` requires only ERPNext. |

## 5a.1 What it does

1. **Sends each Sales Invoice to CBMS** (the IRD server, `cbapi.ird.gov.np`) in a background job after the invoice is submitted.
   Credit notes go to a separate return address. The message carries: seller PAN, buyer PAN (or "0"), buyer name, the Nepali
   fiscal year and date, the invoice number, and the amounts: taxable sales, VAT, excise, exempt, export.
2. **Keeps the result on the invoice**: CBMS status (Success or Failed), response code, time, error text. Every call is also
   logged in *CBMS Logs* with the password hidden.
3. **Retries**: a job every 5 minutes retries failed ones, up to *Retry attempts* (3).
4. **Return reason rule**: a credit note cannot be submitted without a *Return Reason*.
5. **Extras**: Nepali calendar in forms, IRD-style reports and print formats, a print counter, warnings on import purchases.

Its switches are in *CBMS Setting* (Desk): enabled, auto-send on submit, base address, seller PAN, user name, password,
retry attempts. Today these are empty and auto-send is off.

## 5a.2 How a Trevo bill reaches it

```
Waiter/cashier           ERPNext                       trevo_compliance
-------------            -------                       ----------------
Pay  --> POS Invoice submitted (no ledger yet)
         |
         +-- "Right after payment": a background job makes ONE Sales Invoice for this bill
         +-- "At day close":        closing merges the day's bills into Sales Invoices
                       |
                 Sales Invoice submitted  ------------>  on_submit: queue "send to CBMS"
                                                         (only if auto-send is on)
                                                         -> POST to IRD -> status saved, logged, retried
```

The counter (POS Profile) setting **Sales Invoice timing** decides the path (chapter 5.6).

**Refunds.** A refund is a credit note POS Invoice. Trevo's own *Return Reason* field on POS Invoice carries the reason.
When ERPNext merges the credit note into a Sales Invoice credit note it copies fields with the same name, so the reason
arrives and the compliance rule is satisfied. The reason is **limited to 140 characters**, because the Sales Invoice field
(a Data field made by the compliance app) cannot hold more. Trevo's refund screen counts the characters and the server
refuses a longer one with a plain message. Before 16 Dec 2026 it allowed 500, and a reason over 140 would have stopped the
credit note from being posted at closing. That was fixed.

**What Trevo's own IRD reports use.** The five reports in the manager app (chapter 8.3) read the bills directly. They do not
use the compliance app.

## 5a.3 What was fixed and tested (22 Dec 2026)

Everything below was run against the **IRD's own test server** (`cbapi.ird.gov.np`) with fake bills on a throw-away copy,
using both published test logins (seller PAN 999999999: user `Test_CBMS` with password `test@321`, and user and password
`999999999`). Both were accepted. A bill, the same bill again (answer 101, "already exists", counted as sent), a credit note,
and a whole day closed in Trevo all reached the IRD by themselves.

| # | Problem found | What was done |
|---|---|---|
| 1 | "At day close" merged all bills of a customer into one Sales Invoice, so the IRD saw one total a day | Readiness shows a to-do when sending is on and a till merges at day close. Also, closing now posts any bill whose background job had not run yet **one by one** (the real till profiles already use "Right after payment") |
| 2 | Two bill numbers: the paper shows `INV-00030`, the IRD got `ACC-SINV-2026-00021` | The IRD is now told the **number on the paper**. A Sales Invoice made from exactly one POS Invoice is reported under that POS Invoice's number; a credit note names the paper number of the bill it cancels |
| 3 | A failed send was retried forever (each try wrote a fresh log that started at zero) | One try per bill each time, waiting 5, 10, 20 minutes, and **stopping after "Retry Attempts"** (default 3). A person fixes it, then presses *Sync to CBMS* |
| 4 | The send could start before the bill was saved | It now waits for the commit |
| 5 | The IRD sometimes answers a cold first request with nothing | Asked once more at once; an empty answer is logged in words |
| 6 | Nothing stopped the test login going to the live server, or sending with no Environment chosen | **Safeguard:** nothing is sent until *Environment* is Test or Live; the address must be https; the IRD test login (PAN 999999999) on **Live** is refused with a clear message |
| 7 | The test PAN could be copied into the company's PAN and onto receipts | The IRD test PAN, and any setup whose Environment is Test, never count as the company's PAN |
| 8 | The manager could not see that bills were failing | Settings, Ready to open? shows the tax-office line: test server, unsafe settings, bills stuck after several tries |
| 9 | A bill split off another (Split bill) had no VAT rows, so its VAT was missing from the books and the IRD register (found 24 Dec 2026 by the accounting check; no real bill was affected) | The new bill copies the VAT rows (and each dish's own tax) of the bill it came from; a test checks both parts and the total VAT |

Still true: the print counter (*Copy of Original*) is on Sales Invoice printing, and Trevo prints from the POS Invoice, so
it probably counts nothing (read from the code, not run).

## 5a.4 Before switching it on (checklist)

1. CBMS user name, password and seller PAN from the tax office, and their test address.
2. On a **copy**, fill *CBMS Setting*, choose Environment **Test**, switch **auto-send** on, set the counter to *Right after payment*. Test script: `docker exec -i ... python - A < e2e/ird/ird_send.py` (A or B login) and `e2e/ird/ird_day.py` (a whole day).
3. Pay a bill, refund a bill; check the invoice shows *CBMS Status = Success* and *CBMS Logs* shows the answer.
4. Test a failure (wrong password): the status shows *Failed* and the retry runs.
5. The bill number is settled: the IRD gets the number on the paper (5a.3, row 2).
6. Going live, with the IRD's approval: set Environment to **Live**, type **your own** seller PAN, username and password, switch auto-send on, then send one small real bill and check *CBMS Status = Success*. After a backup (chapter 10).
7. Today the CBMS Setting on the real site is left **empty and switched off** on purpose.
