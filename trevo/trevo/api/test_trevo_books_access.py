"""A branch manager or accountant sees the books of their own branch only; an owner sees everything. Rolled back:

cd sites && ../env/bin/python -W ignore -m trevo.trevo.api.test_trevo_books_access <site>   (a copy with 2+ branches)
"""

import sys
import unittest

import frappe

from trevo.trevo.api import trevo_books_access as books

EMAIL = "zz.books.test@example.com"


class TestBooksAccess(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.profiles = {
			p.branch: p
			for p in frappe.get_all("POS Profile", filters={"disabled": 0}, fields=["branch", "cost_center", "warehouse"])
			if p.cost_center and p.warehouse
		}
		self.branches = [b for b in frappe.get_all("Branch", pluck="name", order_by="creation asc") if b in self.profiles]
		if len(self.branches) < 2:
			self.skipTest("needs two branches with a billing counter")
		self.a, self.b = self.branches[-2], self.branches[-1]
		books.ensure_custom_fields()
		self._user(["Trevo Manager", "Accounts User"])

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.clear_cache()

	def _user(self, roles):
		if frappe.db.exists("User", EMAIL):
			frappe.delete_doc("User", EMAIL, force=True, ignore_permissions=True)
		frappe.get_doc(
			{"doctype": "User", "email": EMAIL, "first_name": "Zz Books", "send_welcome_email": 0, "user_type": "System User", "roles": [{"role": r} for r in roles]}
		).insert(ignore_permissions=True)

	def _put(self, branch, on=True):
		doc = frappe.get_doc("Branch", branch)
		doc.set("user", [row for row in doc.user if row.user != EMAIL])
		if on:
			doc.append("user", {"user": EMAIL})
		doc.save(ignore_permissions=True)

	def _allowed(self):
		return {
			(r.allow, r.for_value)
			for r in frappe.get_all("User Permission", filters={"user": EMAIL, books.MARK: 1}, fields=["allow", "for_value"])
		}

	def _mine(self, branch):
		p = self.profiles[branch]
		return {("Branch", branch), ("Cost Center", p.cost_center), ("Warehouse", p.warehouse)}

	def test_working_in_one_branch_limits_the_books_to_that_branch(self):
		self._put(self.a)
		self.assertEqual(self._allowed(), self._mine(self.a))

	def test_working_in_two_branches_shows_both_and_leaving_one_takes_it_away(self):
		self._put(self.a)
		self._put(self.b)
		self.assertEqual(self._allowed(), self._mine(self.a) | self._mine(self.b))
		self._put(self.a, on=False)
		self.assertEqual(self._allowed(), self._mine(self.b))
		self._put(self.b, on=False)
		self.assertEqual(self._allowed(), set(), "no branch: a company-wide accountant, not limited")

	def test_the_ledger_and_the_stock_ledger_show_only_that_branch(self):
		self._put(self.b)
		own_cc, own_wh = self.profiles[self.b].cost_center, self.profiles[self.b].warehouse
		frappe.set_user(EMAIL)
		cost_centers = {r.cost_center for r in frappe.get_list("GL Entry", fields=["cost_center"], limit_page_length=0)}
		self.assertTrue(cost_centers <= {own_cc}, f"the ledger shows only {own_cc}, not {cost_centers}")
		warehouses = {r.warehouse for r in frappe.get_list("Stock Ledger Entry", fields=["warehouse"], limit_page_length=0)}
		self.assertTrue(warehouses <= {own_wh}, f"the stock ledger shows only {own_wh}, not {warehouses}")

	def test_the_apps_own_branch_scope_follows(self):
		from trevo.trevo.api import trevo_setup

		self._put(self.a)
		frappe.set_user(EMAIL)
		frappe.clear_cache(user=EMAIL)
		self.assertEqual(trevo_setup.permitted_branches(), [self.a])
		self.assertEqual(trevo_setup.scope_branch("all"), self.a)
		with self.assertRaises(frappe.PermissionError):
			trevo_setup.scope_branch(self.b)

	def test_a_limited_manager_is_shown_only_their_branch_and_all_means_that_branch(self):
		from trevo.trevo.api import trevo_setup
		from trevo.trevo.api.minimal import business_setup

		self._put(self.a)
		frappe.set_user(EMAIL)
		frappe.clear_cache(user=EMAIL)
		self.assertEqual([b["id"] for b in business_setup.get_branches()], [self.a], "the branch list shows only their branch")
		self.assertEqual(trevo_setup.the_one_branch("all"), self.a, "'all' means their one branch, not a refusal")
		self.assertEqual(trevo_setup.the_one_branch(None), self.a)
		self._put(self.b)
		frappe.set_user("Administrator")
		frappe.set_user(EMAIL)
		frappe.clear_cache(user=EMAIL)
		with self.assertRaises(frappe.ValidationError):
			trevo_setup.the_one_branch("all")  # two branches: they must pick

	def test_an_owner_is_never_limited(self):
		self._user(["System Manager", "Trevo Admin"])
		self._put(self.a)
		self.assertEqual(self._allowed(), set())
		everything = frappe.db.count("GL Entry")
		frappe.set_user(EMAIL)
		self.assertEqual(len(frappe.get_list("GL Entry", limit_page_length=0)), everything, "an owner sees every ledger row, of every branch")

	def test_becoming_an_owner_lifts_the_limit(self):
		self._put(self.a)
		self.assertTrue(self._allowed())
		user = frappe.get_doc("User", EMAIL)
		user.add_roles("System Manager")
		frappe.get_doc("User", EMAIL).save(ignore_permissions=True)
		self.assertEqual(self._allowed(), set())

	def test_a_cashier_or_waiter_is_not_touched(self):
		self._user(["Trevo Cashier"])
		self._put(self.a)
		self.assertEqual(self._allowed(), set())

	def test_a_permission_typed_by_hand_is_kept(self):
		frappe.get_doc({"doctype": "User Permission", "user": EMAIL, "allow": "Company", "for_value": frappe.db.get_value("Company", {}), "apply_to_all_doctypes": 1}).insert(ignore_permissions=True)
		self._put(self.a)
		self._put(self.a, on=False)
		self.assertTrue(frappe.db.exists("User Permission", {"user": EMAIL, "allow": "Company"}))

	def test_syncing_again_changes_nothing(self):
		self._put(self.a)
		self.assertEqual(books.sync_user(EMAIL), {"added": 0, "removed": 0})


if __name__ == "__main__":
	frappe.init(site=sys.argv[1])
	frappe.connect()
	unittest.main(argv=["x"])
