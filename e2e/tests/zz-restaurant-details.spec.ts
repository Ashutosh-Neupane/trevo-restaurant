import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Branches → a branch → Restaurant info: the PAN, the tax-office (IRD) block, the kitchen-ticket prefix and the own
 * tax-invoice numbers are saved from this one page, even when they are the ONLY thing that changed. A page that said
 * "No changes" for them would lose the owner's work without a word. Runs last (zz-) because it edits the copy.
 */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const RUN = Date.now().toString(36).toUpperCase();

async function manager(page: Page) {
  expect((await page.request.post('/api/method/login', { form: creds.manager })).ok(), 'manager login').toBeTruthy();
}
async function details(page: Page, branch: string) {
  const r = await page.request.get('/api/method/trevo.trevo.api.trevo_restaurant_details.get_details', { params: { branch } });
  expect(r.ok()).toBeTruthy();
  return ((await r.json()) as { message: { pan: string; series: { kot_prefix: string; own_tax_series: number }; tax_office: { environment: string; user_name: string; has_password: boolean; auto_sync: number } | null } }).message;
}

test('only the kitchen-ticket prefix and the own-tax-series switch changed: it is saved, not "No changes"', async ({ page }) => {
  await manager(page);
  await page.goto('/trevo/branch');
  const row = page.getByRole('row').filter({ hasText: 'Cafe' }).first().or(page.getByRole('row').nth(1));
  const branch = ((await row.locator('td').first().textContent()) || '').trim();
  await row.getByTitle('Edit Branch').click();
  await expect(page.getByLabel('Kitchen Ticket Prefix')).toBeVisible({ timeout: 20_000 });
  const before = await details(page, branch);
  const prefix = `Q${RUN}-KOT-`.slice(0, 18);
  await page.getByLabel('Kitchen Ticket Prefix').fill(prefix);
  await page.getByRole('switch', { name: /own tax-invoice numbers/ }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Branch saved successfully')).toBeVisible({ timeout: 20_000 });
  const after = await details(page, branch);
  expect(after.series.kot_prefix).toBe(prefix);
  expect(after.series.own_tax_series).toBe(before.series.own_tax_series ? 0 : 1);
});

test('the PAN and the tax-office block: typed once on this page, password never shown again', async ({ page }) => {
  await manager(page);
  await page.goto('/trevo/branch');
  const row = page.getByRole('row').nth(1);
  const branch = ((await row.locator('td').first().textContent()) || '').trim();
  await row.getByTitle('Edit Branch').click();
  await expect(page.getByLabel('PAN (tax ID)')).toBeVisible({ timeout: 20_000 });
  const pan = String(200000000 + (Date.now() % 700000000));
  await page.getByLabel('PAN (tax ID)').fill(pan);
  const block = page.getByText('Tax office (IRD)', { exact: true });
  if (await block.count()) {
    // trevo_compliance is installed: its setup is on this page
    await page.getByLabel('Tax-office user name').fill(`ird${RUN}`);
    await page.getByLabel('Tax-office password').fill('Secret-1234');
  }
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Branch saved successfully')).toBeVisible({ timeout: 20_000 });
  const after = await details(page, branch);
  expect(after.pan).toBe(pan);
  if (after.tax_office) {
    expect(after.tax_office.user_name).toBe(`ird${RUN}`);
    expect(after.tax_office.has_password).toBe(true);
    expect(JSON.stringify(after)).not.toContain('Secret-1234');
    // the password box is empty when the page is opened again
    await page.reload();
    await page.getByRole('row').nth(1).getByTitle('Edit Branch').click();
    await expect(page.getByLabel('Tax-office password')).toHaveValue('', { timeout: 20_000 });
  }
});
