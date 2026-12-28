// Records the Trevo training video, one clip per chapter, on a throwaway copy only (see make_video.sh).
// Each clip shows the real screens with a caption bar, a pulsing ring around what is tapped, and a cursor;
// the caption text is also spoken (macOS `say`), and a caption stays up as long as its voice lasts.
// A chapter that fails is left out of the video (listed in _clips.json), the others still go in.
import { chromium } from '../../../e2e/node_modules/playwright-core/index.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'clips');
const B = process.env.TRAINING_BASE_URL || 'http://trevo-e2e.localhost:8050';
if (!/e2e|localhost:\d+/.test(B) || /\/\/ury\./.test(B)) throw new Error('Run this on the throwaway copy, not the real site.');
const creds = JSON.parse(fs.readFileSync(path.join(here, '../../../e2e/creds.json'), 'utf8'));
const DESK = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };
const PHONE_FRAMED = { width: 1280, height: 720 }; // a phone shown in a frame, the caption beside it
const VOICE = process.env.TRAINING_VOICE || 'Samantha';
const ONLY = process.env.CHAPTERS ? new Set(process.env.CHAPTERS.split(',')) : null;
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- overlay (runs inside every page)
const OVERLAY = () => {
  const css = `
  #tv-cap{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:min(92vw,1080px);z-index:2147483646;
    background:rgba(17,24,39,.92);color:#fff;font:600 clamp(15px,2.3vw,25px)/1.35 Inter,system-ui,sans-serif;padding:14px 24px;
    border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center;opacity:0;transition:opacity .25s;pointer-events:none}
  #tv-cap b{color:#6ee7b7}
  #tv-step{display:block;font:700 12px/1 Inter,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#a7f3d0;margin-bottom:6px}
  #tv-ring{position:fixed;z-index:2147483645;border:4px solid #f59e0b;border-radius:12px;pointer-events:none;opacity:0;
    box-shadow:0 0 0 9999px rgba(0,0,0,.28),0 0 22px 4px rgba(245,158,11,.8);transition:all .35s ease}
  #tv-ring.on{opacity:1;animation:tvpulse 1s ease-in-out infinite}
  @keyframes tvpulse{50%{box-shadow:0 0 0 9999px rgba(0,0,0,.28),0 0 34px 10px rgba(245,158,11,.95)}}
  #tv-cur{position:fixed;z-index:2147483647;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;pointer-events:none;
    background:rgba(255,255,255,.85);border:3px solid #111827;left:50%;top:50%;transition:left .55s ease,top .55s ease,transform .15s}
  #tv-cur.tap{transform:scale(.6)}
  #tv-title{position:fixed!important;inset:0!important;z-index:2147483647!important;display:flex;flex-direction:column;align-items:center;justify-content:center;
    background:#065f46 linear-gradient(135deg,#064e3b,#047857)!important;color:#fff;font-family:Inter,system-ui,sans-serif;visibility:hidden;pointer-events:none;text-align:center;padding:24px}
  #tv-title.on{visibility:visible}
  /* phone chapters: the phone stands on the left, the caption beside it */
  html.tv-phone #tv-cap{left:auto;right:5vw;bottom:auto;top:50%;transform:translateY(-50%);width:44vw;max-width:none;text-align:left;
    font-size:30px;padding:28px 32px;background:rgba(6,78,59,.96)}
  html.tv-phone #tv-step{font-size:15px}
  #tv-title .n{font:700 clamp(13px,2vw,18px)/1 Inter,system-ui;letter-spacing:.2em;text-transform:uppercase;color:#a7f3d0;margin-bottom:18px}
  #tv-title .t{font:800 clamp(28px,5vw,56px)/1.15 Inter,system-ui;margin-bottom:16px}
  #tv-title .s{font:500 clamp(15px,2.2vw,24px)/1.4 Inter,system-ui;color:#d1fae5;max-width:900px}`;
  const boot = () => {
    if (document.getElementById('tv-cap')) return;
    const st = document.createElement('style'); st.textContent = css; document.documentElement.appendChild(st);
    for (const [id, tag] of [['tv-ring', 'div'], ['tv-cap', 'div'], ['tv-cur', 'div'], ['tv-title', 'div']]) {
      const el = document.createElement(tag); el.id = id; document.documentElement.appendChild(el);
    }
    const s = JSON.parse(sessionStorage.getItem('tv-state') || '{}');
    if (s.x != null) { const c = document.getElementById('tv-cur'); c.style.transition = 'none'; c.style.left = s.x + 'px'; c.style.top = s.y + 'px'; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.__tv = {
    boot,
    cap(step, html) { boot(); const c = document.getElementById('tv-cap'); c.innerHTML = (step ? `<span id="tv-step">${step}</span>` : '') + html; c.style.opacity = html ? 1 : 0; },
    ring(r) { boot(); const g = document.getElementById('tv-ring'); const c = document.getElementById('tv-cap');
      if (!r) { g.className = ''; return; }
      if (!document.documentElement.classList.contains('tv-phone')) {
        const low = r.y + r.height > innerHeight * 0.62;
        c.style.bottom = low ? 'auto' : '28px'; c.style.top = low ? '22px' : 'auto';
      }
      const p = 8; Object.assign(g.style, { left: r.x - p + 'px', top: r.y - p + 'px', width: r.width + 2 * p + 'px', height: r.height + 2 * p + 'px' }); g.className = 'on'; },
    cursor(x, y) { boot(); const c = document.getElementById('tv-cur'); c.style.transition = ''; c.style.left = x + 'px'; c.style.top = y + 'px'; sessionStorage.setItem('tv-state', JSON.stringify({ x, y })); },
    tap() { const c = document.getElementById('tv-cur'); c.classList.add('tap'); setTimeout(() => c.classList.remove('tap'), 180); },
    title(n, t, s) { boot(); const el = document.getElementById('tv-title');
      if (!t) { el.className = ''; return; } el.innerHTML = `<div class="n">${n}</div><div class="t">${t}</div><div class="s">${s || ''}</div>`; el.className = 'on'; },
  };
};

// ---------------------------------------------------------------- voice
const voiceDir = path.join(OUT, 'voice');
fs.mkdirSync(voiceDir, { recursive: true });
let voiceN = 0;
function speak(text) {
  const plain = text.replace(/<[^>]+>/g, '').replace(/&amp;/g, 'and').replace(/Rs\b/g, 'rupees').replace(/·/g, ',');
  const file = path.join(voiceDir, `v${String(++voiceN).padStart(3, '0')}.aiff`);
  execFileSync('say', ['-v', VOICE, '-r', '172', '-o', file, plain]);
  const info = execFileSync('afinfo', [file]).toString();
  const secs = Number((info.match(/estimated duration: ([\d.]+)/) || [])[1] || 2);
  return { file, secs };
}

// ---------------------------------------------------------------- a chapter = one recorded clip
const clips = [];
const browser = await chromium.launch();

async function chapter(id, who, viewport, title, subtitle, body) {
  if (ONLY && !ONLY.has(id)) return;
  const dir = path.join(OUT, id);
  const ctx = await browser.newContext({ viewport, hasTouch: viewport !== DESK, deviceScaleFactor: 1, recordVideo: { dir, size: viewport } });
  await ctx.addInitScript(OVERLAY);
  const voice = [];
  const res = await ctx.request.post(B + '/api/method/login', { form: creds[who] });
  if (!res.ok()) throw new Error('login ' + who);
  const page = await ctx.newPage();
  const t0 = Date.now(); // the recording starts with the page
  const framed = viewport === PHONE_FRAMED;
  if (framed) {
    await page.goto(B + '/api/method/ping');
    await page.setContent(`<!doctype html><html class="tv-phone"><body style="margin:0;height:100vh;overflow:hidden;background:linear-gradient(135deg,#064e3b,#047857)">
      <div style="position:absolute;left:7vw;top:50%;transform:translateY(-50%);width:362px;height:686px;padding:12px;border-radius:44px;background:#0b1220;box-shadow:0 30px 60px rgba(0,0,0,.45)">
      <iframe id="phone" src="about:blank" style="width:390px;height:740px;border:0;border-radius:32px;transform:scale(.927);transform-origin:0 0;background:#fff"></iframe></div></body></html>`);
    await page.evaluate(() => window.__tv && window.__tv.boot());
  }
  const ui = framed ? page.frameLocator('#phone') : page;
  const settle = async (ms = 1200) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(ms); };
  const tv = (fn, ...a) => page.evaluate(([f, args]) => window.__tv && window.__tv[f](...args), [fn, a]).catch(() => {});
  let n = 0;
  const say = async (html, extra = 0.6) => {
    const v = speak(html); voice.push({ file: v.file, at: (Date.now() - t0) / 1000 });
    await tv('cap', `${title} · step ${++n}`, html);
    await page.waitForTimeout((v.secs + extra) * 1000);
  };
  const point = async (loc) => {
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const r = await loc.boundingBox();
    if (!r) return null;
    await tv('ring', r); await tv('cursor', r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForTimeout(700);
    return r;
  };
  // say what to tap while the ring is on it, then tap it
  const tap = async (loc, html, after = 1200) => {
    loc = loc.first();
    await loc.waitFor({ state: 'visible', timeout: 15000 });
    await point(loc);
    if (html) await say(html, 0.3);
    await tv('tap'); await page.waitForTimeout(200);
    await tv('ring', null);
    await loc.click();
    await settle(after);
  };
  const show = async (loc, html) => { loc = loc.first(); await loc.waitFor({ state: 'visible', timeout: 15000 }); await point(loc); await say(html); await tv('ring', null); };
  const go = async (url, ms = 2200) => {
    if (framed) { await page.locator('#phone').evaluate((f, u) => { f.src = u; }, B + url); await page.waitForTimeout(ms + 1500); return; }
    await page.goto(B + url); await settle(ms);
  };
  let start = 0;
  const titleCard = async () => {
    await tv('title', `Chapter ${clips.length + 1}`, title, subtitle);
    start = Math.max(0, (Date.now() - t0) / 1000 - 0.05);
    const v = speak(`${title}. ${subtitle || ''}`); voice.push({ file: v.file, at: (Date.now() - t0) / 1000 });
    await page.waitForTimeout(Math.max(3200, (v.secs + 0.8) * 1000));
    await tv('title', '', ''); await page.waitForTimeout(500);
  };
  const endCard = async (t, sub) => {
    await tv('cap', '', ''); await tv('title', '', t, sub);
    const v = speak(`${t}. ${sub || ''}`); voice.push({ file: v.file, at: (Date.now() - t0) / 1000 });
    await page.waitForTimeout(Math.max(4000, (v.secs + 1.5) * 1000));
  };
  let ok = true, error = '';
  try {
    await body({ page, ui, say, tap, show, go, settle, titleCard, endCard, tv });
    await tv('cap', '', ''); await page.waitForTimeout(800);
  } catch (e) {
    ok = false; error = String(e.message).split('\n')[0];
  }
  const video = page.video();
  await ctx.close();
  const file = video ? await video.path() : null;
  clips.push({ id, title, ok, error, file, viewport, voice, start });
  console.log(ok ? 'ok  ' : 'FAIL', id, error);
}

// ================================================================= the chapters, beginner to end
const T1 = /^Table Nepal Street T1,/;

await chapter('01-welcome', 'manager', DESK, 'Welcome to Trevo', 'How a restaurant day runs, from opening to closing', async ({ go, say, show, titleCard, page }) => {
  await go('/trevo/dashboard', 3000);
  await titleCard();
  await say('Trevo has <b>three screens</b>: the <b>POS</b> where orders and bills are made, the <b>kitchen screen</b>, and this <b>manager app</b>.');
  await say('This video follows <b>one day</b>: open the till, take an order, cook it, take the payment, and close the day.');
  await show(page.getByRole('navigation').first(), 'On the left is the menu of the manager app: dashboard, menu, stock, tables, reports and settings.');
  await say('The dashboard shows today\'s sales, the orders on the floor, and anything that needs your attention.');
});

await chapter('02-open-day', 'manager', DESK, 'Open the day', 'Count the cash in the drawer and open the till', async ({ go, say, tap, show, titleCard, page, settle }) => {
  await go('/pos/tables', 3000);
  await titleCard();
  const old = page.getByRole('button', { name: 'Close old session' });
  if (await old.isVisible().catch(() => false)) {
    await tap(old, 'If yesterday\'s till was never closed, Trevo asks you to close it first. Tap <b>Close old session</b>.', 2500);
    const dlg = page.locator('[role=dialog]').last();
    await say('Count the cash in the drawer and type it in. Here we tap <b>Same as expected</b> because the count matches.');
    for (let i = 0; i < 6; i++) { const same = dlg.getByRole('button', { name: 'Same as expected' }); if (await same.count()) await same.first().click(); }
    await tap(dlg.getByRole('button', { name: /Close session/ }), 'Then tap <b>Close session</b>.');
    const yes = page.getByRole('button', { name: 'Yes, close it' });
    if (await yes.isVisible({ timeout: 3000 }).catch(() => false)) await tap(yes, '', 8000);
    await page.goto(page.url()); await settle(2000);
  }
  const open = page.getByRole('button', { name: 'Open POS Session' });
  await tap(open, 'Every morning the manager or cashier taps <b>Open POS Session</b>.', 1500);
  await say('Type the <b>opening cash</b>: the money already in the drawer for change.');
  await tap(page.locator('button:visible').filter({ hasText: /zero|confirm|Open POS Session/i }), 'Then confirm. The till is now open and orders can be taken.', 5000);
  await say('The <b>Tables</b> screen shows every table. Green is free, orange has guests.');
});

await chapter('03-waiter-order', 'waiter', PHONE_FRAMED, 'The waiter takes an order', 'On the phone, at the table', async ({ go, say, tap, show, titleCard, ui }) => {
  await go('/pos/tables', 3000);
  await titleCard();
  await say('The waiter opens Trevo on a phone and sees the tables.');
  await tap(ui.getByRole('button', { name: T1 }), 'Tap the guest\'s table, here <b>T1</b>.', 1800);
  await say('The menu opens, with a photo of each dish.');
  await tap(ui.getByRole('button', { name: 'Add Buff Steam Momo' }), 'Tap <b>+</b> on a dish to add it.', 900);
  const add = ui.getByRole('button', { name: 'Add to Order' }); if (await add.count()) await tap(add, 'Choose any option and tap <b>Add to Order</b>.', 900);
  await tap(ui.getByRole('button', { name: 'Add Mango Lassi' }), 'Add a drink the same way.', 900);
  const add2 = ui.getByRole('button', { name: 'Add to Order' }); if (await add2.count()) await tap(add2, '', 900);
  await tap(ui.getByRole('button', { name: /View$/ }), 'Tap <b>View</b> to check the order with the guest.', 1200);
  await tap(ui.getByRole('button', { name: 'Send to kitchen', exact: true }), 'Tap <b>Send to kitchen</b>. The kitchen gets the ticket at once.', 3500);
  await say('The table now shows as busy, so everyone knows guests are seated there.');
});

await chapter('04-kitchen', 'kitchen', DESK, 'The kitchen cooks it', 'Tickets arrive on the kitchen screen by themselves', async ({ go, say, tap, show, titleCard, page }) => {
  await go('/kitchen', 3000);
  await titleCard();
  const card = page.locator('article').filter({ hasText: 'Buff Steam Momo' }).first();
  await show(card, 'Each order appears as a <b>ticket</b>, with the table, the dishes and how long it has waited.');
  await tap(card.getByRole('button', { name: 'Start cooking' }), 'The cook taps <b>Start cooking</b>.', 1500);
  await tap(card.getByRole('button', { name: 'Ready', exact: true }), 'When the food is ready, tap <b>Ready</b>. The waiter is told to pick it up.', 1500);
});

await chapter('05-payment', 'cashier', DESK, 'The guest pays', 'The bill is printed only after payment', async ({ go, say, tap, show, titleCard, page }) => {
  await go('/pos/orders', 3000);
  await titleCard();
  await say('The cashier opens <b>Orders</b>. Every open bill is listed here.');
  await tap(page.getByText(/Table (Nepal Street )?T1\b/), 'Tap the table\'s order to see the bill.', 2000);
  await say('The bill shows each dish, the <b>VAT of 13 percent</b>, and the total. Prices already include VAT.');
  await say('If the guest asks to see the bill first, tap <b>Estimate</b>. It prints a check marked "not a tax invoice".');
  await tap(page.getByRole('button', { name: 'Payment', exact: true }), 'When the guest pays, tap <b>Payment</b>.', 1500);
  const dlg = page.locator('[role=dialog]').last();
  await say('Choose how they pay: <b>cash</b>, <b>card</b>, or a <b>Fonepay QR</b>. You can also split one bill over two ways of paying.');
  await tap(dlg.getByRole('button', { name: /^Pay / }), 'Tap <b>Pay</b>. Now the real tax invoice is printed and the table becomes free.', 6000);
  await say('The bill goes into the books and to the tax office (IRD) by itself. Nobody has to type it twice.');
});

await chapter('06-quick-sale', 'cashier', DESK, 'Takeaway and quick sales', 'Orders without a table', async ({ go, say, tap, show, titleCard, page }) => {
  await go('/pos/pos', 3000);
  await titleCard();
  const takeAway = page.locator('[aria-label="Order type"]').getByText('Take Away', { exact: true });
  await tap(takeAway, 'For a takeaway, a delivery or a phone order, pick the <b>order type</b> on top. Here: <b>Take Away</b>.', 900);
  await tap(page.getByRole('button', { name: /^(Add )?Mango Lassi$/ }), 'Tap the dishes the guest wants.', 900);
  const add = page.getByRole('button', { name: 'Add to Order' }); if (await add.count()) await tap(add, '', 900);
  await tap(page.getByRole('button', { name: /^(Add )?Veg Momo$/ }), '', 900);
  const add2 = page.getByRole('button', { name: 'Add to Order' }); if (await add2.count()) await tap(add2, '', 900);
  await say('The order appears on the right with its total.');
  await tap(page.getByRole('button', { name: 'Send to kitchen', exact: true }), 'Tap <b>Send to kitchen</b>. Payment works the same way as before.', 3000);
});

await chapter('06b-cancel', 'manager', DESK, 'Cancel an order', 'When a guest leaves before paying', async ({ go, say, tap, show, titleCard, page }) => {
  await go('/pos/orders', 3000);
  await titleCard();
  await say('Sometimes a guest leaves, or an order was a mistake. An <b>unpaid</b> order can be cancelled.');
  await tap(page.locator('main').getByText('Take Away', { exact: true }).locator('visible=true'), 'Open the order in <b>Orders</b>.', 2000);
  await tap(page.getByRole('button', { name: 'Cancel order' }), 'Tap the <b>cancel</b> button at the top.', 1200);
  const reason = page.getByRole('textbox', { name: 'Cancellation reason' });
  await show(reason, 'A <b>reason is required</b>, so the manager can see later why it was cancelled.');
  await reason.fill('Guest left before the food');
  await tap(page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }), 'Tap <b>Cancel order</b>. The kitchen is told and the table is free again.', 2500);
  await say('A bill that was already <b>paid</b> is never cancelled. It is <b>refunded</b> instead, with the manager\'s PIN, and the tax office is told.');
});

await chapter('07-manager', 'manager', DESK, 'The manager app', 'Menu, tables, staff and reports', async ({ go, say, tap, show, titleCard, page, settle }) => {
  await go('/trevo/menu', 3000);
  await titleCard();
  await say('In <b>Menu</b> you add dishes, change prices and photos, and switch a dish off when it runs out.');
  const edit = page.getByRole('button', { name: /^Edit / });
  if (await edit.count()) { await tap(edit, 'Tap a dish to change it.', 1500); await say('Change the name, the price, the photo or the kitchen it goes to, then save.'); await page.keyboard.press('Escape'); await settle(800); }
  await go('/trevo/table', 2500);
  await say('In <b>Tables</b> you set up the tables of each branch and the floor layout.');
  await go('/trevo/user', 2500);
  await say('In <b>Staff</b> you add waiters, cashiers and cooks. Each person only sees what their job needs.');
  await go('/trevo/reports', 2500);
  await say('<b>Reports</b> show sales by day, by dish and by staff, the profit of the day, and the tax-office registers.');
  await go('/trevo/reports/today-sales', 3000);
  await say('For example <b>Today\'s sales</b>: every bill of the day with its VAT.');
});

await chapter('07b-reservations', 'manager', DESK, 'Reservations', 'Book a table for later', async ({ go, say, titleCard }) => {
  await go('/pos/reservations', 3000);
  await titleCard();
  await say('In <b>Reservations</b> you book a table for a guest: the name, the phone number, how many people and the time.');
  await say('On the day, the table shows as reserved, and when the guests arrive you seat them with one tap.');
});

await chapter('07c-more', 'manager', DESK, 'More in the manager app', 'Stock, guest ordering, the tax office and settings', async ({ go, say, titleCard }) => {
  await go('/trevo/stock', 3000);
  await titleCard();
  await say('<b>Stock and recipes</b>: each dish can have a recipe, so every sale takes its ingredients out of stock. Trevo warns you when something runs low.');
  await go('/trevo/qr-codes', 3000);
  await say('<b>QR codes</b>: print a code for each table. Guests scan it to see the menu with photos and prices.');
  await go('/trevo/reports/ird/sales', 3500);
  await say('<b>Tax office reports</b>: the IRD sales register, returns, cancellations and the monthly VAT summary, ready to download for the IRD.');
  await go('/trevo/reports/ird/vat-summary', 3500);
  await say('The <b>VAT summary</b> shows the VAT of each month, after returns. Every amount is exact to the paisa.');
  await go('/trevo/settings', 3000);
  await say('<b>Settings</b>: your restaurant details and PAN, payments such as Fonepay, offers, guest points, and the day-end rules.');
  await go('/trevo/settings/ready', 3500);
  await say('<b>Ready to open?</b> checks everything before you start, and tells you what is still missing.');
});

await chapter('08-close-day', 'manager', DESK, 'Close the day', 'Count the cash and close the till', async ({ go, say, tap, show, titleCard, endCard, page, settle }) => {
  await go('/pos/dashboard', 3000);
  await titleCard();
  await say('At the end of the day, every bill must be paid or cancelled. An order the guest left without paying is cancelled with a reason.');
  const close = page.getByRole('button', { name: /Close (the )?(day|session|till)/i });
  await tap(close, 'Then the manager taps <b>Close</b> for the day.', 2500);
  const dlg = page.locator('[role=dialog]').last();
  await say('Count the cash in the drawer and type what you counted. Trevo shows what it expected, and any difference.');
  const same = dlg.getByRole('button', { name: 'Same as expected' });
  if (await same.count()) await tap(same, 'Here the count matches, so we tap <b>Same as expected</b>.', 800);
  for (let i = 0; i < 5; i++) { const more = dlg.getByRole('button', { name: 'Same as expected' }); if (await more.count()) await more.first().click(); }
  await tap(dlg.getByRole('button', { name: /Close session/ }), 'Tap <b>Close session</b>.', 1500);
  const yes = page.getByRole('button', { name: 'Yes, close it' });
  if (await yes.isVisible({ timeout: 3000 }).catch(() => false)) await tap(yes, 'Confirm with <b>Yes, close it</b>.', 8000);
  await say('The day is closed: its sales are in the books and the day report is ready. Tomorrow, open the till again.');
  await endCard('That is a whole day in Trevo', 'Open the till, take orders, cook, take payments, close the day. Thank you for watching!');
});

await browser.close();
fs.writeFileSync(path.join(OUT, '_clips.json'), JSON.stringify(clips, null, 1));
console.log('clips:', clips.filter((c) => c.ok).length, 'ok,', clips.filter((c) => !c.ok).length, 'failed');
