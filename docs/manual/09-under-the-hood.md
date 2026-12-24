# 9. Under the hood

For the owner who wants to know how it is made, and for the next programmer. `AGENTS.MD` is a shorter map for
assistants. Everything here was checked against the code on 16 Dec 2026.

## 9.1 The stack

```
Browser (phone, tablet, PC)
   React apps: /pos (+ /kitchen), /trevo, /order            <- built with Vite, served as Frappe web pages
        |  HTTPS: /api/method/...  and  /api/resource/...
        |  WebSocket: Socket.IO (live updates)
Frappe web server  <--> Redis (cache, queues, realtime)  <--> MariaDB 11.4
   + ERPNext 16.55, HRMS, trevo, trevo_compliance
Workers (background jobs)   Scheduler (timed jobs)   Realtime server (Node, Socket.IO)
```

- **Frontends:** React 19, TypeScript, Vite 6, Tailwind 3, React Router 6. The POS uses Zustand for state.
- **Backend:** Python (Frappe 16). All business rules are on the server. The screens only ask and show.
- **Database:** MariaDB. Frappe owns the schema: a DocType is a table `tab<DocType name>`.
- **Languages in the POS:** English, French, Arabic. A Nepali translation does not exist yet (chapter 13).

## 9.2 The repository

```
trevo_rename/                   <- one git repository (the Frappe app "trevo" lives in ./trevo)
|-- trevo/                      <- the Frappe app (Python package)
|   |-- hooks.py                <- registers everything below with Frappe
|   |-- trevo_pos/api.py        <- main POS API: menus, rooms, payment modes, sessions, checklist, merge bills
|   |-- trevo/
|   |   |-- doctype/            <- the DocTypes (JSON + Python), 53 folders
|   |   |-- api/                <- one module per feature (see 9.5)
|   |   |-- hooks/              <- handlers for events on ERPNext documents (bill, session, item...)
|   |   |-- report_api/         <- the report queries (sales, customers, employees, IRD...)
|   |   |-- controllers/        <- sign-in redirects and the setup wizard hand-off
|   |   |-- utils/              <- Nepali (BS) dates
|   |   |-- custom/ print_format/ sidebar/ workspace/   <- Frappe customisations, the desk tile, and the print formats (Trevo Receipt, Estimate, KOT, Tax Invoice, Waiter slip, Merged bill)
|   |   `-- sample_menu.py, sample_photos.csv                  <- the sample restaurant
|   |-- patches/ patches.txt    <- one-time data fixes that run on migrate
|   |-- fixtures/               <- exported Custom Fields, roles, property setters
|   |-- install.py, uninstall.py, setup_customizations.py, role_permissions.py, permission.py
|   |-- www/                    <- tiny Python+HTML wrappers that serve each React app as a page
|   `-- public/                 <- static files; pos/, trevo/, order/ are BUILD OUTPUT (not in git)
|-- pos/                        <- React app: POS and kitchen screen   -> trevo/public/pos
|-- frontend/                   <- React app: manager app (/trevo)     -> trevo/public/trevo
|-- self-order/                 <- React app: guest page (/order)      -> trevo/public/order
|-- packages/core/              <- @trevo/core: Frappe client, auth/roles, storage, formatting, print transport
|-- packages/ui/                <- @trevo/ui: buttons, dialogs, theme, Tailwind preset (shared by all three apps)
|-- e2e/                        <- Playwright browser tests, test-copy scripts, random-click tester
|-- docs/                       <- this manual and the working documents
`-- package.json, yarn.lock     <- yarn workspaces for packages/* pos frontend self-order
```

**Never edit** `trevo/public/pos`, `trevo/public/trevo` or `trevo/public/order`. They are produced by `yarn build`.

## 9.3 The data (DocTypes)

**Trevo's own DocTypes**

| Group | DocTypes |
|---|---|
| Floor | `Trevo Restaurant`, `Trevo Room`, `Trevo Table`, `Trevo Table Reservation`, `Multiple Rooms`, `Menu for Room` |
| Menu | `Trevo Menu`, `Trevo Menu Item` (child), `Trevo Menu Course`, `POS Item Variants`, `Item Add On`, `Order Type Menu` |
| Order | `Trevo Order` (a single doc that holds the order logic), `Trevo Order Item` |
| Kitchen | `Trevo Production Unit`, `Trevo Production Item Groups`, `Trevo KOT`, `Trevo KOT Items`, `Trevo KOT Error Log`, `KDS Order Type`, `Trevo Workflow Settings` |
| Till | `Sub POS Closing`, `Sub POS Closing Payment`, `Sub POS Invoices`, `Trevo POS Checklist Log`, `Trevo Checklist Item`, `Trevo Checklist Log Item`, `Trevo Printer Settings`, `Trevo Merged POS Invoice Detail` |
| People | `Trevo User` (child of Branch: user, room), `Role Permitted` (child) |
| Money | `Trevo Fonepay Settings`, `Trevo Fonepay Payment`, `Trevo Fonepay Log`, `Trevo Day Expense` |
| Reports | `Trevo Report Settings` (day-end hour), `Trevo Report Access` |
| Guest ordering | `Trevo Self Ordering Profile`, `Trevo Ordering Device`, `Trevo Ordering Session`, `Trevo Service Request`, `Trevo Guest Order` |
| Setup | `Trevo Sample Record` (what the sample created, so it can be removed), `Aggregator Settings` |

**ERPNext documents Trevo adds fields to** (Custom Fields). They are made in four places and a fresh install gets the same set as a used site: `fixtures/custom_field.json` (loaded on migrate), `setup_customizations.py` (on install), and the `ensure_custom_fields` functions listed under `after_migrate` in `hooks.py`, each next to the feature that owns the field. Fields of the IRD and CBMS rules (Pragyapanpatra, HS code, CBMS status, print count) belong to the `trevo_compliance` app, not to Trevo:

| Document | Fields added (meaning) |
|---|---|
| `POS Invoice`, `Sales Invoice` | order type, waiter, cashier, number of guests, restaurant, branch, table, room, arrived time, total spend time, aggregator id, cancel reason, order number |
| `POS Invoice` only | printed flag, merged tables, split-from and split-group, comments, merged-bill details, client request id (the safe-retry id), return reason (IRD), offer clock |
| `POS Invoice Item`, `Sales Invoice Item` | course, comment (the dish note) |
| `POS Profile` | about 40 till settings (chapter 3, Step 6) |
| `POS Opening Entry` | restaurant, branch, room(s), last invoice numbers, sub-closing link |
| `Item Group` | *Served from the counter (no kitchen ticket)* |
| `Branch` | users, reservation settings, aggregator settings, invoice number prefixes, "create invoice without tax" |
| `Customer` | mobile number |
| `Item` | ingredient type (Bought / Made in kitchen) |
| `Stock Entry` | the reason (waste, staff meal, count) |
| `Price List` | the restaurant menu it belongs to |

## 9.4 Events: what runs when a document changes

Registered in `hooks.py` under `doc_events`. These are why a payment frees a table, takes stock, and makes a Sales Invoice
with no extra button.

| Document | Event | What runs |
|---|---|---|
| POS Invoice | before_insert | Set arrived time, check restaurant and branch |
| | before_validate | Stamp the offer clock (day and hour) so time-based offers can match |
| | validate | Reject an unapproved return; validate order fields; keep the item rules once an estimate was printed |
| | after_insert | Daily order number |
| | before_submit | Final checks; Fonepay confirmed enough money; kitchen steps done if strict; non-cash not over the bill |
| | on_submit | Free the table (when settled); make the Sales Invoice if timing is "right after payment"; queue the stock deduction |
| | on_cancel / on_trash | Cancel kitchen tickets, put stock back, cancel Fonepay QRs |
| Sales Invoice | before_insert, on_update | Copy restaurant fields from the POS Invoice; keep a payment row |
| Item | validate | Check menu item setup |
| POS Opening Entry | validate, before_save, before_insert | Cashier room, validation, last invoice numbers |
| POS Closing Entry | before_save, validate, on_submit, on_cancel | Add sub-cashier counts; closing validation |
| Trevo Menu Course | validate | Serving priority check |

Also: `extend_doctype_class` replaces ERPNext's *POS Closing Entry* and *POS Invoice* classes with Trevo's
(`TrevoPOSClosingEntry`, `TrevoPOSInvoice`, for the business day and closing rules). `after_migrate` makes sure the
refund, safe-retry, offer and kitchen-flow custom fields and the workflow exist.

**Scheduler (timed jobs)**

| When | Job |
|---|---|
| Every minute | `kotValidationThread` (make a ticket that is missing); `process_reservation_no_shows` |
| Every 10 minutes | `recheck_unfinished` (ask Fonepay again about QRs that are not final) |
| Hourly | `retry_pending` (retry stock deductions that failed) |
| Daily | Delete Fonepay logs older than 120 days; delete old workflow action records |

**Realtime (Socket.IO)** events: `kot_update_<branch>_<kitchen>` (kitchen screens), `trevo_kot_ready` (waiter notified),
`trevo_guest_order` (a guest order is waiting), `reload_ro` (refresh an order), `trevo_configure_progress` (setup wizard
progress).

## 9.5 The server modules (`trevo/trevo/api/`)

| Module | Job |
|---|---|
| `trevo_kot_generate`, `trevo_kot_display`, `trevo_kot_events`, `trevo_kot_notification`, `trevo_kot_reprint`, `trevo_kot_validation`, `trevo_kot_order_number` | Kitchen tickets: make, list, step, notify, reprint, safety net, numbering |
| `trevo_kitchen_flow`, `trevo_workflow` | Kitchen steps as a Frappe Workflow; the switches |
| `trevo_order_requests` | Safe retries: the request id on every send and "add items to a running order" |
| `trevo_payments` | Checks on how a bill is paid; the Payments settings; pay later; guest accounts |
| `trevo_fonepay` | Fonepay dynamic QR |
| `trevo_refunds` | Manager-PIN refunds and the cashier-session accounting |
| `trevo_invoicing`, `trevo_closing`, `trevo_business_day` | Sales Invoice timing, closing the till, the business day |
| `trevo_print`, `trevo_waiter_print` | Print rules, network printing, QZ signing, estimate vs bill |
| `trevo_tax`, `trevo_restaurant_details` | VAT mode; PAN and address |
| `trevo_offers`, `trevo_loyalty` | Offers (Pricing Rules, codes); guest points (Loyalty Program) |
| `trevo_stock`, `trevo_pnl`, `trevo_variants`, `trevo_menu_import`, `trevo_sample` | Ingredients and recipes; profit; dish variants; CSV import; sample restaurant |
| `trevo_counter_items` | Dishes that do not need the kitchen: the *served from the counter* item group switch, the Menu form switch, readiness helper |
| `trevo_menu`, `self_ordering`, `trevo_guest_orders` | Public menu and QR codes; guest-safe ordering; the waiter side of guest orders |
| `trevo_dashboard`, `dashboard`, `trevo_readiness`, `trevo_setup`, `trevo_staff`, `trevo_access` | Dashboards, readiness list, site shape, staff, report access |
| `table_reservation`, `reservation_scheduler` | Reservations and no-show job |
| `trevo_walkin`, `trevo_service_line`, `trevo_ird` | The shared walk-in guest, service lines, IRD schema |

`trevo_pos/api.py` is the POS's main API. `doctype/trevo_order/trevo_order.py` holds the order logic: sync an order, cancel,
merge and unmerge tables, split bill, transfer table or captain, release tables, `make_invoice` (the payment).

## 9.6 How the screens talk to the server

- Calls go to `/api/method/<dotted.path.to.function>` (a function marked `@frappe.whitelist`) or `/api/resource/<DocType>`
  (Frappe's generic list and read). `@trevo/core` wraps both as `call` and `db`.
- A function that changes data is `methods=["POST"]` where it was written for Trevo. Read-only ones are `GET`.
- The server derives **who** is calling from the session cookie and the **branch** with `getBranch()`. It never trusts a
  branch or user sent by the phone.

## 9.7 The security model, in short

1. **Roles and permissions.** Frappe checks DocType permissions (`role_permissions.py` sets them for the four roles).
   Trevo adds its own checks on top for rules DocTypes cannot express: ownership of an order, rooms, transfer rights,
   refund PIN, discount rights, report access.
2. **Branch scope.** Lists and reports are limited to the branches the user may see (Frappe *User Permissions* on Branch).
3. **Never trust the phone.** Prices come from the Item Price of the till's price list. Quantities must be more than
   zero. A guest's table comes from a signed token.
4. **Safe SQL.** Values go through placeholders. Complex filter values are type-checked.
5. **Guest endpoints** are the only `allow_guest` calls: public menu and the guest ordering API. Each is token-gated and
   rate-limited (chapter 7.6).
6. **Money-changing steps lock the row** (`for_update`) so two actions at the same instant cannot both win: pay, cancel,
   Fonepay mark-paid, accept guest order.
7. **Secrets** (Fonepay password and secret key, staff PIN, QR signing secret) are Frappe Password fields, encrypted with
   the site key. Logs have them removed.
8. **Rate limits:** refund PIN (5 tries, 5 minutes), tablet staff PIN, the public guest context call (60 per minute).
9. **The setup steps are owner-only.** Creating a user, a company or a branch through the setup calls needs
   System Manager or Trevo Admin; even then a setup user can only be a cashier, captain, kitchen or manager.
10. **Floor staff see only their own User record** (`trevo_security.py`: a list query condition and a permission check).
    The POS picks a captain through `trevo_staff.list_captains`, which returns names only. Managers and owners keep
    the standard rights because they manage staff.
11. **Browser protection headers** on every answer (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
    `Permissions-Policy`, and HSTS over https), added by an `after_request` hook; a header the web server sets is kept.
    A strict Content-Security-Policy is left out on purpose: Frappe's own pages use inline scripts.
12. **One line is at most 1,000 portions.** A typo like 1,000,000 never becomes a bill, a stock movement and a tax entry.
13. **Redirect guards.** The two places that send the browser to an address given by the server (the payment page and a
    dashboard shortcut) accept only `https://` or a path on this site.
14. **Guest endpoints are listed in a test** (`test_trevo_security`): adding one by accident fails the test.

## 9.8 Migrations and data fixes

- `bench migrate` creates and changes tables from the DocType JSON, runs the patches in `patches.txt`, and then
  `after_migrate` hooks.
- A **patch** is a Python module with `execute()`. It must be safe to run twice. Patches that only matter for the old URY
  upgrade (`trevo_remove_legacy_urypos`, `trevo_kot_series_rename`) stay in the list: a site that has not run them yet
  still needs them, and Frappe refuses to migrate if a listed patch file is missing.
- A DocType whose JSON files are deleted from the app is **deleted from the database on migrate**. Check before removing one.

## 9.9 Offline and installing on a phone

- Each app has a web manifest, icons and a **service worker** (`sw.js`), so it can be added to the home screen and opens
  with the last saved menu, tables and rooms.
- The waiter's **outbox** (`pos/src/lib/outbox.ts`) keeps unsent orders in the phone's local storage, with the request id.
  A network failure (no reply at all) queues; a real refusal from the server does not.
- The server's `custom_client_request_id` on POS Invoice (indexed, hidden) is what turns a second send into the same order.
- https is needed for installing and for offline use. `localhost` is allowed; a plain `http://192.168...` address is not.

## 9.10 Printing path

`trevo_print.py`: `check_paid_before_bill` (the rule), `mark_printed`, `network_printing` (server to printer IP and port),
`select_network_printer` (which printer for this bill), `qz_certificate` and `signature_promise` (QZ Tray signing).
The React side is `pos/src/lib/print.ts` and the print transport in `@trevo/core` (`packages/core/src/print/qz.ts`).

**QZ Tray signing.** QZ Tray wants a certificate and a signature on every print job. Both come from the server. The
private key stays in the site config (`qz_private_key`, the PEM text or a file name in the site's `private` folder) and
never reaches a browser. The certificate is `qz_cert` in the site config. The POS asks `qz_certificate` for the
certificate and `signature_promise` to sign each job. Only signed-in users with a till role (Administrator, System
Manager, Trevo Admin, Manager, Cashier or Captain) may ask for a signature. If `qz_cert` or `qz_private_key` is missing,
the print stops with a message that says so. The old Desk print scripts and the Desk page `websocket-print` are removed;
a patch deletes the page record from old sites.
