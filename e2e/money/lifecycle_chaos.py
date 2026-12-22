"""Stateful chaos on bills, over real HTTP, throwaway copy only. Random actions on a pool of bills: new, change items,
pay, pay again, cancel, cancel a paid one, split, act on a bill that does not exist. After every step the rules are checked:
  - a server crash (HTTP 500) is always a finding; a refusal (417/403) with a clear message is fine
  - a paid bill never changes again (total, items, payments) and is never un-paid
  - a cancelled bill is never paid; a paid bill is never cancelled without a return
  - a draft's total is the price list x qty; no total below zero; after a split the two totals add up to the old one
  python3 e2e/money/lifecycle_chaos.py [steps=200] [seed=1] [base]"""
import http.cookiejar, json, random, sys, urllib.error, urllib.parse, urllib.request, uuid
from decimal import Decimal as D

STEPS = int(sys.argv[1]) if len(sys.argv) > 1 else 200
SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 1
BASE = sys.argv[3] if len(sys.argv) > 3 else "http://trevo-e2e.localhost:8050"
if "ury." in BASE or "e2e" not in BASE:
	sys.exit("throwaway copy only")
rnd = random.Random(SEED)
creds = json.load(open(__file__.replace("money/lifecycle_chaos.py", "creds.json")))["manager"]
ORDER = "trevo.trevo.doctype.trevo_order.trevo_order"
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
op.open(urllib.request.Request(BASE + "/api/method/login", data=urllib.parse.urlencode({"usr": creds["usr"], "pwd": creds["pwd"]}).encode()), timeout=60)
findings = []


def call(method, args=None, verb="POST"):
	url = f"{BASE}/api/method/{method}"
	data = None
	if verb == "GET":
		url += "?" + urllib.parse.urlencode(args or {})
	else:
		data = json.dumps(args or {}).encode()
	try:
		with op.open(urllib.request.Request(url, data=data, method=verb, headers={"Content-Type": "application/json"}), timeout=120) as r:
			return r.status, json.loads(r.read().decode()).get("message")
	except urllib.error.HTTPError as e:
		return e.code, e.read().decode()[:400]


def rest(path, **q):
	url = f"{BASE}/api/resource/{urllib.parse.quote(path)}" + ("?" + urllib.parse.urlencode(q) if q else "")
	with op.open(url, timeout=60) as r:
		return json.loads(r.read())["data"]


def find(step, what, detail):
	findings.append((step, what, detail))
	print(f"  FINDING step {step}: {what}: {str(detail)[:240]}")


st, prof = call("trevo.trevo_pos.api.getPosProfile", verb="GET")
PROFILE, CASHIER, OWNER = prof["pos_profile"], prof["cashier"], prof["owner"]
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from _till import fresh_till  # noqa: E402

TILL = fresh_till(call, rest, PROFILE, prof["company"])
plist = rest(f"POS Profile/{PROFILE}")["selling_price_list"]
PRICE = {}
for p in rest("Item Price", filters=json.dumps([["price_list", "=", plist]]), fields='["item_code","price_list_rate"]', limit_page_length=100):
	if p["price_list_rate"] > 0 and not rest(f"Item/{p['item_code']}").get("disabled"):
		PRICE[p["item_code"]] = D(str(p["price_list_rate"]))
DISHES = list(PRICE)
assert DISHES, "no enabled priced dishes on this copy"

bills = {}  # name -> {"lines": {item: qty}, "snap": paid snapshot or None, "cancelled": bool}


def order_args(lines, invoice=None):
	return {"client_request_id": str(uuid.uuid4()), "items": [{"item": i, "item_name": i, "rate": 1, "qty": q} for i, q in lines.items()], "no_of_pax": 2,
		"pos_profile": PROFILE, "order_type": "Take Away", "customer": "", "cashier": CASHIER, "owner": OWNER, "mode_of_payment": "Cash",
		"last_invoice": invoice, "invoice": invoice, "waiter": creds["usr"]}


def state(name):
	d = rest(f"POS Invoice/{name}")
	return d, int(d["docstatus"])


def check(step, name):
	d, ds = state(name)
	b = bills[name]
	if b["snap"] is not None:
		now = (str(d["grand_total"]), len(d["items"]), len(d["payments"]), ds)
		if now != b["snap"]:
			find(step, "a paid bill changed", f"{name}: {b['snap']} -> {now}")
	if ds == 0:
		if D(str(d["grand_total"])) < 0:
			find(step, "negative total", f"{name} {d['grand_total']}")
		inc_tax = d.get("total_taxes_and_charges") or 0
		want = sum((PRICE[i["item_code"]] * D(str(i["qty"])) for i in d["items"]), D(0))
		if abs(D(str(d["total"])) - want) > D("0.02") and abs(D(str(d["net_total"])) + D(str(inc_tax)) - want) > D("0.05"):
			find(step, "draft total is not price x qty", f"{name}: total {d['total']} net {d['net_total']} vs {want}")
	if ds == 2 and b["snap"] is not None and b["snap"][3] == 1:
		pass  # a paid bill cancelled is flagged where it happens
	return d, ds


def act_new(step):
	lines = {i: rnd.randint(1, 4) for i in rnd.sample(DISHES, rnd.randint(1, 3))}
	st, res = call(f"{ORDER}.sync_order", order_args(lines))
	if st >= 500:
		return find(step, "new order crashed", res)
	if st == 200:
		bills[res["name"]] = {"lines": lines, "snap": None, "cancelled": False}


def pick(kind=None):
	names = [n for n, b in bills.items() if kind is None or (kind == "open" and b["snap"] is None and not b["cancelled"]) or (kind == "paid" and b["snap"] is not None) or (kind == "cancelled" and b["cancelled"])]
	return rnd.choice(names) if names else None


def act_change(step):
	n = pick("open")
	if not n:
		return
	lines = dict(bills[n]["lines"])
	how = rnd.choice(["more", "less", "add", "remove", "zero"])
	if how == "more" and lines:
		k = rnd.choice(list(lines)); lines[k] += rnd.randint(1, 3)
	elif how == "less" and lines:
		k = rnd.choice(list(lines)); lines[k] = max(1, lines[k] - 1)
	elif how == "add":
		lines[rnd.choice(DISHES)] = rnd.randint(1, 3)
	elif how == "remove" and len(lines) > 1:
		lines.pop(rnd.choice(list(lines)))
	elif how == "zero" and lines:
		lines[rnd.choice(list(lines))] = 0  # must be refused
	before = {i["item_code"]: i["qty"] for i in state(n)[0]["items"]}
	st, res = call(f"{ORDER}.sync_order", order_args(lines, n))
	if st >= 500:
		return find(step, f"changing items ({how}) crashed", res)
	after = {i["item_code"]: i["qty"] for i in state(n)[0]["items"]}
	bills[n]["lines"] = after  # what the server really holds (an update merges lines, it does not replace the list)
	if how == "zero" and after != before:
		find(step, "a quantity of 0 changed the bill", f"{n}: {before} -> {after}")


def act_pay(step, again=False):
	n = pick("paid" if again else "open")
	if not n:
		return
	d, ds = state(n)
	pay = [{"mode_of_payment": "Cash", "amount": float(d["grand_total"]) + 50}]
	st, res = call(f"{ORDER}.make_invoice", {"customer": d.get("customer") or "", "payments": pay, "cashier": CASHIER, "pos_profile": PROFILE, "owner": OWNER, "invoice": n})
	if st >= 500:
		return find(step, "payment crashed", res)
	if again and st == 200:
		find(step, "a paid bill was paid a second time", n)
	if bills[n]["cancelled"] and st == 200:
		find(step, "a cancelled bill was paid", n)
	if st == 200 and not again:
		d, ds = state(n)
		if ds != 1:
			find(step, "payment said OK but the bill is not paid", f"{n} docstatus {ds}")
		bills[n]["snap"] = (str(d["grand_total"]), len(d["items"]), len(d["payments"]), ds)


def act_cancel(step, paid=False):
	n = pick("paid" if paid else "open")
	if not n:
		return
	st, res = call(f"{ORDER}.cancel_order", {"invoice_id": n, "reason": "chaos"})
	if st >= 500:
		return find(step, "cancel crashed", res)
	if st == 200:
		_, ds = state(n)
		if paid:
			find(step, "a PAID bill was cancelled without a return", f"{n} docstatus now {ds}")
			bills[n]["snap"] = None
		bills[n]["cancelled"] = True


def act_split(step):
	n = pick("open")
	if not n:
		return
	d, ds = state(n)
	if not d["items"]:
		return
	row = rnd.choice(d["items"])
	before = D(str(d["grand_total"]))
	st, res = call(f"{ORDER}.split_bill", {"source_invoice": n, "items_to_move": [{"name": row["name"], "qty": min(1, row["qty"])}]})
	if st >= 500:
		return find(step, "split crashed", res)
	if st == 200:
		a, _ = state(res["source_invoice"]); b, _ = state(res["new_invoice"])
		if abs(D(str(a["grand_total"])) + D(str(b["grand_total"])) - before) > D("0.05"):
			find(step, "split changed the total", f"{before} -> {a['grand_total']} + {b['grand_total']}")
		bills[n]["lines"] = {i["item_code"]: i["qty"] for i in a["items"]}
		bills[res["new_invoice"]] = {"lines": {i["item_code"]: i["qty"] for i in b["items"]}, "snap": None, "cancelled": False}


def act_ghost(step):
	for m, a in [(f"{ORDER}.cancel_order", {"invoice_id": "NO-SUCH-BILL", "reason": "x"}),
	             (f"{ORDER}.make_invoice", {"customer": "", "payments": [{"mode_of_payment": "Cash", "amount": 5}], "cashier": CASHIER, "pos_profile": PROFILE, "owner": OWNER, "invoice": "NO-SUCH-BILL"}),
	             (f"{ORDER}.split_bill", {"source_invoice": "NO-SUCH-BILL", "items_to_move": []})]:
		st, res = call(m, a)
		if st >= 500 or st == 200:
			find(step, f"{m.split('.')[-1]} on a bill that does not exist answered {st}", res)


ACTIONS = [(act_new, 18), (act_change, 22), (act_pay, 16), (lambda s: act_pay(s, True), 8), (act_cancel, 8), (lambda s: act_cancel(s, True), 6), (act_split, 10), (act_ghost, 4)]
pool = [f for f, w in ACTIONS for _ in range(w)]
for step in range(STEPS):
	rnd.choice(pool)(step)
	for n in list(bills)[-8:] + ([rnd.choice(list(bills))] if bills else []):
		try:
			check(step, n)
		except Exception as e:  # a bill that cannot even be read
			find(step, "bill unreadable", f"{n}: {e}")
print(f"{STEPS} steps, {len(bills)} bills, {sum(1 for b in bills.values() if b['snap'])} paid, {sum(1 for b in bills.values() if b['cancelled'])} cancelled, FINDINGS: {len(findings)}")
sys.exit(1 if findings else 0)
