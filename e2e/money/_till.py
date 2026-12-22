"""Shared by the money scripts: make sure there is a till session opened TODAY (a copy of the real site often carries an
old one, and the server rightly refuses orders on an outdated till). Closes the old one the way the Close screen does."""
import datetime, json, time, urllib.parse


def fresh_till(call, rest, profile, company):
	st, till = call("trevo.trevo.api.trevo_closing.get_till_session", verb="GET")
	if st == 200 and till and till.get("name"):
		opened = rest(f"POS Opening Entry/{till['name']}")
		if str(opened.get("posting_date"))[:10] == datetime.date.today().isoformat():
			return till["name"]
		st, summ = call("trevo.trevo.api.trevo_closing.get_closing_summary", {"pos_opening_entry": till["name"]}, verb="GET")
		counted = {p["mode_of_payment"]: p["expected_amount"] for p in summ["payments"]}
		st, res = call("trevo.trevo.api.trevo_closing.close_session", {"pos_opening_entry": till["name"], "counted": json.dumps(counted), "bills": summ["bills"]})
		for _ in range(60):
			if not isinstance(res, dict) or res.get("status") != "Queued":
				break
			time.sleep(3)
			st, res = call("trevo.trevo.api.trevo_closing.get_closing_status", {"name": res["name"]}, verb="GET")
	st, res = call("trevo.trevo_pos.api.create_pos_opening_entry", {"pos_profile": profile, "company": company, "balance_details": [{"mode_of_payment": "Cash", "opening_amount": 500}]})
	st, till = call("trevo.trevo.api.trevo_closing.get_till_session", verb="GET")
	return till["name"]
