"""Shape of the restaurant (how many branches, kitchens, rooms, menus).

One source of truth for the UIs: multi-branch / multi-kitchen controls are only
shown when the data the signed-in user may see really has more than one.
"""

import functools
import inspect

import frappe

_TTL = 30  # seconds; short on purpose so a newly added branch/kitchen shows up quickly


OWNER_ROLES = {"System Manager", "Trevo Admin"}


def permitted_branches():
	"""Branches this user is limited to through User Permissions, or None when unrestricted."""
	from frappe.core.doctype.user_permission.user_permission import get_user_permissions

	rows = (get_user_permissions(frappe.session.user) or {}).get("Branch")
	if not rows:
		return None
	return sorted({r.get("doc") for r in rows if r.get("doc")})


def check_branch(branch):
	"""Raise unless `branch` is one the user may see. Returns the list of branches to scope to
	(None = every branch)."""
	allowed = permitted_branches()
	if branch:
		if allowed is not None and branch not in allowed:
			frappe.throw(frappe._("You do not have access to branch {0}").format(branch), frappe.PermissionError)
		return [branch]
	return allowed


def scope_branch(branch):
    """The branch a report or screen must use for this user.

    Someone limited to some branches (User Permissions on Branch) may only ask for one of them, and "all branches"
    means their only branch, or a refusal asking them to pick one when they have several (the numbers are
    made branch by branch, so there is no safe total for them to see). Others are left as they are."""
    allowed = permitted_branches()
    if branch in (None, "", "all"):
        if allowed is None:
            return branch
        if len(allowed) == 1:
            return allowed[0]
        frappe.throw(frappe._("Pick a branch first."), frappe.PermissionError)
    if allowed is not None and branch not in allowed:
        frappe.throw(frappe._("You do not have access to branch {0}").format(branch), frappe.PermissionError)
    return branch


def the_one_branch(branch):
    """The one branch a screen works on. A named branch is returned as it is (the caller checks it). "All" or nothing
    means the only branch the user may see; with several to choose from the caller must say which. A site with one
    restaurant needs no choice."""
    if branch not in (None, "", "all"):
        return branch
    allowed = permitted_branches()
    if allowed is not None:
        if len(allowed) == 1:
            return allowed[0]
        frappe.throw(frappe._("Pick a branch first."))
    branches = frappe.get_all("Trevo Restaurant", pluck="branch", limit=2)
    if len(branches) == 1:
        return branches[0]
    frappe.throw(frappe._("Pick a branch first."))


def branch_scoped(fn):
    """Decorator for a whitelisted report or screen with a `branch` argument: runs scope_branch on it first.
    Put it under @frappe.whitelist()."""
    signature = inspect.signature(fn)

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        bound = signature.bind_partial(*args, **kwargs)
        scoped = scope_branch(bound.arguments.get("branch"))
        if scoped != bound.arguments.get("branch"):
            bound.arguments["branch"] = scoped
        return fn(*bound.args, **bound.kwargs)

    return wrapper


def _count(doctype, extra=None, branch_field="branch"):
	allowed = permitted_branches()
	filters = dict(extra or {})
	if allowed is not None and branch_field:
		filters[branch_field] = ["in", allowed or [""]]
	return frappe.db.count(doctype, filters)


@frappe.whitelist(methods=["GET"])
def get_site_shape():
	if frappe.session.user == "Guest":
		frappe.throw(frappe._("Not permitted"), frappe.PermissionError)

	cache_key = f"trevo_site_shape:{frappe.session.user}"
	cached = frappe.cache().get_value(cache_key)
	if cached:
		return cached

	branches = _count("Branch", branch_field="name")
	kitchens = _count("Trevo Production Unit", {"disable": 0})
	shape = {
		"branches": branches,
		"kitchens": kitchens,
		"rooms": _count("Trevo Room"),
		"menus": _count("Trevo Menu"),
		"multi_branch": branches > 1,
		"multi_kitchen": kitchens > 1,
	}
	frappe.cache().set_value(cache_key, shape, expires_in_sec=_TTL)
	return shape
