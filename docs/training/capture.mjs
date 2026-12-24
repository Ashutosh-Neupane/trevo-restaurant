// Takes the screenshots for the training PDF. Run on a throwaway copy only (see make_training.sh).
import { chromium } from '../../e2e/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'shots');
const B = process.env.TRAINING_BASE_URL || 'http://trevo-e2e.localhost:8050';
if (!/e2e|localhost:\d+/.test(B) || /\/\/ury\./.test(B)) throw new Error('Run this on the throwaway copy, not the real site.');
const creds = JSON.parse(fs.readFileSync(path.join(here, '../../e2e/creds.json'), 'utf8'));
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 800 };
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const done = [];
const failed = [];

async function as(who, viewport) {
  const ctx = await browser.newContext({ viewport, hasTouch: viewport === PHONE, deviceScaleFactor: 2 });
  const res = await ctx.request.post(B + '/api/method/login', { form: creds[who] });
  if (!res.ok()) throw new Error('login ' + who);
  return { ctx, page: await ctx.newPage() };
}
const settle = async (p, ms = 1500) => { await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(ms); };
async function shot(p, name) { await p.screenshot({ path: path.join(OUT, name + '.png') }); done.push(name); }
async function step(name, fn) { try { await fn(); } catch (e) { failed.push(name + ': ' + String(e.message).split('\n')[0]); } }

// ---------- manager (desktop)
const m = await as('manager', DESK);
await step('dashboard', async () => { await m.page.goto(B + '/trevo/dashboard'); await settle(m.page, 2500); await shot(m.page, 'dashboard'); });
await step('menu', async () => { await m.page.goto(B + '/trevo/menu'); await settle(m.page, 2500); await shot(m.page, 'menu'); });
await step('dish', async () => { await m.page.getByRole('button', { name: 'Edit Veg Momo' }).click(); await settle(m.page, 1200); await shot(m.page, 'dish'); await m.page.keyboard.press('Escape'); await m.page.waitForTimeout(600); });
await step('courses', async () => { await m.page.getByRole('button', { name: 'Courses', exact: true }).click(); await settle(m.page, 1000); await shot(m.page, 'courses'); await m.page.keyboard.press('Escape'); await m.page.waitForTimeout(600); });
await step('stock', async () => { await m.page.goto(B + '/trevo/stock'); await settle(m.page, 2500); await shot(m.page, 'stock'); });
await step('recipe', async () => { await m.page.goto(B + '/trevo/stock?tab=recipes'); await settle(m.page, 2500); await shot(m.page, 'recipes'); });
await step('settings', async () => { await m.page.goto(B + '/trevo/settings'); await settle(m.page, 2000); await shot(m.page, 'settings'); });
await step('workflow', async () => { await m.page.goto(B + '/trevo/settings/workflow'); await settle(m.page, 2000); await shot(m.page, 'workflow'); });
await step('dayend-settings', async () => { await m.page.goto(B + '/trevo/settings/day-end'); await settle(m.page, 2000); await shot(m.page, 'dayend-settings'); });
await step('sample', async () => { await m.page.goto(B + '/trevo/settings/sample'); await settle(m.page, 2000); await shot(m.page, 'sample'); });
await step('staff', async () => { await m.page.goto(B + '/trevo/user'); await settle(m.page, 2500); await shot(m.page, 'staff'); });
await step('tables-setup', async () => { await m.page.goto(B + '/trevo/table'); await settle(m.page, 2500); await shot(m.page, 'tables-setup'); });
await step('qr', async () => { await m.page.goto(B + '/trevo/qr-codes'); await settle(m.page, 2500); await shot(m.page, 'qr'); });

// ---------- open the session
await step('session', async () => {
  const p = m.page;
  await p.goto(B + '/pos/tables'); await settle(p, 2500);
  const old = p.getByRole('button', { name: 'Close old session' });
  if (await old.isVisible().catch(() => false)) {
    await old.click(); await settle(p, 2500);
    const dlg = p.locator('[role=dialog]').last();
    for (let i = 0; i < 6; i++) { const same = dlg.getByRole('button', { name: 'Same as expected' }); if (await same.count()) await same.first().click(); }
    await dlg.getByRole('button', { name: /Close session/ }).click();
    const yes = p.getByRole('button', { name: 'Yes, close it' });
    if (await yes.isVisible({ timeout: 3000 }).catch(() => false)) await yes.click();
    await settle(p, 8000); await p.goto(B + '/pos/tables'); await settle(p, 2000);
  }
  const open = p.getByRole('button', { name: 'Open POS Session' });
  if (await open.isVisible({ timeout: 5000 }).catch(() => false)) {
    await shot(p, 'open-session');
    await open.click(); await settle(p, 800);
    await shot(p, 'open-session-cash');
    await p.locator('button:visible').filter({ hasText: /zero|confirm|Open POS Session/i }).first().click(); await settle(p, 5000);
  }
});

// ---------- waiter (phone)
const w = await as('waiter', PHONE);
await step('tables', async () => { await w.page.goto(B + '/pos/tables'); await settle(w.page, 2500); await shot(w.page, 'waiter-tables'); });
await step('order', async () => {
  const p = w.page;
  await p.getByRole('button', { name: /^Table Nepal Street T1,/ }).click(); await settle(p, 1800); await shot(p, 'waiter-menu');
  await p.getByRole('button', { name: 'Add Buff Steam Momo' }).click(); await settle(p, 900);
  const add = p.getByRole('button', { name: 'Add to Order' }); if (await add.count()) await add.click();
  await settle(p, 900);
  await p.getByRole('button', { name: 'Add Mango Lassi' }).click().catch(() => {}); await settle(p, 900);
  const add2 = p.getByRole('button', { name: 'Add to Order' }); if (await add2.count()) await add2.click();
  await settle(p, 700); await shot(p, 'waiter-added');
  await p.getByRole('button', { name: /View$/ }).click(); await settle(p, 1000); await shot(p, 'waiter-cart');
  await p.getByRole('button', { name: 'Send to kitchen', exact: true }).click(); await settle(p, 3500); await shot(p, 'waiter-sent');
});

// ---------- kitchen (desktop)
const k = await as('kitchen', DESK);
await step('kitchen', async () => {
  const p = k.page; await p.goto(B + '/kitchen'); await settle(p, 2500); await shot(p, 'kitchen');
  const card = p.locator('article').filter({ hasText: 'Buff Steam Momo' }).first();
  await card.getByRole('button', { name: 'Start cooking' }).click(); await settle(p, 1500); await shot(p, 'kitchen-cooking');
  await card.getByRole('button', { name: 'Ready', exact: true }).click(); await settle(p, 1500); await shot(p, 'kitchen-ready');
});

// ---------- cashier (desktop)
const c = await as('cashier', DESK);
await step('orders', async () => { const p = c.page; await p.goto(B + '/pos/orders'); await settle(p, 2500); await shot(p, 'cashier-orders'); });
await step('pay', async () => {
  const p = c.page;
  await p.getByText(/Table (Nepal Street )?T1\b/).first().click(); await settle(p, 2000); await shot(p, 'cashier-bill');
  await p.getByRole('button', { name: 'Payment', exact: true }).click(); await settle(p, 1500); await shot(p, 'cashier-payment');
  await p.locator('[role=dialog]').last().getByRole('button', { name: /^Pay / }).click(); await settle(p, 6000); await shot(p, 'cashier-paid');
});

// ---------- reports and day end (manager)
await step('profit', async () => { await m.page.goto(B + '/trevo/reports/daily-pnl'); await settle(m.page, 3000); await shot(m.page, 'profit'); });
await step('sales', async () => { await m.page.goto(B + '/trevo/reports/today-sales'); await settle(m.page, 3000); await shot(m.page, 'today-sales'); });
await step('count', async () => {
  const p = m.page; await p.goto(B + '/trevo/stock'); await settle(p, 2500);
  await p.getByRole('button', { name: /Count/ }).first().click(); await settle(p, 1200); await shot(p, 'stock-count');
});

await browser.close();
fs.writeFileSync(path.join(OUT, '_report.json'), JSON.stringify({ done, failed }, null, 1));
console.log('shots:', done.length, 'failed:', failed.length); failed.forEach((f) => console.log(' -', f));
