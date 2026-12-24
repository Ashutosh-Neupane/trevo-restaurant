import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** One working day with three new staff: waiter takes an order, kitchen makes it, cashier is paid, manager checks profit. */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const SECRET = `Tr3vo-${Date.now()}`; // throwaway password for the three test staff
const STAFF = {
  waiter: { email: 'sita.waiter@example.com', first: 'Sita', role: 'Trevo Captain' },
  kitchen: { email: 'hari.kitchen@example.com', first: 'Hari', role: 'Trevo Kitchen' },
  cashier: { email: 'ram.cashier@example.com', first: 'Ram', role: 'Trevo Cashier' },
} as const;
const API = '/api/method/trevo.trevo.api';

async function as(browser: Browser, usr: string, pwd: string, phone = false) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1366, height: 860 } });
  const res = await ctx.request.post('/api/method/login', { form: { usr, pwd } });
  expect(res.ok(), `login ${usr}`).toBeTruthy();
  const page = await ctx.newPage();
  return { ctx, page };
}

async function settle(page: Page, ms = 1200) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

test.describe.serial('a day with three staff', () => {
  test('manager adds three staff and the sample menu', async ({ browser, baseURL }) => {
    const { ctx, page } = await as(browser, creds.manager.usr, creds.manager.pwd);
    for (const s of Object.values(STAFF)) {
      const res = await ctx.request.post(`${API}.trevo_staff.save_staff`, {
        data: { email: s.email, first_name: s.first, role: s.role, password: SECRET, is_new: 1, branch: 'Nepal Street' },
      });
      // already there from an earlier run: reset the password so the next steps can sign in
      if (!res.ok()) {
        const again = await ctx.request.post(`${API}.trevo_staff.save_staff`, {
          data: { email: s.email, first_name: s.first, role: s.role, password: SECRET, is_new: 0, branch: 'Nepal Street' },
        });
        expect(again.ok(), `staff ${s.first}`).toBeTruthy();
      }
    }
    await ctx.request.post(`${API}.trevo_sample.load_sample`, { data: { branch: 'Nepal Street' } });
    await page.goto('/trevo/user');
    await settle(page);
    for (const s of Object.values(STAFF)) await expect(page.getByText(s.first).first()).toBeVisible();
    expect(baseURL).toBeTruthy();
  });

  test('manager closes the old session and opens today', async ({ browser }) => {
    const { page } = await as(browser, creds.manager.usr, creds.manager.pwd);
    await page.goto('/pos/tables');
    await settle(page, 2500);
    const old = page.getByRole('button', { name: 'Close old session' });
    if (await old.isVisible().catch(() => false)) {
      await old.click();
      await settle(page, 2500);
      const dlg = page.locator('[role=dialog]').last();
      for (let i = 0; i < 4; i++) {
        const same = dlg.getByRole('button', { name: 'Same as expected' });
        if (await same.count()) await same.first().click();
      }
      await dlg.getByRole('button', { name: /Close session/ }).click();
      const yes = page.getByRole('button', { name: 'Yes, close it' });
      if (await yes.isVisible({ timeout: 3000 }).catch(() => false)) await yes.click();
      await settle(page, 8000);
      await page.goto('/pos/tables');
      await settle(page, 2000);
    }
    const open = page.getByRole('button', { name: 'Open POS Session' });
    if (await open.isVisible({ timeout: 5000 }).catch(() => false)) {
      await open.click();
      await settle(page, 800);
      await page.locator('button:visible').filter({ hasText: /zero|confirm|Open POS Session/i }).first().click();
      await settle(page, 5000);
    }
    await page.goto('/pos/tables');
    await settle(page, 2000);
    await expect(page.getByRole('button', { name: /^Table Nepal Street T1,/ })).toBeVisible();
  });

  test('waiter Sita takes an order on her phone', async ({ browser }) => {
    const { page } = await as(browser, STAFF.waiter.email, SECRET, true);
    await page.goto('/pos/tables');
    await settle(page, 2000);
    await page.getByRole('button', { name: /^Table Nepal Street T1,/ }).click();
    await settle(page, 1500);
    await page.getByRole('button', { name: 'Add Buff Steam Momo' }).click();
    await settle(page, 800);
    const add = page.getByRole('button', { name: 'Add to Order' });
    if (await add.count()) await add.click();
    await settle(page, 800);
    await page.getByRole('button', { name: /View$/ }).click();
    await settle(page, 1000);
    await page.getByRole('button', { name: 'Send to kitchen', exact: true }).click();
    await settle(page, 3500);
  });

  test('kitchen Hari sees it and marks it ready', async ({ browser }) => {
    const { page } = await as(browser, STAFF.kitchen.email, SECRET);
    await page.goto('/kitchen');
    await settle(page, 2000);
    const card = page.locator('article').filter({ hasText: 'Buff Steam Momo' }).filter({ hasText: 'T1' }).first();
    await expect(card).toBeVisible();
    // Restaurant steps: the cook takes the Frappe Workflow step first; the ticket shows it.
    await card.getByRole('button', { name: 'Start cooking' }).click();
    await expect(card.getByText('Cooking', { exact: true })).toBeVisible({ timeout: 10_000 });
    await card.getByRole('button', { name: 'Ready', exact: true }).click();
    await settle(page, 1500);
  });

  test('cashier Ram takes the money; the bill has 13% VAT included', async ({ browser }) => {
    const { ctx, page } = await as(browser, STAFF.cashier.email, SECRET);
    await page.goto('/pos/orders');
    await settle(page, 2500);
    await page.getByText(/Table (Nepal Street )?T1\b/).first().click();
    await settle(page, 2000);
    await page.getByRole('button', { name: 'Payment', exact: true }).click();
    await settle(page, 1500);
    await page.locator('[role=dialog]').last().getByRole('button', { name: /^Pay / }).click();
    await settle(page, 6000);
    await expect(page.locator('body')).toContainText('Payment successful', { timeout: 30_000 });
    const res = await ctx.request.get('/api/resource/POS Invoice', {
      params: { fields: JSON.stringify(['grand_total', 'net_total', 'total_taxes_and_charges', 'owner']), order_by: 'creation desc', limit: 1 },
    });
    const [bill] = (await res.json()).data as { grand_total: number; net_total: number; total_taxes_and_charges: number }[];
    expect(bill.grand_total).toBeCloseTo(180, 1);
    expect(bill.total_taxes_and_charges).toBeCloseTo(20.71, 1); // 13% of 159.29
  });

  test('manager sees the day in Profit', async ({ browser }) => {
    const { page } = await as(browser, creds.manager.usr, creds.manager.pwd);
    await page.goto('/trevo/reports/daily-pnl');
    await settle(page, 2500);
    await expect(page.getByText(/paid bills, VAT taken out/)).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/Rs 0\b.*paid bills/);
  });
});
