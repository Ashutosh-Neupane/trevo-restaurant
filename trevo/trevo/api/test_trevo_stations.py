"""Kitchen stations: where a dish goes, the "goes nowhere" warning, and kitchens per branch.

Real orders go through sync_order and are rolled back, so it can run on a copy of a live site:

cd sites && ../env/bin/python -m trevo.trevo.api.test_trevo_stations <site>   (a copy, never the real site)
"""

import sys
import unittest
from unittest.mock import patch

import frappe
from frappe.utils import today

from trevo.trevo.api import trevo_counter_items as c
from trevo.trevo.api import trevo_readiness
from trevo.trevo.doctype.trevo_order.trevo_order import sync_order

KITCHEN_GROUP = "Consumable"  # mapped to the sample kitchen of Nepal Street
NOWHERE_GROUP = "All Item Groups"  # in no kitchen and not a counter group


class Stations(unittest.TestCase):
	def setUp(self):
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		self.jobs = patch("frappe.enqueue")
		self.jobs.start()
		# Administrator belongs to every branch on a fresh copy and getBranch() takes the first one;
		# a real cashier has one branch. Pin the branch the test is about.
		self.branch_pin = patch("trevo.trevo.doctype.trevo_order.trevo_order.getBranch", side_effect=lambda: frappe.db.get_value("POS Profile", "Nepal Street", "branch"))
		self.branch_pin.start()
		frappe.set_user("Administrator")
		self.started = frappe.utils.now_datetime()
		frappe.db.savepoint("t")
		c.ensure_custom_fields()
		self.profile = frappe.get_doc("POS Profile", "Nepal Street")
		self.branch = self.profile.branch
		self.kitchen_a = frappe.db.get_value("Trevo Production Unit", {"branch": self.branch, "disable": 0}, "name")
		self.assertTrue(self.kitchen_a, "the copy needs a kitchen on Nepal Street")
		self._open_session(self.profile)
		self.dishes = self._dishes(self.profile, 4)
		self.prices = self._prices(self.profile, self.dishes)
		# the sample kitchen cooks Consumable; start every dish there with no station
		for d in self.dishes:
			frappe.db.set_value("Item", d, {"item_group": KITCHEN_GROUP, c.STATION: None})

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.db.commit = self.commit
		self.jobs.stop()
		self.branch_pin.stop()
		frappe.clear_cache()

	# ------------------------------------------------------------------ helpers

	def _open_session(self, profile):
		old = frappe.db.get_value("POS Opening Entry", {"pos_profile": profile.name, "status": "Open", "docstatus": 1}, "name")
		if old:
			# an old copy's session is from an earlier day: make it today's (rolled back with the test)
			frappe.db.set_value("POS Opening Entry", old, {"period_start_date": frappe.utils.now_datetime(), "posting_date": today()})
			return
		# ERPNext lets a cashier hold one open session at a time (rolled back with the test)
		frappe.db.set_value("POS Opening Entry", {"user": "Administrator", "status": "Open"}, "status", "Closed")
		frappe.get_doc(
			{
				"doctype": "POS Opening Entry",
				"pos_profile": profile.name,
				"company": profile.company,
				"user": "Administrator",
				"period_start_date": frappe.utils.now_datetime(),
				"posting_date": today(),
				"balance_details": [{"mode_of_payment": p.mode_of_payment, "opening_amount": 0} for p in profile.payments],
			}
		).submit()

	def _dishes(self, profile, count):
		menu = frappe.db.get_value("Trevo Menu", {"branch": profile.branch}, "name")
		rows = frappe.db.sql(
			"""SELECT ip.item_code FROM `tabItem Price` ip JOIN `tabTrevo Menu Item` mi ON mi.item = ip.item_code
			WHERE mi.parent = %s AND mi.disabled = 0 AND ip.price_list = %s AND ip.price_list_rate > 0
			GROUP BY ip.item_code ORDER BY ip.item_code LIMIT %s""",
			(menu, profile.selling_price_list, count),
		)
		if len(rows) < count:
			self.skipTest("not enough priced dishes on the menu")
		return [r[0] for r in rows]

	def _prices(self, profile, dishes):
		return {
			d: frappe.db.get_value("Item Price", {"item_code": d, "price_list": profile.selling_price_list}, "price_list_rate")
			for d in dishes
		}

	def _station_b(self, **extra):
		doc = frappe.get_doc(
			{"doctype": "Trevo Production Unit", "production": "Test Station B", "pos_profile": self.profile.name, "branch": self.branch, **extra}
		).insert()
		return doc.name

	def order(self, dishes, profile=None, prices=None):
		profile = profile or self.profile
		prices = prices or self.prices
		return sync_order(
			items=[{"item": d, "item_name": d, "qty": 1, "rate": prices[d]} for d in dishes],
			cashier="Administrator",
			owner="Administrator",
			mode_of_payment="Cash",
			customer=frappe.db.get_value("Customer", {"disabled": 0}, "name"),
			no_of_pax=1,
			last_invoice=None,
			waiter="Administrator",
			pos_profile=profile.name,
			order_type="Take Away",
			client_request_id=frappe.generate_hash(),
		)

	def tickets(self, invoice):
		out = {}
		# only this test's tickets: a copy of a real site can hold an old ticket whose bill number the new bill reuses
		for k in frappe.get_all("Trevo KOT", filters={"invoice": invoice, "creation": [">=", self.started]}, pluck="name"):
			doc = frappe.get_doc("Trevo KOT", k)
			out[doc.production] = sorted(r.item for r in doc.kot_items)
		return out

	# ------------------------------------------------------------------ where a dish goes

	def test_the_dish_station_beats_the_group_mapping(self):
		b = self._station_b()
		d = self.dishes[0]
		routes, has_kitchen = c.where_dishes_go(self.branch, [d])
		self.assertTrue(has_kitchen)
		self.assertEqual(routes[d], {"kind": "group", "units": [self.kitchen_a]})
		c.set_kitchen_station(d, b, self.branch)
		routes, _ = c.where_dishes_go(self.branch, [d])
		self.assertEqual(routes[d], {"kind": "station", "units": [b]})

	def test_a_station_that_is_off_or_in_another_branch_is_ignored(self):
		b = self._station_b()
		d = self.dishes[0]
		c.set_kitchen_station(d, b, self.branch)
		c.set_kitchen_on(b, 0)
		self.assertEqual(c.where_dishes_go(self.branch, [d])[0][d]["units"], [self.kitchen_a])
		c.set_kitchen_on(b, 1)
		frappe.db.set_value("Trevo Production Unit", b, "branch", "Cafe Patan")
		self.assertEqual(c.where_dishes_go(self.branch, [d])[0][d]["units"], [self.kitchen_a])

	def test_a_dish_with_no_station_goes_by_its_group_as_before(self):
		routes, _ = c.where_dishes_go(self.branch, self.dishes)
		self.assertTrue(all(r == {"kind": "group", "units": [self.kitchen_a]} for r in routes.values()))

	def test_a_station_also_covers_the_size_variants(self):
		b = self._station_b()
		d, size = self.dishes[0], self.dishes[1]
		menu = frappe.get_doc("Trevo Menu", frappe.db.get_value("Trevo Menu", {"branch": self.branch}, "name"))
		row = [r for r in menu.items if r.item == size][0]
		row.custom_variant_of = d
		menu.save()
		c.set_kitchen_station(d, b, self.branch)
		self.assertEqual(frappe.db.get_value("Item", size, c.STATION), b)

	def test_switching_to_a_counter_dish_clears_the_station(self):
		b = self._station_b()
		d = self.dishes[0]
		c.set_kitchen_station(d, b, self.branch)
		self.assertEqual(c.get_needs_kitchen([d]), {d: 1})
		c.set_needs_kitchen(d, 0, self.branch)
		self.assertFalse(frappe.db.get_value("Item", d, c.STATION))
		self.assertEqual(c.get_needs_kitchen([d]), {d: 0})

	def test_a_station_from_another_branch_is_refused(self):
		b = self._station_b()
		with self.assertRaises(frappe.ValidationError):
			c.set_kitchen_station(self.dishes[0], b, "Cafe Patan")

	# ------------------------------------------------------------------ two stations, two tickets

	def test_two_stations_with_two_dishes_each_get_two_tickets(self):
		b = self._station_b()
		a_dishes, b_dishes = self.dishes[:2], self.dishes[2:]
		for d in a_dishes:
			c.set_kitchen_station(d, self.kitchen_a, self.branch)
		for d in b_dishes:
			c.set_kitchen_station(d, b, self.branch)
		result = self.order(self.dishes)
		self.assertNotIn("kot_problem", result)
		self.assertNotIn("kot_unrouted", result)
		self.assertEqual(self.tickets(result["name"]), {self.kitchen_a: sorted(a_dishes), b: sorted(b_dishes)})

	def test_the_group_mapping_still_makes_one_ticket_as_before(self):
		result = self.order(self.dishes)
		self.assertEqual(self.tickets(result["name"]), {self.kitchen_a: sorted(self.dishes)})

	# ------------------------------------------------------------------ a dish that goes nowhere

	def lose(self, dish):
		frappe.db.set_value("Item", dish, {"item_group": NOWHERE_GROUP, c.STATION: None})

	def test_a_dish_that_goes_nowhere_is_named_by_readiness(self):
		lost = self.dishes[0]
		self.lose(lost)
		self.assertEqual([d["item"] for d in c.unrouted_details(self.branch)], [lost])
		line = [x for x in trevo_readiness._menu_checks(self.branch) if x["id"] == "kitchen_routing"][0]
		self.assertEqual(line["status"], "todo")
		self.assertIn(frappe.db.get_value("Item", lost, "item_name"), line["detail"])
		self.assertEqual(line["to"], "/production-unit")
		# picking a station for it, or mapping its group, fixes it
		c.send_dishes_to_kitchen([lost], self.kitchen_a)
		self.assertEqual(c.unrouted_dishes(self.branch), [])
		self.lose(lost)
		c.map_group_to_kitchen(self.kitchen_a, NOWHERE_GROUP)
		self.assertEqual(c.unrouted_dishes(self.branch), [])

	def test_the_kitchens_page_overview_lists_the_dish_that_goes_nowhere(self):
		self.lose(self.dishes[0])
		b = self._station_b()
		c.set_kitchen_station(self.dishes[1], b, self.branch)
		view = c.get_kitchen_overview(self.branch)
		self.assertEqual([d["item"] for d in view["lost"]], [self.dishes[0]])
		self.assertEqual([d["item"] for d in view["units"][b]["station"]], [self.dishes[1]])
		self.assertIn(self.dishes[2], [d["item"] for d in view["units"][self.kitchen_a]["group"]])

	def test_the_order_result_names_the_dish_that_reached_no_kitchen(self):
		lost = self.dishes[0]
		self.lose(lost)
		result = self.order(self.dishes)
		self.assertEqual(result["kot_unrouted"], [frappe.db.get_value("Item", lost, "item_name")])
		self.assertNotIn("kot_problem", result)
		# the sale is not blocked and the other dishes still get their ticket
		self.assertTrue(result["name"])
		self.assertEqual(self.tickets(result["name"]), {self.kitchen_a: sorted(self.dishes[1:])})

	# ------------------------------------------------------------------ kitchens per branch

	def test_a_branch_with_no_kitchen_treats_a_flagged_dish_as_a_counter_dish(self):
		cafe = frappe.get_doc("POS Profile", "Cafe Patan")
		self.assertEqual(frappe.db.count("Trevo Production Unit", {"branch": cafe.branch, "disable": 0}), 0, "needs a branch with no kitchen")
		self._open_session(cafe)
		dishes = self._dishes(cafe, 2)
		prices = self._prices(cafe, dishes)
		# "needs the kitchen" is on for this dish (a kitchen group, and even a station of another branch)
		b = self._station_b()
		frappe.db.set_value("Item", dishes[0], {"item_group": KITCHEN_GROUP, c.STATION: b})
		frappe.db.set_value("Item", dishes[1], {"item_group": NOWHERE_GROUP, c.STATION: None})
		self.assertEqual(c.get_needs_kitchen([dishes[0]]), {dishes[0]: 1})
		with patch("trevo.trevo.api.trevo_kot_events.retry_kot_later") as retry:
			result = self.order(dishes, cafe, prices)
		retry.assert_not_called()
		self.assertNotIn("kot_problem", result)
		self.assertNotIn("kot_unrouted", result)
		self.assertTrue(result["name"])
		self.assertEqual(self.tickets(result["name"]), {})
		# and the readiness page does not call these dishes lost
		self.assertEqual(c.unrouted_dishes(cafe.branch), [])

	def test_turning_a_kitchen_off_makes_its_branch_a_counter(self):
		c.set_kitchen_on(self.kitchen_a, 0)
		result = self.order(self.dishes)
		self.assertNotIn("kot_problem", result)
		self.assertEqual(self.tickets(result["name"]), {})
		self.assertEqual(c.unrouted_dishes(self.branch), [])

	def test_only_managers_may_choose_stations(self):
		cashier = [
			u for u in frappe.get_all("Has Role", filters={"role": "Trevo Cashier", "parenttype": "User"}, pluck="parent")
			if "Trevo Manager" not in frappe.get_roles(u) and u != "Administrator"
		]
		if not cashier:
			self.skipTest("no cashier-only user")
		frappe.set_user(cashier[0])
		with self.assertRaises(frappe.PermissionError):
			c.set_kitchen_station(self.dishes[0], self.kitchen_a, self.branch)
		with self.assertRaises(frappe.PermissionError):
			c.map_group_to_kitchen(self.kitchen_a, NOWHERE_GROUP)


if __name__ == "__main__":
	frappe.init(site=sys.argv[1], sites_path=".")
	frappe.connect()
	result = unittest.main(argv=[sys.argv[0]], exit=False, verbosity=2).result
	frappe.destroy()
	sys.exit(0 if result.wasSuccessful() else 1)
