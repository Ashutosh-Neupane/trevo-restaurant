import frappe


DISCOUNT_FIELD = "custom_discounts_given"


def ensure_custom_fields():
	"""after_migrate. Where the discount of a merged day's bills is kept on the Sales Invoice."""
	from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

	create_custom_fields(
		{
			"Sales Invoice": [
				{
					"fieldname": DISCOUNT_FIELD,
					"label": "Discounts Given (Restaurant Bills)",
					"fieldtype": "Currency",
					"insert_after": "discount_amount",
					"read_only": 1,
					"no_copy": 1,
					"description": "The discounts guests were given on the bills this invoice covers. The income and VAT above are already after the discount.",
				}
			]
		},
		update=True,
	)


def note_discounts_given(doc):
	"""ERPNext's merge of the day's bills sets the invoice discount to 0 and spreads it into the item prices, so
	the ledger only shows the price after the discount. Keep the total of what was given away on the invoice
	itself, read from the bills. Nothing about income or VAT changes."""
	if not doc.meta.has_field(DISCOUNT_FIELD):
		return
	bills = {r.get("pos_invoice") for r in doc.get("items") or [] if r.get("pos_invoice")}
	if bills:
		given = frappe.db.sql("SELECT COALESCE(SUM(discount_amount), 0) FROM `tabPOS Invoice` WHERE name IN %s", (tuple(bills),))[0][0]
	else:
		given = doc.get("discount_amount") or 0
	doc.set(DISCOUNT_FIELD, given)


def keep_the_posted_net_rate(doc):
	"""A bill posted from the POS carries each dish at its net rate (ERPNext's merge sets rate = net rate, price list
	rate = 0). A dish sold under an offer also brings the offer's margin type ("Percentage"); the Sales Invoice then
	works the rate out again from the price list, and the tax invoice printed "2 x 140 = 223.01" (the amount stayed
	right, the rate did not): on submit ERPNext "removes" the offer still named on the row (the invoice ignores pricing
	rules) by going back to the price list rate. The offer is already in the net rate, so the row forgets it here."""
	for row in doc.get("items") or []:
		if row.get("pos_invoice") and (row.get("margin_type") or row.get("pricing_rules")):
			row.pricing_rules = ""
			row.margin_type = ""
			row.margin_rate_or_amount = 0
			row.rate_with_margin = 0
			row.discount_percentage = 0
			row.discount_amount = 0


def before_insert(doc, method):
    sales_invoice_naming(doc, method)
    keep_the_posted_net_rate(doc)

def on_update(doc,method):
    aggregator_unpaid(doc,method)
    
def sales_invoice_naming(doc, method):
    if not doc.is_pos:
        return
    
    if not doc.pos_profile:
        return
    
    pos_profile = frappe.db.get_value(
        "POS Profile", 
        doc.pos_profile, 
        ["restaurant_prefix", "restaurant"], 
        as_dict=True
    )

    if not pos_profile:
        frappe.throw(f"POS Profile '{doc.pos_profile}' does not exist. Please select a valid POS Profile.")
    
    restaurant = pos_profile.get("restaurant")

    if pos_profile.get("restaurant_prefix") == 1 and restaurant:
        if doc.order_type == "Aggregators":
            
            # Get the aggregator series prefix
            aggregator_series_prefix = frappe.db.get_value(
                "Trevo Restaurant", 
                restaurant, 
                "aggregator_series_prefix"
            )
            
            if aggregator_series_prefix: 
                doc.naming_series = "SINV-" +  aggregator_series_prefix
                
            else: 
                # Fallback to invoice_series_prefix if aggregator_series_prefix is not available            
                doc.naming_series = "SINV-" + frappe.db.get_value("Trevo Restaurant", restaurant, "invoice_series_prefix")
                      
        else:
            # Use invoice_series_prefix for non-aggregator orders
            doc.naming_series = "SINV-" + frappe.db.get_value(
                "Trevo Restaurant", restaurant, "invoice_series_prefix"
            )
            
            
def aggregator_unpaid(doc,method):
    if doc.order_type == "Aggregators" and frappe.db.get_value("Branch", doc.branch , "custom_make_unpaid") == 1 :
        doc.is_pos = 0
        
        
def remove_tax(doc,method):
    
    if doc.order_type == "Aggregators" and frappe.db.get_value("Branch", doc.branch , "custom_no_taxes") == 1 :

        doc.taxes_and_charges = None
        
        doc.taxes.clear()
       # Manually adjust totals
        # doc.total_taxes_and_charges = 0
        # doc.grand_total = doc.base_grand_total = doc.net_total
        # doc.outstanding_amount = doc.grand_total - doc.paid_amount
        # doc.run_method("validate")

        



def keep_a_payment_row(doc, method=None):
	"""before_validate. ERPNext's merge of a POS bill drops Rs 0 payment rows, then refuses a POS Sales Invoice
	with no payment row at all. That is a bill the guest paid nothing on now (pay later) or paid wholly with
	points. Keep one Rs 0 row of the till's default way to pay, as on the POS bill; what is owed stays the
	invoice's outstanding amount."""
	note_discounts_given(doc)
	if not (doc.is_pos and doc.get("is_consolidated")) or doc.get("payments") or not doc.pos_profile:
		return
	mode = frappe.db.get_value("POS Payment Method", {"parent": doc.pos_profile, "default": 1}, "mode_of_payment") or frappe.db.get_value(
		"POS Payment Method", {"parent": doc.pos_profile}, "mode_of_payment"
	)
	if mode:
		doc.append("payments", {"mode_of_payment": mode, "amount": 0, "base_amount": 0, "default": 1})
