// Second pass: screens that need the day's sales to exist (dashboard, day-end check).
import { chromium } from '../../e2e/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'shots');
const B = process.env.TRAINING_BASE_URL || 'http://trevo-e2e.localhost:8050';
if (/\/\/ury\./.test(B)) throw new Error('Run this on the throwaway copy, not the real site.');
const creds = JSON.parse(fs.readFileSync(path.join(here, '../../e2e/creds.json'), 'utf8'));
const API = B + '/api/method/trevo.trevo.api.trevo_stock.';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
await ctx.request.post(B + '/api/method/login', { form: creds.manager });
const p = await ctx.newPage();
const settle = async (ms = 1500) => { await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(ms); };
const shot = (n) => p.screenshot({ path: path.join(OUT, n + '.png') });
const failed = [];
const step = async (n, fn) => { try { await fn(); } catch (e) { failed.push(n + ': ' + String(e.message).split('\n')[0]); } };

await step('dashboard', async () => { await p.goto(B + '/trevo/dashboard'); await settle(3000); await shot('dashboard'); });
// switch the day-end check on, count the shelf with a small shortfall, then show the result
await step('dayend', async () => {
  // plain fetch: the API calls below need no CSRF token this way
  const login = await fetch(B + '/api/method/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(creds.manager) });
  const cookie = login.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
  const call = async (name, body, get) => {
    const r = await fetch(API + name + (get ? '?' + new URLSearchParams(body) : ''), { method: get ? 'GET' : 'POST', headers: { cookie, 'content-type': 'application/json' }, body: get ? undefined : JSON.stringify(body) });
    if (!r.ok) throw new Error(name + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return (await r.json()).message;
  };
  await call('set_day_end_check', { on: 1 });
  const stock = await call('get_stock', { branch: 'Nepal Street' }, true);
  const bought = stock.ingredients.filter((i) => !i.made && i.qty > 0); // a copy of a real site can hold negative stock; it cannot be counted as below zero
  const counts = bought.map((i, n) => ({ item: i.item, qty: n === 1 ? Math.round(i.qty * 0.93) : n === 3 ? Math.round(i.qty * 0.97) : i.qty }));
  await call('count_stock', { counts: JSON.stringify(counts), branch: 'Nepal Street' });
  await p.goto(B + '/trevo/stock'); await settle(2500);
  await p.getByRole('tab', { name: 'Day-end check' }).click(); await settle(2000); await shot('dayend-check');
});
await browser.close();
console.log('failed:', failed.length); failed.forEach((f) => console.log(' -', f));
