"""Fonepay dynamic QR for the Trevo POS.

Ported from DnDTS-Tech-NEPAL/SaathimartQr (saathimart_fonepay), adapted to
restaurant bills (POS Invoice) and hardened.

Rules this file keeps:

* A QR is finished only when Fonepay says so, never because someone clicked
  Close. Cancelling a QR here does not cancel it at Fonepay: the guest can still
  scan it until it runs out. So Cancelled and Expired QRs are asked about again
  (when the cashier opens the QR screen again, when the bill is settled, and by a
  job every 10 minutes) and become Paid if the money came. Paid is final.
* Before a QR is replaced or cancelled, Fonepay is asked whether the old one was
  already paid. If it was, nobody is charged twice.
* The browser's word is never enough. "Paid" comes only from Fonepay's status
  call. A bill with a Fonepay payment cannot be settled until Fonepay confirmed
  enough money for it (validate_pos_invoice).
* Marking Paid locks the row, so two checks running together cannot both act.
* If Fonepay cannot be reached we do not know, so nothing is cancelled or expired
  on that evidence; the next check asks again.
* Passwords never reach the payment log; settings are trimmed of stray spaces.

Fonepay calls (merchantDetailsForThirdParty):
  thirdPartyDynamicQrDownload  dataValidation = HMAC-SHA512(secret, "AMOUNT,PRN,MERCHANT,REMARKS1,REMARKS2")
  thirdPartyDynamicQrGetStatus dataValidation = HMAC-SHA512(secret, "PRN,MERCHANT")
"""

import hashlib
import hmac
from datetime import timedelta

import frappe
import requests
from frappe import _
from frappe.utils import add_to_date, cint, flt, get_datetime, now_datetime
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

SETTINGS = "Trevo Fonepay Settings"
PAYMENT = "Trevo Fonepay Payment"
LIVE_API = "https://merchantapi.fonepay.com/api"
# Fonepay Dynamic QR doc v1.1 (Jul 2024). Older integrations used dev-merchantapi.fonepay.com;
# the address is a setting (Settings > Payments) because Fonepay gives the test address with the test account.
DEFAULT_TEST_API = "https://uat-new-merchant-api.fonepay.com/api"

CONNECT_TIMEOUT = 5
QR_READ_TIMEOUT = 15  # creating a QR
STATUS_READ_TIMEOUT = 8  # status checks are polled: fail fast, ask again

THROTTLE_SECONDS = 3  # the same QR is asked about at most once in 3 s, from every till together
REUSE_MIN_SECONDS = 45  # an open QR with at least this long left is shown again instead of making a new one
QRS_TO_CHECK = 3  # newest QRs of a bill asked about before a new one is made or the bill is settled
RECHECK_GRACE_SECONDS = 60  # a QR is asked about once more this long after it ran out
RECHECK_HOURS = 24  # ... for a day
MAX_RECHECKS_PER_RUN = 20

STILL_PAYABLE = ("Pending", "Cancelled", "Expired", "Failed")  # the guest could still pay these at Fonepay
FAILED_WORDS = ("failed", "failure", "cancelled", "canceled", "expired")

SECRET_FIELDS = ("password", "username", "dataValidation")


class FonepayError(Exception):
	"""Fonepay could not be reached or gave an unusable answer. Safe to ask again."""


# ------------------------------------------------------------------ http

_session = None


def _get_session():
	"""One pooled session per worker. Only connection failures are retried: a request that
	reached Fonepay and timed out is never sent a second time (a QR must not be made twice)."""
	global _session
	if _session is None:
		session = requests.Session()
		retry = Retry(total=2, connect=2, read=0, status=0, backoff_factor=0.3)
		session.mount("https://", HTTPAdapter(pool_connections=5, pool_maxsize=20, max_retries=retry))
		_session = session
	return _session


def _http_post(url, payload, read_timeout):
	"""(http status, parsed answer). Raises FonepayError for anything that is not a usable JSON object."""
	try:
		res = _get_session().post(url, json=payload, timeout=(CONNECT_TIMEOUT, read_timeout))
	except requests.RequestException as e:
		raise FonepayError(_("Could not reach Fonepay: {0}").format(e)) from e
	if res.status_code >= 500:
		raise FonepayError(_("Fonepay is having a problem right now (HTTP {0}).").format(res.status_code))
	try:
		data = res.json()
	except ValueError as e:
		raise FonepayError(_("Fonepay sent an answer Trevo cannot read (HTTP {0}).").format(res.status_code)) from e
	if not isinstance(data, dict):
		raise FonepayError(_("Fonepay sent an unexpected answer (HTTP {0}).").format(res.status_code))
	return res.status_code, data


def _clean(value):
	"""Pasted credentials often carry a space or newline; Fonepay treats ' 98xxxxxxxx' as another user."""
	return (value or "").strip()


def _signature(secret, message):
	return hmac.new(secret.encode(), message.encode(), hashlib.sha512).hexdigest()


def _redact(data):
	if not isinstance(data, dict):
		return data
	return {k: v for k, v in data.items() if k not in SECRET_FIELDS}


def _log(path, payload, response=None, http_status=None, error=None, pos_invoice=None, commit=True):
	"""Keep every request and answer (secrets removed). Deleted after 120 days.

	`commit` keeps the log even when the step after it fails. Inside a bill being settled
	it is off: a commit there would save half of the sale.
	"""
	try:
		frappe.get_doc(
			{
				"doctype": "Trevo Fonepay Log",
				"call": path,
				"prn": (payload or {}).get("prn"),
				"pos_invoice": pos_invoice,
				"ok": 1 if (response and not error and (response.get("success") or "paymentStatus" in response)) else 0,
				"http_status": http_status,
				"sent_at": now_datetime(),
				"request": frappe.as_json(_redact(payload)),
				"response": frappe.as_json(_redact(response)) if response is not None else None,
				"error": error,
			}
		).insert(ignore_permissions=True)
		if commit:
			frappe.db.commit()
	except Exception:
		frappe.log_error(title="Fonepay log failed", message=frappe.get_traceback())


# -------------------------------------------------------------- settings


def _settings(require_enabled=True):
	"""Settings with credentials. Asking about a QR that already exists works even after Fonepay is
	switched off (the money may still arrive); making a new QR needs it on."""
	s = frappe.get_cached_doc(SETTINGS)
	if require_enabled and not s.enabled:
		frappe.throw(_("Fonepay is not switched on. Turn it on in Settings > Payments."))
	return s


def _credentials(settings):
	merchant, username = _clean(settings.merchant_code), _clean(settings.username)
	secret = _clean(settings.get_password("secret_key", raise_exception=False))
	password = _clean(settings.get_password("password", raise_exception=False))
	if not (merchant and username and secret and password):
		frappe.throw(_("Fonepay settings are incomplete. Enter the merchant code, API username, password and secret key."))
	return merchant, username, secret, password


def _api_base(settings):
	if not settings.is_test_mode:
		return LIVE_API
	return (_clean(settings.get("test_api_url")) or DEFAULT_TEST_API).rstrip("/")


def _call(settings, path, payload, read_timeout, pos_invoice=None, commit=True):
	url = f"{_api_base(settings)}/merchant/merchantDetailsForThirdParty/{path}"
	try:
		http_status, data = _http_post(url, payload, read_timeout)
	except FonepayError as e:
		_log(path, payload, error=str(e), pos_invoice=pos_invoice, commit=commit)
		raise
	_log(path, payload, response=data, http_status=http_status, pos_invoice=pos_invoice, commit=commit)
	return data


# ----------------------------------------------------------------- state


def _state(data):
	"""'paid' | 'failed' | 'pending'. Only the payment fields decide: the top-level `success`
	flag means the call worked, not that the guest paid."""
	if not isinstance(data, dict):
		return "pending"
	status = str(data.get("paymentStatus") or "").strip().lower()
	if status == "success" or data.get("paymentSuccess") is True:
		return "paid"
	if status in FAILED_WORDS:
		return "failed"
	return "pending"


def _trace_id(data):
	for key in ("fonepayTraceId", "traceId", "transactionId"):
		if data.get(key):
			return str(data[key])
	return ""


def _group_of(doc):
	"""A merged bill can be settled from either bill of the pair (see make_invoice)."""
	group = {doc.name}
	if doc.get("custom_merged_pos_invoice"):
		group.add(doc.custom_merged_pos_invoice)
	group.update(frappe.get_all("POS Invoice", filters={"custom_merged_pos_invoice": doc.name}, pluck="name"))
	return list(group)


def _paid_total(group):
	rows = frappe.get_all(PAYMENT, filters={"status": "Paid", "pos_invoice": ["in", group]}, fields=["amount"])
	return flt(sum(flt(r.amount) for r in rows), 2)


def _unresolved(group):
	"""Newest QRs of the bill that the guest could still pay."""
	return frappe.get_all(
		PAYMENT,
		filters={"status": ["in", list(STILL_PAYABLE)], "pos_invoice": ["in", group]},
		fields=["name", "status", "amount", "expires_on", "qr_message", "ws_url"],
		order_by="creation desc",
		limit=QRS_TO_CHECK,
	)


def _mark_paid(prn, data):
	"""Record the money. The row is locked, so only the first check to see "paid" records it."""
	if frappe.db.get_value(PAYMENT, prn, "status", for_update=True) == "Paid":
		return
	pay = frappe.db.get_value(PAYMENT, prn, ["pos_invoice", "amount", "status"], as_dict=True)
	notes = []
	reported = flt(data.get("amount"))
	if reported > 0 and abs(reported - flt(pay.amount)) > 0.01:
		notes.append(_("Fonepay reported {0}, the QR was for {1}.").format(reported, pay.amount))
	bill = frappe.db.get_value("POS Invoice", pay.pos_invoice, "docstatus")
	if bill in (None, 1, 2):
		notes.append(_("Paid after the bill was already closed. Refund it in the Fonepay merchant portal."))
	elif pay.status in ("Cancelled", "Expired", "Failed"):
		notes.append(_("Paid after this QR was {0}.").format(pay.status.lower()))
	if notes:
		frappe.log_error(title="Fonepay: check this payment", message=f"{prn} / {pay.pos_invoice}: " + " ".join(notes))
	frappe.db.set_value(
		PAYMENT,
		prn,
		{
			"status": "Paid",
			"paid_at": now_datetime(),
			"trace_id": _trace_id(data),
			"response": frappe.as_json(_redact(data)),
			"note": " ".join(notes) or None,
		},
	)


def _confirm(prn, fresh=False, commit=True):
	"""Ask Fonepay about one QR; records Paid (or Failed). Returns 'paid' | 'failed' | 'pending'.
	Raises FonepayError when Fonepay cannot be reached."""
	pay = frappe.db.get_value(PAYMENT, prn, ["pos_invoice", "status"], as_dict=True)
	if not pay:
		frappe.throw(_("Unknown Fonepay payment"), frappe.DoesNotExistError)
	if pay.status == "Paid":
		return "paid"

	cache, key = frappe.cache(), f"trevo_fonepay_status:{prn}"
	cached = None if fresh else cache.get_value(key)
	if cached:
		return cached

	settings = _settings(require_enabled=False)
	merchant, username, secret, password = _credentials(settings)
	data = _call(
		settings,
		"thirdPartyDynamicQrGetStatus",
		{
			"prn": prn,
			"merchantCode": merchant,
			"dataValidation": _signature(secret, f"{prn},{merchant}"),
			"username": username,
			"password": password,
		},
		STATUS_READ_TIMEOUT,
		pos_invoice=pay.pos_invoice,
		commit=commit,
	)
	state = _state(data)
	frappe.db.set_value(PAYMENT, prn, "last_checked_at", now_datetime(), update_modified=False)
	if state == "paid":
		_mark_paid(prn, data)
	elif state == "failed" and pay.status == "Pending":
		# Not final: the guest may scan the same QR again, so a Failed QR is still asked about.
		frappe.db.set_value(PAYMENT, prn, "status", "Failed")
	else:
		cache.set_value(key, state, expires_in_sec=THROTTLE_SECONDS)
	return state


def _seconds_left(expires_on):
	return max(int((get_datetime(expires_on) - now_datetime()).total_seconds()), 0) if expires_on else 0


def _qr_answer(prn, qr_message, ws_url, amount, expires_on):
	# `expires_in` (seconds) so the browser's clock and time zone do not matter.
	return {
		"prn": prn,
		"qr_message": qr_message,
		"ws_url": ws_url,
		"amount": flt(amount, 2),
		"expires_on": expires_on,
		"expires_in": _seconds_left(expires_on),
	}


def _payment_for_user(prn, permission="read"):
	pay = frappe.db.get_value(PAYMENT, prn, ["name", "pos_invoice", "status", "trace_id", "expires_on"], as_dict=True)
	if not pay:
		frappe.throw(_("Unknown Fonepay payment"), frappe.DoesNotExistError)
	frappe.get_doc("POS Invoice", pay.pos_invoice).check_permission(permission)
	return pay


# ------------------------------------------------------------- endpoints


@frappe.whitelist(methods=["GET"])
def get_config():
	"""What the POS needs to know: is Fonepay on, and which payment mode is it."""
	s = frappe.get_cached_doc(SETTINGS)
	return {"enabled": cint(s.enabled), "mode_of_payment": s.mode_of_payment if s.enabled else None}


@frappe.whitelist(methods=["POST"])
def create_qr(invoice, amount):
	"""A QR for `amount` of a draft bill (the bill's whole Fonepay share; what Fonepay already
	confirmed for it is taken off). Returns the QR to draw, or `already_paid`."""
	settings = _settings()
	doc = frappe.get_doc("POS Invoice", invoice)
	doc.check_permission("write")
	# One QR request per bill at a time: a second till waits here, then sees the first till's QR and reuses it.
	if frappe.db.get_value("POS Invoice", invoice, "docstatus", for_update=True) != 0:
		frappe.throw(_("This bill is already settled."))

	amount = flt(amount, 2)
	bill_total = flt(doc.rounded_total or doc.grand_total, 2)
	if amount <= 0:
		frappe.throw(_("Enter the amount to collect by Fonepay."))
	if amount > bill_total + 0.01:
		frappe.throw(_("Fonepay amount {0} is more than the bill total {1}.").format(amount, bill_total))

	group = _group_of(doc)

	# Earlier QRs may have been paid after their window was closed or cancelled.
	try:
		for row in _unresolved(group):
			_confirm(row.name, fresh=True)
	except FonepayError as e:
		frappe.throw(_("Could not check the earlier Fonepay QR of this bill. {0} Try again in a moment.").format(e))

	paid = _paid_total(group)
	if paid + 0.01 >= amount:
		last = frappe.get_all(PAYMENT, filters={"status": "Paid", "pos_invoice": ["in", group]}, fields=["name", "trace_id"], order_by="paid_at desc", limit=1)
		return {"already_paid": 1, "status": "Paid", "prn": last[0].name if last else None, "trace_id": last[0].trace_id if last else None, "amount": paid}
	due = flt(amount - paid, 2)

	open_rows = _unresolved(group)
	for row in open_rows:
		if (
			row.status == "Pending"
			and row.qr_message
			and abs(flt(row.amount) - due) <= 0.01
			and _seconds_left(row.expires_on) >= REUSE_MIN_SECONDS
		):
			return _qr_answer(row.name, row.qr_message, row.ws_url, row.amount, row.expires_on)

	merchant, username, secret, password = _credentials(settings)
	amt = f"{due:.2f}"
	prn = f"{invoice}-{frappe.generate_hash(length=6)}"[-50:]
	remarks1, remarks2 = "TREVO POS", invoice[:50]
	try:
		data = _call(
			settings,
			"thirdPartyDynamicQrDownload",
			{
				"amount": amt,
				"remarks1": remarks1,
				"remarks2": remarks2,
				"prn": prn,
				"merchantCode": merchant,
				"dataValidation": _signature(secret, f"{amt},{prn},{merchant},{remarks1},{remarks2}"),
				"username": username,
				"password": password,
			},
			QR_READ_TIMEOUT,
			pos_invoice=invoice,
		)
	except FonepayError as e:
		frappe.throw(_("Could not get a QR from Fonepay. {0}").format(e))
	if not data.get("success") or not data.get("qrMessage"):
		frappe.throw(_("Fonepay refused the QR: {0}").format(data.get("message") or _("unknown error")))

	expires_on = add_to_date(now_datetime(), minutes=cint(settings.qr_validity_minutes) or 5)
	frappe.get_doc(
		{
			"doctype": PAYMENT,
			"prn": prn,
			"pos_invoice": invoice,
			"amount": due,
			"status": "Pending",
			"initiated_at": now_datetime(),
			"expires_on": expires_on,
			"qr_message": data.get("qrMessage"),
			"ws_url": data.get("thirdpartyQrWebSocketUrl"),
			"response": frappe.as_json(_redact(data)),
		}
	).insert(ignore_permissions=True)

	# Only now, with a new QR in hand, the older open ones are retired (still asked about later).
	for row in open_rows:
		if row.status == "Pending":
			frappe.db.set_value(PAYMENT, row.name, {"status": "Cancelled", "note": _("Replaced by a new QR.")})
	return _qr_answer(prn, data.get("qrMessage"), data.get("thirdpartyQrWebSocketUrl"), due, expires_on)


@frappe.whitelist(methods=["POST"])
def check_status(prn):
	"""Ask Fonepay whether this QR was paid. Polled by the POS every few seconds.
	When Fonepay cannot be reached the answer says `unverified` and the QR keeps its status."""
	pay = _payment_for_user(prn)
	if pay.status == "Paid":
		return {"status": pay.status, "trace_id": pay.trace_id}

	try:
		_confirm(prn)
	except FonepayError as e:
		return {"status": pay.status, "unverified": 1, "message": str(e)}

	now = frappe.db.get_value(PAYMENT, prn, ["status", "trace_id"], as_dict=True)
	if now.status == "Pending" and pay.expires_on and get_datetime(pay.expires_on) < now_datetime():
		frappe.db.set_value(PAYMENT, prn, "status", "Expired")
		now.status = "Expired"
	return {"status": now.status, "trace_id": now.trace_id}


@frappe.whitelist(methods=["POST"])
def cancel_qr(prn):
	"""The cashier closed the QR screen. Fonepay is asked first: a QR that was paid stays Paid,
	and when Fonepay cannot be reached the QR stays Pending (it is not known to be unpaid)."""
	pay = _payment_for_user(prn, permission="write")
	if pay.status == "Pending":
		try:
			_confirm(prn, fresh=True)
		except FonepayError as e:
			return {"status": "Pending", "unverified": 1, "message": str(e)}
		if frappe.db.get_value(PAYMENT, prn, "status") == "Pending":
			frappe.db.set_value(PAYMENT, prn, "status", "Cancelled")
	return {"status": frappe.db.get_value(PAYMENT, prn, "status")}


# ---------------------------------------------------------- doc events


def validate_pos_invoice(doc, method=None):
	"""POS Invoice before_submit: a Fonepay payment row needs confirmed Fonepay money.

	A QR the guest paid after the cashier closed it is found here: Fonepay is asked about the
	bill's open QRs before the bill is refused."""
	if doc.is_return:
		return
	settings = frappe.get_cached_doc(SETTINGS)
	if not settings.mode_of_payment:  # never set up. Switched off later still counts: the money must exist.
		return
	needed = flt(sum(flt(p.amount) for p in doc.payments if p.mode_of_payment == settings.mode_of_payment), 2)
	if needed <= 0.005:
		return

	group = _group_of(doc)
	paid = _paid_total(group)
	if paid + 0.01 < needed:
		try:
			for row in _unresolved(group):
				_confirm(row.name, fresh=True, commit=False)
		except FonepayError:
			frappe.throw(
				_("Trevo could not reach Fonepay to confirm the payment of {0}. Try again in a moment, or take another payment method.").format(doc.name),
				title=_("Fonepay not reachable"),
			)
		paid = _paid_total(group)

	if paid + 0.01 < needed:
		frappe.throw(
			_("{0} of {1} is marked as Fonepay, but Fonepay has confirmed only {2}. Show the Fonepay QR and wait for it to be paid.").format(
				frappe.format_value(needed, {"fieldtype": "Currency"}),
				doc.name,
				frappe.format_value(paid, {"fieldtype": "Currency"}),
			),
			title=_("Fonepay payment not received"),
		)
	if paid > needed + 0.01:
		frappe.log_error(
			title="Fonepay: more money than the bill's Fonepay share",
			message=f"{doc.name}: Fonepay received {paid}, the bill takes {needed}. Refund the difference in the Fonepay merchant portal.",
		)


def on_cancel_pos_invoice(doc, method=None):
	"""A cancelled bill does not give Fonepay money back. Say so."""
	paid = frappe.get_all(PAYMENT, filters={"pos_invoice": doc.name, "status": "Paid"}, fields=["name", "trace_id", "amount"])
	if paid:
		refs = ", ".join(f"{p.trace_id or p.name} ({frappe.format_value(p.amount, {'fieldtype': 'Currency'})})" for p in paid)
		frappe.msgprint(
			_("This bill was paid by Fonepay: {0}. Refund it in the Fonepay merchant portal.").format(refs),
			title=_("Refund the Fonepay payment"),
			indicator="orange",
		)


def check_before_cancel(doc, strict=True):
	"""An unpaid order is about to be cancelled: money Fonepay took for it must not vanish.

	strict (staff cancel or clear a table): Fonepay is asked about the order's open QRs; money already
	received stops the cancel (finish the bill, or refund in the Fonepay merchant portal), and so does a QR
	the guest can still scan when Fonepay cannot be reached. Not strict (the day-close sweep): nothing is
	asked and nothing stops the day close, but received money is written to the Error Log for the manager.
	Either way, QRs that were still open are closed; the recheck job still catches money paid on them later."""
	group = _group_of(doc)
	if not frappe.db.exists(PAYMENT, {"pos_invoice": ["in", group]}):
		return
	if strict:
		live_unchecked = False
		for row in _unresolved(group):
			try:
				_confirm(row.name, fresh=True, commit=False)
			except FonepayError:
				if row.status == "Pending" and row.expires_on and get_datetime(row.expires_on) > now_datetime():
					live_unchecked = True
		paid = _paid_total(group)
		if paid > 0.005:
			frappe.throw(
				_("Fonepay has already received {0} for {1}. Take the payment to finish the bill, or refund it in the Fonepay merchant portal before cancelling.").format(
					frappe.format_value(paid, {"fieldtype": "Currency"}), doc.name
				),
				title=_("Fonepay money received"),
			)
		if live_unchecked:
			frappe.throw(
				_("A Fonepay QR of {0} is still open and Trevo could not reach Fonepay to check whether the guest paid. Try again in a moment.").format(doc.name),
				title=_("Fonepay not reachable"),
			)
	else:
		paid = _paid_total(group)
		if paid > 0.005:
			frappe.log_error(
				title="Fonepay: money on an order cancelled at day close",
				message=f"{doc.name} was cancelled when the day was closed, but Fonepay received {paid} for it. Refund it in the Fonepay merchant portal, or reopen the order and take the payment.",
			)
	for prn in frappe.get_all(PAYMENT, filters={"status": "Pending", "pos_invoice": ["in", group]}, pluck="name"):
		frappe.db.set_value(PAYMENT, prn, "status", "Cancelled")


def _warn_money_on_cancelled_order(prn):
	"""Money arrived on a QR whose order was cancelled meanwhile: nobody will finish that bill, so say so."""
	pay = frappe.db.get_value(PAYMENT, prn, ["status", "pos_invoice", "amount", "trace_id"], as_dict=True)
	if pay and pay.status == "Paid" and frappe.db.get_value("POS Invoice", pay.pos_invoice, "docstatus") == 2:
		frappe.log_error(
			title="Fonepay: money on a cancelled order",
			message=f"Fonepay received {pay.amount} (trace {pay.trace_id or prn}) for {pay.pos_invoice}, which is cancelled. Refund it in the Fonepay merchant portal.",
		)


def recheck_unfinished():
	"""Every 10 minutes: QRs that ran out (or were cancelled) are asked about once more, a minute
	after their time is up, because the guest could scan them until then. Late money is recorded;
	the rest becomes Expired. Each QR costs at most a call or two."""
	if not frappe.db.get_single_value(SETTINGS, "enabled"):
		return
	now = now_datetime()
	grace = timedelta(seconds=RECHECK_GRACE_SECONDS)
	rows = frappe.get_all(
		PAYMENT,
		filters={
			"status": ["in", list(STILL_PAYABLE)],
			"initiated_at": [">=", add_to_date(now, hours=-RECHECK_HOURS)],
			"expires_on": ["<", now - grace],
		},
		fields=["name", "status", "expires_on", "last_checked_at"],
		order_by="initiated_at desc",
		limit=100,
	)
	todo = [r for r in rows if not r.last_checked_at or get_datetime(r.last_checked_at) <= get_datetime(r.expires_on) + grace]
	errors = 0
	for row in todo[:MAX_RECHECKS_PER_RUN]:
		try:
			_confirm(row.name, fresh=True)
		except FonepayError:
			errors += 1
			if errors >= 2:  # Fonepay is down: try again next time
				break
			continue
		except Exception:
			frappe.log_error(title="Fonepay recheck failed", message=frappe.get_traceback())
			continue
		if frappe.db.get_value(PAYMENT, row.name, "status") == "Pending":
			frappe.db.set_value(PAYMENT, row.name, "status", "Expired")
		_warn_money_on_cancelled_order(row.name)
		frappe.db.commit()


def ensure_mode_of_payment():
	"""Create the "Fonepay" Mode of Payment (Bank type) if it is missing."""
	if not frappe.db.exists("Mode of Payment", "Fonepay"):
		frappe.get_doc({"doctype": "Mode of Payment", "mode_of_payment": "Fonepay", "type": "Bank", "enabled": 1}).insert(
			ignore_permissions=True
		)


# ------------------------------------------------------------- settings page

MANAGER_ROLES = {"System Manager", "Trevo Admin", "Trevo Manager"}
PLAIN_FIELDS = ("enabled", "mode_of_payment", "is_test_mode", "qr_validity_minutes", "merchant_code", "username", "test_api_url")
TEXT_FIELDS = ("mode_of_payment", "merchant_code", "username", "test_api_url")
SECRET_INPUTS = ("password", "secret_key")


def _check_manager():
	if frappe.session.user != "Administrator" and not (MANAGER_ROLES & set(frappe.get_roles())):
		frappe.throw(_("Only managers can change payment settings."), frappe.PermissionError)


@frappe.whitelist(methods=["GET"])
def get_settings():
	"""Settings for /trevo Settings > Payments. Secrets are never sent back, only whether they are set."""
	_check_manager()
	s = frappe.get_doc(SETTINGS)
	out = {f: s.get(f) for f in PLAIN_FIELDS}
	out["test_api_url"] = out["test_api_url"] or DEFAULT_TEST_API
	out["has_password"] = bool(s.password)
	out["has_secret_key"] = bool(s.secret_key)
	out["profiles"] = [
		{
			"name": p.name,
			"has_fonepay": bool(
				s.mode_of_payment
				and frappe.db.exists("POS Payment Method", {"parent": p.name, "mode_of_payment": s.mode_of_payment})
			),
		}
		for p in frappe.get_all("POS Profile", filters={"disabled": 0}, fields=["name"])
	]
	return out


@frappe.whitelist(methods=["POST"])
def save_settings(values):
	"""Save Fonepay settings and offer the Fonepay mode on every active POS Profile."""
	_check_manager()
	# One Fonepay merchant account serves the whole site and this puts it on every branch's till, so a manager who is
	# limited to some branches may not change it (Frappe would also refuse the other branches' POS Profiles half-way).
	from trevo.trevo.api.trevo_setup import permitted_branches

	if permitted_branches() is not None:
		frappe.throw(_("Only the owner, or a manager of every branch, can change the Fonepay settings."), frappe.PermissionError)
	values = frappe.parse_json(values)
	if not isinstance(values, dict):
		frappe.throw(_("Settings were not understood."))
	for f in TEXT_FIELDS + SECRET_INPUTS:
		if f in values and not isinstance(values[f], str):
			frappe.throw(_("{0} must be text.").format(f))

	s = frappe.get_doc(SETTINGS)
	for f in PLAIN_FIELDS:
		if f in values:
			s.set(f, _clean(values[f]) if f in TEXT_FIELDS else values[f])
	# Blank secret boxes mean "keep what is saved".
	for f in SECRET_INPUTS:
		if _clean(values.get(f)):
			s.set(f, _clean(values[f]))

	test_url = _clean(s.get("test_api_url"))
	if test_url and not test_url.lower().startswith("https://"):
		frappe.throw(_("The Fonepay test address must start with https://"))
	if s.enabled:
		# A new value typed in this save counts; otherwise the saved one must exist.
		have = {f: bool(_clean(values.get(f))) or bool(s.get_password(f, raise_exception=False)) for f in SECRET_INPUTS}
		if not (_clean(s.merchant_code) and _clean(s.username) and all(have.values())):
			frappe.throw(_("Enter the merchant code, API username, password and secret key to switch on Fonepay."))
		if not s.mode_of_payment:
			ensure_mode_of_payment()
			s.mode_of_payment = "Fonepay"
	s.save()

	if s.enabled:
		for profile in frappe.get_all("POS Profile", filters={"disabled": 0}, fields=["name", "company"]):
			_ensure_mode_account(s.mode_of_payment, profile.company)
			if not frappe.db.exists("POS Payment Method", {"parent": profile.name, "mode_of_payment": s.mode_of_payment}):
				doc = frappe.get_doc("POS Profile", profile.name)
				doc.append("payments", {"mode_of_payment": s.mode_of_payment})
				doc.save()
	return get_settings()


def _ensure_mode_account(mode, company):
	"""A POS payment mode needs a ledger account per company: Fonepay gets its own under Bank Accounts."""
	from trevo.trevo.api.trevo_payments import ensure_mode_account

	ensure_mode_account(mode, company)
