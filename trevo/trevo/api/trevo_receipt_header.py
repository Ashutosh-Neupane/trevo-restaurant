"""The top of a printed bill (name, address, phone, PAN) for the branch the bill was made in.

Nothing here is typed into a print format: the receipt follows the data. Change the company, a branch's name or its
address (Restaurant details), or the PAN (company, or the tax-office settings), and the next receipt shows it.
Used by the three Trevo print formats as `trevo_receipt_header(doc)` (registered as a jinja method in hooks.py)."""

import frappe

from trevo.trevo.api.trevo_pan import company_pan


def restaurant_of(doc):
	"""The Trevo Restaurant (branch) a bill belongs to: the bill's own restaurant, else the restaurant of its branch,
	else of its POS Profile's branch. None when it cannot be told (a bill from outside the restaurant)."""
	name = doc.get("restaurant")
	if name and frappe.db.exists("Trevo Restaurant", name):
		return name
	branch = doc.get("branch")
	if not branch and doc.get("pos_profile"):
		branch = frappe.db.get_value("POS Profile", doc.get("pos_profile"), "branch")
	if branch:
		return frappe.db.get_value("Trevo Restaurant", {"branch": branch}, "name")
	return None


def _address_line(address):
	row = frappe.db.get_value("Address", address, ["address_line1", "address_line2", "city", "phone"], as_dict=True) if address else None
	if not row:
		return "", ""
	return ", ".join(x for x in (row.address_line1, row.address_line2, row.city) if x), row.phone or ""


def trevo_receipt_header(doc):
	"""{name, company, address, phone, pan} for the top of the bill. `company` is "" when it would repeat `name`."""
	company = doc.get("company")
	company_name = (frappe.db.get_value("Company", company, "company_name") if company else "") or company or ""
	restaurant = restaurant_of(doc)
	address_id = frappe.db.get_value("Trevo Restaurant", restaurant, "address") if restaurant else None

	address, phone = _address_line(address_id)
	if not address:  # a branch with no address of its own: the address on the bill (the company's)
		shown = doc.get("company_address_display") or ""
		address = frappe.utils.strip_html(shown).replace("\n", ", ").strip() if shown else ""
		if not address:
			address, company_phone = _address_line(doc.get("company_address"))
			phone = phone or company_phone
	phone = phone or (frappe.db.get_value("Company", company, "phone_no") if company else "") or ""

	name = restaurant or company_name
	return {
		"name": name,
		"company": company_name if company_name and company_name.strip().lower() != (name or "").strip().lower() else "",
		"address": address,
		"phone": phone,
		"pan": company_pan(company) if company else "",
	}
