import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * A group of cafes with no kitchen: the owner adds three branches in one step each, staff sign in to their own
 * branch, sell cakes and bottles, leave one order unpaid, and close the day. The unpaid order is cancelled by the
 * closing and its table freed; "bring them back" undoes it. Then the books: every Sales Invoice of a branch sits on
 * that branch's cost center and warehouse, totals match, and no branch can see another's data.
 * One site is one company and one PAN: a branch with its own PAN is refused (step 9).
 * Runs last (zz-) because it adds branches to the copy.
 */
type Creds = Record<'owner', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const RUN = Date.now().toString(36).slice(-4).toUpperCase();
const CAFES = [`Lake ${RUN}`, `Hill ${RUN}`, `Town ${RUN}`];
const SECRET = `Tr3vo-cafes-${Date.now()}`;
const ORDER = 'trevo.trevo.doctype.trevo_order.trevo_order';
const CLOSING = 'trevo.trevo.api.trevo_closing';
const PRICE: Record<string, number> = { 'Chocolate Cake Slice': 220, 'Cheesecake Slice': 260, 'Water 1L Bottle': 40, Cappuccino: 200 };

type Doc = Record<string, unknown> & { name: string };
type Who = { ctx: APIRequestContext; user: string; profile: { name: string; cashier: string; owner: string; company: string } };
const staff: Record<string, { cashier: Who; waiter: Who; made: Record<string, string> }> = {};
let owner: Who;

function words(body: string): string {
  try {
    const j = JSON.parse(body) as { _server_messages?: string; exception?: string };
    if (j._server_messages) return (JSON.parse(j._server_messages) as string[]).map((m) => (JSON.parse(m) as { message: string }).message).join(' | ');
    return j.exception ?? body.slice(0, 300);
  } catch {
    return body.slice(0, 300);
  }
}
async function call(ctx: APIRequestContext, method: string, data?: Record<string, unknown>, how: 'GET' | 'POST' = 'POST') {
  const url = `/api/method/${method}`;
  // A payment can meet the background job that posts the previous bill: the database picks one and rolls it back
  // whole (nothing half saved). Pressing Pay again is the remedy, so do the same once or twice.
  for (let attempt = 1; ; attempt++) {
    const res = how === 'GET' ? await ctx.get(url, { params: data as Record<string, string> }) : await ctx.post(url, { data: data ?? {} });
    const body = await res.text();
    if (!res.ok() && /QueryDeadlockError|Deadlock found/.test(body) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 700));
      continue;
    }
    if (!res.ok()) throw new Error(`${method} ${res.status()}: ${words(body)}`);
    return (JSON.parse(body) as { message: unknown }).message;
  }
}
async function refused(p: Promise<unknown>, re: RegExp) {
  const err = await p.then(() => null, (e: Error) => e);
  expect(err, `should be refused (${re})`).not.toBeNull();
  expect(err!.message).toMatch(re);
}
async function signIn(browser: Browser, usr: string, pwd: string): Promise<Who> {
  const ctx = (await browser.newContext()).request;
  expect((await ctx.post('/api/method/login', { form: { usr, pwd } })).ok(), `login ${usr}`).toBeTruthy();
  const p = (await call(ctx, 'trevo.trevo_pos.api.getPosProfile', undefined, 'GET')) as Record<string, unknown>;
  return { ctx, user: usr, profile: { name: String(p.pos_profile ?? ''), cashier: String(p.cashier ?? ''), owner: String(p.owner ?? ''), company: String(p.company ?? '') } };
}
async function doc(who: Who, doctype: string, name: string): Promise<Doc> {
  const res = await who.ctx.get(`/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`);
  expect(res.ok(), `${doctype} ${name}: ${res.status()}`).toBeTruthy();
  return ((await res.json()) as { data: Doc }).data;
}
async function list(who: Who, doctype: string, filters: unknown[], fields: string[] = ['name']): Promise<Doc[]> {
  const res = await who.ctx.get(`/api/resource/${encodeURIComponent(doctype)}`, {
    params: { filters: JSON.stringify(filters), fields: JSON.stringify(fields), limit_page_length: '500' },
  });
  expect(res.ok(), `list ${doctype}: ${res.status()}`).toBeTruthy();
  return ((await res.json()) as { data: Doc[] }).data;
}
async function order(who: Who, dishes: [string, number][], table?: string): Promise<string> {
  const res = (await call(who.ctx, `${ORDER}.sync_order`, {
    client_request_id: crypto.randomUUID(),
    items: dishes.map(([item, qty]) => ({ item, item_name: item, rate: PRICE[item], qty })),
    no_of_pax: 2, pos_profile: who.profile.name, order_type: table ? 'Dine In' : 'Take Away', table, customer: '',
    cashier: who.profile.cashier, owner: who.profile.owner, mode_of_payment: 'Cash', last_invoice: null, invoice: null, waiter: who.user,
  })) as { name?: string };
  if (!res?.name) throw new Error(`sync_order refused: ${JSON.stringify(res).slice(0, 200)}`);
  return res.name;
}
async function pay(who: Who, invoice: string, amount: number, mode = 'Cash') {
  const bill = await doc(who, 'POS Invoice', invoice);
  return call(who.ctx, `${ORDER}.make_invoice`, {
    customer: bill.customer, payments: [{ mode_of_payment: mode, amount }], cashier: who.profile.cashier,
    pos_profile: who.profile.name, owner: who.profile.owner, table: bill.restaurant_table || undefined, invoice,
  });
}

test.describe.serial('three cafes with no kitchen', () => {
  test.setTimeout(180_000);

  test('1. the owner adds three branches in one step each; each gets its own books, stock room, tables, menu and counter', async ({ browser }) => {
    owner = await signIn(browser, creds.owner.usr, creds.owner.pwd).catch(async () => {
      const ctx = (await browser.newContext()).request;
      await ctx.post('/api/method/login', { form: creds.owner });
      return { ctx, user: creds.owner.usr, profile: { name: '', cashier: '', owner: '', company: '' } } as Who;
    });
    // everything is served from the counter: no kitchen at all
    await call(owner.ctx, 'trevo.trevo.api.trevo_sample.load_sample', { branch: 'Nepal Street', kind: 'cafe', kitchen: 0 });
    for (const dish of Object.keys(PRICE)) await call(owner.ctx, 'trevo.trevo.api.trevo_counter_items.set_needs_kitchen', { item: dish, kitchen: 0, branch: 'Nepal Street' });
    for (const name of CAFES) {
      const r = (await call(owner.ctx, 'trevo.trevo.api.trevo_branches.add_branch', { branch_name: name, tables: 4 })) as Record<string, unknown>;
      expect(r.kitchens, 'no kitchen is made').toBe(0);
      expect(r.tables).toBe(4);
      expect(String(r.cost_center)).toContain(name);
      const tables = await list(owner, 'Trevo Table', [['branch', '=', name]]);
      expect(tables.length).toBe(4);
      const counter = await doc(owner, 'POS Profile', name);
      expect(counter.branch).toBe(name);
      expect(counter.cost_center).toBe(r.cost_center);
      expect(counter.warehouse).toBe(r.warehouse);
      expect(await list(owner, 'Trevo Production Unit', [['branch', '=', name]])).toHaveLength(0);
      expect(((await doc(owner, 'Trevo Menu', String(r.menu))).items as unknown[]).length).toBeGreaterThan(10);
      staff[name] = { made: r as Record<string, string>, cashier: undefined as unknown as Who, waiter: undefined as unknown as Who };
    }
    await refused(call(owner.ctx, 'trevo.trevo.api.trevo_branches.add_branch', { branch_name: CAFES[0] }), /already exists/);
    await refused(call(owner.ctx, 'trevo.trevo.api.trevo_branches.add_branch', { branch_name: '<script>' }), /short name/);
    const prefixes = new Set(CAFES.map((n) => String(staff[n].made.invoice_prefix)));
    expect(prefixes.size, 'every branch has its own bill prefix').toBe(3);
    expect(new Set(CAFES.map((n) => String(staff[n].made.aggregator_prefix))).size, 'every branch has its own delivery-app prefix').toBe(3);
    expect(new Set(CAFES.map((n) => String(staff[n].made.kot_prefix))).size, 'every branch has its own kitchen-ticket prefix').toBe(3);
    for (const n of CAFES) {
      const counter = await doc(owner, 'POS Profile', n);
      expect(counter.custom_kot_naming_series).toBe(staff[n].made.kot_prefix);
      expect(Number(counter.restaurant_prefix), 'its tax invoices count on their own').toBe(1);
    }
  });

  test('2. staff of each cafe sign in to their own branch only', async ({ browser }) => {
    for (const [i, name] of CAFES.entries()) {
      for (const [role, key] of [['Trevo Cashier', 'cashier'], ['Trevo Captain', 'waiter']] as const) {
        const email = `${key}.${i}.${RUN.toLowerCase()}@example.com`;
        await call(owner.ctx, 'trevo.trevo.api.trevo_staff.save_staff', { email, first_name: `${key}${i}`, role, password: SECRET, is_new: 1, branch: name });
        const who = await signIn(browser, email, SECRET);
        expect(who.profile.name, `${email} works in ${name}`).toBe(name);
        const p = (await call(who.ctx, 'trevo.trevo_pos.api.getPosProfile', undefined, 'GET')) as { has_kitchen?: boolean };
        expect(p.has_kitchen, `${name} has no kitchen, so the POS hides it`).toBe(false);
        staff[name][key] = who;
      }
    }
  });

  test('2b. each cafe buys its own stock: cakes and bottles by the piece, coffee and tea as ingredients, into its own stock room', async () => {
    const names = ['Chocolate Cake Slice (bought)', 'Cheesecake Slice (bought)', 'Water 1L Bottle (bought)', 'Coffee powder', 'Milk', 'Sugar'];
    const items = await list(owner, 'Item', [['item_name', 'in', names]], ['name', 'item_name']);
    const code = Object.fromEntries(items.map((i) => [String(i.item_name), String(i.name)]));
    for (const n of names) expect(code[n], `${n} is in the sample`).toBeTruthy();
    for (const name of CAFES) {
      const m = staff[name].made;
      const lines = [
        { item: code['Chocolate Cake Slice (bought)'], qty: 12, price: 100 },
        { item: code['Cheesecake Slice (bought)'], qty: 12, price: 120 },
        { item: code['Water 1L Bottle (bought)'], qty: 24, price: 20 },
        { item: code['Coffee powder'], qty: 1, price: 2400 },
        { item: code.Milk, qty: 10, price: 110 },
        { item: code.Sugar, qty: 2, price: 120 },
      ];
      await call(owner.ctx, 'trevo.trevo.api.trevo_stock.add_purchase', { lines: JSON.stringify(lines), branch: name, paid: 1, with_vat: 0 });
      const bins = await list(owner, 'Bin', [['warehouse', '=', m.warehouse]], ['item_code', 'actual_qty', 'valuation_rate']);
      const qty = (n: string) => Number(bins.find((b) => b.item_code === code[n])?.actual_qty ?? 0);
      expect(qty('Chocolate Cake Slice (bought)'), `${name}: cakes are in its own stock room`).toBe(12);
      expect(qty('Water 1L Bottle (bought)')).toBe(24);
      expect(qty('Coffee powder'), 'coffee is counted in grams').toBe(1000);
      const cake = bins.find((b) => b.item_code === code['Chocolate Cake Slice (bought)']);
      expect(Number(cake?.valuation_rate), 'the cake is valued at what it cost').toBeCloseTo(100, 1);
      // the purchase is booked on this cafe's cost center, in this cafe's stock room
      const sle = await list(owner, 'Stock Ledger Entry', [['warehouse', '=', m.warehouse], ['voucher_type', '=', 'Purchase Invoice'], ['is_cancelled', '=', 0]], ['item_code']);
      expect(sle.length, `${name}: six items came into its own stock room`).toBe(6);
      const gl = await list(owner, 'GL Entry', [['voucher_type', '=', 'Purchase Invoice'], ['voucher_no', '=', String((await list(owner, 'Stock Ledger Entry', [['warehouse', '=', m.warehouse], ['voucher_type', '=', 'Purchase Invoice']], ['voucher_no']))[0].voucher_no)], ['is_cancelled', '=', 0]], ['cost_center', 'account']);
      expect(gl.filter((g) => g.cost_center && g.cost_center !== m.cost_center), `${name}: purchase booked on its own cost center only`).toHaveLength(0);
    }
  });

  test('3. each cashier opens the day; cakes and bottles sell with no kitchen ticket; one order is left unpaid', async () => {
    for (const name of CAFES) {
      const { cashier, waiter } = staff[name];
      await call(cashier.ctx, 'trevo.trevo_pos.api.create_pos_opening_entry', {
        pos_profile: name, company: cashier.profile.company, balance_details: [{ mode_of_payment: 'Cash', opening_amount: 1000 }],
      });
      const cake = await order(waiter, [['Chocolate Cake Slice', 2], ['Water 1L Bottle', 1]]);
      expect(await list(waiter, 'Trevo KOT', [['invoice', '=', cake]]), 'no kitchen ticket').toHaveLength(0);
      await pay(cashier, cake, 480);
      const coffee = await order(waiter, [['Cappuccino', 1], ['Cheesecake Slice', 1]], `${name} T1`);
      expect(await list(waiter, 'Trevo KOT', [['invoice', '=', coffee]]), 'coffee with no kitchen makes no ticket either').toHaveLength(0);
      await pay(cashier, coffee, 460);
      // left unpaid at the end of the day, on a table
      const open = await order(waiter, [['Cheesecake Slice', 1]], `${name} T2`);
      expect(Number((await doc(waiter, 'Trevo Table', `${name} T2`)).occupied)).toBe(1);
      staff[name].made.open = open;
    }
  });

  test('4. a cafe cannot touch another cafe: tables, counter, session', async () => {
    const [a, b] = CAFES;
    await refused(order(staff[a].waiter, [['Cheesecake Slice', 1]], `${b} T3`), /./);
    await refused(call(staff[a].cashier.ctx, `${CLOSING}.get_closing_summary`, { pos_opening_entry: String((await list(staff[b].cashier, 'POS Opening Entry', [['pos_profile', '=', b]]))[0]?.name) }, 'GET'), /./);
    await refused(call(staff[a].waiter.ctx, `${ORDER}.clear_table`, { table: `${b} T2`, reason: 'x' }), /another branch|permission|not allowed/i);
  });

  test('5. closing the day cancels the unpaid order, frees the table, and the books balance per cafe', async () => {
    for (const name of CAFES) {
      const { cashier } = staff[name];
      const till = (await call(cashier.ctx, `${CLOSING}.get_till_session`, undefined, 'GET')) as { name: string };
      const summary = (await call(cashier.ctx, `${CLOSING}.get_closing_summary`, { pos_opening_entry: till.name }, 'GET')) as { bills: number; unpaid_orders: number; payments: { mode_of_payment: string; expected_amount: number }[] };
      expect(summary.bills).toBe(2);
      expect(summary.unpaid_orders).toBe(1);
      const cash = summary.payments.find((p) => p.mode_of_payment === 'Cash')!;
      expect(cash.expected_amount).toBeCloseTo(1000 + 480 + 460, 2);
      const closing = (await call(cashier.ctx, `${CLOSING}.close_session`, { pos_opening_entry: till.name, counted: { Cash: cash.expected_amount }, bills: summary.bills })) as { name: string; status: string; cancelled_orders: number };
      expect(closing.cancelled_orders, 'the unpaid order was swept').toBe(1);
      staff[name].made.closing = closing.name;
      const swept = await doc(cashier, 'POS Invoice', staff[name].made.open);
      expect(swept.docstatus).toBe(2);
      expect(String(swept.cancel_reason)).toContain(closing.name);
      expect(Number((await doc(cashier, 'Trevo Table', `${name} T2`)).occupied), 'table freed').toBe(0);
      expect(await list(cashier, 'POS Invoice', [['pos_profile', '=', name], ['docstatus', '=', 0]]), 'no open order is left').toHaveLength(0);
    }
  });

  test('6. "Bring them back" undoes the sweep once, only for the last closing, and only where the table is still free', async () => {
    const [a, b, c] = CAFES;
    // a: bring it back
    const back = (await call(staff[a].cashier.ctx, `${CLOSING}.reopen_cancelled_orders`, { pos_closing_entry: staff[a].made.closing })) as { restored: string[]; skipped: string[] };
    expect(back.restored).toEqual([staff[a].made.open]);
    expect((await doc(staff[a].cashier, 'POS Invoice', staff[a].made.open)).docstatus).toBe(0);
    expect(Number((await doc(staff[a].cashier, 'Trevo Table', `${a} T2`)).occupied)).toBe(1);
    // the open order can be paid again (the day is closed, so it is paid in the next day: here it is just cancelled again)
    await call(staff[a].cashier.ctx, `${ORDER}.clear_table`, { table: `${a} T2`, reason: 'Guests left' });
    expect(Number((await doc(staff[a].cashier, 'Trevo Table', `${a} T2`)).occupied)).toBe(0);
    // b: somebody else's closing cannot be undone by another cafe's cashier
    await refused(call(staff[a].cashier.ctx, `${CLOSING}.reopen_cancelled_orders`, { pos_closing_entry: staff[b].made.closing }), /own closing|permission/i);
    // c: the table was taken meanwhile: the order stays cancelled
    // next morning: the day is opened again and a new order sits on the table
    await call(staff[c].cashier.ctx, 'trevo.trevo_pos.api.create_pos_opening_entry', {
      pos_profile: c, company: staff[c].cashier.profile.company, balance_details: [{ mode_of_payment: 'Cash', opening_amount: 500 }],
    });
    const taken = await order(staff[c].waiter, [['Water 1L Bottle', 1]], `${c} T2`);
    const skip = (await call(staff[c].cashier.ctx, `${CLOSING}.reopen_cancelled_orders`, { pos_closing_entry: staff[c].made.closing })) as { restored: string[]; skipped: string[] };
    expect(skip.skipped).toEqual([staff[c].made.open]);
    expect((await doc(staff[c].cashier, 'POS Invoice', staff[c].made.open)).docstatus).toBe(2);
    await call(staff[c].cashier.ctx, `${ORDER}.clear_table`, { table: `${c} T2`, reason: 'Guests left' });
    expect((await doc(staff[c].cashier, 'POS Invoice', taken)).docstatus).toBe(2);
  });

  test('7. the books: each cafe on its own cost center and warehouse; sales and VAT add up; the group total is the sum', async () => {
    let groupSales = 0;
    for (const name of CAFES) {
      const m = staff[name].made;
      const bills = await list(owner, 'POS Invoice', [['pos_profile', '=', name], ['docstatus', '=', 1]], ['name', 'grand_total', 'net_total', 'consolidated_invoice']);
      expect(bills.length).toBe(2);
      const sinv = [...new Set(bills.map((b) => String(b.consolidated_invoice)))].filter(Boolean);
      expect(sinv.length, `${name}: bills are in a Sales Invoice`).toBeGreaterThan(0);
      let net = 0;
      let tax = 0;
      for (const s of sinv) {
        const inv = await doc(owner, 'Sales Invoice', s);
        net += Number(inv.net_total);
        tax += Number(inv.total_taxes_and_charges);
        for (const it of inv.items as { cost_center: string; warehouse: string }[]) {
          expect(it.cost_center, `${name} line cost center`).toBe(m.cost_center);
        }
        for (const t of inv.taxes as { cost_center: string }[]) expect(t.cost_center, `${name} VAT cost center`).toBe(m.cost_center);
        const gl = await list(owner, 'GL Entry', [['voucher_no', '=', s], ['is_cancelled', '=', 0]], ['debit', 'credit', 'cost_center']);
        expect(gl.reduce((x, g) => x + Number(g.debit), 0)).toBeCloseTo(gl.reduce((x, g) => x + Number(g.credit), 0), 2);
        expect(gl.filter((g) => g.cost_center && g.cost_center !== m.cost_center), `${name}: no ledger line on another cost center`).toHaveLength(0);
      }
      expect(net).toBeCloseTo(bills.reduce((x, b) => x + Number(b.net_total), 0), 2);
      expect(tax, `${name}: 13% VAT`).toBeCloseTo(net * 0.13, 1);
      groupSales += net;
      const closing = await doc(owner, 'POS Closing Entry', m.closing);
      expect(Number(closing.net_total)).toBeCloseTo(net, 2);
    }
    expect(groupSales).toBeGreaterThan(0);
  });
  test('7b. what was sold took its cost out of its own cafe: cakes by the piece, coffee by the gram, cost of goods per cost center', async () => {
    const names = ['Chocolate Cake Slice (bought)', 'Water 1L Bottle (bought)', 'Coffee powder'];
    const code = Object.fromEntries((await list(owner, 'Item', [['item_name', 'in', names]], ['name', 'item_name'])).map((i) => [String(i.item_name), String(i.name)]));
    for (const name of CAFES) {
      const m = staff[name].made;
      let bins: Doc[] = [];
      // the stock is taken out a moment after the bill: give it a few seconds
      for (let i = 0; i < 20; i++) {
        bins = await list(owner, 'Bin', [['warehouse', '=', m.warehouse]], ['item_code', 'actual_qty']);
        if (Number(bins.find((b) => b.item_code === code['Chocolate Cake Slice (bought)'])?.actual_qty) === 10) break;
        await new Promise((r) => setTimeout(r, 1500));
      }
      const qty = (n: string) => Number(bins.find((b) => b.item_code === code[n])?.actual_qty ?? 0);
      expect(qty('Chocolate Cake Slice (bought)'), `${name}: 2 cakes sold out of 12`).toBe(10);
      expect(qty('Water 1L Bottle (bought)'), 'one bottle sold out of 24').toBe(23);
      expect(qty('Coffee powder'), 'one cappuccino: 18 g of 1000').toBe(982);
      const issues = await list(owner, 'Stock Entry', [['stock_entry_type', '=', 'Material Issue'], ['docstatus', '=', 1]], ['name', 'total_outgoing_value']);
      const mine = [];
      for (const e of issues) {
        const full = await doc(owner, 'Stock Entry', String(e.name));
        const rows = full.items as { s_warehouse: string; cost_center: string }[];
        if (rows.some((r) => r.s_warehouse === m.warehouse)) mine.push(full);
      }
      expect(mine.length, `${name}: stock was taken out for its bills`).toBeGreaterThan(0);
      for (const e of mine) {
        for (const r of e.items as { s_warehouse: string; cost_center: string }[]) {
          expect(r.s_warehouse, 'only its own stock room').toBe(m.warehouse);
          expect(r.cost_center, 'cost of goods on its own cost center').toBe(m.cost_center);
        }
      }
      // the cost of what was sold sits on this cafe's cost center in the ledger, and the entries balance
      const gl = await list(owner, 'GL Entry', [['voucher_type', '=', 'Stock Entry'], ['voucher_no', 'in', mine.map((e) => String(e.name))], ['is_cancelled', '=', 0]], ['debit', 'credit', 'cost_center', 'account']);
      expect(gl.reduce((x, g) => x + Number(g.debit), 0)).toBeCloseTo(gl.reduce((x, g) => x + Number(g.credit), 0), 2);
      const cogs = gl.filter((g) => /Cost of Goods Sold/.test(String(g.account)));
      expect(cogs.length, `${name}: cost of goods sold is booked`).toBeGreaterThan(0);
      for (const g of cogs) expect(g.cost_center).toBe(m.cost_center);
      // cakes cost 100 each, a bottle 20, 18 g of coffee 2400/1000 per g = 43.2, cakes (2 x 100) + bottle 20 + cappuccino 43.2 + more
      expect(cogs.reduce((x, g) => x + Number(g.debit), 0)).toBeGreaterThan(250);
    }
  });

  test('8. closing from the dashboard leaves the dashboard: the POS shows "Open POS Session", and last night\'s orders can be brought back', async ({ browser }) => {
    const c = CAFES[2];
    const { cashier, waiter } = staff[c];
    const left = await order(waiter, [['Cheesecake Slice', 1]], `${c} T3`);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
    expect((await ctx.request.post('/api/method/login', { form: { usr: cashier.user, pwd: SECRET } })).ok()).toBeTruthy();
    const page = await ctx.newPage();
    await page.goto('/pos/dashboard');
    const till = page.getByLabel('Till');
    await expect(till).toBeVisible({ timeout: 20_000 });
    await expect(till).toContainText('1 order');
    await till.getByRole('button', { name: 'Close day' }).click();
    await expect(page.getByText(/is not paid\. When you close the day it is cancelled/)).toBeVisible();
    for (const box of await page.getByLabel(/counted$/).all()) await box.fill('500');
    await page.getByRole('button', { name: 'Close session' }).click();
    await page.getByRole('button', { name: 'Yes, close it' }).click();
    await expect(page.getByText('1 unpaid order was cancelled and its table is free.')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Done' }).click();
    const skip = page.getByRole('button', { name: /Skip for now/ });
    if (await skip.isVisible().catch(() => false)) await skip.click();
    // the old numbers are gone: the screen is "Open POS Session", with the way back for last night's order
    await expect(page.getByRole('heading', { name: 'Open POS Session' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel('Till')).toHaveCount(0);
    await expect(page.getByText('Needs attention')).toHaveCount(0);
    await expect(page.getByText(/The last closing cancelled 1 unpaid order/)).toBeVisible();
    expect((await doc(cashier, 'POS Invoice', left)).docstatus).toBe(2);
    await page.getByRole('button', { name: 'Bring them back' }).click();
    await expect(page.getByText(/The last closing cancelled/)).toHaveCount(0, { timeout: 10_000 });
    expect((await doc(cashier, 'POS Invoice', left)).docstatus).toBe(0);
    await call(cashier.ctx, `${ORDER}.clear_table`, { table: `${c} T3`, reason: 'Guests left' });
  });
  test('9. one site is one company and one PAN: a branch with its own PAN is refused and nothing is made', async () => {
    const name = `Pan ${RUN}`;
    const before = await list(owner, 'Company', [], ['name', 'tax_id']);
    for (const extra of [{ own_company: 1, tax_id: '987654321', company_name: `${name} Pvt Ltd` }, { tax_id: '987654321' }]) {
      await refused(call(owner.ctx, 'trevo.trevo.api.trevo_branches.add_branch', { branch_name: name, tables: 1, ...extra }), /different PAN is not supported/i);
    }
    expect(await list(owner, 'Branch', [['name', '=', name]])).toHaveLength(0);
    const after = await list(owner, 'Company', [], ['name', 'tax_id']);
    expect(after, 'no company was made and no PAN changed').toEqual(before);
    // every branch added in this file shares the one company
    const companies = new Set((await list(owner, 'Trevo Restaurant', [['branch', 'in', CAFES]], ['name', 'company'])).map((r) => r.company));
    expect(companies.size, 'all cafes are in the same company').toBe(1);
  });
  test('10. walk-in customer can be changed; the phone must be a Nepali mobile number', async ({ browser }) => {
    const c = CAFES[0];
    const { cashier } = staff[c];
    await call(cashier.ctx, 'trevo.trevo_pos.api.create_pos_opening_entry', {
      pos_profile: c, company: cashier.profile.company, balance_details: [{ mode_of_payment: 'Cash', opening_amount: 100 }],
    });
    // the server refuses text, short and foreign numbers, whatever the screen does
    for (const bad of ['call me', '98412345', '+1 555 0199', '9941234567']) {
      await refused(call(cashier.ctx, 'trevo.trevo_pos.api.create_customer', { customer_name: `Zz ${RUN}`, mobile_number: bad }), /mobile|digits/i);
    }
    // this counter starts every order with the walk-in guest (the case where Change used to do nothing)
    await call(owner.ctx, 'frappe.client.set_value', { doctype: 'POS Profile', name: c, fieldname: 'customer', value: 'Walk-in Customer' });
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
    expect((await ctx.request.post('/api/method/login', { form: { usr: cashier.user, pwd: SECRET } })).ok()).toBeTruthy();
    const page = await ctx.newPage();
    await page.goto('/pos/pos');
    await page.getByRole('button', { name: 'Chocolate Cake Slice', exact: true }).click();
    // a new order starts with the walk-in guest; Change must open the search, not put the walk-in straight back
    const change = page.getByRole('button', { name: 'Change', exact: true });
    await expect(change).toBeVisible({ timeout: 20_000 });
    await change.click();
    const search = page.getByPlaceholder(/Search customer/i);
    await expect(search).toBeVisible();
    await search.fill('Zz Guest');
    await page.getByRole('button', { name: /Add new/i }).last().dispatchEvent('mousedown');
    const phone = page.getByLabel(/^Phone/);
    await expect(phone).toBeVisible();
    await phone.fill('abc');
    await expect(phone).toHaveValue('');
    await phone.fill('98412');
    await expect(page.getByText(/Nepali mobile number/).first()).toBeVisible();
    await page.getByLabel(/Name/).first().fill(`Zz Guest ${RUN}`);
    await phone.fill('984-123-4567');
    await page.getByRole('button', { name: /Add customer|Add$/i }).last().click();
    await expect(page.getByText(`Zz Guest ${RUN}`).first()).toBeVisible({ timeout: 15_000 });
    // Change again, and Cancel keeps the guest
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByRole('button', { name: /Cancel/ }).first().click();
    await expect(page.getByText(`Zz Guest ${RUN}`).first()).toBeVisible();
    await ctx.close();
  });
});
