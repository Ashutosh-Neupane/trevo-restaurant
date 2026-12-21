"""The front door, over real HTTP: every whitelisted endpoint of the trevo app, called with no login.
Anything not marked allow_guest must answer 403 (or 401). Run on a throwaway copy:

  python3 e2e/security/guest_http.py http://trevo-e2e.localhost:8050 endpoints.txt
endpoints.txt = one "module.function" per line (made by authz_matrix.py, see its output)."""

import json
import sys
import urllib.error
import urllib.request

base, path = sys.argv[1], sys.argv[2]
open_ones = set(l.split()[0] for l in open(path.replace(".txt", "_guest.txt")) if l.strip()) if False else set()


def call(method, verb):
	url = f"{base}/api/method/{method}"
	req = urllib.request.Request(url, data=(b"{}" if verb == "POST" else None), method=verb, headers={"Content-Type": "application/json"})
	try:
		with urllib.request.urlopen(req, timeout=20) as r:
			return r.status
	except urllib.error.HTTPError as e:
		return e.code
	except Exception as e:  # noqa: BLE001
		return f"ERR {type(e).__name__}"


bad = []
for line in open(path):
	method, _, guest = line.strip().partition(" ")
	if not method:
		continue
	status = call(method, "POST")
	allowed = guest == "guest"
	verdict = "ok" if (status in (401, 403) and not allowed) or allowed else "OPEN"
	if verdict == "OPEN":
		bad.append((method, status))
	print(f"{status!s:>5}  {'guest-allowed' if allowed else 'login-needed':13}  {method}  {verdict if verdict != 'ok' else ''}")
print("\nNON-GUEST endpoints that answered a guest:", len(bad))
for m, st in bad:
	print("  ", m, st)
