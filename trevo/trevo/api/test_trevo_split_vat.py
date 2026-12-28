"""Splitting a bill keeps the VAT right: the split-off bill carries VAT like the one it came from, and both parts
together hold the VAT of the whole. (The split-off bill once had no VAT rows at all.)
A split-off part is still posted to the books (Sales Invoice, then the IRD) after the bill it came from was cancelled.
(It once could not be: "Cannot link cancelled document: Split From".)

cd sites && ../env/bin/python -m trevo.trevo.api.test_trevo_split_vat <site>
"""

import sys
import unittest
from unittest.mock import patch

import frappe
from frappe.utils import flt

from trevo.trevo.api.test_support import fresh_till
from trevo.trevo.api.trevo_walkin import get_walk_in_customer
from trevo.trevo.api.trevo_invoicing import make_sales_invoice_now
from trevo.trevo.doctype.trevo_order.trevo_order import cancel_order, make_invoice, split_bill, sync_order


class TestSplitVat(unittest.TestCase):
	def setUp(self):
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		self.jobs = patch("frappe.enqueue")
		self.jobs.start()
		frappe.set_user("Administrator")
		frappe.db.savepoint("t")
		self.branch = frappe.get_all("Trevo Restaurant", pluck="branch", order_by="creation, name", limit=1)[0]
		self.profile = frappe.get_doc("POS Profile", frappe.db.get_value("POS Profile", {"disabled": 0, "branch": self.branch}))
		self.pins = [
			patch("trevo.trevo.doctype.trevo_order.trevo_order.getBranch", lambda: self.branch),
			patch("trevo.trevo_pos.api.getBranch", lambda: self.branch),
		]
		for pin in self.pins:
			pin.start()
		fresh_till(self.profile.name)
		self.customer = get_walk_in_customer(self.profile.name)
		self.dishes = [
			r[0]
			for r in frappe.db.sql(
				"""SELECT ip.item_code FROM `tabItem Price` ip JOIN `tabTrevo Menu Item` mi ON mi.item = ip.item_code
				JOIN tabItem i ON i.name = ip.item_code WHERE ip.price_list = %s AND ip.price_list_rate > 0 AND i.disabled = 0
				GROUP BY ip.item_code LIMIT 2""",
				self.profile.selling_price_list,
			)
		]
		self.assertEqual(len(self.dishes), 2)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.db.commit = self.commit
		for pin in self.pins:
			pin.stop()
		self.jobs.stop()
		frappe.clear_cache()

	def _order(self):
		r = sync_order(
			items=[{"item": d, "item_name": d, "qty": 2, "rate": 1} for d in self.dishes], cashier="Administrator",
			owner="Administrator", mode_of_payment="Cash", customer=self.customer, no_of_pax=1, last_invoice=None,
			waiter="Administrator", pos_profile=self.profile.name, order_type="Take Away", client_request_id=frappe.generate_hash(),
		)
		return frappe.get_doc("POS Invoice", r["name"] if isinstance(r, dict) else r.name)

	def test_the_split_off_bill_carries_vat_and_the_vat_adds_up(self):
		whole = self._order()
		if not flt(whole.total_taxes_and_charges):
			self.skipTest("this site's bills carry no VAT")
		vat, total = flt(whole.total_taxes_and_charges), flt(whole.grand_total)
		line = whole.items[0]
		out = split_bill(whole.name, [{"name": line.name, "qty": 1}])
		a = frappe.get_doc("POS Invoice", out["source_invoice"])
		b = frappe.get_doc("POS Invoice", out["new_invoice"])
		self.assertTrue(b.taxes, "the split-off bill has VAT rows")
		self.assertEqual([t.account_head for t in b.taxes], [t.account_head for t in a.taxes])
		self.assertGreater(flt(b.total_taxes_and_charges), 0)
		self.assertAlmostEqual(flt(a.grand_total) + flt(b.grand_total), total, delta=0.01)
		self.assertAlmostEqual(flt(a.total_taxes_and_charges) + flt(b.total_taxes_and_charges), vat, delta=0.02)
		for part in (a, b):  # each part has the same VAT share of its total as the whole bill
			self.assertAlmostEqual(flt(part.total_taxes_and_charges) / flt(part.grand_total), vat / total, delta=0.002)

	def test_a_paid_split_part_is_posted_after_its_original_was_cancelled(self):
		whole = self._order()
		out = split_bill(whole.name, [{"name": whole.items[0].name, "qty": 1}])
		cancel_order(out["source_invoice"], "Guest left")
		self.assertEqual(frappe.db.get_value("POS Invoice", out["source_invoice"], "docstatus"), 2)
		part = frappe.get_doc("POS Invoice", out["new_invoice"])
		make_invoice(customer=self.customer, payments=[{"mode_of_payment": "Cash", "amount": part.rounded_total or part.grand_total}],
		             cashier="Administrator", pos_profile=self.profile.name, owner="Administrator", invoice=part.name)
		make_sales_invoice_now(part.name)  # the job that runs right after payment
		si = frappe.db.get_value("POS Invoice", part.name, "consolidated_invoice")
		self.assertTrue(si, "the paid split-off part became a Sales Invoice (books and IRD)")
		self.assertEqual(frappe.db.get_value("Sales Invoice", si, "docstatus"), 1)


if __name__ == "__main__":
	frappe.init(sys.argv.pop(1))
	frappe.connect()
	with patch("frappe.publish_realtime"):
		unittest.main(verbosity=2)
