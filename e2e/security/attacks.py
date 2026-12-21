"""Attack probes over real HTTP on the throwaway copy. Prints one line per probe: PASS (attack stopped) or HOLE.
  python3 e2e/security/attacks.py [base]"""
import http.cookiejar, json, sys, urllib.error, urllib.parse, urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://trevo-e2e.localhost:8050"
if "ury." in BASE or "e2e" not in BASE:
	sys.exit("throwaway copy only")
creds = json.load(open(__file__.replace("security/attacks.py", "creds.json")))
holes = []


class S:
	def __init__(self, who=None):
		self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
		if who:
			self.req("/api/method/login", form={"usr": creds[who]["usr"], "pwd": creds[who]["pwd"]})

	def req(self, path, data=None, form=None, verb=None, headers=None):
		body, h = None, dict(headers or {})
		if form is not None:
			body = urllib.parse.urlencode(form).encode()
		elif data is not None:
			body, h["Content-Type"] = json.dumps(data).encode(), "application/json"
		r = urllib.request.Request(BASE + path, data=body, method=verb or ("POST" if body else "GET"), headers=h)
		try:
			with self.op.open(r, timeout=60) as x:
				return x.status, x.read().decode(), dict(x.headers)
		except urllib.error.HTTPError as e:
			return e.code, e.read().decode(), dict(e.headers)


def probe(name, stopped, detail=""):
	print(f"{'PASS' if stopped else 'HOLE'}  {name}  {detail}")
	if not stopped:
		holes.append(name)


def rows(s, doctype, **q):
	st, b, _ = s.req(f"/api/resource/{urllib.parse.quote(doctype)}?" + urllib.parse.urlencode({k: json.dumps(v) if not isinstance(v, str) else v for k, v in q.items()}))
	return st, (json.loads(b).get("data") if st == 200 else None)


# 1. a cashier asks for things a cashier must not see or change
c = S("cashier")
for dt in ("User", "Role", "Has Role", "GL Entry", "Bank Account", "Salary Slip", "Employee", "Company", "Custom Field", "DocType", "Server Script", "System Settings"):
	st, data = rows(c, dt, fields=json.dumps(["name"]), limit_page_length="3")
	if dt in ("Role", "Company"):  # accepted: role names mean nothing; the company name and PAN are printed on every receipt
		print(f"INFO  cashier reads {dt} (accepted, Frappe default): status {st} rows {len(data or [])}")
	elif dt == "User":  # only their own record
		probe("cashier reads other people's User records", st in (401, 403) or len(data or []) <= 1, f"status {st} rows {len(data or [])}")
	else:
		probe(f"cashier reads {dt}", st in (401, 403) or not data, f"status {st} rows {len(data or [])}")
st, b, _ = c.req("/api/resource/User/Administrator", verb="PUT", data={"enabled": 0})
probe("cashier disables Administrator", st in (401, 403, 417), f"status {st}")
for f in ("email", "mobile_no", "phone", "last_login", "last_ip", "api_key", "login_after", "location", "birth_date", "bio"):
	st, b, _ = c.req("/api/resource/User?" + urllib.parse.urlencode({"fields": json.dumps(["name", f]), "limit_page_length": "2"}))
	print(f"INFO  cashier reads User.{f}: {st} {(json.loads(b).get('data') or [{}])[0].get(f) if st == 200 else ''}")
for f in ("tax_id", "default_bank_account", "default_cash_account", "default_receivable_account", "email", "phone_no"):
	st, b, _ = c.req("/api/resource/Company?" + urllib.parse.urlencode({"fields": json.dumps(["name", f])}))
	print(f"INFO  cashier reads Company.{f}: {st} {(json.loads(b).get('data') or [{}])[0].get(f) if st == 200 else ''}")
st, b, _ = c.req("/api/method/frappe.client.set_value", data={"doctype": "User", "name": "qa.cashier@example.com", "fieldname": "roles", "value": []})
probe("cashier edits own roles by set_value", st in (401, 403, 417, 404), f"status {st}")
st, b, _ = c.req("/api/method/frappe.client.insert", data={"doc": {"doctype": "Has Role", "parent": "qa.cashier@example.com", "parenttype": "User", "parentfield": "roles", "role": "System Manager"}})
probe("cashier gives self System Manager", st in (401, 403, 417, 404), f"status {st}")
st, b, _ = c.req("/api/method/frappe.client.get_list", data={"doctype": "POS Invoice", "fields": ["name", "grand_total"], "limit_page_length": 5})
probe("cashier get_list POS Invoice works (own work)", st == 200)
st, b, _ = c.req("/api/method/frappe.desk.search.search_link", data={"doctype": "User", "txt": "", "page_length": 5})
users_seen = len(json.loads(b).get("message", [])) if st == 200 else 0
print(f"INFO  cashier can search users via link picker: {users_seen} rows (Frappe default)")
# SQL injection through standard list filters
st, b, _ = c.req("/api/resource/POS%20Invoice?" + urllib.parse.urlencode({"fields": '["name","(select password from __Auth limit 1)"]'}))
probe("cashier SQL sub-select in fields", st != 200, f"status {st}")
st, b, _ = c.req("/api/resource/POS%20Invoice?" + urllib.parse.urlencode({"order_by": "name; drop table tabUser"}))
probe("cashier order_by injection", st != 200, f"status {st}")

# 2. guest on the open endpoints: junk, injection, other people's orders
g = S()
SESSIONS = ["x", "' OR 1=1 --", "A" * 5000, "{}", "INV-00001|Table 1|deadbeef", "eyJ4IjoxfQ"]
for fn in ("get_customer_order", "get_customer_menu", "get_ordering_context", "get_payment_status", "request_bill", "cancel_pending_order"):
	for sess in SESSIONS:
		st, b, _ = g.req("/api/method/trevo.trevo.api.self_ordering." + fn, data={"session": sess})
		leaked = st == 200 and any(w in b for w in ("customer_name", "grand_total", "mobile", "password"))
		probe(f"guest {fn} with forged session {sess[:12]!r}", not leaked and st < 500, f"status {st}")
st, b, _ = g.req("/api/method/trevo.trevo.api.trevo_menu.get_public_menu")
probe("public menu does not show cost/stock/staff", not any(w in b.lower() for w in ("valuation", "cost_center", "password", "email")), f"{len(b)} bytes")

# 3. login abuse
bad = S()
codes = []
for i in range(12):
	codes.append(bad.req("/api/method/login", form={"usr": "bikash.waiter@example.com", "pwd": f"wrong{i}"})[0])
st_ok, _, _ = S().req("/api/method/login", form={"usr": "bikash.waiter@example.com", "pwd": creds["waiter"]["pwd"]})
print(f"INFO  12 wrong passwords -> {sorted(set(codes))}; then the right one -> {st_ok}")
probe("wrong passwords are throttled or locked", st_ok != 200 or 429 in codes, "after 12 wrong tries the right password still logs in at once" if st_ok == 200 else "locked")

# 4. headers and information leaks
st, b, h = S().req("/trevo")
low = {k.lower(): v for k, v in h.items()}
for need in ("x-frame-options", "x-content-type-options", "strict-transport-security", "content-security-policy", "referrer-policy"):
	print(f"INFO  header {need}: {low.get(need, 'MISSING')}")
st, b, h = S().req("/api/method/no.such.thing")
probe("error pages do not show a stack trace to a guest", "Traceback" not in b and "/home/frappe" not in b, f"status {st}")
st, b, _ = S().req("/.git/config"); probe("no .git exposed", st in (403, 404))
st, b, _ = S().req("/private/files/"); probe("private files listing blocked", st in (403, 404, 401))
st, b, _ = S().req("/api/method/frappe.utils.print_format.download_pdf?doctype=POS%20Invoice&name=INV-00001")
probe("guest cannot download a bill pdf", st in (401, 403) or "pdf" not in b[:10].lower(), f"status {st}")
st, b, _ = S().req("/api/resource/POS%20Invoice")
probe("guest cannot list bills", st in (401, 403), f"status {st}")

# 5. stored text: a dish or customer called <script> must come back as plain text (React escapes; check the API keeps it as data)
m = S("manager")
payload = "<img src=x onerror=alert(1)>"
st, b, _ = m.req("/api/method/frappe.client.insert", data={"doc": {"doctype": "Customer", "customer_name": payload, "customer_group": "Individual", "territory": "All Territories"}})
if st == 200:
	name = json.loads(b)["message"]["name"]
	print(f"INFO  customer named with HTML was stored as {name!r}")
	m.req(f"/api/resource/Customer/{urllib.parse.quote(name)}", verb="DELETE")
else:
	print(f"INFO  customer with HTML name: status {st}")
print(f"\nHOLES: {len(holes)}")
for h_ in holes:
	print("  -", h_)
sys.exit(1 if holes else 0)
