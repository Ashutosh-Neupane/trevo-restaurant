"""Who may ask the server to sign a QZ print job, and that the old Desk print endpoints are gone.
cd sites && ../env/bin/python -W ignore -m trevo.trevo.api.test_trevo_print <site>
"""

import sys
import unittest
from unittest.mock import patch

import frappe

from trevo.trevo.api import trevo_print


class TestTrevoPrintSigning(unittest.TestCase):
	def tearDown(self):
		frappe.set_user("Administrator")

	def test_signing_roles_cover_everyone_who_prints(self):
		# Waiters (Captain) print estimates, so they must be able to ask for a QZ signature.
		for role in ("Trevo Admin", "Trevo Manager", "Trevo Cashier", "Trevo Captain", "System Manager"):
			self.assertIn(role, trevo_print.QZ_SIGNING_ROLES)

	def test_signing_roles_do_not_include_kitchen_or_guests(self):
		for role in ("Guest", "All", "Trevo Kitchen"):
			self.assertNotIn(role, trevo_print.QZ_SIGNING_ROLES)

	def test_a_guest_is_refused(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			trevo_print.signature_promise("hello")

	def test_a_user_without_a_till_role_is_refused(self):
		with patch.object(trevo_print.frappe, "get_roles", return_value=["Customer"]):
			with self.assertRaises(frappe.PermissionError):
				trevo_print.signature_promise("hello")

	def test_an_empty_payload_is_refused(self):
		with patch.object(trevo_print.frappe, "get_roles", return_value=["Trevo Cashier"]):
			with self.assertRaises(frappe.ValidationError):
				trevo_print.signature_promise("")

	def test_old_desk_print_endpoints_are_gone(self):
		# The Desk print scripts that called these were removed; the React POS never used them.
		self.assertFalse(hasattr(trevo_print, "print_pos_page"))
		from trevo.trevo.doctype.trevo_order import trevo_order

		self.assertFalse(hasattr(trevo_order, "release_tables_after_print"))


if __name__ == "__main__":
	frappe.init(site=sys.argv[1])
	frappe.connect()
	unittest.main(argv=["x"])
