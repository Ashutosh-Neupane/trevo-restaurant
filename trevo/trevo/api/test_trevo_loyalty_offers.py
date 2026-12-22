"""Guest points (ERPNext Loyalty Program), offers (ERPNext Pricing Rule) and the encrypted tablet PIN.

Each test runs real orders and payments through sync_order and make_invoice, then rolls back, so it
can run on a copy of a live site:

cd sites && ../env/bin/python -m trevo.trevo.api.test_trevo_loyalty_offers <site>
"""

import sys
import unittest
from unittest.mock import patch

import frappe
from frappe.utils import add_days, cint, flt, today
from frappe.utils.password import get_decrypted_password

from trevo.trevo.api import trevo_loyalty, trevo_offers
from trevo.trevo.api.trevo_walkin import get_walk_in_customer
from trevo.trevo.doctype.trevo_order.trevo_order import make_invoice, sync_order

GUEST = "Test Points Guest"


class Restaurant(unittest.TestCase):
	"""A billing counter with an open session, a priced dish and a named guest, all rolled back."""

	def setUp(self):
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		self.jobs = patch("frappe.enqueue")
		self.jobs.start()
		frappe.set_user("Administrator")
		frappe.db.savepoint("t")
		# the oldest branch (its menu is the sample menu these tests were written for), not "the first profile found"
		oldest = frappe.get_all("Trevo Restaurant", pluck="branch", order_by="creation", limit=1)[0]
		self.profile = frappe.get_doc("POS Profile", frappe.db.get_value("POS Profile", {"disabled": 0, "branch": oldest}))
		self.branch, self.company = self.profile.branch, self.profile.company
		self.dish, self.price = frappe.db.sql(
			"""SELECT ip.item_code, ip.price_list_rate FROM `tabItem Price` ip
			JOIN `tabTrevo Menu Item` mi ON mi.item = ip.item_code
			WHERE ip.price_list = %s AND ip.price_list_rate > 0 LIMIT 1""",
			self.profile.selling_price_list,
		)[0]
		# Administrator is on every branch and getBranch() takes the first row it finds; a real cashier has one branch.
		# Pin it so the order is taken on the branch whose menu and prices this test chose.
		self.pins = [
			patch("trevo.trevo.doctype.trevo_order.trevo_order.getBranch", lambda: self.branch),
			patch("trevo.trevo_pos.api.getBranch", lambda: self.branch),
		]
		for pin in self.pins:
			pin.start()
		self._open_session()
		if not frappe.db.exists("Customer", GUEST):
			frappe.get_doc(
				{
					"doctype": "Customer",
					"customer_name": GUEST,
					"customer_group": frappe.db.get_value("Customer Group", {"is_group": 0}),
					"territory": frappe.db.get_value("Territory", {"is_group": 0}),
				}
			).insert()
		self.walk_in = get_walk_in_customer(self.profile.name)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.db.commit = self.commit
		for pin in self.pins:
			pin.stop()
		self.jobs.stop()
		frappe.clear_cache()

	def _open_session(self):
		from trevo.trevo.api.test_support import fresh_till

		fresh_till(self.profile.name)

	def order(self, qty=2, customer=GUEST):
		r = sync_order(
			items=[{"item": self.dish, "item_name": self.dish, "qty": qty, "rate": 1}],
			cashier="Administrator",
			owner="Administrator",
			mode_of_payment="Cash",
			customer=customer,
			no_of_pax=1,
			last_invoice=None,
			waiter="Administrator",
			pos_profile=self.profile.name,
			order_type="Take Away",
			client_request_id=frappe.generate_hash(),
		)
		return frappe.get_doc("POS Invoice", r["name"] if isinstance(r, dict) else r.name)

	def pay(self, bill, customer=GUEST, cash=None, redeem_points=None, pay_later=None):
		total = flt(bill.rounded_total or bill.grand_total)
		make_invoice(
			customer=customer,
			payments=[{"mode_of_payment": "Cash", "amount": total if cash is None else cash}],
			cashier="Administrator",
			pos_profile=self.profile.name,
			owner="Administrator",
			invoice=bill.name,
			redeem_points=redeem_points,
			pay_later=pay_later,
		)
		return frappe.get_doc("POS Invoice", bill.name)


class TestGuestPoints(Restaurant):
	def setUp(self):
		super().setUp()
		trevo_loyalty.save_settings(1, rupees_per_point=100, point_value=1, expiry_days=365, branch=self.branch)
		self.program = trevo_loyalty.program_name(self.company)

	def points_on_record(self):
		return sum(frappe.get_all("Loyalty Point Entry", filters={"customer": GUEST}, pluck="loyalty_points"))

	def points(self, customer=GUEST):
		return trevo_loyalty.get_guest_points(customer, self.profile.name)["points"]

	def test_settings_make_an_erpnext_loyalty_program(self):
		program = frappe.get_doc("Loyalty Program", self.program)
		self.assertEqual(program.company, self.company)
		self.assertEqual(flt(program.collection_rules[0].collection_factor), 100)
		self.assertEqual(flt(program.conversion_factor), 1)
		self.assertTrue(trevo_loyalty.get_settings(self.branch)["enabled"])

	def test_a_named_guest_earns_points_when_paying(self):
		bill = self.pay(self.order(qty=3))
		self.assertEqual(bill.loyalty_program, self.program)
		earned = cint(frappe.db.get_value("Loyalty Point Entry", {"invoice": bill.name}, "loyalty_points"))
		self.assertEqual(earned, int(flt(bill.grand_total) // 100))
		self.assertEqual(self.points(), earned)
		self.assertEqual(frappe.db.get_value("Customer", GUEST, "loyalty_program"), self.program)

	def test_the_walk_in_guest_never_earns_or_spends(self):
		frappe.db.set_value("Customer", self.walk_in, "loyalty_program", self.program)  # e.g. given in Desk by mistake
		bill = self.pay(self.order(customer=self.walk_in), customer=self.walk_in)
		self.assertFalse(bill.loyalty_program)
		self.assertFalse(frappe.db.exists("Loyalty Point Entry", {"invoice": bill.name}))
		self.assertEqual(self.points(self.walk_in), 0)
		with self.assertRaises(frappe.ValidationError):
			self.pay(self.order(customer=self.walk_in), customer=self.walk_in, redeem_points=1)

	def test_points_pay_part_of_a_later_bill(self):
		self.pay(self.order(qty=6))
		have = self.points()
		self.assertGreater(have, 0)
		bill = self.order(qty=1)
		total = flt(bill.rounded_total or bill.grand_total)
		use = min(have, int(total) - 1)
		paid = self.pay(bill, cash=total - use, redeem_points=use)
		self.assertEqual(paid.docstatus, 1)
		self.assertEqual(cint(paid.loyalty_points), use)
		self.assertEqual(flt(paid.loyalty_amount), use)
		spent = frappe.get_all("Loyalty Point Entry", filters={"invoice": bill.name, "loyalty_points": ("<", 0)}, pluck="loyalty_points")
		self.assertEqual(-sum(spent), use)

	def test_a_guest_cannot_spend_more_points_than_they_have(self):
		self.pay(self.order(qty=2))
		with self.assertRaises(frappe.ValidationError):
			self.pay(self.order(qty=1), redeem_points=self.points() + 50)

	def test_switched_off_nobody_earns_and_points_stay(self):
		self.pay(self.order(qty=3))
		trevo_loyalty.save_settings(0, branch=self.branch)
		self.assertFalse(trevo_loyalty.get_settings(self.branch)["enabled"])
		before = self.points_on_record()
		bill = self.pay(self.order(qty=3))
		self.assertFalse(frappe.db.exists("Loyalty Point Entry", {"invoice": bill.name}))
		self.assertEqual(self.points_on_record(), before)
		self.assertFalse(trevo_loyalty.get_guest_points(GUEST, self.profile.name)["enabled"])
		trevo_loyalty.save_settings(1, branch=self.branch)
		self.assertGreater(self.points(), 0)  # earlier points were kept

	def test_settings_that_make_no_sense_are_refused(self):
		for spend, worth in ((0, 1), (100, 0), (10, 10), (10, 20)):
			with self.assertRaises(frappe.ValidationError):
				trevo_loyalty.save_settings(1, rupees_per_point=spend, point_value=worth, branch=self.branch)

	def test_only_managers_change_points(self):
		with patch("frappe.get_roles", return_value=["Trevo Captain"]):
			frappe.set_user("Guest")
			with self.assertRaises(frappe.PermissionError):
				trevo_loyalty.save_settings(1, branch=self.branch)


class TestOffers(Restaurant):
	def offer(self, **kw):
		args = {"title": "Test offer", "kind": "percent", "value": 10, "dishes": [self.dish], "branch": self.branch}
		args.update(kw)
		return trevo_offers.save_offer(**args)

	def test_an_offer_lowers_the_price_on_the_bill(self):
		self.offer(value=10)
		line = self.order(qty=2).items[0]
		self.assertAlmostEqual(flt(line.rate), flt(self.price) * 0.9, places=2)
		self.assertTrue(line.pricing_rules)

	def test_a_special_price_and_rupees_off(self):
		self.offer(kind="price", value=flt(self.price) - 5)
		self.assertAlmostEqual(flt(self.order().items[0].rate), flt(self.price) - 5, places=2)

	def test_a_switched_off_offer_does_not_apply(self):
		offer = self.offer(value=10)
		trevo_offers.set_offer_active(offer["name"], 0, branch=self.branch)
		self.assertAlmostEqual(flt(self.order().items[0].rate), flt(self.price), places=2)

	def test_an_offer_out_of_its_dates_does_not_apply(self):
		self.offer(valid_from=add_days(today(), 3), valid_upto=add_days(today(), 5))
		self.assertAlmostEqual(flt(self.order().items[0].rate), flt(self.price), places=2)

	def test_offers_that_make_no_sense_are_refused(self):
		for kw in (
			{"value": 0},
			{"value": 120},
			{"dishes": []},
			{"title": "  "},
			{"kind": "free"},
			{"valid_from": add_days(today(), 5), "valid_upto": today()},
		):
			with self.assertRaises(frappe.ValidationError, msg=str(kw)):
				self.offer(**kw)

	def test_an_unused_offer_is_removed_a_used_one_is_kept(self):
		unused = self.offer(title="Never used")
		trevo_offers.delete_offer(unused["name"], branch=self.branch)
		self.assertFalse(frappe.db.exists("Pricing Rule", unused["name"]))
		used = self.offer(title="Used")
		self.pay(self.order())
		with self.assertRaises(frappe.ValidationError):
			trevo_offers.delete_offer(used["name"], branch=self.branch)

	def test_the_page_lists_offers_and_dishes(self):
		offer = self.offer()
		self.assertIn(offer["name"], [o["name"] for o in trevo_offers.get_offers(self.branch)])
		self.assertIn(self.dish, [d.item for d in trevo_offers.get_dishes(self.branch)])

	def free_rows(self, bill):
		return {r.item_code: flt(r.qty) for r in bill.items if r.is_free_item}

	def test_buy_one_get_one_free(self):
		self.offer(kind="bogo", value=0, buy=1, get=1)
		bill = self.order(qty=2)
		self.assertEqual(self.free_rows(bill), {self.dish: 2})
		paid = sum(flt(r.amount) for r in bill.items)
		self.assertAlmostEqual(paid, 2 * flt(self.price), places=2)  # free plates cost nothing

	def test_buy_two_get_one_free(self):
		self.offer(kind="bogo", value=0, buy=2, get=1)
		self.assertEqual(self.free_rows(self.order(qty=1)), {})
		self.assertEqual(self.free_rows(self.order(qty=4)), {self.dish: 2})

	def test_a_free_dish_with_a_dish(self):
		# another enabled dish of this branch's own menu (not a disabled one, not another branch's)
		menu = frappe.db.get_value("Trevo Restaurant", {"branch": self.branch}, "active_menu")
		other = next(
			r.item for r in frappe.get_all("Trevo Menu Item", filters={"parent": menu, "item": ("!=", self.dish)}, fields=["item"])
			if not frappe.db.get_value("Item", r.item, "disabled")
		)
		self.offer(kind="free_dish", value=0, buy=1, get=1, free_dish=other)
		self.assertEqual(self.free_rows(self.order(qty=2)), {other: 2})

	def test_the_kitchen_gets_the_free_plates(self):
		self.offer(kind="bogo", value=0, buy=1, get=1)
		bill = self.order(qty=1)
		kot = frappe.get_all("Trevo KOT", filters={"invoice": bill.name}, pluck="name")
		qty = sum(cint(r.quantity) for k in kot for r in frappe.get_doc("Trevo KOT", k).kot_items if r.item == self.dish)
		self.assertEqual(qty, 2)

	def test_spend_and_save_on_the_whole_bill(self):
		total = flt(self.price) * 3
		self.offer(kind="bill_percent", value=10, dishes=[], min_amount=total - 1)
		small, big = self.order(qty=1), self.order(qty=3)
		self.assertFalse(flt(small.discount_amount))
		self.assertAlmostEqual(flt(big.discount_amount), total * 0.1, places=0)

	def test_hours_and_days(self):
		from frappe.utils import now_datetime

		today_name = trevo_offers.DAYS[now_datetime().weekday()]
		self.offer(days=[d for d in trevo_offers.DAYS if d != today_name])
		self.assertAlmostEqual(flt(self.order().items[0].rate), flt(self.price), places=2)
		frappe.db.delete("Pricing Rule", {"title": "Test offer"})
		self.offer(days=[today_name], from_time="00:00", to_time="23:59")
		self.assertAlmostEqual(flt(self.order().items[0].rate), flt(self.price) * 0.9, places=2)

	def test_offer_conditions_are_built_only_from_checked_values(self):
		self.assertIsNone(trevo_offers._condition(list(trevo_offers.DAYS), None, None))
		self.assertEqual(
			trevo_offers._condition(["Tue"], "22:00", "02:00"),
			"custom_offer_clock and custom_offer_clock[:3] in ('Tue',) and (custom_offer_clock[4:] >= '22:00' or custom_offer_clock[4:] < '02:00')",
		)
		for kw in ({"from_time": "16:00"}, {"from_time": "9", "to_time": "10"}, {"from_time": "16:00", "to_time": "16:00"}, {"days": ["Funday"]}):
			with self.assertRaises(frappe.ValidationError, msg=str(kw)):
				self.offer(**kw)

	def test_only_managers_change_offers(self):
		with patch("frappe.get_roles", return_value=["Trevo Cashier"]):
			frappe.set_user("Guest")
			with self.assertRaises(frappe.PermissionError):
				self.offer()


class TestCoupons(Restaurant):
	"""An offer that needs a code: an ERPNext Coupon Code tied to a Pricing Rule with "coupon code based"."""

	def offer(self, **kw):
		args = {"title": "Code offer", "kind": "percent", "value": 10, "dishes": [self.dish], "branch": self.branch, "coupon": "WELCOME10"}
		args.update(kw)
		return trevo_offers.save_offer(**args)

	def total(self, bill):
		return flt(frappe.db.get_value("POS Invoice", bill.name, "grand_total"))

	def test_the_offer_waits_for_its_code(self):
		offer = self.offer()
		self.assertEqual((offer["coupon"], offer["coupon_used"]), ("WELCOME10", 0))
		bill = self.order(qty=2)
		self.assertAlmostEqual(flt(bill.items[0].rate), flt(self.price), places=2)  # no code, no discount
		state = trevo_offers.apply_coupon(bill.name, "welcome10")  # capitals do not matter
		self.assertEqual(state["code"], "WELCOME10")
		self.assertAlmostEqual(self.total(bill), flt(bill.grand_total) * 0.9, places=1)

	def test_the_code_works_on_a_whole_bill_too(self):
		self.offer(kind="bill_percent", value=20, min_amount=1, dishes=None)
		bill = self.order(qty=2)
		before = self.total(bill)
		trevo_offers.apply_coupon(bill.name, "WELCOME10")
		self.assertAlmostEqual(self.total(bill), before * 0.8, places=1)

	def test_taking_the_code_off_gives_the_price_back(self):
		self.offer()
		bill = self.order(qty=2)
		before = self.total(bill)
		trevo_offers.apply_coupon(bill.name, "WELCOME10")
		self.assertLess(self.total(bill), before)
		trevo_offers.remove_coupon(bill.name)
		self.assertAlmostEqual(self.total(bill), before, places=2)
		self.assertFalse(frappe.db.get_value("POS Invoice", bill.name, "coupon_code"))

	def test_unknown_and_empty_codes_are_refused(self):
		self.offer()
		bill = self.order()
		for code in ("NOPE123", "", "  ", "a b", None, ["WELCOME10"]):
			with self.assertRaises(frappe.ValidationError, msg=str(code)):
				trevo_offers.apply_coupon(bill.name, code)

	def test_a_code_that_gives_nothing_is_not_kept(self):
		self.offer(kind="bill_percent", value=10, min_amount=100000, dishes=None)
		bill = self.order()
		before = self.total(bill)
		with self.assertRaises(frappe.ValidationError):
			trevo_offers.apply_coupon(bill.name, "WELCOME10")
		self.assertFalse(frappe.db.get_value("POS Invoice", bill.name, "coupon_code"))
		self.assertAlmostEqual(self.total(bill), before, places=2)

	def test_a_switched_off_or_out_of_date_code_is_refused(self):
		offer = self.offer()
		trevo_offers.set_offer_active(offer["name"], 0, branch=self.branch)
		with self.assertRaises(frappe.ValidationError):
			trevo_offers.apply_coupon(self.order().name, "WELCOME10")
		trevo_offers.set_offer_active(offer["name"], 1, branch=self.branch)
		frappe.db.set_value("Coupon Code", "WELCOME10", "valid_upto", add_days(today(), -1))
		with self.assertRaises(frappe.ValidationError):
			trevo_offers.apply_coupon(self.order().name, "WELCOME10")

	def test_a_code_with_one_use_is_used_once_and_counted(self):
		offer = self.offer(coupon_uses=1)
		self.assertEqual(offer["coupon_uses"], 1)
		first = self.order()
		trevo_offers.apply_coupon(first.name, "WELCOME10")
		self.pay(first)
		self.assertEqual(frappe.db.get_value("Coupon Code", "WELCOME10", "used"), 1)
		with self.assertRaises(frappe.ValidationError):
			trevo_offers.apply_coupon(self.order().name, "WELCOME10")
		shown = [o for o in trevo_offers.get_offers(self.branch) if o["name"] == offer["name"]][0]
		self.assertEqual((shown["coupon_used"], shown["coupon_uses"]), (1, 1))

	def test_a_paid_bill_cannot_take_a_code(self):
		self.offer()
		bill = self.pay(self.order())
		with self.assertRaises(frappe.ValidationError):
			trevo_offers.apply_coupon(bill.name, "WELCOME10")

	def test_bad_codes_and_free_dish_offers_are_refused(self):
		for kw in ({"coupon": "ab"}, {"coupon": "has space"}, {"coupon": "x" * 21}, {"coupon_uses": -1}, {"kind": "bogo", "buy": 1, "get": 1, "value": 0}):
			with self.assertRaises(frappe.ValidationError, msg=str(kw)):
				self.offer(**kw)

	def test_a_code_belongs_to_one_offer_and_a_used_code_stays(self):
		first = self.offer()
		with self.assertRaises(frappe.ValidationError):
			self.offer(title="Another")
		self.pay_with_code("WELCOME10")
		with self.assertRaises(frappe.ValidationError):  # used: the code cannot be swapped or removed
			self.offer(name=first["name"], coupon="OTHER20")
		with self.assertRaises(frappe.ValidationError):
			self.offer(name=first["name"], coupon=None)

	def pay_with_code(self, code):
		bill = self.order()
		trevo_offers.apply_coupon(bill.name, code)
		self.pay(bill)

	def test_an_unused_code_can_be_changed_or_removed(self):
		offer = self.offer()
		changed = self.offer(name=offer["name"], coupon="EID-2083")
		self.assertEqual(changed["coupon"], "EID-2083")
		self.assertFalse(frappe.db.exists("Coupon Code", "WELCOME10"))
		plain = self.offer(name=offer["name"], coupon=None)
		self.assertIsNone(plain["coupon"])
		self.assertFalse(frappe.db.exists("Coupon Code", {"pricing_rule": offer["name"]}))
		self.assertAlmostEqual(flt(self.order().items[0].rate), flt(self.price) * 0.9, places=2)  # now for everyone

	def test_only_bill_staff_may_use_a_code(self):
		self.offer()
		bill = self.order()
		with patch("frappe.get_roles", return_value=["Trevo Kitchen"]):
			with self.assertRaises(frappe.PermissionError):
				trevo_offers.apply_coupon(bill.name, "WELCOME10")


class TestPayLater(Restaurant):
	"""Pay later (guest account): ERPNext partial payment, only on request and only for a named guest."""

	def setUp(self):
		super().setUp()
		from trevo.trevo.api import trevo_payments

		self.tp = trevo_payments
		trevo_payments.set_pay_later(1)

	def test_short_payment_without_pay_later_is_refused(self):
		bill = self.order(qty=2)
		with self.assertRaisesRegex(frappe.ValidationError, "Not enough money"):
			self.pay(bill, cash=1)

	def test_named_guest_pays_part_now_and_owes_the_rest(self):
		bill = self.order(qty=2)
		total = flt(bill.rounded_total or bill.grand_total)
		paid = self.pay(bill, cash=10, pay_later=1)
		self.assertEqual(paid.docstatus, 1)
		self.assertAlmostEqual(flt(paid.outstanding_amount), total - 10, places=2)
		owed = {g["customer"]: g for g in self.tp.get_guest_accounts(self.branch)}
		self.assertAlmostEqual(owed[GUEST]["owed"], total - 10, places=2)

	def test_nothing_now_is_allowed_too(self):
		paid = self.pay(self.order(qty=1), cash=0, pay_later=1)
		self.assertEqual(paid.docstatus, 1)
		self.assertGreater(flt(paid.outstanding_amount), 0)

	def test_never_for_the_walk_in_guest(self):
		bill = self.order(customer=self.walk_in)
		with self.assertRaisesRegex(frappe.ValidationError, "name and phone"):
			self.pay(bill, customer=self.walk_in, cash=0, pay_later=1)

	def test_off_means_off(self):
		self.tp.set_pay_later(0)
		with self.assertRaisesRegex(frappe.ValidationError, "off"):
			self.pay(self.order(qty=1), cash=0, pay_later=1)

	def test_the_guest_pays_later_with_a_payment_entry(self):
		from trevo.trevo.api.trevo_invoicing import make_sales_invoice_now

		bill = self.pay(self.order(qty=2), cash=0, pay_later=1)
		make_sales_invoice_now(bill.name)
		si = frappe.db.get_value("POS Invoice", bill.name, "consolidated_invoice")
		self.assertTrue(si)
		owed = flt(frappe.db.get_value("Sales Invoice", si, "outstanding_amount"))
		self.assertGreater(owed, 0)
		with self.assertRaises(frappe.ValidationError):
			self.tp.receive_payment(GUEST, owed + 100, "Cash", self.branch)
		r = self.tp.receive_payment(GUEST, owed, "Cash", self.branch)
		self.assertEqual(frappe.db.get_value("Payment Entry", r["payment_entry"], "docstatus"), 1)
		self.assertEqual(flt(frappe.db.get_value("Sales Invoice", si, "outstanding_amount")), 0)
		self.assertNotIn(GUEST, [g["customer"] for g in r["accounts"]])

	def test_waiters_cannot_see_who_owes(self):
		with patch("frappe.get_roles", return_value=["Trevo Captain"]):
			frappe.set_user("Guest")
			with self.assertRaises(frappe.PermissionError):
				self.tp.get_guest_accounts(self.branch)


class TestWaysToPay(Restaurant):
	def test_switch_a_way_to_pay_on_and_off(self):
		from trevo.trevo.api import trevo_payments as tp

		data = tp.set_payment_method("eSewa", 1)
		esewa = next(m for m in data["methods"] if m["name"] == "eSewa")
		self.assertIn(self.profile.name, esewa["tills"])
		account = frappe.db.get_value("Mode of Payment Account", {"parent": "eSewa", "company": self.company}, "default_account")
		self.assertEqual(frappe.db.get_value("Account", account, "account_type"), "Bank")
		data = tp.set_payment_method("eSewa", 0)
		self.assertNotIn(self.profile.name, next(m for m in data["methods"] if m["name"] == "eSewa")["tills"])

	def test_cash_and_fonepay_are_not_switched_here(self):
		from trevo.trevo.api import trevo_payments as tp

		for name in ("Cash", "Fonepay", "", "x" * 60):
			with self.assertRaises(frappe.ValidationError, msg=name):
				tp.set_payment_method(name, 1)

	def test_only_managers_change_ways_to_pay(self):
		from trevo.trevo.api import trevo_payments as tp

		with patch("frappe.get_roles", return_value=["Trevo Cashier"]):
			frappe.set_user("Guest")
			with self.assertRaises(frappe.PermissionError):
				tp.set_payment_method("eSewa", 1)


class TestTabletPin(unittest.TestCase):
	DOCTYPE = "Trevo Self Ordering Profile"

	def setUp(self):
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		frappe.set_user("Administrator")
		frappe.db.savepoint("t")
		self.name = frappe.db.get_value(self.DOCTYPE, {})
		if not self.name:
			self.skipTest("no self ordering profile on this site")

	def tearDown(self):
		frappe.db.rollback()
		frappe.db.commit = self.commit

	def test_a_saved_pin_is_encrypted_not_in_the_row(self):
		doc = frappe.get_doc(self.DOCTYPE, self.name)
		doc.staff_pin = "4821"
		doc.save()
		self.assertNotIn("4821", str(frappe.db.get_value(self.DOCTYPE, self.name, "staff_pin")))
		self.assertEqual(get_decrypted_password(self.DOCTYPE, self.name, "staff_pin"), "4821")

	def test_the_upgrade_moves_an_old_plain_pin(self):
		from trevo.patches.v2_0 import trevo_staff_pin_encrypted

		frappe.db.set_value(self.DOCTYPE, self.name, "staff_pin", "7392")  # as stored before
		trevo_staff_pin_encrypted.execute()
		self.assertEqual(frappe.db.get_value(self.DOCTYPE, self.name, "staff_pin"), "****")
		self.assertEqual(get_decrypted_password(self.DOCTYPE, self.name, "staff_pin"), "7392")
		trevo_staff_pin_encrypted.execute()  # again: nothing changes
		self.assertEqual(get_decrypted_password(self.DOCTYPE, self.name, "staff_pin"), "7392")


if __name__ == "__main__":
	frappe.init(site=sys.argv[1], sites_path=".")
	frappe.connect()
	result = unittest.main(argv=[sys.argv[0]], exit=False, verbosity=1).result
	frappe.destroy()
	sys.exit(0 if result.wasSuccessful() else 1)
