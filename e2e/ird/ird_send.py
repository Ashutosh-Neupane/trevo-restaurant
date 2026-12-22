"""Send FAKE bills to the IRD's TEST server (never real bills, never the real site).

Run on the throw-away copy (it changes CBMS Setting there):
  docker exec -i -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore - A < e2e/ird/ird_send.py
Login A = the IRD sample login (Test_CBMS / test@321), login B = 999999999 / 999999999. Seller PAN is 999999999 in both.
Every bill is invented here: customer "IRD Test Customer", numbers TRVTEST<time><n>, so nothing from a real day is sent.
"""
import sys
import time

import frappe
from frappe.utils import flt, today

SITE = "trevo-e2e.localhost"
LOGINS = {"A": ("Test_CBMS", "test@321"), "B": ("999999999", "999999999")}
which = (sys.argv[1] if len(sys.argv) > 1 else "A").upper()
assert SITE.startswith("trevo-e2e"), "copy only"

frappe.init(SITE, sites_path=".")
frappe.connect()
frappe.set_user("Administrator")
from trevo_compliance.api import cbms  # noqa: E402

user, password = LOGINS[which]
s = frappe.get_doc("CBMS Setting")
s.update({"environment": "Test", "base_url": "https://cbapi.ird.gov.np", "invoice_url": "/api/bill", "return_url": "/api/billreturn",
          "user_name": user, "password": password, "seller_pan": "999999999", "auto_sync_on_submit": 0, "retry_attempts": 3})
s.save()
frappe.db.commit()
print(f"login {which}: user {user}, seller PAN 999999999, server https://cbapi.ird.gov.np (IRD TEST)")

company = frappe.db.get_value("Company", {}, "name", order_by="creation asc")
if not frappe.db.exists("Customer", "IRD Test Customer"):
    frappe.get_doc({"doctype": "Customer", "customer_name": "IRD Test Customer", "customer_group": frappe.db.get_value("Customer Group", {"is_group": 0}),
                    "territory": frappe.db.get_value("Territory", {"is_group": 0})}).insert(ignore_permissions=True)
item = frappe.db.get_value("Item", {"disabled": 0, "is_stock_item": 0}, "name")
stamp = time.strftime("%H%M%S")


def make_bill(n, rate, buyer_pan=None):
    si = frappe.get_doc({"doctype": "Sales Invoice", "company": company, "customer": "IRD Test Customer", "posting_date": today(), "set_posting_time": 1,
                         "currency": "NPR", "update_stock": 0, "tax_id": buyer_pan,
                         "items": [{"item_code": item, "qty": 2, "rate": rate}],
                         "taxes": [{"charge_type": "On Net Total", "account_head": "VAT - NS", "description": "VAT @ 13.0", "rate": 13}]})
    si.insert(ignore_permissions=True)
    si.submit()
    new = f"TRVTEST{stamp}{n}"
    frappe.rename_doc("Sales Invoice", si.name, new, force=True)
    frappe.db.commit()
    return new


def result(name):
    r = frappe.db.get_value("Sales Invoice", name, ["custom_cbms_status", "custom_cbms_response_code", "custom_cbms_error"], as_dict=True)
    return f"status={r.custom_cbms_status} code={r.custom_cbms_response_code} error={r.custom_cbms_error}"


def last_log(name):
    row = frappe.get_all("CBMS Logs", filters={"reference_name": name}, fields=["status", "error_code", "response", "action"], order_by="creation desc", limit=1)
    return row[0] if row else None


bills = {"plain": make_bill(1, 100), "with buyer PAN": make_bill(2, 250.5, "123456789"), "second plain": make_bill(3, 75)}
ok = True
for label, name in bills.items():
    inv = frappe.get_doc("Sales Invoice", name)
    a = cbms.get_cbms_amounts(inv)
    cbms.post_invoice(name)
    frappe.db.commit()
    print(f"[{label}] {name}  total {a['total_sales']} (taxable {a['taxable_sales_vat']} + VAT {a['vat']})  ->  {result(name)}")
    lg = last_log(name)
    print(f"     IRD said: {lg['response'] if lg else '(nothing logged)'}")
    ok &= frappe.db.get_value("Sales Invoice", name, "custom_cbms_status") == "Success"

# the same bill again must be safe: either we skip it (already Success) or the IRD answers 101 (already exists)
name = bills["plain"]
frappe.db.set_value("Sales Invoice", name, "custom_cbms_status", None)
cbms.post_invoice(name)
frappe.db.commit()
print(f"[sent again] {name}  ->  {result(name)}   IRD said: {last_log(name)['response']}")
ok &= frappe.db.get_value("Sales Invoice", name, "custom_cbms_status") == "Success"

# a credit note against the first bill
from erpnext.accounts.doctype.sales_invoice.sales_invoice import make_sales_return  # noqa: E402

cn = make_sales_return(bills["plain"])
cn.custom_return_reason = "Wrong Details Entered"
cn.insert(ignore_permissions=True)
cn.submit()
cn_name = f"TRVTEST{stamp}C1"
frappe.rename_doc("Sales Invoice", cn.name, cn_name, force=True)
frappe.db.commit()
cbms.post_return(cn_name)
frappe.db.commit()
print(f"[credit note] {cn_name} against {bills['plain']}  ->  {result(cn_name)}")
print(f"     IRD said: {last_log(cn_name)['response']}")
ok &= frappe.db.get_value("Sales Invoice", cn_name, "custom_cbms_status") == "Success"
print("RESULT:", "ALL ACCEPTED" if ok else "SOMETHING WAS REFUSED")
frappe.destroy()
