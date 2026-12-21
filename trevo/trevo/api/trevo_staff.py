"""Adding and changing restaurant staff from the dashboard.

A restaurant manager has no permission on the User doctype, and should not have: these
checks allow only the three restaurant roles, only for their own branch.
"""

import frappe
from frappe import _
from frappe.utils import cint, validate_email_address

STAFF_ROLES = ("Trevo Cashier", "Trevo Captain", "Trevo Kitchen", "Trevo Manager")
MANAGING_ROLES = {"Trevo Manager", "Trevo Admin", "System Manager"}
PROTECTED_ROLES = {"System Manager", "Trevo Admin"}
MIN_PASSWORD_LENGTH = 8


@frappe.whitelist(methods=["GET"])
def list_captains(search=None, limit=20):
	"""Names of the enabled restaurant staff, to hand a table to another captain. Names only: the User record itself
	(email, last login, address) is not shown to a cashier or a waiter."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if not ({"Trevo Cashier", "Trevo Captain", "Trevo Manager", "Trevo Admin", "System Manager"} & set(frappe.get_roles())):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	limit = max(1, min(cint(limit) or 20, 50))
	like = f"%{(search or '').strip()}%"
	users = frappe.db.sql(
		"""SELECT DISTINCT u.name, u.full_name FROM `tabUser` u JOIN `tabHas Role` r ON r.parent = u.name AND r.parenttype = 'User'
		WHERE u.enabled = 1 AND u.name NOT IN ('Administrator', 'Guest') AND r.role IN %(roles)s
		AND (u.name LIKE %(like)s OR u.full_name LIKE %(like)s) ORDER BY u.full_name LIMIT %(limit)s""",
		{"roles": STAFF_ROLES, "like": like, "limit": limit},
		as_dict=True,
	)
	from trevo.trevo.api.trevo_setup import permitted_branches

	allowed = permitted_branches()
	if allowed is not None:  # a person limited to some branches only sees the staff of those branches
		mine = set(frappe.get_all("User Permission", filters={"allow": "Branch", "for_value": ["in", allowed or [""]]}, pluck="user"))
		users = [u for u in users if u["name"] in mine]
	return users


@frappe.whitelist(methods=["POST"])
def save_staff(email, first_name, role, last_name=None, password=None, enabled=1, branch=None, is_new=0):
	"""Create or update a person who works in a branch, ready to sign in and work."""
	caller_roles = set(frappe.get_roles())
	if not MANAGING_ROLES & caller_roles:
		frappe.throw(_("Only a manager can change staff."), frappe.PermissionError)
	if role not in STAFF_ROLES:
		frappe.throw(_("Choose Cashier, Waiter or Manager."))

	branch = _check_branch(branch, caller_roles)
	email = validate_email_address((email or "").strip().lower(), throw=True)
	exists = frappe.db.exists("User", email)

	if cint(is_new):
		if exists:
			frappe.throw(_("{0} already has an account.").format(email))
		if not password:
			frappe.throw(_("Set a password so they can sign in."))
		user = frappe.new_doc("User")
		user.email = email
		user.send_welcome_email = 0
	else:
		_check_can_change(email, exists, branch, caller_roles)
		user = frappe.get_doc("User", email)

	if password:
		if len(password) < MIN_PASSWORD_LENGTH:
			frappe.throw(_("The password needs at least {0} characters.").format(MIN_PASSWORD_LENGTH))
		user.new_password = password

	if email == frappe.session.user and (not cint(enabled) or role != "Trevo Manager"):
		if "Trevo Manager" in caller_roles:
			frappe.throw(_("You cannot disable yourself or remove your own manager role."))

	user.first_name = (first_name or "").strip()
	user.last_name = (last_name or "").strip()
	user.enabled = cint(enabled)
	user.set("roles", [row for row in user.roles if row.role not in STAFF_ROLES])
	user.append("roles", {"role": role})
	user.flags.ignore_permissions = True
	user.save()

	_add_to_branch(email, branch)
	return user.name


def _check_branch(branch, caller_roles):
	from trevo.trevo_pos.api import getBranch

	branch = branch if branch and branch != "all" else getBranch()
	if "System Manager" not in caller_roles and not frappe.db.exists(
		"Trevo User", {"parent": branch, "parenttype": "Branch", "user": frappe.session.user}
	):
		frappe.throw(_("You can only manage staff of your own branch."), frappe.PermissionError)
	return branch


def _check_can_change(email, exists, branch, caller_roles):
	if not exists:
		frappe.throw(_("This staff member no longer exists."))
	if "System Manager" in caller_roles:
		return
	in_branch = frappe.db.exists("Trevo User", {"parent": branch, "parenttype": "Branch", "user": email})
	if not in_branch or email == "Administrator" or PROTECTED_ROLES & set(frappe.get_roles(email)):
		frappe.throw(_("You cannot change this account."), frappe.PermissionError)


def _add_to_branch(email, branch):
	"""Staff need to be listed on the branch and its billing counter to open the POS."""
	doc = frappe.get_doc("Branch", branch)
	if email not in [row.user for row in doc.user]:
		doc.append("user", {"user": email})
		doc.save(ignore_permissions=True)

	for name in frappe.get_all("POS Profile", filters={"branch": branch, "disabled": 0}, pluck="name"):
		profile = frappe.get_doc("POS Profile", name)
		if email in [row.user for row in profile.applicable_for_users]:
			continue
		has_default = frappe.db.exists("POS Profile User", {"user": email, "default": 1})
		profile.append("applicable_for_users", {"user": email, "default": 0 if has_default else 1})
		profile.save(ignore_permissions=True)
