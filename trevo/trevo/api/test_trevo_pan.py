"""Where the PAN comes from: the company's own, else the seller PAN of the trevo_compliance app.
cd sites && ../env/bin/python -W ignore -m trevo.trevo.api.test_trevo_pan <site>   (a copy, never the real site)
"""

import sys
import unittest

import frappe

from trevo.trevo.api import trevo_pan, trevo_restaurant_details as details


class TestPan(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("DocType", "CBMS Setting"):
			self.skipTest("trevo_compliance is not installed")
		self.company = frappe.db.get_value("Trevo Restaurant", {}, "company")

	def tearDown(self):
		frappe.db.rollback()

	def _set(self, company_pan, seller_pan):
		frappe.db.set_value("Company", self.company, "tax_id", company_pan)
		frappe.db.set_single_value("CBMS Setting", "seller_pan", seller_pan)
		frappe.db.set_single_value("CBMS Setting", "environment", "Live")  # a Test setup is not a real PAN (tests below)

	def test_the_ird_test_pan_is_never_the_company_pan(self):
		self._set("", "999999999")
		self.assertEqual(trevo_pan.company_pan(self.company), "")
		self.assertEqual(trevo_pan.pan_source(self.company), "")
		self.assertEqual(trevo_pan.compliance_pan(), "")

	def test_a_test_environment_is_never_the_company_pan(self):
		self._set("", "222222222")
		frappe.db.set_single_value("CBMS Setting", "environment", "Test")
		self.assertEqual(trevo_pan.company_pan(self.company), "")
		self.assertEqual(trevo_pan.pan_source(self.company), "")

	def test_saving_the_test_login_does_not_write_a_pan_on_the_company(self):
		frappe.db.set_value("Company", self.company, "tax_id", "")
		s = frappe.get_doc("CBMS Setting")
		s.update({"environment": "Test", "seller_pan": "999999999"})
		s.save()
		self.assertFalse(frappe.db.get_value("Company", self.company, "tax_id"))

	def test_the_company_pan_wins(self):
		self._set("111111111", "222222222")
		self.assertEqual(trevo_pan.company_pan(self.company), "111111111")
		self.assertEqual(trevo_pan.pan_source(self.company), "company")

	def test_with_no_company_pan_the_compliance_seller_pan_is_used(self):
		self._set("", "222222222")
		self.assertEqual(trevo_pan.company_pan(self.company), "222222222")
		self.assertEqual(trevo_pan.pan_source(self.company), "compliance")

	def test_no_pan_anywhere_is_empty_and_never_an_error(self):
		self._set("", "")
		self.assertEqual(trevo_pan.company_pan(self.company), "")
		self.assertEqual(trevo_pan.pan_source(self.company), "")

	def test_an_odd_seller_pan_is_not_taken(self):
		self._set("", "12AB")
		self.assertEqual(trevo_pan.pan_source(self.company), "")

	def test_saving_a_seller_pan_fills_an_empty_company_pan_and_never_overwrites(self):
		self._set("", "222222222")
		trevo_pan.fill_company_pan()
		self.assertEqual(frappe.db.get_value("Company", self.company, "tax_id"), "222222222")
		self._set("111111111", "333333333")
		trevo_pan.fill_company_pan()
		self.assertEqual(frappe.db.get_value("Company", self.company, "tax_id"), "111111111")

	def test_the_bill_shows_the_compliance_pan_when_the_company_has_none(self):
		bill = frappe.get_all("POS Invoice", filters={"docstatus": 1, "is_return": 0}, pluck="name", limit=1)
		if not bill:
			self.skipTest("no paid bill on this site yet")
		self._set("", "222222222")
		self.assertIn("PAN No.: 222222222", frappe.get_print("POS Invoice", bill[0], "Trevo Receipt"))
		self._set("", "")
		self.assertNotIn("PAN No.:", frappe.get_print("POS Invoice", bill[0], "Trevo Receipt"))


class TestTaxOfficeFromRestaurantDetails(unittest.TestCase):
	"""Restaurant details is the one place: it fills the trevo_compliance (CBMS) setup too."""

	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("DocType", "CBMS Setting"):
			self.skipTest("trevo_compliance is not installed")
		self.branch = frappe.db.get_value("Trevo Restaurant", {}, "branch")

	def tearDown(self):
		frappe.db.rollback()

	def _cbms(self):
		return frappe.get_single("CBMS Setting")

	def test_the_pan_is_saved_on_the_company_and_as_the_seller_pan(self):
		out = details.save_details(self.branch, pan="123456789")
		self.assertEqual(out["pan"], "123456789")
		self.assertEqual(self._cbms().seller_pan, "123456789")

	def test_the_screen_gets_the_setup_but_never_the_password(self):
		details.save_details(self.branch, pan="123456789", tax_office={"environment": "Test", "user_name": "ird_user", "password": "s3cret"})
		out = details.get_details(self.branch)["tax_office"]
		self.assertEqual((out["environment"], out["user_name"], out["has_password"]), ("Test", "ird_user", True))
		self.assertNotIn("s3cret", str(out))

	def test_a_blank_password_keeps_the_saved_one(self):
		details.save_details(self.branch, pan="123456789", tax_office={"user_name": "u", "password": "s3cret"})
		details.save_details(self.branch, pan="123456789", tax_office={"user_name": "u", "password": ""})
		self.assertTrue(details.get_details(self.branch)["tax_office"]["has_password"])

	def test_auto_send_needs_a_pan_a_user_and_a_password(self):
		with self.assertRaises(frappe.ValidationError):
			details.save_details(self.branch, pan="123456789", tax_office={"user_name": "", "auto_sync": 1})
		details.save_details(self.branch, pan="123456789", tax_office={"user_name": "u", "password": "p", "auto_sync": 1})
		self.assertEqual(details.get_details(self.branch)["tax_office"]["auto_sync"], 1)

	def test_clearing_the_pan_turns_auto_send_off_and_is_not_an_error(self):
		details.save_details(self.branch, pan="123456789", tax_office={"user_name": "u", "password": "p", "auto_sync": 1})
		out = details.save_details(self.branch, pan="", tax_office={"auto_sync": 1})
		self.assertEqual(out["tax_office"]["auto_sync"], 0)
		self.assertEqual(out["pan"], "")

	def test_a_wrong_environment_or_pan_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			details.save_details(self.branch, pan="123456789", tax_office={"environment": "Maybe"})
		with self.assertRaises(frappe.ValidationError):
			details.save_details(self.branch, pan="12AB")

	def test_kitchen_ticket_prefix_and_own_tax_series_are_saved_per_branch(self):
		out = details.save_details(self.branch, pan="123456789", series={"kot_prefix": "ZZ-KOT-", "own_tax_series": 1})
		self.assertEqual((out["series"]["kot_prefix"], out["series"]["own_tax_series"]), ("ZZ-KOT-", 1))
		profiles = frappe.get_all("POS Profile", filters={"branch": self.branch}, pluck="custom_kot_naming_series")
		self.assertTrue(profiles and all(p == "ZZ-KOT-" for p in profiles))

	def test_a_kitchen_ticket_prefix_of_another_branch_is_refused(self):
		others = frappe.get_all("POS Profile", filters={"branch": ("!=", self.branch), "custom_kot_naming_series": ("!=", "")}, pluck="custom_kot_naming_series")
		if not others:
			self.skipTest("only one branch with a counter")
		frappe.db.set_value("POS Profile", {"branch": ("!=", self.branch)}, "custom_kot_naming_series", "OTHER-KOT-")
		with self.assertRaises(frappe.ValidationError):
			details.save_details(self.branch, pan="123456789", series={"kot_prefix": "OTHER-KOT-"})


if __name__ == "__main__":
	frappe.init(site=sys.argv[1])
	frappe.connect()
	unittest.main(argv=["x"])
