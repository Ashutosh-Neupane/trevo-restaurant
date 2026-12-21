import type { MenuItemRecord } from './MenuItemViews';

export interface TrevoMenuRecord {
  name: string;
  menu_name: string;
}

export interface MenuDocument {
  name: string;
  items?: MenuItemRecord[];
}

export interface VariantRow {
  key: string;
  label: string;
  rate: string;
  item?: string;
  /** '' = same as the dish. */
  food_type: string;
  /** "More" options open for this row. */
  open?: boolean;
}

export interface DishVariantRecord {
  item: string;
  label: string;
  rate: number;
  disabled: number;
  food_type: string;
}

/** Variant rows (Chicken Momo) are edited inside their dish, so the list shows only the dish with a count. */
export function foldVariants(rows: MenuItemRecord[]): MenuItemRecord[] {
  const counts: Record<string, number> = {};
  for (const r of rows) if (r.custom_variant_of && !r.disabled) counts[r.custom_variant_of] = (counts[r.custom_variant_of] || 0) + 1;
  return rows.filter((r) => !r.custom_variant_of).map((r) => ({ ...r, variant_count: counts[r.item] || 0 }));
}

export const newVariantRow = (label = '', rate = '', food_type = ''): VariantRow => ({ key: Math.random().toString(36).slice(2), label, rate, food_type });

/** Item fields the dish form reads (custom_* fields come from trevo.trevo.api.trevo_menu). */
export interface DishItem {
  custom_ingredient_type?: string | null;
  name: string;
  item_name: string;
  standard_rate?: number;
  custom_course?: string;
  image?: string;
  custom_food_type?: string;
  custom_prep_time?: number;
  custom_guest_description?: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const FOOD_TYPES = ['Veg', 'Non-Veg', 'Egg'] as const;

export interface MenuItemRow {
  id: string;
  item: string;
  item_name: string;
  price: number | '';
}

export type DrawerMode = 'none' | 'add-item' | 'edit-item' | 'add-menu' | 'add-course' | 'courses';

/** The fields of the add / edit dish form. */
export const emptyNewItem = () => ({
  item_name: '',
  rate: '',
  course: '',
  image: '',
  image_name: '',
  new_course_name: '',
  is_adding_new_course: false,
  target_menu: '',
  special_dish: false,
  disabled: false,
  food_type: '',
  prep_time: '',
  description: '',
  /** false: cakes, bottles and other counter items. null: not known yet (still loading), so a save leaves it as it is. */
  needs_kitchen: true as boolean | null,
  /** The kitchen station that cooks this dish. '' = the kitchen of its item group. null: not known yet (still loading), so a save leaves it as it is. */
  kitchen_station: '' as string | null,
});

export type NewItemForm = ReturnType<typeof emptyNewItem>;

export const emptyNewMenu = () => ({
  menu_name: '',
  branch: '',
  price_list: '',
});

export type NewMenuForm = ReturnType<typeof emptyNewMenu>;

export const NO_FOOD_TYPE = 'none';

/** Dishes whose name matches the search and that belong to the chosen course ('all' = every course). */
export const filterDishes = (items: MenuItemRecord[], search: string, course: string) =>
  items.filter((item) => {
    const matchesSearch = (item.item_name || item.item || '').toLowerCase().includes(search.toLowerCase());
    return matchesSearch && (course === 'all' || item.course === course);
  });

/** Courses in the order dishes appear on the menu, then any course without dishes yet. */
export const courseCategories = (items: MenuItemRecord[], courses: { name: string }[]) =>
  Array.from(new Set([...(items.map((i) => i.course).filter(Boolean) as string[]), ...courses.map((c) => c.name)]));

export const drawerTitleFor = (mode: DrawerMode): string =>
  ({
    'add-item': 'Add Menu Item',
    'edit-item': 'Edit Menu Item',
    'add-menu': 'Add New Menu',
    'add-course': 'Add New Course',
    courses: 'Courses',
    none: '',
  })[mode];
