"""Guest QR orders: the table must be open, limits, and the waiter accepts. Real database, no mocks.

cd sites && ../env/bin/python -m trevo.trevo.api.test_trevo_guest_orders <site>   (a copy, never the real site)

Opening a guest session commits (that is how the real app works), so setUp commits the profile switches first
and tearDown puts them back; everything the tests do after that is rolled back.
"""

import sys
import unittest
from unittest.mock import patch

import frappe
from frappe.utils import add_to_date, now_datetime

from trevo.trevo.api import self_ordering as so
from trevo.trevo.api import trevo_guest_orders as go

PROFILE = "Nepal Street QR"
TABLE = "Nepal Street T6"
DISH = "Veg Momo"  # Rs 150 on the sample menu
SWITCHES = ("enabled", "enable_qr_table_ordering", "default_customer", "require_open_table", "guest_order_check", "max_dishes_per_order", "max_order_amount", "waiting_minutes", "table_open_minutes")


class TestGuestOrders(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.saved = frappe.db.get_value("Trevo Self Ordering Profile", PROFILE, list(SWITCHES), as_dict=True)
		customer = frappe.db.get_value("Customer", {"disabled": 0}, "name")
		self.set_profile(enabled=1, enable_qr_table_ordering=1, default_customer=customer, require_open_table=1,
			guest_order_check="First order of a table", max_dishes_per_order=30, max_order_amount=0, waiting_minutes=15, table_open_minutes=90)
		frappe.db.set_value("Trevo Table", TABLE, "guests_open_until", None)
		frappe.db.commit()
		# after the commit, so the rollback in tearDown removes it again
		from trevo.trevo.api.test_support import fresh_till

		fresh_till(frappe.db.get_value("POS Profile", {"disabled": 0, "branch": frappe.db.get_value("Trevo Table", TABLE, "branch")}) or "Nepal Street")
		self.sessions = []

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		for s in self.sessions:
			frappe.db.delete("Trevo Guest Order", {"session": s})
			frappe.db.delete("Trevo Ordering Session", {"name": s})
		frappe.db.set_value("Trevo Self Ordering Profile", PROFILE, dict(self.saved))
		frappe.db.set_value("Trevo Table", TABLE, "guests_open_until", None)
		frappe.db.commit()
		frappe.clear_document_cache("Trevo Self Ordering Profile", PROFILE)

	# helpers
	def set_profile(self, **values):
		frappe.db.set_value("Trevo Self Ordering Profile", PROFILE, values)
		frappe.clear_document_cache("Trevo Self Ordering Profile", PROFILE)

	def guest(self, table=TABLE):
		profile = frappe.get_doc("Trevo Self Ordering Profile", PROFILE)
		token, session = so._open_session(profile, "QR Table", table)
		self.sessions.append(session.name)
		return token

	def order(self, token, qty=1, dish=DISH):
		return so.add_customer_items(token, [{"item": dish, "qty": qty}])

	def open_table(self):
		go.open_table_for_guests(TABLE)

	def requests(self):
		return frappe.get_all("Trevo Guest Order", filters={"table": TABLE}, fields=["name", "status", "summary", "amount", "reason"], order_by="creation")

	def open_invoice(self):
		return frappe.get_all("POS Invoice", filters={"restaurant_table": TABLE, "docstatus": 0}, pluck="name")

	# 1. the table must be open
	def test_a_table_nobody_opened_refuses_guest_orders(self):
		with self.assertRaisesRegex(frappe.ValidationError, "not open"):
			self.order(self.guest())
		self.assertEqual(self.requests(), [])

	def test_the_open_time_runs_out(self):
		frappe.db.set_value("Trevo Table", TABLE, "guests_open_until", add_to_date(now_datetime(), minutes=-1))
		with self.assertRaisesRegex(frappe.ValidationError, "not open"):
			self.order(self.guest())

	def test_a_staff_tablet_at_the_table_is_not_held_back(self):
		profile = frappe.get_doc("Trevo Self Ordering Profile", PROFILE)
		token, session = so._open_session(profile, "Table Tablet", TABLE)
		self.sessions.append(session.name)
		res = self.order(token)  # table not opened, no waiter step: the tablet belongs to the restaurant
		self.assertIsNone(res.get("pending"))
		self.assertEqual(len(self.open_invoice()), 1)

	def test_the_check_can_be_switched_off(self):
		self.set_profile(require_open_table=0)
		res = self.order(self.guest())
		self.assertEqual(res["pending"]["status"], "Waiting")

	def test_waiter_opens_and_closes_a_table(self):
		res = go.open_table_for_guests(TABLE, 30)
		self.assertTrue(frappe.db.get_value("Trevo Table", TABLE, "guests_open_until") > now_datetime())
		self.assertTrue(res["guests_open_until"])
		go.close_table_for_guests(TABLE)
		self.assertIsNone(frappe.db.get_value("Trevo Table", TABLE, "guests_open_until"))
		for bad in (0, 5000):
			with self.assertRaises(frappe.ValidationError):
				go.open_table_for_guests(TABLE, bad)

	# 2. the waiter accepts
	def test_the_first_order_waits_and_changes_nothing_else(self):
		self.open_table()
		with patch.object(frappe, "publish_realtime") as pub:
			res = self.order(self.guest(), qty=2)
		self.assertEqual(res["pending"]["status"], "Waiting")
		self.assertEqual(res["pending"]["summary"], f"2 x {DISH}")
		self.assertEqual(res["pending"]["amount"], 300)
		self.assertEqual(res["items"], [])
		self.assertEqual(self.open_invoice(), [])
		self.assertTrue(any(c.args[0] == "trevo_guest_order" for c in pub.call_args_list))

	def test_accept_puts_the_dishes_on_the_table_and_tells_the_kitchen(self):
		self.open_table()
		token = self.guest()
		self.order(token, qty=2)
		(req,) = self.requests()
		self.assertEqual(go.accept_guest_order(req.name)["status"], "Accepted")
		invoice = self.open_invoice()
		self.assertEqual(len(invoice), 1)
		self.assertEqual(frappe.db.get_value("POS Invoice Item", {"parent": invoice[0], "item_code": DISH}, "qty"), 2)
		self.assertTrue(frappe.db.exists("Trevo KOT", {"invoice": invoice[0]}))
		now = so.get_customer_order(token)
		self.assertIsNone(now["pending"])
		self.assertEqual(now["invoice"], invoice[0])
		self.assertEqual(self.requests()[0].status, "Accepted")

	def test_after_the_first_accept_the_table_is_open_by_its_order(self):
		self.open_table()
		token = self.guest()
		self.order(token)
		go.accept_guest_order(self.requests()[0].name)
		frappe.db.set_value("Trevo Table", TABLE, "guests_open_until", None)
		res = self.order(token)  # no waiting: an order is running on the table
		self.assertIsNone(res.get("pending"))
		self.assertEqual(len(self.requests()), 1)

	def test_every_order_mode_asks_each_time(self):
		self.set_profile(guest_order_check="Every order")
		self.open_table()
		token = self.guest()
		self.order(token)
		go.accept_guest_order(self.requests()[0].name)
		self.assertEqual(self.order(token)["pending"]["status"], "Waiting")

	def test_never_mode_goes_straight_to_the_kitchen(self):
		self.set_profile(guest_order_check="Never")
		self.open_table()
		res = self.order(self.guest())
		self.assertIsNone(res.get("pending"))
		self.assertEqual(len(self.open_invoice()), 1)

	def test_decline_shows_the_reason_and_the_guest_can_try_again(self):
		self.open_table()
		token = self.guest()
		self.order(token)
		go.decline_guest_order(self.requests()[0].name, "  Kitchen is closed   for today ")
		pending = so.get_customer_order(token)["pending"]
		self.assertEqual((pending["status"], pending["reason"]), ("Declined", "Kitchen is closed for today"))
		self.assertEqual(self.open_invoice(), [])
		self.assertEqual(self.order(token)["pending"]["status"], "Waiting")

	def test_only_one_order_waits_per_table(self):
		self.open_table()
		self.order(self.guest())
		with self.assertRaisesRegex(frappe.ValidationError, "already waiting"):
			self.order(self.guest())

	def test_the_guest_can_take_the_order_back(self):
		self.open_table()
		token = self.guest()
		self.order(token)
		self.assertEqual(so.cancel_pending_order(token)["cancelled"], 1)
		self.assertEqual(self.requests()[0].status, "Cancelled")
		with self.assertRaisesRegex(frappe.ValidationError, "already"):
			go.accept_guest_order(self.requests()[0].name)

	def test_an_order_nobody_answers_expires(self):
		self.open_table()
		token = self.guest()
		self.order(token)
		(req,) = self.requests()
		frappe.db.set_value("Trevo Guest Order", req.name, "requested_at", add_to_date(now_datetime(), minutes=-16))
		with self.assertRaisesRegex(frappe.ValidationError, "waited too long"):
			go.accept_guest_order(req.name)
		self.assertEqual(go.get_guest_orders()["orders"], [])
		self.assertEqual(self.requests()[0].status, "Expired")
		self.assertEqual(so.get_customer_order(token)["pending"]["status"], "Expired")
		self.assertEqual(self.open_invoice(), [])

	def test_a_handled_order_cannot_be_handled_twice(self):
		self.open_table()
		self.order(self.guest())
		name = self.requests()[0].name
		go.accept_guest_order(name)
		for act in (go.accept_guest_order, go.decline_guest_order):
			with self.assertRaisesRegex(frappe.ValidationError, "already accepted"):
				act(name)

	def test_the_waiter_sees_what_waits(self):
		self.open_table()
		self.order(self.guest(), qty=3)
		res = go.get_guest_orders()
		self.assertTrue(res["on"])
		(row,) = res["orders"]
		self.assertEqual((row["table"], row["summary"], row["amount"]), (TABLE, f"3 x {DISH}", 450))
		self.assertGreaterEqual(row["seconds_waiting"], 0)

	def test_the_waiter_sees_which_tables_are_open(self):
		self.assertNotIn(TABLE, go.get_guest_orders()["open_tables"])
		self.open_table()
		self.assertIn(TABLE, go.get_guest_orders()["open_tables"])
		go.close_table_for_guests(TABLE)
		self.assertNotIn(TABLE, go.get_guest_orders()["open_tables"])

	def test_a_signed_in_user_without_a_staff_role_just_gets_nothing(self):
		kitchen = [u for u in frappe.get_all("Has Role", filters={"role": "Trevo Kitchen", "parenttype": "User"}, pluck="parent")
			if not go.STAFF_ROLES & set(frappe.get_roles(u))]
		if not kitchen:
			self.skipTest("no kitchen-only user")
		frappe.set_user(kitchen[0])
		self.assertEqual(go.get_guest_orders(), {"on": False, "orders": [], "open_tables": []})

	def test_the_waiter_is_told_when_guest_ordering_is_off(self):
		self.set_profile(enable_qr_table_ordering=0)
		self.assertFalse(go.get_guest_orders()["on"])

	# 3. limits
	def test_too_many_dishes_are_refused(self):
		self.set_profile(max_dishes_per_order=5)
		self.open_table()
		with self.assertRaisesRegex(frappe.ValidationError, "at most 5 dishes"):
			self.order(self.guest(), qty=6)
		self.assertEqual(self.requests(), [])
		self.assertEqual(self.order(self.guest(), qty=5)["pending"]["status"], "Waiting")

	def test_too_much_money_is_refused(self):
		self.set_profile(max_order_amount=400)
		self.open_table()
		with self.assertRaisesRegex(frappe.ValidationError, "at most 400"):
			self.order(self.guest(), qty=3)  # Rs 450
		self.assertEqual(self.order(self.guest(), qty=2)["pending"]["amount"], 300)

	def test_zero_means_no_limit(self):
		self.set_profile(max_dishes_per_order=0, max_order_amount=0)
		self.open_table()
		self.assertEqual(self.order(self.guest(), qty=40)["pending"]["status"], "Waiting")

	# who may do what
	def test_only_staff_may_decide_or_open_tables(self):
		self.open_table()
		self.order(self.guest())
		name = self.requests()[0].name
		frappe.set_user("Guest")
		for call in (go.get_guest_orders, lambda: go.accept_guest_order(name), lambda: go.decline_guest_order(name), lambda: go.open_table_for_guests(TABLE), lambda: go.close_table_for_guests(TABLE)):
			with self.assertRaises(frappe.PermissionError):
				call()

	def test_unknown_request_and_table_are_refused(self):
		with self.assertRaises(frappe.ValidationError):
			go.accept_guest_order("GORD-99999")
		with self.assertRaises(frappe.ValidationError):
			go.open_table_for_guests("No such table")

	# the manager's rules
	def test_settings_are_read_and_saved(self):
		before = go.get_guest_settings("Nepal Street")
		self.assertTrue(before["found"])
		after = go.save_guest_settings("Nepal Street", 0, "Every order", 45, 10, 12, 800)
		self.assertEqual((after["require_open_table"], after["guest_order_check"], after["table_open_minutes"], after["waiting_minutes"], after["max_dishes_per_order"], after["max_order_amount"]), (0, "Every order", 45, 10, 12, 800))
		# the live profile really changed: the next guest order obeys it
		self.assertEqual(frappe.get_doc("Trevo Self Ordering Profile", PROFILE).max_dishes_per_order, 12)

	def test_bad_settings_are_refused_and_nothing_changes(self):
		for args in (("Nepal Street", 1, "Sometimes", 90, 15, 30, 0), ("Nepal Street", 1, "Never", 0, 15, 30, 0), ("Nepal Street", 1, "Never", 90, 500, 30, 0), ("Nepal Street", 1, "Never", 90, 15, -1, 0), ("Nepal Street", 1, "Never", 90, 15, 30, -5)):
			with self.assertRaises(frappe.ValidationError):
				go.save_guest_settings(*args)
		self.assertEqual(frappe.get_doc("Trevo Self Ordering Profile", PROFILE).guest_order_check, "First order of a table")

	def test_only_managers_change_the_rules(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			go.get_guest_settings("Nepal Street")
		with self.assertRaises(frappe.PermissionError):
			go.save_guest_settings("Nepal Street")


if __name__ == "__main__":
	frappe.init(site=sys.argv[1], sites_path=".")
	frappe.connect()
	result = unittest.main(argv=[sys.argv[0]], exit=False, verbosity=1).result
	frappe.destroy()
	sys.exit(0 if result.wasSuccessful() else 1)
