import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * ERPNext's own features, used from Trevo's screens (no Desk):
 *   Offers        an ERPNext Pricing Rule made on the Offers page lowers the dish price on the bill
 *   Guest points  an ERPNext Loyalty Program switched on in Guest points: a named guest earns on one
 *                 bill and spends the points on the next one at the till's payment screen
 * Runs after day.spec.ts (session open, sample menu). z-close.spec.ts later checks the books balance.
 */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const TABLE = 'Nepal Street T5';
const GUEST = 'Asha Regular';

type Profile = { name: string; cashier: string; owner: string };

async function call(ctx: APIRequestContext, method: string, data?: Record<string, unknown>, how: 'GET' | 'POST' = 'POST') {
  const url = `/api/method/${method}`;
  const res = how === 'GET' ? await ctx.get(url, { params: data as Record<string, string> }) : await ctx.post(url, { data: data ?? {} });
  const body = await res.text();
  if (!res.ok()) throw new Error(`${method} ${res.status()}: ${body.slice(0, 300)}`);
  return (JSON.parse(body) as { message: unknown }).message;
}

/** The manager twice: a browser for the screens, and a separate session for server calls (as the other tests do). */
async function manager(browser: Browser) {
  const screen = await browser.newContext({
    viewport: { width: 1366, height: 860 },
  });
  expect((await screen.request.post('/api/method/login', { form: creds.manager })).ok(), 'manager login').toBeTruthy();
  const api = (await browser.newContext()).request;
  expect((await api.post('/api/method/login', { form: creds.manager })).ok(), 'manager login (api)').toBeTruthy();
  const p = (await call(api, 'trevo.trevo_pos.api.getPosProfile', undefined, 'GET')) as Record<string, unknown>;
  const profile: Profile = {
    name: String(p.pos_profile),
    cashier: String(p.cashier),
    owner: String(p.owner),
  };
  return { api, page: await screen.newPage(), profile };
}

/** Switch off every offer this test made, whatever happened, so later tests see menu prices. */
async function offersOff(api: APIRequestContext) {
  const offers = (await call(api, 'trevo.trevo.api.trevo_offers.get_offers', {}, 'GET').catch(() => [])) as {
    name: string;
    title: string;
    active: boolean;
  }[];
  for (const o of offers.filter((o) => ['Lassi week', 'Lassi BOGO', 'Lassi code'].includes(o.title) && o.active)) {
    await call(api, 'trevo.trevo.api.trevo_offers.set_offer_active', {
      name: o.name,
      active: 0,
    });
  }
}

async function settle(page: Page, ms = 1200) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function order(api: APIRequestContext, profile: Profile, dishes: [string, number][], customer = '', table?: string) {
  const r = (await call(api, 'trevo.trevo.doctype.trevo_order.trevo_order.sync_order', {
    client_request_id: crypto.randomUUID(),
    items: dishes.map(([item, qty]) => ({
      item,
      item_name: item,
      rate: 1,
      qty,
    })),
    no_of_pax: 2,
    pos_profile: profile.name,
    order_type: table ? 'Dine In' : 'Take Away',
    table,
    customer,
    cashier: profile.cashier,
    owner: profile.owner,
    mode_of_payment: 'Cash',
    last_invoice: null,
    invoice: null,
    waiter: creds.manager.usr,
  })) as { name: string };
  return r.name;
}

async function bill(api: APIRequestContext, name: string) {
  const res = await api.get(`/api/resource/POS Invoice/${encodeURIComponent(name)}`);
  return (
    (await res.json()) as {
      data: Record<string, unknown> & {
        items: { item_code: string; rate: number }[];
      };
    }
  ).data;
}

const cancel = (api: APIRequestContext, name: string) =>
  call(api, 'trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', {
    invoice_id: name,
    reason: 'Test order',
  }).catch(() => undefined);

test.describe.serial('ERPNext offers and guest points from the manager app', () => {
  test('an offer made on the Offers page lowers the price on the bill, and switched off it stops', async ({ browser }) => {
    const { api, page, profile } = await manager(browser);
    try {
      await page.goto('/trevo/settings/offers');
      await settle(page, 2000);
      await page.getByRole('button', { name: 'New offer' }).click();
      await settle(page, 800);
      await page.getByRole('button', { name: /Percent off dishes/ }).click();
      await settle(page, 800);
      await page.locator('#offer-title').fill('Lassi week');
      await page.locator('#offer-value').fill('10');
      await page.getByRole('switch', { name: 'Lassi', exact: true }).click();
      await page.getByRole('button', { name: 'Save offer' }).click();
      await settle(page, 2000);
      const card = page
        .locator('div')
        .filter({ hasText: /^Lassi week/ })
        .first();
      await expect(page.getByText('Lassi week')).toBeVisible();
      await expect(page.getByText('10% off', { exact: false }).first()).toBeVisible();

      const withOffer = await order(api, profile, [['Lassi', 2]]);
      expect(Number((await bill(api, withOffer)).items[0].rate)).toBeCloseTo(126, 2); // 140 less 10%

      await page.getByRole('switch', { name: 'Lassi week on' }).click();
      await settle(page, 1500);
      await expect(card).toBeVisible();
      const without = await order(api, profile, [['Lassi', 1]]);
      expect(Number((await bill(api, without)).items[0].rate)).toBeCloseTo(140, 2);
      await cancel(api, withOffer);
      await cancel(api, without);
    } finally {
      await offersOff(api);
    }
  });

  test('buy 1 get 1 free: made from the template, the free lassi is on the bill at Rs 0', async ({ browser }) => {
    const { api, page, profile } = await manager(browser);
    try {
      await page.goto('/trevo/settings/offers');
      await settle(page, 2000);
      await page.getByRole('button', { name: 'New offer' }).click();
      await settle(page, 800);
      await page.getByRole('button', { name: /Buy 1 get 1 free/ }).click();
      await settle(page, 800);
      await page.locator('#offer-title').fill('Lassi BOGO');
      await page.getByRole('switch', { name: 'Lassi', exact: true }).click();
      await page.getByRole('button', { name: 'Save offer' }).click();
      await settle(page, 2000);
      await expect(page.getByText('Buy 1 get 1 free').first()).toBeVisible();

      const inv = await order(api, profile, [['Lassi', 1]]);
      const rows = (await bill(api, inv)).items as { item_code: string; qty: number; amount: number; is_free_item: number }[];
      const free = rows.filter((r) => r.is_free_item);
      expect(free.map((r) => [r.item_code, Number(r.qty), Number(r.amount)])).toEqual([['Lassi', 1, 0]]);
      await cancel(api, inv);
    } finally {
      await offersOff(api);
    }
  });

  test('an offer with a code: made on the Offers page, the cashier types the code and the bill drops', async ({ browser }) => {
    const { api, page, profile } = await manager(browser);
    try {
      await page.goto('/trevo/settings/offers');
      await settle(page, 2000);
      await page.getByRole('button', { name: 'New offer' }).click();
      await settle(page, 800);
      await page.getByRole('button', { name: /Percent off dishes/ }).click();
      await settle(page, 800);
      await page.locator('#offer-title').fill('Lassi code');
      await page.locator('#offer-value').fill('10');
      await page.getByRole('switch', { name: 'Lassi', exact: true }).click();
      await page.getByRole('switch', { name: 'Guests need a code' }).click();
      await page.locator('#offer-code').fill('lassi10');
      await page.locator('#offer-code-uses').fill('5');
      await page.getByRole('button', { name: 'Save offer' }).click();
      await settle(page, 2000);
      await expect(page.getByText('LASSI10').first()).toBeVisible();
      await expect(page.getByText(/used 0 of 5/)).toBeVisible();

      // no code, no discount
      const inv = await order(api, profile, [['Lassi', 2]], undefined, TABLE);
      expect(Number((await bill(api, inv)).items[0].rate)).toBeCloseTo(140, 2);

      await page.goto('/pos/orders');
      await settle(page, 2500);
      await page.getByText(new RegExp(`Table (${TABLE.replace(/ T\d+$/, '')} )?${TABLE.split(' ').pop()}\\b`)).first().click();
      await settle(page, 2000);
      await page.getByRole('button', { name: 'Payment', exact: true }).click();
      await settle(page, 1500);
      const dialog = page.locator('[role=dialog]').last();
      await dialog.getByLabel('Guest code').fill('WRONG1');
      await dialog.getByRole('button', { name: 'Use code' }).click();
      await expect(dialog.getByText(/not known/)).toBeVisible({ timeout: 10_000 });
      await dialog.getByLabel('Guest code').fill('lassi10');
      await dialog.getByRole('button', { name: 'Use code' }).click();
      await expect(dialog.getByText(/applied/)).toBeVisible({ timeout: 30_000 });
      await expect(dialog.getByText('LASSI10')).toBeVisible();
      await dialog.getByRole('button', { name: /^Pay / }).click();
      await settle(page, 5000);
      await expect(page.locator('body')).toContainText('Payment successful', { timeout: 30_000 });

      const paid = await bill(api, inv);
      expect(Number(paid.docstatus)).toBe(1);
      expect(Number(paid.grand_total)).toBeCloseTo(252, 0); // 2 x 140 less 10%
      const offers = (await call(api, 'trevo.trevo.api.trevo_offers.get_offers', {}, 'GET')) as { title: string; coupon_used: number }[];
      expect(offers.find((o) => o.title === 'Lassi code')?.coupon_used).toBe(1);
    } finally {
      await offersOff(api);
    }
  });

  test('guest points: on in the manager app, earned on one bill, spent at the till on the next', async ({ browser }) => {
    const { api, page, profile } = await manager(browser);
    await page.goto('/trevo/settings/guest-points');
    await settle(page, 2000);
    const on = page.getByRole('switch', { name: 'Guest points' });
    if ((await on.getAttribute('aria-checked')) !== 'true') await on.click();
    await page.locator('#points-spend').fill('100');
    await page.locator('#points-worth').fill('1');
    await page.getByRole('button', { name: 'Save' }).click();
    await settle(page, 1500);
    await expect(page.getByText('A bill of')).toBeVisible();

    await call(api, 'trevo.trevo_pos.api.create_customer', {
      customer_name: GUEST,
      mobile_number: '9841234567',
    }).catch(() => undefined);
    const customer = String(
      (
        (await (
          await api.get('/api/resource/Customer', {
            params: {
              filters: JSON.stringify([['customer_name', '=', GUEST]]),
            },
          })
        ).json()) as {
          data: { name: string }[];
        }
      ).data[0].name,
    );
    const before = (await call(api, 'trevo.trevo.api.trevo_loyalty.get_guest_points', { customer, pos_profile: profile.name }, 'GET')) as {
      points: number;
    };

    // first bill: Rs 1050 earns 10 points
    const first = await order(api, profile, [['Dal Bhat Veg Set', 3]], customer);
    await call(api, 'trevo.trevo.doctype.trevo_order.trevo_order.make_invoice', {
      customer,
      payments: [{ mode_of_payment: 'Cash', amount: 1050 }],
      cashier: profile.cashier,
      pos_profile: profile.name,
      owner: profile.owner,
      invoice: first,
    });
    const after = (await call(api, 'trevo.trevo.api.trevo_loyalty.get_guest_points', { customer, pos_profile: profile.name }, 'GET')) as {
      points: number;
    };
    expect(after.points - before.points).toBe(10);

    // second bill at the till: the payment screen offers the points, the cashier uses 10
    const second = await order(api, profile, [['Masala Tea', 2]], customer, TABLE);
    await page.goto('/pos/orders');
    await settle(page, 2500);
    await page.getByText(new RegExp(`Table (${TABLE.replace(/ T\d+$/, '')} )?${TABLE.split(' ').pop()}\\b`)).first().click();
    await settle(page, 2000);
    await page.getByRole('button', { name: 'Payment', exact: true }).click();
    await settle(page, 1500);
    const dialog = page.locator('[role=dialog]').last();
    await expect(dialog.getByText('Guest points')).toBeVisible();
    await dialog.getByLabel('Points to use').fill('10');
    await expect(dialog.getByText('Paid with 10 points')).toBeVisible();
    await expect(dialog.getByText('To pay')).toBeVisible();
    await dialog.getByRole('button', { name: /^Pay / }).click();
    await settle(page, 5000);
    await expect(page.locator('body')).toContainText('Payment successful', { timeout: 30_000 });

    const paid = await bill(api, second);
    expect(Number(paid.docstatus)).toBe(1);
    expect(Number(paid.loyalty_points)).toBe(10);
    expect(Number(paid.loyalty_amount)).toBeCloseTo(10, 2);
    const left = (await call(api, 'trevo.trevo.api.trevo_loyalty.get_guest_points', { customer, pos_profile: profile.name }, 'GET')) as {
      points: number;
    };
    // ERPNext also gives points on what was paid in money here: Rs 120 less 10 = Rs 110 → 1 point
    expect(left.points).toBe(after.points - 10 + 1);
  });

  test('the walk-in guest is never offered points', async ({ browser }) => {
    const { api, profile } = await manager(browser);
    const p = (await call(api, 'trevo.trevo.api.trevo_loyalty.get_guest_points', { customer: '', pos_profile: profile.name }, 'GET').catch(() => ({
      points: 0,
    }))) as { points: number };
    expect(p.points).toBe(0);
  });
});
