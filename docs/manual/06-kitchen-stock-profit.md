# 6. Kitchen, stock and profit

## 6.1 Kitchens (production units)

A **kitchen** is a `Trevo Production Unit`: a name, a branch, the **item groups** it cooks, its printer, and a
*Disabled* switch. A bar is a kitchen that cooks the "Drinks" item group.

**Routing rule:** when an order is sent, each new dish goes to the kitchen that lists the dish's item group. Two kitchens
means two tickets for one order. A dish whose item group is marked **served from the counter** (cakes, cookies, bottles) is never
sent to a kitchen, and that is fine (chapter 14.3). A dish whose group is in no kitchen and not marked counter makes no ticket and
shows an orange note: it is a forgotten setting, and *Ready to open?* lists it. The Dashboard shows *KOT generation issue(s)* when a
ticket could not be made, and the error is saved in **Trevo KOT Error Log**.

## 6.2 The kitchen ticket (KOT)

A **Trevo KOT** is one slip for one kitchen. It has: the table (or take-away), order number, order type, waiter, items
with quantities and notes, a type, the time, and a **workflow state** (the kitchen step, 6.3).

Ticket types:

| Type | When |
|---|---|
| **New Order** | First dishes of an order |
| **Order Modified** | More dishes added to a running order. It carries only the new dishes. |
| **Cancelled** | The whole order was cancelled. The kitchen sees it so they stop cooking. |
| **Partially cancelled** | Some dishes were removed from a running order |
| **Duplicate** | A reprint of a ticket |

**How added dishes are found.** The server compares the order's dishes now against what earlier tickets already
sent (a "diff"), so the new ticket carries only the difference, and a removed dish goes to the kitchen as a cancelled
line. Each line keeps its own note (the *comments* field of the dish row).

**The safety net.** A background job runs **every minute**. It looks for draft orders created between 5 and 1 minutes ago
that have **no ticket** (for example because a worker was briefly down) and makes the ticket. If a ticket still fails
(the kitchen has no printer, or a setup error) the error is saved and the POS is warned.

**Reprint.** When the counter has *Enable KOT reprint* on, staff can reprint a ticket (it is saved as type *Duplicate*).

**Late orders.** The kitchen screen colours a ticket by its age: normal, amber at half the alert time, and a red pulse
once it is late. Each counter also has *KOT warning time* and *Notify KOT delay*; a delay notice can be sent to the
recipients listed on the counter.

## 6.3 Kitchen steps (Settings → Kitchen to table)

How food moves from the kitchen to the guest. Trevo writes the steps as a **Frappe Workflow** called *Trevo Kitchen Flow* on
the ticket, so Frappe itself checks who may take each step, and every change is saved with who and when.

| Kind of place | Steps |
|---|---|
| **Counter or cafe** | Ordered → Ready |
| **Restaurant** | Ordered → Cooking → Ready → Served |
| **Hotel or fine dining** | Ordered → Cooking → Quality check → Ready → Served. Only the head chef or a manager passes the check. The bill is paid only after Served, and the day-end stock check is on. |
| **Takeaway and delivery** | Ordered → Cooking → Packed → Ready |

Rules the steps keep:

- The first step is always **Ordered**; the last kitchen step is **Ready**. Ready is what the Ready button always did: the
  ticket leaves the board and the waiter is told.
- **Served** exists only when the waiter confirms the food reached the table.
- You can rename steps, add up to five, remove one, and say who takes each (kitchen, or only a manager / head chef).
- Switches that stay: *Notify the waiter when ready*, *Track delivery to the table* and *Serve before payment* (when on,
  a bill cannot be paid until its tickets are Served).
- A **System Manager** can open the same workflow in Frappe's Workflow builder.

Realtime: the ticket change is broadcast on a per-kitchen channel (`kot_update_<branch>_<kitchen>`), so screens update
without refreshing. The waiter is told on the event `trevo_kot_ready`.

## 6.4 Printing

Three ways to print a slip. The counter (billing counter) chooses.

| Slip | Where it prints |
|---|---|
| **Kitchen ticket** | The kitchen's printer, when *KOT print* is on. *Block takeaway KOT* stops tickets for take-away orders. |
| **Waiter slip** | An optional slip for the waiter when the order is sent (*Waiter print*) |
| **Estimate and bill** | The billing printer. The estimate uses the *Trevo Estimate* format, the bill the *Trevo Receipt* format (a merged bill has its own). The bill is an 80 mm slip: name and PAN, bill type, bill number, date and Miti, the dishes, then Gross, Discount, Taxable, VAT, Net, how it was paid, the amount in words. *Copy of original* is not on our slips: the `trevo_compliance` app counts the prints and words the reprints of the Sales Invoice (its *IRD Sales Invoice* format). |

Ways to reach a printer: **network printer** (the server sends the job to its IP and port), **QZ Tray** (a program on the
cashier's computer, with signed print jobs; the QZ host is set per counter), or the **browser** print dialog as a
backup. The server records that a bill was printed (`invoice_printed`), counts the copies, and refuses a bill print
before payment. If a printer is off, you get a clear message and the **order is not lost**.

### The top of every printed bill follows the data

The estimate, the bill (receipt), the merged bill and the day's tax invoice all take their top lines from one place
(`trevo_receipt_header`, `trevo/trevo/api/trevo_receipt_header.py`). Nothing is typed into a print format:

| Line | Comes from |
|---|---|
| Big name | the branch's restaurant (Settings → Branches), found from the bill's restaurant, or its branch, or its POS Profile; the company name when the bill has none |
| Small name under it | the company name, only when it is not the same as the big name |
| Address and phone | that branch's own address (Restaurant details → Address); if it has none, the address on the bill (the company's) |
| PAN | the company's PAN, else the tax-office (CBMS) seller PAN: the one PAN rule of chapter 5 |

So: a take-away bill at Cafe Patan prints "Cafe Patan" and Cafe Patan's address, a table bill at Lakeside prints Lakeside's;
change a name, an address or the PAN and the next bill shows it. Proof: `test_trevo_receipt_header` (8 tests, real rendered bills).

## 6.5 Ingredients and recipes

Trevo uses ERPNext's own stock so the books stay right.

| Thing | Is really |
|---|---|
| **Ingredient** | An ERPNext stock *Item* of type "Bought", kept in **Gram, Millilitre or Piece**. Screens show kg and litre. |
| **Made in the kitchen** (achar, dough) | A non-stock Item with its own recipe. Selling a dish takes the raw ingredients behind it. |
| **Recipe** | The dish's default **BOM**. Editing it makes a new BOM, so old ones stay as history. |
| **Buying** | A **Purchase Invoice** that updates stock |
| **Waste, staff meals, counts** | A **Stock Entry** with a reason |

*Why grams and not kilograms:* ERPNext rounds stock to the site's precision (often 2 decimals), which would lose anything
under 10 g when stock is in kg.

**What a paid bill does to stock.** When a bill is paid, one background job makes a single **Material Issue** with all
ingredients of the dishes sold, posted to *cost of goods sold*. Rules:

- Stock **may go below zero**. A missing ingredient never blocks a sale.
- A failed deduction is **retried every hour for 7 days**. The Dashboard and Stock page show *bills could not update
  stock*, with a **Retry** button.
- A **cancelled** unpaid bill puts its ingredients back. A **refund** does not (the food was cooked).
- Stock lives in the **warehouse** of the branch's billing counter.
- Free plates from offers count as sold.

**Stock screens** (manager app → Stock & recipes):

| Tab | What it does |
|---|---|
| **Ingredients** | Stock now, value, low-level warnings, add or hide an ingredient, opening stock |
| **Add purchase** | Record what you bought: quantity and price **before VAT** |
| **Recipes** | Every dish with its food cost; edit a recipe |
| **Waste** | Wasted, eaten by staff, or used for something else |
| **Count** | Set stock to what is really on the shelf |
| **Movements** | History; **undo** a purchase, count or waste made by mistake |
| **Running low** | What to buy |
| **Usage** | Per ingredient: *start + bought - sold - wasted ± counted = end* |

**Day-end count** (when switched on in Kitchen to table, or by the hotel template): before closing, count the shelf.
Trevo compares with what should be there (what you had + bought - what the recipes used). The difference is what
went missing. The session close runs this step first.

## 6.6 Profit

Reports → **Profit** (financial access):

```
sales (without VAT)
- food used          (from recipes of the dishes sold)
- food wasted        (waste entries, staff meals, counts that came up short)
- costs you add      (salary, rent, electricity and gas, other)
= profit
```

If it looks too good: recipes are missing (so food used is 0), ingredient prices are wrong, or you did not add the day's
costs. Chapter 12 lists these.

The profit report reads the dishes' default BOMs and the Day Expense records, and can be filtered by branch.
