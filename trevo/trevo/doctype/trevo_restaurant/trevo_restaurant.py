# Copyright (c) 2023, Tridz Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import re

import frappe
from frappe import _
from frappe.model.document import Document

PREFIX = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{0,14}$")


class TrevoRestaurant(Document):
	def validate(self):
		self.check_series()

	def check_series(self):
		"""Each branch counts its own bills: a bill prefix is used by one branch only (a new or changed one is checked,
		so a site that already shares one is not blocked until someone edits it)."""
		fields = ("invoice_series_prefix", "aggregator_series_prefix")
		for field in fields:
			value = (self.get(field) or "").strip()
			self.set(field, value)
			if not value or not (self.is_new() or self.has_value_changed(field)):
				continue
			if not PREFIX.match(value):
				frappe.throw(_("A bill prefix may have letters, numbers and dashes only (for example CL-)."))
			for other in fields:
				used = frappe.db.get_value(
					"Trevo Restaurant", {other: value, "name": ("!=", self.name)}, "name"
				)
				if used or (other != field and (self.get(other) or "").strip() == value):
					frappe.throw(
						_("The prefix {0} is already used by {1}. Each branch needs its own, so the numbers do not mix.").format(
							value, used or self.name
						)
					)
