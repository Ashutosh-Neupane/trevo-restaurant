"""A whole restaurant day on the COPY, with the tax-office sending switched on and pointed at the IRD TEST server.

Orders are taken and paid in Trevo, the till is closed, and the Sales Invoices that closing makes must reach the IRD by
themselves (the timer and background worker, not this script). Prints what the IRD answered for each.
  docker exec -i -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore - < e2e/ird/ird_day.py
"""
import sys
import time
from unittest.mock import patch

import frappe

SITE = "trevo-e2e.localhost"
assert SITE.startswith("trevo-e2e"), "copy only"
frappe.init(SITE, sites_path=".")
frappe.connect()
frappe.set_user("Administrator")

from trevo.trevo.api.test_support import fresh_till
from trevo.trevo.api.trevo_closing import close_session, get_closing_summary
from trevo.trevo.api.trevo_walkin import get_walk_in_customer
from trevo.trevo.doctype.trevo_order.trevo_order import make_invoice, sync_order

s = frappe.get_doc("CBMS Setting")
s.update({"environment": "Test", "base_url": "https://cbapi.ird.gov.np", "user_name": "Test_CBMS", "password": "test@321",
          "seller_pan": "999999999", "auto_sync_on_submit": 1, "retry_attempts": 3})
s.save()
frappe.db.commit()

oldest = frappe.get_all("Trevo Restaurant", pluck="branch", order_by="creation", limit=1)[0]
profile = frappe.get_doc("POS Profile", frappe.db.get_value("POS Profile", {"disabled": 0, "branch": oldest}))
timing = sys.argv[1] if len(sys.argv) > 1 else "At day close"  # or "Right after payment"
frappe.db.set_value("POS Profile", profile.name, "custom_sales_invoice_timing", timing)
print("Sales Invoice timing:", timing)
started = frappe.utils.add_to_date(None, minutes=-1)
dishes = frappe.db.sql("""SELECT ip.item_code FROM `tabItem Price` ip JOIN `tabTrevo Menu Item` mi ON mi.item = ip.item_code
    JOIN tabItem i ON i.name = ip.item_code WHERE ip.price_list = %s AND ip.price_list_rate > 0 AND i.disabled = 0 GROUP BY ip.item_code LIMIT 3""",
    profile.selling_price_list)
dishes = [d[0] for d in dishes]
opening = fresh_till(profile.name)
frappe.db.commit()
customer = get_walk_in_customer(profile.name)

bills = []
with patch("trevo.trevo.doctype.trevo_order.trevo_order.getBranch", lambda: oldest), patch("trevo.trevo_pos.api.getBranch", lambda: oldest):
    for n, dish in enumerate(dishes * 2):  # six bills
        r = sync_order(items=[{"item": dish, "item_name": dish, "qty": 1 + n % 3, "rate": 1}], cashier="Administrator", owner="Administrator",
                       mode_of_payment="Cash", customer=customer, no_of_pax=1, last_invoice=None, waiter="Administrator", pos_profile=profile.name,
                       order_type="Take Away", client_request_id=frappe.generate_hash())
        name = r["name"] if isinstance(r, dict) else r.name
        bill = frappe.get_doc("POS Invoice", name)
        total = bill.rounded_total or bill.grand_total
        make_invoice(customer=customer, payments=[{"mode_of_payment": "Cash", "amount": total}], cashier="Administrator", pos_profile=profile.name,
                     owner="Administrator", invoice=name)
        bills.append(name)
        frappe.db.commit()
print(f"{len(bills)} bills paid on {profile.branch}: {bills[0]} .. {bills[-1]}")

summary = get_closing_summary(opening)
expected = {row["mode_of_payment"]: row["expected_amount"] for row in summary.get("payments", [])} if isinstance(summary, dict) else {}
print("closing the till, counting exactly what the system expects:", expected)
close_session(opening, expected or {"Cash": 0}, len(bills))
frappe.db.commit()

print("waiting for the Sales Invoices and for the background sender (up to 3 minutes)...")
deadline, rows = time.time() + 180, []
while time.time() < deadline:
    frappe.db.rollback()
    rows = frappe.db.sql("""SELECT DISTINCT si.name, si.grand_total, si.custom_cbms_status, si.custom_cbms_response_code, si.custom_cbms_error
        FROM `tabSales Invoice` si JOIN `tabSales Invoice Item` it ON it.parent = si.name
        WHERE si.docstatus = 1 AND si.creation >= %s AND si.is_return = 0 AND si.name NOT LIKE 'TRVTEST%%'""", (started,), as_dict=True)
    if rows and all(r.custom_cbms_status in ("Success", "Failed") for r in rows):
        break
    time.sleep(6)
for r in rows:
    print(f"  {r.name}  Rs {r.grand_total}  ->  {r.custom_cbms_status} {r.custom_cbms_response_code or ''} {r.custom_cbms_error or ''}")
bad = [r for r in rows if r.custom_cbms_status != "Success"]
print("RESULT:", f"{len(rows)} Sales Invoice(s) made by closing, " + ("ALL REACHED THE IRD TEST SERVER" if rows and not bad else f"{len(bad)} NOT SENT"))
frappe.destroy()
