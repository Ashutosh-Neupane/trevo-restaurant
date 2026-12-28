"""Every bill, checked to the paisa everywhere its amounts appear:
the bill itself, its accounting entries (GL), the printed paper, the IRD message (CBMS), and the IRD registers.

    docker exec -i -w /home/frappe/frappe-bench/sites trevo-v16-bench-1 ../env/bin/python -W ignore - <site> < e2e/checks/books_ird_audit.py

Changes nothing: everything it touches (a print may count itself as printed) is rolled back at the end.
The IRD rule: every amount exact to 2 decimals (paisa). A gap below one paisa between two places is rounding and is allowed.
"""
import re
import sys
from collections import defaultdict

import frappe
from frappe.utils import flt

SITE = sys.argv[1] if len(sys.argv) > 1 else "trevo-demo.localhost"
frappe.init(SITE, sites_path=".")
frappe.connect()
frappe.set_user("Administrator")

from trevo_compliance.api.cbms import bill_number, get_cbms_amounts  # noqa: E402
from trevo_compliance.utils import ad_to_bs  # noqa: E402

PAISA = 0.005  # amounts are equal when they print the same to 2 decimals
problems = defaultdict(list)  # kind -> [message]
checked = defaultdict(int)


def bad(kind, msg):
	problems[kind].append(msg)


def same(a, b, tol=PAISA):
	return abs(flt(a) - flt(b)) <= tol + 1e-9


def two_dp(v):
	return abs(flt(v) * 100 - round(flt(v) * 100)) < 1e-6


MONEY = ("total", "net_total", "grand_total", "rounded_total", "rounding_adjustment", "discount_amount",
         "total_taxes_and_charges", "paid_amount", "change_amount", "base_grand_total", "base_net_total")


def vat_of(doc):
	"""VAT on the bill: the tax rows the print, the IRD message and the register all call VAT."""
	v = 0.0
	for t in doc.get("taxes") or []:
		label = f"{t.description or ''} {t.account_head or ''}".lower()
		if "service" in label:
			continue
		if "vat" in label or "tax" in label or flt(t.rate) == 13:
			v += flt(t.tax_amount_after_discount_amount)
	return v


def service_charge_of(doc):
	return sum(flt(t.tax_amount_after_discount_amount) for t in doc.get("taxes") or []
	           if "service" in f"{t.description or ''} {t.account_head or ''}".lower())


# ---------------------------------------------------------------- 1. the bill itself
def check_bill(doc):
	name = f"{doc.doctype} {doc.name}"
	for f in MONEY:
		if doc.get(f) is not None and not two_dp(doc.get(f)):
			bad("bill: amount not to 2 decimals", f"{name} {f}={doc.get(f)}")
	for it in doc.items:
		if not two_dp(it.amount) or not two_dp(it.net_amount):
			bad("bill: line not to 2 decimals", f"{name} {it.item_code} amount={it.amount} net={it.net_amount}")
		gap = abs(flt(it.qty) * flt(it.rate) - flt(it.amount))
		# the net rate of a VAT-inclusive price is rounded to the paisa: up to half a paisa per unit, times the qty
		if gap > max(0.0101, 0.005 * abs(flt(it.qty)) + 0.0001):
			bad("bill: line qty x rate != amount", f"{name} {it.item_code} {it.qty} x {it.rate} != {it.amount}")
		elif gap > PAISA + 1e-9:
			checked["lines off by the rounding of a VAT-inclusive rate (allowed)"] += 1
	if not same(sum(flt(i.amount) for i in doc.items), doc.total):
		bad("bill: lines do not add up to the gross", f"{name} lines={sum(flt(i.amount) for i in doc.items):.2f} total={doc.total}")
	if not same(sum(flt(i.net_amount) for i in doc.items), doc.net_total, 0.0051):
		bad("bill: line net amounts do not add up to net total", f"{name} {sum(flt(i.net_amount) for i in doc.items):.2f} vs {doc.net_total}")
	taxes = sum(flt(t.tax_amount_after_discount_amount) for t in doc.get("taxes") or [])
	if not same(flt(doc.net_total) + taxes, doc.grand_total):
		bad("bill: net + taxes != grand total", f"{name} {doc.net_total} + {taxes:.2f} != {doc.grand_total}")
	vat = vat_of(doc)
	taxable = flt(doc.net_total) + service_charge_of(doc)
	if vat and not same(taxable * 0.13, vat, 0.0151):
		bad("bill: VAT is not 13% of the taxable amount", f"{name} taxable={taxable:.2f} VAT={vat:.2f} expected {taxable * 0.13:.2f}")
	if doc.get("rounded_total") and not same(flt(doc.rounded_total) - flt(doc.grand_total), doc.rounding_adjustment):
		bad("bill: rounding adjustment wrong", f"{name} rounded={doc.rounded_total} grand={doc.grand_total} adj={doc.rounding_adjustment}")
	if doc.get("is_pos") or doc.doctype == "POS Invoice":
		gt = flt(doc.rounded_total) or flt(doc.grand_total)
		# loyalty points paid part of it (Rs 10 of points is not a payment row)
		paid = sum(flt(p.amount) for p in doc.payments) - flt(doc.change_amount) + (flt(doc.get("loyalty_amount")) if doc.get("redeem_loyalty_points") else 0)
		if not same(paid, gt):
			bad("bill: payments do not equal the total", f"{name} paid {paid:.2f} (after change) vs {gt:.2f}")
	checked["bills"] += 1


# ---------------------------------------------------------------- 2. accounting entries
def check_gl(si):
	rows = frappe.db.sql("""select account, debit, credit, is_cancelled from `tabGL Entry`
		where voucher_type='Sales Invoice' and voucher_no=%s and is_cancelled=0""", si.name, as_dict=True)
	if not rows:
		bad("books: bill has no accounting entries", si.name)
		return
	dr, cr = sum(flt(r.debit) for r in rows), sum(flt(r.credit) for r in rows)
	if not same(dr, cr, 0.001):
		bad("books: debit != credit", f"{si.name} Dr {dr:.2f} Cr {cr:.2f}")
	root = {a: frappe.get_cached_value("Account", a, "root_type") for a in {r.account for r in rows}}
	income = sum(flt(r.credit) - flt(r.debit) for r in rows if root[r.account] == "Income"
	             and "round" not in r.account.lower())
	if not same(income, si.base_net_total, 0.0051):
		bad("books: sales posted != net total", f"{si.name} income {income:.2f} vs net {si.base_net_total}")
	for t in si.taxes or []:
		got = sum(flt(r.credit) - flt(r.debit) for r in rows if r.account == t.account_head)
		if not same(got, t.base_tax_amount_after_discount_amount, 0.0051):
			bad("books: VAT posted != VAT on the bill", f"{si.name} {t.account_head} {got:.2f} vs {t.base_tax_amount_after_discount_amount}")
	checked["bills with books"] += 1


# ---------------------------------------------------------------- 3. the printed paper
LABEL = re.compile(r'<td class="la">(.*?)</td><td class="co">:</td><td class="va">(.*?)</td>', re.S)


def printed(doc, fmt):
	html = frappe.get_print(doc.doctype, doc.name, print_format=fmt, doc=doc, no_letterhead=1)
	vals = {}
	for label, value in LABEL.findall(html):
		label = re.sub(r"<[^>]+>|\s+", " ", label).strip()
		value = re.sub(r"<[^>]+>", "", value).strip()
		vals[label] = value
	return html, vals


def num(s):
	s = (s or "").replace(",", "").replace("Rs", "").strip()
	return flt(s) if re.fullmatch(r"-?\d+(\.\d+)?", s) else None


def check_print(doc, fmt):
	name = f"{doc.doctype} {doc.name} ({fmt})"
	try:
		html, v = printed(doc, fmt)
	except Exception as e:  # noqa: BLE001
		bad("print: does not render", f"{name}: {e}")
		return
	for label, value in v.items():
		n = num(value)
		if n is not None and not re.search(r"\.\d\d$", value.replace(",", "")) and "Qty" not in label:
			bad("print: amount not shown with 2 decimals", f"{name} {label}: {value}")
	get = lambda key: next((num(val) for lab, val in v.items() if lab.startswith(key)), None)  # noqa: E731
	gross, disc, sc = get("Gross Amount"), get("Discount") or 0, get("Service charge") or 0
	taxable, vat, other = get("Taxable Amount"), get("VAT") or 0, get("Other charges") or 0
	rounding = get("Rounding") or 0
	net = get("NET AMOUNT") if get("NET AMOUNT") is not None else get("CREDIT TOTAL")
	sign = -1 if doc.get("is_return") else 1
	if None in (gross, taxable, net):
		bad("print: a total is missing on the paper", f"{name} gross={gross} taxable={taxable} net={net}")
		return
	expect_taxable = flt(doc.net_total) + service_charge_of(doc)
	if not same(abs(taxable), abs(expect_taxable)):
		bad("print: Taxable Amount on paper is wrong", f"{name} paper {taxable} vs bill {expect_taxable:.2f}")
	if not same(abs(vat), abs(vat_of(doc))):
		bad("print: VAT on paper != VAT on the bill", f"{name} paper {vat} vs bill {vat_of(doc):.2f}")
	if not same(abs(net), abs(flt(doc.rounded_total) or flt(doc.grand_total))):
		bad("print: NET AMOUNT on paper != bill total", f"{name} paper {net} vs bill {flt(doc.rounded_total) or flt(doc.grand_total)}")
	# the paper must add up by itself, as the guest and the tax officer read it
	inclusive = any(t.included_in_print_rate for t in doc.get("taxes") or [])
	label = next((lab for lab in v if lab.startswith("Gross Amount")), "")
	if inclusive:
		# prices include VAT: Gross - Discount is what the guest pays (before rounding), and the paper says so
		if not same(abs(gross) - abs(disc), abs(net) - sign * rounding, 0.0051):
			bad("print: Gross - Discount does not give NET AMOUNT on a VAT-inclusive paper", f"{name} {gross} - {disc} vs {net}")
		if "incl" not in label.lower():
			bad("print: VAT-inclusive Gross Amount not marked (incl. VAT)", f"{name} label '{label}'")
	elif not same(abs(gross) - abs(disc), abs(taxable) - abs(sc), 0.0051):
		bad("print: Gross - Discount does not give Taxable on paper", f"{name} {gross} - {disc} + {sc} vs {taxable}")
	if not same(abs(taxable) + abs(vat) + abs(other) + sign * rounding, abs(net), 0.0051):
		bad("print: Taxable + VAT + Rounding does not give NET AMOUNT on paper", f"{name} {taxable}+{vat}+{other}+{rounding} vs {net}")
	paper_lines = re.findall(r'<td class="c4 r">(.*?)</td>', html)
	line_sum = sum(abs(num(x) or 0) for x in paper_lines[1:] if num(x) is not None) if paper_lines and num(paper_lines[0]) is None else sum(abs(num(x) or 0) for x in paper_lines if num(x) is not None)
	if paper_lines and not same(line_sum, abs(gross), 0.0051):
		bad("print: printed lines do not add up to Gross Amount", f"{name} lines {line_sum:.2f} vs gross {gross}")
	checked[f"prints ({fmt})"] += 1


# ---------------------------------------------------------------- 4. the IRD message
def check_cbms(si):
	a = get_cbms_amounts(si)
	sign = -1 if si.is_return else 1
	for k, val in a.items():
		if isinstance(val, (int, float)) and not two_dp(val):
			bad("IRD message: amount not to 2 decimals", f"{si.name} {k}={val}")
	parts = flt(a["taxable_sales_vat"]) + flt(a["vat"]) + flt(a["tax_exempted_sales"]) + flt(a.get("excise") or 0) + flt(a.get("export_sales") or 0) * 0
	if not a.get("export_sales") and not same(parts, a["total_sales"], 0.0001):
		bad("IRD message: parts do not add up to total_sales", f"{si.name} {a}")
	if not same(a["total_sales"], sign * flt(si.base_grand_total), 0.0101):
		bad("IRD message: total_sales differs from the bill by more than a paisa", f"{si.name} {a['total_sales']} vs {sign * flt(si.base_grand_total)}")
	if not same(a["vat"], sign * vat_of(si)):
		bad("IRD message: VAT != VAT on the bill", f"{si.name} {a['vat']} vs {sign * vat_of(si):.2f}")
	checked["IRD messages"] += 1
	return a


# ---------------------------------------------------------------- 5. the IRD registers
def run_report(name, filters):
	from frappe.desk.query_report import run
	res = run(name, filters=filters, ignore_prepared_report=True)
	return res["result"]


def check_registers(company, sis):
	by_si = {s.name: s for s in sis}
	by_paper = {bill_number(s): s for s in sis}
	years = sorted({str(ad_to_bs(s.posting_date)).split("-")[0] for s in sis})
	for y in years:
		f = {"company": company, "bs_year": y}
		try:
			sales = run_report("Sales Register IRD", f)
		except Exception as e:  # noqa: BLE001
			bad("register: Sales Register IRD fails", f"{y}: {e}")
			sales = []
		rows = [r for r in sales if isinstance(r, dict) and not r.get("is_total")]
		tot = next((r for r in sales if isinstance(r, dict) and r.get("is_total")), None)
		for r in rows:
			bill = str(r.get("bill_no"))
			si = by_paper.get(bill) or by_si.get(bill)
			if not si:
				continue
			if bill != bill_number(si):
				bad("register: bill number is not the number on the paper", f"Sales Register shows {bill}, paper/IRD say {bill_number(si)}")
			a = get_cbms_amounts(si)
			for col, key in (("taxable_value", "taxable_sales_vat"), ("taxable_tax", "vat"), ("exempt_value", "tax_exempted_sales")):
				if not same(r.get(col), a[key]):
					bad("register: Sales Register != IRD message", f"{bill} {col} {r.get(col)} vs {a[key]}")
			if not same(r.get("total_value"), a["total_sales"], 0.0101):
				bad("register: Sales Register total != IRD total by more than a paisa", f"{bill} {r.get('total_value')} vs {a['total_sales']}")
			if not same(flt(r.get("taxable_value")) + flt(r.get("taxable_tax")) + flt(r.get("exempt_value")) + flt(r.get("export_value")), r.get("total_value"), 0.0101):
				bad("register: a Sales Register row does not add up", f"{bill} {r}")
			checked["Sales Register rows"] += 1
		year_bills = {bill_number(s) for s in sis if str(ad_to_bs(s.posting_date)).split("-")[0] == y and not s.is_return}
		shown = [str(r.get("bill_no")) for r in rows]
		if sorted(shown) != sorted(year_bills):
			bad("register: Sales Register bills != submitted bills", f"{y}: missing {sorted(year_bills - set(shown))[:5]} extra {sorted(set(shown) - year_bills)[:5]} dup {len(shown) - len(set(shown))}")
		if tot:
			for col in ("total_value", "taxable_value", "taxable_tax", "exempt_value"):
				if not same(sum(flt(r.get(col)) for r in rows), tot.get(col), 0.001):
					bad("register: Sales Register total row != sum of rows", f"{y} {col}")
		try:
			mv = run_report("IRD Materialized View Report", f)
		except Exception as e:  # noqa: BLE001
			bad("register: Materialized View fails", f"{y}: {e}")
			mv = []
		for r in mv:
			if not isinstance(r, dict) or not r.get("invoice_no"):
				continue
			bill = str(r.get("invoice_no"))
			si = by_paper.get(bill) or by_si.get(bill)
			if not si:
				continue
			if bill != bill_number(si):
				bad("register: bill number is not the number on the paper", f"Materialized View shows {bill}, paper/IRD say {bill_number(si)}")
			a = get_cbms_amounts(si)
			for col, key in (("taxable_amount", "taxable_sales_vat"), ("vat_amount", "vat"), ("exempt_amount", "tax_exempted_sales")):
				if not same(abs(flt(r.get(col))), abs(a[key])):
					bad("register: Materialized View != IRD message", f"{bill} {col} {r.get(col)} vs {a[key]}")
			if not same(abs(flt(r.get("total_amount"))), abs(a["total_sales"]), 0.0101):
				bad("register: Materialized View total != IRD total by more than a paisa", f"{bill} {r.get('total_amount')} vs {a['total_sales']}")
			checked["Materialized View rows"] += 1
		for rep, num_col, cols in (
			("IRD Sales Data Sync Report", "invoice_no", (("taxable_value", "taxable_sales_vat"), ("tax_amount", "vat"), ("tax_free_sales", "tax_exempted_sales"))),
			("Sales Register Nepal", "invoice_no", (("taxable_amount", "taxable_sales_vat"), ("vat_amount", "vat"), ("exempt_amount", "tax_exempted_sales"))),
		):
			data = []
			from trevo_compliance.utils import NEPALI_MONTH_NAMES
			for month in NEPALI_MONTH_NAMES:  # these two are run a month at a time
				try:
					data += run_report(rep, {**f, "bs_month": month})
				except Exception as e:  # noqa: BLE001
					bad(f"register: {rep} fails", f"{y} {month}: {e}")
			for row in data:
				if not isinstance(row, dict) or not row.get(num_col):
					continue
				bill = str(row.get(num_col))
				si = by_paper.get(bill) or by_si.get(bill)
				if not si:
					continue
				if bill != bill_number(si):
					bad("register: bill number is not the number on the paper", f"{rep} shows {bill}, paper/IRD say {bill_number(si)}")
				a = get_cbms_amounts(si)
				for col, key in cols:
					if col in row and not same(abs(flt(row.get(col))), abs(a[key])):
						bad(f"register: {rep} != IRD message", f"{bill} {col} {row.get(col)} vs {a[key]}")
				checked[f"{rep} rows"] += 1
		try:
			ret = run_report("Sales Return Register IRD", f)
		except Exception as e:  # noqa: BLE001
			bad("register: Sales Return Register fails", f"{y}: {e}")
			ret = []
		checked["Sales Return Register rows"] += sum(1 for r in ret if isinstance(r, dict) and not r.get("is_total"))


def main():
	sis = [frappe.get_doc("Sales Invoice", n) for n in frappe.get_all("Sales Invoice", {"docstatus": 1}, pluck="name", order_by="posting_date, name")]
	pos = [frappe.get_doc("POS Invoice", n) for n in frappe.get_all("POS Invoice", {"docstatus": 1}, pluck="name", order_by="posting_date, name")]
	for d in sis + pos:
		check_bill(d)
	for s in sis:
		check_gl(s)
		check_cbms(s)
		check_print(s, "Trevo Tax Invoice")
	for p in pos:
		check_print(p, "Trevo Receipt")
	for company in sorted({s.company for s in sis}):
		check_registers(company, [s for s in sis if s.company == company])
	# a paid bill is posted (Sales Invoice: books and IRD) right after payment; one still waiting after 15 minutes is stuck
	stuck = frappe.db.sql("""select name, posting_date from `tabPOS Invoice` where docstatus = 1
		and ifnull(consolidated_invoice, '') = '' and modified < now() - interval 15 minute""")
	for n, d in stuck:
		bad("books: paid bill never posted (not in the books, not sent to the IRD)", f"{n} of {d}")
	checked["paid bills posted"] = frappe.db.count("POS Invoice", {"docstatus": 1}) - len(stuck)
	# whole books: every voucher balances, and the trial balance is level
	off = frappe.db.sql("""select voucher_type, voucher_no, round(sum(debit)-sum(credit),2) d from `tabGL Entry`
		where is_cancelled=0 group by voucher_type, voucher_no having abs(d) >= 0.01""")
	for vt, vn, d in off:
		bad("books: a voucher does not balance", f"{vt} {vn} off by {d}")
	tb = frappe.db.sql("select round(sum(debit)-sum(credit),2) from `tabGL Entry` where is_cancelled=0")[0][0]
	if abs(flt(tb)) >= 0.01:
		bad("books: trial balance is not level", f"off by {tb}")
	checked["vouchers in the books"] = frappe.db.sql("select count(distinct voucher_type, voucher_no) from `tabGL Entry` where is_cancelled=0")[0][0]

	print(f"site {SITE}: " + ", ".join(f"{k} {v}" for k, v in checked.items()))
	if not problems:
		print("ALL CLEAN: every amount matches to the paisa everywhere")
	for kind, msgs in sorted(problems.items()):
		print(f"\n[{len(msgs)}] {kind}")
		for m in msgs[:6]:
			print("   ", m)
		if len(msgs) > 6:
			print(f"    ... and {len(msgs) - 6} more")


try:
	main()
finally:
	frappe.db.rollback()
	frappe.destroy()
