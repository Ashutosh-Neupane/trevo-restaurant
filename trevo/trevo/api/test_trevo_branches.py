"""Add branch: one company with another cost center and its own numbers (bills, delivery-app orders, kitchen tickets).
Everything is rolled back, so it can run on a live-like site:

cd sites && ../env/bin/python -W ignore -m trevo.trevo.api.test_trevo_branches <site>
"""

import sys
import unittest

import frappe

from trevo.trevo.api import trevo_branches


class TestAddBranch(unittest.TestCase):
	def setUp(self):
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		frappe.set_user("Administrator")
		frappe.db.savepoint("t")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.db.commit = self.commit
		frappe.clear_cache()

	def _first(self):
		return frappe.get_all("Trevo Restaurant", fields=["name", "company", "branch"], order_by="creation", limit=1)[0]

	def test_same_company_gets_a_cost_center_and_keeps_the_pan(self):
		first = self._first()
		pan = frappe.db.get_value("Company", first.company, "tax_id")
		out = trevo_branches.add_branch("Zz Same Co Branch", tables=2)
		self.assertEqual(frappe.db.get_value("Trevo Restaurant", "Zz Same Co Branch", "company"), first.company)
		self.assertEqual(frappe.db.get_value("POS Profile", out["counter"], "company"), first.company)
		self.assertTrue(frappe.db.exists("Cost Center", {"company": first.company, "cost_center_name": "Zz Same Co Branch"}))
		self.assertEqual(frappe.db.get_value("Company", first.company, "tax_id"), pan)

	def test_a_branch_never_makes_a_company(self):
		first = self._first()
		companies = frappe.db.count("Company")
		out = trevo_branches.add_branch("Zz One Co Branch", tables=2)
		self.assertEqual(frappe.db.count("Company"), companies)
		self.assertEqual(out["company"], first.company)
		profile = frappe.get_doc("POS Profile", out["counter"])
		self.assertEqual(frappe.db.get_value("Cost Center", profile.cost_center, "company"), first.company)
		self.assertEqual(frappe.db.get_value("Warehouse", profile.warehouse, "company"), first.company)
		self.assertEqual(frappe.db.count("Trevo Table", {"branch": "Zz One Co Branch"}), 2)

	def test_the_branch_uses_the_same_vat_as_the_first_branch(self):
		from trevo.trevo.api.trevo_tax import resolve_tax_template

		first = self._first()
		trevo_branches.add_branch("Zz Vat Branch", tables=1)
		self.assertEqual(resolve_tax_template("Zz Vat Branch"), resolve_tax_template(first.name))

	def test_asking_for_a_different_pan_is_refused_and_nothing_is_made(self):
		first = self._first()
		pan = frappe.db.get_value("Company", first.company, "tax_id")
		companies = frappe.db.count("Company")
		for extra in ({"own_company": 1, "tax_id": "987654321"}, {"tax_id": "987654321"}, {"company_name": "Zz Other"}):
			with self.assertRaises(frappe.ValidationError, msg=str(extra)):
				trevo_branches.add_branch("Zz Own Pan Cafe", tables=1, **extra)
		frappe.clear_messages()
		self.assertFalse(frappe.db.exists("Branch", "Zz Own Pan Cafe"))
		self.assertEqual(frappe.db.count("Company"), companies)
		self.assertEqual(frappe.db.get_value("Company", first.company, "tax_id"), pan)

	def test_new_branch_can_give_a_discount_even_when_the_copied_counter_cannot(self):
		first = self._first()
		src = frappe.db.get_value("POS Profile", {"branch": first.branch, "disabled": 0})
		frappe.db.set_value("POS Profile", src, "custom_enable_discount", 0)
		out = trevo_branches.add_branch("Zz Discount Cafe", tables=1)
		self.assertEqual(int(frappe.db.get_value("POS Profile", out["counter"], "custom_enable_discount")), 1)
		# the manager can still turn it off
		frappe.db.set_value("POS Profile", out["counter"], "custom_enable_discount", 0)
		self.assertEqual(int(frappe.db.get_value("POS Profile", out["counter"], "custom_enable_discount")), 0)

	def test_every_branch_counts_its_own_numbers(self):
		first = self._first()
		a = trevo_branches.add_branch("Zz Series One", tables=1)
		b = trevo_branches.add_branch("Zz Series Two", tables=1)
		rows = frappe.get_all("Trevo Restaurant", fields=["invoice_series_prefix", "aggregator_series_prefix"])
		self.assertEqual(len({r.invoice_series_prefix for r in rows}), len(rows), "bill prefixes are different")
		for out in (a, b):
			self.assertEqual(out["aggregator_prefix"], out["invoice_prefix"] + "AGG-")
			self.assertEqual(frappe.db.get_value("POS Profile", out["counter"], "custom_kot_naming_series"), out["invoice_prefix"] + "KOT-")
			self.assertEqual(int(frappe.db.get_value("POS Profile", out["counter"], "restaurant_prefix")), 1)
		self.assertNotEqual(a["aggregator_prefix"], b["aggregator_prefix"])
		self.assertNotEqual(a["kot_prefix"], b["kot_prefix"])
		self.assertNotEqual(a["aggregator_prefix"], frappe.db.get_value("Trevo Restaurant", first.name, "aggregator_series_prefix"))

	def test_a_prefix_another_branch_uses_is_refused_when_edited(self):
		first = self._first()
		out = trevo_branches.add_branch("Zz Series Three", tables=1)
		doc = frappe.get_doc("Trevo Restaurant", "Zz Series Three")
		doc.invoice_series_prefix = frappe.db.get_value("Trevo Restaurant", first.name, "invoice_series_prefix")
		with self.assertRaises(frappe.ValidationError):
			doc.save(ignore_permissions=True)
		doc.reload()
		doc.aggregator_series_prefix = "bad prefix!"
		with self.assertRaises(frappe.ValidationError):
			doc.save(ignore_permissions=True)
		doc.reload()
		doc.aggregator_series_prefix = "ZZ3-DELIVERY-"
		doc.save(ignore_permissions=True)
		self.assertEqual(out["branch"], "Zz Series Three")

	def test_a_branch_that_shares_a_prefix_from_before_can_still_be_saved(self):
		first = self._first()
		out = trevo_branches.add_branch("Zz Series Four", tables=1)
		shared = frappe.db.get_value("Trevo Restaurant", first.name, "aggregator_series_prefix")
		frappe.db.set_value("Trevo Restaurant", "Zz Series Four", "aggregator_series_prefix", shared)
		doc = frappe.get_doc("Trevo Restaurant", "Zz Series Four")
		doc.default_tax_template = doc.default_tax_template  # another field changes, the old shared prefix is left alone
		doc.save(ignore_permissions=True)
		self.assertTrue(out)

	def test_branches_that_share_numbers_get_their_own_and_the_oldest_keeps_its_own(self):
		first = self._first()
		a = trevo_branches.add_branch("Zz Share One", tables=1)
		b = trevo_branches.add_branch("Zz Share Two", tables=1)
		# the old way: every branch on the same delivery-app and kitchen-ticket prefix
		for name in ("Zz Share One", "Zz Share Two"):
			frappe.db.set_value("Trevo Restaurant", name, "aggregator_series_prefix", "AGG-")
			frappe.db.set_value("POS Profile", {"branch": name}, "custom_kot_naming_series", "KOT-")
		before_first = frappe.db.get_value("Trevo Restaurant", first.name, "aggregator_series_prefix")
		out = trevo_branches.give_own_numbers()
		self.assertTrue(out["changed"])
		aggs = frappe.get_all("Trevo Restaurant", pluck="aggregator_series_prefix")
		kots = frappe.get_all("POS Profile", filters={"disabled": 0}, pluck="custom_kot_naming_series")
		self.assertEqual(len(aggs), len(set(aggs)), "delivery-app prefixes are now different")
		self.assertEqual(len(kots), len(set(kots)), "kitchen-ticket prefixes are now different")
		self.assertEqual(frappe.db.get_value("Trevo Restaurant", first.name, "aggregator_series_prefix"), before_first)
		self.assertEqual(frappe.db.get_value("Trevo Restaurant", "Zz Share Two", "aggregator_series_prefix"), b["invoice_prefix"] + "AGG-")
		self.assertTrue(a and b)
		self.assertEqual(trevo_branches.give_own_numbers()["changed"], [], "a second tap changes nothing")


if __name__ == "__main__":
	frappe.init(site=sys.argv[1])
	frappe.connect()
	unittest.main(argv=["x"])
