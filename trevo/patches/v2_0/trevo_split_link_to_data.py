"""POS Invoice "Split From" and "Merged POS Invoice" become plain text instead of Links.

ERPNext re-saves every bill while posting it as a Sales Invoice, and that save refuses a Link to a cancelled bill.
So a split-off part that was paid, after the bill it came from was cancelled, could never be posted: it stayed out of
the books and was never sent to the IRD (error "Cannot link cancelled document: Split From"). The values are kept.
Bills already stuck that way are posted again here."""

import frappe

FIELDS = ("POS Invoice-custom_split_from", "POS Invoice-custom_merged_pos_invoice")


def execute():
	for name in FIELDS:
		if frappe.db.exists("Custom Field", name):
			frappe.db.set_value("Custom Field", name, {"fieldtype": "Data", "options": None}, update_modified=False)
	frappe.clear_cache(doctype="POS Invoice")
	frappe.db.commit()  # a failed retry below rolls back; the field change must stay

	from trevo.trevo.api.trevo_invoicing import make_sales_invoice_now

	stuck = frappe.db.sql_list(
		"""SELECT name FROM `tabPOS Invoice` WHERE docstatus = 1 AND IFNULL(consolidated_invoice, '') = ''
		AND (IFNULL(custom_split_from, '') != '' OR IFNULL(custom_merged_pos_invoice, '') != '')"""
	)
	for name in stuck:
		make_sales_invoice_now(name)
		frappe.db.commit()
