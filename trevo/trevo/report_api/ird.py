"""Nepal IRD (Inland Revenue Department) sales-side reports: sales register, sales return register,
cancellation register, materialized view and monthly VAT summary, plus Excel export in IRD layout.

Bills are read from POS Invoice (Trevo's normal bill) and Sales Invoice. A Sales Invoice that was
consolidated from POS Invoices (`is_consolidated` = 1) is skipped, because its POS Invoices are already
counted; otherwise every bill would appear twice.

Rules used (invoice level, no item-level split):
- taxable = net total of a bill that carries tax; exempt = net total of a bill with no tax.
- VAT = total taxes and charges on the bill (Trevo's only tax row is VAT; it matches what the IRD is told,
  see e2e/checks/books_ird_audit.py).
- total sales = grand total.
Dates are filtered on posting_date (AD) and shown in both AD and BS.
"""

import io

import frappe
from trevo.trevo.api.trevo_setup import branch_scoped
from frappe import _
from frappe.utils import flt, getdate, nowdate

from trevo.trevo.report_api.utils import require_manager, validate_date_range
from trevo.trevo.utils import nepali_date as bs

REPORTS = {
	"sales": "Sales Register",
	"sales_return": "Sales Return Register",
	"cancellation": "Cancellation Register",
	"materialized": "Materialized View",
	"vat_summary": "Monthly VAT Summary",
}


# ---------------------------------------------------------------------------
# context helpers
# ---------------------------------------------------------------------------

def _company(branch=None):
	"""The company a report is for: the branch's own company (each company has its own PAN and books), else the default."""
	if branch:
		name = frappe.db.get_value("POS Profile", {"branch": branch, "disabled": 0}, "company", order_by="creation") or frappe.db.get_value(
			"Trevo Restaurant", {"branch": branch}, "company"
		)
		if name:
			return name
	name = frappe.defaults.get_user_default("Company") or frappe.db.get_single_value("Global Defaults", "default_company")
	if not name:
		name = frappe.db.get_value("Company", {}, "name", order_by="creation asc")
	return name


def _company_info(name):
	if not name:
		return {"name": None, "company_name": None, "pan": None, "pan_missing": True}
	from trevo.trevo.api.trevo_pan import company_pan

	company_name = frappe.db.get_value("Company", name, "company_name")
	pan = company_pan(name) or None
	return {"name": name, "company_name": company_name or name, "pan": pan, "pan_missing": not pan}


def _period(from_date, to_date):
	validate_date_range(from_date, to_date)
	start, end = getdate(from_date), getdate(to_date)
	fy_start = bs.fiscal_year_start(start)
	return {
		"from_date": start.isoformat(),
		"to_date": end.isoformat(),
		"from_bs": bs.format_bs(start),
		"to_bs": bs.format_bs(end),
		"fiscal_year": bs.fiscal_year_label(fy_start),
		"fiscal_year_start": fy_start,
	}


def _meta_has(doctype, fieldname):
	return frappe.get_meta(doctype).has_field(fieldname)


# ---------------------------------------------------------------------------
# data access
# ---------------------------------------------------------------------------

def _fetch_bills(from_date, to_date, branch=None, docstatuses=(1,), is_return=None):
	"""All bills in the date range, from POS Invoice and (non-consolidated) Sales Invoice."""
	company = _company(branch)
	params = {"from_date": from_date, "to_date": to_date, "company": company, "docstatuses": tuple(docstatuses)}
	if branch:
		params["branch"] = branch

	def part(doctype, extra_select, extra_where):
		where = [
			"i.`company` = %(company)s",
			"i.`posting_date` BETWEEN %(from_date)s AND %(to_date)s",
			"i.`docstatus` IN %(docstatuses)s",
		]
		if branch and _meta_has(doctype, "branch"):
			where.append("i.`branch` = %(branch)s")
		elif branch:
			where.append("1 = 0")
		if is_return is not None:
			where.append("i.`is_return` = %(is_return)s")
		if extra_where:
			where.append(extra_where)
		branch_col = "i.`branch`" if _meta_has(doctype, "branch") else "NULL"
		return_reason = "i.`custom_return_reason`" if _meta_has(doctype, "custom_return_reason") else "NULL"
		return f"""
			SELECT '{doctype}' AS doctype, i.`name`, i.`posting_date`, i.`customer`, i.`customer_name`,
				COALESCE(NULLIF(i.`tax_id`, ''), NULLIF(c.`tax_id`, '')) AS pan,
				i.`docstatus`, i.`is_return`, i.`return_against`, i.`total`, i.`net_total`,
				i.`total_taxes_and_charges` AS taxes, i.`grand_total`, i.`discount_amount`,
				i.`owner`, i.`modified_by`, i.`creation`, i.`modified`,
				{branch_col} AS branch, {return_reason} AS return_reason, {extra_select}
			FROM `tab{doctype}` i
			LEFT JOIN `tabCustomer` c ON c.`name` = i.`customer`
			WHERE {" AND ".join(where)}
		"""

	if is_return is not None:
		params["is_return"] = 1 if is_return else 0

	pos_cancel = "i.`cancel_reason`" if _meta_has("POS Invoice", "cancel_reason") else "NULL"
	pos_printed = "i.`invoice_printed`" if _meta_has("POS Invoice", "invoice_printed") else "0"
	pos_cashier = "i.`cashier`" if _meta_has("POS Invoice", "cashier") else "NULL"
	pos = part(
		"POS Invoice",
		f"{pos_cancel} AS cancel_reason, {pos_printed} AS printed, {pos_cashier} AS cashier",
		None,
	)
	si = part(
		"Sales Invoice",
		"NULL AS cancel_reason, 0 AS printed, NULL AS cashier",
		"IFNULL(i.`is_consolidated`, 0) = 0",
	)
	return frappe.db.sql(
		f"SELECT * FROM ({pos} UNION ALL {si}) bills ORDER BY posting_date, creation, name",
		params,
		as_dict=True,
	)


def _shape(row, absolute=False):
	"""One bill row in IRD terms. `absolute` shows returns as positive credit-note values."""
	sign = -1 if absolute and flt(row.grand_total) < 0 else 1
	taxes = flt(row.taxes) * sign
	net = flt(row.net_total) * sign
	taxed = bool(flt(row.taxes))
	return {
		"doctype": row.doctype,
		"invoice": row.name,
		"date": row.posting_date.isoformat(),
		"date_bs": bs.format_bs(row.posting_date),
		"customer_name": row.customer_name or row.customer,
		"pan": row.pan or "",
		"total_sales": flt(row.grand_total * sign, 2),
		"exempt": 0.0 if taxed else flt(net, 2),
		"taxable": flt(net, 2) if taxed else 0.0,
		"vat": flt(taxes, 2),
		"branch": row.branch,
	}


def _totals(rows, keys=("total_sales", "exempt", "taxable", "vat")):
	totals = {k: flt(sum(r[k] for r in rows), 2) for k in keys}
	totals["bills"] = len(rows)
	return totals


def _response(report, from_date, to_date, rows, totals, branch=None, **extra):
	return {
		"report": report,
		"company": _company_info(_company(branch)),
		"period": _period(from_date, to_date),
		"rows": rows,
		"totals": totals,
		**extra,
	}


# ---------------------------------------------------------------------------
# reports
# ---------------------------------------------------------------------------

def _sales_register(from_date, to_date, branch):
	bills = _fetch_bills(from_date, to_date, branch, (1,), is_return=False)
	rows = [_shape(b) for b in bills]
	return _response("sales", from_date, to_date, rows, _totals(rows), branch=branch)


def _sales_return_register(from_date, to_date, branch):
	bills = _fetch_bills(from_date, to_date, branch, (1,), is_return=True)
	rows = []
	for b in bills:
		r = _shape(b, absolute=True)
		r["return_against"] = b.return_against
		r["reason"] = b.return_reason or ""
		rows.append(r)
	return _response("sales_return", from_date, to_date, rows, _totals(rows), branch=branch)


def _cancellation_register(from_date, to_date, branch):
	bills = _fetch_bills(from_date, to_date, branch, (2,))
	rows = []
	for b in bills:
		r = _shape(b, absolute=True)
		r["reason"] = b.cancel_reason or b.return_reason or ""
		r["cancelled_by"] = b.modified_by
		r["cancelled_on"] = b.modified.strftime("%Y-%m-%d %H:%M:%S") if b.modified else ""
		r["printed"] = bool(b.printed)
		rows.append(r)
	totals = _totals(rows)
	totals["printed"] = sum(1 for r in rows if r["printed"])
	return _response("cancellation", from_date, to_date, rows, totals, branch=branch)


def _ird_synced(bills):
	"""{bill: True} for the bills the IRD has accepted (trevo_compliance's CBMS status on its Sales Invoice)."""
	if not _meta_has("Sales Invoice", "custom_cbms_status"):
		return {}
	pos = [b.name for b in bills if b.doctype == "POS Invoice"]
	si_of = dict(frappe.get_all("POS Invoice", {"name": ["in", pos]}, ["name", "consolidated_invoice"], as_list=True)) if pos else {}
	for b in bills:
		if b.doctype == "Sales Invoice":
			si_of[b.name] = b.name
	sis = [v for v in si_of.values() if v]
	ok = set(frappe.get_all("Sales Invoice", {"name": ["in", sis], "custom_cbms_status": "Success"}, pluck="name")) if sis else set()
	return {bill: si in ok for bill, si in si_of.items()}


def _materialized_view(from_date, to_date, branch):
	bills = _fetch_bills(from_date, to_date, branch, (1, 2))
	synced = _ird_synced(bills)
	rows = []
	for b in bills:
		taxed = bool(flt(b.taxes))
		rows.append({
			"doctype": b.doctype,
			"fiscal_year": bs.fiscal_year_label(bs.fiscal_year_start(b.posting_date)),
			"bill_no": b.name,
			"customer_name": b.customer_name or b.customer,
			"pan": b.pan or "",
			"date": b.posting_date.isoformat(),
			"date_bs": bs.format_bs(b.posting_date),
			"amount": flt(b.total, 2),
			"discount": flt(b.discount_amount, 2),
			"taxable": flt(b.net_total, 2) if taxed else 0.0,
			"tax": flt(b.taxes, 2),
			"total": flt(b.grand_total, 2),
			# the IRD (CBMS) is told each bill as it is posted, so a synced bill was sent in real time
			"sync_with_ird": "Yes" if synced.get(b.name) else "No",
			"is_printed": "Yes" if b.printed else "No",
			"is_active": "Yes" if b.docstatus == 1 else "No",
			# Trevo does not record when a bill was printed (only a printed flag).
			"printed_time": "",
			"entered_by": b.owner,
			"printed_by": (b.cashier or b.owner) if b.printed else "",
			"is_realtime": "Yes" if synced.get(b.name) else "No",
		})
	active = [r for r in rows if r["is_active"] == "Yes"]
	totals = {
		"bills": len(rows),
		"active": len(active),
		"amount": flt(sum(r["amount"] for r in active), 2),
		"discount": flt(sum(r["discount"] for r in active), 2),
		"taxable": flt(sum(r["taxable"] for r in active), 2),
		"tax": flt(sum(r["tax"] for r in active), 2),
		"total": flt(sum(r["total"] for r in active), 2),
	}
	return _response("materialized", from_date, to_date, rows, totals, branch=branch)


def _vat_summary(from_date, to_date, branch):
	"""Totals per BS month: sales, returns and net taxable/VAT."""
	sales = _fetch_bills(from_date, to_date, branch, (1,), is_return=False)
	returns = _fetch_bills(from_date, to_date, branch, (1,), is_return=True)
	months = {}

	def bucket(d):
		y, m, _d = bs.ad_to_bs(d)
		key = (y, m)
		if key not in months:
			months[key] = {
				"month": f"{bs.MONTH_NAMES[m - 1]} {y}", "bs_year": y, "bs_month": m,
				"bills": 0, "taxable": 0.0, "exempt": 0.0, "vat": 0.0, "total_sales": 0.0,
				"return_bills": 0, "return_taxable": 0.0, "return_vat": 0.0,
			}
		return months[key]

	for b in sales:
		r, m = _shape(b), bucket(b.posting_date)
		m["bills"] += 1
		for k in ("taxable", "exempt", "vat", "total_sales"):
			m[k] += r[k]
	for b in returns:
		r, m = _shape(b, absolute=True), bucket(b.posting_date)
		m["return_bills"] += 1
		m["return_taxable"] += r["taxable"]
		m["return_vat"] += r["vat"]

	rows = []
	for key in sorted(months):
		m = months[key]
		for k in ("taxable", "exempt", "vat", "total_sales", "return_taxable", "return_vat"):
			m[k] = flt(m[k], 2)
		m["net_taxable"] = flt(m["taxable"] - m["return_taxable"], 2)
		m["net_vat"] = flt(m["vat"] - m["return_vat"], 2)
		rows.append(m)
	keys = ("bills", "taxable", "exempt", "vat", "total_sales", "return_bills", "return_taxable", "return_vat", "net_taxable", "net_vat")
	totals = {k: flt(sum(r[k] for r in rows), 2) for k in keys}
	totals["bills"], totals["return_bills"] = int(totals["bills"]), int(totals["return_bills"])
	return _response("vat_summary", from_date, to_date, rows, totals, branch=branch)


_BUILDERS = {
	"sales": _sales_register,
	"sales_return": _sales_return_register,
	"cancellation": _cancellation_register,
	"materialized": _materialized_view,
	"vat_summary": _vat_summary,
}


@frappe.whitelist(methods=["GET"])
@branch_scoped
def get_sales_register(from_date, to_date, branch=None):
	"""Sales register (IRD style): one row per tax invoice, returns excluded."""
	require_manager("financial")
	return _sales_register(from_date, to_date, branch or None)


@frappe.whitelist(methods=["GET"])
@branch_scoped
def get_sales_return_register(from_date, to_date, branch=None):
	"""Sales return (credit note) register. Amounts are shown as positive credit-note values."""
	require_manager("financial")
	return _sales_return_register(from_date, to_date, branch or None)


@frappe.whitelist(methods=["GET"])
@branch_scoped
def get_cancellation_register(from_date, to_date, branch=None):
	"""Cancelled bills with reason, who cancelled and when."""
	require_manager("financial")
	return _cancellation_register(from_date, to_date, branch or None)


@frappe.whitelist(methods=["GET"])
@branch_scoped
def get_materialized_view(from_date, to_date, branch=None):
	"""Every issued bill (active and cancelled) in the IRD materialized-view layout."""
	require_manager("financial")
	return _materialized_view(from_date, to_date, branch or None)


@frappe.whitelist(methods=["GET"])
@branch_scoped
def get_vat_summary(from_date=None, to_date=None, fiscal_year=None, branch=None):
	"""Monthly VAT summary. Give `fiscal_year` (BS start year, e.g. 2082 for 2082/83) or a date range."""
	require_manager("financial")
	if fiscal_year:
		from_date, to_date = (d.isoformat() for d in bs.fiscal_year_range(int(fiscal_year)))
	return _vat_summary(from_date, to_date, branch or None)


@frappe.whitelist(methods=["GET"])
def get_fiscal_periods():
	"""Fiscal years (BS) with their months and AD date ranges, plus today's BS date.

	Drives the period picker on the IRD report pages."""
	require_manager("financial")
	today = getdate(nowdate())
	current = bs.fiscal_year_start(today)
	earliest = frappe.db.sql(
		"SELECT MIN(posting_date) FROM `tabPOS Invoice` WHERE docstatus IN (1, 2)"
	)[0][0]
	first = bs.fiscal_year_start(earliest) if earliest else current
	first = min(first, current)
	years = []
	for y in range(current, first - 1, -1):
		start, end = bs.fiscal_year_range(y)
		years.append({
			"start_year": y, "label": bs.fiscal_year_label(y),
			"from_date": start.isoformat(), "to_date": end.isoformat(),
			"months": bs.fiscal_months(y),
		})
	by, bm, bd = bs.ad_to_bs(today)
	return {
		"today": today.isoformat(),
		"today_bs": bs.format_bs(today),
		"current": {"fiscal_year": current, "bs_year": by, "bs_month": bm},
		"fiscal_years": years,
		"company": _company_info(_company()),
	}


# ---------------------------------------------------------------------------
# Excel export (IRD layout)
# ---------------------------------------------------------------------------

# (header, key, width, is_number, show_total)
_EXCEL_LAYOUTS = {
	"sales": {
		"title": "बिक्री खाता", "subtitle": "(नियम २३ को उपनियम (१) को खण्ड (छ) संग सम्बन्धित)",
		"file": "IRD_Sales_Register",
		"groups": [("बीजक / Invoice", 4), ("जम्मा बिक्री / निकासी (रु)", 1), ("स्थानीय कर छुटको बिक्री मूल्य (रु)", 1),
			("करयोग्य बिक्री", 2), ("निकासी / Export", 4)],
		"columns": [
			("मिति (BS)", "date_bs", 14, False, False), ("बीजक नम्बर", "invoice", 22, False, False),
			("खरिदकर्ताको नाम", "customer_name", 28, False, False), ("खरिदकर्ताको स्थायी लेखा नम्बर", "pan", 20, False, False),
			("जम्मा बिक्री (रु)", "total_sales", 16, True, True), ("छुटको बिक्री मूल्य (रु)", "exempt", 18, True, True),
			("मूल्य (रु)", "taxable", 16, True, True), ("कर (रु)", "vat", 14, True, True),
			("निकासी गरेको वस्तु वा सेवाको मूल्य (रु)", None, 22, False, False), ("निकासी गरेको देश", None, 16, False, False),
			("निकासी प्रज्ञापनपत्र नम्बर", None, 18, False, False), ("निकासी प्रज्ञापनपत्र मिति", None, 18, False, False),
		],
	},
	"sales_return": {
		"title": "बिक्री फिर्ता खाता / Sales Return Register", "subtitle": "(नियम २३ को उपनियम (१) को खण्ड (ज) संग सम्बन्धित)",
		"file": "IRD_Sales_Return_Register",
		"columns": [
			("मिति (BS)", "date_bs", 14, False, False), ("क्रेडिट नोट नं.", "invoice", 22, False, False),
			("खरिदकर्ताको नाम", "customer_name", 28, False, False), ("खरिदकर्ताको स्थायी लेखा नम्बर", "pan", 20, False, False),
			("मूल बीजक नं.", "return_against", 22, False, False), ("कारण / Reason", "reason", 28, False, False),
			("जम्मा फिर्ता (रु)", "total_sales", 16, True, True), ("छुटको बिक्री मूल्य (रु)", "exempt", 18, True, True),
			("करयोग्य मूल्य (रु)", "taxable", 16, True, True), ("कर (रु)", "vat", 14, True, True),
		],
	},
	"cancellation": {
		"title": "रद्द गरिएका बीजक / Cancellation Register", "subtitle": "",
		"file": "IRD_Cancellation_Register",
		"columns": [
			("मिति (BS)", "date_bs", 14, False, False), ("बीजक नम्बर", "invoice", 22, False, False),
			("खरिदकर्ताको नाम", "customer_name", 28, False, False), ("खरिदकर्ताको स्थायी लेखा नम्बर", "pan", 20, False, False),
			("जम्मा रकम (रु)", "total_sales", 16, True, True), ("करयोग्य मूल्य (रु)", "taxable", 16, True, True),
			("कर (रु)", "vat", 14, True, True), ("रद्द गर्नुको कारण / Reason", "reason", 30, False, False),
			("रद्द गर्ने / Cancelled by", "cancelled_by", 26, False, False), ("रद्द मिति / Cancelled on", "cancelled_on", 20, False, False),
		],
	},
	"materialized": {
		"title": "Materialized View", "subtitle": "",
		"file": "IRD_Materialized_View",
		"columns": [
			("Fiscal Year", "fiscal_year", 12, False, False), ("Bill No", "bill_no", 22, False, False),
			("Customer Name", "customer_name", 28, False, False), ("Customer PAN", "pan", 16, False, False),
			("Bill Date (BS)", "date_bs", 14, False, False), ("Amount", "amount", 14, True, True),
			("Discount", "discount", 12, True, True), ("Taxable Amount", "taxable", 16, True, True),
			("Tax Amount", "tax", 14, True, True), ("Total Amount", "total", 16, True, True),
			("Sync with IRD", "sync_with_ird", 14, False, False), ("Is Bill Printed", "is_printed", 14, False, False),
			("Is Bill Active", "is_active", 14, False, False), ("Printed Time", "printed_time", 18, False, False),
			("Entered By", "entered_by", 26, False, False), ("Printed By", "printed_by", 26, False, False),
			("Is Realtime", "is_realtime", 12, False, False),
		],
	},
	"vat_summary": {
		"title": "मासिक मूल्य अभिवृद्धि कर सारांश / Monthly VAT Summary", "subtitle": "",
		"file": "IRD_VAT_Summary",
		"columns": [
			("Month (BS)", "month", 20, False, False), ("Bills", "bills", 10, True, True),
			("Total sales", "total_sales", 16, True, True), ("Exempt sales", "exempt", 16, True, True),
			("Taxable sales", "taxable", 16, True, True), ("VAT on sales", "vat", 14, True, True),
			("Return bills", "return_bills", 12, True, True), ("Returns taxable", "return_taxable", 16, True, True),
			("Returns VAT", "return_vat", 14, True, True), ("Net taxable", "net_taxable", 16, True, True),
			("Net VAT payable", "net_vat", 16, True, True),
		],
	},
}


def _build_workbook(data):
	import openpyxl
	from openpyxl.styles import Alignment, Border, Font, Side
	from openpyxl.utils import get_column_letter

	layout = _EXCEL_LAYOUTS[data["report"]]
	columns = layout["columns"]
	ncols = len(columns)
	company, period = data["company"], data["period"]

	wb = openpyxl.Workbook()
	ws = wb.active
	ws.title = REPORTS[data["report"]][:31]
	center = Alignment(horizontal="center", vertical="center", wrap_text=True)
	thin = Side(style="thin")
	border = Border(left=thin, right=thin, top=thin, bottom=thin)

	def banner(row, text, size=11, bold=True):
		ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=ncols)
		c = ws.cell(row=row, column=1, value=text)
		c.font, c.alignment = Font(bold=bold, size=size), center

	banner(1, layout["title"], size=16)
	banner(2, layout["subtitle"], bold=False)
	banner(
		3,
		f"करदाता दर्ता नं (PAN): {company['pan'] or 'N/A'}        करदाताको नाम: {company['company_name'] or ''}"
		f"        आर्थिक वर्ष: {period['fiscal_year']}",
	)
	banner(4, f"अवधि / Period: {period['from_bs']} to {period['to_bs']} (BS)   |   {period['from_date']} to {period['to_date']} (AD)", bold=False)

	row = 6
	if layout.get("groups"):
		col = 1
		for title, span in layout["groups"]:
			if span == 1:
				ws.merge_cells(start_row=row, start_column=col, end_row=row + 1, end_column=col)
				cell = ws.cell(row=row, column=col, value=title)
				cell.font, cell.alignment, cell.border = Font(bold=True), center, border
				ws.cell(row=row + 1, column=col).border = border
			else:
				ws.merge_cells(start_row=row, start_column=col, end_row=row, end_column=col + span - 1)
				cell = ws.cell(row=row, column=col, value=title)
				cell.font, cell.alignment, cell.border = Font(bold=True), center, border
				for i in range(span):
					sc = ws.cell(row=row + 1, column=col + i, value=columns[col - 1 + i][0])
					sc.font, sc.alignment, sc.border = Font(bold=True), center, border
					ws.cell(row=row, column=col + i).border = border
			col += span
		row += 2
	else:
		for i, spec in enumerate(columns, start=1):
			c = ws.cell(row=row, column=i, value=spec[0])
			c.font, c.alignment, c.border = Font(bold=True), center, border
		row += 1

	first = row
	for rec in data["rows"]:
		for i, (_h, key, _w, numeric, _t) in enumerate(columns, start=1):
			value = rec.get(key) if key else None
			c = ws.cell(row=row, column=i, value=value)
			c.border, c.alignment = border, Alignment(horizontal="right" if numeric else "center", vertical="center")
			if numeric and key not in ("bills", "return_bills"):
				c.number_format = "#,##0.00"
		row += 1

	last = row - 1
	label_span = next((i for i, spec in enumerate(columns) if spec[4]), 1)
	if label_span > 1:
		ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=label_span)
	tc = ws.cell(row=row, column=1, value="जम्मा / Total")
	tc.font, tc.alignment, tc.border = Font(bold=True), center, border
	for i, spec in enumerate(columns, start=1):
		if i <= label_span:
			continue
		c = ws.cell(row=row, column=i)
		c.border = border
		if spec[4] and last >= first:
			letter = get_column_letter(i)
			c.value = f"=SUM({letter}{first}:{letter}{last})"
			c.number_format = "#,##0.00" if spec[1] not in ("bills", "return_bills") else "0"
			c.font, c.alignment = Font(bold=True), Alignment(horizontal="right")

	for i, spec in enumerate(columns, start=1):
		ws.column_dimensions[get_column_letter(i)].width = spec[2]
	ws.freeze_panes = ws.cell(row=first, column=1)

	out = io.BytesIO()
	wb.save(out)
	return out.getvalue(), layout["file"]


@frappe.whitelist(methods=["GET"])
@branch_scoped
def download_ird_excel(report, from_date=None, to_date=None, fiscal_year=None, branch=None):
	"""Download one of the IRD reports as an Excel file in IRD layout.

	report: sales | sales_return | cancellation | materialized | vat_summary"""
	require_manager("financial")
	if report not in _BUILDERS:
		frappe.throw(_("Unknown IRD report: {0}").format(report))
	if fiscal_year:
		from_date, to_date = (d.isoformat() for d in bs.fiscal_year_range(int(fiscal_year)))
	data = _BUILDERS[report](from_date, to_date, branch or None)
	content, base = _build_workbook(data)
	frappe.response["filename"] = f"{base}_{data['period']['from_date']}_{data['period']['to_date']}.xlsx"
	frappe.response["filecontent"] = content
	frappe.response["type"] = "binary"
