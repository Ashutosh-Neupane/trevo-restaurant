"""Concurrency test on the throwaway copy: W cashiers sell and pay at the same time, and several pairs try to pay the SAME
bill at the same instant. Expect: no server error, every bill number unique, exactly one winner per contested bill,
no money taken twice.   python3 e2e/money/concurrency.py [workers=8] [bills_each=6] [base]"""
import http.cookiejar, json, sys, threading, time, urllib.error, urllib.parse, urllib.request, uuid, statistics, collections

W = int(sys.argv[1]) if len(sys.argv) > 1 else 8
EACH = int(sys.argv[2]) if len(sys.argv) > 2 else 6
BASE = sys.argv[3] if len(sys.argv) > 3 else "http://trevo-e2e.localhost:8050"
if "ury." in BASE or "e2e" not in BASE:
	sys.exit("throwaway copy only")
creds = json.load(open(__file__.replace("money/concurrency.py", "creds.json")))["manager"]
ORDER = "trevo.trevo.doctype.trevo_order.trevo_order"


class S:
	def __init__(self):
		self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
		self.op.open(urllib.request.Request(BASE + "/api/method/login", data=urllib.parse.urlencode({"usr": creds["usr"], "pwd": creds["pwd"]}).encode()), timeout=60)

	def call(self, method, args=None, verb="POST"):
		url = f"{BASE}/api/method/{method}"
		data = None
		if verb == "GET":
			url += "?" + urllib.parse.urlencode(args or {})
		else:
			data = json.dumps(args or {}).encode()
		t0 = time.time()
		try:
			with self.op.open(urllib.request.Request(url, data=data, method=verb, headers={"Content-Type": "application/json"}), timeout=180) as r:
				return True, json.loads(r.read().decode()).get("message"), time.time() - t0
		except urllib.error.HTTPError as e:
			return False, {"status": e.code, "body": e.read().decode()[:300]}, time.time() - t0


main = S()
_, prof, _ = main.call("trevo.trevo_pos.api.getPosProfile", verb="GET")
PROFILE, CASHIER, OWNER = prof["pos_profile"], prof["cashier"], prof["owner"]
def rest(path, **q):
	url = f"{BASE}/api/resource/{urllib.parse.quote(path)}" + ("?" + urllib.parse.urlencode(q) if q else "")
	with main.op.open(url, timeout=60) as r:
		return json.loads(r.read())["data"]


plist = rest(f"POS Profile/{PROFILE}")["selling_price_list"]
ITEMS = [(x["item_code"], x["price_list_rate"]) for x in rest("Item Price", filters=json.dumps([["price_list", "=", plist]]), fields='["item_code","price_list_rate"]', limit_page_length=50) if x["price_list_rate"] > 0]
errors, names, times = [], [], collections.defaultdict(list)
lock = threading.Lock()


def order(s, n=1):
	return s.call(f"{ORDER}.sync_order", {"client_request_id": str(uuid.uuid4()), "items": [{"item": ITEMS[n % len(ITEMS)][0], "item_name": ITEMS[n % len(ITEMS)][0], "rate": 1, "qty": 1 + n % 3}],
		"no_of_pax": 1, "pos_profile": PROFILE, "order_type": "Take Away", "customer": "", "cashier": CASHIER, "owner": OWNER, "mode_of_payment": "Cash", "last_invoice": None, "invoice": None, "waiter": creds["usr"]})


CUSTOMER = {}


def pay(s, inv):
	if inv not in CUSTOMER:
		CUSTOMER[inv] = rest(f"POS Invoice/{inv}").get("customer") or ""
	return s.call(f"{ORDER}.make_invoice", {"customer": CUSTOMER[inv], "payments": [{"mode_of_payment": "Cash", "amount": 100000}], "cashier": CASHIER, "pos_profile": PROFILE, "owner": OWNER, "invoice": inv})


def worker(w):
	s = S()
	for k in range(EACH):
		ok, res, t = order(s, w * 7 + k)
		times["sync_order"].append(t)
		if not ok:
			with lock: errors.append(("sync_order", res))
			continue
		inv = res["name"]
		ok, res2, t = pay(s, inv)
		times["make_invoice"].append(t)
		with lock:
			(names.append(inv) if ok else errors.append(("make_invoice", inv, res2)))


t0 = time.time()
th = [threading.Thread(target=worker, args=(w,)) for w in range(W)]
[t.start() for t in th]; [t.join() for t in th]
wall = time.time() - t0
print(f"{W} cashiers x {EACH} bills in {wall:.1f}s -> {len(names)} paid, {len(errors)} errors, {len(names)/wall:.1f} bills/s")
dup = [n for n, c in collections.Counter(names).items() if c > 1]
print("duplicate bill numbers:", dup or "none")
for k, v in times.items():
	print(f"  {k}: n={len(v)} p50={statistics.median(v):.2f}s p95={sorted(v)[int(len(v)*.95)-1]:.2f}s max={max(v):.2f}s")
for e in errors[:8]:
	print("  ERROR", str(e)[:300])

# the same bill paid by two people at the same moment
race_bad = 0
for r in range(6):
	ok, res, _ = order(main, r)
	inv = res["name"]
	out = []
	def go():
		out.append(pay(S(), inv))
	ts = [threading.Thread(target=go) for _ in range(3)]
	[t.start() for t in ts]; [t.join() for t in ts]
	wins = sum(1 for o in out if o[0])
	status = [("ok" if o[0] else o[1].get("status")) for o in out]
	d = rest(f"POS Invoice/{inv}")
	print(f"  contested {inv}: {status} -> docstatus {d['docstatus']}, payments rows {len(d['payments'])}")
	if wins != 1 or d["docstatus"] != 1:
		race_bad += 1
print("contested bills with anything but exactly one winner:", race_bad)
sys.exit(1 if (errors or dup or race_bad) else 0)
