// Monkey tester: clicks and types at random, then lists every error it caused.
// Throwaway copy only. Usage: node monkey.mjs [seconds=120] [seed=1] [who=manager]     MONKEY_SIZE=phone|tablet|desk
// Besides errors it finds frozen screens: the page blocked with no dialog open, a dialog that never goes away,
// a page that stays on "Loading" for 20 s.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const B = process.env.E2E_BASE_URL || 'http://trevo-e2e.localhost:8050';
if (/\/\/ury\./.test(B) || !/e2e/.test(B)) throw new Error('Monkey runs only on the throwaway copy (trevo-e2e.localhost).');
const SECONDS = Number(process.argv[2] || 120);
let seed = Number(process.argv[3] || 1);
const WHO = process.argv[4] || 'manager';
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const creds = JSON.parse(fs.readFileSync(new URL('./creds.json', import.meta.url), 'utf8'));

const MANAGER_PAGES = ['/trevo/dashboard', '/trevo/menu', '/trevo/stock', '/trevo/table', '/trevo/room', '/trevo/pos-profile', '/trevo/user', '/trevo/branch', '/trevo/production-unit', '/trevo/aggregator', '/trevo/qr-codes', '/trevo/guest-accounts',
  '/trevo/settings', '/trevo/settings/day-end', '/trevo/settings/offers', '/trevo/settings/guest-points', '/trevo/settings/tax', '/trevo/settings/ready', '/trevo/settings/start', '/trevo/settings/guest-ordering', '/trevo/settings/import-menu', '/trevo/settings/sample', '/trevo/settings/workflow', '/trevo/settings/payments', '/trevo/settings/report-access',
  '/trevo/reports', '/trevo/reports/today-sales', '/trevo/reports/daywise-sales', '/trevo/reports/daywise-invoices', '/trevo/reports/month-wise-sales', '/trevo/reports/time-wise-sales', '/trevo/reports/service-wise-sales', '/trevo/reports/cancelled-invoices', '/trevo/reports/average-bill-value', '/trevo/reports/item-wise-sales', '/trevo/reports/customer-data', '/trevo/reports/repeated-customers', '/trevo/reports/employee-sales', '/trevo/reports/daily-pnl',
  '/trevo/reports/ird/sales', '/trevo/reports/ird/sales-return', '/trevo/reports/ird/cancellation', '/trevo/reports/ird/materialized', '/trevo/reports/ird/vat-summary'];
// guest: no login. The QR address of one table is made by the manager first (see below).
const START = {
  manager: [...MANAGER_PAGES, '/pos/tables', '/pos/orders', '/kitchen'],
  owner: [...MANAGER_PAGES],
  waiter: ['/pos/tables', '/pos/orders', '/pos/dashboard'],
  cashier: ['/pos/orders', '/pos/tables', '/pos/dashboard'],
  kitchen: ['/kitchen'],
  guest: [],
}[WHO];
const TEXTS = ['Momo', '12', '0', '-5', '99999999', '', ' ', '<b>x</b>', 'a'.repeat(200), 'नेपाल', "'; drop table--"];
const SKIP = /log ?out|sign ?out|delete site|erase|reset all|wipe|remove sample/i;

const browser = await chromium.launch();
const SIZES = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desk: { width: 1280, height: 800 } };
const SIZE = process.env.MONKEY_SIZE || pick(Object.keys(SIZES));
const ctx = await browser.newContext({ viewport: SIZES[SIZE], hasTouch: SIZE !== 'desk' });
// Open the till first (as the manager), so the cashier and the waiter reach the real order and payment screens.
{
  const boss = await browser.newContext();
  await boss.request.post(B + '/api/method/login', { form: creds.manager });
  const get = async (m) => ((await (await boss.request.get(B + '/api/method/' + m)).json()).message);
  const prof = await get('trevo.trevo_pos.api.getPosProfile');
  let till = await get('trevo.trevo.api.trevo_closing.get_till_session');
  const today = new Date().toISOString().slice(0, 10);
  if (till && till.name) {
    const opened = (await (await boss.request.get(B + '/api/resource/POS Opening Entry/' + encodeURIComponent(till.name))).json()).data;
    if (String(opened.posting_date).slice(0, 10) !== today) {
      // a copy of the real site carries an old till: close it the way the Close screen does
      const summ = (await (await boss.request.get(B + '/api/method/trevo.trevo.api.trevo_closing.get_closing_summary', { params: { pos_opening_entry: till.name } })).json()).message;
      const counted = Object.fromEntries(summ.payments.map((p) => [p.mode_of_payment, p.expected_amount]));
      let res = (await (await boss.request.post(B + '/api/method/trevo.trevo.api.trevo_closing.close_session', { data: { pos_opening_entry: till.name, counted: JSON.stringify(counted), bills: summ.bills } })).json()).message;
      for (let i = 0; i < 40 && res && res.status === 'Queued'; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        res = (await (await boss.request.get(B + '/api/method/trevo.trevo.api.trevo_closing.get_closing_status', { params: { name: res.name } })).json()).message;
      }
      till = null;
    }
  }
  if (prof && !(till && till.name)) {
    await boss.request.post(B + '/api/method/trevo.trevo_pos.api.create_pos_opening_entry', { data: { pos_profile: prof.pos_profile, company: prof.company, balance_details: [{ mode_of_payment: 'Cash', opening_amount: 500 }] } });
  }
}
if (WHO === 'guest') {
  // a guest holds only the table's QR link: the manager makes it, then the monkey works as a person with no login
  const boss = await browser.newContext();
  await boss.request.post(B + '/api/method/login', { form: creds.manager });
  const t = await boss.request.post(B + '/api/method/trevo.trevo.api.self_ordering.generate_qr_token', { data: { profile: 'Nepal Street QR', table: process.env.E2E_TABLE || 'Nepal Street T5' } });
  const token = (await t.json()).message;
  if (!token) throw new Error('no QR token for the guest');
  await boss.request.post(B + '/api/method/trevo.trevo.api.trevo_guest_orders.open_table_for_guests', { data: { table: process.env.E2E_TABLE || 'Nepal Street T5' } }).catch(() => undefined);
  START.push('/order?t=' + token);
} else {
  const login = await ctx.request.post(B + '/api/method/login', { form: creds[WHO] });
  if (!login.ok()) throw new Error('login failed');
}
const page = await ctx.newPage();

const problems = new Map();
const note = (kind, text, where) => { const k = `${kind}|${text}`.slice(0, 300); if (!problems.has(k)) problems.set(k, { kind, text: text.slice(0, 400), where, n: 0 }); problems.get(k).n++; };
page.on('pageerror', (e) => note('page error', e.message, page.url()));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource.*(40[134])/.test(m.text())) note('console error', m.text(), page.url()); });
page.on('response', async (r) => {
  if (!r.url().startsWith(B)) return;
  if (r.status() >= 500) note('server error ' + r.status(), r.url().replace(B, '').split('?')[0], page.url());
  else if (r.status() === 417 && r.url().includes('/api/method/')) {
    const t = await r.text().catch(() => '');
    const m = /"exception":"([^"]{0,160})/.exec(t);
    note('api refused (417)', r.url().replace(B, '').split('?')[0] + ' -> ' + (m ? m[1] : t.slice(0, 120)), page.url());
  }
});
page.on('dialog', (d) => d.dismiss().catch(() => {}));

const end = Date.now() + SECONDS * 1000;
let actions = 0;
const LOADING = /^(loading|checking pos status)[.…]*$/i;
// what blocks the page: a body with pointer-events none (left behind by a menu or dialog) and nothing open on top
const blocked = () => page.evaluate(() => {
  const open = document.querySelector('[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]');
  return getComputedStyle(document.body).pointerEvents === 'none' && !open;
}).catch(() => false);
const dialogTitle = () => page.locator('[role=dialog]:visible,[role=alertdialog]:visible').first().innerText({ timeout: 300 }).then((t) => t.split('\n')[0].slice(0, 60)).catch(() => '');
let sameDialog = '', dialogFor = 0;
while (Date.now() < end) {
  try {
    if (actions % 25 === 0 || !page.url().startsWith(B)) { await page.goto(B + pick(START), { timeout: 20000 }); await page.waitForTimeout(1200); }
    const targets = await page.locator('button:visible, a[href]:visible, [role=tab]:visible, [role=switch]:visible, [role=checkbox]:visible, input:visible, textarea:visible, [role=combobox]:visible').all();
    if (!targets.length) {
      // a slow server is not a broken page: give "Loading..." up to 20 s before calling it stuck
      const shown = ((await page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      if (LOADING.test(shown) || /loading/i.test(shown) && shown.length < 80) {
        const t = Date.now();
        while (Date.now() - t < 20000 && !(await page.locator('button:visible, a[href]:visible').count())) await page.waitForTimeout(500);
        if (await page.locator('button:visible, a[href]:visible').count()) continue;
        note('stuck loading (20 s)', shown.slice(0, 120), page.url()); actions++; await page.goto(B + pick(START)); continue;
      }
      note('nothing to click', ((await page.locator('body').innerText().catch(() => '')) || '(blank)').replace(/\s+/g, ' ').slice(0, 120), page.url()); actions++; await page.goto(B + pick(START)); continue; }
    const el = pick(targets);
    const label = ((await el.innerText({ timeout: 800 }).catch(() => '')) + ' ' + ((await el.getAttribute('aria-label').catch(() => '')) || '')).trim();
    if (SKIP.test(label)) continue;
    const tag = await el.evaluate((n) => n.tagName.toLowerCase() + ':' + (n.getAttribute('type') || ''));
    if (tag.startsWith('input') || tag.startsWith('textarea')) {
      if (/file|checkbox|radio/.test(tag)) await el.click({ timeout: 1500 }).catch(() => {});
      else await el.fill(pick(TEXTS), { timeout: 1500 }).catch(() => {});
    } else await el.click({ timeout: 1500 });
    if (rnd() < 0.2) await page.keyboard.press(pick(['Escape', 'Enter', 'Tab']));
    await page.waitForTimeout(250);
    const blank = await page.evaluate(() => document.body.innerText.trim().length < 5);
    if (blank) note('blank screen', 'page shows nothing', page.url());
    const crash = await page.getByText(/something went wrong|unexpected error|application error/i).count();
    if (crash) note('error screen', 'a crash message is shown', page.url());
    if (await blocked()) {
      await page.waitForTimeout(1500); // a closing menu clears it within a moment; a frozen page does not
      if (await blocked()) { note('frozen page', `blocked with no dialog open, after tapping "${label.slice(0, 50)}"`, page.url()); await page.goto(B + pick(START)); }
    }
    const d = await dialogTitle();
    if (d && d === sameDialog) dialogFor++; else { sameDialog = d; dialogFor = 0; }
    if (d && dialogFor === 12) {
      await page.keyboard.press('Escape'); await page.waitForTimeout(500);
      const close = page.locator('[role=dialog] button:visible').filter({ hasText: /^(close|cancel|done|keep|no|back)$/i }).first();
      if (await dialogTitle() === d && await close.count()) await close.click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(500);
      if (await dialogTitle() === d) note('stuck dialog', `"${d}" cannot be closed (Escape and its close button)`, page.url());
    }
  } catch (e) { if (process.env.MONKEY_DEBUG) console.log('swallowed:', String(e).split('\n')[0].slice(0, 200)); /* the target moved or vanished: normal for a monkey */ }
  actions++;
}
await browser.close();
console.log(`monkey (${WHO}, ${SIZE}, seed ${process.argv[3] || 1}): ${actions} actions, ${problems.size} different problems`);
for (const p of problems.values()) console.log(`- [${p.kind}] x${p.n} ${p.text}\n    at ${p.where.replace(B, '')}`);
process.exitCode = problems.size ? 1 : 0;
