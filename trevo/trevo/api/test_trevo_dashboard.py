import frappe
from frappe.utils import add_to_date, now_datetime
from frappe.tests.utils import FrappeTestCase
from unittest.mock import patch, MagicMock
from trevo.trevo.api.trevo_dashboard import (
    get_dashboard_stats,
    get_needs_attention,
    get_shift_metrics,
    get_baseline,
    get_floor_load,
)


class TestGetDashboardStats(FrappeTestCase):

    def setUp(self):
        # The day to count comes from the site clock; these tests replace the database calls, so pin it.
        p = patch("trevo.trevo.api.trevo_dashboard.current_business_date", return_value=frappe.utils.getdate("2026-12-18"))
        p.start()
        self.addCleanup(p.stop)

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    def test_cache_hit_returns_immediately(self, mock_cache_obj):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        cached_data = {"todays_sales": 5000, "orders_today": 10}
        mock_cache_instance.get_value.return_value = cached_data

        result = get_dashboard_stats(branch="Trevo Branch")

        self.assertEqual(result, cached_data)
        mock_cache_instance.get_value.assert_called_once_with("trevo_dashboard_stats:Trevo Branch")

    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.count")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    def test_cache_miss_with_branch(self, mock_cache_obj, mock_sql, mock_count):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_sql.return_value = [frappe._dict({"total_invoices": 10, "grand_total": 1000.0})]
        mock_count.side_effect = [5, 10]

        result = get_dashboard_stats(branch="Trevo Branch")

        self.assertEqual(result["todays_sales"], 1000.0)
        self.assertEqual(result["orders_today"], 10)
        self.assertEqual(result["avg_order_value"], 100.0)
        self.assertEqual(result["active_tables"], 5)
        self.assertEqual(result["total_tables"], 10)
        mock_cache_instance.set_value.assert_called_once()

    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.count")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    def test_cache_miss_zero_invoices_no_division_error(self, mock_cache_obj, mock_sql, mock_count):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_sql.return_value = [frappe._dict({"total_invoices": 0, "grand_total": None})]
        mock_count.side_effect = [2, 5]

        result = get_dashboard_stats(branch="Trevo Branch")

        self.assertEqual(result["todays_sales"], 0)
        self.assertEqual(result["orders_today"], 0)
        self.assertEqual(result["avg_order_value"], 0)

    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.count")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    def test_cache_miss_no_branch(self, mock_cache_obj, mock_sql, mock_count):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_sql.return_value = [frappe._dict({"total_invoices": 5, "grand_total": 500.0})]
        mock_count.side_effect = [3, 8]

        result = get_dashboard_stats(branch=None)

        self.assertEqual(result["todays_sales"], 500.0)
        self.assertEqual(result["orders_today"], 5)
        self.assertIn("active_tables", result)
        mock_sql.assert_called_once()


MOD = "trevo.trevo.api.trevo_dashboard"


def _run_attention(roles, user="cashier@example.com", pending=(), tables=(), kot=(), stale=(), perms=None, branch=None, profile_branch="B1", low=()):
    """Run get_needs_attention with all data access mocked. perms: set of (doctype, ptype) allowed."""
    perms = perms if perms is not None else {
        ("POS Invoice", "write"), ("Trevo Table", "read"), ("Trevo KOT Error Log", "read"), ("POS Closing Entry", "create"),
    }
    lists = {"POS Invoice": list(pending), "Trevo Table": list(tables), "Trevo KOT Error Log": list(kot)}

    def fake_get_list(doctype, **kw):
        return lists[doctype]

    def fake_get_all(doctype, **kw):
        if doctype == "POS Opening Entry":
            # an earlier day, unless the test says otherwise
            return [frappe._dict({"period_start_date": add_to_date(now_datetime(), days=-2), **r}) for r in stale]
        if doctype == "POS Profile":
            return [frappe._dict(name=r["pos_profile"], branch=profile_branch) for r in stale]
        if doctype == "POS Invoice":  # tables held for over an hour: the code asks for their names
            return list(tables)
        return []

    cache = MagicMock()
    cache.get_value.return_value = None
    with patch(f"{MOD}.frappe.session", frappe._dict(user=user)), \
         patch(f"{MOD}.frappe.get_roles", return_value=list(roles)), \
         patch(f"{MOD}.frappe.has_permission", side_effect=lambda dt, ptype="read", *a, **k: (dt, ptype) in perms), \
         patch(f"{MOD}.frappe.get_list", side_effect=fake_get_list), \
         patch(f"{MOD}.frappe.get_all", side_effect=fake_get_all), \
         patch(f"{MOD}.check_branch", return_value=[branch] if branch else None), \
         patch("trevo.trevo.api.trevo_business_day.day_end_hour", return_value=0), \
         patch(f"{MOD}.low_stock", return_value=list(low)), \
         patch(f"{MOD}.frappe.cache", return_value=cache):
        return get_needs_attention(branch=branch), cache


class TestGetNeedsAttention(FrappeTestCase):

    @patch(f"{MOD}.check_branch", return_value=None)
    @patch(f"{MOD}.frappe.session", frappe._dict(user="u@example.com"))
    @patch(f"{MOD}.frappe.cache")
    def test_cache_hit_returns_immediately_and_key_includes_user(self, mock_cache_obj, _cb):
        cache = MagicMock()
        mock_cache_obj.return_value = cache
        cached_items = [{"type": "pending_payment", "severity": "high"}]
        cache.get_value.return_value = cached_items

        result = get_needs_attention(branch="Trevo Branch")

        self.assertEqual(result, cached_items)
        cache.get_value.assert_called_once_with("trevo_dashboard_needs_attention:u@example.com:Trevo Branch")

    def test_cashier_gets_pending_payment_with_orders_action(self):
        items, cache = _run_attention({"Trevo Cashier"}, pending=["INV-1", "INV-2"])
        item = next(i for i in items if i["type"] == "pending_payment")
        self.assertEqual(item["severity"], "high")
        self.assertEqual(item["action"], {"kind": "orders", "label": "Review orders", "target": "/orders", "references": ["INV-1", "INV-2"]})
        self.assertEqual(item["references"], ["INV-1", "INV-2"])
        self.assertEqual(cache.set_value.call_args[0][0], "trevo_dashboard_needs_attention:cashier@example.com:None")

    def test_captain_does_not_see_billing_or_kot_items(self):
        perms = {("Trevo Table", "read"), ("Trevo KOT Error Log", "read"), ("POS Invoice", "write")}
        items, _ = _run_attention({"Trevo Captain"}, pending=["INV-1"], tables=["T1"], kot=["E1"], perms=perms)
        self.assertEqual([i["type"] for i in items], ["table_occupied_long"])
        self.assertEqual(items[0]["action"]["kind"], "tables")
        self.assertEqual(items[0]["references"], ["T1"])

    def test_pending_payment_needs_write_permission_even_with_role(self):
        items, _ = _run_attention({"Trevo Cashier"}, pending=["INV-1"], perms=set())
        self.assertEqual(items, [])

    def test_kot_errors_for_manager_link_to_desk_list(self):
        items, _ = _run_attention({"Trevo Manager"}, user="m@example.com", kot=["E1", "E2"])
        item = next(i for i in items if i["type"] == "kot_errors")
        self.assertEqual(item["action"]["kind"], "desk")
        self.assertEqual(item["action"]["target"], "/desk/trevo-kot-error-log")

    def test_kitchen_role_gets_kitchen_screen_not_desk(self):
        items, _ = _run_attention({"Trevo Kitchen"}, user="k@example.com", kot=["E1"])
        item = next(i for i in items if i["type"] == "kot_errors")
        self.assertEqual(item["action"]["kind"], "kitchen")
        self.assertEqual(item["action"]["target"], "/kitchen")

    def test_own_stale_session_opens_closing_flow(self):
        stale = [{"name": "POS-OPE-1", "user": "cashier@example.com", "pos_profile": "P"}]
        items, _ = _run_attention({"Trevo Cashier"}, stale=stale, perms=set())
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["type"], "unclosed_pos_session")
        self.assertEqual(items[0]["action"]["kind"], "close_session")
        self.assertEqual(items[0]["action"]["target"], "POS-OPE-1")

    def test_someone_elses_stale_session_hidden_without_closing_permission(self):
        stale = [{"name": "POS-OPE-2", "user": "other@example.com", "pos_profile": "P"}]
        items, _ = _run_attention({"Trevo Cashier"}, stale=stale, perms=set())
        self.assertEqual(items, [])

    def test_manager_can_close_others_stale_session(self):
        stale = [{"name": "POS-OPE-2", "user": "other@example.com", "pos_profile": "P"}]
        items, _ = _run_attention({"Trevo Manager"}, user="m@example.com", stale=stale, perms={("POS Closing Entry", "create")})
        self.assertEqual(items[0]["action"]["kind"], "close_session")
        self.assertEqual(items[0]["action"]["target"], "POS-OPE-2")

    def test_stale_session_of_other_branch_is_skipped(self):
        stale = [{"name": "POS-OPE-3", "user": "cashier@example.com", "pos_profile": "P"}]
        items, _ = _run_attention({"Trevo Cashier"}, stale=stale, branch="B2", profile_branch="B1")
        self.assertEqual(items, [])

    def test_manager_sees_ingredients_running_low_but_cashier_does_not(self):
        items, _ = _run_attention({"Trevo Manager"}, low=["Rice", "Oil"])
        item = next(i for i in items if i["type"] == "low_stock")
        self.assertEqual(item["references"], ["Rice", "Oil"])
        self.assertEqual(item["action"]["kind"], "stock")
        items, _ = _run_attention({"Trevo Cashier"}, low=["Rice"])
        self.assertFalse([i for i in items if i["type"] == "low_stock"])

    def test_all_empty(self):
        items, _ = _run_attention({"Trevo Manager"})
        self.assertEqual(items, [])

    def test_branch_outside_user_permission_is_rejected(self):
        with patch("trevo.trevo.api.trevo_setup.permitted_branches", return_value=["B1"]):
            with self.assertRaises(frappe.PermissionError):
                get_needs_attention(branch="B2")


class TestGetShiftMetrics(FrappeTestCase):

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    def test_cache_hit_returns_immediately(self, mock_cache_obj):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        cached_metrics = {"sales": 500.0, "covers": 10, "avg_per_cover": 50.0, "avg_ticket_minutes": 12.5}
        mock_cache_instance.get_value.return_value = cached_metrics

        result = get_shift_metrics(branch="Trevo Branch")

        self.assertEqual(result, cached_metrics)
        mock_cache_instance.get_value.assert_called_once()

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.get_value")
    def test_cache_miss_with_metrics(self, mock_get_value, mock_sql, mock_cache_obj):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_get_value.return_value = None

        mock_sql.side_effect = [
            [frappe._dict({"invoice_count": 5, "sales": 500.0, "covers": 10})],
            [frappe._dict({"avg_ticket_minutes": 12.5})],
        ]

        result = get_shift_metrics(branch="Trevo Branch")

        self.assertEqual(result["sales"], 500.0)
        self.assertEqual(result["covers"], 10)
        self.assertEqual(result["avg_per_cover"], 50.0)
        self.assertEqual(result["avg_ticket_minutes"], 12.5)

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.get_value")
    def test_cache_miss_zero_covers_no_division_error(self, mock_get_value, mock_sql, mock_cache_obj):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_get_value.return_value = None

        mock_sql.side_effect = [
            [frappe._dict({"invoice_count": 0, "sales": 0, "covers": 0})],
            [frappe._dict({"avg_ticket_minutes": None})],
        ]

        result = get_shift_metrics(branch=None)

        self.assertEqual(result["covers"], 0)
        self.assertEqual(result["avg_per_cover"], 0)


class TestGetBaseline(FrappeTestCase):

    def setUp(self):
        # today() reads the site's time zone from System Settings, which with the database replaced would load
        # that doctype from the fake rows (it failed whenever the cache was cold, e.g. after a restart). Pin it.
        p = patch("trevo.trevo.api.trevo_dashboard.today", return_value="2026-12-18")
        p.start()
        self.addCleanup(p.stop)

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    @patch("trevo.trevo.api.trevo_dashboard.get_datetime")
    def test_empty_rows_returns_zeros(self, mock_get_datetime, mock_sql, mock_cache_obj):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_get_datetime.return_value = MagicMock(weekday=MagicMock(return_value=2), hour=14)
        mock_get_datetime.return_value.weekday.return_value = 2
        mock_get_datetime.return_value.hour = 14

        mock_sql.return_value = []

        result = get_baseline(branch="Trevo Branch", weeks=6)

        self.assertEqual(result["sample_days"], 0)
        self.assertEqual(result["median_sales"], 0)
        self.assertEqual(result["median_covers"], 0)

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    @patch("trevo.trevo.api.trevo_dashboard.get_datetime")
    def test_three_rows_median_calculation(self, mock_get_datetime, mock_sql, mock_cache_obj):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_get_datetime.return_value = MagicMock(weekday=MagicMock(return_value=3), hour=12)
        mock_get_datetime.return_value.weekday.return_value = 3
        mock_get_datetime.return_value.hour = 12

        mock_sql.return_value = [
            frappe._dict({"d": "2026-08-12", "sales": 100, "covers": 5}),
            frappe._dict({"d": "2026-08-05", "sales": 300, "covers": 15}),
            frappe._dict({"d": "2026-08-19", "sales": 200, "covers": 10}),
        ]

        result = get_baseline(branch=None, weeks=6)

        self.assertEqual(result["sample_days"], 3)
        self.assertEqual(result["median_sales"], 200)
        self.assertEqual(result["median_covers"], 10)

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    @patch("trevo.trevo.api.trevo_dashboard.get_datetime")
    def test_two_rows_median_average_of_two_middle_values(self, mock_get_datetime, mock_sql, mock_cache_obj):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_get_datetime.return_value = MagicMock(weekday=MagicMock(return_value=1), hour=10)
        mock_get_datetime.return_value.weekday.return_value = 1
        mock_get_datetime.return_value.hour = 10

        mock_sql.return_value = [
            frappe._dict({"d": "2026-08-12", "sales": 100, "covers": 5}),
            frappe._dict({"d": "2026-08-05", "sales": 300, "covers": 15}),
        ]

        result = get_baseline(branch="Trevo Branch", weeks=6)

        self.assertEqual(result["sample_days"], 2)
        self.assertEqual(result["median_sales"], 200.0)
        self.assertEqual(result["median_covers"], 10.0)


@patch(f"{MOD}.check_branch", return_value=None)
@patch(f"{MOD}.frappe.has_permission", return_value=True)
class TestGetFloorLoad(FrappeTestCase):

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    def test_floor_load_returns_waiter_data(self, mock_sql, mock_cache_obj, _perm, _cb):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        mock_cache_instance.get_value.return_value = None

        mock_sql.return_value = [
            {"waiter": "John", "table_count": 3},
            {"waiter": "Jane", "table_count": 1},
        ]

        result = get_floor_load(branch="Trevo Branch")

        self.assertEqual(len(result), 2)
        self.assertEqual(result[0]["waiter"], "John")
        self.assertEqual(result[0]["table_count"], 3)
        mock_cache_instance.set_value.assert_called_once()

    @patch("trevo.trevo.api.trevo_dashboard.frappe.cache")
    @patch("trevo.trevo.api.trevo_dashboard.frappe.db.sql")
    def test_floor_load_cache_hit(self, mock_sql, mock_cache_obj, _perm, _cb):
        mock_cache_instance = MagicMock()
        mock_cache_obj.return_value = mock_cache_instance
        cached_data = [{"waiter": "Alice", "table_count": 2}]
        mock_cache_instance.get_value.return_value = cached_data

        result = get_floor_load(branch="Trevo Branch")

        self.assertEqual(result, cached_data)
        mock_sql.assert_not_called()


class TestFloorLoadScoping(FrappeTestCase):

    @patch(f"{MOD}.frappe.has_permission", return_value=False)
    def test_floor_load_requires_table_read_permission(self, _perm):
        with self.assertRaises(frappe.PermissionError):
            get_floor_load(branch="B1")

    @patch(f"{MOD}.frappe.has_permission", return_value=True)
    def test_floor_load_rejects_branch_outside_user_permission(self, _perm):
        with patch("trevo.trevo.api.trevo_setup.permitted_branches", return_value=["B1"]):
            with self.assertRaises(frappe.PermissionError):
                get_floor_load(branch="B2")


class TestGetTableOrders(FrappeTestCase):

    @patch(f"{MOD}.frappe.session", frappe._dict(user="cashier@example.com"))
    @patch(f"{MOD}.frappe.get_roles", return_value=["Trevo Cashier"])
    @patch(f"{MOD}.check_branch", return_value=None)
    @patch(f"{MOD}.frappe.get_list")
    def test_newest_order_per_table_wins(self, mock_list, _cb, _roles):
        from trevo.trevo.api.trevo_dashboard import get_table_orders
        mock_list.return_value = [
            frappe._dict(name="I1", restaurant_table="T1", grand_total=10, no_of_pax=2, waiter="a", invoice_printed=0, creation="2026-01-01 10:00:00"),
            frappe._dict(name="I2", restaurant_table="T1", grand_total=25, no_of_pax=3, waiter="b", invoice_printed=1, creation="2026-01-01 11:00:00"),
        ]
        out = get_table_orders()
        self.assertEqual(out["T1"]["invoice"], "I2")
        self.assertTrue(out["T1"]["billed"])

    @patch(f"{MOD}.frappe.session", frappe._dict(user="guest@example.com"))
    @patch(f"{MOD}.frappe.get_roles", return_value=["Guest"])
    def test_non_staff_is_refused(self, _roles):
        from trevo.trevo.api.trevo_dashboard import get_table_orders
        with self.assertRaises(frappe.PermissionError):
            get_table_orders()
