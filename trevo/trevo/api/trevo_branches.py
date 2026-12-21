"""Add a branch in one step.

A branch that can take orders and money needs, besides the Branch itself: a cost center and a warehouse (so its
sales, costs and stock stay apart in the books), a room and tables, a menu, a Trevo Restaurant, and a billing
counter (POS Profile). Making these by hand in Desk is the technician's job; here the manager types a name and the
number of tables, and everything is copied from an existing branch of the same company.

No kitchen is made: a cafe serves from the counter (cakes, drinks, bottles need no kitchen ticket, see
trevo_counter_items). A branch that cooks gets its kitchen in Settings, Kitchens & printers.
"""

import re

import frappe
from frappe import _
from frappe.utils import cint

ADD_BRANCH_ROLES = {"System Manager", "Trevo Admin"}
MAX_TABLES = 100
NAME_MAX = 60


def _check_owner():
	if frappe.session.user != "Administrator" and not (ADD_BRANCH_ROLES & set(frappe.get_roles())):
		frappe.throw(_("Only the owner can add a branch."), frappe.PermissionError)


def _clean_name(name):
	name = re.sub(r"\s+", " ", name.strip()) if isinstance(name, str) else ""
	if not name or len(name) > NAME_MAX or not re.fullmatch(r"[\w .&'-]+", name):
		frappe.throw(_("Give the branch a short name (letters, numbers, spaces), up to {0} letters.").format(NAME_MAX))
	return name


def _next_prefix(name, taken):
	"""A bill number prefix from the initials of the name ("Lakeside Cafe" -> "LC-"), made unique."""
	words = re.findall(r"[A-Za-z0-9]+", name)
	base = ("".join(w[0] for w in words[:3]) or "BR").upper()
	candidate, n = f"{base}-", 1
	while candidate in taken:
		n += 1
		candidate = f"{base}{n}-"
	return candidate


def _source(copy_from):
	"""The branch to copy: the one asked for, else the oldest that has a billing counter."""
	if copy_from:
		rest = frappe.db.get_value("Trevo Restaurant", {"branch": copy_from}, "name")
	else:
		rest = frappe.db.get_value("Trevo Restaurant", {}, "name", order_by="creation asc")
	if not rest:
		frappe.throw(_("There is no branch to copy yet. Run the setup wizard first."))
	rest = frappe.get_doc("Trevo Restaurant", rest)
	profile = frappe.db.get_value("POS Profile", {"branch": rest.branch, "disabled": 0})
	if not profile:
		frappe.throw(_("Branch {0} has no billing counter to copy.").format(rest.branch))
	return rest, frappe.get_doc("POS Profile", profile)


@frappe.whitelist(methods=["POST"])
def give_own_numbers():
	"""Branches made before each branch counted its own numbers may share a delivery-app or kitchen-ticket prefix, so
	their numbers mix. The oldest branch keeps what it has; every other branch gets its own, from its bill prefix
	(CL- becomes CL-AGG- and CL-KOT-). Only the numbers of future documents change: nothing is renumbered."""
	_check_owner()
	rests = frappe.get_all(
		"Trevo Restaurant",
		fields=["name", "branch", "invoice_series_prefix", "aggregator_series_prefix"],
		order_by="creation asc",
	)
	changed, seen_agg, seen_kot = [], set(), set()
	for r in rests:
		profiles = frappe.get_all(
			"POS Profile", filters={"branch": r.branch}, fields=["name", "custom_kot_naming_series"], order_by="creation asc"
		)
		own = {"branch": r.branch}
		agg = r.aggregator_series_prefix or ""
		if not agg or agg in seen_agg:
			agg = f"{r.invoice_series_prefix}AGG-"
			frappe.db.set_value("Trevo Restaurant", r.name, "aggregator_series_prefix", agg)
			own["aggregator_prefix"] = agg
		seen_agg.add(agg)
		for p in profiles:
			kot = p.custom_kot_naming_series or ""
			if not kot or kot in seen_kot:
				kot = f"{r.invoice_series_prefix}KOT-"
				frappe.db.set_value("POS Profile", p.name, "custom_kot_naming_series", kot)
				own["kot_prefix"] = kot
			seen_kot.add(kot)
		if len(own) > 1:
			changed.append(own)
	return {"changed": changed}


@frappe.whitelist(methods=["POST"])
def add_branch(branch_name, tables=6, copy_from=None, invoice_prefix=None, address=None, **asked):
	"""Make a whole branch: Branch, cost center, warehouse, room, tables, menu, restaurant and billing counter.

	One site is one company and one PAN: a branch is a cost center and a stock room inside that company, never a
	company of its own. Copies the settings (company, taxes, ways to pay, print formats, roles allowed to bill,
	menu) of `copy_from`, or of the oldest branch. The menu is a copy, so prices can differ per branch afterwards.
	Everything is made in one transaction: if one step fails, nothing is left half made."""
	_check_owner()
	if cint(asked.get("own_company")) or asked.get("tax_id") or asked.get("company_name"):
		# an old screen or script asking for "its own PAN": say no, do not quietly make a normal branch
		frappe.throw(_("A branch uses the company's PAN. A branch with a different PAN is not supported: set the PAN once in Settings."))
	name = _clean_name(branch_name)
	tables = cint(tables)
	if not 0 <= tables <= MAX_TABLES:
		frappe.throw(_("Tables: use a number from 0 to {0}.").format(MAX_TABLES))
	if frappe.db.exists("Branch", name) or frappe.db.exists("Trevo Restaurant", name):
		frappe.throw(_("A branch called {0} already exists.").format(name))

	src_rest, src_profile = _source(copy_from)
	company = src_rest.company
	abbr = frappe.get_cached_value("Company", company, "abbr")
	tax_template = src_rest.get("default_tax_template")
	taken = set(frappe.get_all("Trevo Restaurant", pluck="invoice_series_prefix")) | set(
		frappe.get_all("Trevo Restaurant", pluck="aggregator_series_prefix")
	)
	prefix = (invoice_prefix or "").strip() or _next_prefix(name, taken)
	if prefix in taken:
		frappe.throw(_("The bill prefix {0} is used by another branch.").format(prefix))

	src_branch = frappe.get_doc("Branch", src_rest.branch)
	frappe.get_doc(
		{
			"doctype": "Branch",
			"branch": name,
			"user": [{"user": frappe.session.user}],
			"custom_no_taxes": src_branch.get("custom_no_taxes") or 0,
		}
	).insert(ignore_permissions=True)

	# books: its own cost center and warehouse, under the same parents as the source's
	main_cc = src_profile.cost_center
	cost_center = f"{name} - {abbr}"
	frappe.get_doc(
		{
			"doctype": "Cost Center",
			"cost_center_name": name,
			"company": company,
			"parent_cost_center": frappe.db.get_value("Cost Center", main_cc, "parent_cost_center"),
			"is_group": 0,
		}
	).insert(ignore_permissions=True)
	warehouse = frappe.get_doc(
		{
			"doctype": "Warehouse",
			"warehouse_name": name,
			"company": company,
			"parent_warehouse": frappe.db.get_value("Warehouse", src_profile.warehouse, "parent_warehouse"),
		}
	).insert(ignore_permissions=True)

	room = frappe.get_doc(
		{"doctype": "Trevo Room", "__newname": f"{name} Main"[:140], "branch": name, "room_type": "AC"}
	).insert(ignore_permissions=True)

	menu_name = f"{name} Menu"[:140]
	menu = frappe.copy_doc(frappe.get_doc("Trevo Menu", src_rest.active_menu))
	menu.branch = name
	menu.__newname = menu_name
	menu.insert(ignore_permissions=True)

	restaurant = frappe.get_doc(
		{
			"doctype": "Trevo Restaurant",
			"__newname": name,
			"company": company,
			"branch": name,
			"invoice_series_prefix": prefix,
			# its own aggregator numbers too (delivery apps), so branches never share one counter
			"aggregator_series_prefix": f"{prefix}AGG-",
			"default_tax_template": tax_template,
			"default_room": room.name,
			"active_menu": menu.name,
			"custom_public_menu": src_rest.get("custom_public_menu") or 0,
			"address": address or None,
		}
	)
	restaurant.insert(ignore_permissions=True)

	profile = frappe.copy_doc(src_profile)
	profile.update(
		{
			"__newname": name,
			"name": name,
			"branch": name,
			"restaurant": restaurant.name,
			"warehouse": warehouse.name,
			"cost_center": cost_center,
			"write_off_cost_center": cost_center,
			"disabled": 0,
			# a new branch can give a discount at payment from day one; the manager can turn it off
			"custom_enable_discount": 1,
			# its own books of numbers: kitchen tickets and the tax invoices (the ones sent to the tax office)
			"custom_kot_naming_series": f"{prefix}KOT-",
			"restaurant_prefix": 1,
		}
	)
	# not the default counter: a user can be the default of one counter only, and the owner has one already
	profile.set("applicable_for_users", [{"user": frappe.session.user, "default": 0}])
	profile.insert(ignore_permissions=True)

	for i in range(1, tables + 1):
		frappe.get_doc(
			{
				"doctype": "Trevo Table",
				"__newname": f"{name} T{i}"[:140],
				"restaurant": restaurant.name,
				"restaurant_room": room.name,
				"branch": name,
				"no_of_seats": 4,
			}
		).insert(ignore_permissions=True)

	if address:
		from trevo.trevo.api import trevo_restaurant_details

		trevo_restaurant_details.save_details(name, address, frappe.db.get_value("Company", company, "tax_id") or "")

	return {
		"branch": name,
		"cost_center": cost_center,
		"warehouse": warehouse.name,
		"counter": profile.name,
		"menu": menu.name,
		"tables": tables,
		"invoice_prefix": prefix,
		"aggregator_prefix": f"{prefix}AGG-",
		"kot_prefix": f"{prefix}KOT-",
		"copied_from": src_rest.branch,
		"company": company,
		"kitchens": 0,
	}
