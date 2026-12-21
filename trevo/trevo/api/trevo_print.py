import frappe
from frappe import _

import base64
import os

from pypdf import PdfWriter
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

no_cache = 1

base_template_path = "www/printview.html"
standard_format = "templates/print_formats/standard.html"
DEFAULT_BILL_PRINT_FORMAT = "Trevo Receipt"
DEFAULT_ESTIMATE_PRINT_FORMAT = "Trevo Estimate"

from frappe.www.printview import validate_print_permission


def check_paid_before_bill(invoice, print_format):
    """Payment comes first: an unpaid order can only be printed as an estimate."""
    docstatus, pos_profile = frappe.db.get_value("POS Invoice", invoice, ["docstatus", "pos_profile"])
    if docstatus != 0:
        return
    estimate_format = frappe.db.get_value("POS Profile", pos_profile, "custom_estimate_print_format")
    if print_format not in (DEFAULT_ESTIMATE_PRINT_FORMAT, estimate_format):
        frappe.throw(_("Take the payment first. Before payment you can print an estimate."))


def mark_printed(invoice):
    """Record a print. Tables are freed by the payment, never by printing: a reprint must
    not free a table that already has new guests."""
    paid = frappe.db.get_value("POS Invoice", invoice, "docstatus") == 1
    field = "invoice_printed" if paid else "custom_estimate_printed"
    frappe.db.set_value("POS Invoice", invoice, field, 1, update_modified=False)


@frappe.whitelist()
def network_printing(
    doctype,
    name,
    printer_setting,
    print_format=None,
    doc=None,
    no_letterhead=0,
):
    validate_print_permission(frappe.get_doc(doctype, name))
    print_format = print_format or DEFAULT_BILL_PRINT_FORMAT
    if doctype == "POS Invoice":
        check_paid_before_bill(name, print_format)

    try:
        print_settings = frappe.get_doc("Network Printer Settings", printer_setting)

        try:
            import cups
        except ImportError:
            return "Failed to import cups"

        try:
            cups.setServer(print_settings.server_ip)
            cups.setPort(print_settings.port)
            conn = cups.Connection()
        except Exception as e:
            return f"Failed to connect to the printer: {str(e)}"

        try:
            output = PdfWriter()
            output = frappe.get_print(
                doctype,
                name,
                print_format,
                doc=doc,
                no_letterhead=no_letterhead,
                as_pdf=True,
                output=output,
            )
            file_path = os.path.join(
                "/", "tmp", f"frappe-pdf-{frappe.generate_hash()}.pdf"
            )
            try:
                with open(file_path, "wb") as f:
                    output.write(f)
                conn.printFile(print_settings.printer_name, file_path, name, {})

                if doctype == "POS Invoice":
                    mark_printed(name)

                return "Success"
            finally:
                if os.path.exists(file_path):
                    os.remove(file_path)
        except Exception as e:
            return f"Failed to print: {str(e)}"
    except Exception as e:
        import traceback

        traceback.print_exc()  # Print the full traceback for debugging
        return f"An error occurred: {str(e)}"


@frappe.whitelist()
def select_network_printer(pos_profile, invoice_id, print_format=None):
    invoice_doc = frappe.get_doc("POS Invoice", invoice_id)
    if not frappe.has_permission("POS Invoice", "write", doc=invoice_doc):
        frappe.throw(_("Not permitted to print this invoice"), frappe.PermissionError)

    table = frappe.db.get_value("POS Invoice", invoice_id, "restaurant_table")
    print_format = (
        print_format
        or frappe.db.get_value("POS Profile", pos_profile, "print_format")
        or DEFAULT_BILL_PRINT_FORMAT
    )

    if table:
        room = frappe.db.get_value("Trevo Table", table, "restaurant_room")
        room_bill_printers = frappe.get_all(
            "Trevo Printer Settings",
            filters={"parent": room, "parenttype": "Trevo Room", "bill": 1},
            pluck="printer",
            order_by="idx"
        )
        if room_bill_printers:
            for printer in room_bill_printers:
                print = network_printing(
                    "POS Invoice", invoice_id, printer, print_format
                )
            return print

    else:
        pos_bill_printers = frappe.get_all(
            "Trevo Printer Settings",
            filters={"parent": pos_profile, "parenttype": "POS Profile", "bill": 1},
            pluck="printer",
            order_by="idx"
        )
        if pos_bill_printers:
            for printer in pos_bill_printers:
                print = network_printing(
                    "POS Invoice", invoice_id, printer, print_format
                )
            return print


@frappe.whitelist()
def qz_print_update(invoice):
    try:
        invoice_doc = frappe.get_doc("POS Invoice", invoice)
        if not frappe.has_permission("POS Invoice", "write", doc=invoice_doc):
            frappe.throw(_("Not permitted to print this invoice"), frappe.PermissionError)

        mark_printed(invoice)
        return {"status": "Success"}
        
    except Exception as e:
        frappe.log_error(message=e, title="Print Fail")
        frappe.throw(_("Error while printing order",e))                   
        return {"status": "Failure"}


@frappe.whitelist()
def qz_certificate():
    site_config = frappe.get_site_config()
    qz_key_value = site_config.get("qz_cert")

    return qz_key_value


# Roles allowed to request QZ Tray signatures. The private key never leaves
# the server; these users may only ask the server to sign a payload.
QZ_SIGNING_ROLES = {
    "Administrator",
    "System Manager",
    "Trevo Admin",
    "Trevo Manager",
    "Trevo Cashier",
    "Trevo Captain",  # waiters print estimates
}


def _get_qz_private_key():
    """Read the QZ private key server-side.

    `qz_private_key` in site_config may hold the PEM contents directly or a
    path relative to the site's `private` folder.
    """
    key_value = (frappe.get_site_config().get("qz_private_key") or "").strip()

    if not key_value:
        frappe.throw(_("QZ private key is not configured in site config"))

    if key_value.startswith("-----BEGIN"):
        return key_value.encode()

    private_root = os.path.abspath(frappe.get_site_path("private"))
    key_path = os.path.abspath(frappe.get_site_path("private", key_value))

    if os.path.commonpath([key_path, private_root]) != private_root:
        frappe.throw(_("Invalid QZ private key path in site config"))

    with open(key_path, "rb") as key_file:
        return key_file.read()


@frappe.whitelist()
def signature_promise(toSign=None):
    """Server-side QZ Tray signing endpoint (sign-only)."""
    if frappe.session.user == "Guest":
        frappe.throw(_("Not permitted"), frappe.PermissionError)

    if not QZ_SIGNING_ROLES.intersection(frappe.get_roles()):
        frappe.throw(_("Not permitted"), frappe.PermissionError)

    if not toSign:
        frappe.throw(_("Missing payload to sign"))

    private_key = serialization.load_pem_private_key(
        _get_qz_private_key(), password=None
    )

    signature = private_key.sign(
        toSign.encode("utf-8"),
        padding.PKCS1v15(),
        hashes.SHA512(),
    )

    return base64.b64encode(signature).decode("ascii")
