"""The Desk page "websocket-print" is gone: printing is done by the React POS (QZ Tray, network printer or the
browser print dialog), not by a Desk tab that listened for a realtime message. Remove the Page record that old
sites still have. Safe to run again."""

import frappe


def execute():
	if frappe.db.exists("Page", "websocket-print"):
		frappe.delete_doc("Page", "websocket-print", ignore_permissions=True, force=True)
