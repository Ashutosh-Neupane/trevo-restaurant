"""Fonepay QR rules, with a pretend Fonepay (nothing is sent anywhere). Everything is rolled back:

cd sites && ../env/bin/python -m trevo.trevo.api.test_trevo_fonepay <site>

Run it on a throwaway copy of a site, not the real one.
"""

import sys
import unittest
from unittest.mock import MagicMock, patch

import frappe
from frappe.utils import add_to_date, now_datetime, today

from trevo.trevo.api.trevo_setup import permitted_branches
from trevo.trevo.api import trevo_fonepay as tf

PAYMENT = tf.PAYMENT


class FakeFonepay:
	"""Stands in for tf._http_post. Scripted: which PRNs the guest paid, whether Fonepay is down."""

	def __init__(self):
		self.paid = set()
		self.reported_amount = {}
		self.down = False
		self.refuse_qr = False
		self.calls = []

	def __call__(self, url, payload, read_timeout):
		call = url.rsplit("/", 1)[-1]
		self.calls.append((call, payload))
		if self.down:
			raise tf.FonepayError("Fonepay is down")
		if call == "thirdPartyDynamicQrDownload":
			if self.refuse_qr:
				return 200, {"success": False, "message": "merchant blocked"}
			return 200, {"success": True, "qrMessage": "QR-" + payload["prn"], "thirdpartyQrWebSocketUrl": "wss://fake"}
		prn = payload["prn"]
		if prn in self.paid:
			data = {"success": True, "paymentStatus": "success", "fonepayTraceId": "TRACE-" + prn}
			if prn in self.reported_amount:
				data["amount"] = self.reported_amount[prn]
			return 200, data
		return 200, {"success": True, "paymentStatus": "pending"}

	def count(self, call):
		return sum(1 for c, _ in self.calls if c == call)


class TestTrevoFonepay(unittest.TestCase):
	def setUp(self):
		self.commit, frappe.db.commit = frappe.db.commit, lambda *a, **k: None
		frappe.set_user("Administrator")
		frappe.db.savepoint("t")
		tf.ensure_mode_of_payment()
		s = frappe.get_doc(tf.SETTINGS)
		s.enabled, s.mode_of_payment, s.is_test_mode, s.qr_validity_minutes = 1, "Fonepay", 1, 5
		s.merchant_code, s.username = "M123", "apiuser"
		s.password, s.secret_key = "pw-secret", "key-secret"
		s.save()
		frappe.clear_cache()
		self.fp = FakeFonepay()
		self.patch = patch.object(tf, "_http_post", self.fp)
		self.patch.start()
		frappe.cache().delete_keys("trevo_fonepay_status:*")
		self.bill = self._bill(100)

	def tearDown(self):
		self.patch.stop()
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.db.commit = self.commit
		frappe.clear_cache()

	def _bill(self, total, docstatus=0):
		"""A draft bill with only what Fonepay reads."""
		counter = frappe.get_all("POS Profile", fields=["name", "company"], limit=1)[0]
		bill = frappe.get_doc({"doctype": "POS Invoice", "pos_profile": counter.name, "company": counter.company})
		bill.name = frappe.generate_hash(length=10)
		bill.docstatus = docstatus
		bill.posting_date, bill.posting_time = today(), now_datetime().strftime("%H:%M:%S")
		bill.grand_total = bill.rounded_total = total
		bill.db_insert()
		return bill

	def _qr(self, amount=100, bill=None):
		return tf.create_qr((bill or self.bill).name, amount)

	def _status(self, prn):
		return frappe.db.get_value(PAYMENT, prn, "status")

	def _settle_check(self, needed=100, bill=None):
		bill = bill or self.bill
		doc = frappe._dict(name=bill.name, is_return=0, payments=[frappe._dict(mode_of_payment="Fonepay", amount=needed)])
		tf.validate_pos_invoice(doc)

	# ----------------------------------------------------------- making a QR

	def test_qr_is_signed_and_secrets_are_never_logged(self):
		qr = self._qr(100)
		sent = next(p for c, p in self.fp.calls if c == "thirdPartyDynamicQrDownload")
		expected = tf._signature("key-secret", f"100.00,{qr['prn']},M123,TREVO POS,{self.bill.name}")
		self.assertEqual(sent["dataValidation"], expected)
		self.assertEqual(qr["amount"], 100)
		self.assertTrue(0 < qr["expires_in"] <= 300)
		for row in frappe.get_all("Trevo Fonepay Log", fields=["request", "response"]):
			for text in (row.request or "", row.response or ""):
				for secret in ("pw-secret", "key-secret", "apiuser", "dataValidation"):
					self.assertNotIn(secret, text)

	def test_credentials_are_trimmed(self):
		s = frappe.get_doc(tf.SETTINGS)
		s.merchant_code, s.username, s.secret_key = " M123 ", " apiuser\n", "key-secret \n"
		s.save()
		frappe.clear_cache()
		qr = self._qr(100)
		sent = next(p for c, p in self.fp.calls if c == "thirdPartyDynamicQrDownload")
		self.assertEqual((sent["merchantCode"], sent["username"]), ("M123", "apiuser"))
		self.assertEqual(sent["dataValidation"], tf._signature("key-secret", f"100.00,{qr['prn']},M123,TREVO POS,{self.bill.name}"))

	def test_amount_above_bill_or_zero_is_refused(self):
		for amount in (0, -5, 100.5):
			with self.assertRaises(frappe.ValidationError):
				self._qr(amount)
		self.assertEqual(self.fp.count("thirdPartyDynamicQrDownload"), 0)

	def test_open_qr_is_shown_again_not_remade(self):
		first = self._qr(100)
		second = self._qr(100)
		self.assertEqual(first["prn"], second["prn"])
		self.assertEqual(self.fp.count("thirdPartyDynamicQrDownload"), 1)

	def test_replaced_qr_stays_checkable_and_old_one_is_retired_only_after_new_exists(self):
		first = self._qr(100)
		# Fonepay refuses the next QR: the first one must stay Pending.
		frappe.db.set_value(PAYMENT, first["prn"], "expires_on", add_to_date(now_datetime(), seconds=10))
		self.fp.refuse_qr = True
		with self.assertRaises(frappe.ValidationError):
			self._qr(100)
		self.assertEqual(self._status(first["prn"]), "Pending")
		# Fonepay works again: a new QR is made and the first is retired.
		self.fp.refuse_qr = False
		second = self._qr(100)
		self.assertNotEqual(first["prn"], second["prn"])
		self.assertEqual(self._status(first["prn"]), "Cancelled")
		self.assertEqual(self._status(second["prn"]), "Pending")

	def test_fonepay_down_when_making_qr_changes_nothing(self):
		first = self._qr(100)
		frappe.db.set_value(PAYMENT, first["prn"], "expires_on", add_to_date(now_datetime(), seconds=10))
		self.fp.down = True
		with self.assertRaises(frappe.ValidationError):
			self._qr(100)
		self.assertEqual(self._status(first["prn"]), "Pending")

	def test_new_qr_when_earlier_one_was_already_paid_charges_nobody_twice(self):
		first = self._qr(100)
		self.fp.paid.add(first["prn"])  # the guest paid; the cashier never saw it
		result = self._qr(100)
		self.assertEqual(result.get("already_paid"), 1)
		self.assertEqual(self._status(first["prn"]), "Paid")
		self.assertEqual(self.fp.count("thirdPartyDynamicQrDownload"), 1)

	def test_paid_part_is_taken_off_the_next_qr(self):
		bill = self._bill(300)
		first = self._qr(100, bill)
		self.fp.paid.add(first["prn"])
		second = self._qr(300, bill)
		self.assertEqual(second["amount"], 200)
		sent = [p for c, p in self.fp.calls if c == "thirdPartyDynamicQrDownload"][-1]
		self.assertEqual(sent["amount"], "200.00")

	# ------------------------------------------------- checking / cancelling

	def test_check_status_pending_then_paid_once(self):
		qr = self._qr(100)
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Pending")
		self.fp.paid.add(qr["prn"])
		frappe.cache().delete_keys("trevo_fonepay_status:*")
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Paid")
		calls = self.fp.count("thirdPartyDynamicQrGetStatus")
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Paid")
		self.assertEqual(self.fp.count("thirdPartyDynamicQrGetStatus"), calls)  # Paid is final: no more calls

	def test_same_qr_is_not_asked_more_than_once_in_a_few_seconds(self):
		qr = self._qr(100)
		tf.check_status(qr["prn"])
		tf.check_status(qr["prn"])
		self.assertEqual(self.fp.count("thirdPartyDynamicQrGetStatus"), 1)

	def test_fonepay_down_while_checking_is_soft(self):
		qr = self._qr(100)
		self.fp.down = True
		answer = tf.check_status(qr["prn"])
		self.assertEqual(answer["status"], "Pending")
		self.assertEqual(answer["unverified"], 1)

	def test_closing_the_screen_cancels_an_unpaid_qr(self):
		qr = self._qr(100)
		self.assertEqual(tf.cancel_qr(qr["prn"])["status"], "Cancelled")

	def test_closing_the_screen_never_cancels_a_paid_qr(self):
		qr = self._qr(100)
		self.fp.paid.add(qr["prn"])
		self.assertEqual(tf.cancel_qr(qr["prn"])["status"], "Paid")

	def test_closing_the_screen_with_fonepay_down_leaves_the_qr_pending(self):
		qr = self._qr(100)
		self.fp.down = True
		answer = tf.cancel_qr(qr["prn"])
		self.assertEqual(answer["status"], "Pending")
		self.assertEqual(self._status(qr["prn"]), "Pending")

	def test_late_payment_after_cancel_is_recorded(self):
		qr = self._qr(100)
		tf.cancel_qr(qr["prn"])
		self.fp.paid.add(qr["prn"])  # the guest scanned it after the cashier closed it
		frappe.cache().delete_keys("trevo_fonepay_status:*")
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Paid")
		self.assertIn("cancelled", frappe.db.get_value(PAYMENT, qr["prn"], "note"))

	def test_late_payment_after_expiry_is_recorded(self):
		qr = self._qr(100)
		frappe.db.set_value(PAYMENT, qr["prn"], "expires_on", add_to_date(now_datetime(), minutes=-3))
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Expired")
		self.fp.paid.add(qr["prn"])
		frappe.cache().delete_keys("trevo_fonepay_status:*")
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Paid")

	def test_fonepay_saying_failed_is_shown_as_failed(self):
		qr = self._qr(100)
		with patch.object(tf, "_http_post", return_value=(200, {"success": True, "paymentStatus": "FAILED"})):
			self.assertEqual(tf.check_status(qr["prn"])["status"], "Failed")

	def test_a_failed_attempt_does_not_end_the_qr_the_guest_can_try_again(self):
		qr = self._qr(100)
		with patch.object(tf, "_http_post", return_value=(200, {"success": True, "paymentStatus": "FAILED"})):
			tf.check_status(qr["prn"])
		self.assertEqual(self._status(qr["prn"]), "Failed")
		self.fp.paid.add(qr["prn"])  # second try worked
		frappe.cache().delete_keys("trevo_fonepay_status:*")
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Paid")

	def test_switching_fonepay_off_does_not_switch_the_money_check_off(self):
		self._qr(100)
		frappe.db.set_single_value(tf.SETTINGS, "enabled", 0)
		frappe.clear_cache()
		with self.assertRaises(frappe.ValidationError):
			self._settle_check(100)

	def test_a_settled_bill_gets_no_new_qr(self):
		bill = self._bill(100, docstatus=1)
		with self.assertRaises(frappe.ValidationError):
			self._qr(100, bill)

	def test_other_users_cannot_cancel(self):
		qr = self._qr(100)
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			tf.cancel_qr(qr["prn"])
		with self.assertRaises(frappe.PermissionError):
			tf.check_status(qr["prn"])
		frappe.set_user("Administrator")
		self.assertEqual(self._status(qr["prn"]), "Pending")

	# ----------------------------------------------------- settling the bill

	def test_bill_is_refused_until_fonepay_confirms(self):
		self._qr(100)
		with self.assertRaises(frappe.ValidationError) as e:
			self._settle_check(100)
		self.assertIn("confirmed only", str(e.exception))

	def test_bill_with_confirmed_money_passes(self):
		qr = self._qr(100)
		self.fp.paid.add(qr["prn"])
		self._settle_check(100)

	def test_guest_paid_after_cashier_closed_the_qr_bill_still_settles(self):
		qr = self._qr(100)
		tf.cancel_qr(qr["prn"])
		self.fp.paid.add(qr["prn"])
		self._settle_check(100)
		self.assertEqual(self._status(qr["prn"]), "Paid")

	def test_fonepay_down_while_settling_says_so_and_asks_again_later(self):
		qr = self._qr(100)
		self.fp.down = True
		with self.assertRaises(frappe.ValidationError) as e:
			self._settle_check(100)
		self.assertIn("could not reach Fonepay", str(e.exception))
		self.fp.down = False
		self.fp.paid.add(qr["prn"])
		self._settle_check(100)

	def test_bill_needing_more_than_confirmed_is_refused(self):
		qr = self._qr(100)
		self.fp.paid.add(qr["prn"])
		with self.assertRaises(frappe.ValidationError):
			self._settle_check(150)

	def test_no_fonepay_row_means_no_check(self):
		doc = frappe._dict(name=self.bill.name, is_return=0, payments=[frappe._dict(mode_of_payment="Cash", amount=100)])
		tf.validate_pos_invoice(doc)
		self.assertEqual(len(self.fp.calls), 0)

	def test_returns_are_not_checked(self):
		doc = frappe._dict(name=self.bill.name, is_return=1, payments=[frappe._dict(mode_of_payment="Fonepay", amount=-100)])
		tf.validate_pos_invoice(doc)

	# -------------------------------------------------------- odd money cases

	def test_amount_different_from_qr_is_noted_but_not_blocking(self):
		qr = self._qr(100)
		self.fp.paid.add(qr["prn"])
		self.fp.reported_amount[qr["prn"]] = "90.00"
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Paid")
		self.assertIn("reported 90", frappe.db.get_value(PAYMENT, qr["prn"], "note"))

	def test_money_after_the_bill_closed_is_flagged_for_refund(self):
		bill = self._bill(100, docstatus=1)
		frappe.get_doc(
			{"doctype": PAYMENT, "prn": "LATE-1", "pos_invoice": bill.name, "amount": 100, "status": "Pending", "initiated_at": now_datetime()}
		).insert(ignore_permissions=True)
		self.fp.paid.add("LATE-1")
		tf._confirm("LATE-1", fresh=True)
		self.assertIn("already closed", frappe.db.get_value(PAYMENT, "LATE-1", "note"))

	def test_cancelling_a_paid_bill_tells_the_cashier_to_refund(self):
		qr = self._qr(100)
		self.fp.paid.add(qr["prn"])
		tf.check_status(qr["prn"])
		with patch.object(frappe, "msgprint") as msg:
			tf.on_cancel_pos_invoice(self.bill)
		self.assertEqual(msg.call_count, 1)
		with patch.object(frappe, "msgprint") as msg:
			tf.on_cancel_pos_invoice(self._bill(50))
		self.assertEqual(msg.call_count, 0)

	# ------------------------------------------------- cancelling an unpaid order

	def _doc(self, bill=None):
		return frappe.get_doc("POS Invoice", (bill or self.bill).name)

	def test_cancelling_an_order_the_guest_paid_by_qr_is_refused(self):
		qr = self._qr(100)
		self.fp.paid.add(qr["prn"])  # paid at Fonepay, the cashier has not finished the bill yet
		with self.assertRaisesRegex(frappe.ValidationError, "already received"):
			tf.check_before_cancel(self._doc())
		self.assertEqual(self._status(qr["prn"]), "Paid")

	def test_cancelling_an_order_with_an_unpaid_qr_closes_the_qr(self):
		qr = self._qr(100)
		tf.check_before_cancel(self._doc())
		self.assertEqual(self._status(qr["prn"]), "Cancelled")
		self.assertEqual(self.fp.count("thirdPartyDynamicQrGetStatus"), 1)

	def test_cancelling_an_order_without_qr_asks_fonepay_nothing(self):
		tf.check_before_cancel(self._doc())
		self.assertEqual(self.fp.calls, [])

	def test_fonepay_down_and_a_qr_still_on_screen_stops_the_cancel(self):
		self._qr(100)
		self.fp.down = True
		with self.assertRaisesRegex(frappe.ValidationError, "could not reach Fonepay"):
			tf.check_before_cancel(self._doc())

	def test_fonepay_down_and_the_qr_ran_out_lets_the_cancel_go_on(self):
		qr = self._qr(100)
		frappe.db.set_value(PAYMENT, qr["prn"], "expires_on", add_to_date(now_datetime(), minutes=-3))
		self.fp.down = True
		tf.check_before_cancel(self._doc())  # the 10 minute job still asks about it later

	def test_day_close_never_stops_but_reports_money_taken(self):
		qr = self._qr(100)
		frappe.db.set_value(PAYMENT, qr["prn"], {"status": "Paid", "amount": 100})
		with patch.object(frappe, "log_error") as log:
			tf.check_before_cancel(self._doc(), strict=False)
		self.assertEqual(self.fp.calls[-1][0], "thirdPartyDynamicQrDownload")  # Fonepay was not asked
		self.assertIn("day close", log.call_args.kwargs["title"])

	def test_money_arriving_on_a_cancelled_order_is_reported(self):
		qr = self._qr(100)
		tf.check_before_cancel(self._doc())
		frappe.db.set_value("POS Invoice", self.bill.name, "docstatus", 2)
		frappe.db.set_value(PAYMENT, qr["prn"], {"expires_on": add_to_date(now_datetime(), minutes=-5), "last_checked_at": add_to_date(now_datetime(), minutes=-8)})
		self.fp.paid.add(qr["prn"])
		with patch.object(frappe, "log_error") as log:
			tf.recheck_unfinished()
		self.assertEqual(self._status(qr["prn"]), "Paid")
		self.assertTrue(any("cancelled order" in c.kwargs.get("title", "") for c in log.call_args_list))

	# -------------------------------------------------------- the 10 minute job

	def test_job_records_late_payments_expires_the_rest_and_asks_each_qr_once(self):
		late = self._qr(100)
		tf.cancel_qr(late["prn"])
		other_bill = self._bill(100)
		unpaid = self._qr(100, other_bill)
		for prn in (late["prn"], unpaid["prn"]):
			# Both ran out 5 minutes ago; the last look at them was before that (the cashier closed one at minute 2).
			frappe.db.set_value(PAYMENT, prn, {"expires_on": add_to_date(now_datetime(), minutes=-5), "last_checked_at": add_to_date(now_datetime(), minutes=-8)})
		self.fp.paid.add(late["prn"])
		self.fp.calls.clear()
		tf.recheck_unfinished()
		self.assertEqual(self._status(late["prn"]), "Paid")
		self.assertEqual(self._status(unpaid["prn"]), "Expired")
		self.assertEqual(self.fp.count("thirdPartyDynamicQrGetStatus"), 2)
		tf.recheck_unfinished()  # each was asked after it ran out: nothing new to ask
		self.assertEqual(self.fp.count("thirdPartyDynamicQrGetStatus"), 2)

	def test_job_leaves_qrs_alone_that_are_still_on_screen(self):
		self._qr(100)
		tf.recheck_unfinished()
		self.assertEqual(self.fp.count("thirdPartyDynamicQrGetStatus"), 0)

	def test_job_stops_when_fonepay_is_down(self):
		for _i in range(4):
			qr = self._qr(100, self._bill(100))
			frappe.db.set_value(PAYMENT, qr["prn"], "expires_on", add_to_date(now_datetime(), minutes=-5))
		self.fp.down = True
		tf.recheck_unfinished()
		self.assertEqual(self.fp.count("thirdPartyDynamicQrGetStatus"), 2)

	def test_job_does_nothing_when_fonepay_is_off(self):
		qr = self._qr(100)
		frappe.db.set_value(PAYMENT, qr["prn"], "expires_on", add_to_date(now_datetime(), minutes=-5))
		frappe.db.set_single_value(tf.SETTINGS, "enabled", 0)
		tf.recheck_unfinished()
		self.assertEqual(self.fp.count("thirdPartyDynamicQrGetStatus"), 0)

	def test_a_qr_can_still_be_checked_after_fonepay_is_switched_off(self):
		qr = self._qr(100)
		frappe.db.set_single_value(tf.SETTINGS, "enabled", 0)
		frappe.clear_cache()
		self.fp.paid.add(qr["prn"])
		self.assertEqual(tf.check_status(qr["prn"])["status"], "Paid")
		with self.assertRaises(frappe.ValidationError):
			self._qr(100, self._bill(100))  # but no new QR

	# ------------------------------------------------------------- the wire

	def test_server_errors_and_unreadable_answers_are_fonepay_errors(self):
		self.patch.stop()
		try:
			for status, body, ok in ((502, "<html>bad gateway</html>", False), (200, "not json", False), (200, "[1]", False)):
				res = MagicMock(status_code=status)
				res.json.side_effect = ValueError if body in ("<html>bad gateway</html>", "not json") else None
				res.json.return_value = [1]
				session = MagicMock()
				session.post.return_value = res
				with patch.object(tf, "_get_session", return_value=session), self.assertRaises(tf.FonepayError):
					tf._http_post("https://x/api", {}, 5)
			res = MagicMock(status_code=200)
			res.json.return_value = {"success": True}
			session = MagicMock()
			session.post.return_value = res
			with patch.object(tf, "_get_session", return_value=session):
				self.assertEqual(tf._http_post("https://x/api", {"a": 1}, 5), (200, {"success": True}))
			session.post.assert_called_once()
			self.assertEqual(session.post.call_args.kwargs["timeout"], (tf.CONNECT_TIMEOUT, 5))
		finally:
			self.patch.start()

	def test_test_server_address_is_used_only_in_test_mode(self):
		s = frappe.get_doc(tf.SETTINGS)
		s.test_api_url = "https://sandbox.example.com/api/"
		s.save()
		frappe.clear_cache()
		self._qr(100)
		self.assertEqual(tf._api_base(frappe.get_doc(tf.SETTINGS)), "https://sandbox.example.com/api")
		s.is_test_mode = 0
		self.assertEqual(tf._api_base(s), tf.LIVE_API)
		s.is_test_mode, s.test_api_url = 1, ""
		self.assertEqual(tf._api_base(s), tf.DEFAULT_TEST_API)

	# ------------------------------------------------------- settings screen

	def test_settings_reject_bad_input(self):
		with self.assertRaises(frappe.ValidationError):
			tf.save_settings({"is_test_mode": 1, "test_api_url": "http://insecure.example.com"})
		with self.assertRaises(frappe.ValidationError):
			tf.save_settings({"merchant_code": {"$ne": ""}})  # not text
		with self.assertRaises(frappe.ValidationError):
			tf.save_settings("[1, 2]")
		s = frappe.get_doc(tf.SETTINGS)
		s.merchant_code = ""
		s.save()
		with self.assertRaises(frappe.ValidationError):
			tf.save_settings({"enabled": 1})  # switched on without credentials

	def test_settings_trim_and_never_return_secrets(self):
		frappe.db.set_single_value(tf.SETTINGS, "enabled", 0)
		with patch.object(tf, "_ensure_mode_account"):
			out = tf.save_settings({"enabled": 0, "merchant_code": "  M999 ", "username": "u2\n", "password": "  ", "secret_key": " new-key \n"})
		self.assertEqual(out["merchant_code"], "M999")
		self.assertEqual(out["username"], "u2")
		self.assertTrue(out["has_password"] and out["has_secret_key"])
		self.assertNotIn("new-key", str(out))
		self.assertEqual(frappe.get_doc(tf.SETTINGS).get_password("secret_key"), "new-key")
		self.assertEqual(frappe.get_doc(tf.SETTINGS).get_password("password"), "pw-secret")  # blank = keep

	def test_fonepay_settings_are_for_the_owner_or_a_manager_of_every_branch(self):
		# found by the training-picture script: a one-branch manager's save was refused half-way (no write right on the other
		# branches' POS Profiles) and nothing was saved. Now the refusal is clear and up front; an unrestricted manager can save.
		user = "fp.manager@example.com"
		if not frappe.db.exists("User", user):
			frappe.get_doc({"doctype": "User", "email": user, "first_name": "FP", "send_welcome_email": 0, "roles": [{"role": "Trevo Manager"}]}).insert(ignore_permissions=True)
		branches = frappe.get_all("Branch", pluck="name")
		frappe.set_user(user)
		self.assertIsNone(permitted_branches())
		tf.save_settings({"enabled": 1})  # a manager of every branch: fine
		frappe.set_user("Administrator")
		frappe.get_doc({"doctype": "User Permission", "user": user, "allow": "Branch", "for_value": branches[0]}).insert(ignore_permissions=True)
		frappe.clear_cache(user=user)
		frappe.set_user(user)
		with self.assertRaisesRegex(frappe.PermissionError, "Only the owner"):
			tf.save_settings({"enabled": 1})
		frappe.set_user("Administrator")

	def test_only_managers_change_settings(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			tf.get_settings()
		with self.assertRaises(frappe.PermissionError):
			tf.save_settings({"enabled": 0})


if __name__ == "__main__":
	frappe.init(sys.argv.pop(1))
	frappe.connect()
	with patch("frappe.publish_realtime"), patch("frappe.enqueue"):
		unittest.main(verbosity=2)
