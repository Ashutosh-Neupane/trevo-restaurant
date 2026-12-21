"""The printed bills (Trevo Receipt for a paid POS bill, Trevo Tax Invoice for the day's Sales Invoice).
Copy of original is the job of trevo_compliance (IRD Sales Invoice), so neither of ours may print it.
cd sites && ../env/bin/python -W ignore -m trevo.trevo.api.test_trevo_receipt <site>
"""

import sys
import unittest

import frappe


def _html(doctype, name, fmt):
	return frappe.get_print(doctype, name, fmt)


class TestReceipt(unittest.TestCase):
	@classmethod
	def setUpClass(cls):
		frappe.set_user("Administrator")
		cls.paid = frappe.get_all("POS Invoice", filters={"docstatus": 1, "is_return": 0}, pluck="name", order_by="creation", limit=1)
		cls.discounted = frappe.get_all("POS Invoice", filters={"docstatus": 1, "is_return": 0, "discount_amount": [">", 0]}, pluck="name", limit=1)
		cls.credit = frappe.get_all("POS Invoice", filters={"docstatus": 1, "is_return": 1}, pluck="name", limit=1)
		cls.sales = frappe.get_all("Sales Invoice", filters={"docstatus": 1, "is_return": 0}, pluck="name", limit=1)

	def _need(self, rows):
		if not rows:
			self.skipTest("no such bill on this site yet")
		return rows[0]

	def test_a_paid_bill_shows_the_summary_lines_and_the_net_amount(self):
		doc = frappe.get_doc("POS Invoice", self._need(self.paid))
		html = _html("POS Invoice", doc.name, "Trevo Receipt")
		for text in ("Bill No.", "Gross Amount", "Discount", "Taxable Amount", "NET AMOUNT", "Total Qty", doc.name):
			self.assertIn(text, html)
		self.assertIn("{:,.2f}".format(doc.rounded_total or doc.grand_total), html)

	def test_the_discount_given_is_printed_with_its_amount(self):
		doc = frappe.get_doc("POS Invoice", self._need(self.discounted))
		html = _html("POS Invoice", doc.name, "Trevo Receipt")
		self.assertIn("{:,.2f}".format(abs(doc.discount_amount)), html)

	def test_a_credit_note_names_the_bill_it_is_against(self):
		doc = frappe.get_doc("POS Invoice", self._need(self.credit))
		html = _html("POS Invoice", doc.name, "Trevo Receipt")
		self.assertIn("CREDIT NOTE", html)
		self.assertIn("Ref Bill", html)
		self.assertIn(doc.return_against, html)

	def test_neither_bill_prints_copy_of_original(self):
		for doctype, rows, fmt in (("POS Invoice", self.paid, "Trevo Receipt"), ("Sales Invoice", self.sales, "Trevo Tax Invoice")):
			html = _html(doctype, self._need(rows), fmt)
			self.assertNotIn("COPY OF ORIGINAL", html.upper())
			self.assertNotIn("custom_print_count", html)

	def test_the_day_invoice_uses_the_same_layout(self):
		html = _html("Sales Invoice", self._need(self.sales), "Trevo Tax Invoice")
		for text in ("Gross Amount", "NET AMOUNT", "VAT"):
			self.assertIn(text, html)


if __name__ == "__main__":
	frappe.init(site=sys.argv[1])
	frappe.connect()
	unittest.main(argv=["x"])
