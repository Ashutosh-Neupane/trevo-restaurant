"""Workflow switches: how food moves from the kitchen to the guest.

The kitchen steps and their templates live in trevo_kitchen_flow (a Frappe Workflow on Trevo KOT);
this module keeps the three switches and the check that food was served before payment.
"""

import frappe
from frappe import _
from frappe.utils import cint

SETTINGS = "Trevo Workflow Settings"
MANAGER_ROLES = {"System Manager", "Trevo Admin", "Trevo Manager"}
PRESETS = {
	"Simple cafe": {"notify_waiter": 1, "track_delivery": 0, "serve_before_payment": 0},
	"Restaurant": {"notify_waiter": 1, "track_delivery": 1, "serve_before_payment": 0},
	"Hotel strict": {"notify_waiter": 1, "track_delivery": 1, "serve_before_payment": 1},
}
SWITCHES = ("notify_waiter", "track_delivery", "serve_before_payment")
RECALL_DEFAULT = 30
RECALL_LIMITS = (5, 240)  # minutes


def get_switches():
	"""Current switches. Falls back to the Restaurant preset when never saved."""
	try:
		s = frappe.get_cached_doc(SETTINGS)
	except Exception:
		return dict(PRESETS["Restaurant"])
	if not s.get("preset"):
		return dict(PRESETS["Restaurant"])
	return {k: cint(s.get(k)) for k in SWITCHES}


def get_recall_minutes():
	"""How long after Ready a cook may bring a ticket back to the board."""
	try:
		minutes = cint(frappe.get_cached_doc(SETTINGS).get("recall_minutes"))
	except Exception:
		minutes = 0
	low, high = RECALL_LIMITS
	return minutes if low <= minutes <= high else RECALL_DEFAULT


def _check_manager():
	if frappe.session.user != "Administrator" and not (MANAGER_ROLES & set(frappe.get_roles())):
		frappe.throw(_("Only managers can change the workflow."), frappe.PermissionError)


@frappe.whitelist(methods=["POST"])
def save_recall_minutes(minutes):
	"""Manager: how many minutes after Ready a cook can still recall a ticket."""
	_check_manager()
	low, high = RECALL_LIMITS
	value = cint(minutes) if isinstance(minutes, (int, str)) and str(minutes).strip().lstrip("-").isdigit() else 0
	if not low <= value <= high:
		frappe.throw(_("Recall time must be between {0} and {1} minutes.").format(low, high))
	frappe.db.set_single_value(SETTINGS, "recall_minutes", value)
	frappe.clear_cache(doctype=SETTINGS)
	return value


def check_served_before_payment(doc, method=None):
	"""POS Invoice before_submit: with the strict switch on, every kitchen ticket must be confirmed at the table."""
	if doc.get("is_return") or not get_switches()["serve_before_payment"]:
		return
	waiting = frappe.get_all(
		"Trevo KOT",
		filters={
			"invoice": doc.name,
			"docstatus": ["<", 2],
			"type": ["not in", ["Cancelled", "Partially cancelled"]],
			"delivered_at": ["is", "not set"],
		},
		pluck="name",
		limit=3,
	)
	if waiting:
		frappe.throw(
			_("The food is not marked as served yet ({0}). Confirm it reached the table, then take payment.").format(", ".join(waiting)),
			title=_("Food not served"),
		)
