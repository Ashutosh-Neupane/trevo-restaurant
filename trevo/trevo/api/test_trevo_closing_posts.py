"""Closing the till: with "Right after payment" every paid bill is its own Sales Invoice, even a bill whose background job
has not run yet. The tax office (IRD) needs each bill on its own, not one total for the day.

cd sites && ../env/bin/python -m trevo.trevo.api.test_trevo_closing_posts <site>
"""

import sys
import unittest
from unittest.mock import patch

import frappe

from trevo.trevo.api.test_support import fresh_till
from trevo.trevo.api.trevo_closing import close_session
from trevo.trevo.api.trevo_invoicing import AFTER_PAYMENT, AT_DAY_CLOSE
from trevo.trevo.api.trevo_walkin import get_walk_in_customer
from trevo.trevo.doctype.trevo_order.trevo_order import make_invoice, sync_order


class TestClosingPosts(unittest.TestCase):
	def setUp(self):
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		self.jobs = patch("frappe.enqueue")  # no background job posts a bill: all of them are "leftovers" at closing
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
		self.till = fresh_till(self.profile.name)
		self.customer = get_walk_in_customer(self.profile.name)
		self.dishes = [
			r[0]
			for r in frappe.db.sql(
				"""SELECT ip.item_code FROM `tabItem Price` ip JOIN `tabTrevo Menu Item` mi ON mi.item = ip.item_code
				JOIN tabItem i ON i.name = ip.item_code WHERE ip.price_list = %s AND ip.price_list_rate > 0 AND i.disabled = 0
				GROUP BY ip.item_code LIMIT 3""",
				self.profile.selling_price_list,
			)
		]
		self.assertEqual(len(self.dishes), 3)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.db.commit = self.commit
		for pin in self.pins:
			pin.stop()
		self.jobs.stop()
		frappe.clear_cache()

	def pay_three_bills(self):
		names = []
		for n, dish in enumerate(self.dishes):
			r = sync_order(items=[{"item": dish, "item_name": dish, "qty": n + 1, "rate": 1}], cashier="Administrator", owner="Administrator",
			               mode_of_payment="Cash", customer=self.customer, no_of_pax=1, last_invoice=None, waiter="Administrator",
			               pos_profile=self.profile.name, order_type="Take Away", client_request_id=frappe.generate_hash())
			name = r["name"] if isinstance(r, dict) else r.name
			bill = frappe.get_doc("POS Invoice", name)
			make_invoice(customer=self.customer, payments=[{"mode_of_payment": "Cash", "amount": bill.rounded_total or bill.grand_total}],
			             cashier="Administrator", pos_profile=self.profile.name, owner="Administrator", invoice=name)
			names.append(name)
		return names

	def close(self, names):
		total = sum(frappe.db.get_value("POS Invoice", n, "rounded_total") or frappe.db.get_value("POS Invoice", n, "grand_total") for n in names)
		close_session(self.till, {"Cash": total}, len(names))

	def invoices_of(self, names):
		return [frappe.db.get_value("POS Invoice", n, "consolidated_invoice") for n in names]

	def test_after_payment_every_leftover_bill_gets_its_own_sales_invoice(self):
		frappe.db.set_value("POS Profile", self.profile.name, "custom_sales_invoice_timing", AFTER_PAYMENT)
		names = self.pay_three_bills()
		self.assertEqual(self.invoices_of(names), [None, None, None])  # none was posted by a job
		self.close(names)
		made = self.invoices_of(names)
		self.assertTrue(all(made), made)
		self.assertEqual(len(set(made)), 3, "each bill needs its own Sales Invoice for the tax office")
		# the recipe ingredients of every bill were taken before the bills were posted (posting first would skip them)
		self.assertEqual([frappe.db.get_value("POS Invoice", n, "custom_recipe_stock_done") for n in names], [1, 1, 1])

	def test_at_day_close_the_bills_are_merged_as_before(self):
		frappe.db.set_value("POS Profile", self.profile.name, "custom_sales_invoice_timing", AT_DAY_CLOSE)
		names = self.pay_three_bills()
		self.close(names)
		made = self.invoices_of(names)
		self.assertTrue(all(made), made)
		self.assertEqual(len(set(made)), 1)


if __name__ == "__main__":
	frappe.init(sys.argv.pop(1))
	frappe.connect()
	with patch("frappe.publish_realtime"):
		result = unittest.main(exit=False, argv=sys.argv[:1]).result
	frappe.destroy()
	sys.exit(0 if result.wasSuccessful() else 1)
