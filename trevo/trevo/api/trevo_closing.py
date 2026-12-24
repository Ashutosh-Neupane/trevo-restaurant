"""Closing a till session.

The POS asks for a summary, the cashier counts the money, and `close_session` builds and
submits the POS Closing Entry in one request, so a failed attempt leaves nothing behind.

ERPNext only submits a closing that lists every unposted bill of the session, and only
accepts bills created by the closing user. In a restaurant waiters, cashiers and the QR
menu all create bills for one till, so `TrevoPOSClosingEntry` lists every unposted bill of
the till itself and skips the creator check. Closings made in Desk work the same way.
"""

import json

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt, get_datetime, now_datetime

from erpnext.accounts.doctype.pos_closing_entry.pos_closing_entry import get_payments, get_taxes

from trevo.trevo.api.trevo_invoicing import AFTER_PAYMENT, get_timing, get_unposted_bills, make_sales_invoice_now

SUPERVISOR_ROLES = {"Trevo Manager", "Trevo Admin", "System Manager", "Accounts Manager"}
# Orders still unpaid when the day is closed are cancelled with this reason (the closing's name goes in the
# brackets), and a button can bring them back.
SWEEP_REASON = "Day closed ({0})"


class TrevoPOSClosingEntry(Document):
	"""Mixed into ERPNext's POS Closing Entry (hooks.py: extend_doctype_class)."""

	def before_validate(self):
		if frappe.db.get_single_value("POS Settings", "invoice_type") == "POS Invoice":
			self.set("pos_invoices", get_unposted_bills(self.pos_profile, lock=True))

	def validate_pos_invoices(self):
		"""ERPNext's check that each listed bill is submitted, unposted, of this till and
		created by the closing user. before_validate guarantees the first three; the last
		does not apply to a till shared by the whole team."""


def can_close(opening_user):
	user = frappe.session.user
	return user in (opening_user, "Administrator") or bool(SUPERVISOR_ROLES & set(frappe.get_roles(user)))


@frappe.whitelist()
def get_till_session():
	"""The open session of this user's billing counter, whoever opened it.

	A restaurant has one till and many people: waiters take orders and a manager helps
	while the cashier's session is open. With several cashiers on one till, those who
	take money still open their own session.
	"""
	from trevo.trevo_pos.api import getBranch

	profile = frappe.db.get_value("POS Profile", {"branch": getBranch(), "disabled": 0})
	if not profile:
		return None
	counter = frappe.get_cached_doc("POS Profile", profile)
	roles = set(frappe.get_roles())
	can_bill = bool(
		roles & ({row.role for row in counter.get("role_allowed_for_billing") or []} | SUPERVISOR_ROLES)
	)
	if can_bill and counter.get("custom_enable_multiple_cashier"):
		return None

	session = frappe.db.get_value(
		"POS Opening Entry",
		{"pos_profile": profile, "docstatus": 1, "status": "Open"},
		["name", "company", "pos_profile", "period_start_date", "user"],
		as_dict=True,
		order_by="period_start_date asc",
	)
	if not session:
		return None
	session.can_close = can_close(session.user)
	session.pop("user")
	return session


def _get_opening(name, for_update=False):
	opening = frappe.get_doc("POS Opening Entry", name, for_update=for_update)
	if not can_close(opening.user):
		frappe.throw(_("You can only close your own session."), frappe.PermissionError)
	opening.check_permission("read")
	frappe.has_permission("POS Invoice", "read", throw=True)
	return opening


def _get_session_bills(opening, end):
	"""Every paid bill of the session, already posted as a Sales Invoice or not.

	With several cashiers on one till, only the session user's own bills: the others
	close theirs through Sub POS Closing.
	"""
	conditions = ""
	if frappe.db.get_value("POS Profile", opening.pos_profile, "custom_enable_multiple_cashier"):
		conditions = "AND cashier = %(cashier)s"
	return frappe.db.sql(
		f"""SELECT name, 'POS Invoice' AS doctype, is_return, grand_total, net_total, total_qty,
			total_taxes_and_charges, change_amount, account_for_change_amount
		FROM `tabPOS Invoice`
		WHERE pos_profile = %(profile)s AND docstatus = 1
			AND TIMESTAMP(posting_date, posting_time) BETWEEN %(start)s AND %(end)s {conditions}
		ORDER BY posting_date, posting_time""",
		{
			"profile": opening.pos_profile,
			"start": get_datetime(opening.period_start_date),
			"end": end,
			"cashier": opening.user,
		},
		as_dict=True,
	)


def _get_payment_rows(opening, bills):
	"""Per payment mode: cash put in at opening, and what should be there now."""
	rows = {
		d.mode_of_payment: frappe._dict(
			mode_of_payment=d.mode_of_payment,
			opening_amount=flt(d.opening_amount),
			expected_amount=flt(d.opening_amount),
		)
		for d in opening.balance_details
	}
	for p in get_payments(bills):
		row = rows.setdefault(
			p.mode_of_payment,
			frappe._dict(mode_of_payment=p.mode_of_payment, opening_amount=0, expected_amount=0),
		)
		row.expected_amount = flt(row.expected_amount + flt(p.amount), 2)
	return list(rows.values())


@frappe.whitelist(methods=["GET"])
def get_closing_summary(pos_opening_entry: str):
	opening = _get_opening(pos_opening_entry)
	bills = _get_session_bills(opening, now_datetime())
	unpaid = frappe.get_all(
		"POS Invoice",
		filters={"pos_profile": opening.pos_profile, "docstatus": 0},
		pluck="grand_total",
	)
	return {
		"started": opening.period_start_date,
		"user": opening.user,
		"bills": len(bills),
		"refunds": sum(1 for b in bills if b.is_return),
		"grand_total": sum(flt(b.grand_total) for b in bills),
		"net_total": sum(flt(b.net_total) for b in bills),
		"unpaid_orders": len(unpaid),
		"unpaid_total": sum(flt(u) for u in unpaid),
		"payments": _get_payment_rows(opening, bills),
	}


def _make_closing(opening, counted, bills):
	end = now_datetime()
	session_bills = _get_session_bills(opening, end)
	if len(session_bills) != cint(bills):
		frappe.throw(_("Another bill was paid while you were counting. Check the amounts and close again."))

	closing = frappe.new_doc("POS Closing Entry")
	closing.update(
		{
			"pos_opening_entry": opening.name,
			"pos_profile": opening.pos_profile,
			"user": opening.user,
			"company": opening.company,
			"period_start_date": opening.period_start_date,
			"period_end_date": end,
			"posting_date": end.date(),
			"posting_time": end.strftime("%H:%M:%S"),
			"grand_total": sum(flt(b.grand_total) for b in session_bills),
			"net_total": sum(flt(b.net_total) for b in session_bills),
			"total_quantity": sum(flt(b.total_qty) for b in session_bills),
			"total_taxes_and_charges": sum(flt(b.total_taxes_and_charges) for b in session_bills),
		}
	)
	for t in get_taxes(session_bills):
		closing.append("taxes", {"account_head": t.account_head, "amount": t.tax_amount})
	for row in _get_payment_rows(opening, session_bills):
		amount = flt(counted.get(row.mode_of_payment))
		if amount < 0:
			frappe.throw(_("The counted amount cannot be negative."))
		closing.append(
			"payment_reconciliation",
			{
				**row,
				"closing_amount": amount,
				# With several cashiers, trevo_pos_closing_entry adds the sub-cashiers' count to this.
				"custom_closing_amount": amount,
				"difference": flt(amount - row.expected_amount, 2),
			},
		)
	closing.insert()
	closing.submit()
	_post_count_difference(closing)
	return closing


def _post_count_difference(closing):
	"""Cash short or over at close goes to the books: the form alone never reached the ledger.

	Short: Dr the profile's write-off account, Cr the till account. Over: the other way round."""
	rows = [r for r in closing.payment_reconciliation if abs(flt(r.difference)) >= 0.005]
	if not rows:
		return
	profile = frappe.db.get_value(
		"POS Profile", closing.pos_profile, ["write_off_account", "write_off_cost_center", "cost_center"], as_dict=True
	)
	if not profile or not profile.write_off_account:
		frappe.log_error(
			title="Trevo: count difference not posted",
			message=f"{closing.name}: the billing counter has no write-off account, so the short or over amount was not booked.",
		)
		return
	cost_center = profile.write_off_cost_center or profile.cost_center
	lines = []
	for r in rows:
		till = frappe.db.get_value(
			"Mode of Payment Account", {"parent": r.mode_of_payment, "company": closing.company}, "default_account"
		)
		if not till:
			continue
		short = flt(r.difference) < 0
		amount = abs(flt(r.difference, 2))
		lines.append(
			{"account": profile.write_off_account, "cost_center": cost_center, "debit_in_account_currency": amount if short else 0, "credit_in_account_currency": 0 if short else amount}
		)
		lines.append({"account": till, "debit_in_account_currency": 0 if short else amount, "credit_in_account_currency": amount if short else 0})
	if not lines:
		return
	je = frappe.get_doc(
		{
			"doctype": "Journal Entry",
			"voucher_type": "Journal Entry",
			"company": closing.company,
			"posting_date": closing.posting_date,
			"user_remark": f"Till count difference at close {closing.name}",
			"accounts": lines,
		}
	)
	je.flags.ignore_permissions = True
	je.insert()
	je.submit()


@frappe.whitelist(methods=["POST"])
def close_session(pos_opening_entry: str, counted: str | dict, bills: int | str):
	"""Close the till. `counted` is {mode of payment: amount}; `bills` is the number of paid
	bills the cashier saw, so a bill paid meanwhile is not closed unseen."""
	counted = json.loads(counted) if isinstance(counted, str) else counted
	_finish_stock(pos_opening_entry)  # first: it only takes the ingredients of bills that are not posted yet
	_post_leftover_bills_one_by_one(pos_opening_entry)
	opening = _get_opening(pos_opening_entry, for_update=True)
	if opening.docstatus != 1 or opening.status != "Open":
		frappe.throw(_("This session is already closed."))

	# An earlier closing whose bills are still being posted, or failed to post.
	earlier = frappe.db.get_value(
		"POS Closing Entry",
		{"pos_opening_entry": opening.name, "docstatus": 1, "status": ["in", ["Queued", "Failed"]]},
		["name", "status"],
		as_dict=True,
	)
	if earlier:
		if earlier.status == "Failed":
			frappe.get_doc("POS Closing Entry", earlier.name).retry()
		return get_closing_status(earlier.name)

	# A bill paid a moment ago can be posted by its own background job while this closing is being made;
	# ERPNext then refuses the closing ("Invoices ... are not in this POS Closing Entry"). Nothing was kept, so
	# make it once more with the bills as they are now, instead of asking the cashier to press Close again.
	for attempt in (1, 2):
		frappe.db.savepoint("trevo_close")
		try:
			closing = _make_closing(opening, counted, bills)
			break
		except frappe.ValidationError as e:
			if attempt == 2 or "are not in this POS Closing Entry" not in str(e):
				raise
			frappe.db.rollback(save_point="trevo_close")
			frappe.clear_messages()
	_sweep_unpaid_orders(opening, closing.name)

	# Drafts of this session can never be submitted any more.
	for draft in frappe.get_all(
		"POS Closing Entry", filters={"pos_opening_entry": opening.name, "docstatus": 0}, pluck="name"
	):
		frappe.delete_doc("POS Closing Entry", draft, ignore_permissions=True)

	return get_closing_status(closing.name)


def _post_leftover_bills_one_by_one(pos_opening_entry):
	"""With "Right after payment", a bill whose background job has not run yet (busy server, worker restarting) would be
	merged with the other leftovers into ONE Sales Invoice by the closing. The tax office wants every bill on its own, so
	post each leftover as its own Sales Invoice first; the closing then finds nothing left to merge. A bill that cannot be
	posted this way stays as it was and is merged by the closing, as before."""
	profile = frappe.db.get_value("POS Opening Entry", pos_opening_entry, "pos_profile")
	if not profile or get_timing(profile) != AFTER_PAYMENT:
		return
	for row in get_unposted_bills(profile):
		make_sales_invoice_now(row.pos_invoice)
		frappe.db.commit()  # each posted bill is a real Sales Invoice whatever happens to the rest of the closing


def _sweep_unpaid_orders(opening, closing_name):
	"""A closed day leaves no open order and no busy table: unpaid orders are cancelled (reason "Day closed (...)",
	so the cancelled-orders report shows them) and the tables of the branch are freed. Nothing was posted for an
	unpaid order, so nothing changes in the books. The kitchen is told only for an order it may still be cooking.
	Runs in the closing's own transaction: if the closing fails, nothing is swept."""
	from trevo.trevo.doctype.trevo_order.trevo_order import TABLE_RELEASE_FIELDS, _cancel_unpaid_order

	reason = SWEEP_REASON.format(closing_name)
	for name in frappe.get_all("POS Invoice", filters={"pos_profile": opening.pos_profile, "docstatus": 0}, pluck="name"):
		# lock first, so a payment at the same moment either wins (and is not swept) or waits
		if frappe.db.get_value("POS Invoice", name, "docstatus", for_update=True) != 0:
			continue
		cooking = frappe.db.exists(
			"Trevo KOT",
			{"invoice": name, "docstatus": 1, "type": ["in", ["New Order", "Order Modified"]], "order_status": ["!=", "Served"]},
		)
		_cancel_unpaid_order(frappe.get_doc("POS Invoice", name), reason, tell_kitchen=bool(cooking), day_close=True)

	branch = frappe.db.get_value("POS Profile", opening.pos_profile, "branch")
	if branch:
		for table in frappe.get_all("Trevo Table", filters={"branch": branch, "occupied": 1}, pluck="name"):
			frappe.db.set_value("Trevo Table", table, TABLE_RELEASE_FIELDS, update_modified=False)


def _swept_orders(closing_name):
	return frappe.get_all(
		"POS Invoice",
		filters={"docstatus": 2, "cancel_reason": SWEEP_REASON.format(closing_name)},
		fields=["name", "restaurant_table", "custom_merged_tables", "grand_total"],
		order_by="creation",
	)


@frappe.whitelist(methods=["POST"])
def reopen_cancelled_orders(pos_closing_entry: str):
	"""Undo the sweep of a closing: the cancelled orders become open orders again and their tables busy again.

	Only for the till's latest closing (older days stay closed), and by whoever may close the till. An order whose
	table has a new order on it meanwhile stays cancelled and is listed in `skipped`. The kitchen is not told again:
	tickets that were cancelled stay cancelled, so send the dishes again if they must be cooked."""
	closing = frappe.get_doc("POS Closing Entry", pos_closing_entry)
	if closing.docstatus != 1 or not can_close(closing.user):
		frappe.throw(_("You can only bring back the orders of your own closing."), frappe.PermissionError)
	latest = frappe.db.get_value(
		"POS Closing Entry", {"pos_profile": closing.pos_profile, "docstatus": 1}, "name", order_by="creation desc"
	)
	if latest != closing.name:
		frappe.throw(_("Only the orders of the last closing can be brought back."))

	from trevo.trevo.doctype.trevo_order.trevo_order import _get_table_group, _open_invoice_names_for_table

	restored, skipped = [], []
	for order in _swept_orders(closing.name):
		frappe.db.get_value("POS Invoice", order.name, "docstatus", for_update=True)
		tables = _get_table_group(order.restaurant_table, order.custom_merged_tables) if order.restaurant_table else []
		if any(_open_invoice_names_for_table(t) for t in tables):
			skipped.append(order.name)
			continue
		item = frappe.qb.DocType("POS Invoice Item")
		frappe.qb.update(item).set(item.docstatus, 0).where(item.parent == order.name).run()
		frappe.db.set_value("POS Invoice", order.name, {"docstatus": 0, "status": "Draft", "cancel_reason": None})
		created = frappe.db.get_value("POS Invoice", order.name, "creation")
		for t in tables:
			frappe.db.set_value("Trevo Table", t, {"occupied": 1, "latest_invoice_time": created}, update_modified=False)
		restored.append(order.name)
	return {"restored": restored, "skipped": skipped}


@frappe.whitelist(methods=["GET"])
def get_last_sweep():
	"""The last closing of this user's till that cancelled unpaid orders, while it can still be undone.
	Shown on the day-opening screen as "Bring back the orders of the last closing"."""
	from trevo.trevo_pos.api import getBranch

	profile = frappe.db.get_value("POS Profile", {"branch": getBranch(), "disabled": 0})
	if not profile:
		return None
	closing = frappe.db.get_value(
		"POS Closing Entry", {"pos_profile": profile, "docstatus": 1}, ["name", "user", "period_end_date"],
		as_dict=True, order_by="creation desc",
	)
	if not closing or not can_close(closing.user):
		return None
	orders = _swept_orders(closing.name)
	if not orders:
		return None
	return {"closing": closing.name, "closed_at": closing.period_end_date, "orders": len(orders),
			"total": sum(flt(o.grand_total) for o in orders)}


def _finish_stock(pos_opening_entry):
	"""Take the ingredients of this session's paid bills whose stock job has not run yet, before the bills
	are merged. Then the books are complete at closing, and no job changes a bill while ERPNext merges it.
	Each bill is its own small step (use_ingredients commits it); a bill that fails is retried hourly as usual."""
	from trevo.trevo.api.trevo_stock import DONE_FIELD, use_ingredients

	profile = frappe.db.get_value("POS Opening Entry", pos_opening_entry, "pos_profile")
	if not profile:
		return
	for name in frappe.get_all(
		"POS Invoice",
		filters={"pos_profile": profile, "docstatus": 1, "is_return": 0, DONE_FIELD: 0, "consolidated_invoice": ["is", "not set"]},
		pluck="name",
	):
		use_ingredients(name)


@frappe.whitelist(methods=["GET"])
def get_closing_status(name: str):
	"""Ten or more unposted bills are posted in a background job; the session stays open
	until it is done. `status` is then Queued, and ends as Submitted or Failed."""
	closing = frappe.get_doc("POS Closing Entry", name)
	if not can_close(closing.user):
		frappe.throw(_("You can only close your own session."), frappe.PermissionError)
	return {
		"name": closing.name,
		"status": closing.status,
		"error": closing.error_message,
		"cancelled_orders": len(_swept_orders(closing.name)),
	}
