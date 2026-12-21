"""The address and PAN printed on bills.

They belong to ERPNext records (an Address for the company, and the Company's tax id), not to the
Branch, so the settings page goes through here.
"""

import json
import re

import frappe
from frappe import _
from frappe.utils import cint
from frappe.utils.password import get_decrypted_password

MANAGING_ROLES = {"Trevo Manager", "Trevo Admin", "System Manager"}
PAN_PATTERN = re.compile(r"^\d{9}$")
CBMS = "CBMS Setting"  # the tax-office (IRD) setup of the trevo_compliance app; set from this page when it is installed


def _restaurant(branch):
	if not MANAGING_ROLES & set(frappe.get_roles()):
		frappe.throw(_("Only a manager can change restaurant details."), frappe.PermissionError)
	restaurant = frappe.db.get_value(
		"Trevo Restaurant", {"branch": branch}, ["name", "company", "address"], as_dict=True
	)
	if not restaurant:
		frappe.throw(_("This branch has no restaurant set up yet."))
	return restaurant


@frappe.whitelist()
def get_details(branch):
	restaurant = _restaurant(branch)
	address = ""
	if restaurant.address:
		row = frappe.db.get_value("Address", restaurant.address, ["address_line1", "city"], as_dict=True)
		if row:
			address = ", ".join(part for part in (row.address_line1, row.city) if part)
	from trevo.trevo.api.trevo_pan import company_pan

	return {
		"address": address,
		"pan": company_pan(restaurant.company),
		"tax_office": _tax_office(),
		"series": _series(branch),
	}


def _profiles(branch):
	return frappe.get_all("POS Profile", filters={"branch": branch}, fields=["name", "custom_kot_naming_series", "restaurant_prefix"])


def _series(branch):
	"""The other numbers a branch counts on its own: kitchen tickets, and the tax invoices made when the day is closed."""
	profiles = _profiles(branch)
	first = profiles[0] if profiles else {}
	kot = first.get("custom_kot_naming_series") or ""
	agg = frappe.db.get_value("Trevo Restaurant", {"branch": branch}, "aggregator_series_prefix") or ""
	shared = bool(
		(kot and frappe.db.exists("POS Profile", {"custom_kot_naming_series": kot, "branch": ("!=", branch)}))
		or (agg and frappe.db.exists("Trevo Restaurant", {"aggregator_series_prefix": agg, "branch": ("!=", branch)}))
	)
	return {"kot_prefix": kot, "own_tax_series": cint(first.get("restaurant_prefix")), "shared": shared}


def _save_series(branch, asked):
	if not asked:
		return
	if isinstance(asked, str):
		asked = json.loads(asked or "{}")
	profiles = _profiles(branch)
	if "kot_prefix" in asked:
		prefix = (asked.get("kot_prefix") or "").strip()
		if prefix:
			if not re.match(r"^[A-Za-z0-9][A-Za-z0-9-]{0,18}$", prefix):
				frappe.throw(_("A kitchen-ticket prefix may have letters, numbers and dashes only (for example CL-KOT-)."))
			clash = frappe.db.get_value(
				"POS Profile", {"custom_kot_naming_series": prefix, "branch": ("!=", branch)}, "branch"
			)
			if clash and prefix != _series(branch)["kot_prefix"]:
				frappe.throw(_("The kitchen-ticket prefix {0} is used by {1}. Each branch needs its own.").format(prefix, clash))
			for p in profiles:
				frappe.db.set_value("POS Profile", p.name, "custom_kot_naming_series", prefix)
	if "own_tax_series" in asked:
		for p in profiles:
			frappe.db.set_value("POS Profile", p.name, "restaurant_prefix", 1 if cint(asked.get("own_tax_series")) else 0)


def _tax_office():
	"""The tax-office setup for the screen, or None when trevo_compliance is not installed. The password is never sent."""
	if not frappe.db.exists("DocType", CBMS):
		return None
	cbms = frappe.get_single(CBMS)
	return {
		"environment": cbms.get("environment") or "",
		"user_name": cbms.get("user_name") or "",
		"has_password": bool(get_decrypted_password(CBMS, CBMS, "password", raise_exception=False)),
		"auto_sync": cint(cbms.get("auto_sync_on_submit")),
	}


def _save_tax_office(pan, asked):
	"""Write the tax-office setup. The PAN typed on this page is also the seller PAN there: one PAN, typed once."""
	if not frappe.db.exists("DocType", CBMS):
		return
	asked = asked or {}
	if isinstance(asked, str):
		asked = json.loads(asked or "{}")
	cbms = frappe.get_single(CBMS)
	cbms.seller_pan = pan or ""
	if "environment" in asked:
		environment = (asked.get("environment") or "").strip()
		if environment not in ("", "Test", "Live"):
			frappe.throw(_("Choose Test or Live."))
		cbms.environment = environment
	if "user_name" in asked:
		cbms.user_name = (asked.get("user_name") or "").strip()
	if (asked.get("password") or "").strip():
		cbms.password = asked["password"].strip()
	if "auto_sync" in asked:
		cbms.auto_sync_on_submit = 1 if cint(asked.get("auto_sync")) else 0
	if not pan:
		cbms.auto_sync_on_submit = 0  # nothing is sent without a PAN; this is fine, not an error
	elif cbms.auto_sync_on_submit:
		has_password = bool(get_decrypted_password(CBMS, CBMS, "password", raise_exception=False)) or bool((asked.get("password") or "").strip())
		if not (cbms.get("user_name") and has_password):
			frappe.throw(_("To send bills to the tax office automatically, fill the tax-office user name and password."))
	cbms.save(ignore_permissions=True)


@frappe.whitelist(methods=["POST"])
def save_details(branch, address=None, pan=None, tax_office=None, series=None):
	restaurant = _restaurant(branch)
	address = (address or "").strip()
	pan = (pan or "").strip()

	current_pan = frappe.db.get_value("Company", restaurant.company, "tax_id") or ""
	if pan != current_pan:
		if pan and not PAN_PATTERN.match(pan):
			frappe.throw(_("PAN must be 9 digits."))
		frappe.db.set_value("Company", restaurant.company, "tax_id", pan or None)

	_save_tax_office(pan, tax_office)
	_save_series(branch, series)

	if address and address != get_details(branch)["address"]:
		_save_address(branch, restaurant, address)
	return get_details(branch)


def _save_address(branch, restaurant, text):
	if restaurant.address and frappe.db.exists("Address", restaurant.address):
		doc = frappe.get_doc("Address", restaurant.address)
	else:
		doc = frappe.new_doc("Address")
		doc.address_title = restaurant.name
		doc.address_type = "Billing"
		doc.country = frappe.db.get_value("Company", restaurant.company, "country") or "Nepal"
		doc.is_your_company_address = 1
		doc.append("links", {"link_doctype": "Company", "link_name": restaurant.company})
	# One free-text box on screen, so the whole text is the first line.
	doc.address_line1 = text
	doc.city = ""
	doc.flags.ignore_mandatory = True
	doc.save(ignore_permissions=True)

	frappe.db.set_value("Trevo Restaurant", restaurant.name, "address", doc.name)
	# New bills take their address from the billing counter.
	for profile in frappe.get_all("POS Profile", filters={"branch": branch}, pluck="name"):
		frappe.db.set_value("POS Profile", profile, "company_address", doc.name)
