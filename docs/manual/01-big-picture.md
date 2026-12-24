# 1. The big picture

## What Trevo is

Trevo is a restaurant system for Nepal. A waiter takes an order on a phone, the kitchen sees it on a screen, the
cashier takes the money, and the manager sees sales, stock and profit. VAT 13%, the Nepali calendar and Fonepay are
part of it.

Trevo is **not** a program built from nothing. It is an *app* that sits on top of two big open-source systems:

| Layer | What it is | What it gives Trevo |
|---|---|---|
| **Frappe** (16.56) | A framework: database, users, roles, permissions, web server, background jobs, real-time messages | The base. Every Trevo "document" is a Frappe DocType. |
| **ERPNext** (16.55) | A full accounting and stock system built on Frappe | Bills (POS Invoice, Sales Invoice), customers, items, taxes, stock, accounts, sessions (POS Opening and Closing Entry) |
| **Trevo** (3.0.0-beta.1) | This repository | Tables, kitchen tickets, the menu, the three screens, Fonepay, offers, QR ordering, readiness checks, the restaurant reports |
| **HRMS** | Frappe's HR app | Employees (used by the employee reports) |
| **trevo_compliance** | A separate app on the same server | The tax office (IRD / CBMS) sending layer. It was tested against the IRD's test server and is switched off on the real site until the IRD approves your own login. |

The most important idea: **every bill in Trevo is a real ERPNext bill.** Nothing is kept in a private side-table.
So the accountant opens ERPNext and finds normal Sales Invoices, stock entries, payment entries and ledgers.

## The screens (all run in the browser)

| Address | Name | Who uses it | What it is |
|---|---|---|---|
| `/pos` | **POS** | Waiter, cashier, manager | Tables, taking orders, payment, estimates, bills, orders list, reservations, sessions |
| `/kitchen` | **Kitchen screen** | Kitchen | Live order tickets and a Ready button. It is part of the same app as `/pos` (the old address `/mosaic` still works). |
| `/trevo` | **Manager app** | Manager, owner | Dashboard, menu, stock, tables, staff, reports, offers, settings |
| `/order` | **Guest page** | Guests | The public menu, and ordering from the table QR |
| `/desk` | Frappe Desk | Owner or technician only | The raw ERPNext screens. Daily work never needs it. |

Old addresses still land in the right place: `/ury...` goes to `/trevo...`, and `/urypos` goes to the POS.

All of these can be installed on a phone like an app (chapter 10, "https"). They keep working for a short time with no
internet (chapter 4, "No internet").

## The words you will meet

| Word | Meaning |
|---|---|
| **Branch** | One restaurant location. A small business has one. |
| **Restaurant** (`Trevo Restaurant`) | The record that says which company, branch, price list and menu belong together. |
| **Room** | A dining area (ground floor, terrace). Tables sit in rooms. |
| **Table** | A table on the floor. It is free, or it has a running order. |
| **Course** | A group of dishes (Momo, Drinks, Desserts). It also decides which kitchen cooks the dish. |
| **Production unit** | A kitchen or a bar. It has its own screen and its own printer. |
| **KOT** | Kitchen Order Ticket: the slip a kitchen gets for new dishes. In Trevo the record is `Trevo KOT`. |
| **POS profile** | In the screens it is called **Billing counter**. It holds the till's rules: which branch, which payments, printers, discount switch, when the Sales Invoice is made. |
| **POS session** | One shift at a till. It starts with an *Opening Entry* (cash counted in) and ends with a *Closing Entry* (cash counted out). |
| **POS Invoice** | The bill while the order is open and after it is paid. ERPNext's own document. |
| **Sales Invoice** | The accounting bill. ERPNext makes it from the POS Invoice (chapter 5). |
| **Estimate** | A paper before payment that says *ESTIMATE – NOT A TAX INVOICE*. |
| **Business day** | The "day" a sale belongs to. If you close at 3 am, a sale at 1 am still belongs to yesterday (Settings, Day end). |

## How one order travels

```
Waiter phone                Server                       Kitchen            Cashier
------------                ------                       -------            -------
pick table, add dishes
press "Send to kitchen" --> saves a DRAFT POS Invoice
(with a request id)         makes a KOT for each kitchen --> ticket appears
                            marks the table occupied        on the screen
                                                          cook taps "Ready"
"Ready" button on the  <--- notice (live message)  <------
table card
serve, tap "Served"
                                                                          open table, Payment
                                                                          choose cash / Fonepay ...
                            PAYMENT first: POS Invoice is submitted  <---- press Pay
                            - stock goes down (recipes)
                            - Sales Invoice is made (now, or at day end)
                            - table is freed
                                                                          bill prints (only now)
```

Three rules sit inside this picture:

1. **A running order is a draft POS Invoice.** It is not a real bill yet. It has no bill number and nothing is posted
   to the accounts. Cancelling it is easy and leaves a reason.
2. **Payment first, then the bill.** Before payment the paper is an estimate. The server itself refuses to print a bill
   for an unpaid order. Payment frees the table; printing never does.
3. **Sending twice is safe.** Every send carries a request id made on the phone. If the reply is lost and the phone
   sends again, the server sees the same id and returns the order it already made. This is what makes bad Wi-Fi safe.

## How one day goes

1. **Morning.** A manager or cashier opens a POS session and types the cash in the drawer.
2. **Service.** Waiters take orders, the kitchen cooks, cashiers take payment. Stock goes down by itself. Offers apply by themselves.
3. **Evening.** The manager (or cashier) counts the cash and closes the session. If the day-end stock check is on, the shelf is counted first.
4. **After closing.** ERPNext has a balanced set of books. The manager reads *Today's Sales* and *Profit*.

Every one of those steps has its own chapter. Chapter 3 is what to do once before the first day.
