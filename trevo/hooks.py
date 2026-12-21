from . import __version__ as app_version

app_name = "trevo"
app_title = "Trevo Restaurant"
app_publisher = "Tridz Technologies Pvt. Ltd"
app_description = "A Complete Restaurant Order Taking Software"
app_email = "info@tridz.com"
app_license = "MIT"
app_logo_url = "/assets/trevo/brand/icon-192.png"
app_icon_title = "Trevo"
required_apps = ["erpnext"]
# Includes in <head>
# ------------------
add_to_apps_screen = [
  {
    "name": "trevo",
    "logo": "/assets/trevo/brand/icon-512.png",
    "title": "Trevo Restaurant",
    "route": "/trevo",
    "has_permission": "trevo.permission.check_app_permission"
  }
]
# include js, css files in header of desk.html
# app_include_css = "/assets/trevo/css/trevo.css"
app_include_js = [
    "/assets/trevo/js/setup_redirect.js",
    "/assets/trevo/js/quick_entry.js",
]

# include js, css files in header of web template
# web_include_css = "/assets/trevo/css/trevo.css"
# web_include_js = "/assets/trevo/js/trevo.js"
web_include_css = ["/assets/trevo/css/trevo-web.css"]

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "trevo/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"POS Invoive" : "public/js/pos_print.js"}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Splash Image in Website Settings
website_context = {"splash_image": "/assets/trevo/brand/icon-512.png"}

website_route_rules = [
    # Kitchen Display is part of the React POS bundle; /mosaic is the old address, kept for existing tablets.
    {"from_route": "/kitchen", "to_route": "pos"},
    {"from_route": "/kitchen/<path:app_path>", "to_route": "pos"},
    {"from_route": "/mosaic", "to_route": "pos"},
    {"from_route": "/mosaic/<path:app_path>", "to_route": "pos"},
    {"from_route": "/trevo/<path:app_path>", "to_route": "trevo"},
    {"from_route": "/setup-wizard", "to_route": "trevo"},
    {"from_route": "/order/<path:app_path>", "to_route": "order"},
    {"from_route": "/pos/<path:app_path>", "to_route": "pos"},
]

setup_wizard_requires = [
    "assets/erpnext/js/setup_wizard.js",
    "assets/trevo/js/setup_wizard.js",
]


# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "trevo.utils.jinja_methods",
# 	"filters": "trevo.utils.jinja_filters"
# }

# Installation
# ------------

# before_install = "trevo.install.before_install"
after_install = "trevo.install.after_install"

# Uninstallation
# ------------

before_uninstall = "trevo.uninstall.uninstall"
# after_uninstall = "trevo.uninstall.before_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "trevo.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

after_request = ["trevo.trevo.api.trevo_security.add_security_headers"]

permission_query_conditions = {
	"User": "trevo.trevo.api.trevo_security.user_query",
}

has_permission = {
	"User": "trevo.trevo.api.trevo_security.user_permission",
}

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# 	"ToDo": "custom_app.overrides.CustomToDo"
# }

extend_doctype_class = {
    "POS Closing Entry": "trevo.trevo.api.trevo_closing.TrevoPOSClosingEntry",
    "POS Invoice": "trevo.trevo.api.trevo_business_day.TrevoPOSInvoice",
}

# Document Events
# ---------------
# Hook on document methods and events

doc_events = {
    # a branch manager or accountant sees the books of their own branch only (User Permissions kept by trevo_books_access)
    "Branch": {"on_update": "trevo.trevo.api.trevo_books_access.on_branch_update"},
    "User": {"on_update": "trevo.trevo.api.trevo_books_access.on_user_update"},
    # the compliance app keeps its own seller PAN; an empty company PAN is filled from it (trevo_pan)
    "CBMS Setting": {"on_update": "trevo.trevo.api.trevo_pan.fill_company_pan"},
    "POS Invoice": {
        "before_insert": "trevo.trevo.hooks.trevo_pos_invoice.before_insert",
        "before_validate": "trevo.trevo.api.trevo_offers.stamp_offer_clock",
        "validate": [
            "trevo.trevo.api.trevo_refunds.reject_unapproved_return",
            "trevo.trevo.hooks.trevo_pos_invoice.validate",
        ],
        "after_insert":"trevo.trevo.api.trevo_kot_order_number.set_order_number",
        "before_submit": [
            "trevo.trevo.hooks.trevo_pos_invoice.before_submit",
            "trevo.trevo.api.trevo_fonepay.validate_pos_invoice",
            "trevo.trevo.api.trevo_workflow.check_served_before_payment",
            "trevo.trevo.api.trevo_payments.check_non_cash_not_over_bill",
        ],
        "on_submit": [
            "trevo.trevo.hooks.trevo_pos_invoice.on_submit",
            "trevo.trevo.api.trevo_invoicing.on_pos_invoice_submit",
            "trevo.trevo.api.trevo_stock.on_pos_invoice_submit",
        ],
        "on_update": "trevo.trevo.hooks.trevo_pos_invoice.on_update",
        "on_cancel": [
            "trevo.trevo.hooks.trevo_pos_invoice.on_trash",
            "trevo.trevo.api.trevo_stock.on_pos_invoice_cancel",
            "trevo.trevo.api.trevo_fonepay.on_cancel_pos_invoice",
        ],
        "on_trash": "trevo.trevo.hooks.trevo_pos_invoice.on_trash",
    },
    "POS Profile": {
        "validate": "trevo.trevo.hooks.trevo_pos_profile.validate",
        "on_update": "trevo.trevo.api.trevo_books_access.on_profile_update",
    },
    "Sales Invoice": {
        "before_insert": "trevo.trevo.hooks.trevo_sales_invoice.before_insert",
        "before_validate": "trevo.trevo.hooks.trevo_sales_invoice.keep_a_payment_row",
        "on_update":"trevo.trevo.hooks.trevo_sales_invoice.on_update",
        },
    "Item": {"validate": "trevo.trevo.hooks.trevo_item.validate"},
    "POS Opening Entry": {
        "validate":"trevo.trevo.hooks.trevo_pos_opening_entry.set_cashier_room",
        "before_save": "trevo.trevo.hooks.trevo_pos_opening_entry.before_save",
        "before_insert":"trevo.trevo.api.trevo_kot_order_number.set_last_invoice_in_pos_open",
        },
    "POS Closing Entry": {
        "before_save": "trevo.trevo.hooks.trevo_pos_closing_entry.before_save",
        "validate": "trevo.trevo.hooks.trevo_pos_closing_entry.validate",
        "on_submit": "trevo.trevo.hooks.trevo_pos_closing_entry.on_submit",
        "on_cancel": "trevo.trevo.hooks.trevo_pos_closing_entry.on_cancel",
    },
    "Trevo Menu Course": {
		"validate": "trevo.trevo.api.trevo_menu_course_validation.validate_priority",
	}    
}

after_migrate = [
    "trevo.trevo.api.trevo_refunds.ensure_custom_fields",
    "trevo.trevo.api.trevo_order_requests.ensure_custom_fields",
    "trevo.trevo.api.trevo_offers.ensure_custom_fields",
    "trevo.trevo.hooks.trevo_sales_invoice.ensure_custom_fields",
    "trevo.trevo.api.trevo_counter_items.ensure_custom_fields",
    "trevo.trevo.api.trevo_pan.fill_company_pan",
    "trevo.trevo.api.trevo_books_access.ensure_custom_fields",
    "trevo.trevo.api.trevo_books_access.sync_all",
    "trevo.trevo.api.trevo_kitchen_flow.ensure_workflow",
]

# Scheduled Tasks
# ---------------

scheduler_events = {
    "hourly": ["trevo.trevo.api.trevo_stock.retry_pending"],
    "daily": [
        "trevo.trevo.doctype.trevo_fonepay_log.trevo_fonepay_log.delete_old_logs",
        "trevo.trevo.api.trevo_kitchen_flow.delete_old_workflow_actions",
    ],
    "cron":{
		"*/10 * * * *":[
			"trevo.trevo.api.trevo_fonepay.recheck_unfinished"
		],
		"* * * * *":[
			"trevo.trevo.api.trevo_kot_validation.kotValidationThread",
			"trevo.trevo.api.reservation_scheduler.process_reservation_no_shows"
		]
	}
# 	"all": [
# 		"trevo.tasks.all"
# 	],
# 	"daily": [
# 		"trevo.tasks.daily"
# 	],
# 	"hourly": [
# 		"trevo.tasks.hourly"
# 	],
# 	"weekly": [
# 		"trevo.tasks.weekly"
# 	],
# 	"monthly": [
# 		"trevo.tasks.monthly"
# 	],
}

# Testing
# -------

# before_tests = "trevo.install.before_tests"

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {}
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "trevo.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

on_session_creation = [
    "trevo.trevo.controllers.setup_redirect.on_session_creation"
]

# Request Events
# ----------------
# before_request cannot issue a real HTTP redirect for Desk page GETs.
# website_path_resolver runs inside PathResolver, which handles frappe.Redirect.
website_path_resolver = [
    "trevo.trevo.controllers.setup_redirect.website_path_resolver"
]
# after_request = ["trevo.utils.after_request"]

website_redirects = [
    {
        "source": "/setup-wizard",
        "target": "/trevo/setup-wizard/0",
        "redirect_http_status": 302,
    },
    # The old Vue waiter app (/urypos) is gone; its links and home-screen icons land in the React POS.
    {"source": r"/urypos(/.*)?", "target": "/pos/pos"},
    # The app used to live at /ury: old bookmarks, printed QR codes and home-screen icons keep working.
    {"source": r"/ury(/.*)?", "target": r"/trevo\1"},
]

extend_bootinfo = [
    "trevo.trevo.controllers.setup_redirect.extend_bootinfo"
]

# Job Events
# ----------
# before_job = ["trevo.utils.before_job"]
# after_job = ["trevo.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"trevo.auth.validate"
# ]

fixtures = [
    {
        "doctype": "Custom Field",
        "filters": [
            [
                "name",
                "in",
                {
                    "Customer-mobile_number",
                    "POS Invoice-mobile_number",
                    "POS Invoice-order_info",
                    "POS Invoice-order_type",
                    "POS Invoice-waiter",
                    "POS Invoice-column_break_rwbwf",
                    "POS Invoice-no_of_pax",
                    "POS Invoice-cashier",
                    "POS Invoice-invoice_printed",
                    "POS Invoice-invoice_created",
                    "POS Invoice-custom_aggregator_id",
                    "POS Invoice-restaurant_info",
                    "POS Invoice-restaurant",
                    "POS Invoice-branch",
                    "POS Invoice-print",
                    "POS Invoice-restaurant_table",
                    "POS Invoice-custom_merged_tables",
                    "POS Invoice-custom_restaurant_room",
                    "POS Invoice-column_break_gd1mq",
                    "POS Invoice-arrived_time",
                    "POS Invoice-total_spend_time",
                    "POS Invoice-section_break_hllcp",
                    "POS Invoice-cancel_reason",
                    "POS Invoice Item-comment",
                    "POS Invoice Item-custom_course",
                    "POS Invoice-custom_merged_total",
                    "POS Invoice-custom_merged_pos_invoice_details",
                    "POS Invoice-custom_merged_pos_invoice",
                    "POS Invoice-custom_bill_merge_details_section",
                    "Sales Invoice-mobile_number",
                    "Sales Invoice-order_info",
                    "Sales Invoice-order_type",
                    "Sales Invoice-waiter",
                    "Sales Invoice-column_break_bc56k",
                    "Sales Invoice-no_of_pax",
                    "Sales Invoice-cashier",
                    "Sales Invoice-restaurant_info",
                    "Sales Invoice-restaurant",
                    "Sales Invoice-branch",
                    "Sales Invoice-restaurant_table",
                    "Sales Invoice-custom_restaurant_room",
                    "Sales Invoice-column_break_hnrk9",
                    "Sales Invoice-arrived_time",
                    "Sales Invoice-total_spend_time",
                    "Sales Invoice-custom_aggregator_id",
                    "Sales Invoice Item-custom_course",
                    "POS Profile-restaurant_info",
                    "POS Profile-restaurant",
                    "POS Profile-column_break_c10ag",
                    "POS Profile-branch",
                    "POS Profile-printer_info",
                    "POS Profile-printer_settings",
                    "POS Profile-qz_print",
                    "POS Profile-qz_host",
                    "POS Profile-section_break_tjhrm",
                    "POS Profile-transfer_role_permissions",
                    "POS Profile-role_allowed_for_billing",
                    "POS Profile-column_break_bvzw2",
                    "POS Profile-role_restricted_for_table_order",
                    "POS Profile-view_all_status",
                    "POS Profile-remove_items",
                    "POS Profile-restaurant_prefix",
                    "POS Profile-show_image",
                    "POS Profile-custom_daily_pos_close",
                    "POS Profile-custom_checklist_items",
                    "POS Profile-paid_limit",
                    "POS Profile-table_attention_time",
                    "POS Opening Entry-restaurant_info",
                    "POS Opening Entry-restaurant",
                    "POS Opening Entry-column_break_e3dky",
                    "POS Opening Entry-branch",
                    "POS Opening Entry-custom_room",
                    "Branch-user",
                    "Branch-custom_aggregator_settings",
                    "Branch-custom_aggregators",
                    "Branch-custom_make_unpaid",
                    "Branch-custom_no_taxes",
                    "Branch-custom_reservation_settings_section",
                    "Branch-custom_enable_reservation",
                    "Branch-custom_buffer_time",
                    "Branch-custom_grace_period",
                    "Branch-custom_avg_table_time_last_day",
                    "Branch-custom_avg_table_time_last_week",
                    "Price List-restaurant_menu",
                    "POS Profile-custom_enable_discount",
                    "POS Invoice-custom_comments",
                    "POS Profile-custom_multiple_cashier_configuration",
                    "POS Profile-custom_enable_multiple_cashier",
                    "POS Profile User-custom_main_cashier",
                    "POS Opening Entry-custom_rooms",
                    "POS Opening Entry-custom_sub_pos_close_entry",
                    "POS Closing Entry Detail-custom_closing_amount",
                    "POS Profile-custom_edit_order_type",
                    "Printer Settings-kot_print_format_",
                    "Printer Settings-kot",
                    "POS Profile-kot_naming_series",
                    "POS Profile-custom_kot_settings",
                    "POS Profile-custom_kot_alert",
                    "POS Profile-custom_kot_alert_sound",
                    "POS Profile-custom_kot_warning_time",
                    "POS Profile-custom_cl",
                    "POS Profile-custom_notify_kot_delay",
                    "POS Profile-custom_recipients",
                    "Trevo Printer Settings-custom_block_takeaway_kot",
                    "Trevo Printer Settings-custom_waiter_print",
                    "Trevo Printer Settings-custom_waiter_print_format",
                    "POS Opening Entry-custom_trevo_last_invoice",
                    "POS Opening Entry-custom_trevo_last_aggregator_invoice",
                    "POS Profile-custom_reset_order_number_daily",
                    "POS Invoice-custom_trevo_order_number",
                    "Trevo Menu Course-custom_serving_priority",
                    "Trevo Menu Course-custom_indicate_in_kds",
                    "POS Profile-custom_enable_kot_reprint",
                    "POS Profile-custom_parcel_order_printer",
                    "POS Profile-custom_column_break_wwq3q",
                    "POS Profile-custom_table_order_printer",
                    "POS Profile-custom_reprint_kot_format",
                    "Employee-payment_amount",
                    "Employee-payment_type"
                },
            ]
        ],
    },
    {
        "dt": "Property Setter",
        "filters": [
            [
                "name",
                "in",
                {
                    "POS Closing Entry Detail-closing_amount-label"
                }
            ]
        ],
    },
    {"dt": "Role", "filters": [["role_name", "like", "Trevo %"]]},
    {"doctype": "Role", "filters": [["role_name", "in", ["Self Ordering Manager"]]]},
    "Client Script",
]
