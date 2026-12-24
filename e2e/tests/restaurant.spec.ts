import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * A restaurant from simple to hard, through the same server calls the POS makes, as real staff.
 * Every level checks what the server stored, not only that the call answered.
 *   1 simple cafe      take-away, cash
 *   2 dine in          table, more dishes later, two kitchen tickets, cash + card
 *   3 money rules      discount, buyer PAN, too little money, paying twice
 *   4 tables           move a table, split a bill and pay both parts
 *   5 mistakes         cancel needs a reason, two waiters on one table, the same order sent twice
 *   6 refund           manager PIN, wrong PIN, more than was sold
 *   7 busy evening     12 orders from 3 waiters at the same time, all paid
 * The day is closed and checked against the books in z-close.spec.ts. Runs after day.spec.ts (open session).
 */
type Creds = Record<'manager', { usr: string; pwd: string }>;
const creds: Creds = JSON.parse(readFileSync(process.env.E2E_CREDS ?? 'creds.json', 'utf8'));
const SECRET = `Tr3vo-rst-${Date.now()}`;
const BRANCH = 'Nepal Street';
const T = (n: number) => `${BRANCH} T${n}`;
const PRICE: Record<string, number> = {
  'Veg Momo': 150, 'Buff Steam Momo': 180, 'Masala Tea': 60, 'Chicken Chowmein': 200, 'Dal Bhat Veg Set': 350,
  'Coffee': 120, 'Samosa': 60, 'Lassi': 140, 'Thukpa': 220, 'Kheer': 120,
};
const STAFF = {
  waiter1: { email: 'maya.waiter@example.com', first: 'Maya', role: 'Trevo Captain' },
  waiter2: { email: 'bikash.waiter@example.com', first: 'Bikash', role: 'Trevo Captain' },
  waiter3: { email: 'nisha.waiter@example.com', first: 'Nisha', role: 'Trevo Captain' },
  cashier: { email: 'gita.cashier@example.com', first: 'Gita', role: 'Trevo Cashier' },
} as const;
const PIN = '4821';

type Who = { ctx: APIRequestContext; user: string; profile: { name: string; cashier: string; owner: string; enable_discount: number } };
type Doc = Record<string, unknown> & { name: string };
const people: Partial<Record<keyof typeof STAFF | 'manager', Who>> = {};

async function signIn(browser: Browser, usr: string, pwd: string): Promise<Who> {
  const ctx = (await browser.newContext()).request;
  const res = await ctx.post('/api/method/login', { form: { usr, pwd } });
  expect(res.ok(), `login ${usr}`).toBeTruthy();
  const p = (await call(ctx, 'trevo.trevo_pos.api.getPosProfile', undefined, 'GET')) as Record<string, unknown>;
  const profile = { name: String(p.pos_profile ?? ''), cashier: String(p.cashier ?? ''), owner: String(p.owner ?? ''), enable_discount: Number(p.enable_discount ?? 0) };
  return { ctx, user: usr, profile };
}

/** Calls a server method; returns its message or throws with the server's own words. */
async function call(ctx: APIRequestContext, method: string, data?: Record<string, unknown>, how: 'GET' | 'POST' = 'POST') {
  const url = `/api/method/${method}`;
  const res = how === 'GET' ? await ctx.get(url, { params: data as Record<string, string> }) : await ctx.post(url, { data: data ?? {} });
  const body = await res.text();
  if (!res.ok()) throw new Error(`${method} ${res.status()}: ${serverWords(body)}`);
  return (JSON.parse(body) as { message: unknown }).message;
}

function serverWords(body: string): string {
  try {
    const j = JSON.parse(body) as { _server_messages?: string; exception?: string };
    if (j._server_messages) return (JSON.parse(j._server_messages) as string[]).map((m) => (JSON.parse(m) as { message: string }).message).join(' | ');
    return j.exception ?? body.slice(0, 300);
  } catch {
    return body.slice(0, 300);
  }
}

async function refused(p: Promise<unknown>, words: RegExp) {
  const err = await p.then(() => null, (e: Error) => e);
  expect(err, `should be refused (${words})`).not.toBeNull();
  expect(err!.message).toMatch(words);
}

async function doc(who: Who, doctype: string, name: string): Promise<Doc> {
  const res = await who.ctx.get(`/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`);
  expect(res.ok(), `${doctype} ${name}`).toBeTruthy();
  return ((await res.json()) as { data: Doc }).data;
}

async function list(who: Who, doctype: string, filters: unknown[], fields: string[] = ['name']): Promise<Doc[]> {
  const res = await who.ctx.get(`/api/resource/${encodeURIComponent(doctype)}`, {
    params: { filters: JSON.stringify(filters), fields: JSON.stringify(fields), limit_page_length: '500' },
  });
  return ((await res.json()) as { data: Doc[] }).data;
}

/** A waiter sends an order, as the POS does. Returns the POS Invoice name. */
async function order(
  who: Who,
  dishes: [string, number][],
  opts: { table?: string; type?: string; invoice?: string; requestId?: string; modified?: string } = {},
): Promise<string> {
  const res = (await call(who.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.sync_order', {
    client_request_id: opts.requestId ?? crypto.randomUUID(),
    items: dishes.map(([item, qty]) => ({ item, item_name: item, rate: PRICE[item], qty })),
    no_of_pax: 2,
    pos_profile: who.profile.name,
    order_type: opts.type ?? (opts.table ? 'Dine In' : 'Take Away'),
    table: opts.table,
    customer: '',
    cashier: who.profile.cashier,
    owner: who.profile.owner,
    mode_of_payment: 'Cash',
    last_invoice: opts.invoice ?? null,
    last_modified_time: opts.modified,
    invoice: opts.invoice ?? null,
    waiter: who.user,
  })) as { name?: string; status?: string; message?: string };
  if (!res?.name) throw new Error(`sync_order refused: ${JSON.stringify(res).slice(0, 200)}`);
  return res.name;
}

/** The cashier takes the money, as the Payment screen does. */
async function pay(who: Who, invoice: string, payments: [string, number][], extra: Record<string, unknown> = {}) {
  const bill = await doc(who, 'POS Invoice', invoice);
  return call(who.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.make_invoice', {
    customer: bill.customer,
    payments: payments.map(([mode_of_payment, amount]) => ({ mode_of_payment, amount })),
    cashier: who.profile.cashier,
    pos_profile: who.profile.name,
    owner: who.profile.owner,
    table: bill.restaurant_table || undefined,
    invoice,
    ...extra,
  });
}

/** Paid: right after payment the bill may already be merged into its Sales Invoice (till setting). */
const PAID = ['Paid', 'Consolidated'];
const total = (dishes: [string, number][]) => dishes.reduce((a, [d, q]) => a + PRICE[d] * q, 0);
const vatInside = (gross: number) => Math.round((gross - gross / 1.13) * 100) / 100;
const tableBusy = async (who: Who, table: string) => Number((await doc(who, 'Trevo Table', table)).occupied) === 1;
const tickets = (who: Who, invoice: string) => list(who, 'Trevo KOT', [['invoice', '=', invoice]], ['name', 'type']);
const kotItems = async (who: Who, kot: string) =>
  ((await doc(who, 'Trevo KOT', kot)).kot_items as { item: string; quantity: number }[]).map((r) => [r.item, Number(r.quantity)]);

test.describe.serial('a restaurant, simple to hard', () => {
  test.setTimeout(180_000);

  test('0. staff for the day: three waiters, a cashier, the manager with a refund PIN', async ({ browser }) => {
    people.manager = await signIn(browser, creds.manager.usr, creds.manager.pwd);
    const m = people.manager.ctx;
    await call(m, 'trevo.trevo.api.trevo_sample.load_sample', { branch: BRANCH });
    for (const s of Object.values(STAFF)) {
      for (const is_new of [1, 0]) {
        const r = await m.post('/api/method/trevo.trevo.api.trevo_staff.save_staff', {
          data: { email: s.email, first_name: s.first, role: s.role, password: SECRET, is_new, branch: BRANCH },
        });
        if (r.ok()) break;
      }
    }
    for (const [key, s] of Object.entries(STAFF)) people[key as keyof typeof STAFF] = await signIn(browser, s.email, SECRET);
    await call(m, 'trevo.trevo.api.trevo_refunds.set_manager_pin', { branch: BRANCH, manager: creds.manager.usr, pin: PIN, confirmation: PIN });
    expect(people.cashier!.profile.name, 'the cashier has a till').toBeTruthy();
    // start clean when the file runs again on the same copy: no open orders on the six tables
    for (let n = 1; n <= 6; n++) {
      for (const o of await list(people.manager, 'POS Invoice', [['restaurant_table', '=', T(n)], ['docstatus', '=', 0]])) {
        await call(m, 'trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', { invoice_id: o.name, reason: 'Test clean-up' });
      }
    }
  });

  test('1. simple cafe: take-away, paid in cash, VAT inside', async () => {
    const { waiter1: w, cashier: c } = people as Required<typeof people>;
    const dishes: [string, number][] = [['Masala Tea', 2], ['Samosa', 3]];
    const inv = await order(w, dishes);
    expect((await tickets(w, inv)).length, 'kitchen got one ticket').toBe(1);
    await pay(c, inv, [['Cash', total(dishes)]]);
    const bill = await doc(c, 'POS Invoice', inv);
    expect(bill.docstatus).toBe(1);
    expect(PAID).toContain(bill.status);
    expect(Number(bill.grand_total)).toBeCloseTo(300, 2);
    expect(Number(bill.total_taxes_and_charges)).toBeCloseTo(vatInside(300), 1);
  });

  test('2. dine in: more dishes later go to the kitchen alone; paid with cash and card', async () => {
    const { waiter1: w, cashier: c } = people as Required<typeof people>;
    const first: [string, number][] = [['Buff Steam Momo', 2], ['Coffee', 1]];
    const inv = await order(w, first, { table: T(1) });
    expect(await tableBusy(w, T(1)), 'table 1 busy').toBe(true);
    const before = await doc(w, 'POS Invoice', inv);
    const all: [string, number][] = [...first, ['Kheer', 1]];
    await order(w, all, { table: T(1), invoice: inv, modified: String(before.modified) });
    const kots = await tickets(w, inv);
    expect(kots.length, 'two kitchen tickets').toBe(2);
    const items = await Promise.all(kots.map((k) => kotItems(w, k.name)));
    expect(items, 'the second ticket has only the new dish').toContainEqual([['Kheer', 1]]);
    const sum = total(all); // 600
    const modes = (await call(c.ctx, 'trevo.trevo_pos.api.getModeOfPayment', undefined, 'GET')) as { mode_of_payment?: string; name?: string }[];
    const other = modes.map((x) => x.mode_of_payment ?? x.name).find((x) => x && x !== 'Cash' && !/fonepay/i.test(x));
    const split: [string, number][] = other ? [['Cash', 200], [other, sum - 200]] : [['Cash', sum]];
    await pay(c, inv, split);
    const bill = await doc(c, 'POS Invoice', inv);
    expect(PAID).toContain(bill.status);
    expect(Number(bill.grand_total)).toBeCloseTo(sum, 2);
    const paid = (bill.payments as { mode_of_payment: string; amount: number }[]).filter((p) => Number(p.amount) > 0);
    expect(paid.reduce((a, p) => a + Number(p.amount), 0)).toBeCloseTo(sum, 2);
    expect(await tableBusy(c, T(1)), 'table 1 free after paying').toBe(false);
  });

  test('3. money rules: discount, buyer PAN, too little money, paying twice', async () => {
    const { waiter2: w, cashier: c } = people as Required<typeof people>;
    const dishes: [string, number][] = [['Dal Bhat Veg Set', 2]]; // 700
    const inv = await order(w, dishes, { table: T(2) });
    await refused(pay(c, inv, [['Cash', 100]]), /partial|paid|amount|less|enough|total/i);
    expect((await doc(c, 'POS Invoice', inv)).docstatus, 'still unpaid after a short payment').toBe(0);
    await refused(pay(c, inv, [['Cash', 700]], { buyer_pan: '12345' }), /PAN/i);
    if (c.profile.enable_discount === 1) {
      await pay(c, inv, [['Cash', 630]], { additionalDiscount: 10, buyer_pan: '123456789' });
      const bill = await doc(c, 'POS Invoice', inv);
      expect(Number(bill.grand_total)).toBeCloseTo(630, 2);
      expect(bill.tax_id).toBe('123456789');
    } else {
      await refused(pay(c, inv, [['Cash', 630]], { additionalDiscount: 10 }), /discount/i);
      await pay(c, inv, [['Cash', 700]], { buyer_pan: '123456789' });
      expect((await doc(c, 'POS Invoice', inv)).tax_id).toBe('123456789');
    }
    await refused(pay(c, inv, [['Cash', 700]]), /paid|submitted|already|cannot|not found|no order/i);
  });

  test('4. tables: move to another table, then split the bill and pay both parts', async () => {
    const { waiter2: w, cashier: c } = people as Required<typeof people>;
    const dishes: [string, number][] = [['Chicken Chowmein', 1], ['Lassi', 2], ['Thukpa', 1]]; // 700
    const inv = await order(w, dishes, { table: T(4) });
    // moving a table is for the manager (till setting "transfer roles"); a waiter is refused
    const move = { table: T(4), newTable: T(5), invoice: inv };
    await refused(call(w.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.table_transfer', move), /not permitted/i);
    await call(people.manager!.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.table_transfer', move);
    expect((await doc(w, 'POS Invoice', inv)).restaurant_table).toBe(T(5));
    expect(await tableBusy(w, T(4)), 'old table free').toBe(false);
    expect(await tableBusy(w, T(5)), 'new table busy').toBe(true);

    const rows = (await doc(c, 'POS Invoice', inv)).items as { name: string; item_code: string; qty: number }[];
    const lassi = rows.find((r) => r.item_code === 'Lassi')!;
    const split = (await call(c.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.split_bill', {
      source_invoice: inv,
      items_to_move: [{ name: lassi.name, qty: 1 }],
    })) as { source_invoice: string; new_invoice: string };
    const a = await doc(c, 'POS Invoice', split.source_invoice);
    const b = await doc(c, 'POS Invoice', split.new_invoice);
    expect(Number(a.grand_total) + Number(b.grand_total), 'the split keeps the total').toBeCloseTo(700, 2);
    expect(Number(b.grand_total)).toBeCloseTo(140, 2);
    // both parts carry VAT inside their price, so the tax office sees the VAT of the whole bill
    for (const part of [a, b]) expect(Number(part.total_taxes_and_charges), `VAT of ${part.name}`).toBeCloseTo(vatInside(Number(part.grand_total)), 1);
    await pay(c, split.new_invoice, [['Cash', Number(b.grand_total)]]);
    await pay(c, split.source_invoice, [['Cash', Number(a.grand_total)]]);
    for (const n of [split.source_invoice, split.new_invoice]) expect(PAID).toContain((await doc(c, 'POS Invoice', n)).status);
    expect(await tableBusy(c, T(5)), 'table free when both parts are paid').toBe(false);
  });

  test('5. mistakes: cancel needs a reason, two waiters on one table, the same order sent twice', async () => {
    const { waiter1: w1, waiter2: w2, manager: m } = people as Required<typeof people>;
    const inv = await order(w1, [['Veg Momo', 1]], { table: T(6) });
    // a second waiter starts a new order on the same busy table: refused, nothing made
    await refused(order(w2, [['Coffee', 1]], { table: T(6) }), /not permitted|refused|Failure|occupied|already|table/i);
    expect((await list(m, 'POS Invoice', [['restaurant_table', '=', T(6)], ['docstatus', '=', 0]])).length).toBe(1);
    // a negative line would lower the bill while the total stays positive: refused
    await refused(order(w1, [['Coffee', 2], ['Samosa', -1]]), /more than zero/i);
    // the phone sends the same order twice (lost reply): one order only
    const id = crypto.randomUUID();
    const a = await order(w1, [['Samosa', 2]], { requestId: id });
    const b = await order(w1, [['Samosa', 2]], { requestId: id });
    expect(b).toBe(a);
    await refused(call(m.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', { invoice_id: inv, reason: '  ' }), /why the order is cancelled|reason/i);
    await call(m.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', { invoice_id: inv, reason: 'Guest left before the food' });
    const gone = await m.ctx.get(`/api/resource/POS%20Invoice/${encodeURIComponent(inv)}`);
    if (gone.ok()) expect(Number(((await gone.json()) as { data: Doc }).data.docstatus)).not.toBe(1);
    expect(await tableBusy(m, T(6)), 'table free after cancel').toBe(false);
    // the kitchen gets a "Cancelled" ticket, and the original ticket is cancelled
    const kots = await Promise.all((await tickets(m, inv)).map((k) => doc(m, 'Trevo KOT', k.name)));
    expect(kots.some((k) => k.type === 'Cancelled'), 'a cancel ticket for the kitchen').toBe(true);
    for (const k of kots.filter((k) => k.type !== 'Cancelled')) expect(Number(k.docstatus), `${k.name} cancelled`).toBe(2);
    await call(m.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', { invoice_id: a, reason: 'Test order' });
  });

  test('6. refund: the manager PIN is needed, no more than was sold, money goes back', async () => {
    const { waiter3: w, cashier: c, manager: m } = people as Required<typeof people>;
    const dishes: [string, number][] = [['Chicken Chowmein', 2], ['Masala Tea', 1]]; // 460
    const inv = await order(w, dishes);
    await pay(c, inv, [['Cash', 460]]);
    // a paid bill is never cancelled, only refunded (manager PIN, reason, credit note)
    await refused(call(m.ctx, 'trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', { invoice_id: inv, reason: 'test' }), /Refund/i);
    expect((await doc(m, 'POS Invoice', inv)).docstatus).toBe(1);
    const opts = (await call(c.ctx, 'trevo.trevo.api.trevo_refunds.get_refund_options', { invoice: inv }, 'GET')) as {
      items: { name: string; item_name: string; qty: number }[];
    };
    const chow = opts.items.find((i) => i.item_name === 'Chicken Chowmein')!;
    const refund = (items: { name: string; qty: number }[], pin: string) =>
      call(c.ctx, 'trevo.trevo.api.trevo_refunds.create_refund', {
        invoice: inv, items, reason: 'Cold food', refund_method: 'cash', manager: m.user, pin,
      });
    await refused(refund([{ name: chow.name, qty: 1 }], '0000'), /PIN|wrong|incorrect/i);
    await refused(refund([{ name: chow.name, qty: 3 }], PIN), /more|only|quantity|cannot/i);
    const done = (await refund([{ name: chow.name, qty: 1 }], PIN)) as { return_invoice: string; refund_amount: number };
    expect(Math.abs(done.refund_amount)).toBeCloseTo(200, 2);
    const ret = await doc(m, 'POS Invoice', done.return_invoice);
    expect(Number(ret.is_return)).toBe(1);
    expect(Number(ret.grand_total)).toBeCloseTo(-200, 2);
    expect(ret.return_against).toBe(inv);
  });

  test('7. busy evening: 12 orders from 3 waiters at the same time, all paid, nothing lost', async () => {
    const { waiter1, waiter2, waiter3, cashier: c, manager: m } = people as Required<typeof people>;
    const waiters = [waiter1, waiter2, waiter3];
    const menu = Object.keys(PRICE);
    const jobs = Array.from({ length: 12 }, (_, i) => {
      const dishes: [string, number][] = [[menu[i % menu.length], 1 + (i % 2)], [menu[(i + 3) % menu.length], 1]];
      // tables 1-6 once each, the other six are take-away
      return { who: waiters[i % 3], dishes, table: i < 6 ? T(i + 1) : undefined };
    });
    const made = await Promise.all(jobs.map((j) => order(j.who, j.dishes, { table: j.table })));
    expect(new Set(made).size, 'twelve different orders').toBe(12);
    for (const [i, inv] of made.entries()) {
      const bill = await doc(m, 'POS Invoice', inv);
      expect(Number(bill.grand_total), `order ${i + 1} total`).toBeCloseTo(total(jobs[i].dishes), 2);
      expect((await tickets(m, inv)).length, `order ${i + 1} reached the kitchen`).toBeGreaterThan(0);
    }
    // the cashier takes all the money, two at a time
    for (let i = 0; i < made.length; i += 2) {
      await Promise.all(made.slice(i, i + 2).map((inv, k) => pay(c, inv, [['Cash', total(jobs[i + k].dishes)]])));
    }
    for (const inv of made) expect(PAID).toContain((await doc(m, 'POS Invoice', inv)).status);
    for (let n = 1; n <= 6; n++) expect(await tableBusy(m, T(n)), `table ${n} free`).toBe(false);
  });
});
