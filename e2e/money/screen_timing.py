"""How long each manager screen takes on a site with a year of bills (trevo-demo.localhost, made by e2e/make_demo.sh).
   python3 e2e/money/screen_timing.py [base=http://trevo-demo.localhost:8050]   (Administrator / admin on the demo)
Each call 3 times: the first is cold, the median is what a person feels. Slow = over 2 s."""
import http.cookiejar, json, statistics, sys, time, urllib.error, urllib.parse, urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://trevo-demo.localhost:8050"
if "ury." in BASE:
	sys.exit("demo or e2e copy only")
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
op.open(urllib.request.Request(BASE + "/api/method/login", data=urllib.parse.urlencode({"usr": "Administrator", "pwd": "admin"}).encode()), timeout=60)


def get(method, **args):
	url = f"{BASE}/api/method/{method}?" + urllib.parse.urlencode(args)
	t = time.time()
	try:
		with op.open(url, timeout=300) as r:
			body = r.read()
		return time.time() - t, len(body), None
	except urllib.error.HTTPError as e:
		return time.time() - t, 0, f"{e.code} {e.read().decode()[:120]}"


R, A = "trevo.trevo.report_api.", "trevo.trevo.api."
ranges = {"1 day": ("2026-12-10", "2026-12-10"), "1 month": ("2026-11-01", "2026-11-30"), "1 year": ("2026-01-01", "2026-12-18")}
rows = []
for label, (a, b) in ranges.items():
	for name, m, kw in [
		("sales by day", R + "sales.get_daywise_sales", dict(start_date=a, end_date=b)),
		("bills list (page 1)", R + "sales.get_daywise_invoices", dict(start_date=a, end_date=b)),
		("cancelled bills", R + "sales.get_cancelled_invoices", dict(start_date=a, end_date=b)),
		("average bill", R + "sales.get_average_bill_value", dict(start_date=a, end_date=b)),
		("item-wise sales", R + "items.get_item_wise_sales", dict(start_date=a, end_date=b)),
		("employee sales", R + "employees.get_employee_sales", dict(start_date=a, end_date=b)),
		("repeat customers", R + "customers.get_repeated_customers", dict(start_date=a, end_date=b)),
		("customer by day", R + "customers.get_daywise_customer_details", dict(start_date=a, end_date=b)),
		("profit & loss", A + "trevo_pnl.get_profit", dict(start_date=a, end_date=b)),
		("sales register (IRD)", R + "ird.get_sales_register", dict(from_date=a, to_date=b)),
		("VAT summary", R + "ird.get_vat_summary", dict(from_date=a, to_date=b)),
	]:
		rows.append((label, name, m, kw))
for name, m, kw in [
	("dashboard stats", A + "trevo_dashboard.get_dashboard_stats", {}),
	("needs attention", A + "trevo_dashboard.get_needs_attention", {}),
	("shift metrics", A + "trevo_dashboard.get_shift_metrics", {}),
	("baseline (6 weeks)", A + "trevo_dashboard.get_baseline", {}),
	("dashboard charts", A + "dashboard.get_dashboard_charts", {}),
	("dashboard summary", A + "dashboard.get_dashboard_summary", {}),
	("month-wise sales", R + "sales.get_month_wise_sales", dict(months_back=12)),
	("time-wise sales", R + "sales.get_time_wise_sales", dict(date="2026-12-10")),
]:
	rows.append(("now", name, m, kw))
slow = []
print(f"{'range':8} {'screen':24} {'cold':>6} {'median':>7} {'KB':>6}")
for label, name, m, kw in rows:
	t = [get(m, **kw) for _ in range(3)]
	err = next((x[2] for x in t if x[2]), None)
	med = statistics.median(x[0] for x in t)
	print(f"{label:8} {name:24} {t[0][0]:6.2f} {med:7.2f} {t[0][1]/1024:6.0f} {'ERROR ' + err if err else ''}{'  <-- SLOW' if med > 2 else ''}")
	if med > 2 or err:
		slow.append((label, name, round(med, 2), err))
print("\nSLOW OR BROKEN:", len(slow))
for s in slow:
	print("  ", s)
