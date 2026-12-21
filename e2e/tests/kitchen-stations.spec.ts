import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Kitchen stations. The manager picks a station on a dish (Menu > dish > Kitchen station); an order with
 * a dish for each station makes one ticket per station, and each kitchen screen shows only its own dishes.
 * A dish that reaches no kitchen is named on Kitchens & printers and in the order result, and the sale is not blocked.
 * Runs after day.spec.ts (the POS session is open). Leaves the copy as it found it (the extra station is switched off, the dishes go back to their groups).
 */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const BRANCH = 'Nepal Street';
const BAR = 'E2E Bar Station';
const ORDER = 'trevo.trevo.doctype.trevo_order.trevo_order';
const COUNTER = 'trevo.trevo.api.trevo_counter_items';

type Dish = { item: string; rate: number; group: string };
const state: { kitchen?: string; dishes: Dish[]; invoices: string[]; ctx?: APIRequestContext; profile?: { name: string; cashier: string; owner: string } } = { dishes: [], invoices: [] };

async function call(ctx: APIRequestContext, method: string, data?: Record<string, unknown>, how: 'GET' | 'POST' = 'POST') {
  const url = `/api/method/${method}`;
  const res = how === 'GET' ? await ctx.get(url, { params: data as Record<string, string> }) : await ctx.post(url, { data: data ?? {} });
  const body = await res.text();
  if (!res.ok()) throw new Error(`${method} ${res.status()}: ${body.slice(0, 300)}`);
  return (JSON.parse(body) as { message: unknown }).message;
}

async function signIn(page: Page) {
  expect((await page.request.post('/api/method/login', { form: creds.manager })).ok(), 'manager login').toBeTruthy();
}

async function order(dishes: Dish[]) {
  const res = (await call(state.ctx!, `${ORDER}.sync_order`, {
    client_request_id: crypto.randomUUID(),
    items: dishes.map((d) => ({ item: d.item, item_name: d.item, rate: d.rate, qty: 1 })),
    no_of_pax: 2,
    pos_profile: state.profile!.name,
    order_type: 'Take Away',
    customer: '',
    cashier: state.profile!.cashier,
    owner: state.profile!.owner,
    mode_of_payment: 'Cash',
    last_invoice: null,
    invoice: null,
    waiter: creds.manager.usr,
  })) as { name?: string; kot_problem?: boolean; kot_unrouted?: string[] };
  if (!res?.name) throw new Error(`sync_order refused: ${JSON.stringify(res).slice(0, 200)}`);
  state.invoices.push(res.name);
  return res;
}

async function ticketsOf(invoice: string): Promise<Record<string, string[]>> {
  const res = await state.ctx!.get('/api/resource/Trevo KOT', {
    params: { filters: JSON.stringify([['invoice', '=', invoice]]), fields: JSON.stringify(['name', 'production']), limit_page_length: '20' },
  });
  const out: Record<string, string[]> = {};
  for (const k of ((await res.json()) as { data: { name: string; production: string }[] }).data) {
    const doc = ((await (await state.ctx!.get(`/api/resource/Trevo KOT/${encodeURIComponent(k.name)}`)).json()) as { data: { kot_items: { item: string }[] } }).data;
    out[k.production] = doc.kot_items.map((r) => r.item).sort();
  }
  return out;
}

test.describe.serial('kitchen stations', () => {
  test.setTimeout(120_000);

  test.beforeAll(async ({ browser }) => {
    const ctx = (await browser.newContext()).request;
    expect((await ctx.post('/api/method/login', { form: creds.manager })).ok(), 'manager login').toBeTruthy();
    state.ctx = ctx;
    const p = (await call(ctx, 'trevo.trevo_pos.api.getPosProfile', undefined, 'GET')) as Record<string, unknown>;
    state.profile = { name: String(p.pos_profile ?? ''), cashier: String(p.cashier ?? ''), owner: String(p.owner ?? '') };
    // the kitchen the sample restaurant already has, and a second station
    const units = (await call(ctx, `${COUNTER}.get_kitchen_stations`, { branch: BRANCH }, 'GET')) as { name: string; on: number }[];
    state.kitchen = units.find((u) => u.name !== BAR && u.on)!.name;
    if (!units.some((u) => u.name === BAR)) {
      await call(ctx, 'frappe.client.insert', { doc: { doctype: 'Trevo Production Unit', production: BAR, pos_profile: state.profile.name, branch: BRANCH } });
    } else {
      await call(ctx, 'frappe.client.set_value', { doctype: 'Trevo Production Unit', name: BAR, fieldname: 'disable', value: 0 });
    }
    // two dishes of the kitchen's own group
    const menu = (await call(ctx, 'frappe.client.get', { doctype: 'Trevo Menu', name: (await call(ctx, 'frappe.client.get_value', { doctype: 'Trevo Menu', filters: { branch: BRANCH }, fieldname: 'name' }) as { name: string }).name })) as { items: { item: string; rate: number; disabled: number }[] };
    const kitchenGroups = new Set(
      ((await call(ctx, 'frappe.client.get', { doctype: 'Trevo Production Unit', name: state.kitchen })) as { item_groups: { item_group: string }[] }).item_groups.map((g) => g.item_group),
    );
    for (const row of menu.items.filter((r) => !r.disabled && r.rate > 0)) {
      const group = ((await call(ctx, 'frappe.client.get_value', { doctype: 'Item', filters: { name: row.item }, fieldname: 'item_group' })) as { item_group: string }).item_group;
      if (kitchenGroups.has(group) && state.dishes.length < 2) state.dishes.push({ item: row.item, rate: row.rate, group });
    }
    expect(state.dishes.length, 'two dishes in the kitchen group').toBe(2);
    for (const d of state.dishes) await call(ctx, `${COUNTER}.set_kitchen_station`, { item: d.item, station: '', branch: BRANCH });
  });

  test.afterAll(async () => {
    if (!state.ctx) return;
    for (const inv of state.invoices) await call(state.ctx, `${ORDER}.cancel_order`, { invoice_id: inv, reason: 'Test clean-up' }).catch(() => undefined);
    for (const d of state.dishes) {
      await call(state.ctx, `${COUNTER}.set_kitchen_station`, { item: d.item, station: '', branch: BRANCH });
      await call(state.ctx, 'frappe.client.set_value', { doctype: 'Item', name: d.item, fieldname: 'item_group', value: d.group });
    }
    await call(state.ctx, 'frappe.client.set_value', { doctype: 'Trevo Production Unit', name: BAR, fieldname: 'disable', value: 1 });
  });

  test('1. the manager picks a station on a dish', async ({ page }) => {
    await signIn(page);
    await page.goto('/trevo/menu');
    const dish = state.dishes[1];
    await page.getByRole('button', { name: `Edit ${dish.item}` }).first().click();
    const field = page.getByLabel('Kitchen station');
    await expect(field).toBeVisible({ timeout: 15_000 });
    await expect(field).toBeEnabled({ timeout: 15_000 });
    await field.click();
    await page.getByRole('option', { name: new RegExp(BAR) }).or(page.getByText(BAR, { exact: false }).last()).first().click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await state.ctx!.get(`/api/resource/Item/${encodeURIComponent(dish.item)}`).then((r) => r.json()) as { data: { custom_kitchen_station?: string } }).data.custom_kitchen_station, { timeout: 15_000 }).toBe(BAR);
    // the dish form shows it again
    await page.reload();
    await page.getByRole('button', { name: `Edit ${dish.item}` }).first().click();
    await expect(page.getByLabel('Kitchen station')).toHaveValue(new RegExp(BAR), { timeout: 15_000 });
  });

  test('2. Kitchens & printers shows which dishes each station gets', async ({ page }) => {
    await signIn(page);
    await page.goto('/trevo/production-unit');
    const row = page.locator('tr', { hasText: BAR });
    await expect(row).toContainText(state.dishes[1].item, { timeout: 15_000 });
    await expect(row).toContainText('Sent here by name');
    await expect(page.getByText(/need the kitchen but go nowhere/)).toHaveCount(0);
  });

  test('3. an order with a dish for each station makes two tickets, and each kitchen screen shows its own', async ({ page }) => {
    const [first, second] = state.dishes;
    const result = await order([first, second]);
    expect(result.kot_problem, 'no kitchen error').toBeFalsy();
    expect(result.kot_unrouted, 'nothing goes nowhere').toBeFalsy();
    expect(await ticketsOf(result.name!)).toEqual({ [state.kitchen!]: [first.item], [BAR]: [second.item] });

    await signIn(page);
    await page.goto(`/kitchen/${encodeURIComponent(state.kitchen!)}`);
    await expect(page.locator('article').filter({ hasText: first.item }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('article').filter({ hasText: second.item })).toHaveCount(0);
    await page.goto(`/kitchen/${encodeURIComponent(BAR)}`);
    await expect(page.locator('article').filter({ hasText: second.item }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('article').filter({ hasText: first.item })).toHaveCount(0);
  });

  test('4. a dish that goes nowhere is named, and the sale still goes through', async ({ page }) => {
    const lost = state.dishes[0];
    await call(state.ctx!, 'frappe.client.set_value', { doctype: 'Item', name: lost.item, fieldname: 'item_group', value: 'All Item Groups' });

    const lines = ((await call(state.ctx!, 'trevo.trevo.api.trevo_readiness.get_readiness', { branch: BRANCH }, 'GET')) as { lines?: { id: string; status: string; detail: string }[] }).lines ?? [];
    const routing = lines.find((l) => l.id === 'kitchen_routing');
    if (lines.length) {
      expect(routing?.status).toBe('todo');
      expect(routing?.detail).toContain(lost.item);
    }

    await signIn(page);
    await page.goto('/trevo/production-unit');
    await expect(page.getByText(/1 dish needs the kitchen but goes nowhere/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Fix these dishes' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(lost.item);

    const result = await order([lost, state.dishes[1]]);
    expect(result.kot_unrouted).toEqual([lost.item]);
    expect(result.kot_problem).toBeFalsy();
    expect(await ticketsOf(result.name!)).toEqual({ [BAR]: [state.dishes[1].item] });

    // the fix on the page: send the dish to a kitchen, and the notice goes away
    await dialog.getByLabel('Send to kitchen').click();
    await page.getByRole('option', { name: state.kitchen! }).or(page.getByText(state.kitchen!, { exact: true }).last()).first().click();
    await dialog.getByRole('button', { name: /^Only (this dish|these dishes)$/ }).click();
    await expect(page.getByText(/need the kitchen but go nowhere|needs the kitchen but goes nowhere/)).toHaveCount(0, { timeout: 15_000 });
  });
});
