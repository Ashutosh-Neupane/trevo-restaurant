import { call } from '@trevo/core';
import type { FrappeResponse } from '@trevo/core';

const API = 'trevo.trevo.api.trevo_counter_items';

export interface RoutedDish {
  item: string;
  item_name: string;
}

export interface LostDish extends RoutedDish {
  item_group: string | null;
  branch?: string;
}

export interface KitchenOverview {
  /** per kitchen: dishes it gets by their own station, and dishes it gets by their item group */
  units: Record<string, { station: RoutedDish[]; group: RoutedDish[] }>;
  /** dishes that need the kitchen but go nowhere */
  lost: LostDish[];
}

export async function loadKitchenOverview(branch: string): Promise<KitchenOverview> {
  const r = await call.get<FrappeResponse<KitchenOverview>>(`${API}.get_kitchen_overview`, { branch });
  return r.message || { units: {}, lost: [] };
}

/** The kitchen now also cooks this whole item group. */
export async function mapGroupToKitchen(unit: string, itemGroup: string): Promise<void> {
  await call.post(`${API}.map_group_to_kitchen`, { unit, item_group: itemGroup });
}

/** Only these dishes go to this kitchen. */
export async function sendDishesToKitchen(items: string[], station: string): Promise<void> {
  await call.post(`${API}.send_dishes_to_kitchen`, { items: JSON.stringify(items), station });
}
