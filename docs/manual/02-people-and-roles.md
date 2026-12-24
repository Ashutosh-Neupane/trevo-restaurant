# 2. People and roles

Everybody who signs in to Trevo is a **user**. What a user can see and do comes from their **role**. Trevo adds four
roles to the ones Frappe and ERPNext already have.

## The four roles

| Role (on screen) | Role name inside | Works on | In plain words |
|---|---|---|---|
| **Manager** | `Trevo Manager` | Manager app, POS, Kitchen | Sets things up, sees reports, may discount, cancel, close the till, approve refunds, change staff |
| **Cashier** | `Trevo Cashier` | POS | Opens and closes the till, takes payment, prints bills, may discount |
| **Waiter** | `Trevo Captain` | POS on a phone | Takes orders for their tables, sends to the kitchen, adds dishes later. The code calls a waiter a *Captain*. |
| **Kitchen** | `Trevo Kitchen` | Kitchen screen only | Sees tickets, taps Ready. Nothing else. A kitchen user never gets the POS. |

Two more names appear in the code. You will not give them to staff:

| Role | Meaning |
|---|---|
| `Trevo Admin` | The owner. Like a manager, plus every report, plus protected settings. |
| `System Manager` | The technician. Full power over the server. The first user made at install has it. |

`Self Ordering Manager` also exists. It only lets someone edit the guest-ordering profile in Desk. The manager app
uses `Trevo Manager` for that.

When a person signs in, Trevo sends them to the right place. A kitchen user lands on the kitchen screen. Everyone
else who works at the counter lands on the POS. The manager app (`/trevo`) opens for managers and owners.

## The owner and the manager app

The manager app (`/trevo`) opens for **Trevo Manager, Trevo Admin and System Manager** (and Administrator). The owner
does not need to be a manager of any branch to use it; a cashier, waiter or cook who opens it is told *Access Denied*.
A manager limited to one branch is shown only that branch (branch list, reports, stock) and only that branch's books in
ERPNext. A cashier, waiter or cook can read only their own User record.

## What each role can do

| Action | Waiter | Cashier | Manager | Owner |
|---|:-:|:-:|:-:|:-:|
| Take an order, add dishes, add notes | yes (own tables) | yes | yes | yes |
| See other waiters' orders | no | yes (billing roles) | yes | yes |
| Transfer a table or hand over to another waiter | only if the till lists their role | only if listed | only if listed | yes |
| Print an estimate | yes | yes | yes | yes |
| Take payment, print the bill | no | yes | yes | yes |
| Give a discount | no | yes | yes | yes |
| Cancel an unpaid order (needs a reason) | no (asks a cashier or manager) | yes | yes | yes |
| Refund a paid bill | asks a manager | asks a manager | approves with PIN | yes |
| Open / close the till | no | yes | yes | yes |
| Close a session someone else opened | no | no | yes | yes |
| Add staff, change roles | no | no | yes (own branch) | yes |
| Menu, tables, stock, offers, settings | no | no | yes | yes |
| Sales reports | no | no | while **Report access** allows it | always |
| Financial reports (Profit, IRD / VAT) | no | no | while **Report access** allows it | always |
| Let guests order at a table, accept guest orders | yes | yes | yes | yes |
| Change the guest-ordering rules | no | no | yes | yes |

Four notes that explain the table:

1. **Every rule is checked on the server.** The screens hide buttons you cannot use, but hiding is only for comfort.
   If someone tries a call directly, the server still says no.
2. **"Own tables".** A waiter normally sees and changes only the orders where they are the waiter, and only in the
   rooms they are assigned to. People with an *elevated* role (the till's *Role Permitted For Captain Transfer*) or a
   *billing* role (*Role Allowed For Billing*) see all orders.
3. **Cancel** needs the cancel right on the bill. Waiters do not have it by design: a cancelled order is money that
   disappears, so a cashier or manager does it, and the reason (at most 140 characters) is saved on the bill. A
   manager of several branches may cancel in each of them; nobody may cancel an order of a branch they do not work
   in. The kitchen is told, the table is freed and the ingredients go back. See 5.8a for Fonepay.
4. **Discount** is allowed only when the till has **Enable Discount** switched on *and* the person is a manager or
   cashier. The server also refuses anything above 100%.

## Branches, rooms and who belongs where

Staff belong to a **branch** (a location). On a branch they can also be tied to one **room**, so a waiter only sees the
tables of their own room. This list is the **Trevo User** table inside the Branch record, and the **Staff** page of the
manager app edits it for you.

- A manager of one branch cannot change staff of another branch.
- If a site has only one branch, branch pickers are hidden everywhere. They appear only when there is more than one.
- Frappe's *User Permissions* on `Branch` limit a user to certain branches. Trevo respects them everywhere: lists,
  reports, guest orders.

## Staff screen rules

Settings → **Staff**:

- Add a person with an email, name, role and a password of at least 8 characters.
- A manager cannot make themselves a non-manager or disable themselves (so a branch is never left without one).
- Only the four restaurant roles can be given here. `System Manager` and `Trevo Admin` can never be set from this screen.
- A manager can also set a **refund PIN** (4 to 6 digits) for themselves. It is stored encrypted.

## The till: who may open and close

A **POS session** belongs to the person who opened it. Only that person, a manager, an owner or the Administrator can
close it. With **Multiple cashier** switched on for a billing counter, one *main cashier* closes the session, and the
other cashiers' counts are added to the closing.

If yesterday's session is still open, the POS shows **Close old session** and does not allow new orders until it is
closed. ERPNext itself blocks orders while a session from an earlier day is open.

## Refund PIN, in detail

- A refund is a *credit note* against the paid bill, allowed for **7 days** after the bill date.
- A manager of the same branch types their PIN on the cashier's screen. Five wrong tries lock that manager's PIN for
  five minutes.
- You cannot return more than was sold. The screen shows *Only N can be returned* before it asks for a PIN.
- Money is returned in cash or by the original method. A Fonepay payment must be refunded in the Fonepay merchant
  portal by hand. Trevo warns you and cannot do it for you.

## Report access

Settings → **Report access** has two switches: *Managers see sales reports* and *Managers see financial reports*
(Profit and the IRD / VAT registers). Both start **on**. Only an owner can change them, and owners always see every
report. Switch financial off if you do not want managers to see profit.
