"""Ready to open? reads the site and never changes it.

cd sites && ../env/bin/python -m trevo.trevo.api.test_trevo_readiness <site>   (a copy, never the real site)
"""

import sys
import unittest
from unittest.mock import patch

import frappe

from trevo.trevo.api import trevo_readiness as r

IDS = {"pan", "ird", "series", "vat", "tables", "kitchens", "sample", "menu", "recipes", "fonepay", "day-end", "fiscal", "backup", "https", "scheduler"}


class TestReadiness(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def lines(self):
		return {x["id"]: x for x in r.get_readiness()["lines"]}

	def test_every_line_is_complete_and_counts_add_up(self):
		res = r.get_readiness()
		self.assertTrue(IDS <= {x["id"] for x in res["lines"]})
		for x in res["lines"]:
			self.assertIn(x["status"], ("ok", "todo", "info"), x["id"])
			self.assertTrue(x["title"] and x["detail"], x["id"])
		self.assertEqual(res["todo"], sum(x["status"] == "todo" for x in res["lines"]))
		self.assertEqual(res["done"], sum(x["status"] == "ok" for x in res["lines"]))
		self.assertEqual(res["ready"], res["todo"] == 0)
		self.assertEqual(res["total"], len(res["lines"]))

	VAT_ON = {"mode": "included", "rate": 13, "template": "x"}
	VAT_OFF = {"mode": "off", "rate": 0, "template": None}

	def test_a_missing_pan_is_a_todo_when_vat_is_on_and_nine_digits_are_ok(self):
		company = frappe.db.get_value("Trevo Restaurant", {}, "company")
		with patch("trevo.trevo.api.trevo_tax.get_tax_settings", return_value=self.VAT_ON):
			frappe.db.set_value("Company", company, "tax_id", "")
			self.assertEqual(self.lines()["pan"]["status"], "todo")
			frappe.db.set_value("Company", company, "tax_id", "123456789")
			self.assertEqual(self.lines()["pan"]["status"], "ok")
			frappe.db.set_value("Company", company, "tax_id", "12AB")
			self.assertEqual(self.lines()["pan"]["status"], "todo")

	def test_a_missing_pan_is_only_information_while_vat_is_off(self):
		company = frappe.db.get_value("Trevo Restaurant", {}, "company")
		frappe.db.set_value("Company", company, "tax_id", "")
		with patch("trevo.trevo.api.trevo_tax.get_tax_settings", return_value=self.VAT_OFF):
			line = self.lines()["pan"]
		self.assertEqual(line["status"], "info")
		self.assertIn("Fine while VAT is off", line["detail"])

	def test_the_compliance_seller_pan_counts_when_the_company_has_none(self):
		if not frappe.db.exists("DocType", "CBMS Setting"):
			self.skipTest("trevo_compliance is not installed")
		company = frappe.db.get_value("Trevo Restaurant", {}, "company")
		frappe.db.set_value("Company", company, "tax_id", "")
		frappe.db.set_single_value("CBMS Setting", {"seller_pan": "222222222", "environment": "Live"})
		with patch("trevo.trevo.api.trevo_tax.get_tax_settings", return_value=self.VAT_ON):
			line = self.lines()["pan"]
		self.assertEqual(line["status"], "ok")
		self.assertIn("222222222", line["detail"])

	def test_branches_that_share_a_bill_prefix_are_a_todo(self):
		rests = frappe.get_all("Trevo Restaurant", pluck="name", order_by="creation asc")
		if len(rests) < 2:
			self.skipTest("one branch only")
		a, b = rests[:2]
		frappe.db.set_value("Trevo Restaurant", a, "invoice_series_prefix", "ZZ-")
		frappe.db.set_value("Trevo Restaurant", b, "invoice_series_prefix", "YY-")
		frappe.db.set_value("Trevo Restaurant", a, "aggregator_series_prefix", "ZA-")
		frappe.db.set_value("Trevo Restaurant", b, "aggregator_series_prefix", "YA-")
		frappe.db.set_value("POS Profile", {"restaurant": a}, "custom_kot_naming_series", "ZK-")
		frappe.db.set_value("POS Profile", {"restaurant": b}, "custom_kot_naming_series", "YK-")
		self.assertEqual(self.lines()["series"]["status"], "ok")
		frappe.db.set_value("Trevo Restaurant", b, "aggregator_series_prefix", "ZA-")
		line = self.lines()["series"]
		self.assertEqual(line["status"], "todo")
		self.assertIn("delivery-app prefix ZA-", line["detail"])

	def test_branches_on_two_companies_are_a_todo(self):
		self.assertNotIn("one_company", self.lines(), "one company: nothing to say")
		rests = frappe.get_all("Trevo Restaurant", pluck="name", order_by="creation desc")
		if len(rests) < 2:
			self.skipTest("needs two branches")
		frappe.db.set_value("Trevo Restaurant", rests[0], "company", "Zz Other Company")
		line = self.lines()["one_company"]
		self.assertEqual(line["status"], "todo")
		self.assertIn("Zz Other Company", line["detail"])

	def test_no_pan_means_no_tax_office_sending_and_that_is_only_information(self):
		company = frappe.db.get_value("Trevo Restaurant", {}, "company")
		frappe.db.set_value("Company", company, "tax_id", None)
		line = self.lines()["ird"]
		self.assertEqual(line["status"], "info")
		self.assertIn("No PAN", line["detail"])

	def test_auto_sync_on_with_another_seller_pan_is_a_todo(self):
		if not frappe.db.exists("DocType", "CBMS Setting"):
			self.skipTest("trevo_compliance is not installed")
		company = frappe.db.get_value("Trevo Restaurant", {}, "company")
		frappe.db.set_value("Company", company, "tax_id", "123456789")
		frappe.db.set_single_value("CBMS Setting", {"auto_sync_on_submit": 1, "seller_pan": "987654321", "environment": "Live"})
		self.assertEqual(self.lines()["ird"]["status"], "todo")
		frappe.db.set_single_value("CBMS Setting", "seller_pan", "123456789")
		self.live_settings()
		self.assertEqual(self.lines()["ird"]["status"], "ok")

	def live_settings(self, **kw):
		s = frappe.get_doc("CBMS Setting")
		s.update({"environment": "Live", "base_url": "https://cbapi.ird.gov.np", "user_name": "myshop", "password": "x", "seller_pan": "123456789", "auto_sync_on_submit": 1, **kw})
		s.save()

	def ird_ready(self):
		if not frappe.db.exists("DocType", "CBMS Setting"):
			self.skipTest("trevo_compliance is not installed")
		company = frappe.db.get_value("Trevo Restaurant", {}, "company")
		frappe.db.set_value("Company", company, "tax_id", "123456789")

	def test_a_till_that_merges_bills_at_day_close_is_a_todo_when_sending_is_on(self):
		self.ird_ready()
		self.live_settings()
		profile = frappe.db.get_value("POS Profile", {"disabled": 0}, "name")
		frappe.db.set_value("POS Profile", profile, "custom_sales_invoice_timing", "At day close")
		line = self.lines()["ird"]
		self.assertEqual(line["status"], "todo")
		self.assertIn("each bill", line["detail"])
		frappe.db.set_value("POS Profile", profile, "custom_sales_invoice_timing", "Right after payment")
		for other in frappe.get_all("POS Profile", filters={"disabled": 0}, pluck="name"):
			frappe.db.set_value("POS Profile", other, "custom_sales_invoice_timing", "Right after payment")
		self.assertEqual(self.lines()["ird"]["status"], "ok")

	def test_the_test_server_is_information_not_a_green_tick(self):
		self.ird_ready()
		self.live_settings(environment="Test", seller_pan="123456789")
		line = self.lines()["ird"]
		self.assertEqual(line["status"], "info")
		self.assertIn("TEST server", line["detail"])

	def test_the_ird_test_login_on_live_is_a_todo(self):
		self.ird_ready()
		self.live_settings(user_name="Test_CBMS")
		line = self.lines()["ird"]
		self.assertEqual(line["status"], "todo")
		self.assertIn("test login", line["detail"])

	def test_bills_stuck_unsent_are_a_todo(self):
		self.ird_ready()
		self.live_settings()
		bill = frappe.db.get_value("Sales Invoice", {"docstatus": 1}, "name")
		if not bill:
			self.skipTest("no submitted Sales Invoice")
		frappe.db.set_value("Sales Invoice", bill, {"custom_cbms_status": "Failed", "custom_cbms_error": "Error 104"})
		for i in range(3):
			frappe.get_doc({"doctype": "CBMS Logs", "reference_doctype": "Sales Invoice", "reference_name": bill, "status": "Failed", "action": "Invoice"}).insert(ignore_permissions=True)
		line = self.lines()["ird"]
		self.assertEqual(line["status"], "todo")
		self.assertIn("could not be sent", line["detail"])

	def test_sample_dishes_block_going_live(self):
		self.assertEqual(self.lines()["sample"]["status"], "todo" if frappe.db.exists("Trevo Sample Record", {"ref_doctype": "Item"}) else "ok")

	def test_an_old_or_missing_backup_is_a_todo(self):
		with patch.object(r, "newest_backup_age_days", return_value=None):
			self.assertEqual(self.lines()["backup"]["status"], "todo")
		with patch.object(r, "newest_backup_age_days", return_value=5.0):
			self.assertEqual(self.lines()["backup"]["status"], "todo")
		with patch.object(r, "newest_backup_age_days", return_value=0.3):
			self.assertEqual(self.lines()["backup"]["status"], "ok")

	def test_a_plain_http_address_on_the_internet_is_a_todo(self):
		with patch.object(r, "get_url", return_value="http://shop.example.com"):
			self.assertEqual(self.lines()["https"]["status"], "todo")
		with patch.object(r, "get_url", return_value="https://shop.example.com"):
			self.assertEqual(self.lines()["https"]["status"], "ok")
		with patch.object(r, "get_url", return_value="http://trevo-e2e.localhost:8050"):
			self.assertEqual(self.lines()["https"]["status"], "info")

	def test_a_role_nobody_has_is_a_todo(self):
		real = frappe.db.sql

		def nobody(query, *a, **k):
			return [[0]] if "Has Role" in query else real(query, *a, **k)

		with patch.object(frappe.db, "sql", side_effect=nobody):
			self.assertEqual(self.lines()["role-Trevo Kitchen"]["status"], "todo")

	def test_an_ingredient_with_no_price_is_a_todo(self):
		if "recipes" not in self.lines():
			self.skipTest("the site has no dishes yet")
		with patch("trevo.trevo.api.trevo_stock.unpriced_ingredients", return_value=["Saffron", "Cardamom"]):
			line = self.lines()["ingredient_prices"]
		self.assertEqual(line["status"], "todo")
		self.assertIn("2 ingredients have no price", line["detail"])
		self.assertIn("profit is too high", line["detail"])
		with patch("trevo.trevo.api.trevo_stock.unpriced_ingredients", return_value=[]):
			self.assertEqual(self.lines()["ingredient_prices"]["status"], "ok")

	def test_only_managers_may_look(self):
		with patch("frappe.get_roles", return_value=["Trevo Captain"]):
			frappe.set_user("Guest")
			with self.assertRaises(frappe.PermissionError):
				r.get_readiness()

	def test_it_changes_nothing(self):
		before = frappe.db.sql("select count(*) from `tabVersion`")[0][0], frappe.db.count("Trevo Menu Item")
		r.get_readiness()
		self.assertEqual((frappe.db.sql("select count(*) from `tabVersion`")[0][0], frappe.db.count("Trevo Menu Item")), before)


if __name__ == "__main__":
	frappe.init(site=sys.argv[1], sites_path=".")
	frappe.connect()
	result = unittest.main(argv=[sys.argv[0]], exit=False, verbosity=1).result
	frappe.destroy()
	sys.exit(0 if result.wasSuccessful() else 1)
