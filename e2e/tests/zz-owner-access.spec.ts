import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Who may open the manager app (/trevo): the owner (Trevo Admin + System Manager, not listed as a manager on any branch)
 * and a branch manager get in; a cashier is told "Access Denied". Found by the random-click tester, which saw the owner
 * turned away from their own app.
 */
type Creds = Record<'owner' | 'manager' | 'cashier', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));

async function open(browser: import('@playwright/test').Browser, who: keyof Creds) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  expect((await ctx.request.post('/api/method/login', { form: creds[who] })).ok(), `${who} login`).toBeTruthy();
  const page = await ctx.newPage();
  await page.goto('/trevo/dashboard');
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  return page;
}

test('the owner opens the manager app, and so does a branch manager', async ({ browser }) => {
  for (const who of ['owner', 'manager'] as const) {
    const page = await open(browser, who);
    await expect(page.getByText(/access denied/i), `${who} is not turned away`).toHaveCount(0);
    await expect(page.getByText('Menu', { exact: true }).first(), `${who} sees the menu link`).toBeVisible();
  }
});

test('a cashier is told Access Denied in the manager app', async ({ browser }) => {
  const page = await open(browser, 'cashier');
  await expect(page.getByText(/access denied/i).first()).toBeVisible();
});
