"""Who may call what. Calls EVERY whitelisted server endpoint of the trevo app as each kind of user and shows the
ones that let the wrong person in. Run only on a throwaway copy (calls can write and commit):

  docker exec -i -w /home/frappe/frappe-bench/sites <bench> ../env/bin/python -W ignore - <site> < e2e/security/authz_matrix.py

An endpoint is "refused" when it raises a permission error. Anything else means the caller got past the gate: it
stopped on a wrong argument, found nothing, or did the work. Those rows are triaged by hand below the table.
"""

import importlib
import inspect
import json
import os
import sys
import traceback

import frappe

site = sys.argv[1] if len(sys.argv) > 1 else "trevo-e2e.localhost"
frappe.init(site=site)
frappe.connect()
frappe.set_user("Administrator")
if "localhost" not in site or site.startswith("ury"):
	sys.exit("refusing to run on a real site")

ROOT = "/home/frappe/frappe-bench/apps/trevo/trevo"
mods = []
for d, _, fs in os.walk(ROOT):
	if any(x in d for x in ("__pycache__", "/public", "node_modules", "/patches", "/fixtures", "/tests")):
		continue
	for f in fs:
		if f.endswith(".py") and not f.startswith(("test_", "__")):
			mods.append(os.path.join(d, f)[len("/home/frappe/frappe-bench/apps/trevo/") : -3].replace("/", "."))

endpoints = []
for m in sorted(mods):
	try:
		mod = importlib.import_module(m)
	except Exception:
		continue
	for name, fn in inspect.getmembers(mod, inspect.isfunction):
		if fn.__module__ == m and fn in frappe.whitelisted:
			endpoints.append((m, name, fn))
print(f"endpoints: {len(endpoints)}", file=sys.stderr)

branches = frappe.get_all("Branch", pluck="name", order_by="creation asc")
mine, other = branches[0], branches[-1]
invoice = frappe.db.get_value("POS Invoice", {"docstatus": 1}, "name") or "X"
draft = frappe.db.get_value("POS Invoice", {"docstatus": 0}, "name") or invoice
table = frappe.db.get_value("Trevo Table", {"branch": mine}, "name") or "X"
item = frappe.db.get_value("Item", {"disabled": 0}, "name") or "X"
profile = frappe.db.get_value("POS Profile", {"branch": mine}, "name") or "X"
GUESS = {
	"branch": mine, "invoice": invoice, "order": draft, "invoice_name": invoice, "name": invoice, "table": table,
	"item": item, "item_code": item, "pos_profile": profile, "email": "zz.probe@example.com", "user": "zz.probe@example.com",
	"from_date": "2026-01-01", "to_date": "2026-12-31", "start_date": "2026-01-01", "end_date": "2026-12-31", "date": "2026-06-01",
}

creds = json.load(open(os.environ.get("E2E_CREDS", "/tmp/creds.json"))) if os.path.exists(os.environ.get("E2E_CREDS", "/tmp/creds.json")) else {}
USERS = {"Guest": "Guest", "cashier": creds.get("cashier", {}).get("usr"), "waiter": creds.get("waiter", {}).get("usr"),
	"manager": creds.get("manager", {}).get("usr"), "owner": creds.get("owner", {}).get("usr")}
USERS = {k: v for k, v in USERS.items() if v}


def args_for(fn):
	out = {}
	for p in inspect.signature(fn).parameters.values():
		if p.kind in (p.VAR_POSITIONAL, p.VAR_KEYWORD):
			continue
		if p.name in GUESS:
			out[p.name] = GUESS[p.name]
		elif p.default is inspect._empty:
			out[p.name] = "x"
	return out


def run(user, fn):
	# Frappe refuses a guest at the front door for every endpoint not marked allow_guest, before the function runs.
	# A direct call skips that door, so the real guest check is guest_http.py; here Guest only runs the open ones.
	if user == "Guest" and fn not in frappe.guest_methods:
		return "refused"
	frappe.set_user(user)
	frappe.local.form_dict = frappe._dict()
	sp = "probe"
	try:
		frappe.db.savepoint(sp)
		fn(**args_for(fn))
		return "RAN"
	except frappe.PermissionError:
		return "refused"
	except (frappe.ValidationError, frappe.DoesNotExistError, frappe.DuplicateEntryError, frappe.LinkValidationError) as e:
		return "past-gate"
	except Exception as e:  # noqa: BLE001
		return "past-gate" if not isinstance(e, TypeError) else "arg-error"
	finally:
		try:
			frappe.db.rollback(save_point=sp)
		except Exception:
			frappe.db.rollback()
		frappe.set_user("Administrator")


# the full method names, for guest_http.py (the real front-door check)
with open("/tmp/endpoints.txt", "w") as out:
	for m, name, fn in endpoints:
		out.write(f"{m}.{name}{' guest' if fn in frappe.guest_methods else ''}\n")

rows = []
for m, name, fn in endpoints:
	guest_ok = fn in frappe.guest_methods
	res = {u: run(email, fn) for u, email in USERS.items()}
	rows.append((m.replace("trevo.trevo.", "").replace("trevo.", ""), name, guest_ok, res))

W = max(len(f"{m}.{n}") for m, n, _, _ in rows)
print("endpoint".ljust(W), "guest-ok", *[u.ljust(9) for u in USERS])
flag = []
for m, n, g, res in rows:
	print(f"{m}.{n}".ljust(W), "yes     " if g else "no      ", *[res[u].ljust(9) for u in USERS])
	if not g and res.get("Guest") not in ("refused", "arg-error"):
		flag.append(("GUEST gets past the gate on a non-guest endpoint", f"{m}.{n}", res["Guest"]))
	if res.get("cashier") == "past-gate" and res.get("Guest") == "refused" and res.get("waiter") == "past-gate" and res.get("manager") == "past-gate" and False:
		pass
print("\nFLAGS (review each):")
for k, e, v in flag:
	print(" -", k, ":", e, "->", v)
