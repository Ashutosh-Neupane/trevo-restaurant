import { expect, test, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * After "Transfer table" from a table's three dots, the Tables screen must still answer taps.
 * The menu used to be modal: the table card it sat on re-rendered when the order moved, and the page was left
 * with pointer-events: none on <body>, so nothing could be tapped until a reload. Runs after day.spec.ts (open session).
 */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const BRANCH = 'Nepal Street';
const FROM = `${BRANCH} T4`;
const TO = `${BRANCH} T6`;
const ORDER = 'trevo.trevo.doctype.trevo_order.trevo_order';

let api: APIRequestContext;
let invoice = '';

async function call(method: string, data?: Record<string, unknown>, how: 'GET' | 'POST' = 'POST') {
  const url = `/api/method/${method}`;
  const res = how === 'GET' ? await api.get(url, { params: data as Record<string, string> }) : await api.post(url, { data: data ?? {} });
  const body = await res.text();
  if (!res.ok()) throw new Error(`${method} ${res.status()}: ${body.slice(0, 300)}`);
  return (JSON.parse(body) as { message: unknown }).message;
}

test.describe.serial('table menu after a transfer', () => {
  test.setTimeout(120_000);

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext();
    expect((await ctx.request.post('/api/method/login', { form: creds.manager })).ok(), 'manager login').toBeTruthy();
    api = ctx.request;
    const p = (await call('trevo.trevo_pos.api.getPosProfile', undefined, 'GET')) as Record<string, unknown>;
    const res = (await call(`${ORDER}.sync_order`, {
      client_request_id: crypto.randomUUID(),
      items: [{ item: 'Veg Momo', item_name: 'Veg Momo', rate: 150, qty: 1 }],
      no_of_pax: 2,
      pos_profile: String(p.pos_profile ?? ''),
      order_type: 'Dine In',
      table: FROM,
      customer: '',
      cashier: String(p.cashier ?? ''),
      owner: String(p.owner ?? ''),
      mode_of_payment: 'Cash',
      last_invoice: null,
      invoice: null,
      waiter: creds.manager.usr,
    })) as { name?: string };
    invoice = res?.name ?? '';
    expect(invoice, 'order on T4').toBeTruthy();
  });

  test.afterAll(async () => {
    if (invoice) await call(`${ORDER}.cancel_order`, { invoice_id: invoice, reason: 'Test clean-up' }).catch(() => undefined);
  });

  test('the page still answers after Transfer table', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    expect((await ctx.request.post('/api/method/login', { form: creds.manager })).ok()).toBeTruthy();
    const page = await ctx.newPage();
    await page.goto('/pos/tables');
    const dots = (table: string) => page.getByRole('button', { name: new RegExp(`^Table ${table},`) }).getByRole('button', { name: 'Table actions' });
    await dots(FROM).click({ timeout: 20_000 });
    await page.getByRole('menuitem', { name: 'Transfer table' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('button', { name: new RegExp(`^${TO}`) }).click();
    await dlg.getByRole('button', { name: 'Transfer', exact: true }).click();
    await expect(page.getByRole('button', { name: new RegExp(`^Table ${TO}, Occupied`) })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).pointerEvents), 'the page is not blocked').not.toBe('none');
    // and a tap really works: the three dots of the moved table open their menu
    await dots(TO).click({ timeout: 5_000 });
    await expect(page.getByRole('menuitem', { name: 'Transfer table' })).toBeVisible();
    await ctx.close();
  });
});
