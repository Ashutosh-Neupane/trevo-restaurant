"""The top of a printed bill follows the data: the branch's own name, address and phone, the company name, the PAN.
Nothing is typed into a print format. Rolled back:
cd sites && ../env/bin/python -W ignore -m trevo.trevo.api.test_trevo_receipt_header <site>
"""

import sys
import unittest

import frappe

from trevo.trevo.api.trevo_receipt_header import restaurant_of, trevo_receipt_header


class TestReceiptHeader(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		frappe.db.savepoint("rh")
		rows = frappe.get_all("POS Invoice", filters={"docstatus": 1, "is_return": 0, "branch": ["is", "set"]}, pluck="name", limit=1)
		if not rows:
			self.skipTest("no paid bill with a branch on this site yet")
		self.doc = frappe.get_doc("POS Invoice", rows[0])
		self.restaurant = restaurant_of(self.doc)
		if not self.restaurant:
			self.skipTest("the bill's branch has no restaurant")

	def tearDown(self):
		frappe.db.rollback()
		frappe.db.commit = self.commit

	def _address(self, line1, city, phone):
		a = frappe.get_doc({"doctype": "Address", "address_title": "ZZ receipt " + line1, "address_type": "Billing", "address_line1": line1, "city": city, "phone": phone, "country": "Nepal"})
		a.insert(ignore_permissions=True)
		return a.name

	def test_a_branch_prints_its_own_address_and_phone(self):
		frappe.db.set_value("Trevo Restaurant", self.restaurant, "address", self._address("Zz Test Road 7", "Khaling", "9800000001"))
		h = trevo_receipt_header(self.doc)
		self.assertEqual(h["name"], self.restaurant)
		self.assertEqual(h["address"], "Zz Test Road 7, Khaling")
		self.assertEqual(h["phone"], "9800000001")
		html = frappe.get_print("POS Invoice", self.doc.name, "Trevo Receipt")
		self.assertIn("Zz Test Road 7, Khaling", html)
		self.assertIn("9800000001", html)

	def test_changing_the_address_changes_the_next_receipt(self):
		frappe.db.set_value("Trevo Restaurant", self.restaurant, "address", self._address("First Street 1", "Patan", "9811111111"))
		self.assertIn("First Street 1", frappe.get_print("POS Invoice", self.doc.name, "Trevo Receipt"))
		frappe.db.set_value("Trevo Restaurant", self.restaurant, "address", self._address("Second Street 2", "Lalitpur", "9822222222"))
		html = frappe.get_print("POS Invoice", self.doc.name, "Trevo Receipt")
		self.assertIn("Second Street 2", html)
		self.assertNotIn("First Street 1", html)

	def test_two_branches_print_two_different_headers(self):
		others = frappe.get_all("Trevo Restaurant", filters={"name": ["!=", self.restaurant]}, fields=["name", "branch"], limit=1)
		if not others:
			self.skipTest("only one branch on this site")
		other = others[0]
		frappe.db.set_value("Trevo Restaurant", other.name, "address", self._address("Other Road 9", "Lakeside", "9833333333"))
		frappe.db.set_value("Trevo Restaurant", self.restaurant, "address", self._address("Home Road 1", "Patan", "9844444444"))
		mine = trevo_receipt_header(self.doc)
		self.doc.restaurant = None  # a take-away bill carries only its branch
		self.doc.branch = other.branch
		theirs = trevo_receipt_header(self.doc)
		self.assertEqual(theirs["name"], other.name)
		self.assertEqual(theirs["address"], "Other Road 9, Lakeside")
		self.assertEqual(mine["address"], "Home Road 1, Patan")
		self.assertNotEqual(mine["name"], theirs["name"])

	def test_the_company_name_is_a_second_line_only_when_it_differs_from_the_branch(self):
		company = self.doc.company
		frappe.db.set_value("Company", company, "company_name", "Zz Hospitality Pvt Ltd")
		self.assertEqual(trevo_receipt_header(self.doc)["company"], "Zz Hospitality Pvt Ltd")
		self.assertIn("Zz Hospitality Pvt Ltd", frappe.get_print("POS Invoice", self.doc.name, "Trevo Receipt"))
		frappe.db.set_value("Company", company, "company_name", self.restaurant)
		self.assertEqual(trevo_receipt_header(self.doc)["company"], "", "the same name is not printed twice")

	def test_the_pan_follows_the_company_and_then_the_tax_office_settings(self):
		company = self.doc.company
		frappe.db.set_value("Company", company, "tax_id", "123456789")
		self.assertEqual(trevo_receipt_header(self.doc)["pan"], "123456789")
		self.assertIn("123456789", frappe.get_print("POS Invoice", self.doc.name, "Trevo Receipt"))
		frappe.db.set_value("Company", company, "tax_id", "987654321")
		self.assertEqual(trevo_receipt_header(self.doc)["pan"], "987654321")

	def test_a_branch_without_an_address_uses_the_one_on_the_bill_and_a_bill_without_a_branch_the_company(self):
		frappe.db.set_value("Trevo Restaurant", self.restaurant, "address", None)
		self.doc.company_address_display = "<b>Company Road 5</b><br>Kathmandu"
		self.assertIn("Company Road 5", trevo_receipt_header(self.doc)["address"])
		self.doc.restaurant = None
		self.doc.branch = None
		self.doc.pos_profile = None
		h = trevo_receipt_header(self.doc)
		self.assertEqual(h["name"], frappe.db.get_value("Company", self.doc.company, "company_name"))

	def test_the_estimate_before_payment_shows_the_branch_too(self):
		frappe.db.set_value("Trevo Restaurant", self.restaurant, "address", self._address("Estimate Road 3", "Khaling", "9855555555"))
		html = frappe.get_print("POS Invoice", self.doc.name, "Trevo Estimate")
		self.assertIn(self.restaurant.upper(), html.upper())
		self.assertIn("Estimate Road 3, Khaling", html)

	def test_the_formats_have_nothing_typed_in(self):
		import glob, os

		root = os.path.join(frappe.get_app_path("trevo"), "trevo", "print_format")
		for path in glob.glob(os.path.join(root, "*", "*.json")):
			text = open(path).read().lower()
			for word in ("saathimart", "khaling", "company_doc"):
				self.assertNotIn(word, text, f"{os.path.basename(path)} has {word!r} typed in")


if __name__ == "__main__":
	frappe.init(site=sys.argv[1])
	frappe.connect()
	unittest.main(argv=["x"])
