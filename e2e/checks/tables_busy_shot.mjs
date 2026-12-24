// Copy only: put a running order on two tables, screenshot the Tables screen (phone and desktop), then cancel the orders.
// node e2e/checks/tables_busy_shot.mjs <out-prefix>
import { chromium } from '../node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const B = 'http://trevo-e2e.localhost:8050';
const out = process.argv[2];
const c = JSON.parse(fs.readFileSync(new URL('../creds.json', import.meta.url), 'utf8'));
const b = await chromium.launch();
const api = await b.newContext();
await api.request.post(B + '/api/method/login', { form: c.manager });
const call = async (m, data) => { const r = await api.request.post(`${B}/api/method/${m}`, { data }); const j = await r.json().catch(() => ({})); if (!r.ok()) console.log(m, r.status(), JSON.stringify(j).slice(0, 300)); return j.message; };
const pp = (await (await api.request.get(`${B}/api/method/trevo.trevo_pos.api.getPosProfile`)).json()).message;
const profile = { name: pp.pos_profile, cashier: pp.cashier, owner: pp.owner };
const dishes = [['Coffee', 120], ['Samosa', 60], ['Lassi', 140]].map(([item, rate]) => ({ item, item_name: item, rate }));
const made = [];
for (const [i, table] of ['Nepal Street T2', 'Nepal Street T5'].entries()) {
  const r = await call('trevo.trevo.doctype.trevo_order.trevo_order.sync_order', {
    client_request_id: crypto.randomUUID(), items: dishes.slice(0, i + 2).map((d) => ({ item: d.item, item_name: d.item_name, rate: d.rate, qty: 2 })),
    no_of_pax: 3, pos_profile: profile.name, order_type: 'Dine In', table, customer: '', cashier: profile.cashier, owner: profile.owner,
    mode_of_payment: 'Cash', last_invoice: null, invoice: null, waiter: c.manager.usr,
  });
  if (r?.name) made.push(r.name); else console.log('order refused', String(JSON.stringify(r)).slice(0, 200));
}
for (const [tag, opts] of [['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ['desk', { viewport: { width: 1366, height: 860 } }]]) {
  const ctx = await b.newContext(opts);
  await ctx.request.post(B + '/api/method/login', { form: c.manager });
  const p = await ctx.newPage(); await p.goto(B + '/pos/tables'); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(3500);
  await p.screenshot({ path: `${out}-${tag}.png` }); await ctx.close();
}
for (const n of made) await call('trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', { invoice_id: n, reason: 'Screenshot check' });
console.log('orders made and cancelled:', made.join(', '));
await b.close();
