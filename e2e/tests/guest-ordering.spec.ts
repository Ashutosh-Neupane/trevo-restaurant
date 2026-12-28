import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Guest ordering from the table QR, on a phone: the table must be opened by a waiter, the first order waits for the
 * waiter to accept it, and only then reaches the kitchen. The guest is the real phone page; the waiter is the POS.
 * Runs after day.spec.ts (it opens the POS session).
 */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const PROFILE = 'Nepal Street QR';
const TABLE = 'Nepal Street T5';
const API = '/api/method/trevo.trevo.api';

async function settle(page: Page, ms = 1000) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function waiter(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const res = await ctx.request.post('/api/method/login', { form: creds.manager });
  expect(res.ok(), 'login').toBeTruthy();
  return { ctx, page: await ctx.newPage() };
}

async function json(res: { ok(): boolean; text(): Promise<string> }) {
  const body = await res.text();
  return { ok: res.ok(), body, message: (() => { try { return (JSON.parse(body) as { message?: unknown }).message; } catch { return undefined; } })() };
}

test.describe.serial('guest orders from the table QR', () => {
  let token = '';

  test.beforeAll(async ({ browser }) => {
    const { ctx } = await waiter(browser);
    const res = await json(await ctx.request.post(`${API}.self_ordering.generate_qr_token`, { data: { profile: PROFILE, table: TABLE } }));
    expect(res.ok, `QR token: ${res.body.slice(0, 200)}`).toBeTruthy();
    token = String(res.message);
    // the table starts free and closed to guests
    await ctx.request.post(`${API}.trevo_guest_orders.close_table_for_guests`, { data: { table: TABLE } });
  });

  test.afterAll(async ({ browser }) => {
    const { ctx } = await waiter(browser);
    await ctx.request.post(`${API}.trevo_guest_orders.close_table_for_guests`, { data: { table: TABLE } });
    const inv = (await (await ctx.request.get('/api/resource/POS Invoice', { params: { filters: JSON.stringify([['restaurant_table', '=', TABLE], ['docstatus', '=', 0]]), fields: '["name"]' } })).json()) as { data?: { name: string }[] };
    for (const i of inv.data ?? []) await ctx.request.post('/api/method/trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', { data: { invoice_id: i.name, reason: 'Test clean-up' } });
  });

  test('a table nobody opened shows the menu but refuses the order', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`/order?t=${token}`);
    await settle(page, 2000);
    await expect(page.getByText(new RegExp(`^Table (${TABLE.replace(/ T\d+$/, '')} )?${TABLE.split(' ').pop()}$`))).toBeVisible();
    await page.getByRole('button', { name: 'Add Veg Momo' }).click();
    await page.getByRole('button', { name: /View cart/ }).click();
    await settle(page, 500);
    await page.getByRole('button', { name: 'Place order' }).click();
    await expect(page.getByRole('alert')).toContainText(/not open for ordering/i);
  });

  test('the waiter opens the table; the guest order waits; the waiter accepts', async ({ browser }) => {
    const w = await waiter(browser);
    await w.page.goto('/pos/tables');
    await settle(w.page, 2500);
    const card = w.page.getByRole('button', { name: new RegExp(`Table ${TABLE}`) });
    await card.getByRole('button').first().click(); // the card's ⋮ menu
    await w.page.getByRole('menuitem', { name: 'Let guests order' }).click();
    await expect(card.getByText('Guests can order')).toBeVisible();

    const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const phone = await guest.newPage();
    await phone.goto(`/order?t=${token}`);
    await settle(phone, 2000);
    await phone.getByRole('button', { name: 'Add Veg Momo' }).click();
    await phone.getByRole('button', { name: 'Add one more Veg Momo' }).click();
    await phone.getByRole('button', { name: /View cart/ }).click();
    await settle(phone, 500);
    await phone.getByRole('button', { name: 'Place order' }).click();
    await expect(phone.getByText('Waiting for your waiter to confirm')).toBeVisible();
    await expect(phone.getByText(/2 x Veg Momo/)).toBeVisible();

    // nothing reached the kitchen yet; the waiter sees it
    await expect(w.page.getByLabel(`Guest order for table ${TABLE}`)).toBeVisible({ timeout: 20_000 });
    await w.page.getByLabel(`Guest order for table ${TABLE}`).getByRole('button', { name: 'Accept' }).click();
    await expect(w.page.getByLabel(`Guest order for table ${TABLE}`)).toHaveCount(0, { timeout: 10_000 });

    // the guest page follows by itself and now shows the order as sent
    await expect(phone.getByText('Waiting for your waiter to confirm')).toHaveCount(0, { timeout: 15_000 });
    await expect(phone.getByText('Sent to kitchen')).toBeVisible();
  });

  test('a declined order shows the waiter\'s reason, and the guest can leave it', async ({ browser }) => {
    const w = await waiter(browser);
    // the table has an order now, so make the next one wait by asking for every order
    const prof = await w.ctx.request.post(`${API}.trevo_guest_orders.save_guest_settings`, { data: { branch: 'Nepal Street', require_open_table: 1, guest_order_check: 'Every order', table_open_minutes: 90, waiting_minutes: 15, max_dishes_per_order: 30, max_order_amount: 0 } });
    expect(prof.ok(), 'save rules').toBeTruthy();
    try {
      const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
      const phone = await guest.newPage();
      await phone.goto(`/order?t=${token}`);
      await settle(phone, 2000);
      await phone.getByRole('button', { name: 'Add Buff Steam Momo' }).click();
      await phone.getByRole('button', { name: /View cart/ }).click();
      await settle(phone, 500);
      await phone.getByRole('button', { name: 'Place order' }).click();
      await expect(phone.getByText('Waiting for your waiter to confirm')).toBeVisible();

      await w.page.goto('/pos/tables');
      const row = w.page.getByLabel(`Guest order for table ${TABLE}`);
      await expect(row).toBeVisible({ timeout: 20_000 });
      await row.getByRole('button', { name: 'Decline' }).click();
      await row.getByPlaceholder('Why? The guest sees this').fill('Kitchen is closed');
      await row.getByRole('button', { name: 'Send' }).click();

      await expect(phone.getByText('The waiter could not take this order')).toBeVisible({ timeout: 15_000 });
      await expect(phone.getByText('Reason: Kitchen is closed')).toBeVisible();
      await phone.getByRole('button', { name: 'OK' }).click();
      await expect(phone.getByText('The waiter could not take this order')).toHaveCount(0);
    } finally {
      await w.ctx.request.post(`${API}.trevo_guest_orders.save_guest_settings`, { data: { branch: 'Nepal Street', require_open_table: 1, guest_order_check: 'First order of a table', table_open_minutes: 90, waiting_minutes: 15, max_dishes_per_order: 30, max_order_amount: 0 } });
    }
  });

  test('the manager rules page saves and shows the new rules', async ({ browser }) => {
    const { page } = await waiter(browser);
    await page.goto('/trevo/settings/guest-ordering');
    await expect(page.getByRole('heading', { name: 'Guest ordering' })).toBeVisible();
    const dishes = page.getByLabel('Most dishes in one order');
    await dishes.fill('12');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/Saved\. New guest orders follow these rules/)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Most dishes in one order')).toHaveValue('12');
    await page.getByLabel('Most dishes in one order').fill('30');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/Saved\. New guest orders follow these rules/)).toBeVisible();
  });
});
