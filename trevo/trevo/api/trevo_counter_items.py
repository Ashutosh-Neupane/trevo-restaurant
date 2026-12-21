"""Dishes that do not need the kitchen: cakes, pastries, bottled drinks, anything served from the counter.

A kitchen ticket is made per kitchen (Trevo Production Unit) from the item groups that kitchen cooks.
A dish whose group is in no kitchen gets no ticket. To make that a choice and not a mistake:

* Item Group.custom_no_kitchen marks a group as "served from the counter". Such dishes skip the
  kitchen quietly. A dish in a group that is in neither a kitchen nor a counter group still shows
  the old orange note ("not in any production"), because that is usually a forgotten setting.
* The dish form has one switch, "This dish needs the kitchen". Behind it, this module picks the
  item group: the kitchen's group, or the shared "Counter Items" group.

Kitchen stations. A dish can also name its kitchen station (Item.custom_kitchen_station). Where a dish goes:

1. its own station, if that station is on (disable = 0) and belongs to the branch of the order;
2. else every kitchen of the branch that cooks the dish's item group (as before);
3. else nowhere ("counter" when the group is a counter group, "lost" when somebody forgot to set it up).

"Needs the kitchen" counts per branch: a branch with no kitchen on treats every dish as a counter dish.
"""

import frappe
from frappe import _

from trevo.trevo.api.trevo_sample import _dish_group

FIELD = "custom_no_kitchen"
STATION = "custom_kitchen_station"
COUNTER_GROUP = "Counter Items"
MANAGER_ROLES = {"Trevo Manager", "Trevo Admin", "System Manager", "Self Ordering Manager"}


def ensure_custom_fields():
	"""Item Group: the 'no kitchen' switch (after_migrate)."""
	from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

	create_custom_fields(
		{
			"Item Group": [
				{
					"fieldname": FIELD,
					"label": "Served from the counter (no kitchen ticket)",
					"fieldtype": "Check",
					"default": "0",
					"insert_after": "parent_item_group",
					"description": "Dishes in this group (cakes, bottled drinks) never go to a kitchen screen.",
				}
			],
			"Item": [
				{
					"fieldname": STATION,
					"label": "Kitchen station",
					"fieldtype": "Link",
					"options": "Trevo Production Unit",
					"insert_after": "item_group",
					"description": "Optional. The kitchen that cooks this dish. Empty: the kitchen that cooks its item group.",
				}
			],
		},
		update=True,
	)


def _check_manager():
	if frappe.session.user != "Administrator" and not (MANAGER_ROLES & set(frappe.get_roles())):
		frappe.throw(_("Only managers can change this."), frappe.PermissionError)


def _branch(branch):
	"""'All branches' is fine when the site has one restaurant; with several, the caller must pick."""
	if branch in (None, "", "all"):
		branches = frappe.get_all("Trevo Restaurant", pluck="branch", limit=2)
		if len(branches) == 1:
			return branches[0]
		frappe.throw(_("Pick a branch first."))
	return branch


def counter_groups():
	"""Every item group marked 'served from the counter'."""
	if not frappe.get_meta("Item Group").has_field(FIELD):
		return set()
	return set(frappe.get_all("Item Group", filters={FIELD: 1}, pluck="name"))


def needs_kitchen(item_group):
	return item_group not in counter_groups()


def _counter_group():
	"""The shared 'Counter Items' group, made on first use."""
	if not frappe.db.exists("Item Group", COUNTER_GROUP):
		frappe.get_doc(
			{"doctype": "Item Group", "item_group_name": COUNTER_GROUP, "parent_item_group": "All Item Groups", "is_group": 0, FIELD: 1}
		).insert(ignore_permissions=True)
	elif not frappe.db.get_value("Item Group", COUNTER_GROUP, FIELD):
		frappe.db.set_value("Item Group", COUNTER_GROUP, FIELD, 1)
	return COUNTER_GROUP


def group_for(branch, kitchen):
	"""The item group a new dish gets: the kitchen's group, or the counter group."""
	return _dish_group(branch) if kitchen else _counter_group()


@frappe.whitelist(methods=["POST"])
def get_dish_group(branch=None, kitchen=1):
	"""The item group for a new dish. kitchen=1: the branch's kitchen group. kitchen=0: Counter Items."""
	_check_manager()
	return group_for(_branch(branch), frappe.utils.cint(kitchen))


@frappe.whitelist(methods=["GET"])
def get_needs_kitchen(items):
	"""{item: 1 or 0} for the dish form. 0 means served from the counter."""
	_check_manager()
	items = frappe.parse_json(items) if isinstance(items, str) else items
	if not isinstance(items, list) or not all(isinstance(i, str) for i in items):
		frappe.throw(_("Send a list of dish codes."))
	counters = counter_groups()
	groups = dict(frappe.get_all("Item", filters={"name": ["in", items]}, fields=["name", "item_group"], as_list=True))
	stations = _stations_of(items)
	return {i: 0 if groups.get(i) in counters and not stations.get(i) else 1 for i in items}


@frappe.whitelist(methods=["GET"])
def get_dish_stations(items, branch=None):
	"""{item: station or ''} for the dish form: the kitchen station each dish was given, if any."""
	_check_manager()
	items = frappe.parse_json(items) if isinstance(items, str) else items
	if not isinstance(items, list) or not all(isinstance(i, str) for i in items):
		frappe.throw(_("Send a list of dish codes."))
	stations = _stations_of(items)
	return {i: stations.get(i) or "" for i in items}


@frappe.whitelist(methods=["GET"])
def get_kitchen_stations(branch=None):
	"""The kitchens (stations) a dish can be sent to, for the dish form: [{name, branch, on}]."""
	_check_manager()
	filters = {} if branch in (None, "", "all") else {"branch": branch}
	rows = frappe.get_all("Trevo Production Unit", filters=filters, fields=["name", "branch", "disable"], order_by="creation")
	return [{"name": r.name, "branch": r.branch, "on": 0 if r.disable else 1} for r in rows]


@frappe.whitelist(methods=["POST"])
def set_kitchen_station(item, station=None, branch=None):
	"""Send a dish (and its size variants) to a kitchen station. Empty station: back to the kitchen of its item group."""
	_check_manager()
	if not frappe.db.exists("Item", item):
		frappe.throw(_("Dish {0} was not found.").format(item))
	if not frappe.get_meta("Item").has_field(STATION):
		ensure_custom_fields()
	station = (station or "").strip() or None
	if station:
		unit = frappe.db.get_value("Trevo Production Unit", station, ["name", "branch"], as_dict=True)
		if not unit:
			frappe.throw(_("That kitchen does not exist."))
		if branch not in (None, "", "all") and unit.branch and unit.branch != branch:
			frappe.throw(_("That kitchen belongs to another branch."))
	frappe.db.set_value("Item", item, STATION, station)
	for variant in set(frappe.get_all("Trevo Menu Item", filters={"custom_variant_of": item}, pluck="item")):
		frappe.db.set_value("Item", variant, STATION, station)
	return station or ""


@frappe.whitelist(methods=["POST"])
def set_kitchen_on(unit, on=1):
	"""Switch a kitchen on or off. Off: no kitchen tickets are made for it and the branch works like a counter cafe
	(POS hides the Kitchen link); the kitchen, its printers and item groups are kept, so On brings it back as it was."""
	_check_manager()
	if not frappe.db.exists("Trevo Production Unit", unit):
		frappe.throw(_("That kitchen does not exist."))
	frappe.db.set_value("Trevo Production Unit", unit, "disable", 0 if frappe.utils.cint(on) else 1)
	return {"unit": unit, "on": 1 if frappe.utils.cint(on) else 0}


@frappe.whitelist(methods=["POST"])
def set_needs_kitchen(item, kitchen, branch=None):
	"""Move a dish (and its size variants) to the kitchen group or the counter group."""
	_check_manager()
	if not frappe.db.exists("Item", item):
		frappe.throw(_("Dish {0} was not found.").format(item))
	kitchen = frappe.utils.cint(kitchen)
	branch = _branch(branch)
	current = frappe.db.get_value("Item", item, "item_group")
	if not kitchen and _stations_of([item]).get(item):
		set_kitchen_station(item, None)  # a counter dish has no station
	if kitchen and (current in _kitchen_groups(branch) or _station_is_on(branch, _stations_of([item]).get(item))):
		return current  # already reaches a kitchen
	if not kitchen and current in counter_groups():
		return current  # already a counter group
	group = group_for(branch, kitchen)
	frappe.db.set_value("Item", item, "item_group", group)
	# the size variants are marked on their menu rows (Trevo Menu Item.custom_variant_of), not on the Item
	for variant in set(frappe.get_all("Trevo Menu Item", filters={"custom_variant_of": item}, pluck="item")):
		frappe.db.set_value("Item", variant, "item_group", group)
	return group


def _kitchen_groups(branch):
	units = frappe.get_all("Trevo Production Unit", filters={"branch": branch, "disable": 0}, pluck="name")
	return set(frappe.get_all("Trevo Production Item Groups", filters={"parent": ["in", units or [""]]}, pluck="item_group"))


@frappe.whitelist(methods=["POST"])
def map_group_to_kitchen(unit, item_group):
	"""Fix for dishes that go nowhere: the kitchen now also cooks this whole item group."""
	_check_manager()
	if not frappe.db.exists("Trevo Production Unit", unit):
		frappe.throw(_("That kitchen does not exist."))
	if not frappe.db.exists("Item Group", item_group):
		frappe.throw(_("That item group does not exist."))
	doc = frappe.get_doc("Trevo Production Unit", unit)
	if item_group not in [r.item_group for r in doc.item_groups]:
		doc.append("item_groups", {"item_group": item_group})
		doc.save()
	return {"unit": unit, "item_group": item_group}


@frappe.whitelist(methods=["POST"])
def send_dishes_to_kitchen(items, station):
	"""Fix for dishes that go nowhere: only these dishes go to this kitchen station."""
	_check_manager()
	items = frappe.parse_json(items) if isinstance(items, str) else items
	if not isinstance(items, list) or not items or not all(isinstance(i, str) for i in items) or not station:
		frappe.throw(_("Pick the dishes and a kitchen."))
	branch = frappe.db.get_value("Trevo Production Unit", station, "branch")
	for item in items:
		set_kitchen_station(item, station, branch)
	return {"station": station, "dishes": len(items)}


def _station_is_on(branch, station):
	return bool(station) and bool(
		frappe.db.exists("Trevo Production Unit", {"name": station, "branch": branch, "disable": 0})
	)


def _stations_of(items):
	"""{item: station} for the dishes that were given one."""
	if not items or not frappe.get_meta("Item").has_field(STATION):
		return {}
	rows = frappe.get_all("Item", filters={"name": ["in", list(items)], STATION: ["is", "set"]}, fields=["name", STATION], as_list=True)
	return dict(rows)


def where_dishes_go(branch, codes):
	"""(routes, has_kitchen). routes = {item_code: {"kind", "units"}}.

	kind: "station" (the dish's own station), "group" (the kitchens that cook its item group),
	"counter" (served from the counter, or the branch has no kitchen on), "lost" (needs the kitchen, reaches none).
	units are the Trevo Production Units that get the dish, in the order the kitchens are listed.
	"""
	codes = list(dict.fromkeys(codes))
	units = [
		u.name
		for u in frappe.get_all("Trevo Production Unit", filters={"branch": branch, "disable": 0}, fields=["name"])
	]
	if not units:
		# "Needs the kitchen" is per branch: with no kitchen on, every dish is a counter dish.
		return {c: {"kind": "counter", "units": []} for c in codes}, False
	groups_of = {
		u: set(
			frappe.get_all(
				"Trevo Production Item Groups", filters={"parent": u, "parenttype": "Trevo Production Unit"}, pluck="item_group"
			)
		)
		for u in units
	}
	counters = counter_groups()
	group_of = dict(frappe.get_all("Item", filters={"name": ["in", codes or [""]]}, fields=["name", "item_group"], as_list=True))
	stations = _stations_of(codes)
	routes = {}
	for code in codes:
		own = stations.get(code)
		group = group_of.get(code)
		mapped = [u for u in units if group in groups_of[u]]
		if own in units:
			routes[code] = {"kind": "station", "units": [own]}
		elif mapped:
			routes[code] = {"kind": "group", "units": mapped}
		elif group in counters:
			routes[code] = {"kind": "counter", "units": []}
		else:
			routes[code] = {"kind": "lost", "units": []}
	return routes, True


def _menu_dishes(branch):
	"""{item: item_name} of the dishes on this branch's menus that are switched on."""
	menus = frappe.get_all("Trevo Menu", or_filters=[["branch", "=", branch], ["branch", "is", "not set"]], pluck="name")
	if not menus:
		return {}
	rows = frappe.get_all(
		"Trevo Menu Item", filters={"disabled": 0, "parent": ["in", menus]}, fields=["item", "item_name"], order_by="idx"
	)
	return {r.item: r.item_name or r.item for r in rows if r.item}


def unrouted_dishes(branch):
	"""Dishes on the menu that need the kitchen but reach no kitchen of this branch (none: a branch with no kitchen is a counter)."""
	return [d["item"] for d in unrouted_details(branch)]


def unrouted_details(branch):
	dishes = _menu_dishes(branch)
	routes, has_kitchen = where_dishes_go(branch, list(dishes))
	if not has_kitchen:
		return []
	groups = dict(frappe.get_all("Item", filters={"name": ["in", list(dishes) or [""]]}, fields=["name", "item_group"], as_list=True))
	return [
		{"item": i, "item_name": dishes[i], "item_group": groups.get(i)}
		for i in sorted(dishes)
		if routes[i]["kind"] == "lost"
	]


@frappe.whitelist(methods=["GET"])
def get_kitchen_overview(branch=None):
	"""For Settings > Kitchens & printers: where each kitchen's dishes come from, and the dishes that go nowhere.

	{units: {unit: {station: [dish], group: [dish]}}, lost: [{item, item_name, item_group}]}"""
	_check_manager()
	branches = (
		frappe.get_all("Trevo Restaurant", pluck="branch", order_by="creation") if branch in (None, "", "all") else [branch]
	)
	units, lost = {}, []
	for b in branches:
		dishes = _menu_dishes(b)
		routes, has_kitchen = where_dishes_go(b, list(dishes))
		if not has_kitchen:
			continue
		for item, route in routes.items():
			if route["kind"] in ("station", "group"):
				for u in route["units"]:
					units.setdefault(u, {"station": [], "group": []})[route["kind"]].append({"item": item, "item_name": dishes[item]})
		lost += [{**d, "branch": b} for d in unrouted_details(b)]
	return {"units": units, "lost": lost}
