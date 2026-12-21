"""Who may read whose User record. A cashier, captain or cook needs their own record and nothing more: other people's
email, last login time and last IP address are not theirs to see. Managers and owners keep the standard rights
(they manage staff). The POS picks a captain through trevo_staff.list_captains, which returns names only."""

import frappe

FLOOR_ROLES = {"Trevo Cashier", "Trevo Captain", "Trevo Kitchen"}
PRIVILEGED_ROLES = {"System Manager", "Trevo Admin", "Trevo Manager"}


def floor_only(user=None):
	user = user or frappe.session.user
	if user in ("Administrator", "Guest"):
		return False
	roles = set(frappe.get_roles(user))
	return bool(roles & FLOOR_ROLES) and not (roles & PRIVILEGED_ROLES)


def user_query(user=None):
	"""permission_query_conditions for User: a list shows a floor person only themselves."""
	user = user or frappe.session.user
	if not floor_only(user):
		return ""
	return f"`tabUser`.`name` = {frappe.db.escape(user)}"


def user_permission(doc, ptype=None, user=None, **kwargs):
	"""has_permission for User: opening someone else's record is refused for a floor person."""
	user = user or frappe.session.user
	if ptype in (None, "read", "select", "print", "email", "export", "report") and floor_only(user) and doc.name != user:
		return False
	return None


def add_security_headers(response=None, request=None, **kwargs):
	"""after_request: browser protections on every answer (a header already set by the web server is kept).
	No Content-Security-Policy here on purpose: Frappe's own pages use inline scripts and a wrong policy breaks sign-in."""
	if response is None:
		return
	headers = {
		"X-Content-Type-Options": "nosniff",  # a browser must not guess a file's type
		"X-Frame-Options": "SAMEORIGIN",  # the app cannot be shown inside another site's page (click-jacking)
		"Referrer-Policy": "strict-origin-when-cross-origin",
		"Permissions-Policy": "geolocation=(), microphone=(), payment=()",
	}
	secure = request is not None and (request.scheme == "https" or request.headers.get("X-Forwarded-Proto") == "https")
	if secure:
		headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"  # https only, for a year
	for key, value in headers.items():
		if key not in response.headers:
			response.headers[key] = value
