// Third pass: the Fonepay screens. Run on the throwaway copy only (see make_training.sh).
// Fonepay is pretended in the browser (the QR below is an example and cannot be paid): nothing leaves the machine.
import { chromium } from '../../e2e/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'shots');
const B = process.env.TRAINING_BASE_URL || 'http://trevo-e2e.localhost:8050';
if (!/e2e|localhost:\d+/.test(B) || /\/\/ury\./.test(B)) throw new Error('Run this on the throwaway copy, not the real site.');
const creds = JSON.parse(fs.readFileSync(path.join(here, '../../e2e/creds.json'), 'utf8'));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
await ctx.request.post(B + '/api/method/login', { form: creds.manager });
const p = await ctx.newPage();
const settle = async (ms = 1500) => { await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(ms); };
const shot = (n) => p.screenshot({ path: path.join(OUT, n + '.png') });
const failed = [];
const step = async (n, fn) => { try { await fn(); } catch (e) { failed.push(n + ': ' + String(e.message).split('\n')[0]); } };

await step('fonepay-settings', async () => {
  // Fonepay is one merchant account for the whole site: the owner (or a manager of every branch) saves it, not a one-branch manager
  const octx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await octx.request.post(B + '/api/method/login', { form: creds.owner });
  const p = await octx.newPage();
  const settle = async (ms = 1500) => { await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(ms); };
  await p.goto(B + '/trevo/settings/payments'); await settle(2000);
  const on = p.getByRole('switch', { name: /fonepay/i });
  if ((await on.getAttribute('aria-checked')) !== 'true') { await on.click(); await settle(400); }
  await p.locator('#fp-merchant').fill('YOUR-MERCHANT-CODE');
  await p.locator('#fp-user').fill('your-api-username');
  await p.locator('#fp-pass').fill('example-password');
  await p.locator('#fp-secret').fill('example-secret');
  const tm = p.getByRole('switch', { name: 'Test mode' });
  if ((await tm.getAttribute('aria-checked')) !== 'true') { await tm.click(); await settle(400); }
  await p.locator('#fp-test-url').fill('https://test-address-from-your-bank.example/api');
  await p.getByRole('button', { name: 'Save', exact: true }).click(); await settle(1500);
  await p.reload(); await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(2000);
  await p.locator('#fp-merchant').scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(500); // show the Fonepay form, not only the list of ways to pay
  await p.screenshot({ path: path.join(OUT, 'fonepay-settings.png') });
  await octx.close();
});

// A bill on table T1, then the payment screen with the pretend Fonepay.
await step('fonepay-order', async () => {
  await p.goto(B + '/pos/tables'); await settle(2500);
  await p.getByRole('button', { name: /^Table Nepal Street T1,/ }).click(); await settle(1500);
  await p.getByRole('button', { name: /^(Add )?Buff Steam Momo/ }).first().click(); await settle(800);
  const add = p.getByRole('button', { name: 'Add to Order' }); if (await add.count()) await add.click(); await settle(800);
  const v = p.getByRole('button', { name: /View$/ }); if (await v.count()) await v.click(); await settle(800);
  const sk = p.getByRole('button', { name: 'Send to kitchen', exact: true }); if (await sk.count()) await sk.click(); await settle(3000);
});

let offline = false;
const qrImage = 'TREVO EXAMPLE QR - NOT PAYABLE';
await p.route('**/api/method/trevo.trevo.api.trevo_fonepay.create_qr', (r) => r.fulfill({ json: { message: { prn: 'EXAMPLE-1', qr_message: qrImage, ws_url: null, amount: 100, expires_in: 285 } } }));
await p.route('**/api/method/trevo.trevo.api.trevo_fonepay.check_status', (r) => r.fulfill({ json: { message: offline ? { status: 'Pending', unverified: 1, message: 'down' } : { status: 'Pending' } } }));
await p.route('**/api/method/trevo.trevo.api.trevo_fonepay.cancel_qr', (r) => r.fulfill({ json: { message: { status: 'Cancelled' } } }));

await step('fonepay-payment', async () => {
  await p.goto(B + '/pos/orders'); await settle(2500);
  await p.getByText(/Table (Nepal Street )?T1\b/).first().click(); await settle(2000);
  await p.getByRole('button', { name: 'Payment', exact: true }).click(); await settle(1500);
  const dlg = p.locator('[role=dialog]').last();
  if (!(await dlg.getByLabel(/fonepay/i).count())) {
    const fields = await dlg.locator('input').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.id || e.name));
    throw new Error('no Fonepay field in the Payment dialog; its fields: ' + JSON.stringify(fields) + '; text: ' + (await dlg.innerText()).replace(/\s+/g, ' ').slice(0, 160));
  }
  await dlg.getByLabel(/fonepay/i).first().fill('100'); await settle(500);
  await shot('fonepay-payment');
  await dlg.getByRole('button', { name: /Show Fonepay QR/ }).click(); await settle(1500);
  await shot('fonepay-qr');
  offline = true; await p.waitForTimeout(3800); await shot('fonepay-offline');
  await p.getByRole('button', { name: 'Close Fonepay QR' }).click(); await settle(500);
});

await browser.close();
console.log('failed:', failed.length); failed.forEach((f) => console.log(' -', f));
