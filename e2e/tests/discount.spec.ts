import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * A discount at payment, as a percentage or as a flat amount (Rs), from the cashier's Payment screen.
 *   1 percent    10% of a Rs 700 bill, paid; the stored bill has the same discount and total the screen showed
 *   2 amount     Rs 50 replaces a 10% typed before it; paid; a Rs 33.50 discount shows the same rounded total as the server's
 *   3 remove     a discount taken off again is not charged
 *   4 refused    empty, 0, negative, over 100%, more than the bill: a clear message and the total does not move
 *   5 server     the server refuses an amount over the bill, a negative one and both kinds at once
 * Runs after day.spec.ts (session open, sample menu). The POS Profile must allow discounts (setup_copy.py sets it).
 */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const ORDER = 'trevo.trevo.doctype.trevo_order.trevo_order';

type Profile = { name: string; cashier: string; owner: string; enable_discount: number; rounding_method: string };
type Doc = Record<string, unknown> & { name: string };

async function call(ctx: APIRequestContext, method: string, data?: Record<string, unknown>, how: 'GET' | 'POST' = 'POST') {
  const url = `/api/method/${method}`;
  const res = how === 'GET' ? await ctx.get(url, { params: data as Record<string, string> }) : await ctx.post(url, { data: data ?? {} });
  const body = await res.text();
  if (!res.ok()) throw new Error(`${method} ${res.status()}: ${words(body)}`);
  return (JSON.parse(body) as { message: unknown }).message;
}

function words(body: string): string {
  try {
    const j = JSON.parse(body) as { _server_messages?: string; exception?: string };
    if (j._server_messages) return (JSON.parse(j._server_messages) as string[]).map((m) => (JSON.parse(m) as { message: string }).message).join(' | ');
    return j.exception ?? body.slice(0, 300);
  } catch {
    return body.slice(0, 300);
  }
}

async function refused(p: Promise<unknown>, re: RegExp) {
  const err = await p.then(() => null, (e: Error) => e);
  expect(err, `should be refused (${re})`).not.toBeNull();
  expect(err!.message).toMatch(re);
}

async function settle(page: Page, ms = 1200) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

/** The manager: a browser for the Payment screen and a separate session for server calls. */
async function manager(browser: Browser) {
  const screen = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  expect((await screen.request.post('/api/method/login', { form: creds.manager })).ok(), 'manager login').toBeTruthy();
  const api = (await browser.newContext()).request;
  expect((await api.post('/api/method/login', { form: creds.manager })).ok(), 'manager login (api)').toBeTruthy();
  const p = (await call(api, 'trevo.trevo_pos.api.getPosProfile', undefined, 'GET')) as Record<string, unknown>;
  const profile: Profile = { name: String(p.pos_profile), cashier: String(p.cashier), owner: String(p.owner), enable_discount: Number(p.enable_discount ?? 0), rounding_method: String(p.rounding_method ?? "Banker's Rounding (legacy)") };
  return { api, page: await screen.newPage(), profile };
}

/** A take-away order, as the POS sends it. Returns the POS Invoice name. */
async function order(api: APIRequestContext, profile: Profile, dishes: [string, number][]) {
  const r = (await call(api, `${ORDER}.sync_order`, {
    client_request_id: crypto.randomUUID(),
    items: dishes.map(([item, qty]) => ({ item, item_name: item, rate: 1, qty })),
    no_of_pax: 2,
    pos_profile: profile.name,
    order_type: 'Take Away',
    customer: '',
    cashier: profile.cashier,
    owner: profile.owner,
    mode_of_payment: 'Cash',
    last_invoice: null,
    invoice: null,
    waiter: creds.manager.usr,
  })) as { name: string };
  return r.name;
}

async function bill(api: APIRequestContext, name: string): Promise<Doc> {
  const res = await api.get(`/api/resource/POS Invoice/${encodeURIComponent(name)}`);
  expect(res.ok(), `POS Invoice ${name}`).toBeTruthy();
  return ((await res.json()) as { data: Doc }).data;
}

const cancel = (api: APIRequestContext, name: string) =>
  call(api, `${ORDER}.cancel_order`, { invoice_id: name, reason: 'Test order' }).catch(() => undefined);

/** Opens the Payment screen of one open order. */
async function openPayment(page: Page, invoice: string) {
  await page.goto('/pos/orders');
  await settle(page, 2500);
  await page.getByText(invoice, { exact: true }).first().click();
  await settle(page, 1500);
  await page.getByRole('button', { name: 'Payment', exact: true }).click();
  await settle(page, 1500);
  return page.locator('[role=dialog]').last();
}

const apply = (dialog: ReturnType<Page['locator']>) => dialog.getByRole('button', { name: 'Apply', exact: true });
const percentBox = (dialog: ReturnType<Page['locator']>) => dialog.getByLabel('Discount percent');
const amountBox = (dialog: ReturnType<Page['locator']>) => dialog.getByLabel('Discount amount in rupees');
const payButton = (dialog: ReturnType<Page['locator']>, text: string) => dialog.getByRole('button', { name: `Pay ${text}` });

/** The Sales Invoice the paid bill becomes (it may take a moment). Undefined when it has not merged yet. */
async function salesInvoiceOf(api: APIRequestContext, name: string): Promise<Doc | undefined> {
  for (let i = 0; i < 30; i++) {
    const b = await bill(api, name);
    if (b.consolidated_invoice) {
      const res = await api.get(`/api/resource/Sales Invoice/${encodeURIComponent(String(b.consolidated_invoice))}`);
      if (res.ok()) return ((await res.json()) as { data: Doc }).data;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return undefined;
}

/** What the stored bill (and its Sales Invoice) says must match what the Payment screen showed. */
async function expectStored(api: APIRequestContext, inv: string, want: { discount: number; grand: number; rounded: number }) {
  const b = await bill(api, inv);
  expect(Number(b.docstatus), 'bill is paid').toBe(1);
  expect(Number(b.discount_amount), 'discount on the bill').toBeCloseTo(want.discount, 2);
  expect(Number(b.grand_total), 'grand total on the bill').toBeCloseTo(want.grand, 2);
  expect(Number(b.rounded_total), 'rounded total on the bill').toBeCloseTo(want.rounded, 2);
  const si = await salesInvoiceOf(api, inv);
  if (!si) {
    test.info().annotations.push({ type: 'note', description: `${inv}: not merged into a Sales Invoice within 30 s, only the POS Invoice was checked` });
    return;
  }
  // the merge spreads the discount over the dish rows, so the Sales Invoice keeps the same totals
  expect(Number(si.grand_total), 'Sales Invoice grand total').toBeCloseTo(want.grand, 1);
  expect(Number(si.rounded_total), 'Sales Invoice rounded total').toBeCloseTo(want.rounded, 1);
}

test.describe.serial('a discount at payment: percent or amount', () => {
  test.setTimeout(240_000); // several bills and screens in one test
  let api: APIRequestContext;
  let page: Page;
  let profile: Profile;
  const made: string[] = [];

  test.beforeAll(async ({ browser }) => {
    ({ api, page, profile } = await manager(browser));
    await call(api, 'trevo.trevo.api.trevo_sample.load_sample', { branch: 'Nepal Street' }).catch(() => undefined);
    // the till must allow discounts; setup_copy.py does it on the copy, this is only a safety net
    if (profile.enable_discount !== 1) {
      await call(api, 'frappe.client.set_value', { doctype: 'POS Profile', name: profile.name, fieldname: 'custom_enable_discount', value: 1 }).catch(() => undefined);
    }
  });

  test.afterAll(async () => {
    for (const inv of made) await cancel(api, inv);
  });

  test('1. percent: 10% of Rs 700 shows Discount -Rs 70 (10%), pays Rs 630, and the bill says the same', async () => {
    const inv = await order(api, profile, [['Dal Bhat Veg Set', 2]]); // 700
    made.push(inv);
    const dialog = await openPayment(page, inv);
    await expect(dialog.getByRole('radio', { name: 'Percent (%)' })).toBeChecked();
    await expect(dialog.getByRole('radio', { name: 'Amount (Rs)' })).toBeVisible();
    await expect(dialog.getByTestId('discount-applied')).toHaveCount(0);
    await percentBox(dialog).fill('10');
    await apply(dialog).click();
    await expect(dialog.getByTestId('discount-applied')).toHaveText('Discount -Rs 70 (10%)');
    await expect(dialog.getByTestId('summary-discount')).toHaveText('-Rs 70');
    await expect(payButton(dialog, 'Rs 630')).toBeVisible();
    await payButton(dialog, 'Rs 630').click();
    await settle(page, 4000);
    await expect(page.locator('body')).toContainText('Payment successful', { timeout: 30_000 });
    await expectStored(api, inv, { discount: 70, grand: 630, rounded: 630 });
  });

  test('2. amount: Rs 50 replaces a 10% typed first; Rs 33.50 on Rs 180 (a .5) rounds the way the server does', async () => {
    const inv = await order(api, profile, [['Dal Bhat Veg Set', 2]]); // 700
    made.push(inv);
    let dialog = await openPayment(page, inv);
    await percentBox(dialog).fill('10');
    await apply(dialog).click();
    await expect(dialog.getByTestId('discount-applied')).toHaveText('Discount -Rs 70 (10%)');
    // a new value replaces the old discount
    await dialog.getByRole('radio', { name: 'Amount (Rs)' }).click();
    await expect(dialog.getByRole('radio', { name: 'Amount (Rs)' })).toBeChecked();
    await expect(amountBox(dialog)).toBeVisible();
    await amountBox(dialog).fill('50');
    await amountBox(dialog).press('Enter'); // Enter applies
    await expect(dialog.getByTestId('discount-applied')).toHaveText('Discount -Rs 50 (7.14%)');
    await expect(dialog.getByTestId('summary-discount')).toHaveText('-Rs 50');
    await expect(payButton(dialog, 'Rs 650')).toBeVisible();
    await payButton(dialog, 'Rs 650').click();
    await settle(page, 4000);
    await expect(page.locator('body')).toContainText('Payment successful', { timeout: 30_000 });
    await expectStored(api, inv, { discount: 50, grand: 650, rounded: 650 });

    // paisa: 180 less 33.50 is 146.50, exactly half a rupee: the screen rounds it the way the server does
    // (to the even rupee, 146, unless the site uses Commercial Rounding, 147)
    const rounded = profile.rounding_method === 'Commercial Rounding' ? 147 : 146;
    const inv2 = await order(api, profile, [['Masala Tea', 3]]); // 180
    made.push(inv2);
    dialog = await openPayment(page, inv2);
    await dialog.getByRole('radio', { name: 'Amount (Rs)' }).click();
    await amountBox(dialog).fill('33.5');
    await apply(dialog).click();
    await expect(dialog.getByTestId('discount-applied')).toHaveText('Discount -Rs 33.50 (18.61%)');
    await expect(payButton(dialog, `Rs ${rounded}`)).toBeVisible();
    await payButton(dialog, `Rs ${rounded}`).click();
    await settle(page, 4000);
    await expect(page.locator('body')).toContainText('Payment successful', { timeout: 30_000 });
    await expectStored(api, inv2, { discount: 33.5, grand: 146.5, rounded });
  });

  test('3. remove: a discount taken off is not charged', async () => {
    const inv = await order(api, profile, [['Dal Bhat Veg Set', 2]]); // 700
    made.push(inv);
    const dialog = await openPayment(page, inv);
    await percentBox(dialog).fill('10');
    await apply(dialog).click();
    await expect(payButton(dialog, 'Rs 630')).toBeVisible();
    await dialog.getByRole('button', { name: 'Remove discount' }).click();
    await expect(dialog.getByTestId('discount-applied')).toHaveCount(0);
    await expect(dialog.getByTestId('summary-discount')).toHaveCount(0);
    await expect(payButton(dialog, 'Rs 700')).toBeVisible();
    await payButton(dialog, 'Rs 700').click();
    await settle(page, 4000);
    await expect(page.locator('body')).toContainText('Payment successful', { timeout: 30_000 });
    await expectStored(api, inv, { discount: 0, grand: 700, rounded: 700 });
  });

  test('4. refused on the screen: empty, 0, negative, over 100%, more than the bill; the total stays', async () => {
    const inv = await order(api, profile, [['Dal Bhat Veg Set', 2]]); // 700
    made.push(inv);
    const dialog = await openPayment(page, inv);
    const alert = dialog.getByRole('alert').filter({ hasText: /discount|Type/i });
    const unchanged = async () => {
      await expect(dialog.getByTestId('discount-applied')).toHaveCount(0);
      await expect(payButton(dialog, 'Rs 700')).toBeVisible();
    };

    await apply(dialog).click(); // empty
    await expect(alert).toContainText('Type a discount first');
    await unchanged();

    await percentBox(dialog).fill('0');
    await apply(dialog).click();
    await expect(alert).toContainText('more than 0');

    await percentBox(dialog).fill('-5');
    await apply(dialog).click();
    await expect(alert).toContainText('below 0');

    await percentBox(dialog).fill('200');
    await apply(dialog).click();
    await expect(alert).toContainText('cannot exceed 100%');
    await unchanged();

    await dialog.getByRole('radio', { name: 'Amount (Rs)' }).click();
    await amountBox(dialog).fill('-1');
    await apply(dialog).click();
    await expect(alert).toContainText('below 0');

    await amountBox(dialog).fill('701');
    await apply(dialog).click();
    await expect(alert).toContainText('more than the bill (Rs 700)');
    await unchanged();

    // typing again clears the message; the whole bill (Rs 700) is allowed
    await amountBox(dialog).fill('700');
    await expect(alert).toHaveCount(0);
    await apply(dialog).click();
    await expect(dialog.getByTestId('discount-applied')).toHaveText('Discount -Rs 700 (100%)');
    await expect(payButton(dialog, 'Rs 0')).toBeVisible();
    await dialog.getByRole('button', { name: 'Remove discount' }).click();
    await unchanged();
  });

  test('5. refused by the server: an amount over the bill, a negative one, both kinds at once, and the bill stays open', async () => {
    const inv = await order(api, profile, [['Dal Bhat Veg Set', 2]]); // 700
    made.push(inv);
    const customer = String((await bill(api, inv)).customer ?? '');
    const pay = (extra: Record<string, unknown>) =>
      call(api, `${ORDER}.make_invoice`, {
        customer,
        payments: [{ mode_of_payment: 'Cash', amount: 700 }],
        cashier: profile.cashier,
        pos_profile: profile.name,
        owner: profile.owner,
        invoice: inv,
        ...extra,
      });
    await refused(pay({ additionalDiscountAmount: 9999 }), /more than the bill/i);
    await refused(pay({ additionalDiscountAmount: -5 }), /negative|cannot be/i);
    await refused(pay({ additionalDiscount: 10, additionalDiscountAmount: 50 }), /not both|percentage or/i);
    await refused(pay({ additionalDiscount: 200 }), /maximum|exceeds/i);
    expect(Number((await bill(api, inv)).docstatus), 'still unpaid after the refusals').toBe(0);
    // a valid amount goes through and is stored exactly
    await pay({ additionalDiscountAmount: 100 });
    expect(Number((await bill(api, inv)).discount_amount)).toBeCloseTo(100, 2);
    expect(Number((await bill(api, inv)).grand_total)).toBeCloseTo(600, 2);
  });
});
