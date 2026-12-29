"""Makes the throwaway copy look like a restaurant that has run for a while, before the videos are recorded.
Runs only on the trevo-e2e copy (it refuses any other site). After e2e/demo_year.py (60 days of history):

    docker exec -i -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore - < docs/training/video/prep_copy.py
"""
import frappe

frappe.init(site="trevo-e2e.localhost")
frappe.connect()
assert frappe.conf.db_name == "_trevo_e2e", "throwaway copy only"
frappe.set_user("Administrator")
frappe.flags.mute_emails = True
frappe.db.set_single_value("CBMS Setting", "base_url", "http://127.0.0.1:9")  # never reach the tax office

from trevo.trevo.api.trevo_payments import set_payment_method

for way in ("Card", "eSewa"):  # the payment screen shows the usual ways to pay in Nepal
	set_payment_method(way, 1)
branch = frappe.db.get_value("POS Profile", "Nepal Street", "branch")
frappe.db.set_value("Branch", branch, "custom_enable_reservation", 1)  # the Reservations screen in the POS
# the reservation chapter books for "Manish": a guest the 60 days of history make, made here when it is missing
if not frappe.db.exists("Customer", {"customer_name": ["like", "Manish%"]}):
	frappe.get_doc({"doctype": "Customer", "customer_name": "Manish Basnet", "customer_type": "Individual", "mobile_no": "9841000000"}).insert(ignore_permissions=True)
frappe.db.commit()
print("copy ready: Card and eSewa on, reservations on for", branch)
