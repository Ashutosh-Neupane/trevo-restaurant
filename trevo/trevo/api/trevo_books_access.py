"""A branch manager or accountant sees the books of their own branch only.

Frappe's own tool for this is a User Permission: with one on a Cost Center and a Warehouse, every list and report
that goes through permissions (General Ledger, Trial Balance, Profit and Loss, Balance Sheet, Stock Ledger, Sales
Register, ...) shows that branch only. One on the Branch itself does the same for Trevo's own reports and screens
(trevo_setup.permitted_branches reads it). Trevo keeps these in step with the branches a person works in (Branch ->
users), so nobody has to type them:

* an owner (System Manager or Trevo Admin) and Administrator are never limited: they see every branch;
* a Trevo Manager, Accounts User or Accounts Manager who works in one or more branches sees only the cost centers
  and warehouses of those branches;
* one who works in no branch is a company-wide accountant and is not limited;
* cashiers, waiters and kitchen are not touched: they never open the books, and a limit there could only get in the
  way of the till.

The User Permissions made here carry a mark (custom_trevo_managed), so ones an administrator typed by hand are never
changed or removed.
"""

import frappe

MARK = "custom_trevo_managed"
OWNER_ROLES = {"System Manager", "Trevo Admin"}
LIMITED_ROLES = {"Trevo Manager", "Accounts User", "Accounts Manager"}
BOOKS = ("Branch", "Cost Center", "Warehouse")


def ensure_custom_fields():
	"""User Permission: the mark for the ones Trevo keeps (after_migrate)."""
	from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

	create_custom_fields(
		{
			"User Permission": [
				{
					"fieldname": MARK,
					"label": "Kept by Trevo",
					"fieldtype": "Check",
					"default": "0",
					"hidden": 1,
					"read_only": 1,
					"insert_after": "for_value",
					"description": "Set from the branches this person works in. Do not edit by hand.",
				}
			]
		},
		ignore_validate=True,
	)


def _branches_of(user):
	return frappe.get_all("Trevo User", filters={"user": user, "parenttype": "Branch"}, pluck="parent")


def wanted(user):
	"""{(doctype, name)} (Branch, Cost Center, Warehouse) this person may see, or an empty set when they are not limited."""
	if user in ("Administrator", "Guest"):
		return set()
	roles = set(frappe.get_roles(user))
	if OWNER_ROLES & roles or not LIMITED_ROLES & roles:
		return set()
	branches = _branches_of(user)
	if not branches:
		return set()
	allowed = {("Branch", branch) for branch in branches}
	for profile in frappe.get_all("POS Profile", filters={"branch": ("in", branches)}, fields=["cost_center", "warehouse"]):
		if profile.cost_center:
			allowed.add(("Cost Center", profile.cost_center))
		if profile.warehouse:
			allowed.add(("Warehouse", profile.warehouse))
	return allowed


def sync_user(user):
	"""Make the User Permissions Trevo keeps for this person equal to what they should see. Returns what changed."""
	if not frappe.db.exists("User", user) or not frappe.get_meta("User Permission").has_field(MARK):
		return {"added": 0, "removed": 0}
	want = wanted(user)
	have = {
		(row.allow, row.for_value): row.name
		for row in frappe.get_all(
			"User Permission", filters={"user": user, MARK: 1, "allow": ("in", BOOKS)}, fields=["name", "allow", "for_value"]
		)
	}
	removed = added = 0
	for key, name in have.items():
		if key not in want:
			frappe.delete_doc("User Permission", name, ignore_permissions=True, force=True)
			removed += 1
	for allow, value in want - set(have):
		frappe.get_doc(
			{"doctype": "User Permission", "user": user, "allow": allow, "for_value": value, "apply_to_all_doctypes": 1, MARK: 1}
		).insert(ignore_permissions=True)
		added += 1
	if added or removed:
		frappe.clear_cache(user=user)
	return {"added": added, "removed": removed}


def sync_all(doc=None, method=None):
	"""Every enabled person (after_migrate, and when a branch's people change)."""
	frappe.flags.in_trevo_books_sync = True
	try:
		for user in frappe.get_all("User", filters={"enabled": 1, "name": ("not in", ("Administrator", "Guest"))}, pluck="name"):
			sync_user(user)
	finally:
		frappe.flags.in_trevo_books_sync = False


def on_branch_update(doc, method=None):
	"""A branch's people changed: bring in the ones added, and the ones taken off."""
	before = doc.get_doc_before_save()
	people = {row.user for row in doc.get("user") or []}
	if before:
		people |= {row.user for row in before.get("user") or []}
	for user in people:
		if user:
			sync_user(user)


def on_user_update(doc, method=None):
	"""Roles changed (a manager became an owner, or the other way round)."""
	if not frappe.flags.in_trevo_books_sync:
		sync_user(doc.name)


def on_profile_update(doc, method=None):
	"""A billing counter moved to another cost center or stock room: the people of its branch follow it."""
	if doc.get("branch"):
		for user in _people_of(doc.branch):
			sync_user(user)


def _people_of(branch):
	return {u for u in frappe.get_all("Trevo User", filters={"parent": branch, "parenttype": "Branch"}, pluck="user") if u}
