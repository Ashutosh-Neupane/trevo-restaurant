"""A year of believable sales on the demo copy (trevo-demo.localhost), so every report has numbers.

Never on a real site: it refuses any other site. Bills go through ERPNext itself (POS Invoice → its own
Sales Invoice on the same date), so the IRD registers, VAT summary, customer and staff reports all read
real documents. Run after `sh e2e/make_copy.sh demo`:

docker exec -i -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore - < e2e/demo_year.py

Safe to run again: days that already have bills are skipped. Run it again on a later day to fill the days
since, and to make "today" look busy (paid bills so far and a few tables still eating).
"""

import random
from datetime import date, datetime, time, timedelta
from unittest.mock import patch

import frappe
from frappe.utils import add_days, flt, getdate, today

import os

SITE = os.environ.get("SITE", "trevo-demo.localhost")  # or the throwaway trevo-e2e copy (training videos)
frappe.init(site=SITE)
frappe.connect()
assert frappe.conf.db_name in ("_trevo_demo", "_trevo_e2e"), "demo or throwaway copy only"
frappe.set_user("Administrator")
frappe.flags.mute_emails = True
frappe.db.set_single_value("CBMS Setting", "base_url", "http://127.0.0.1:9")  # never reach the tax office

rng = random.Random(2082)

# VAT 13% added on top, set the way a manager does in Settings → Tax, unless the copy already has VAT on.
from trevo.trevo.api.trevo_tax import get_tax_settings, resolve_tax_template, save_tax_settings

if get_tax_settings()["mode"] == "off":
	save_tax_settings("added", 13)
PROFILE = frappe.get_doc("POS Profile", "Nepal Street")
COMPANY, BRANCH = PROFILE.company, PROFILE.branch
RESTAURANT = frappe.db.get_value("Trevo Restaurant", {"branch": BRANCH}, "name")
MENU = frappe.db.sql(
	"""SELECT mi.item, mi.rate, mi.course FROM `tabTrevo Menu Item` mi
	JOIN `tabTrevo Restaurant` r ON r.active_menu = mi.parent WHERE r.branch = %s""",
	BRANCH,
	as_dict=True,
)
TABLES = frappe.get_all("Trevo Table", filters={"branch": BRANCH, "is_take_away": 0}, pluck="name") or [None]
WALK_IN = PROFILE.customer or "Walk-in Customer"
VAT = resolve_tax_template(RESTAURANT)

# ------------------------------------------------------------------ setup: fiscal year, staff, guests


def fiscal_years():
	start = date(2024, 7, 16)
	while start <= getdate(today()):
		end = date(start.year + 1, 7, 15)
		name = f"{start.year}-{start.year + 1}"
		if not frappe.db.exists("Fiscal Year", {"year_start_date": start}):
			fy = frappe.get_doc({"doctype": "Fiscal Year", "year": name, "year_start_date": start, "year_end_date": end})
			fy.append("companies", {"company": COMPANY})
			fy.insert(ignore_permissions=True)
		start = date(start.year + 1, 7, 16)


STAFF = [
	("sita.thapa@demo.trevo", "Sita", "Thapa", "Trevo Captain"),
	("ram.shrestha@demo.trevo", "Ram", "Shrestha", "Trevo Captain"),
	("gita.gurung@demo.trevo", "Gita", "Gurung", "Trevo Captain"),
	("hari.karki@demo.trevo", "Hari", "Karki", "Trevo Captain"),
	("anita.rai@demo.trevo", "Anita", "Rai", "Trevo Cashier"),
	("bikash.tamang@demo.trevo", "Bikash", "Tamang", "Trevo Cashier"),
]


def staff():
	profile = frappe.get_doc("POS Profile", PROFILE.name)
	branch = frappe.get_doc("Branch", BRANCH)
	for email, first, last, role in STAFF:
		if not frappe.db.exists("User", email):
			frappe.get_doc(
				{"doctype": "User", "email": email, "first_name": first, "last_name": last, "send_welcome_email": 0,
				 "user_type": "System User", "roles": [{"role": role}]}
			).insert(ignore_permissions=True)
		if email not in [u.user for u in profile.applicable_for_users]:
			profile.append("applicable_for_users", {"user": email})
		if email not in [u.user for u in branch.get("user", [])]:
			branch.append("user", {"user": email})
	profile.save(ignore_permissions=True)
	branch.save(ignore_permissions=True)
	return [s[0] for s in STAFF if s[3] == "Trevo Captain"], [s[0] for s in STAFF if s[3] == "Trevo Cashier"]


FIRST = "Aarav Aayush Anil Bibek Bishal Deepak Dipesh Kiran Manish Nabin Prakash Rajan Roshan Sagar Sandip Sujan Suman Sunil Ashok Nirajan".split()
FIRST += "Aasha Anju Bina Deepa Kabita Laxmi Manisha Nisha Pooja Prabha Rachana Sabina Samjhana Sarita Shanti Srijana Sunita Usha Rekha Puja".split()
LAST = "Adhikari Basnet Bhandari Bhattarai Chhetri Dahal Ghimire Gurung KC Khadka Koirala Lama Magar Maharjan Neupane Pandey Poudel Rai Sharma Shrestha Tamang Thapa".split()


def guests(count=80):
	out = []
	for i in range(count):
		name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
		mobile = f"98{rng.randint(40000000, 69999999)}"
		existing = frappe.db.get_value("Customer", {"mobile_no": mobile}) or frappe.db.get_value("Customer", {"customer_name": name})
		if existing:
			out.append(existing)
			continue
		c = frappe.get_doc(
			{"doctype": "Customer", "customer_name": name, "customer_type": "Individual", "mobile_no": mobile,
			 "customer_group": frappe.db.get_value("Customer Group", {"is_group": 0}),
			 "territory": frappe.db.get_value("Territory", {"is_group": 0})}
		).insert(ignore_permissions=True)
		out.append(c.name)
	# a few regulars come far more often than the rest
	weights = [12 if i < 8 else 3 if i < 30 else 1 for i in range(len(out))]
	return out, weights


# ------------------------------------------------------------------ one day of bills

FESTIVAL = [(date(2026, 10, 10), date(2026, 11, 12)), (date(2025, 12, 20), date(2026, 1, 2))]  # Dashain–Tihar, year end


def bills_on(day):
	n = 9 if day.weekday() < 4 else 14  # Fri/Sat/Sun busier (Saturday is the holiday)
	if day.weekday() == 5:
		n = 18
	if any(a <= day <= b for a, b in FESTIVAL):
		n = int(n * 1.5)
	return max(3, int(rng.gauss(n, n * 0.25)))


def bill_time():
	slot = rng.choices([(7, 10), (11, 14), (14, 17), (18, 21)], weights=[2, 5, 2, 5])[0]
	return time(rng.randint(slot[0], slot[1] - 1), rng.randint(0, 59), rng.randint(0, 59))


def basket():
	courses = {}
	for m in MENU:
		courses.setdefault(m.course, []).append(m)
	lines = {}
	mains = [c for c in courses if c not in ("Drinks", "Desserts")]
	for _ in range(rng.choices([1, 2, 3, 4], weights=[4, 4, 2, 1])[0]):
		m = rng.choice(courses[rng.choice(mains)])
		lines[m.item] = lines.get(m.item, 0) + rng.choices([1, 2, 3], weights=[6, 3, 1])[0]
	if "Drinks" in courses and rng.random() < 0.7:
		m = rng.choice(courses["Drinks"])
		lines[m.item] = lines.get(m.item, 0) + rng.randint(1, 3)
	if "Desserts" in courses and rng.random() < 0.2:
		m = rng.choice(courses["Desserts"])
		lines[m.item] = lines.get(m.item, 0) + 1
	rate = {m.item: m.rate for m in MENU}
	return [{"item_code": i, "qty": q, "rate": rate[i]} for i, q in lines.items()]


def make_bill(day, waiters, cashiers, people, weights):
	order_type = rng.choices(["Dine In", "Take Away", "Delivery", "Phone In"], weights=[70, 18, 8, 4])[0]
	named = rng.random() < (0.45 if order_type == "Dine In" else 0.7)
	customer = rng.choices(people, weights=weights)[0] if named else WALK_IN
	at = bill_time()
	cashier = rng.choice(cashiers)
	inv = frappe.new_doc("POS Invoice")
	inv.update(
		{
			"company": COMPANY, "pos_profile": PROFILE.name, "is_pos": 1, "customer": customer, "branch": BRANCH,
			"restaurant": RESTAURANT, "order_type": order_type, "waiter": rng.choice(waiters), "cashier": cashier,
			"owner": cashier, "no_of_pax": rng.randint(1, 6) if order_type == "Dine In" else 1,
			"set_posting_time": 1, "posting_date": day, "posting_time": at,
		}
	)
	for line in basket():
		inv.append("items", line)
	inv.set_missing_values()
	for row in inv.items:  # set_missing_values brings the list price; keep the menu price
		row.price_list_rate = row.rate
	if VAT:  # the till puts the restaurant's VAT on every order (trevo_tax.resolve_tax_template)
		from erpnext.controllers.accounts_controller import get_taxes_and_charges

		inv.taxes_and_charges = VAT
		inv.set("taxes", get_taxes_and_charges("Sales Taxes and Charges Template", VAT))
	if rng.random() < 0.06:
		inv.additional_discount_percentage = rng.choice([5, 10])
	inv.calculate_taxes_and_totals()
	inv.set("payments", [])
	inv.append("payments", {"mode_of_payment": "Cash", "amount": flt(inv.rounded_total or inv.grand_total), "default": 1})
	inv.calculate_taxes_and_totals()
	inv.flags.ignore_permissions = True
	inv.insert()
	inv.submit()
	stamp = datetime.combine(day, at)
	# the table is set only now: the till's "one open bill per table" check is about today's tables
	table = rng.choice(TABLES) if order_type == "Dine In" else None
	frappe.db.set_value("POS Invoice", inv.name, {"creation": stamp, "modified": stamp, "restaurant_table": table}, update_modified=False)
	return inv


def to_sales_invoice(pos_invoice):
	from erpnext.accounts.doctype.pos_invoice_merge_log.pos_invoice_merge_log import consolidate_pos_invoices

	from trevo.trevo.api.trevo_invoicing import _merge_row

	consolidate_pos_invoices(pos_invoices=[_merge_row(pos_invoice)])
	return frappe.db.get_value("POS Invoice", pos_invoice, "consolidated_invoice")


REASONS = ["Wrong dish served", "Guest complained about taste", "Charged twice by mistake", "Dish was cold"]


def refund(pos_invoice, day):
	"""The till's own refund (a POS Invoice return), late the same day, then its credit note."""
	from trevo.trevo.api.trevo_refunds import _build_return_doc

	source = frappe.get_doc("POS Invoice", pos_invoice)
	first = source.items[0]
	rd = _build_return_doc(source, {first.name: 1}, PROFILE, frappe._dict(name=None), rng.choice(REASONS), "cash", "Administrator")
	rd.set_posting_time = 1
	rd.posting_date, rd.posting_time = day, "23:30:00"
	frappe.flags.trevo_refund_authorized = True
	try:
		rd.insert(ignore_permissions=True)
		rd.submit()
	finally:
		frappe.flags.trevo_refund_authorized = False
	to_sales_invoice(rd.name)


def cancel(pos_invoice):
	"""Undo the merge (ERPNext cancels the Sales Invoice with it), then cancel the bill."""
	for log in frappe.get_all("POS Invoice Reference", filters={"pos_invoice": pos_invoice, "parenttype": "POS Invoice Merge Log"}, pluck="parent"):
		doc = frappe.get_doc("POS Invoice Merge Log", log)
		if doc.docstatus == 1:
			doc.flags.ignore_permissions = True
			doc.cancel()
	bill = frappe.get_doc("POS Invoice", pos_invoice)
	bill.flags.ignore_permissions = True
	bill.cancel()


def extras(start, days):
	"""Now and then a guest is refunded, and rarely a bill is cancelled. Once only."""
	if frappe.db.exists("POS Invoice", {"is_return": 1, "docstatus": 1, "branch": BRANCH}):
		return
	pick = random.Random(7)
	done = {"refund": 0, "cancel": 0}
	for i in range(days):
		day = getdate(add_days(start, i))
		bills = frappe.get_all("POS Invoice", filters={"posting_date": day, "docstatus": 1, "is_return": 0, "branch": BRANCH}, pluck="name")
		for chance, step, args in ((0.15, refund, (pick.choice(bills) if bills else None, day)), (0.04, cancel, (bills[-1] if bills else None,))):
			if args[0] and pick.random() < chance:
				try:
					frappe.db.savepoint("extra")
					step(*args)
					done[step.__name__] += 1
				except Exception as e:
					frappe.db.rollback(save_point="extra")
					print(day, step.__name__, "skipped:", str(e)[:200], flush=True)
		frappe.db.commit()
	print("extras:", done, flush=True)


# (kind, what they sell, charges 13% VAT). Fresh vegetables and meat are VAT-free in Nepal; a wholesale shop
# and a dairy selling butter and paneer charge VAT, so the VAT return has input VAT to claim.
SUPPLIERS = {
	"Kalimati Vegetable Traders": ("Vegetables", ["Onion", "Tomato", "Potato", "Cabbage", "Garlic", "Ginger", "Green Chilli", "Coriander", "Lemon"], False),
	"Himalayan Meat House": ("Meat", ["Chicken", "Buff", "Mutton", "Eggs"], False),
	"DDC Dairy Depot": ("Dairy", ["Milk", "Curd", "Paneer", "Butter"], True),
	"Bhatbhateni Wholesale": ("Grocery", ["Rice", "Flour", "Lentils", "Cooking Oil", "Sugar", "Tea Leaves", "Salt", "Momo Masala"], True),
}


def purchase_vat_template():
	"""The company's purchase VAT (13% on top), the one ERPNext made with the company."""
	return frappe.db.get_value(
		"Purchase Taxes and Charges Template", {"company": COMPANY, "disabled": 0}, "name", order_by="is_default desc"
	)


def purchases(start, days):
	"""Weekly supplier bills, so purchase reports and the VAT return have numbers too. Safe to run again:
	a supplier that already has bills is skipped, and bills of a VAT supplier made without VAT are remade."""
	from erpnext.controllers.accounts_controller import get_taxes_and_charges
	from trevo.trevo.sample_menu import INGREDIENTS

	price = {name: p for name, (_unit, p, _open) in INGREDIENTS.items()}
	codes = {frappe.db.get_value("Item", {"item_name": n}) or n: p for n, p in price.items() if frappe.db.exists("Item", {"item_name": n})}
	group = frappe.db.get_value("Supplier Group", {"is_group": 0})
	template = purchase_vat_template()
	made = 0
	for supplier, (kind, wanted, vat) in SUPPLIERS.items():
		if vat and template:
			for old in frappe.get_all("Purchase Invoice", filters={"supplier": supplier, "docstatus": 1, "total_taxes_and_charges": 0}, pluck="name"):
				doc = frappe.get_doc("Purchase Invoice", old)
				doc.flags.ignore_permissions = True
				doc.cancel()
				frappe.delete_doc("Purchase Invoice", old, ignore_permissions=True, force=True)
		if frappe.db.exists("Purchase Invoice", {"supplier": supplier, "docstatus": 1}):
			continue
		if not frappe.db.exists("Supplier", supplier):
			frappe.get_doc({"doctype": "Supplier", "supplier_name": supplier, "supplier_group": group}).insert(ignore_permissions=True)
		pick = random.Random(supplier)
		stock = [c for c in codes if any(w.lower() in c.lower() for w in wanted)] or list(codes)
		for week in range(0, days, 7 if kind != "Grocery" else 14):
			day = getdate(add_days(start, week + pick.randint(0, 2)))
			pi = frappe.new_doc("Purchase Invoice")
			pi.update({"company": COMPANY, "supplier": supplier, "set_posting_time": 1, "posting_date": day, "bill_date": day,
			           "bill_no": f"{supplier[:3].upper()}-{day:%y%m%d}", "update_stock": 0, "due_date": day})
			for code in pick.sample(stock, min(len(stock), pick.randint(2, 5))):
				pi.append("items", {"item_code": code, "qty": pick.randint(5, 40), "rate": codes[code]})
			if vat and template:
				pi.taxes_and_charges = template
				for row in get_taxes_and_charges("Purchase Taxes and Charges Template", template):
					pi.append("taxes", row)
			pi.flags.ignore_permissions = True
			pi.insert()
			pi.submit()
			made += 1
		frappe.db.commit()
	print("supplier bills:", made, flush=True)


def live_today(waiters, cashiers, people, weights):
	"""Today so far: paid bills from the morning until now, and a few tables still eating (real orders with
	kitchen tickets), so the dashboard, POS and kitchen look like a working day. Once per day."""
	from trevo.trevo.doctype.trevo_order.trevo_order import sync_order

	day, now = getdate(today()), frappe.utils.now_datetime()
	if frappe.db.count("POS Invoice", {"posting_date": day, "docstatus": 1, "branch": BRANCH}) >= 5:
		return
	opened = now.hour * 60 + now.minute - 7 * 60  # minutes since 07:00
	share = max(0.1, min(1, opened / (14 * 60)))
	made = 0
	for _ in range(max(3, int(bills_on(day) * share))):
		inv = make_bill(day, waiters, cashiers, people, weights)
		at = (datetime.combine(day, time(7)) + timedelta(minutes=rng.randint(0, max(1, opened - 5)))).time()
		frappe.db.set_value("POS Invoice", inv.name, {"posting_time": at, "creation": datetime.combine(day, at)}, update_modified=False)
		to_sales_invoice(inv.name)
		made += 1
	frappe.db.commit()

	busy = set(frappe.get_all("POS Invoice", filters={"docstatus": 0, "restaurant_table": ("is", "set")}, pluck="restaurant_table"))
	free = [t for t in TABLES if t and t not in busy][:3]
	for table in free:
		waiter = rng.choice(waiters)
		frappe.set_user(waiter)
		lines = basket()
		sync_order(
			items=[{"item": l["item_code"], "item_name": l["item_code"], "qty": l["qty"], "rate": l["rate"]} for l in lines],
			cashier=waiter, owner=waiter, mode_of_payment="Cash", customer=WALK_IN, no_of_pax=rng.randint(2, 5),
			last_invoice=None, waiter=waiter, pos_profile=PROFILE.name, order_type="Dine In", table=table,
			client_request_id=frappe.generate_hash(),
		)
		frappe.set_user("Administrator")
		frappe.db.commit()
	print("today:", made, "paid bills,", len(free), "tables eating", flush=True)


# Trevo's live checks are for the till (an open counter today, food served, stock from recipes). Old bills skip them.
QUIET = [
	patch("trevo.trevo.api.trevo_business_day.TrevoPOSInvoice.validate_pos_opening_entry", lambda self: None),
	patch("trevo.trevo.api.trevo_workflow.check_served_before_payment", lambda *a, **k: None),
	patch("trevo.trevo.api.trevo_stock.on_pos_invoice_submit", lambda *a, **k: None),
	patch("trevo.trevo.api.trevo_invoicing.on_pos_invoice_submit", lambda *a, **k: None),
	patch("frappe.enqueue", lambda *a, **k: None),
	patch("frappe.publish_realtime", lambda *a, **k: None),
]


def main(days=365):
	for p in QUIET:
		p.start()
	fiscal_years()
	waiters, cashiers = staff()
	people, weights = guests()
	frappe.db.commit()
	first_seen = {}
	start = add_days(today(), -days)
	total = 0
	for i in range(days):
		day = getdate(add_days(start, i))
		if frappe.db.exists("POS Invoice", {"posting_date": day, "docstatus": 1, "branch": BRANCH}):
			continue
		made = []
		for _ in range(bills_on(day)):
			inv = make_bill(day, waiters, cashiers, people, weights)
			si = to_sales_invoice(inv.name)
			made.append(si)
			first_seen.setdefault(inv.customer, datetime.combine(day, time(12)))
		frappe.db.commit()
		total += len(made)
		if i % 30 == 0:
			print(day, total, "bills so far", flush=True)
	for customer, when in first_seen.items():  # "new customers by day" reads when the guest was added
		if customer != WALK_IN:
			frappe.db.set_value("Customer", customer, "creation", when, update_modified=False)
	frappe.db.commit()
	print("done:", total, "new bills")
	if not os.environ.get("NO_TODAY"):  # the training videos start today from an empty restaurant
		live_today(waiters, cashiers, people, weights)
	extras(start, days)
	try:
		purchases(start, days)
	except Exception as e:
		frappe.db.rollback()
		print("supplier bills skipped:", str(e)[:300], flush=True)


main(int(os.environ.get("DAYS", 365)))
