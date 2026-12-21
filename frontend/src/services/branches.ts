import { call } from '@trevo/core';
import type { FrappeResponse } from '@trevo/core';
import {
  createEmptyRestaurantForm,
  type BranchData,
  type BranchForm,
  type RestaurantData,
  type RestaurantForm,
  type TaxOfficeForm,
} from '../components/branches/branchTypes';
import type { AddBranchValues } from '../components/branches/AddBranchForm';

const DETAILS_API = 'trevo.trevo.api.trevo_restaurant_details';
const BRANCH_API = 'trevo.trevo.api.trevo_branches';

interface BillDetails {
  address: string;
  pan: string;
  series?: { kot_prefix: string; own_tax_series: number; shared?: boolean };
  tax_office?: { environment: string; user_name: string; has_password: boolean; auto_sync: number } | null;
}

interface BranchFallbackRecord {
  id?: string;
  name?: string;
  branch?: string;
  address?: string;
}

/** Branches with the name of their default menu; falls back to the setup list if Branch cannot be read. */
export async function loadBranchList(): Promise<BranchData[]> {
  let list: BranchData[] = [];
  try {
    const res = await call<FrappeResponse<BranchData[]>>('frappe.client.get_list', {
      doctype: 'Branch',
      fields: ['name', 'branch', 'custom_no_taxes'],
      limit_page_length: 100,
    });
    list = res.message || [];
  } catch (e) {
    console.error('Failed to load branch list', e);
    try {
      const fallbackRes = await call<FrappeResponse<BranchFallbackRecord[]>>('trevo.trevo.api.minimal.business_setup.get_branches');
      list = (fallbackRes.message || []).flatMap((branch) => {
        const name = branch.id || branch.name;
        return name ? [{ name, branch: branch.name || branch.branch, address: branch.address || '' }] : [];
      });
    } catch (fallbackErr) {
      console.error('Fallback fetch branches failed', fallbackErr);
    }
  }

  if (list.length === 0) return list;
  try {
    const restRes = await call<FrappeResponse<Array<{ branch?: string; active_menu?: string }>>>('frappe.client.get_list', {
      doctype: 'Trevo Restaurant',
      fields: ['branch', 'active_menu'],
      limit_page_length: 100,
    });
    const menuMap: Record<string, string> = {};
    (restRes.message || []).forEach((restaurant) => {
      if (restaurant.branch && restaurant.active_menu) menuMap[restaurant.branch] = restaurant.active_menu;
    });
    return list.map((b) => ({ ...b, default_menu: menuMap[b.name] || (b.branch ? menuMap[b.branch] : '') || '' }));
  } catch (err) {
    console.error('Failed to map default menu names', err);
    return list;
  }
}

export interface BranchDetails {
  branch: BranchData;
  branchForm: BranchForm;
  restaurant: RestaurantData | null;
  restaurantForm: RestaurantForm;
}

function taxOfficeToSave(t: TaxOfficeForm) {
  return { environment: t.environment, user_name: t.user_name, password: t.password, auto_sync: t.auto_sync };
}

export async function loadBranchDetails(branchName: string): Promise<BranchDetails> {
  const branchRes = await call<FrappeResponse<BranchData>>('frappe.client.get', { doctype: 'Branch', name: branchName });
  const branch = branchRes.message;
  // Address and PAN live on ERPNext records; a branch without a restaurant has neither yet.
  const details = await call<FrappeResponse<BillDetails>>(`${DETAILS_API}.get_details`, { branch: branchName })
    .then((r) => r.message)
    .catch(() => ({ address: '', pan: '', tax_office: null }) as BillDetails);
  branch.address = details.address;
  const branchForm: BranchForm = {
    branch_name: branch.branch_name || branch.name || '',
    address: branch.address || '',
    custom_no_taxes: branch.custom_no_taxes || 0,
    custom_enable_reservation: branch.custom_enable_reservation ? 1 : 0,
    custom_buffer_time: branch.custom_buffer_time ?? '',
    custom_grace_period: branch.custom_grace_period ?? '',
    custom_avg_table_time_last_day: branch.custom_avg_table_time_last_day ?? '',
    custom_avg_table_time_last_week: branch.custom_avg_table_time_last_week ?? '',
  };

  try {
    const restaurantList = await call<FrappeResponse<RestaurantData[]>>('frappe.client.get_list', {
      doctype: 'Trevo Restaurant',
      filters: [['branch', '=', branchName]],
      fields: ['name', 'company', 'invoice_series_prefix', 'aggregator_series_prefix',
        'address', 'active_menu', 'default_room', 'room_wise_menu',
        'order_type_wise_menu', 'menu_for_room', 'order_type_menu', 'default_tax_template'],
      limit: 1,
    });
    const found = restaurantList.message || [];
    if (found.length === 0) return { branch, branchForm, restaurant: null, restaurantForm: createEmptyRestaurantForm() };
    // The list has no child tables, so read the full record.
    const restaurantRes = await call<FrappeResponse<RestaurantData>>('frappe.client.get', { doctype: 'Trevo Restaurant', name: found[0].name });
    const restaurant = restaurantRes.message;
    restaurant.tax_id = details.pan;
    restaurant.kot_prefix = details.series?.kot_prefix || '';
    restaurant.own_tax_series = details.series?.own_tax_series || 0;
    restaurant.tax_office = details.tax_office || null;
    return {
      branch,
      branchForm,
      restaurant,
      restaurantForm: {
        invoice_series_prefix: restaurant.invoice_series_prefix || '',
        aggregator_series_prefix: restaurant.aggregator_series_prefix || '',
        tax_id: restaurant.tax_id || '',
        kot_prefix: details.series?.kot_prefix || '',
        own_tax_series: details.series?.own_tax_series || 0,
        series_shared: !!details.series?.shared,
        active_menu: restaurant.active_menu || '',
        default_room: restaurant.default_room || '',
        room_wise_menu: restaurant.room_wise_menu || 0,
        order_type_wise_menu: restaurant.order_type_wise_menu || 0,
        menu_for_room: restaurant.menu_for_room || [],
        order_type_menu: restaurant.order_type_menu || [],
        default_tax_template: restaurant.default_tax_template || '',
        tax_office: details.tax_office ? { ...details.tax_office, password: '' } : null,
      },
    };
  } catch {
    return { branch, branchForm, restaurant: null, restaurantForm: createEmptyRestaurantForm() };
  }
}

/** Makes the whole branch in one step (books, stock room, tables, menu, counter) on the server. */
export async function createBranch(values: AddBranchValues): Promise<boolean> {
  await call.post(`${BRANCH_API}.add_branch`, {
    branch_name: values.branchName,
    tables: Number(values.tables) || 0,
    invoice_prefix: values.invoicePrefix,
    address: values.address,
  });
  return true;
}

const numberOrZero = (value: number | string | null | undefined): number =>
  value != null && value !== '' ? Number(value) : 0;

interface Snapshot {
  [key: string]: unknown;
}

type MenuRow = { room?: string; trevo_room?: string; menu?: string; trevo_menu?: string; order_type?: string };

const roomMenus = (rows: MenuRow[] | undefined) =>
  (rows || []).map((row) => ({
    room: row.room || row.trevo_room || '',
    trevo_room: row.room || row.trevo_room || '',
    menu: row.menu || row.trevo_menu || '',
    trevo_menu: row.menu || row.trevo_menu || '',
  }));

const orderTypeMenus = (rows: MenuRow[] | undefined) =>
  (rows || []).map((row) => ({
    order_type: row.order_type || '',
    menu: row.menu || row.trevo_menu || '',
    trevo_menu: row.menu || row.trevo_menu || '',
  }));

const taxOfficeSnapshot = (t: TaxOfficeForm | null | undefined) =>
  t ? { environment: t.environment || '', user_name: (t.user_name || '').trim(), password: t.password ? 'changed' : '', auto_sync: t.auto_sync ? 1 : 0 } : null;

/** What is saved right now, in the same shape as `formSnapshot`, to see if anything changed. */
export function savedSnapshot(selected: BranchData, branch: BranchData | null, restaurant: RestaurantData | null): Snapshot {
  return {
    branch_name: (selected.branch_name || selected.name || '').trim(),
    address: (branch?.address || '').trim(),
    custom_no_taxes: branch?.custom_no_taxes ? 1 : 0,
    custom_enable_reservation: branch?.custom_enable_reservation ? 1 : 0,
    custom_buffer_time: numberOrZero(branch?.custom_buffer_time),
    custom_grace_period: numberOrZero(branch?.custom_grace_period),
    custom_avg_table_time_last_day: numberOrZero(branch?.custom_avg_table_time_last_day),
    custom_avg_table_time_last_week: numberOrZero(branch?.custom_avg_table_time_last_week),
    invoice_series_prefix: (restaurant?.invoice_series_prefix || '').trim(),
    aggregator_series_prefix: (restaurant?.aggregator_series_prefix || '').trim(),
    tax_id: (restaurant?.tax_id || '').trim(),
    kot_prefix: (restaurant?.kot_prefix || '').trim(),
    own_tax_series: restaurant?.own_tax_series ? 1 : 0,
    tax_office: taxOfficeSnapshot(restaurant?.tax_office ? { ...restaurant.tax_office, password: '' } : null),
    active_menu: restaurant?.active_menu || '',
    default_room: restaurant?.default_room || '',
    room_wise_menu: restaurant?.room_wise_menu ? 1 : 0,
    menu_for_room: roomMenus(restaurant?.menu_for_room),
    order_type_wise_menu: restaurant?.order_type_wise_menu ? 1 : 0,
    order_type_menu: orderTypeMenus(restaurant?.order_type_menu),
    default_tax_template: (restaurant?.default_tax_template || '').trim(),
  };
}

/** What the forms hold right now. The two average table times are read-only, so they come from the saved branch. */
export function formSnapshot(branchForm: BranchForm, restaurantForm: RestaurantForm, branch: BranchData | null): Snapshot {
  return {
    branch_name: (branchForm.branch_name || '').trim(),
    address: (branchForm.address || '').trim(),
    custom_no_taxes: branchForm.custom_no_taxes ? 1 : 0,
    custom_enable_reservation: branchForm.custom_enable_reservation ? 1 : 0,
    custom_buffer_time: numberOrZero(branchForm.custom_buffer_time),
    custom_grace_period: numberOrZero(branchForm.custom_grace_period),
    custom_avg_table_time_last_day: numberOrZero(branch?.custom_avg_table_time_last_day),
    custom_avg_table_time_last_week: numberOrZero(branch?.custom_avg_table_time_last_week),
    invoice_series_prefix: (restaurantForm.invoice_series_prefix || '').trim(),
    aggregator_series_prefix: (restaurantForm.aggregator_series_prefix || '').trim(),
    tax_id: (restaurantForm.tax_id || '').trim(),
    kot_prefix: (restaurantForm.kot_prefix || '').trim(),
    own_tax_series: restaurantForm.own_tax_series ? 1 : 0,
    tax_office: taxOfficeSnapshot(restaurantForm.tax_office),
    active_menu: restaurantForm.active_menu || '',
    default_room: restaurantForm.default_room || '',
    room_wise_menu: restaurantForm.room_wise_menu ? 1 : 0,
    menu_for_room: roomMenus(restaurantForm.menu_for_room),
    order_type_wise_menu: restaurantForm.order_type_wise_menu ? 1 : 0,
    order_type_menu: orderTypeMenus(restaurantForm.order_type_menu),
    default_tax_template: (restaurantForm.default_tax_template || '').trim(),
  };
}

/** Renames the branch if needed and saves branch + restaurant. Returns the (possibly new) branch name. */
export async function saveBranch(
  selected: BranchData,
  branchForm: BranchForm,
  restaurantForm: RestaurantForm,
  restaurant: RestaurantData | null,
): Promise<string> {
  let branchName = selected.name;
  if (branchForm.branch_name && branchForm.branch_name.trim() !== selected.name) {
    const newName = branchForm.branch_name.trim();
    await call('frappe.client.rename_doc', { doctype: 'Branch', old_name: selected.name, new_name: newName });
    branchName = newName;
  }

  await call('frappe.client.set_value', {
    doctype: 'Branch',
    name: branchName,
    fieldname: {
      branch: branchForm.branch_name,
      custom_no_taxes: branchForm.custom_no_taxes ? 1 : 0,
      custom_enable_reservation: branchForm.custom_enable_reservation ? 1 : 0,
      custom_buffer_time: numberOrZero(branchForm.custom_buffer_time),
      custom_grace_period: numberOrZero(branchForm.custom_grace_period),
    },
  });

  if (restaurant) {
    const updatedDoc = {
      ...restaurant,
      name: restaurant.name,
      branch: branchForm.branch_name.trim(),
      invoice_series_prefix: restaurantForm.invoice_series_prefix,
      aggregator_series_prefix: restaurantForm.aggregator_series_prefix,
      active_menu: restaurantForm.active_menu,
      default_room: restaurantForm.default_room,
      room_wise_menu: restaurantForm.room_wise_menu,
      order_type_wise_menu: restaurantForm.order_type_wise_menu,
      menu_for_room: restaurantForm.menu_for_room || restaurant.menu_for_room || [],
      order_type_menu: restaurantForm.order_type_menu || restaurant.order_type_menu || [],
      default_tax_template: restaurantForm.default_tax_template,
    };
    delete updatedDoc.tax_id;
    delete updatedDoc.kot_prefix;
    delete updatedDoc.own_tax_series;
    delete updatedDoc.tax_office;
    await call('frappe.client.save', { doc: updatedDoc });
    // After the restaurant save: this also updates the restaurant record.
    await call.post(`${DETAILS_API}.save_details`, {
      branch: branchName,
      address: branchForm.address,
      pan: restaurantForm.tax_id,
      series: JSON.stringify({ kot_prefix: restaurantForm.kot_prefix, own_tax_series: restaurantForm.own_tax_series }),
      ...(restaurantForm.tax_office ? { tax_office: JSON.stringify(taxOfficeToSave(restaurantForm.tax_office)) } : {}),
    });
  }
  return branchName;
}

/** Give every branch its own delivery-app and kitchen-ticket numbers (the oldest keeps its own). */
export async function giveOwnNumbers(): Promise<number> {
  const res = await call.post<FrappeResponse<{ changed: unknown[] }>>(`${BRANCH_API}.give_own_numbers`, {});
  return res.message?.changed?.length ?? 0;
}
