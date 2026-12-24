"""Cancelling an unpaid order: who may, which branch, the reason. Everything is rolled back:

cd sites && ../env/bin/python -m trevo.trevo.api.test_trevo_cancel <site>

Run it on a throwaway copy of a site (it needs the copy's qa.manager on one branch), not the real one.
"""

import sys
import unittest
from unittest.mock import patch

import frappe
from frappe.utils import now_datetime, today

from trevo.trevo.doctype.trevo_order import trevo_order as to

MANAGER = "qa.manager@example.com"


class TestTrevoCancel(unittest.TestCase):
	def setUp(self):
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		frappe.set_user("Administrator")
		frappe.db.savepoint("t")
		home = frappe.get_all("Trevo User", filters={"user": MANAGER, "parenttype": "Branch"}, pluck="parent")
		self.assertEqual(len(home), 1, "the copy's manager works in one branch")
		self.home = home[0]
		self.other = frappe.get_all("Trevo Restaurant", filters={"branch": ["!=", self.home]}, pluck="branch", limit=1)[0]
		self.kitchen = patch.object(to, "cancel_kot", lambda invoice_id: None)
		self.kitchen.start()

	def tearDown(self):
		self.kitchen.stop()
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.db.commit = self.commit
		frappe.clear_cache()

	def _order(self, branch):
		profile = frappe.get_all("POS Profile", filters={"branch": branch, "disabled": 0}, fields=["name", "company"], limit=1)[0]
		order = frappe.get_doc({"doctype": "POS Invoice", "pos_profile": profile.name, "company": profile.company, "branch": branch})
		order.name = frappe.generate_hash(length=10)
		order.docstatus = 0
		order.posting_date, order.posting_time = today(), now_datetime().strftime("%H:%M:%S")
		order.grand_total = order.rounded_total = 100
		order.db_insert()
		return order.name

	def _cancel(self, name, reason="Guest left"):
		frappe.set_user(MANAGER)
		try:
			to.cancel_order(name, reason)
		finally:
			frappe.set_user("Administrator")

	def test_a_manager_cancels_an_order_of_their_branch_and_the_reason_is_kept(self):
		name = self._order(self.home)
		self._cancel(name, "  Guest left before the food  ")
		self.assertEqual(
			frappe.db.get_value("POS Invoice", name, ["docstatus", "status", "cancel_reason"]),
			(2, "Cancelled", "Guest left before the food"),
		)

	def test_an_order_of_another_branch_is_refused(self):
		name = self._order(self.other)
		with self.assertRaises(frappe.PermissionError):
			self._cancel(name)
		self.assertEqual(frappe.db.get_value("POS Invoice", name, "docstatus"), 0)

	def test_a_manager_of_two_branches_cancels_in_either(self):
		branch = frappe.get_doc("Branch", self.other)
		branch.append("user", {"user": MANAGER})
		branch.save(ignore_permissions=True)
		frappe.clear_cache(user=MANAGER)
		for b in (self.home, self.other):
			name = self._order(b)
			self._cancel(name)
			self.assertEqual(frappe.db.get_value("POS Invoice", name, "docstatus"), 2, b)

	def test_the_reason_is_needed_and_at_most_140_characters(self):
		name = self._order(self.home)
		for reason in ("", "   ", None, "x" * 141):
			with self.assertRaises(frappe.ValidationError):
				self._cancel(name, reason)
		self._cancel(name, "x" * 140)
		self.assertEqual(frappe.db.get_value("POS Invoice", name, "docstatus"), 2)

	def test_a_paid_or_cancelled_order_is_not_cancelled_again(self):
		name = self._order(self.home)
		frappe.db.set_value("POS Invoice", name, "docstatus", 1)
		with self.assertRaisesRegex(frappe.ValidationError, "Refund"):
			self._cancel(name)
		frappe.db.set_value("POS Invoice", name, "docstatus", 2)
		with self.assertRaisesRegex(frappe.ValidationError, "already cancelled"):
			self._cancel(name)


if __name__ == "__main__":
	frappe.init(sys.argv.pop(1))
	frappe.connect()
	with patch("frappe.publish_realtime"), patch("frappe.enqueue"):
		unittest.main(verbosity=2)
