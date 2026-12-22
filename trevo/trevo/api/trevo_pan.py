"""Where the PAN comes from. One site is one company and one PAN.

The PAN is typed once, in Settings, Restaurant details (it is saved on the Company). When the trevo_compliance app is
installed it has its own seller PAN in CBMS Setting, for sending bills to the tax office. A site that set it up there
need not type the PAN a second time: it is used on the bills and reports, and it also fills an empty Company PAN so the
compliance registers (which read the Company) show it.
"""

import re

import frappe

PAN = re.compile(r"^\d{9}$")
SETTING = "CBMS Setting"


def _clean(value):
	return (value or "").strip()


IRD_TEST_PAN = "999999999"


def compliance_pan():
	"""The seller PAN from trevo_compliance, or "" when that app is not installed, it is empty, or it is only a TEST setup.
	The IRD's test PAN (999999999) and the Test environment are for trying the tax-office link: they must never become
	the company's PAN on receipts and bills."""
	if not frappe.db.exists("DocType", SETTING):
		return ""
	pan = _clean(frappe.db.get_single_value(SETTING, "seller_pan"))
	if pan == IRD_TEST_PAN or (frappe.db.get_single_value(SETTING, "environment") or "").strip() == "Test":
		return ""
	return pan


def company_pan(company):
	"""The PAN for a company: its own, else the compliance seller PAN, else "" (a valid 9-digit one wins over an odd one)."""
	own = _clean(frappe.db.get_value("Company", company, "tax_id")) if company else ""
	seller = compliance_pan()
	if PAN.match(own):
		return own
	if PAN.match(seller):
		return seller
	return own


def pan_source(company):
	"""Where company_pan() found it: "company", "compliance" or "" (none)."""
	own = _clean(frappe.db.get_value("Company", company, "tax_id")) if company else ""
	if PAN.match(own):
		return "company"
	return "compliance" if PAN.match(compliance_pan()) else ""


def fill_company_pan(doc=None, method=None):
	"""A seller PAN in CBMS Setting fills the PAN of a company that has none. Never overwrites a PAN that is there.
	Runs when CBMS Setting is saved, and after every migrate (for a site that set it up before this rule)."""
	seller = compliance_pan()
	if not PAN.match(seller):
		return
	for company in set(frappe.get_all("Trevo Restaurant", pluck="company")):
		if company and not _clean(frappe.db.get_value("Company", company, "tax_id")):
			frappe.db.set_value("Company", company, "tax_id", seller)
