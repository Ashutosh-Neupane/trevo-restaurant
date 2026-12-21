"""Guest QR orders from the staff side: the waiter sees what is waiting and accepts or declines it, opens a table for
guests, and the manager sets the rules. The guest side (asking, cancelling) is in self_ordering.py.

An order a guest sends from a table QR can wait here first, so a photo of the QR cannot make the kitchen cook food
nobody sits down to eat. Nothing reaches the kitchen or the bill before Accept.
"""

import json

import frappe
from frappe import _
from frappe.utils import add_to_date, cint, flt, now_datetime

from trevo.trevo.api import self_ordering
from trevo.trevo.api.trevo_setup import permitted_branches

STAFF_ROLES = {"Trevo Captain", "Trevo Cashier", "Trevo Manager", "Trevo Admin", "System Manager"}
MANAGER_ROLES = {"Trevo Manager", "Trevo Admin", "System Manager"}
CHECKS = ("Every order", "First order of a table", "Never")
DEFAULT_OPEN_MINUTES = 90
MAX_REASON = 140


def _check_staff(roles=STAFF_ROLES):
	if frappe.session.user != "Administrator" and not (roles & set(frappe.get_roles())):
		frappe.throw(_("Only restaurant staff can do this."), frappe.PermissionError)


def _check_branch(branch):
	allowed = permitted_branches()
	if allowed is not None and branch not in allowed:
		frappe.throw(_("You do not have access to branch {0}").format(branch), frappe.PermissionError)


def _profile_of_branch(branch):
	"""The self-ordering profile of a branch, or None."""
	name = frappe.db.get_value("Trevo Self Ordering Profile", {"branch": branch, "enabled": 1}, "name")
	return frappe.get_cached_doc("Trevo Self Ordering Profile", name) if name else None


def _one_branch(branch):
	"""'All' or nothing is fine on a one-restaurant site or for a person limited to one branch; otherwise the caller must say which."""
	from trevo.trevo.api.trevo_setup import the_one_branch

	return the_one_branch(branch)


def _row(req):
	return {
		"name": req.name,
		"table": req.table,
		"summary": req.summary,
		"amount": flt(req.amount),
		"dish_count": flt(req.dish_count),
		"requested_at": str(req.requested_at),
		"seconds_waiting": max(0, int((now_datetime() - req.requested_at).total_seconds())) if req.requested_at else 0,
	}


@frappe.whitelist(methods=["GET"])
def get_guest_orders():
	"""{on, orders, open_tables}: is guest QR ordering switched on, the orders waiting for a waiter (oldest first), and the tables
	open for guests, in the branches this user may see."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Please sign in."), frappe.PermissionError)
	if frappe.session.user != "Administrator" and not (STAFF_ROLES & set(frappe.get_roles())):
		return {"on": False, "orders": [], "open_tables": []}  # a screen that polls this (kitchen, for one) just gets nothing
	self_ordering._expire_old_requests()
	allowed = permitted_branches()
	rows = frappe.get_all(
		"Trevo Guest Order",
		filters={"status": "Waiting"},
		fields=["name", "table", "summary", "amount", "dish_count", "requested_at", "ordering_profile"],
		order_by="requested_at asc",
	)
	out = []
	for r in rows:
		branch = frappe.db.get_value("Trevo Self Ordering Profile", r.ordering_profile, "branch")
		if allowed is None or branch in allowed:
			out.append(_row(r))
	on_filters = {"enabled": 1, "enable_qr_table_ordering": 1}
	if allowed is not None:
		on_filters["branch"] = ["in", allowed or [""]]
	table_filters = {"guests_open_until": [">", now_datetime()]}
	if allowed is not None:
		table_filters["branch"] = ["in", allowed or [""]]
	return {
		"on": bool(frappe.db.exists("Trevo Self Ordering Profile", on_filters)),
		"orders": out,
		"open_tables": frappe.get_all("Trevo Table", filters=table_filters, pluck="name"),
	}


def _waiting_request(name):
	"""The request, locked, only if it is still waiting and this user may act on its branch."""
	_check_staff()
	status = frappe.db.get_value("Trevo Guest Order", name, "status", for_update=True)
	if status is None:
		frappe.throw(_("This guest order was not found."))
	req = frappe.get_doc("Trevo Guest Order", name)
	_check_branch(frappe.db.get_value("Trevo Self Ordering Profile", req.ordering_profile, "branch"))
	if req.status != "Waiting":
		frappe.throw(_("This guest order was already {0}.").format(_(req.status).lower()))
	profile = frappe.get_cached_doc("Trevo Self Ordering Profile", req.ordering_profile)
	if req.requested_at < add_to_date(now_datetime(), minutes=-self_ordering._waiting_minutes(profile)):
		frappe.throw(_("This guest order waited too long. Ask the guests to send it again."))
	return req, profile


@frappe.whitelist(methods=["POST"])
def accept_guest_order(name):
	"""Put the guest's dishes on the table's order and send the new ones to the kitchen."""
	req, profile = _waiting_request(name)
	session = frappe.get_doc("Trevo Ordering Session", req.session)
	invoice = self_ordering._place_items(session, profile, json.loads(req.items))
	req.db_set(
		{
			"status": "Accepted",
			"decided_by": frappe.session.user,
			"decided_at": now_datetime(),
			"invoice": invoice.get("invoice") if isinstance(invoice, dict) else None,
		}
	)
	return {"status": "Accepted", "table": req.table}


@frappe.whitelist(methods=["POST"])
def decline_guest_order(name, reason=None):
	"""Turn the order down; the guest's phone shows the reason."""
	req, _profile = _waiting_request(name)
	reason = " ".join((reason or "").split())[:MAX_REASON]
	req.db_set({"status": "Declined", "decided_by": frappe.session.user, "decided_at": now_datetime(), "reason": reason})
	return {"status": "Declined", "table": req.table}


def _table_profile(table):
	branch = frappe.db.get_value("Trevo Table", table, "branch")
	if not branch:
		frappe.throw(_("This table was not found."))
	_check_branch(branch)
	return _profile_of_branch(branch)


@frappe.whitelist(methods=["POST"])
def open_table_for_guests(table, minutes=None):
	"""The waiter lets the guests at this table order from the QR for a while."""
	_check_staff()
	profile = _table_profile(table)
	if not profile:
		frappe.throw(_("Guest ordering is not switched on for this restaurant."))
	asked = minutes not in (None, "")
	minutes = cint(minutes) if asked else cint(profile.table_open_minutes) or DEFAULT_OPEN_MINUTES
	if not 1 <= minutes <= 24 * 60:
		frappe.throw(_("Minutes must be between 1 and 1440."))
	until = add_to_date(now_datetime(), minutes=minutes)
	frappe.db.set_value("Trevo Table", table, "guests_open_until", until)
	return {"table": table, "guests_open_until": str(until)}


@frappe.whitelist(methods=["POST"])
def close_table_for_guests(table):
	_check_staff()
	_table_profile(table)
	frappe.db.set_value("Trevo Table", table, "guests_open_until", None)
	return {"table": table, "guests_open_until": None}


# ---- the manager's rules (Settings → Guest ordering) -----------------------------------------------------------

SETTING_FIELDS = ("require_open_table", "guest_order_check", "table_open_minutes", "waiting_minutes", "max_dishes_per_order", "max_order_amount")


@frappe.whitelist(methods=["GET"])
def get_guest_settings(branch=None):
	_check_staff(MANAGER_ROLES)
	branch = _one_branch(branch)
	_check_branch(branch)
	profile = _profile_of_branch(branch)
	if not profile:
		return {"found": False}
	return {
		"found": True,
		"require_open_table": cint(profile.require_open_table),
		"guest_order_check": profile.guest_order_check or "First order of a table",
		"table_open_minutes": cint(profile.table_open_minutes) or DEFAULT_OPEN_MINUTES,
		"waiting_minutes": cint(profile.waiting_minutes) or self_ordering.DEFAULT_WAITING_MINUTES,
		"max_dishes_per_order": cint(profile.max_dishes_per_order),
		"max_order_amount": flt(profile.max_order_amount),
		"qr_table_ordering": cint(profile.enable_qr_table_ordering),
	}


@frappe.whitelist(methods=["POST"])
def save_guest_settings(
	branch=None, require_open_table=1, guest_order_check="First order of a table", table_open_minutes=DEFAULT_OPEN_MINUTES,
	waiting_minutes=15, max_dishes_per_order=30, max_order_amount=0,
):
	_check_staff(MANAGER_ROLES)
	branch = _one_branch(branch)
	_check_branch(branch)
	profile = _profile_of_branch(branch)
	if not profile:
		frappe.throw(_("Guest ordering is not set up for this branch."))
	if guest_order_check not in CHECKS:
		frappe.throw(_("Waiter must accept: choose one of {0}.").format(", ".join(CHECKS)))
	values = {
		"require_open_table": 1 if cint(require_open_table) else 0,
		"guest_order_check": guest_order_check,
		"table_open_minutes": cint(table_open_minutes),
		"waiting_minutes": cint(waiting_minutes),
		"max_dishes_per_order": cint(max_dishes_per_order),
		"max_order_amount": flt(max_order_amount),
	}
	if not 1 <= values["table_open_minutes"] <= 24 * 60:
		frappe.throw(_("Minutes a table stays open: use a number from 1 to 1440."))
	if not 1 <= values["waiting_minutes"] <= 240:
		frappe.throw(_("Minutes a guest order waits: use a number from 1 to 240."))
	if values["max_dishes_per_order"] < 0 or values["max_order_amount"] < 0:
		frappe.throw(_("Limits cannot be negative. Use 0 for no limit."))
	frappe.db.set_value("Trevo Self Ordering Profile", profile.name, values)
	frappe.clear_document_cache("Trevo Self Ordering Profile", profile.name)
	return get_guest_settings(branch)
