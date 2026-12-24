# 3. Setting up

You do this once, in this order. Each step says **what to do**, **what Trevo does with it**, and **what goes wrong if
you skip it**. The manager app helps you: **Settings → First-day guide** shows five steps and ticks them off, and
**Settings → Ready to open?** lists what is still missing. Both use the same checks (see "Checks before you open"
at the end of this chapter).

## Step 0. Install and first sign-in (technician)

The technician installs Trevo on the server (chapter 10 and `INSTALLATION.md`). The first user is a
`System Manager`. On first sign-in the **setup wizard** (`/trevo/setup-wizard/0`) asks:

| Question | Used for |
|---|---|
| Company name and abbreviation | The ERPNext Company. The abbreviation is added to account and warehouse names. |
| Language, country, time zone, currency | Date, number and money formats. Choose Nepal, Asia/Kathmandu, NPR. |
| Chart of accounts | The accounting tree. Keep the standard one if you are not sure. |
| Financial year begins on | ERPNext's fiscal year (Nepal: mid-July). |

The second screen (`setup-wizard/1`) builds a starting restaurant in four visible steps. It creates:

1. the **company** and its defaults;
2. one **branch** (name, PAN, bill number prefix), **rooms** and **tables**;
3. a **menu** (courses, dishes), the **ways to pay**, and the first **users**;
4. a **warehouse**, the **VAT template** (a rate and *included* or *added on top*), the **billing counter** (POS profile) and a **kitchen** (production unit).

Everything it makes can be changed later in the manager app. Use **Settings → Sample restaurant** if you only want to
look around first (below).

## Step 1. Your restaurant: PAN and address

Settings → **Restaurant & branches**.

- **PAN**: nine digits. It is saved on the ERPNext Company (`tax_id`) and printed on every bill.
- **Address**: saved as an ERPNext Address and printed on the bill.

*If you skip it:* bills print without a PAN, which the tax office registers need. Ready to open? shows it as a to-do.

## Step 2. Rooms and tables

Manager app → **Tables** (and Settings → **Rooms & floors**).

- A **room** is an area. A **table** has a name, a number of seats, a shape, and a place on the floor map.
- Tables belong to a room and a branch. The name is unique ("Nepal Street T5").
- The floor map (**Visual layout**) lets you drag tables where they really stand. The positions are saved on each table.
- A **take-away** table is a pretend table that holds counter orders.

What Trevo stores on a table: whether it is occupied, when its latest bill started, which tables it is merged with,
and (for guest QR) until when guests may order (chapter 7).

*If you skip it:* waiters have no table to open. (Take-away and delivery still work without tables.)

## Step 3. Menu: dishes, courses, kitchens

Manager app → **Menu**.

**Dishes** are ERPNext *Items*. A dish has a name, price, photo, food type (Veg, Non-Veg, Egg) and a course.
**Variants** (Momo → Chicken Momo, Veg Momo) let one dish card sell several versions; the parent is never sold itself.

**Courses** group dishes (Momo, Drinks). A course has:

- an **icon** (shown on the POS and the guest menu);
- a **serving priority** (starters before mains on a kitchen ticket);
- whether it is **shown on the kitchen screen**.

**The menu** (`Trevo Menu`) says which dishes are for sale, with price and course, for a restaurant, and optionally by
room or by order type (for example a cheaper take-away menu). The POS shows only the dishes of the active menu.

**Kitchens** (Settings → **Kitchens & printers**, `Trevo Production Unit`): each kitchen lists the *item groups*
it cooks and its printer. When an order is sent, each dish goes to the kitchen whose item group matches. A dish whose
group has no kitchen **never reaches any kitchen**. That is the most common first-day mistake.

**Many dishes at once**: Settings → **Import menu**. A CSV with *Dish, Course, Price, Food type*. Trevo shows each row
first (new, update, or not imported with the reason) and saves nothing until you tap Import.

**Switch off a dish** without deleting it: set *On the menu* off. Dishes already on bills can never be deleted.

**Dish photos.** A dish's picture is the *Image* of its Item. The POS shows it on the dish card and, on a tablet or
computer, next to each line of the order; a dish without one gets a coloured tile with its first letter. Use square
photos (600x600 is plenty). The 25 photos of the Nepal Street menu came from free photo sites and need their credit
kept: `docs/PHOTO_CREDITS.md`. `e2e/photos/set_dish_photos.py` puts a folder of photos on the dishes (never replacing
one a dish already has).

*If you skip it:* an empty POS.

## Step 4. Stock and recipes (optional but needed for Profit)

Manager app → **Stock & recipes**. Add **ingredients** (in grams, ml or pieces), enter opening stock, then give each
dish a **recipe** ("5 momo = flour 100 g + meat 150 g"). Chapter 6 explains how the numbers flow.

*If you skip it:* sales still work. Stock never moves, and Profit counts no food cost, so it looks too good.

## Step 5. People

Settings → **Staff**. Add one manager, at least one cashier, at least one waiter and one kitchen user. Chapter 2 has
the rules. Set a **refund PIN** for managers who approve refunds.

## Step 6. The billing counter (POS profile)

Settings → **Billing counters**. This is where the till's rules live. The main switches:

| Setting | What it does |
|---|---|
| Branch, restaurant | Ties the till to one restaurant |
| Payments | The ways to pay that this till accepts |
| **Enable discount** | Lets managers and cashiers give a percentage discount |
| **Require daily POS closing** | If a session from before today's business day is still open, new orders are blocked until it is closed |
| **Create Sales Invoice: right after payment / at day close** | When ERPNext makes the accounting bill (chapter 5) |
| **Multiple cashier**, **main cashier** | Several cashiers each count their own cash; the main one closes |
| **Role allowed for billing** | Who may see and bill every order |
| **Role permitted for captain transfer** | Who may move a table or hand an order to another waiter |
| **Role restricted for table order** | Roles that may not open a table to take an order (the table cards turn grey for them) |
| **Allow cashier to edit and remove table order items** | When this is off, once an estimate has been printed nobody can remove or lower dishes on that order |
| **Table attention time** | Minutes after which a table turns "needs attention" |
| **Show limited paid invoices** | How many paid bills the Orders list shows |
| **Show item image in POS** | Photos on the dish cards |
| **Reset order number daily**, **KOT naming series** | Numbering of kitchen tickets |
| **KOT alert / sound / warning time / notify KOT delay** | Late-order warnings and who is told |
| **Print: QZ print, QZ host, printer settings** | How slips are printed (chapter 6) |
| **Checklist items** | Questions asked when opening and closing a session |

*If you skip it:* the POS cannot open a session at all.

## Step 7. Money: VAT, ways to pay, day end

- Settings → **Tax (VAT)**: *Off*, *Included in prices* (Rs 180 is the final price and contains Rs 20.71 VAT) or *Added
  on top*. The rate is 13% in Nepal. Changes apply to **new** orders only; bills already made keep their tax.
- Settings → **Payments**: switch on what you accept (Cash, Fonepay, eSewa, Khalti, card, bank transfer, pay later).
  Each method gets its own account so the day count shows how much came in each way. Fonepay needs bank details (chapter 5).
- Settings → **Day end**: the hour your business day ends (0 to 6). Choose 3 if you close at 3 am.
- ERPNext must have a **fiscal year** that includes today. Without it no bill can be made, and Ready to open? says so.

## Step 8. Printers

Settings → **Kitchens & printers** and the billing counter. Three ways exist, and you can mix them:

| Way | How | Good for |
|---|---|---|
| **Network printer** | The server sends the job straight to the printer's IP and port | Kitchen and bill printers on the Wi-Fi |
| **QZ Tray** | A small program on the computer; the browser sends it signed print jobs | A bill printer on the cashier's computer |
| **Browser print** | The normal print dialog | Anything, as a backup |

QZ Tray needs two entries in the site config, set once by whoever runs the server: `qz_cert` (the certificate) and
`qz_private_key` (the private key). They stay on the server. The POS asks the server to sign each print job. See 9.10.

Run the printer checks in `docs/GO_LIVE_CHECKLIST.md` section D with a real printer. Tests cannot do that.

## Step 9. Try it with a sample restaurant (optional)

Settings → **Sample restaurant** → **Add sample restaurant**: 42 Nepali dishes, 6 tables and a recipe for every dish.
**Add sample photos** adds real photos (credits are on the same page). Prices and opening stock are guesses. When you
are ready, **Remove sample**: dishes already used on bills are hidden, not deleted, and sample stock entries are cancelled.

Never leave the sample in a real restaurant: the prices are not yours.

## Step 10. Install the apps on phones

Settings → **Install the app** shows the Install button, or the exact steps for iPhone and Mac, and a QR code for
each app (waiter, kitchen, manager). It needs https (chapter 10).

## Checks before you open

Settings → **Ready to open?** reads the site and lists, in five groups:

| Group | Checks |
|---|---|
| Your restaurant | A restaurant exists; the PAN is nine digits; VAT is on (or says it is off); there are tables; there is at least one kitchen |
| Menu and stock | The sample dishes are removed; no dish has a price of 0; at least 80% of dishes have a recipe |
| People | At least one enabled manager, cashier, waiter and kitchen user |
| Money and the day | Fonepay (on or off, for information); the day-end hour (information); today is inside an ERPNext fiscal year, or no bill can be made |
| The server | A backup made in the last 2 days; the address is https (phones need it); background jobs are running |

Each line is **ok**, **to do** (fix before you open) or **info** (good to know, never blocks). A to-do line has a
**Fix** button that opens the page that solves it. It only reads: it never changes anything.

After that, do the real-world checks in `docs/GO_LIVE_CHECKLIST.md`: a real printer, a real phone, one full order in cash.
Do the first day **with cash only**.
