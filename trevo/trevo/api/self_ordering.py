# Copyright (c) 2026, Tridz Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
#
# Customer-safe ordering API (QR web / kiosk / table tablet).
#
# This module is the trust boundary between anonymous customers/devices and
# the existing staff-facing POS domain. Every whitelisted function here is
# `allow_guest=True` and must derive branch/table/profile/permission purely
# from a server-issued, verified token (`session` or a QR `token`) — never
# from client-supplied branch/table/profile values.
#
# Internally it reuses the Phase 1 domain extractions rather than
# reimplementing menu resolution, pricing, or invoice lookup:
#   - resolve_restaurant_menu()        (trevo/trevo_pos/api.py)
#   - price_items_for_invoice()        (trevo/trevo/doctype/trevo_order/trevo_order.py)
#   - _resolve_or_create_pos_invoice() (trevo/trevo/doctype/trevo_order/trevo_order.py)
#   - kot_execute()                    (trevo/trevo/api/trevo_kot_generate.py)
#
# Privileged internal reads/writes (loading/saving a POS Invoice, creating a
# service request) run under a brief `frappe.set_user("Administrator")`
# elevation *after* the caller's session/table token has already been
# verified — the token check is the real authorization boundary, not the
# Frappe user session. Elevation is always narrow and wrapped in try/finally.

import base64
import hashlib
import hmac
import json

import frappe
from frappe.rate_limiter import rate_limit
from frappe import _
from frappe.utils import add_to_date, cint, flt, now_datetime
from frappe.utils.password import get_decrypted_password

from trevo.trevo_pos.api import resolve_restaurant_menu
from trevo.trevo.doctype.trevo_order.trevo_order import (
    _resolve_or_create_pos_invoice,
    price_items_for_invoice,
)
from trevo.trevo.api.trevo_kot_generate import kot_execute

SESSION_TOKEN_BYTES_HASH_LEN = 64  # frappe.generate_hash(length=..)
MAX_ITEMS_PER_REQUEST = 50
MAX_COMMENT_LEN = 200


# ---------------------------------------------------------------------------
# Elevation helper
# ---------------------------------------------------------------------------

class _elevated:
    """Context manager: run a narrow block as Administrator, then restore
    the caller's original (Guest) user. Never widen what happens inside."""

    def __enter__(self):
        self._previous_user = frappe.session.user
        frappe.set_user("Administrator")
        return self

    def __exit__(self, exc_type, exc, tb):
        frappe.set_user(self._previous_user)
        return False


def _ensure_admin_branch_mapping(branch):
    """`getBranch()` (trevo/trevo_pos/api.py) — used deep inside the shared KOT
    pipeline (`create_kot_doc`) that `kot_execute()` calls — resolves branch
    from a `Trevo User` child-table row on `Branch` matching
    `frappe.session.user`. Under `_elevated()` that user is "Administrator",
    which has no such row by default, so KOT creation for a self-ordered
    item fails with "User is not Associated with any Branch" even though
    the invoice itself saves fine (kot_execute's caller already tolerates
    KOT failure without surfacing it to the customer, which is exactly why
    this was silent instead of loud — caught only by an actual end-to-end
    order placement, not by the mocked unit tests).

    Idempotently register Administrator against `branch` so `getBranch()`
    resolves during elevation, without touching the shared KOT/getBranch
    code itself. Administrator is used (not a new technical user) because
    kot_execute()/create_kot_doc() also perform frappe.has_permission()
    checks that a fresh no-role user would fail.
    """
    if not branch:
        return
    already_mapped = frappe.db.exists("Trevo User", {"parent": branch, "parenttype": "Branch", "user": "Administrator"})
    if already_mapped:
        return
    branch_doc = frappe.get_doc("Branch", branch)
    branch_doc.append("user", {"user": "Administrator"})
    branch_doc.save(ignore_permissions=True)


# ---------------------------------------------------------------------------
# Stateless QR token (table / pickup) — signed, not stored per-table
# ---------------------------------------------------------------------------

def _get_profile_secret(profile_name):
    secret = frappe.db.get_value("Trevo Self Ordering Profile", profile_name, "qr_signing_secret")
    if not secret:
        frappe.throw(_("Self ordering is not configured for this restaurant"), frappe.ValidationError)
    return secret


def _sign(payload, secret):
    return hmac.new(secret.encode(), payload.encode(), hashlib.sha256).hexdigest()


@frappe.whitelist()
def generate_qr_token(profile, table=None):
    """Staff-only: mint an opaque QR token for a table (or a pickup token
    when table is None) belonging to `profile`. Called from the desk / a
    future QR-management UI — never called by customers."""

    if not frappe.has_permission("Trevo Self Ordering Profile", "write", frappe.get_doc("Trevo Self Ordering Profile", profile)):
        frappe.throw(_("Not permitted"), frappe.PermissionError)

    secret = _get_profile_secret(profile)
    payload = f"{profile}|{table or 'PICKUP'}"
    signature = _sign(payload, secret)
    raw = f"{payload}|{signature}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def _verify_qr_token(token):
    try:
        padded = token + "=" * (-len(token) % 4)
        raw = base64.urlsafe_b64decode(padded.encode()).decode()
        profile, table, signature = raw.rsplit("|", 2)
    except Exception:
        frappe.throw(_("Invalid ordering link"), frappe.PermissionError)

    secret = _get_profile_secret(profile)
    expected = _sign(f"{profile}|{table}", secret)
    if not hmac.compare_digest(expected, signature):
        frappe.throw(_("Invalid ordering link"), frappe.PermissionError)

    profile_doc = frappe.get_doc("Trevo Self Ordering Profile", profile)
    if not profile_doc.enabled:
        frappe.throw(_("Ordering is currently unavailable for this restaurant"), frappe.ValidationError)

    if table == "PICKUP":
        if not profile_doc.enable_qr_pickup_ordering:
            frappe.throw(_("Pickup ordering is not enabled"), frappe.ValidationError)
        return profile_doc, None, "QR Pickup"

    if not profile_doc.enable_qr_table_ordering:
        frappe.throw(_("Table ordering is not enabled"), frappe.ValidationError)
    if not frappe.db.exists("Trevo Table", table):
        frappe.throw(_("Invalid table"), frappe.ValidationError)
    return profile_doc, table, "QR Table"


# ---------------------------------------------------------------------------
# Device authentication (kiosk / table tablet)
# ---------------------------------------------------------------------------

def _hash_credential(raw_credential):
    return hashlib.sha256(raw_credential.encode()).hexdigest()


@frappe.whitelist()
def enroll_device(device):
    """Staff-only: (re)issue a device credential for a provisioned
    Trevo Ordering Device. The raw credential is shown once and must be
    stored securely on the device; only its hash is persisted."""

    doc = frappe.get_doc("Trevo Ordering Device", device)
    if not frappe.has_permission("Trevo Ordering Device", "write", doc):
        frappe.throw(_("Not permitted"), frappe.PermissionError)

    raw_credential = frappe.generate_hash(length=40)
    with _elevated():
        frappe.db.set_value("Trevo Ordering Device", device, "credential_hash", _hash_credential(raw_credential))
    return {"device_id": doc.device_id, "credential": raw_credential}


def _resolve_device(device_id, credential):
    credential_hash = _hash_credential(credential)
    device_name = frappe.db.get_value(
        "Trevo Ordering Device",
        {"device_id": device_id, "credential_hash": credential_hash, "enabled": 1},
        "name",
    )
    if not device_name:
        frappe.throw(_("Device not recognized"), frappe.PermissionError)

    device = frappe.get_doc("Trevo Ordering Device", device_name)
    profile = frappe.get_doc("Trevo Self Ordering Profile", device.ordering_profile)
    if not profile.enabled or not profile.enable_kiosk_ordering:
        frappe.throw(_("Kiosk ordering is currently unavailable"), frappe.ValidationError)

    table = device.fixed_table if device.table_mode == "Fixed" else None
    source = "Table Tablet" if device.device_type == "Table Tablet" else "Kiosk"

    with _elevated():
        frappe.db.set_value("Trevo Ordering Device", device.name, "last_seen", now_datetime())

    return profile, table, source, device.name, device.layout


# ---------------------------------------------------------------------------
# Ordering session lifecycle
# ---------------------------------------------------------------------------

def _open_session(profile, source, table, device=None):
    raw_session_token = frappe.generate_hash(length=SESSION_TOKEN_BYTES_HASH_LEN)
    token_hash = hashlib.sha256(raw_session_token.encode()).hexdigest()
    timeout_minutes = profile.session_idle_timeout_minutes or 30

    with _elevated():
        session = frappe.get_doc({
            "doctype": "Trevo Ordering Session",
            "ordering_profile": profile.name,
            "source": source,
            "device": device,
            "table": table,
            "token_hash": token_hash,
            "status": "Active",
            "opened_at": now_datetime(),
            "expires_at": add_to_date(now_datetime(), minutes=timeout_minutes),
            "last_activity": now_datetime(),
        })
        session.insert(ignore_permissions=True)
        # Explicit commit rather than relying on Frappe's implicit
        # end-of-request commit. Found live: a client that immediately
        # uses the returned session token in its very next request (the
        # real customer flow -- bootstrap then menu fetch, back-to-back
        # with no human-scale delay) could get "session expired or
        # invalid" because that next request's own transaction didn't yet
        # see this insert. Manual sequential curl calls (with real-world
        # latency between them) never showed this; an atomic
        # bootstrap-then-fetch promise chain in the browser reproduced it
        # reliably. This session is the customer's ONLY handle on their
        # ordering context — every subsequent call depends on it existing
        # the instant it's returned, so it must be durably committed
        # before the response is, not just eventually consistent.
        frappe.db.commit()

    return raw_session_token, session


def _resolve_session(session_token):
    if not session_token:
        frappe.throw(_("Missing ordering session"), frappe.PermissionError)

    token_hash = hashlib.sha256(session_token.encode()).hexdigest()
    session_name = frappe.db.get_value(
        "Trevo Ordering Session",
        {"token_hash": token_hash, "status": "Active"},
        "name",
    )
    if not session_name:
        frappe.throw(_("Ordering session expired or invalid. Please rescan the QR code."), frappe.PermissionError)

    with _elevated():
        session = frappe.get_doc("Trevo Ordering Session", session_name)
        if session.expires_at and session.expires_at < now_datetime():
            session.status = "Expired"
            session.save(ignore_permissions=True)
            frappe.throw(_("Ordering session expired. Please rescan the QR code."), frappe.PermissionError)

        # Switching a profile off must also stop sessions that are already open.
        if not frappe.db.get_value("Trevo Self Ordering Profile", session.ordering_profile, "enabled"):
            session.status = "Expired"
            session.save(ignore_permissions=True)
            frappe.db.commit()
            frappe.throw(_("Ordering is currently unavailable for this restaurant"), frappe.PermissionError)

        session.last_activity = now_datetime()
        session.expires_at = add_to_date(
            now_datetime(),
            minutes=frappe.db.get_value(
                "Trevo Self Ordering Profile", session.ordering_profile, "session_idle_timeout_minutes"
            ) or 30,
        )
        session.save(ignore_permissions=True)

    return session


# ---------------------------------------------------------------------------
# Bootstrap
# ---------------------------------------------------------------------------

def _ordering_context_response(raw_session_token, source, profile, table, layout):
    """Shared response shape for every bootstrap-style entry point
    (get_ordering_context, assign_device_table) — never raw branch/table
    names the client didn't already have a right to see."""
    return {
        "session": raw_session_token,
        "source": source,
        "restaurant": profile.restaurant,
        "table": table,
        # "Mobile" for QR sessions (no device involved); otherwise the
        # provisioned Trevo Ordering Device's configured layout (Tablet /
        # Landscape Kiosk / Portrait Kiosk) — the frontend layout shell
        # selector uses this, never a client-guessed value.
        "layout": layout,
        "capabilities": {
            "product_detail_enabled": bool(profile.enable_product_detail_page),
            "show_item_images": bool(profile.show_item_images),
            "show_item_descriptions": bool(profile.show_item_descriptions),
            "item_notes_enabled": bool(profile.enable_item_notes),
            "request_bill_enabled": bool(profile.enable_request_bill) and bool(table),
            "customer_payment_enabled": bool(profile.enable_customer_payment),
            "payment_link_enabled": bool(profile.enable_payment_link),
            "pay_at_counter_enabled": bool(profile.enable_pay_at_counter),
            "add_to_running_table_enabled": bool(profile.allow_add_to_running_table),
        },
    }


@frappe.whitelist(allow_guest=True)
@rate_limit(limit=60, seconds=60)  # per IP: a restaurant's Wi-Fi shares one, so this is generous
def get_ordering_context(token=None, device_id=None, device_credential=None):
    """Entry point for every customer-facing surface. Resolves a QR token
    or a device credential into a fresh ordering session and returns only
    customer-safe channel configuration — never raw branch/table names the
    client didn't already have a right to see."""

    layout = "Mobile"
    if token:
        profile, table, source = _verify_qr_token(token)
        device_name = None
    elif device_id and device_credential:
        profile, table, source, device_name, layout = _resolve_device(device_id, device_credential)
    else:
        frappe.throw(_("Missing ordering token or device credentials"), frappe.PermissionError)

    raw_session_token, session = _open_session(profile, source, table, device_name)

    return _ordering_context_response(raw_session_token, source, profile, table, layout)


@frappe.whitelist(allow_guest=True)
@rate_limit(key="device_id", limit=5, seconds=300)  # the staff PIN cannot be guessed from the tablet
def assign_device_table(device_id, device_credential, staff_pin, table):
    """Bind a shared/portable tablet (`table_mode = "Selectable"`) to a
    table for the duration of a session. Used by `PortableTabletAssignment`
    when staff hand the tablet to a table — the tablet has no fixed table
    of its own, so a staff member authorizes the binding with a shared PIN
    rather than a full desk login on a customer-facing device.

    MVP note: `staff_pin` is one shared PIN per ordering profile (see
    `Trevo Self Ordering Profile.staff_pin`), not per-staff-member. A natural
    next iteration would link PINs to individual `Employee` records for
    per-staff attribution/audit — out of scope for this pass.
    """
    profile, existing_table, source, device_name, layout = _resolve_device(device_id, device_credential)

    table_mode = frappe.db.get_value("Trevo Ordering Device", device_name, "table_mode")
    if table_mode != "Selectable":
        frappe.throw(_("This device is not configured for table selection"), frappe.ValidationError)

    # The PIN is a Password field: Frappe keeps it encrypted with the site key (in __Auth), never in
    # the profile row. compare_digest avoids a timing leak; the rate limit above stops guessing.
    configured_pin = get_decrypted_password(
        "Trevo Self Ordering Profile", profile.name, "staff_pin", raise_exception=False
    )
    if not configured_pin or not hmac.compare_digest(str(configured_pin), str(staff_pin or "")):
        frappe.throw(_("Incorrect staff PIN"), frappe.PermissionError)

    if not frappe.db.exists("Trevo Table", table):
        frappe.throw(_("Invalid table"), frappe.ValidationError)
    table_branch = frappe.db.get_value("Trevo Table", table, "branch")
    if table_branch != profile.branch:
        frappe.throw(_("Invalid table"), frappe.ValidationError)

    raw_session_token, session = _open_session(profile, source, table, device_name)

    return _ordering_context_response(raw_session_token, source, profile, table, layout)


# ---------------------------------------------------------------------------
# Menu / product (customer-safe DTOs)
# ---------------------------------------------------------------------------

@frappe.whitelist(allow_guest=True)
def get_customer_menu(session):
    session = _resolve_session(session)
    order_type = "Dine In" if session.table else "Take Away"

    with _elevated():
        menu = resolve_restaurant_menu(
            branch=frappe.db.get_value("Trevo Self Ordering Profile", session.ordering_profile, "branch"),
            room=None,
            order_type=order_type,
            cashier=False,
        )

    # resolve_restaurant_menu() already returns a sanitized item list
    # (item/item_name/rate/course/image) — no raw Item doc fields leak here.
    # Trevo adds the guest-facing dish details and the restaurant card.
    from trevo.trevo.api.trevo_menu import course_order, dish_details, restaurant_card

    with _elevated():
        details = dish_details([row["item"] for row in menu.get("items") or []])
        restaurant = frappe.db.get_value("Trevo Self Ordering Profile", session.ordering_profile, "restaurant")
        menu["restaurant_card"] = restaurant_card(restaurant)
        menu["courses"] = course_order()
    for row in menu.get("items") or []:
        row.update(details.get(row["item"]) or {})
    return menu


# ---------------------------------------------------------------------------
# Current order / append-only mutation
# ---------------------------------------------------------------------------

def _sanitize_invoice_for_customer(invoice):
    return {
        "invoice": invoice.name,
        "table": invoice.restaurant_table,
        "order_type": invoice.order_type,
        # No table-specific bill to hand a pickup customer, so the invoice
        # name itself doubles as their pickup reference — reusing the
        # existing invoice identity rather than minting a new field/value.
        "pickup_code": invoice.name,
        "items": [
            {
                "item_code": row.item_code,
                "item_name": row.item_name,
                "qty": row.qty,
                "comment": row.comment,
                "rate": row.rate,
                "amount": row.amount,
            }
            for row in invoice.items
        ],
        "grand_total": invoice.grand_total,
        "billed": bool(invoice.invoice_printed),
    }


@frappe.whitelist(allow_guest=True)
def get_customer_order(session):
    session = _resolve_session(session)
    return {**_current_order_for(session), "pending": _pending_of(session)}


# ---------------------------------------------------------------------------
# Keeping out fake orders: open table, limits, waiter accepts
# ---------------------------------------------------------------------------

DEFAULT_CHECK = "First order of a table"
DEFAULT_WAITING_MINUTES = 15


def _open_order_on(table):
    """Name of the unpaid, unprinted order on this table (or merged into it), or None."""
    rows = frappe.get_all(
        "POS Invoice",
        filters={"docstatus": 0, "invoice_printed": 0},
        or_filters={"restaurant_table": table, "custom_merged_tables": ["like", f"%{table}%"]},
        limit=1,
        pluck="name",
    )
    return rows[0] if rows else None


def _guard_table_open(session, profile):
    """A QR on a table nobody opened cannot order: stops orders from home. Open = the waiter opened it for guests
    (guests_open_until in the future) or an order is already running on it."""
    if session.source != "QR Table" or not session.table or not profile.require_open_table:
        return  # a kiosk or table tablet is a staff-controlled device: only the guest's own phone needs this
    with _elevated():
        until = frappe.db.get_value("Trevo Table", session.table, "guests_open_until")
        if until and until > now_datetime():
            return
        if _open_order_on(session.table):
            return
    frappe.throw(
        _("This table is not open for ordering yet. Please ask your waiter to open it."),
        frappe.ValidationError,
    )


def _guard_limits(profile, clean_items, menu_rates):
    """Most dishes and most money in one guest order (0 = no limit)."""
    most_dishes = cint(profile.max_dishes_per_order)
    dishes = sum(row["qty"] for row in clean_items)
    if most_dishes and dishes > most_dishes:
        frappe.throw(
            _("One order can have at most {0} dishes. You asked for {1}. Please ask your waiter for a bigger order.").format(
                most_dishes, cint(dishes)
            ),
            frappe.ValidationError,
        )
    most_money = flt(profile.max_order_amount)
    amount = sum(row["qty"] * flt(menu_rates.get(row["item"])) for row in clean_items)
    if most_money and amount > most_money:
        frappe.throw(
            _("One order can be at most {0}. Please ask your waiter for a bigger order.").format(most_money),
            frappe.ValidationError,
        )
    return amount


def _needs_waiter(session, profile):
    """Does this order wait for a waiter's Accept? 'Every order', or 'First order of a table' (no order open on it yet).
    Pickup orders have no table and no waiter to ask."""
    if session.source != "QR Table" or not session.table:
        return False
    mode = profile.guest_order_check or DEFAULT_CHECK
    if mode == "Never":
        return False
    if mode == "Every order":
        return True
    with _elevated():
        return not _open_order_on(session.table)


def _waiting_minutes(profile):
    return cint(profile.waiting_minutes) or DEFAULT_WAITING_MINUTES


def _expire_old_requests(table=None):
    """Orders nobody answered in time stop waiting (they are never cooked later by surprise)."""
    with _elevated():
        rows = frappe.get_all(
            "Trevo Guest Order",
            filters={"status": "Waiting", **({"table": table} if table else {})},
            fields=["name", "ordering_profile", "requested_at"],
        )
        profiles = {}
        for r in rows:
            minutes = profiles.setdefault(
                r.ordering_profile,
                _waiting_minutes(frappe.get_cached_doc("Trevo Self Ordering Profile", r.ordering_profile)),
            )
            if r.requested_at and r.requested_at < add_to_date(now_datetime(), minutes=-minutes):
                frappe.db.set_value("Trevo Guest Order", r.name, {"status": "Expired", "decided_at": now_datetime()})


def _pending_of(session):
    """What the guest's phone should show about an order that is not on the kitchen yet: waiting, or turned down."""
    if not session.table:
        return None
    _expire_old_requests(session.table)
    with _elevated():
        rows = frappe.get_all(
            "Trevo Guest Order",
            filters={"session": session.name, "status": ["in", ["Waiting", "Declined", "Expired"]]},
            fields=["name", "status", "summary", "amount", "reason", "requested_at"],
            order_by="creation desc",
            limit=1,
        )
    if not rows:
        return None
    row = rows[0]
    return {
        "request": row.name,
        "status": row.status,
        "summary": row.summary,
        "amount": flt(row.amount),
        "reason": row.reason or "",
    }


def _hold_for_waiter(session, profile, clean_items, amount):
    """Keep the order as a request: nothing reaches the kitchen or the bill until a waiter accepts."""
    with _elevated():
        _expire_old_requests(session.table)
        if frappe.db.exists("Trevo Guest Order", {"table": session.table, "status": "Waiting"}):
            frappe.throw(
                _("An order from this table is already waiting for the waiter. Please wait for it or cancel it first."),
                frappe.ValidationError,
            )
        summary = ", ".join(f"{cint(r['qty']) if float(r['qty']).is_integer() else r['qty']} x {r['item']}" for r in clean_items)
        request = frappe.get_doc(
            {
                "doctype": "Trevo Guest Order",
                "table": session.table,
                "status": "Waiting",
                "ordering_profile": profile.name,
                "session": session.name,
                "summary": summary[:500],
                "dish_count": sum(r["qty"] for r in clean_items),
                "amount": amount,
                "requested_at": now_datetime(),
                "items": json.dumps(clean_items),
            }
        )
        request.insert(ignore_permissions=True)
        frappe.publish_realtime(
            "trevo_guest_order",
            {"request": request.name, "table": session.table, "summary": summary[:200], "amount": amount, "branch": profile.branch},
            after_commit=True,
        )
    return request.name


@frappe.whitelist(allow_guest=True)
@rate_limit(key="session", limit=10, seconds=300)
def cancel_pending_order(session):
    """The guest takes back an order that is still waiting for the waiter."""
    session = _resolve_session(session)
    with _elevated():
        waiting = frappe.get_all("Trevo Guest Order", filters={"session": session.name, "status": "Waiting"}, pluck="name")
        for name in waiting:
            frappe.db.set_value("Trevo Guest Order", name, {"status": "Cancelled", "decided_at": now_datetime()})
    return {"cancelled": len(waiting)}


@frappe.whitelist(allow_guest=True)
@rate_limit(key="session", limit=30, seconds=60)
def add_customer_items(session, items):
    """Append-only customer order mutation. `items` is a list of
    {"item": <item_code>, "qty": <number>, "comment": <optional str>} —
    same shape sync_order()/price_items_for_invoice() already expect.

    Never trusts client-supplied price/tax/discount/warehouse/cost-center —
    price_items_for_invoice() re-derives price server-side from Item Price,
    exactly as it does for staff orders.
    """
    session = _resolve_session(session)
    profile = frappe.get_doc("Trevo Self Ordering Profile", session.ordering_profile)

    if not profile.enabled:
        frappe.throw(_("Ordering is currently unavailable"), frappe.ValidationError)
    if session.invoice and not profile.allow_add_to_running_table:
        frappe.throw(_("Adding further items to this order is not allowed"), frappe.ValidationError)

    # session.invoice is only set after THIS session has placed an order —
    # it's None on a session's very first call even when the table already
    # has an open invoice from staff (POS/Captain) or an earlier customer
    # session. Without this check, allow_add_to_running_table=False could
    # be silently bypassed by a customer's first request attaching to (and
    # mutating pos_profile/order_source on) an order they didn't start.
    if session.table and not session.invoice and not profile.allow_add_to_running_table:
        with _elevated():
            existing_invoice = frappe.get_all(
                "POS Invoice",
                filters={"docstatus": 0, "invoice_printed": 0},
                or_filters={
                    "restaurant_table": session.table,
                    "custom_merged_tables": ["like", f"%{session.table}%"],
                },
                limit=1,
            )
        if existing_invoice:
            frappe.throw(
                _("This table already has an order in progress. Please ask staff for assistance."),
                frappe.ValidationError,
            )

    _guard_table_open(session, profile)

    if isinstance(items, str):
        items = json.loads(items)
    if not items or not isinstance(items, list):
        frappe.throw(_("No items provided"), frappe.ValidationError)
    if len(items) > MAX_ITEMS_PER_REQUEST:
        frappe.throw(_("Too many items in a single request"), frappe.ValidationError)

    with _elevated():
        menu_items = resolve_restaurant_menu(
            branch=profile.branch,
            room=None,
            order_type="Dine In" if session.table else "Take Away",
            cashier=False,
        )["items"]
        menu_names = {m.get("item") for m in menu_items}
        menu_rates = {m.get("item"): m.get("rate") for m in menu_items}

    clean_items = []
    for raw in items:
        item_code = raw.get("item")
        qty = raw.get("qty")
        comment = (raw.get("comment") or "")[:MAX_COMMENT_LEN]

        if not item_code or item_code not in menu_names:
            frappe.throw(_("Item {0} is not available on this menu").format(item_code), frappe.ValidationError)
        try:
            qty = float(qty)
        except (TypeError, ValueError):
            qty = 0
        if qty <= 0:
            frappe.throw(_("Invalid quantity for item {0}").format(item_code), frappe.ValidationError)

        clean_items.append({"item": item_code, "item_name": item_code, "qty": qty, "comment": comment})

    amount = _guard_limits(profile, clean_items, menu_rates)

    if _needs_waiter(session, profile):
        _hold_for_waiter(session, profile, clean_items, amount)
        return {**_current_order_for(session), "pending": _pending_of(session)}

    return _place_items(session, profile, clean_items)


def _current_order_for(session):
    """The guest's running order, or an empty one before anything was accepted."""
    if not session.invoice:
        return {"invoice": None, "pickup_code": None, "items": [], "grand_total": 0, "billed": False}
    with _elevated():
        return _sanitize_invoice_for_customer(frappe.get_doc("POS Invoice", session.invoice))


def _place_items(session, profile, clean_items):
    """Put dishes on the table's order and send the new ones to the kitchen (the part that is the same for a guest
    order that needed no waiter and one a waiter accepted)."""
    order_type = "Dine In" if session.table else "Take Away"

    with _elevated():
        _ensure_admin_branch_mapping(profile.branch)

        invoice, invoice_name = _resolve_or_create_pos_invoice(
            table=session.table, invoiceNo=session.invoice, order_type=order_type, is_payment=None,
            check_permission=False, override_branch=profile.branch,
        )

        # _resolve_or_create_pos_invoice() never sets restaurant_table on a
        # brand-new invoice — sync_order() does that itself after the call
        # (its own caller-side responsibility, same pattern here). Missing
        # this meant the SECOND add_customer_items() call for the same
        # table couldn't find the first call's invoice by name at all:
        # _resolve_or_create_pos_invoice's table-path query AND-combines an
        # exact `name` match with an OR-group requiring restaurant_table (or
        # custom_merged_tables) to equal the table — with restaurant_table
        # still null, that OR-group is false and the whole query returns
        # nothing, so a second invoice got created instead of the running
        # order being updated. Confirmed live: two separate invoices for
        # the same table/session instead of one.
        if session.table and not invoice.restaurant_table:
            invoice.restaurant_table = session.table

        # Same gap for order_type on the pickup (no-table) path:
        # _resolve_or_create_pos_invoice() only derives order_type from the
        # table's is_take_away flag in the table branch — the non-table
        # branch leaves it untouched, expecting the caller to set it
        # (sync_order() does `if order_type: invoice.order_type =
        # order_type` itself). Confirmed live: a pickup order's invoice had
        # an empty order_type instead of "Take Away" before this.
        if not session.table:
            invoice.order_type = order_type

        if not invoice.customer:
            if not profile.default_customer:
                frappe.throw(_("Self ordering profile has no default customer configured"), frappe.ValidationError)
            invoice.customer = profile.default_customer

        invoice.pos_profile = profile.pos_profile
        invoice.custom_order_source = session.source
        invoice.custom_ordering_session = session.name
        if session.device:
            invoice.custom_ordering_device = session.device

        # Aggregated by item_code, same as current_items_for_kot below (built
        # after the append). This symmetry matters: add_customer_items()
        # always appends a NEW row rather than merging into an existing
        # same-item_code row (simpler, safer for concurrent requests), so a
        # table's invoice routinely ends up with multiple separate rows for
        # the same item_code after a few rounds of ordering. kot_execute's
        # compare_two_array() does an exact-match-then-delta comparison
        # assuming ONE row per item_code on each side — if `previous_items`
        # were left as raw per-row entries while `current_items` was
        # aggregated (as an earlier version of this function had it), a
        # repeat item_code's several qty=1 previous rows would never
        # exact-match the aggregated current total, and
        # compare_two_array's delta loop overwrites (not accumulates)
        # across multiple matching previous rows -- producing a bogus
        # cancellation KOT for an item nobody cancelled. Confirmed live via
        # a real second-order-on-a-multi-round-invoice test.
        past_qty_by_item = {}
        past_name_by_item = {}
        for row in invoice.items:
            past_qty_by_item[row.item_code] = past_qty_by_item.get(row.item_code, 0) + row.qty
            past_name_by_item[row.item_code] = row.item_name
        past_item = [
            {"item_code": code, "item_name": past_name_by_item[code], "qty": past_qty_by_item[code], "comments": ""}
            for code in past_qty_by_item
        ]

        menu = frappe.db.get_value("Trevo Menu", {"branch": invoice.branch}, "name")
        priced_items = price_items_for_invoice(
            clean_items, invoice.selling_price_list, profile.pos_profile, invoice.branch, menu,
        )
        for item_dict in priced_items:
            invoice.append("items", item_dict)

        if invoice.invoice_created == 0:
            posprofile = frappe.get_doc("POS Profile", profile.pos_profile)
            default_mode = posprofile.payments[0].mode_of_payment if posprofile.payments else None
            if not default_mode:
                frappe.throw(_("POS Profile has no mode of payment configured"), frappe.ValidationError)
            invoice.append("payments", dict(mode_of_payment=default_mode, amount=invoice.grand_total))
            invoice.invoice_created = 1

        try:
            invoice.save(ignore_permissions=True)
        except Exception as e:
            frappe.throw(_("Error while placing order: {0}").format(e))

        if not session.invoice:
            session.invoice = invoice.name
            session.save(ignore_permissions=True)

        if invoice.invoice_printed == 0 and invoice.restaurant_table:
            frappe.db.set_value(
                "Trevo Table", invoice.restaurant_table,
                {"occupied": 1, "latest_invoice_time": invoice.creation},
            )

        try:
            # kot_execute()'s diff (compare_two_array) expects `current_items`
            # to be the COMPLETE desired per-item-code quantity state, one
            # row per item_code — not just the newly-added rows. Passing
            # clean_items alone here made every pre-existing item look
            # "removed" (present in previous_items, absent from current),
            # generating spurious cancellation KOTs for food nobody
            # cancelled. Aggregate invoice.items (which now includes both
            # the untouched old rows and the just-appended new ones) by
            # item_code to build the correct current-state view.
            qty_by_item = {}
            name_by_item = {}
            for row in invoice.items:
                qty_by_item[row.item_code] = qty_by_item.get(row.item_code, 0) + row.qty
                name_by_item[row.item_code] = row.item_name
            current_items_for_kot = [
                {"item_code": code, "item_name": name_by_item[code], "qty": qty_by_item[code], "comments": ""}
                for code in qty_by_item
            ]
            kot_execute(invoice.name, invoice.customer, invoice.restaurant_table, current_items_for_kot, past_item, None)
        except Exception as e:
            frappe.log_error(f"Self-order KOT creation failed: {e}", "KOT Error")

    return _sanitize_invoice_for_customer(invoice)


# ---------------------------------------------------------------------------
# Request bill
# ---------------------------------------------------------------------------

@frappe.whitelist(allow_guest=True)
@rate_limit(key="session", limit=10, seconds=300)
def request_bill(session):
    session = _resolve_session(session)
    profile = frappe.get_doc("Trevo Self Ordering Profile", session.ordering_profile)

    if not profile.enable_request_bill:
        frappe.throw(_("Requesting the bill is not enabled"), frappe.ValidationError)
    if not session.table or not session.invoice:
        frappe.throw(_("No active order for this table"), frappe.ValidationError)

    with _elevated():
        existing = frappe.db.exists(
            "Trevo Service Request",
            {"table": session.table, "invoice": session.invoice, "request_type": "Bill", "status": ["!=", "Resolved"]},
        )
        if existing:
            return {"status": "Already Requested", "request": existing}

        req = frappe.get_doc({
            "doctype": "Trevo Service Request",
            "request_type": "Bill",
            "table": session.table,
            "invoice": session.invoice,
            "session": session.name,
            "status": "Open",
            "requested_at": now_datetime(),
        })
        req.insert(ignore_permissions=True)

    return {"status": "Requested", "request": req.name}


# ---------------------------------------------------------------------------
# Status
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# Payment (Phase 6)
#
# Reuses ERPNext's own Payment Request doctype/flow rather than building a
# parallel payments implementation — "POS Invoice" is already in its
# ALLOWED_DOCTYPES_FOR_PAYMENT_REQUEST list. A gateway-redirect checkout and
# a shareable/QR "payment link" are the SAME Payment Request underneath;
# they only differ in how the frontend presents payment_url (auto-redirect
# vs. copyable/QR link) — no need for two backend code paths.
#
# Settlement-on-payment (webhook -> Payment Entry -> invoice submit) is
# ERPNext core's own responsibility once a real Payment Gateway Account is
# configured (PaymentRequest.set_as_paid() / its gateway callbacks) — this
# module does not reimplement or verify gateway webhooks itself. Without a
# configured gateway (true for this track's dev/test bench — no real
# Razorpay/Stripe credentials available), get_payment_url() has nothing to
# return; create_payment_request() still creates a real, correctly-priced
# Payment Request against the invoice, which is what's actually verifiable
# without live gateway credentials.
# ---------------------------------------------------------------------------

@frappe.whitelist(allow_guest=True)
@rate_limit(key="session", limit=10, seconds=600)
def create_payment_request(session):
    session = _resolve_session(session)
    profile = frappe.get_doc("Trevo Self Ordering Profile", session.ordering_profile)

    if not (profile.enable_customer_payment or profile.enable_payment_link):
        frappe.throw(_("Online payment is not enabled"), frappe.ValidationError)
    if not session.invoice:
        frappe.throw(_("No active order for this session"), frappe.ValidationError)

    with _elevated():
        from erpnext.accounts.doctype.payment_request.payment_request import make_payment_request

        invoice = frappe.get_doc("POS Invoice", session.invoice)
        if invoice.docstatus == 1:
            frappe.throw(_("This order is already settled"), frappe.ValidationError)

        # make_payment_request() derives its own amount from the reference
        # doc server-side (get_amount()) — the client never supplies one.
        #
        # ERPNext quirk (found via live testing, not documented anywhere
        # obvious): for dt="POS Invoice" specifically, get_amount() does
        # NOT fall back to outstanding_amount the way it does for Sales/
        # Purchase Invoice — it only sums payments rows with
        # type="Phone" matching the configured gateway account, and
        # throws "Payment Entry is already created" if none exist (reads
        # as if the invoice were already paid, even on a fresh unpaid
        # draft — a confusing message for what's really "no online
        # payment method configured"). This requires the branch's POS
        # Profile to have a Mode of Payment with Payment Type "Phone"
        # linked to a real Payment Gateway Account — neither exists on
        # this dev/test bench, so this is the actual, expected failure
        # mode here, not a bug in this function. Surface it as a clear,
        # honest "not configured yet" rather than ERPNext's confusing
        # raw message.
        try:
            pr = make_payment_request(
                dt="POS Invoice",
                dn=invoice.name,
                submit_doc=1,
                mute_email=1,
                order_type="Shopping Cart",
                return_doc=1,
            )
        except Exception as e:
            frappe.log_error(f"create_payment_request failed: {e}", "Self-Order Payment")
            # ERPNext's make_payment_request() queues its own raw msgprint
            # (e.g. "Payment Entry is already created") via frappe.throw
            # before we ever get a chance to catch it — that message stays
            # queued in frappe.local.message_log even after we catch the
            # exception here, so it would still reach the client's
            # _server_messages alongside our clean one below. Clear it so
            # only the customer-appropriate message is ever queued.
            frappe.clear_messages()
            frappe.throw(
                _("Online payment isn't set up for this restaurant yet. Please pay at the counter."),
                frappe.ValidationError,
            )

        payment_url = None
        try:
            payment_url = pr.get_payment_url()
        except Exception as e:
            # A Payment Request was created but the configured gateway
            # rejected the URL request — the Payment Request itself is
            # still real and valid; only the redirect/link URL is
            # unavailable. Surface this plainly instead of fabricating a
            # fake link.
            frappe.log_error(f"Payment Request created but no payment URL available: {e}", "Self-Order Payment")

    return {
        "payment_request": pr.name,
        "amount": pr.grand_total,
        "currency": pr.currency,
        "payment_url": payment_url,
        "status": pr.status,
    }


@frappe.whitelist(allow_guest=True)
def get_payment_status(session):
    session = _resolve_session(session)
    if not session.invoice:
        return {"status": None}

    with _elevated():
        pr = frappe.db.get_value(
            "Payment Request",
            {"reference_doctype": "POS Invoice", "reference_name": session.invoice},
            ["name", "status", "grand_total"],
            as_dict=True,
            order_by="creation desc",
        )

    if not pr:
        return {"status": None}
    return {"payment_request": pr.name, "status": pr.status, "amount": pr.grand_total}


# ---------------------------------------------------------------------------
# Communication provider (Phase 6.5) — extensible, not hardcoded to any one
# channel. No messaging integration (WhatsApp/SMS/email) is installed in
# this app today, so the default provider only logs; a future installed
# app/plugin can register a real one instead of this module hardcoding it.
# ---------------------------------------------------------------------------

def _default_communication_provider(recipient, message):
    frappe.log_error(f"[self-ordering communication stub] to={recipient}: {message}", "Self-Order Notify")


_communication_provider = _default_communication_provider


def register_communication_provider(fn):
    """Install a real communication provider: fn(recipient: str, message: str) -> None.
    Call this from a future installed app's hooks.py (e.g. a WhatsApp
    integration) rather than editing this module directly."""
    global _communication_provider
    _communication_provider = fn


@frappe.whitelist(allow_guest=True)
@rate_limit(key="session", limit=3, seconds=600)  # sends a message to an address the guest types
def share_payment_link(session, recipient):
    """Send the current Payment Request's link to `recipient` (whatever
    format the active communication provider expects — a phone number for
    an SMS/WhatsApp provider, an email address for an email provider) via
    the registered provider. The default provider only logs — this is a
    genuine extension point (register_communication_provider), not a
    real send, since no messaging integration is installed in this app.
    `recipient` is customer-supplied input, not derived from the session,
    so validate it's at least non-empty before handing it to the provider.
    """
    session = _resolve_session(session)
    profile = frappe.get_doc("Trevo Self Ordering Profile", session.ordering_profile)
    if not profile.enable_payment_link:
        frappe.throw(_("Payment links are not enabled"), frappe.ValidationError)
    if not recipient or not isinstance(recipient, str):
        frappe.throw(_("A valid recipient is required"), frappe.ValidationError)

    with _elevated():
        pr = frappe.db.get_value(
            "Payment Request",
            {"reference_doctype": "POS Invoice", "reference_name": session.invoice},
            ["name", "grand_total"],
            as_dict=True,
            order_by="creation desc",
        )
        if not pr:
            frappe.throw(_("No payment request found for this order — create one first"), frappe.ValidationError)

        pr_doc = frappe.get_doc("Payment Request", pr.name)
        try:
            payment_url = pr_doc.get_payment_url()
        except Exception:
            payment_url = None

    message = _(
        "Your order total is {0}. {1}"
    ).format(pr.grand_total, payment_url or _("A staff member will assist with payment shortly."))
    _communication_provider(recipient, message)

    return {"status": "Sent", "payment_request": pr.name}
