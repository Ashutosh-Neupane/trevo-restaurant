"""For older tests written when a site had one branch: with several branches, "no branch given" means the oldest one."""

from contextlib import ExitStack
from unittest.mock import patch

import frappe


def _oldest():
	return frappe.get_all("Trevo Restaurant", pluck="branch", order_by="creation", limit=1)[0]


def start_single_branch(test):
	"""Call in setUp; stops itself when the test ends."""
	from trevo.trevo.api import trevo_counter_items, trevo_menu_import, trevo_sample, trevo_stock

	oldest = _oldest()
	stack = ExitStack()
	pick = lambda b=None: [b] if b and b != "all" else [oldest]  # noqa: E731
	stack.enter_context(patch.object(trevo_stock, "check_branch", pick))
	stack.enter_context(patch.object(trevo_sample, "check_branch", pick))
	stack.enter_context(patch.object(trevo_counter_items, "_branch", lambda b=None: oldest if b in (None, "", "all") else b))
	stack.enter_context(patch.object(trevo_menu_import, "_only_branch", lambda b=None: oldest if b in (None, "", "all") else b))
	test.addCleanup(stack.close)


def fresh_till(profile_name):
	"""Today's open till (POS Opening Entry) for a POS Profile, made inside the test's own transaction so a rollback removes it.
	A copy of a real site carries an old till; the server rightly refuses orders on an outdated one, so a test that places an
	order must not depend on what the site happens to hold. Returns the till's name."""
	from frappe.utils import now_datetime, today

	current = frappe.db.get_value("POS Opening Entry", {"pos_profile": profile_name, "status": "Open", "docstatus": 1, "posting_date": today(), "user": "Administrator"}, "name")
	# ERPNext lets a user have one open till: set aside any other (an old one, or one of another profile), inside this transaction
	for other in frappe.get_all("POS Opening Entry", filters={"user": "Administrator", "status": "Open", "docstatus": 1}, pluck="name"):
		if other != current:
			frappe.db.set_value("POS Opening Entry", other, "status", "Closed")
	if current:
		return current
	profile = frappe.get_doc("POS Profile", profile_name)
	doc = frappe.get_doc(
		{
			"doctype": "POS Opening Entry",
			"pos_profile": profile_name,
			"company": profile.company,
			"user": "Administrator",
			"period_start_date": now_datetime(),
			"posting_date": today(),
			"balance_details": [{"mode_of_payment": p.mode_of_payment, "opening_amount": 0} for p in profile.payments],
		}
	)
	doc.submit()
	return doc.name
