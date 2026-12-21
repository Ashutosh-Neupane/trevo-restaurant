"""Security rules that must not slip back. Rolled back:
cd sites && ../env/bin/python -W ignore -m trevo.trevo.api.test_trevo_security <site>   (a throwaway copy)
"""

import importlib
import inspect
import os
import sys
import unittest

import frappe

# The only server endpoints a person who is not signed in may call: the guest QR ordering screens, the public menu and the site name.
GUEST_ENDPOINTS = {
	"trevo.trevo.api.self_ordering": {
		"add_customer_items", "assign_device_table", "cancel_pending_order", "create_payment_request", "get_customer_menu",
		"get_customer_order", "get_ordering_context", "get_payment_status", "request_bill", "share_payment_link",
	},
	"trevo.trevo.api.trevo_kot_display": {"get_site_name"},
	"trevo.trevo.api.trevo_menu": {"get_public_menu"},
}
EMAIL = "zz.security.cashier@example.com"


class TestSecurity(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		frappe.db.savepoint("sec")
		if not frappe.db.exists("User", EMAIL):
			frappe.get_doc(
				{"doctype": "User", "email": EMAIL, "first_name": "Zz Cashier", "send_welcome_email": 0, "user_type": "System User", "roles": [{"role": "Trevo Cashier"}]}
			).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.db.commit = self.commit

	def test_only_the_expected_endpoints_are_open_to_guests(self):
		app_root = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))  # .../trevo (the app folder)
		found = {}
		for d, _, files in os.walk(app_root):
			if any(x in d for x in ("__pycache__", "/public", "node_modules", "/patches", "/tests")):
				continue
			for f in files:
				if not f.endswith(".py") or f.startswith(("test_", "__")):
					continue
				rel = os.path.relpath(os.path.join(d, f), os.path.dirname(app_root))[:-3].replace("/", ".")
				try:
					mod = importlib.import_module(rel)
				except Exception:
					continue
				for name, fn in inspect.getmembers(mod, inspect.isfunction):
					if fn.__module__ == rel and fn in frappe.guest_methods:
						found.setdefault(rel, set()).add(name)
		self.assertEqual(found, GUEST_ENDPOINTS, "a guest endpoint was added or removed: review it before changing this list")

	def test_a_cashier_cannot_create_a_user_or_change_the_setup(self):
		from trevo.trevo.api.minimal import business_setup

		frappe.set_user(EMAIL)
		with self.assertRaises(frappe.PermissionError):
			business_setup.create_setup_user("zz.evil@example.com", "Evil", "Passw0rd!x", "System Manager")
		with self.assertRaises(frappe.PermissionError):
			business_setup.submit_configure_data({})
		frappe.set_user("Administrator")
		self.assertFalse(frappe.db.exists("User", "zz.evil@example.com"))

	def test_even_the_owner_cannot_make_a_setup_user_with_an_owner_role(self):
		from trevo.trevo.api.minimal import business_setup

		with self.assertRaises(frappe.ValidationError):
			business_setup.create_setup_user("zz.evil2@example.com", "Evil", "Passw0rd!x", "System Manager")
		out = business_setup.create_setup_user("zz.ok.user@example.com", "Ok", "Passw0rd!x1", "Trevo Cashier")
		self.assertEqual(out["status"], "created")

	def test_a_cashier_sees_only_their_own_user_record_but_can_still_pick_a_captain(self):
		from trevo.trevo.api import trevo_staff

		other = frappe.get_all("User", filters={"name": ["not in", ["Administrator", "Guest", EMAIL]], "enabled": 1}, pluck="name", limit=1)[0]
		frappe.set_user(EMAIL)
		self.assertEqual(frappe.get_list("User", pluck="name"), [EMAIL], "a list shows only themselves")
		self.assertFalse(frappe.has_permission("User", "read", doc=other), "another person's record is closed")
		self.assertTrue(frappe.has_permission("User", "read", doc=EMAIL), "their own is open")
		names = trevo_staff.list_captains()
		self.assertTrue(all(set(row) == {"name", "full_name"} for row in names), "names only, nothing else about a person")
		frappe.set_user("Administrator")
		self.assertGreater(len(frappe.get_list("User", pluck="name")), 1, "the owner still sees everyone")

	def test_security_headers_are_added_and_a_server_header_is_kept(self):
		from types import SimpleNamespace

		from werkzeug.wrappers import Response

		from trevo.trevo.api.trevo_security import add_security_headers

		plain = Response("x")
		add_security_headers(response=plain, request=SimpleNamespace(scheme="http", headers={}))
		self.assertEqual(plain.headers["X-Content-Type-Options"], "nosniff")
		self.assertEqual(plain.headers["X-Frame-Options"], "SAMEORIGIN")
		self.assertNotIn("Strict-Transport-Security", plain.headers, "no HSTS over plain http")
		secure = Response("x")
		secure.headers["X-Frame-Options"] = "DENY"  # the web server's own choice stays
		add_security_headers(response=secure, request=SimpleNamespace(scheme="http", headers={"X-Forwarded-Proto": "https"}))
		self.assertIn("max-age=", secure.headers["Strict-Transport-Security"])
		self.assertEqual(secure.headers["X-Frame-Options"], "DENY")

	def test_a_guest_cannot_list_captains(self):
		from trevo.trevo.api import trevo_staff

		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			trevo_staff.list_captains()


if __name__ == "__main__":
	frappe.init(site=sys.argv[1])
	frappe.connect()
	unittest.main(argv=["x"])
