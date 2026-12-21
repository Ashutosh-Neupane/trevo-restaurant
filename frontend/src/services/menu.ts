import { call } from '@trevo/core';
import type { FrappeResponse } from '@trevo/core';
import { dashboardService } from './dashboard';
import type { MenuItemRecord } from '../components/menu/MenuItemViews';
import {
  foldVariants,
  isRecord,
  newVariantRow,
  type DishItem,
  type DishVariantRecord,
  type MenuDocument,
  type MenuItemRow,
  type NewItemForm,
  type NewMenuForm,
  type TrevoMenuRecord,
  type VariantRow,
} from '../components/menu/menuTypes';

const VARIANTS_API = 'trevo.trevo.api.trevo_variants';
const COUNTER_API = 'trevo.trevo.api.trevo_counter_items';

/** The item group a new dish gets: the kitchen's group, or the counter group for cakes and bottles. */
export async function getDishGroup(branch: string, kitchen: boolean): Promise<string> {
  const r = await call.post<FrappeResponse<string>>(`${COUNTER_API}.get_dish_group`, { branch, kitchen: kitchen ? 1 : 0 });
  return r.message;
}

/** Which of these dishes need the kitchen (false = served from the counter). */
export async function loadNeedsKitchen(items: string[]): Promise<Record<string, number>> {
  const r = await call.get<FrappeResponse<Record<string, number>>>(`${COUNTER_API}.get_needs_kitchen`, { items: JSON.stringify(items) });
  return r.message;
}

async function setNeedsKitchen(item: string, kitchen: boolean, branch: string): Promise<void> {
  await call.post(`${COUNTER_API}.set_needs_kitchen`, { item, kitchen: kitchen ? 1 : 0, branch });
}

export type KitchenStation = { name: string; branch?: string | null; on: number };

/** The kitchen stations a dish can be sent to (a branch's, or all of them). */
export async function loadKitchenStations(branch: string): Promise<KitchenStation[]> {
  const r = await call.get<FrappeResponse<KitchenStation[]>>(`${COUNTER_API}.get_kitchen_stations`, { branch });
  return r.message || [];
}

/** The station each of these dishes was given ('' = none, goes by item group). */
export async function loadDishStations(items: string[]): Promise<Record<string, string>> {
  const r = await call.get<FrappeResponse<Record<string, string>>>(`${COUNTER_API}.get_dish_stations`, { items: JSON.stringify(items) });
  return r.message;
}

async function setKitchenStation(item: string, station: string, branch: string): Promise<void> {
  await call.post(`${COUNTER_API}.set_kitchen_station`, { item, station, branch });
}

export type CourseRecord = { name: string; icon?: string | null };

// ---------- reading

export async function loadMenusAndCourses(branch: string): Promise<{ menus: TrevoMenuRecord[]; courses: CourseRecord[] }> {
  const [menus, courses] = await Promise.all([
    dashboardService.getModuleRecords<TrevoMenuRecord>('Trevo Menu', branch),
    dashboardService.getModuleRecords<CourseRecord>('Trevo Menu Course', branch),
  ]);
  return { menus, courses: courses || [] };
}

export async function loadCourses(branch: string): Promise<CourseRecord[]> {
  return (await dashboardService.getModuleRecords<CourseRecord>('Trevo Menu Course', branch)) || [];
}

export async function loadBranchOptions(branch: string): Promise<{ name: string; title?: string }[]> {
  return (await dashboardService.getModuleRecords<{ name: string; title?: string }>('Branch', branch)) || [];
}

/** Every dish item (kitchen ingredients are items too, but never dishes). */
export async function loadDishItems(): Promise<DishItem[]> {
  const items = await dashboardService.getModuleRecords<DishItem>('Item', 'all');
  return (items || []).filter((i) => !i.custom_ingredient_type);
}

/** Dishes of one menu, or of every menu for 'all'. Variants are folded into their dish. */
export async function loadMenuItems(menuName: string, menus: TrevoMenuRecord[]): Promise<MenuItemRecord[]> {
  if (menuName === 'all') {
    const docs = await Promise.all(
      menus.map((m) =>
        call<FrappeResponse<MenuDocument>>('frappe.client.get', { doctype: 'Trevo Menu', name: m.name })
          .then((res) => res.message.items || [])
          .catch(() => []),
      ),
    );
    return foldVariants(docs.flat());
  }
  const res = await call<FrappeResponse<MenuDocument>>('frappe.client.get', { doctype: 'Trevo Menu', name: menuName });
  return foldVariants(res.message.items || []);
}

export async function loadDishVariants(menu: string, dish: string): Promise<VariantRow[]> {
  const r = await call.get<FrappeResponse<DishVariantRecord[]>>(`${VARIANTS_API}.get_dish_variants`, { menu, dish });
  return r.message.filter((v) => !v.disabled).map((v) => ({ ...newVariantRow(v.label, String(v.rate), v.food_type || ''), item: v.item }));
}

async function saveVariants(menu: string, dish: string, rows: VariantRow[]): Promise<void> {
  await call.post(`${VARIANTS_API}.save_dish_variants`, {
    menu,
    dish,
    variants: JSON.stringify(
      rows.filter((v) => v.label.trim()).map((v) => ({ label: v.label.trim(), rate: parseFloat(v.rate) || 0, item: v.item, food_type: v.food_type })),
    ),
  });
}

// ---------- photo upload

const isFileUrl = (value: unknown): value is string => typeof value === 'string' && (value.startsWith('/') || value.startsWith('http'));

function extractFileUrl(res: unknown): string | null {
  for (const candidate of [res, isRecord(res) ? res.message : undefined]) {
    if (isFileUrl(candidate)) return candidate;
    if (!isRecord(candidate)) continue;
    for (const key of ['file_url', 'name'] as const) {
      if (isFileUrl(candidate[key])) return candidate[key] as string;
    }
  }
  return null;
}

/** Uploads a public image and returns its file URL. Tries a normal upload first, then a base64 upload. */
export async function uploadImageFile(file: File): Promise<string> {
  try {
    const formData = new FormData();
    formData.append('file', file, file.name);
    formData.append('filename', file.name);
    formData.append('file_name', file.name);
    formData.append('is_private', '0');
    const baseUrl = import.meta.env?.VITE_FRAPPE_BASE_URL || '';
    const response = await fetch(`${baseUrl}/api/method/upload_file`, {
      method: 'POST',
      body: formData,
      headers: { Accept: 'application/json', 'X-Frappe-CSRF-Token': window.csrf_token || '' },
      credentials: 'include',
    });
    if (response.ok) {
      const url = extractFileUrl(await response.json());
      if (url) return url;
    }
  } catch (err) {
    console.warn('multipart FormData upload failed, falling back to call("upload_file")', err);
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) resolve(result);
      else reject(new Error('Failed to read image data'));
    };
    reader.readAsDataURL(file);
  });
  const uploadRes = await call<FrappeResponse<unknown>>('upload_file', {
    file_name: file.name,
    filename: file.name,
    filedata: dataUrl.split(',')[1],
    is_private: 0,
  });
  const url = extractFileUrl(uploadRes);
  if (!url) throw new Error('Upload response did not contain a valid file URL');
  return url;
}

// ---------- writing

export async function createCourse(name: string, icon?: string): Promise<void> {
  await call('frappe.client.insert', { doc: { doctype: 'Trevo Menu Course', course: name, icon: icon || undefined } });
}

export async function setCourseIcon(course: string, icon: string): Promise<void> {
  await call('frappe.client.set_value', { doctype: 'Trevo Menu Course', name: course, fieldname: 'icon', value: icon });
}

/** What the dish form saves besides the menu row. */
const dishDetails = (form: NewItemForm) => ({
  custom_food_type: form.food_type || '',
  custom_prep_time: parseInt(form.prep_time, 10) || 0,
  custom_guest_description: form.description.trim(),
});

/** Changes the menu row and the Item of an existing dish. Returns false if the row is gone. */
export async function updateDish(editing: MenuItemRecord, form: NewItemForm, course: string, image: string, variantRows: VariantRow[], variantsDirty: boolean, branch: string): Promise<boolean> {
  const res = await call<FrappeResponse<MenuDocument>>('frappe.client.get', { doctype: 'Trevo Menu', name: form.target_menu });
  const menuDoc = res.message;
  const menuItems = menuDoc.items || [];
  const row = menuItems.find((r) => r.name === editing.name);
  if (!row) return false;
  menuDoc.items = menuItems;
  row.item_name = form.item_name;
  row.rate = parseFloat(form.rate);
  row.course = course;
  row.image = image || undefined;
  row.special_dish = form.special_dish ? 1 : 0;
  row.disabled = form.disabled ? 1 : 0;
  await call('frappe.client.save', { doc: menuDoc });

  if (editing.item) {
    try {
      await call('frappe.client.set_value', {
        doctype: 'Item',
        name: editing.item,
        fieldname: { image, custom_course: course, standard_rate: parseFloat(form.rate), ...dishDetails(form) },
      });
    } catch (err) {
      console.error('Failed to update Item doc image', err);
    }
    // station first: a dish with its own station is already "in a kitchen", so its item group is left alone
    if (form.needs_kitchen !== false && form.kitchen_station !== null) await setKitchenStation(editing.item, form.kitchen_station, branch);
    if (form.needs_kitchen !== null) await setNeedsKitchen(editing.item, form.needs_kitchen, branch);
    if (variantsDirty) await saveVariants(form.target_menu, editing.item, variantRows);
  }
  return true;
}

/** Creates the Item of a new dish and returns its code. */
export async function createDishItem(form: NewItemForm, course: string, image: string, branch: string): Promise<string> {
  const itemGroup = await getDishGroup(branch, form.needs_kitchen !== false);
  const res = await call<FrappeResponse<DishItem>>('frappe.client.insert', {
    doc: {
      doctype: 'Item',
      item_code: form.item_name,
      item_name: form.item_name,
      item_group: itemGroup,
      stock_uom: 'Nos',
      standard_rate: parseFloat(form.rate),
      is_sales_item: 1,
      is_stock_item: 0,
      custom_course: course,
      image: image || undefined,
      custom_kitchen_station: form.needs_kitchen !== false && form.kitchen_station ? form.kitchen_station : undefined,
      ...dishDetails(form),
    },
  });
  return res.message.name;
}

/** Adds a new dish to a menu (and its variants). */
export async function addDishToMenu(itemCode: string, form: NewItemForm, course: string, image: string, variantRows: VariantRow[], variantsDirty: boolean): Promise<void> {
  const res = await call<FrappeResponse<MenuDocument>>('frappe.client.get', { doctype: 'Trevo Menu', name: form.target_menu });
  const menuDoc = res.message;
  if (!menuDoc.items) menuDoc.items = [];
  menuDoc.items.push({
    item: itemCode,
    item_name: form.item_name,
    course,
    rate: parseFloat(form.rate),
    image: image || undefined,
    special_dish: form.special_dish ? 1 : 0,
    disabled: form.disabled ? 1 : 0,
  });
  await call('frappe.client.save', { doc: menuDoc });
  if (variantsDirty) await saveVariants(form.target_menu, itemCode, variantRows);
}

export async function createMenu(form: NewMenuForm, rows: MenuItemRow[], allItems: DishItem[]): Promise<void> {
  const items = rows.map((row) => {
    const matched = allItems.find((i) => i.name === row.item);
    return {
      item: row.item,
      item_name: row.item_name || (matched ? matched.item_name : ''),
      rate: typeof row.price === 'number' ? row.price : Number.parseFloat(row.price) || 0,
      course: matched?.custom_course || undefined,
    };
  });
  await call('frappe.client.insert', {
    doc: { doctype: 'Trevo Menu', name: form.menu_name, menu_name: form.menu_name, branch: form.branch, items },
  });
}

export interface BulkRow {
  name: string;
  course: string;
  price: number;
}

/** Runs `task` for every entry, at most `limit` at a time, keeping the result order. */
async function mapLimit<T, R>(entries: T[], limit: number, task: (entry: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(entries.length);
  let next = 0;
  const worker = async () => {
    while (next < entries.length) {
      const index = next++;
      results[index] = await task(entries[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, entries.length) }, worker));
  return results;
}

async function createBulkDish(row: BulkRow, itemGroup: string): Promise<DishItem> {
  const res = await call<FrappeResponse<DishItem>>('frappe.client.insert', {
    doc: {
      doctype: 'Item',
      item_code: row.name,
      item_name: row.name,
      item_group: itemGroup,
      stock_uom: 'Nos',
      standard_rate: row.price || 0,
      is_sales_item: 1,
      is_stock_item: 0,
      custom_course: row.course || undefined,
    },
  });
  return res.message;
}

/**
 * Turns rows of an uploaded sheet into menu rows. Dishes that do not exist yet are created, with their course.
 * Rows already in the form (or repeated in the sheet) are skipped.
 */
export async function resolveBulkRows(
  parsed: BulkRow[],
  allItems: DishItem[],
  existingRows: MenuItemRow[],
  courses: CourseRecord[],
  branch: string,
): Promise<{ rows: MenuItemRow[]; createdCount: number }> {
  const lower = (text: string) => text.toLowerCase();

  // 1. Decide what each sheet row is (cheap, no server calls): skipped, an existing dish, or a new one.
  const seen = new Set(existingRows.map((r) => lower(r.item_name)));
  const plan: { row: BulkRow; existing?: DishItem }[] = [];
  for (const row of parsed) {
    if (!row.name || seen.has(lower(row.name))) continue;
    seen.add(lower(row.name));
    const existing = allItems.find((i) => lower(i.name) === lower(row.name) || lower(i.item_name) === lower(row.name));
    plan.push({ row, existing });
  }

  // 2. Courses the new dishes need.
  const knownCourses = new Set(courses.map((c) => lower(c.name)));
  const newCourses = [...new Set(plan.filter((p) => !p.existing && p.row.course).map((p) => p.row.course))]
    .filter((course) => !knownCourses.has(lower(course)));
  await Promise.all(newCourses.map((course) => createCourse(course).catch((err) => console.error('Failed to create course', err))));

  // 3. New dishes, a few at a time. They go to the kitchen's item group so their tickets reach the kitchen screen.
  const kitchenGroup = plan.some((p) => !p.existing) ? await getDishGroup(branch, true) : '';
  const created = await mapLimit(plan, 4, async ({ row, existing }) => (existing ? existing : createBulkDish(row, kitchenGroup)));

  const rows = plan.map(({ row }, i): MenuItemRow => ({
    id: `row-${Math.random().toString(36).slice(2, 11)}`,
    item: created[i].name,
    item_name: created[i].item_name || created[i].name,
    price: row.price || '',
  }));
  return { rows, createdCount: plan.filter((p) => !p.existing).length };
}
