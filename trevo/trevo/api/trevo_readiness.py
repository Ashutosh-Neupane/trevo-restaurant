"""Settings → Ready to open?  One list that looks at the site and says what is still missing before a real day.

Each line is {id, group, title, status, detail, to}: status is "ok" (nothing to do), "todo" (do this before you
open) or "info" (good to know, never blocks). `to` is the React page that fixes it. It only reads; nothing is changed.
The list is the automatic part of docs/GO_LIVE_CHECKLIST.md section A.
"""

import os
import re
from datetime import datetime

import frappe
from frappe import _
from frappe.utils import cint, flt, get_url, today

MANAGER_ROLES = {"System Manager", "Trevo Admin", "Trevo Manager"}
STAFF_ROLES = (  # role, what the line is called, who to add
	("Trevo Manager", "Manager", "a manager"),
	("Trevo Cashier", "Cashier", "a cashier"),
	("Trevo Captain", "Waiter", "a waiter"),
	("Trevo Kitchen", "Kitchen", "a kitchen user"),
)
PAN = re.compile(r"^\d{9}$")
BACKUP_MAX_DAYS = 2
RECIPE_ENOUGH = 0.8  # share of dishes with a recipe that makes Stock and Profit trustworthy


def _line(id, group, title, status, detail, to=None):
	return {"id": id, "group": group, "title": title, "status": status, "detail": detail, "to": to}


def _check_manager():
	if frappe.session.user != "Administrator" and not (MANAGER_ROLES & set(frappe.get_roles())):
		frappe.throw(_("Only managers can see this list."), frappe.PermissionError)


def _restaurant():
	return frappe.db.get_value("Trevo Restaurant", {}, ["name", "company", "branch"], as_dict=True)


# --------------------------------------------------------------------------------------------- the checks


def _every_dish_is_counter():
	"""True when the menu has dishes and every one of them is in a counter group (no kitchen needed)."""
	from trevo.trevo.api.trevo_counter_items import counter_groups

	items = frappe.get_all("Trevo Menu Item", filters={"disabled": 0}, pluck="item")
	if not items:
		return False
	counters = counter_groups()
	groups = frappe.get_all("Item", filters={"name": ["in", items]}, pluck="item_group")
	return bool(groups) and all(g in counters for g in groups)


def _series_lines(g):
	"""With more than one branch, each should count its own bills, kitchen tickets and delivery-app orders: when two
	share a prefix their numbers mix and a branch's bill book has gaps. Information for one branch, a to-do when shared."""
	rows = frappe.get_all("Trevo Restaurant", fields=["branch", "invoice_series_prefix", "aggregator_series_prefix"])
	if len(rows) < 2:
		return []
	shared = []
	for label, values in (
		("bill", [(r.branch, r.invoice_series_prefix) for r in rows]),
		("delivery-app", [(r.branch, r.aggregator_series_prefix) for r in rows]),
		("kitchen-ticket", frappe.get_all("POS Profile", filters={"disabled": 0}, fields=["branch", "custom_kot_naming_series"], as_list=True)),
	):
		by_prefix = {}
		for branch, prefix in values:
			if prefix:
				by_prefix.setdefault(prefix, set()).add(branch)
		for prefix, branches in by_prefix.items():
			if len(branches) > 1:
				shared.append(f"{label} prefix {prefix} is shared by {', '.join(sorted(branches))}")
	if not shared:
		return [_line("series", g, "Bill numbers per branch", "ok", "Each branch counts its own bills, delivery-app orders and kitchen tickets.", "/branch")]
	return [
		_line(
			"series",
			g,
			"Bill numbers per branch",
			"todo",
			"Branches share a number series, so their numbers mix: " + "; ".join(shared) + ". Give each branch its own prefix (Branches, Restaurant info).",
			"/branch",
		)
	]


def _ird_line(g, pan):
	"""Whether the bills go to the tax office (IRD / CBMS). That sending belongs to the trevo_compliance app. With no PAN
	nothing is sent, and that is fine: it is information, never a to-do."""
	if not frappe.db.exists("DocType", "CBMS Setting"):
		return _line("ird", g, "Tax office (IRD)", "info", "Bills are not sent to the tax office from this site.", "/branch")
	settings = frappe.get_single("CBMS Setting")
	auto = bool(settings.get("auto_sync_on_submit"))
	seller = (settings.get("seller_pan") or "").strip()
	if not PAN.match(pan):
		detail = "No PAN yet, so nothing is sent to the tax office. That is fine until you register."
		if auto:
			detail += " Auto-sync is on in CBMS Setting: it will start working once the PAN is set there."
		return _line("ird", g, "Tax office (IRD)", "info", detail, "/branch")
	if not auto:
		return _line("ird", g, "Tax office (IRD)", "info", "Bills are not sent to the tax office automatically (CBMS auto-sync is off).", "/branch")
	if seller != pan:
		return _line("ird", g, "Tax office (IRD)", "todo", "Auto-sync is on but the seller PAN in CBMS Setting is not your PAN. Bills would be sent with the wrong PAN.", "/branch")
	# the IRD wants every bill on its own: a till that merges bills at day close would send one total for the day
	from trevo.trevo.api.trevo_invoicing import AFTER_PAYMENT, get_timing

	merged = [p for p in frappe.get_all("POS Profile", filters={"disabled": 0}, pluck="name") if get_timing(p) != AFTER_PAYMENT]
	if merged:
		return _line("ird", g, "Tax office (IRD)", "todo", "Tax-office sending is on, but " + ", ".join(merged) + " merges bills at day close, so the tax office would get one total for the day instead of each bill. Set the till to create the Sales Invoice 'Right after payment'.", "/branch")
	# the sending itself (trevo_compliance): settings that are unsafe, the test server, bills that could not be sent
	try:
		from trevo_compliance.api.cbms import get_status

		st = get_status()
	except Exception:
		st = None
	if st:
		if st["problem"]:
			return _line("ird", g, "Tax office (IRD)", "todo", st["problem"], "/branch")
		if st["stuck"]:
			return _line("ird", g, "Tax office (IRD)", "todo", f"{st['stuck']} bill(s) could not be sent to the tax office after several tries. Last error: {st['last_error']}", "/branch")
		if st["environment"] == "Test":
			return _line("ird", g, "Tax office (IRD)", "info", "Bills go to the IRD TEST server only, so none count with the tax office. Set the Environment to Live in CBMS Setting once the IRD has approved you.", "/branch")
		if st["failed"]:
			return _line("ird", g, "Tax office (IRD)", "info", f"{st['failed']} bill(s) are waiting to be sent to the tax office again. The system retries by itself.", "/branch")
	return _line("ird", g, "Tax office (IRD)", "ok", "Each bill is sent to the tax office as it is made.", "/branch")


def _restaurant_checks(rest):
	g = "Your restaurant"
	if not rest:
		return [_line("restaurant", g, "Add your restaurant", "todo", "No restaurant is set up yet.", "/branch")]
	out = []
	from trevo.trevo.api.trevo_tax import get_tax_settings

	tax = get_tax_settings()
	from trevo.trevo.api.trevo_pan import company_pan, pan_source

	pan = company_pan(rest.company)
	if PAN.match(pan):
		where = " (from the tax-office setup, CBMS Setting)" if pan_source(rest.company) == "compliance" else ""
		out.append(_line("pan", g, "PAN number", "ok", f"PAN {pan} is on the bills{where}.", "/branch"))
	elif tax["mode"] == "off":
		# not VAT registered: a bill without a PAN is allowed, so this is only information
		out.append(_line("pan", g, "PAN number", "info", "No PAN yet, so the bills and the tax-office registers show none. Fine while VAT is off; type it once you register.", "/branch"))
	else:
		out.append(_line("pan", g, "PAN number", "todo", "VAT is on, so type your 9-digit PAN. The bills and the tax-office registers show it.", "/branch"))

	out.append(_ird_line(g, pan))

	out.extend(_series_lines(g))

	# One site is one company and one PAN; a branch is a cost center. A site made before that rule may still have a
	# branch on a company of its own: say so, because the tax page and the IRD report speak for one company.
	by_company = {}
	for branch, company in frappe.get_all("Trevo Restaurant", fields=["branch", "company"], as_list=True):
		by_company.setdefault(company, []).append(branch)
	if len(by_company) > 1:
		names = "; ".join(f"{', '.join(b)} on {c}" for c, b in by_company.items())
		out.append(
			_line(
				"one_company",
				g,
				"One company",
				"todo",
				f"This version keeps one company and one PAN for all branches. Now: {names}. Move the branch into the main company.",
				"/branch",
			)
		)

	if tax["mode"] == "off":
		out.append(_line("vat", g, "VAT", "info", "VAT is off. Switch it on if your restaurant is VAT registered.", "/settings/tax"))
	else:
		how = "inside the prices" if tax["mode"] == "included" else "added on top"
		out.append(_line("vat", g, "VAT", "ok", f"VAT {flt(tax['rate']):g}% is {how}.", "/settings/tax"))

	tables = frappe.db.count("Trevo Table", {"restaurant": rest.name}) if frappe.get_meta("Trevo Table").has_field("restaurant") else frappe.db.count("Trevo Table")
	out.append(
		_line("tables", g, "Tables", "ok" if tables else "todo", f"{tables} tables." if tables else "Add your tables (or the sample restaurant to try).", "/room")
	)
	kitchens = frappe.db.count("Trevo Production Unit", {"disable": 0})
	if kitchens:
		kitchen_line = ("ok", f"{kitchens} kitchen(s).")
	elif _every_dish_is_counter():
		kitchen_line = ("ok", "No kitchen: every dish is served from the counter.")
	else:
		# a branch with no kitchen on works as a counter: no tickets, no errors
		kitchen_line = ("info", "No kitchen is on, so every dish is served from the counter and no kitchen tickets are made. Add a kitchen if you cook.")
	out.append(_line("kitchens", g, "Kitchen", kitchen_line[0], kitchen_line[1], "/production-unit"))
	return out


def _menu_checks(only_branch=None):
	g = "Menu and stock"
	out = []
	if frappe.db.exists("Trevo Sample Record", {"ref_doctype": "Item"}):
		out.append(_line("sample", g, "Sample dishes", "todo", "The sample menu is still in. Put your own dishes in, then remove the sample.", "/settings/sample"))
	else:
		out.append(_line("sample", g, "Sample dishes", "ok", "No sample dishes left.", "/settings/sample"))

	dishes = frappe.get_all("Trevo Menu Item", filters={"disabled": 0}, fields=["item", "rate"])
	if not dishes:
		out.append(_line("menu", g, "Menu", "todo", "No dishes yet.", "/menu"))
		return out
	free = [d for d in dishes if flt(d.rate) <= 0]
	out.append(
		_line(
			"menu",
			g,
			"Menu prices",
			"todo" if free else "ok",
			f"{len(free)} of {len(dishes)} dishes have no price." if free else f"{len(dishes)} dishes, all with a price. Check they are your real prices.",
			"/menu",
		)
	)

	# Every branch is checked (each has its own kitchens), oldest first so the answer does not change between calls.
	branches = [only_branch] if only_branch else frappe.get_all("Trevo Restaurant", pluck="branch", order_by="creation")
	if branches:
		from trevo.trevo.api.trevo_counter_items import unrouted_details

		problems = []
		for branch in branches:
			lost = [d["item_name"] or d["item"] for d in unrouted_details(branch)]
			if lost:
				problems.append(
					f"{branch + ': ' if len(branches) > 1 else ''}{len(lost)} "
					f"{'dish needs' if len(lost) == 1 else 'dishes need'} the kitchen but reach no station "
					f"({', '.join(lost[:5])}{'...' if len(lost) > 5 else ''})"
				)
		out.append(
			_line(
				"kitchen_routing",
				g,
				"Dishes reach a kitchen or the counter",
				"todo" if problems else "ok",
				("; ".join(problems) + ". Open Kitchens & printers: map their item group to a kitchen, or pick a kitchen station on the dish.")
				if problems
				else "Every dish goes to a kitchen, or is served from the counter.",
				"/production-unit" if problems else "/menu",
			)
		)

	with_recipe = set(
		frappe.get_all("BOM", filters={"docstatus": 1, "is_active": 1, "is_default": 1, "item": ["in", [d.item for d in dishes]]}, pluck="item")
	)
	share = len(with_recipe) / len(dishes)
	out.append(
		_line(
			"recipes",
			g,
			"Recipes",
			"ok" if share >= RECIPE_ENOUGH else "todo",
			f"{len(with_recipe)} of {len(dishes)} dishes have a recipe."
			+ ("" if share >= RECIPE_ENOUGH else " Add recipes so Stock and Profit can be trusted."),
			"/stock?tab=recipes",
		)
	)

	# An ingredient with no price sells at a food cost of zero, so Profit shows more than you really made.
	from trevo.trevo.api.trevo_stock import unpriced_ingredients

	filters = {"disabled": 0}
	if only_branch:
		filters["branch"] = only_branch
	warehouses = set(frappe.get_all("POS Profile", filters=filters, pluck="warehouse")) - {None, ""}
	cheap = unpriced_ingredients(warehouses) if with_recipe else []
	out.append(
		_line(
			"ingredient_prices",
			g,
			"Ingredient prices",
			"todo" if cheap else "ok",
			f"{len(cheap)} ingredient{'s have' if len(cheap) != 1 else ' has'} no price ({', '.join(cheap[:5])}{'...' if len(cheap) > 5 else ''}), so profit is too high. Add the price in Stock."
			if cheap
			else "Every ingredient used in a recipe has a price.",
			"/stock",
		)
	)
	return out


def _staff_checks():
	g = "People"
	out = []
	for role, name, label in STAFF_ROLES:
		users = frappe.db.sql(
			"""SELECT COUNT(DISTINCT u.name) FROM `tabUser` u JOIN `tabHas Role` r ON r.parent = u.name
			WHERE u.enabled = 1 AND u.name NOT IN ('Administrator', 'Guest') AND r.role = %s""",
			role,
		)[0][0]
		out.append(
			_line(f"role-{role}", g, f"{name} sign-in", "ok" if users else "todo", f"{users} user(s)." if users else f"Add {label}.", "/user")
		)
	return out


def _money_checks(rest):
	g = "Money and the day"
	out = []
	from trevo.trevo.api.trevo_fonepay import get_config

	if cint(get_config()["enabled"]):
		out.append(_line("fonepay", g, "Fonepay", "ok", "Fonepay is on.", "/settings/payments"))
	else:
		out.append(_line("fonepay", g, "Fonepay", "info", "Fonepay is off. Switch it on after your bank gives test access.", "/settings/payments"))

	if rest:
		from trevo.trevo.api.trevo_business_day import day_end_hour

		hour = day_end_hour(rest.branch)
		out.append(_line("day-end", g, "Day end", "info", f"The business day ends at {hour:02d}:00. Change it if you close late.", "/settings/day-end"))

	try:
		from erpnext.accounts.utils import get_fiscal_year

		get_fiscal_year(today(), company=rest.company if rest else None)
		out.append(_line("fiscal", g, "Fiscal year", "ok", "Today is inside a fiscal year.", None))
	except Exception:
		frappe.clear_last_message()
		out.append(_line("fiscal", g, "Fiscal year", "todo", "Today is not inside any fiscal year, so bills cannot be made. Ask your accountant to add it.", None))
	return out


def newest_backup_age_days():
	"""Days since the newest database backup of this site, or None when there is none."""
	folder = frappe.get_site_path("private", "backups")
	newest = 0
	if os.path.isdir(folder):
		for name in os.listdir(folder):
			if name.endswith("-database.sql.gz") or name.endswith(".sql.gz"):
				newest = max(newest, os.path.getmtime(os.path.join(folder, name)))
	if not newest:
		return None
	return (datetime.now() - datetime.fromtimestamp(newest)).total_seconds() / 86400


def _server_checks():
	g = "The server"
	out = []
	age = newest_backup_age_days()
	if age is None:
		out.append(_line("backup", g, "Backup", "todo", "No backup found. Ask your technician to make one and to schedule them.", None))
	elif age > BACKUP_MAX_DAYS:
		out.append(_line("backup", g, "Backup", "todo", f"The newest backup is {age:.0f} days old.", None))
	else:
		out.append(_line("backup", g, "Backup", "ok", "A backup was made in the last 2 days.", None))

	url = get_url()
	local = re.match(r"^https?://(localhost|127\.|10\.|192\.168\.|[^/]*\.localhost)", url) is not None
	if url.startswith("https://") or local:
		out.append(_line("https", g, "Secure address", "ok" if url.startswith("https://") else "info", "Phones open Trevo over https." if url.startswith("https://") else "You are on a local test address. Real phones need https.", "/settings/install"))
	else:
		out.append(_line("https", g, "Secure address", "todo", "Phones need https for Add to home screen and the camera. Ask your technician to set it up.", "/settings/install"))

	from frappe.utils.scheduler import is_scheduler_inactive

	if is_scheduler_inactive():
		out.append(_line("scheduler", g, "Background jobs", "todo", "Background jobs are paused: Fonepay re-checks, stock updates and reminders will not run.", None))
	else:
		out.append(_line("scheduler", g, "Background jobs", "ok", "Background jobs are running.", None))
	return out


@frappe.whitelist(methods=["GET"])
def get_readiness(branch=None):
	"""Everything to check before the first real day, in groups, with how many are left."""
	_check_manager()
	rest = _restaurant()
	lines = [*_restaurant_checks(rest), *_menu_checks(branch or None), *_staff_checks(), *_money_checks(rest), *_server_checks()]
	todo = sum(1 for x in lines if x["status"] == "todo")
	return {
		"lines": lines,
		"todo": todo,
		"done": sum(1 for x in lines if x["status"] == "ok"),
		"total": len(lines),
		"ready": todo == 0,
	}
