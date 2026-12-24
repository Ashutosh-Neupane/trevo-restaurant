import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Phone with no internet, as one continuous session (the phone keeps its saved app and its saved order between steps).
 * A waiter on a phone-sized screen: opens the POS with internet, loses the internet, takes an order (kept on the
 * phone), reloads the app (still opens, order still there), gets the internet back (order reaches the server once).
 * Runs after day.spec.ts, which opens today's POS session.
 */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const SECRET = `Tr3vo-off-${Date.now()}`;
const WAITER = { email: 'offline.waiter@example.com', first: 'Offline', role: 'Trevo Captain' };
const TABLE = 'Nepal Street T3';
const DISH = 'Buff Steam Momo';
const API = '/api/method/trevo.trevo.api';

async function settle(page: Page, ms = 1000) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

/** The outbox the phone keeps in its own storage. */
const outbox = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('trevo.outbox.v1') || '[]') as { label: string; status: string }[]);

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('phone with no internet: order is kept, app still opens, order arrives once', async ({ browser, page, context }) => {
  test.setTimeout(240_000);
  const mgr = await browser.newContext();
  await mgr.request.post('/api/method/login', { form: creds.manager });
  const billsOnTable = async () => {
    const res = await mgr.request.get('/api/resource/POS Invoice', {
      params: { fields: JSON.stringify(['name', 'owner']), filters: JSON.stringify([['restaurant_table', '=', TABLE]]), limit_page_length: 500 },
    });
    return (await res.json()).data as { name: string; owner: string }[];
  };
  const before = new Set((await billsOnTable()).map((b) => b.name)); // orders from earlier runs do not count
  const serverBills = async () => (await billsOnTable()).filter((b) => !before.has(b.name));

  await test.step('a waiter exists and the sample menu is loaded', async () => {
    for (const is_new of [1, 0]) {
      const res = await mgr.request.post(`${API}.trevo_staff.save_staff`, {
        data: { email: WAITER.email, first_name: WAITER.first, role: WAITER.role, password: SECRET, is_new, branch: 'Nepal Street' },
      });
      if (res.ok()) break;
    }
    await mgr.request.post(`${API}.trevo_sample.load_sample`, { data: { branch: 'Nepal Street' } });
  });

  await test.step('with internet: the POS opens and the phone saves the app and the menu', async () => {
    const login = await context.request.post('/api/method/login', { form: { usr: WAITER.email, pwd: SECRET } });
    expect(login.ok(), 'waiter login').toBeTruthy();
    await page.goto('/pos/tables');
    await settle(page, 2500);
    await expect(page.getByRole('button', { name: new RegExp(`^Table ${TABLE},`) })).toBeVisible();
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload(); // from now on the saved app is in charge of the page
    await settle(page, 2500);
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller), 'saved app controls the page').toBeTruthy();
    await page.getByRole('button', { name: new RegExp(`^Table ${TABLE},`) }).click();
    await settle(page, 2500);
    await expect(page.getByRole('button', { name: `Add ${DISH}` })).toBeVisible();
  });

  await test.step('internet gone: banner shows, the order is saved on the phone', async () => {
    await context.setOffline(true);
    await expect(page.getByText(/You're offline/).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: `Add ${DISH}` }).click();
    await settle(page, 600);
    const add = page.getByRole('button', { name: 'Add to Order' });
    if (await add.count()) await add.click();
    await settle(page, 600);
    await page.getByRole('button', { name: /View$/ }).click();
    await settle(page, 800);
    await page.getByRole('button', { name: 'Send to kitchen', exact: true }).click();
    await expect(page.getByText(/saved\. It will be sent when you're back online/)).toBeVisible({ timeout: 10_000 });
    const kept = await outbox(page);
    expect(kept.length, 'one order kept on the phone').toBe(1);
    expect(kept[0].status).toBe('waiting');
    expect(kept[0].label).toContain('T3');
    expect(await serverBills(), 'the server has not got it yet').toHaveLength(0);
  });

  await test.step('still offline: reloading the app opens it and the order is still waiting', async () => {
    await page.reload();
    await settle(page, 3000);
    await expect(page.getByText(/You're offline/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/1 order waiting to send/)).toBeVisible();
    expect((await outbox(page)).length).toBe(1);
  });

  await test.step('internet back: the order is sent by itself, once', async () => {
    await context.setOffline(false);
    await expect(page.getByText(/order waiting to send/)).toHaveCount(0, { timeout: 45_000 });
    expect((await outbox(page)).length).toBe(0);
    const bills = await serverBills();
    expect(bills.length, 'one order for the table, not two').toBe(1);
    expect(bills[0].owner).toBe(WAITER.email);
    const doc = (await (await mgr.request.get(`/api/resource/POS Invoice/${encodeURIComponent(bills[0].name)}`)).json()).data as {
      items: { item_name: string; qty: number }[];
    };
    expect(doc.items.map((i) => [i.item_name, i.qty])).toEqual([[DISH, 1]]);
  });

  await test.step('nothing is sent twice on the next check (the phone checks every 15 seconds)', async () => {
    await page.waitForTimeout(17_000);
    expect(await serverBills()).toHaveLength(1);
  });

  await mgr.close();
});

test('phone with no internet: Pay is switched off with a clear message, nothing is paid by mistake', async ({ browser, page, context }) => {
  test.setTimeout(120_000);
  // needs the order the first test left on table T3 (still unpaid)
  const mgr = await browser.newContext();
  await mgr.request.post('/api/method/login', { form: creds.manager });
  const open = await mgr.request.get('/api/resource/POS Invoice', {
    params: { fields: JSON.stringify(['name']), filters: JSON.stringify([['restaurant_table', '=', TABLE], ['docstatus', '=', 0]]) },
  });
  const [bill] = (await open.json()).data as { name: string }[];
  expect(bill, 'an unpaid order on the table').toBeTruthy();

  await context.request.post('/api/method/login', { form: creds.manager });
  await page.goto('/pos/orders');
  await settle(page, 2500);
  await page.getByText(new RegExp(`Table (${TABLE.replace(/ T\d+$/, '')} )?${TABLE.split(' ').pop()}\\b`)).first().click();
  await settle(page, 2000);
  const pay = page.getByRole('button', { name: 'Payment', exact: true });
  await expect(pay).toBeVisible({ timeout: 15_000 });
  await context.setOffline(true);
  await expect(page.getByText(/You're offline/).first()).toBeVisible({ timeout: 10_000 });
  await pay.click();
  const dlg = page.locator('[role=dialog]').last();
  await expect(dlg.getByText(/Payment, Fonepay and the final bill need a connection/)).toBeVisible({ timeout: 10_000 });
  await expect(dlg.getByRole('button', { name: /^Pay / })).toBeDisabled();

  // the order is still unpaid on the server
  const after = await mgr.request.get(`/api/resource/POS Invoice/${encodeURIComponent(bill.name)}`);
  expect(((await after.json()).data as { docstatus: number }).docstatus).toBe(0);
  await context.setOffline(false);
  // clean up: cancel the test order so the table is free and this file can run again on the same copy
  const cancel = await mgr.request.post('/api/method/trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', {
    data: { invoice_id: bill.name, reason: 'offline test finished' },
  });
  expect(cancel.ok(), 'test order cancelled').toBeTruthy();
  await mgr.close();
});
