"""The card-terminal hook was only an interface with no vendor behind it, and no screen used it. Remove its two
doctypes, but only when they hold no records: a site that did store something keeps it."""

import frappe


def execute():
	for doctype in ("Trevo Payment Terminal Transaction", "Trevo Payment Terminal"):
		if not frappe.db.exists("DocType", doctype):
			continue
		if frappe.db.count(doctype):
			continue
		frappe.delete_doc("DocType", doctype, force=True, ignore_missing=True)
