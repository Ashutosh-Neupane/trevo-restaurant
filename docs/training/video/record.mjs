// Records the Trevo training videos from the real screens, on the throwaway copy only (see make_video.sh):
//   1  A day in Trevo           (everyone: waiter, kitchen, cashier, manager)
//   2  Settings                 (owner and manager: every setting, what it does, when to use it)
//   3  Reports, stock and the tax office
// Each chapter is one clip: a caption bar (also spoken, macOS `say`), an amber ring around what is tapped, a cursor.
// Each chapter is also a test: after an action it CHECKS that the screen shows the result (the table moved, two
// bills after a split, a refund in the list...). A failed check fails the chapter, and build.py refuses to make
// a video with a failed chapter, so a video never shows something that did not really work.
//   VIDEO=1 node record.mjs          (default: 1,2,3)       CHAPTERS=1-04-ready,1-06-move-merge   (only these)
//   JOURNEY=1 node record.mjs        the same steps and checks as a fast test (no voice, no video): part of e2e/full_round.sh
import { chromium } from '../../../e2e/node_modules/playwright-core/index.mjs';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const B = process.env.TRAINING_BASE_URL || 'http://trevo-e2e.localhost:8050';
if (!/trevo-e2e\.localhost/.test(B)) throw new Error('Run this on the throwaway copy (trevo-e2e), never on a real site.');
const creds = JSON.parse(fs.readFileSync(path.join(here, '../../../e2e/creds.json'), 'utf8'));
const DESK = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };
const PHONE_FRAMED = { width: 1280, height: 720, framed: true }; // a phone in a frame, the caption beside it
const VOICE = process.env.TRAINING_VOICE || 'Samantha';
const VIDEOS = new Set((process.env.VIDEO || '1,2,3').split(','));
const ONLY = process.env.CHAPTERS ? new Set(process.env.CHAPTERS.split(',')) : null;
const BRANCH = 'Nepal Street';
// JOURNEY=1: the same chapters and checks as a fast test: no voice, no recording, short waits, and after every
// tap a check that the page is not frozen (body blocked with no dialog open, a blank page).
const FAST = process.env.JOURNEY === '1';
const pause = (page, ms) => page.waitForTimeout(FAST ? Math.min(ms, 250) : ms);
async function frozen(page, ui) {
  const fr = ui === page ? page.mainFrame() : page.frames().find((f) => f.name() === 'phone' || /\/(pos|kitchen|trevo|order)/.test(f.url()) && f !== page.mainFrame());
  if (!fr) return '';
  return fr.evaluate(() => {
    const b = document.body; if (!b) return 'no page';
    const open = document.querySelector('[role=dialog],[role=alertdialog],[role=menu],[data-state=open][data-radix-popper-content-wrapper]');
    if (getComputedStyle(b).pointerEvents === 'none' && !open) return 'the page is blocked (pointer-events none) with no dialog open';
    if ((b.innerText || '').trim().length < 3 && !document.querySelector('img,svg,canvas,iframe')) return 'blank page';
    return '';
  }).catch(() => '');
}

// ---------------------------------------------------------------- overlay (runs inside every page)
const OVERLAY = () => {
  const css = `
  #tv-cap{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:min(92vw,1080px);z-index:2147483646;
    background:rgba(17,24,39,.93);color:#fff;font:600 clamp(15px,2.3vw,25px)/1.35 Inter,system-ui,sans-serif;padding:14px 24px;
    border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center;opacity:0;transition:opacity .25s;pointer-events:none}
  #tv-cap b{color:#6ee7b7}
  #tv-cap i{font-style:normal;color:#fcd34d}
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
  html.tv-phone #tv-cap{left:auto;right:5vw;bottom:auto;top:50%;transform:translateY(-50%);width:44vw;max-width:none;text-align:left;
    font-size:30px;padding:28px 32px;background:rgba(6,78,59,.96)}
  html.tv-phone #tv-step{font-size:15px}
  #tv-title .n{font:700 clamp(13px,2vw,18px)/1 Inter,system-ui;letter-spacing:.2em;text-transform:uppercase;color:#a7f3d0;margin-bottom:18px}
  #tv-title .t{font:800 clamp(28px,5vw,56px)/1.15 Inter,system-ui;margin-bottom:16px}
  #tv-title .s{font:500 clamp(15px,2.2vw,24px)/1.4 Inter,system-ui;color:#d1fae5;max-width:900px}
  #tv-title ul{list-style:none;padding:0;margin:8px 0 0;text-align:left;max-width:920px}
  #tv-title li{font:600 clamp(16px,2.4vw,27px)/1.35 Inter,system-ui;margin:0 0 16px;padding-left:46px;position:relative}
  #tv-title li:before{content:"✓";position:absolute;left:0;top:-2px;width:32px;height:32px;border-radius:50%;background:#34d399;color:#064e3b;
    font:800 20px/32px Inter,system-ui;text-align:center}`;
  const boot = () => {
    if (document.getElementById('tv-cap')) return;
    const st = document.createElement('style'); st.textContent = css; document.documentElement.appendChild(st);
    for (const id of ['tv-ring', 'tv-cap', 'tv-cur', 'tv-title']) {
      const el = document.createElement('div'); el.id = id; document.documentElement.appendChild(el);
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
      if (!document.documentElement.classList.contains('tv-phone')) { // keep the caption away from what is pointed at
        const low = r.y + r.height / 2 > innerHeight * 0.55;
        c.style.bottom = low ? 'auto' : '28px'; c.style.top = low ? '22px' : 'auto';
      }
      const p = 8; Object.assign(g.style, { left: r.x - p + 'px', top: r.y - p + 'px', width: r.width + 2 * p + 'px', height: r.height + 2 * p + 'px' }); g.className = 'on'; },
    cursor(x, y) { boot(); const c = document.getElementById('tv-cur'); c.style.transition = ''; c.style.left = x + 'px'; c.style.top = y + 'px'; sessionStorage.setItem('tv-state', JSON.stringify({ x, y })); },
    tap() { const c = document.getElementById('tv-cur'); c.classList.add('tap'); setTimeout(() => c.classList.remove('tap'), 180); },
    title(n, t, s, list) { boot(); const el = document.getElementById('tv-title');
      if (!t) { el.className = ''; return; }
      el.innerHTML = `<div class="n">${n}</div><div class="t">${t}</div>` + (list ? `<ul>${list.map((x) => `<li>${x}</li>`).join('')}</ul>` : `<div class="s">${s || ''}</div>`);
      el.className = 'on'; },
  };
};

// ---------------------------------------------------------------- voice
let voiceDir;
let voiceN = 0;
function speak(text) {
  const plain = text.replace(/<[^>]+>/g, '').replace(/&amp;/g, 'and').replace(/\bRs\.? ?/g, 'rupees ').replace(/·/g, ',')
    .replace(/\bIRD\b/g, 'I R D').replace(/\bPOS\b/g, 'P O S').replace(/\bQR\b/g, 'Q R').replace(/\bPAN\b/g, 'pan').replace(/\bPIN\b/g, 'pin');
  if (FAST) return { file: null, secs: 0 };
  const file = path.join(voiceDir, `v${String(++voiceN).padStart(4, '0')}.aiff`);
  execFileSync('say', ['-v', VOICE, '-r', '170', '-o', file, plain]);
  const info = execFileSync('afinfo', [file]).toString();
  const secs = Number((info.match(/estimated duration: ([\d.]+)/) || [])[1] || 2);
  return { file, secs };
}

// ---------------------------------------------------------------- one screen inside a chapter
// A "screen" is one recorded browser page. Most chapters have one; the kitchen-and-waiter chapter has two
// (two different people signed in, recorded at the same time, put side by side by build.py).
function makeScreen(page, t0, marks, framed) {
  const tv = (fn, ...a) => page.evaluate(([f, args]) => window.__tv && window.__tv[f](...args), [fn, a]).catch(() => {});
  const ui = framed ? page.frameLocator('#phone') : page;
  const uiFrameish = framed ? null : page;
  const settle = async (ms = 1200) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(FAST ? Math.min(ms, 900) : ms); };
  const now = () => (Date.now() - t0) / 1000;
  const point = async (loc) => {
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const r = await loc.boundingBox();
    if (!r) return null;
    await tv('ring', r); await tv('cursor', r.x + r.width / 2, r.y + r.height / 2);
    marks.push({ at: now(), dur: 0.9 });
    await pause(page, 700);
    return r;
  };
  const S = {
    page, ui, tv, settle, point,
    async go(url, ms = 2200) {
      if (framed) { await page.locator('#phone').evaluate((f, u) => { f.src = u; }, B + url); await page.waitForTimeout(FAST ? ms : ms + 1500); return; }
      await page.goto(B + url, { waitUntil: 'domcontentloaded', timeout: 90000 }); await settle(ms);
    },
    async tap(loc, html, after = 1200, say) {
      loc = loc.first();
      await loc.waitFor({ state: 'visible', timeout: 45000 });
      await point(loc);
      if (html) await say(html, 0.3);
      await tv('tap'); await page.waitForTimeout(200);
      await tv('ring', null);
      marks.push({ at: now(), dur: Math.min(2.6, 0.6 + after / 1000) });
      await loc.click();
      await settle(after);
      if (FAST) { await page.waitForTimeout(400); const why = await frozen(page, uiFrameish || page); if (why) throw new Error('frozen after a tap: ' + why); }
    },
    async type(loc, text) {
      loc = loc.first(); await loc.waitFor({ state: 'visible', timeout: 45000 }); await point(loc); await tv('ring', null);
      marks.push({ at: now(), dur: 1.6 }); await loc.fill(''); await loc.click(); await page.waitForTimeout(350); await page.keyboard.press('ControlOrMeta+a'); await loc.pressSequentially(String(text), { delay: 90 }); await page.waitForTimeout(500);
    },
  };
  return S;
}

// ---------------------------------------------------------------- a chapter = one recorded clip
let browser;
const clipsByVideo = {};
const chapterNo = {};

async function chapter(video, id, who, viewport, title, subtitle, body) {
  const key = `${video}-${id}`;
  if (!VIDEOS.has(video)) return;
  chapterNo[video] = (chapterNo[video] || 0) + 1;
  if (ONLY && !ONLY.has(key)) return;
  const n0 = chapterNo[video];
  const out = path.join(here, 'clips', FAST ? 'journey' : `v${video}`);
  voiceDir = path.join(out, 'voice');
  const voice = [], marks = [];
  const people = Array.isArray(who) ? who : [who];
  const views = Array.isArray(who) ? viewport : [viewport];
  const ctxs = [], pages = [];
  for (let i = 0; i < people.length; i++) {
    const size = { width: views[i].width, height: views[i].height };
    const ctx = await browser.newContext({ viewport: size, hasTouch: views[i] === PHONE, deviceScaleFactor: 1, ...(FAST ? {} : { recordVideo: { dir: path.join(out, `${key}-${i}`), size } }) });
    ctx.setDefaultTimeout(30000); ctx.setDefaultNavigationTimeout(90000);
    await ctx.addInitScript(OVERLAY);
    const res = await ctx.request.post(B + '/api/method/login', { form: creds[people[i]], timeout: 120000 });
    if (!res.ok()) throw new Error('login ' + people[i]);
    ctxs.push(ctx);
  }
  const t0 = Date.now(); // every screen records from its page's start: the offsets line them up in build.py
  const offsets = [];
  for (const ctx of ctxs) { const p = await ctx.newPage(); offsets.push((Date.now() - t0) / 1000); pages.push(p); }
  const screens = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (views[i].framed) {
      await page.goto(B + '/api/method/ping', { timeout: 90000 });
      await page.setContent(`<!doctype html><html class="tv-phone"><body style="margin:0;height:100vh;overflow:hidden;background:linear-gradient(135deg,#064e3b,#047857)">
        <div style="position:absolute;left:7vw;top:50%;transform:translateY(-50%);width:362px;height:686px;padding:12px;border-radius:44px;background:#0b1220;box-shadow:0 30px 60px rgba(0,0,0,.45)">
        <iframe id="phone" src="about:blank" style="width:390px;height:740px;border:0;border-radius:32px;transform:scale(.927);transform-origin:0 0;background:#fff"></iframe></div></body></html>`);
      await page.evaluate(() => window.__tv && window.__tv.boot());
    }
    screens.push(makeScreen(page, t0, marks, !!views[i].framed));
  }
  const main = screens[0];
  let n = 0;
  // the caption shows on screen `on` (default: the first), the voice is laid on the chapter's timeline
  const say = async (html, extra = 0.6, on = main) => {
    const v = speak(html); voice.push({ file: v.file, at: (Date.now() - t0) / 1000, secs: v.secs });
    await on.tv('cap', `${title} · step ${++n}`, html);
    await pause(on.page, (v.secs + extra) * 1000);
  };
  const tap = (loc, html, after, on = main) => on.tap(loc, html, after, (h, x) => say(h, x, on));
  const type = (loc, text, on = main) => on.type(loc, text);
  const show = async (loc, html, on = main) => { loc = loc.first(); await loc.waitFor({ state: 'visible', timeout: 45000 }); await on.point(loc); await say(html, 0.6, on); await on.tv('ring', null); };
  // a highlight that is only nice to have: when the thing is not on the screen, the caption is still said
  const hint = async (loc, html, on = main) => {
    loc = loc.first();
    if (await loc.isVisible({ timeout: 4000 }).catch(() => false)) { await on.point(loc); await say(html, 0.6, on); await on.tv('ring', null); } else await say(html, 0.6, on);
  };
  // a check: what the caption says happened must really be on the screen
  const check = async (what, fn, timeout = 40000) => { // patient: the video cuts the waiting out anyway
    const end = Date.now() + timeout; let last = '';
    while (Date.now() < end) { try { if (await fn()) return; } catch (e) { last = String(e.message).split('\n')[0]; } await main.page.waitForTimeout(400); }
    throw new Error(`check failed: ${what} ${last}`);
  };
  let start = 0;
  const allTv = (...a) => Promise.all(screens.map((s) => s.tv(...a)));
  const titleCard = async () => {
    await allTv('title', `Video ${video} · chapter ${n0}`, title, subtitle);
    start = Math.max(0, (Date.now() - t0) / 1000 - 0.05);
    const v = speak(`${title}. ${subtitle || ''}`); voice.push({ file: v.file, at: (Date.now() - t0) / 1000, secs: v.secs });
    await pause(main.page, Math.max(3000, (v.secs + 0.7) * 1000));
    await allTv('title', '', ''); await pause(main.page, 400);
  };
  // the "Remember" card at the end of a chapter: two or three points, read out
  const remember = async (points) => {
    await allTv('cap', '', ''); await allTv('ring', null);
    await allTv('title', 'Remember', title, '', points);
    const v = speak('Remember. ' + points.join('. ') + '.'); voice.push({ file: v.file, at: (Date.now() - t0) / 1000, secs: v.secs });
    await pause(main.page, (v.secs + 1.2) * 1000);
  };
  const endCard = async (t, sub) => {
    await allTv('cap', '', ''); await allTv('title', '', t, sub);
    const v = speak(`${t}. ${sub || ''}`); voice.push({ file: v.file, at: (Date.now() - t0) / 1000, secs: v.secs });
    await pause(main.page, Math.max(4000, (v.secs + 1.5) * 1000));
  };
  let ok = true, error = '';
  try {
    await body({ ...main, screens, say, tap, type, show, hint, check, titleCard, remember, endCard });
    await allTv('cap', '', ''); await main.page.waitForTimeout(600);
  } catch (e) {
    ok = false; error = String(e.message).split('\n')[0];
    fs.mkdirSync(out, { recursive: true });
    await main.page.screenshot({ path: path.join(out, `${key}-FAILED.png`) }).catch(() => {});
  }
  const files = [];
  for (let i = 0; i < pages.length; i++) { const v = pages[i].video(); await ctxs[i].close(); files.push(v ? await v.path() : null); }
  const list = (clipsByVideo[video] ||= []);
  const entry = { id: key, n: n0, title, ok, error, file: files[0], files, offsets, viewports: views, viewport: views[0], voice, marks, start };
  const at = list.findIndex((c) => c.id === key);
  if (at >= 0) list[at] = entry; else list.push(entry);
  list.sort((a, b) => a.n - b.n);
  console.log(ok ? 'ok  ' : 'FAIL', key, error);
}

// ---------------------------------------------------------------- before recording
async function api(who, method, data) {
  const ctx = await browser.newContext();
  await ctx.request.post(B + '/api/method/login', { form: creds[who], timeout: 120000 });
  const res = await ctx.request.post(B + '/api/method/' + method, { data, timeout: 120000 });
  const text = await res.text(); await ctx.close();
  if (!res.ok()) throw new Error(`${method}: ${text.slice(0, 200)}`);
  return JSON.parse(text).message;
}

browser = await chromium.launch();
if (FAST) fs.rmSync(path.join(here, 'clips', 'journey'), { recursive: true, force: true });
for (const v of FAST ? [] : VIDEOS) { // the journey test never touches the kept video clips
  const dir = path.join(here, 'clips', `v${v}`);
  if (!ONLY) fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'voice'), { recursive: true });
  const f = path.join(dir, '_clips.json');
  if (ONLY && fs.existsSync(f)) clipsByVideo[v] = JSON.parse(fs.readFileSync(f, 'utf8'));
}
if (ONLY) voiceN = 1000 * (1 + Math.floor(Date.now() / 1000) % 8); // re-recorded chapters never overwrite kept voices
// a refund is approved with a manager's PIN: a fresh test PIN for the copy's manager, never shown or kept
const PIN = String(crypto.randomInt(100000, 999999));
await api('manager', 'trevo.trevo.api.trevo_refunds.set_manager_pin', { branch: BRANCH, manager: creds.manager.usr, pin: PIN, confirmation: PIN });
const WRONG_PIN = PIN === '111111' ? '222222' : '111111';

const T = (n) => new RegExp(`^Table ${BRANCH} T${n},`);
const tableIs = (n, state) => new RegExp(`^Table ${BRANCH} T${n}, ${state}`);
const dialog = (page) => page.locator('[role=dialog]').last();
const tableActions = (page, n) => page.getByRole('button', { name: T(n) }).getByRole('button', { name: 'Table actions' }); // the dots sit inside the table's card

// ================================================================= VIDEO 1: A day in Trevo
await chapter('1', '01-welcome', 'manager', DESK, 'Welcome to Trevo', 'One restaurant day, from opening to closing', async ({ go, say, hint, titleCard, remember, page }) => {
  await go('/trevo/dashboard', 3500);
  await titleCard();
  await say('Trevo has <b>three screens</b>: the <b>POS</b> on the phones and the till, where orders and bills are made; the <b>kitchen screen</b>; and this <b>manager app</b>.');
  await say('Every person signs in with their own login and sees only what their job needs: the <b>waiter</b>, the <b>cashier</b>, the <b>kitchen</b> and the <b>manager</b>.');
  await hint(page.getByRole('navigation').first(), 'On the left is the manager app: dashboard, menu, stock, tables, reports and settings.');
  await say('This video follows <b>one day</b>: open the till, take an order, cook it, serve it, take the payment, and close the day. And everything that can go differently on the way.');
  await remember(['Three screens: POS, kitchen, manager app', 'Each person has their own login', 'A day: open, order, cook, serve, pay, close']);
});

await chapter('1', '02-open-day', 'manager', DESK, 'Open the day', 'Count the cash in the drawer and open the till', async ({ go, say, tap, type, show, hint, check, titleCard, remember, page, settle }) => {
  await go('/pos/tables', 3000);
  await titleCard();
  const old = page.getByRole('button', { name: 'Close old session' });
  if (await old.isVisible({ timeout: 3000 }).catch(() => false)) {
    await show(old, 'If an earlier day was <b>never closed</b>, Trevo stops you here. No new order can be taken on an old day.');
    await tap(old, 'Tap <b>Close old session</b>, and count that day\'s money first.', 2500);
    await hint(dialog(page).getByText(/Expected/).first(), 'Trevo shows what it <b>expected</b> for each way of paying. Type what is really in the drawer.');
    for (const same of await dialog(page).getByRole('button', { name: 'Same as expected' }).all()) await same.click().catch(() => {});
    await tap(dialog(page).getByRole('button', { name: /^Close session$/ }), 'Then tap <b>Close session</b>.', 1500);
    const yes = page.getByRole('button', { name: 'Yes, close it' });
    if (await yes.isVisible({ timeout: 4000 }).catch(() => false)) await tap(yes, 'Trevo asks once more, because a closed day cannot be opened again: <b>Yes, close it</b>.', 9000);
    await page.goto(page.url(), { waitUntil: 'domcontentloaded', timeout: 90000 }); await settle(2500);
  }
  await say('Every morning the manager or cashier opens the till here.');
  const cash = page.getByRole('row', { name: /^Cash/ }).locator('input').or(page.locator('input').first()).first();
  await show(cash, 'Type the <b>opening cash</b>: the money already in the drawer for change. Here, 2,000 rupees. Opening with nothing at all needs one more tap, so it is never a mistake.');
  await type(cash, '2000');
  await tap(page.getByRole('button', { name: 'Open POS Session' }), 'Then tap <b>Open POS Session</b>.', 2500);
  const again = page.getByRole('button', { name: /Confirm & Open/ });
  if (await again.isVisible({ timeout: 2500 }).catch(() => false)) await tap(again, 'And <b>Confirm and open</b>.', 5000);
  await page.goto(B + '/pos/tables', { waitUntil: 'domcontentloaded', timeout: 90000 }); await settle(2500);
  await check('the tables are shown', () => page.getByRole('button', { name: T(1) }).isVisible());
  await say('The <b>Tables</b> screen shows every table: <b>free</b>, <b>occupied</b>, waiting for the <b>bill</b>, or <b>food ready</b>.');
  await remember(['Open the till every morning with the cash in the drawer', 'An old day that was never closed must be closed first', 'A closed day cannot be opened again']);
});

await chapter('1', '03-waiter-order', 'waiter', PHONE_FRAMED, 'The waiter takes an order', 'On the phone, at the table', async ({ go, say, tap, hint, check, titleCard, remember, ui }) => {
  await go('/pos/tables', 3000);
  await titleCard();
  await say('The waiter opens Trevo on a phone. Here are the tables.');
  await tap(ui.getByRole('button', { name: T(1) }), 'Tap the guest\'s table, here <b>T1</b>.', 1800);
  await say('The menu opens, with a photo and a price for each dish.');
  await tap(ui.getByRole('button', { name: 'Add Buff Steam Momo' }), 'Tap <b>+</b> on a dish to add it.', 900);
  const add = ui.getByRole('button', { name: 'Add to Order' }); if (await add.count()) await tap(add, 'Choose any option and tap <b>Add to Order</b>.', 900);
  await tap(ui.getByRole('button', { name: 'Add Mango Lassi' }), 'Add a drink the same way. Tap <b>+</b> again for two.', 900);
  const add2 = ui.getByRole('button', { name: 'Add to Order' }); if (await add2.count()) await tap(add2, '', 900);
  await tap(ui.getByRole('button', { name: /View$/ }), 'Tap <b>View</b> to read the order back to the guest.', 1200);
  await hint(ui.getByRole('button', { name: /Note|extras|Edit item/ }), 'A wish like <i>less spicy</i> goes in the dish\'s <b>note</b>. The kitchen sees it on the ticket.');
  await tap(ui.getByRole('button', { name: 'Send to kitchen', exact: true }), 'Tap <b>Send to kitchen</b>. The kitchen gets the ticket at once.', 2500);
  await tap(ui.getByRole('link', { name: 'Tables' }).or(ui.getByRole('button', { name: 'Tables' })), 'Back to <b>Tables</b>.', 2500);
  await check('T1 is occupied', () => ui.getByRole('button', { name: tableIs(1, 'Occupied') }).isVisible());
  await hint(ui.getByRole('button', { name: T(1) }), 'T1 is now <b>occupied</b>, with the waiter\'s name and the bill so far.');
  await remember(['Tap the table, add dishes, Send to kitchen', 'A note on a dish reaches the kitchen', 'The table shows occupied until the bill is paid']);
});

await chapter('1', '04-ready', ['kitchen', 'waiter'], [DESK, PHONE], 'From the kitchen to the table', 'What happens after the cook taps Ready', async ({ screens, say, tap, show, hint, check, titleCard, remember }) => {
  const [K, W] = screens;
  await Promise.all([K.go('/kitchen', 3000), W.go('/pos/tables', 3000)]);
  await titleCard();
  await say('On the left, the <b>kitchen screen</b>. On the right, the <b>waiter\'s phone</b>. Two people, at the same time.');
  const card = K.page.locator('article').filter({ hasText: 'Buff Steam Momo' }).first();
  await show(card, 'The order arrived as a <b>ticket</b>: the table, the dishes, the notes, and how long it has waited.');
  await tap(card.getByRole('button', { name: 'Start cooking' }), 'The cook taps <b>Start cooking</b>, so everyone knows it is on the stove.', 1500);
  await tap(card.getByRole('button', { name: 'Ready', exact: true }), 'When the food is ready, the cook taps <b>Ready</b>.', 2000);
  const bell = W.page.getByRole('button', { name: /^Notifications/ });
  await check('the waiter is told', async () => /waiting/.test((await bell.getAttribute('aria-label')) || ''));
  await show(bell, 'At once the <b>waiter\'s phone rings</b>, and the bell shows how many dishes are waiting.');
  await hint(W.page.getByRole('button', { name: T(1) }), 'The table shows <b>Food ready</b> too.');
  await tap(bell, 'The waiter opens the bell.', 1200, W);
  const taken = W.page.getByRole('button', { name: `Taken, Table ${BRANCH} T1` });
  await W.point(taken.first());
  await say('It says which table and which dishes. The waiter carries the food out and taps <b>Taken</b>.');
  await tap(taken, '', 2000, W);
  await check('the alert is gone', async () => !/waiting/.test((await bell.getAttribute('aria-label')) || ''));
  await say('The ticket has left the kitchen screen. If the cook tapped Ready by mistake, they can <b>recall</b> it for a few minutes, but never after the bill is paid or cancelled.');
  await remember(['Start cooking, then Ready', 'Ready rings the phone of the waiter who took the order', 'The waiter taps Taken when the food is on the table']);
});

await chapter('1', '05-add-more', 'waiter', PHONE_FRAMED, 'The guest wants more', 'Add dishes to a running order', async ({ go, say, tap, hint, check, titleCard, remember, ui }) => {
  await go('/pos/tables', 3000);
  await titleCard();
  const card = ui.getByRole('button', { name: T(1) });
  const open = card.getByRole('button', { name: 'Open', exact: true });
  await tap((await open.count()) ? open : ui.getByRole('button', { name: T(1) }), 'The guest at T1 asks for tea. Tap <b>Open</b> on the table.', 2000);
  await say('The same bill opens. What was already sent stays on it.');
  await tap(ui.getByRole('button', { name: 'Add Masala Tea' }), 'Add the <b>Masala Tea</b>.', 900);
  const add = ui.getByRole('button', { name: 'Add to Order' }); if (await add.count()) await tap(add, '', 900);
  const view = ui.getByRole('button', { name: /View$/ }); if (await view.isVisible().catch(() => false)) await tap(view, '', 1200);
  await hint(ui.getByText('Sent').first(), 'Dishes marked <b>Sent</b> are already in the kitchen.');
  await tap(ui.getByRole('button', { name: /^(Send to kitchen|Update Order)$/ }), 'Tap <b>Update Order</b>. Only the <b>new tea</b> goes to the kitchen, on a new ticket. The momo is not cooked twice.', 2500);
  await tap(ui.getByRole('link', { name: 'Tables' }).or(ui.getByRole('button', { name: 'Tables' })), '', 2500);
  await check('T1 shows the tea on its bill (Rs 420)', async () => /420/.test(await card.innerText()));
  await hint(card.getByText(/Rs 420/), 'The bill of T1 is now <b>420 rupees</b>.');
  await remember(['Open the same table to add more', 'Only new dishes go to the kitchen', 'One table, one bill']);
});

await chapter('1', '06-move-merge', 'manager', DESK, 'Move or join tables', 'When guests change tables, or a big group sits together', async ({ go, say, tap, hint, check, titleCard, remember, page }) => {
  await go('/pos/tables', 3000);
  await titleCard();
  await say('The guests at T1 want to sit by the window, at <b>T2</b>. Their order moves with them.');
  await tap(tableActions(page, 1), 'Tap the <b>three dots</b> on T1.', 900);
  await tap(page.getByRole('menuitem', { name: 'Transfer table' }), 'Choose <b>Transfer table</b>.', 1200);
  await tap(dialog(page).getByRole('button', { name: new RegExp(`^${BRANCH} T2`) }), 'Only <b>free</b> tables are listed. Pick <b>T2</b>.', 600);
  await tap(dialog(page).getByRole('button', { name: 'Transfer', exact: true }), 'Tap <b>Transfer</b>.', 2500);
  await check('T2 has the order and T1 is free', async () =>
    (await page.getByRole('button', { name: tableIs(2, 'Occupied') }).isVisible()) && (await page.getByRole('button', { name: tableIs(1, 'Free') }).isVisible()));
  await say('T2 now has the order, the bill and the waiter. T1 is <b>free</b> again.');
  await say('Now four friends join them. Put a free table next to theirs: <b>merge</b>.');
  await tap(tableActions(page, 2), 'Tap the three dots on <b>T2</b>.', 900);
  await tap(page.getByRole('menuitem', { name: 'Merge tables' }), 'Choose <b>Merge tables</b>.', 1200);
  await tap(dialog(page).getByRole('button', { name: new RegExp(`^${BRANCH} T3`) }), 'Pick <b>T3</b>.', 600);
  await tap(dialog(page).getByRole('button', { name: 'Merge', exact: true }), 'Tap <b>Merge</b>.', 2500);
  await check('T2 and T3 are merged', async () => /T3/.test(await page.getByRole('button', { name: T(2) }).locator('xpath=..').innerText()));
  await hint(page.getByRole('button', { name: T(2) }), 'T2 and T3 are now <b>one party with one bill</b>.');
  await tap(tableActions(page, 2), 'Later, from the same menu, you can <b>unmerge</b> them.', 900);
  await hint(page.getByRole('menuitem', { name: /Unmerge/ }), 'A merged table <b>cannot be transferred</b>: unmerge it first. That keeps the bill of each table clear.');
  await page.keyboard.press('Escape');
  await remember(['Transfer table: the order moves to a free table', 'Merge tables: one party, one bill', 'Unmerge before you transfer a merged table']);
});

await chapter('1', '07-split', 'manager', DESK, 'Split a bill', 'When friends want to pay separately', async ({ go, say, tap, hint, check, titleCard, remember, page }) => {
  await go('/pos/orders', 3000);
  await titleCard();
  await tap(page.getByRole('main').getByRole('button', { name: /^Table T2/ }), 'In <b>Orders</b>, open the bill of T2.', 2000);
  await say('One guest wants to pay for the <b>Mango Lassi</b> himself.');
  await tap(page.getByRole('button', { name: 'Order actions' }), 'Tap the <b>three dots</b> at the top of the bill.', 900);
  await tap(page.getByRole('button', { name: 'Split bill' }), 'Choose <b>Split bill</b>.', 1500);
  await tap(dialog(page).getByRole('button', { name: /^Mango Lassi/ }), 'Tap the dishes that move to the <b>new bill</b>.', 900);
  await hint(dialog(page).getByText('Moves to new bill'), 'Trevo shows what <b>stays</b> and what <b>moves</b>, with the VAT worked out for each bill.');
  await tap(dialog(page).getByRole('button', { name: 'Split bill', exact: true }), 'Tap <b>Split bill</b>.', 2500);
  await page.keyboard.press('Escape').catch(() => {});
  await go('/pos/orders', 2500);
  await check('two open bills', async () => (await page.getByRole('main').getByRole('button', { name: /INV-/ }).count()) >= 2);
  await say('Now there are <b>two bills</b>, marked <b>split 1 of 2</b> and <b>2 of 2</b>. Each gets its own tax invoice when it is paid.');
  await say('The opposite also works: <b>Merge bill</b> puts two bills of the same party together.');
  await remember(['Split bill moves dishes to a new bill', 'Each part is paid and printed on its own', 'Merge bill joins two bills']);
});

await chapter('1', '08-payment', 'cashier', DESK, 'The guest pays', 'Cash, card, QR, or two ways at once', async ({ go, say, tap, type, show, hint, check, titleCard, remember, page }) => {
  await go('/pos/orders', 3000);
  await titleCard();
  // the part that stayed on the original bill: the momo and the tea
  await tap(page.getByRole('main').getByRole('button', { name: /^Table T2/ }).filter({ hasText: /Rs 240\b/ }),
    'The cashier opens <b>Orders</b> and taps the bill.', 2000);
  await hint(page.getByText(/VAT @/), 'The bill shows each dish, the <b>VAT of 13 percent</b>, and the total. Here the prices already include VAT.');
  await hint(page.getByRole('button', { name: 'Estimate' }), 'If the guest wants to check first, <b>Estimate</b> prints a check marked <i>not a tax invoice</i>.');
  await tap(page.getByRole('button', { name: 'Payment', exact: true }), 'When the guest pays, tap <b>Payment</b>.', 1500);
  const dlg = dialog(page);
  const total = Number(((await dlg.getByRole('button', { name: /^Pay Rs/ }).innerText()).match(/[\d,]+/) || ['0'])[0].replace(/,/g, ''));
  await say('The guest pays <b>100 rupees in cash</b> and the rest by <b>card</b>.');
  await type(dlg.locator('input[aria-label=Cash]'), '100');
  await check('short is shown', () => dlg.getByText(/Short by/).isVisible());
  await show(dlg.getByText(/Short by/), 'Trevo shows how much is still <b>missing</b>. A bill cannot be paid short.');
  await tap(dlg.locator('input[aria-label=Card]'), 'Tap <b>Card</b>: the rest is filled in by itself.', 800);
  await check('the card box has the rest', async () => Number(await dlg.locator('input[aria-label=Card]').inputValue()) === total - 100);
  await say('Card, QR, eSewa and Khalti can never be more than the bill. <b>Only cash gives change.</b>');
  await tap(dlg.getByRole('button', { name: /^Pay Rs/ }), 'Tap <b>Pay</b>. Now the real <b>tax invoice</b> is printed, with the bill number the tax office knows.', 6000);
  await check('payment done', () => page.getByText(/Payment successful/).isVisible());
  await tap(page.getByRole('button', { name: 'Done' }), '', 1500);
  await go('/pos/orders', 2500);
  await tap(page.getByRole('main').getByRole('button', { name: /^Table T2/ }).first(), 'Now the second part, the Mango Lassi.', 2000);
  await tap(page.getByRole('button', { name: 'Payment', exact: true }), '', 1500);
  await say('This guest gives a <b>500 rupee</b> note.');
  await type(dialog(page).locator('input[aria-label=Cash]'), '500');
  await show(dialog(page).getByText(/Change due/), 'Trevo works out the <b>change</b> to give back.');
  await tap(dialog(page).getByRole('button', { name: /^Pay Rs/ }), 'Tap <b>Pay</b>.', 6000);
  await check('second payment done', () => page.getByText(/Payment successful/).isVisible());
  await tap(page.getByRole('button', { name: 'Done' }), '', 1500);
  await go('/pos/tables', 2500);
  await check('T2 is free after payment', () => page.getByRole('button', { name: tableIs(2, 'Free') }).isVisible());
  await say('With every bill paid, the tables are <b>free</b> again. Each bill goes into the <b>books</b> and to the <b>tax office</b> by itself.');
  await remember(['The tax invoice is printed only after payment', 'Two ways of paying on one bill is fine', 'Only cash gives change']);
});

await chapter('1', '09-takeaway', 'cashier', DESK, 'Takeaway, delivery and phone orders', 'Orders without a table', async ({ go, tap, hint, check, titleCard, remember, page }) => {
  await go('/pos/pos', 3000);
  await titleCard();
  await hint(page.getByRole('radiogroup', { name: 'Order type' }), 'On the till, pick the <b>order type</b>: dine in, <b>take away</b>, delivery, phone in, or a delivery app.');
  await tap(page.getByRole('radio', { name: 'Take Away' }), 'Here: <b>Take Away</b>.', 900);
  await tap(page.getByRole('button', { name: /^(Add )?Veg Momo$/ }), 'Tap the dishes the guest wants.', 900);
  const add = page.getByRole('button', { name: 'Add to Order' }); if (await add.count()) await tap(add, '', 900);
  await tap(page.getByRole('button', { name: /^(Add )?Masala Tea$/ }), '', 900);
  const add2 = page.getByRole('button', { name: 'Add to Order' }); if (await add2.count()) await tap(add2, '', 900);
  await hint(page.getByPlaceholder(/Search customer/), 'For delivery and phone orders, add the guest\'s <b>name and phone</b>, so the rider can reach them.');
  await tap(page.getByRole('button', { name: 'Send to kitchen', exact: true }), 'Tap <b>Send to kitchen</b>. It is paid the same way, from Orders.', 3000);
  await go('/pos/orders', 2500);
  await check('the takeaway is open', () => page.getByRole('main').getByRole('button', { name: /^Take Away/ }).first().isVisible());
  await remember(['Pick the order type before the dishes', 'Delivery and phone orders need the guest\'s name and phone']);
});

await chapter('1', '10-cancel', 'manager', DESK, 'Cancel an order', 'When a guest leaves before paying', async ({ go, say, tap, type, show, check, titleCard, remember, page }) => {
  await go('/pos/orders', 3000);
  await titleCard();
  await say('The takeaway guest phones: they will not come. An <b>unpaid</b> order can be cancelled.');
  await tap(page.getByRole('main').getByRole('button', { name: /^Take Away/ }).first(), 'Open the order.', 2000);
  await tap(page.getByRole('button', { name: 'Cancel order' }), 'Tap the red <b>cancel</b> button.', 1200);
  const reason = page.getByRole('textbox', { name: 'Cancellation reason' });
  const confirm = dialog(page).getByRole('button', { name: 'Cancel order' });
  await check('cancel waits for a reason', () => confirm.isDisabled());
  await show(confirm, 'The button stays <b>pale</b>: a <b>reason is required</b>, so the manager can see later why.');
  await type(reason, 'Guest did not come');
  await tap(confirm, 'Tap <b>Cancel order</b>. The kitchen is told to stop.', 3000);
  await check('the takeaway is gone from Open', async () => !(await page.getByRole('main').getByRole('button', { name: /^Take Away/ }).first().isVisible().catch(() => false)));
  await say('A bill that was already <b>paid</b> is never cancelled. It is <b>refunded</b>. That is next.');
  await remember(['Only unpaid orders are cancelled', 'Every cancel needs a reason', 'A paid bill is refunded, not cancelled']);
});

await chapter('1', '11-refund', 'manager', DESK, 'Refund a paid bill', 'With the manager\'s PIN', async ({ go, say, tap, type, show, hint, check, titleCard, remember, page }) => {
  await go('/pos/orders', 3000);
  await titleCard();
  await tap(page.getByRole('tab', { name: 'Recently Paid' }), 'A guest comes back: the momo was cold. Open <b>Recently Paid</b>.', 2000);
  await tap(page.getByRole('main').getByRole('button', { name: /^Table T2 .*Paid/ }).filter({ hasText: /240/ }).first(), 'Open the bill.', 2000);
  await tap(page.getByRole('button', { name: 'Return / refund' }), 'Tap <b>Return / refund</b>.', 2500);
  const dlg = dialog(page);
  const qty = dlg.locator('input[aria-label="Buff Steam Momo quantity to return"]');
  await show(qty, 'Choose <b>which dishes</b> and how many go back. Trevo works out the money, with the VAT and any discount of the bill.');
  await qty.fill('1'); await page.waitForTimeout(1500);
  await hint(dlg.getByText(/Refund amount/), 'Here is the <b>refund amount</b>.');
  await tap(dlg.getByRole('combobox').filter({ hasText: /Choose a manager/ }).or(dlg.getByRole('combobox', { name: /manager/i })).first(), 'Choose the <b>approving manager</b>.', 800);
  await page.getByRole('option').first().click(); await page.waitForTimeout(600);
  await type(dlg.getByPlaceholder(/wrong dish/), 'Momo was cold');
  await say('Now the manager types their <b>PIN</b>. Let us try a <b>wrong</b> one first.');
  await type(dlg.getByPlaceholder('4 to 6 digits'), WRONG_PIN);
  await tap(dlg.getByRole('button', { name: 'Approve and record refund' }), '', 2500);
  await check('a wrong PIN is refused', async () => (await dlg.isVisible()) && !(await page.getByText(/Refund recorded/).first().isVisible().catch(() => false)));
  await say('<b>Refused.</b> After five wrong tries the PIN is locked for five minutes, so nobody can guess it.');
  await type(dlg.getByPlaceholder('4 to 6 digits'), PIN);
  await tap(dlg.getByRole('button', { name: 'Approve and record refund' }), 'With the right PIN, the refund is <b>recorded</b>.', 3500);
  await check('the refund is recorded', () => page.getByText(/Refund recorded/).first().isVisible());
  await say('A <b>credit note</b> is made, and a refund slip can be printed for the guest. The tax office is told by itself.');
  await page.keyboard.press('Escape').catch(() => {});
  await go('/pos/orders', 2000);
  await page.getByRole('tab', { name: 'Recently Paid' }).click(); await page.waitForTimeout(2500);
  const ref = page.getByRole('main').getByRole('button').filter({ hasText: 'Refund' }).first();
  await check('the refund shows as a refund in the list', () => ref.isVisible());
  await show(ref, 'In the list it shows as a <b>Refund</b>, linked to the bill it returns. A refund cannot be refunded again.');
  await say('A bill can be refunded for up to <b>7 days</b> after it was paid. Older bills are refused.');
  await remember(['A refund needs a manager\'s PIN and a reason', 'Choose the dishes; Trevo works out the money and VAT', 'Up to 7 days after payment']);
});

await chapter('1', '12-reservation', 'manager', DESK, 'Reserve a table', 'Book a table for later', async ({ go, say, tap, type, hint, check, titleCard, remember, page }) => {
  await go('/pos/tables', 3000);
  await titleCard();
  await tap(tableActions(page, 5), 'A guest phones to book a table for tonight. Tap the three dots on a free table.', 900);
  await tap(page.getByRole('menuitem', { name: 'Reserve table' }), 'Choose <b>Reserve table</b>.', 1500);
  const dlg = dialog(page);
  await type(dlg.getByPlaceholder(/Search customer/), 'Manish');
  await tap(dlg.getByRole('button', { name: /^Manish / }).first(), 'Pick the guest, or <b>add a new one</b>.', 800);
  const phone = dlg.getByPlaceholder('98XXXXXXXX');
  if (!(await phone.inputValue().catch(() => ''))) await type(phone, '9841000000');
  const persons = dlg.locator('input[type=number]').first();
  if (await persons.isVisible().catch(() => false)) await type(persons, '4');
  const time = dlg.locator('input[type=time]').first();
  if (await time.isVisible().catch(() => false)) await time.fill('19:30');
  await hint(dlg.getByText(/Reservation Time/), 'Type <b>how many people</b> and the <b>time</b>, and any special request.');
  await tap(dlg.getByRole('button', { name: 'Reserve Table' }), 'Tap <b>Reserve Table</b>.', 2500);
  await go('/pos/reservations', 2500);
  await check('the reservation is listed', () => page.getByText(/Manish/).first().isVisible());
  await hint(page.getByText(/Manish/).first(), 'The <b>Reservations</b> screen lists the bookings of the day, as a list or on a timeline.');
  await say('Shortly before the time, the table shows as <b>reserved</b>, and Trevo refuses a new order on it, so nobody else is seated there.');
  await remember(['Reserve from the table\'s three dots', 'The guest, the phone, how many people and the time', 'See the day in Reservations']);
});

await chapter('1', '13-close-day', 'manager', DESK, 'Close the day', 'Count the cash and close the till', async ({ go, say, tap, type, hint, check, titleCard, remember, endCard, page }) => {
  await go('/pos/dashboard', 3000);
  await titleCard();
  await say('At the end of the day, every bill must be <b>paid</b> or <b>cancelled</b>. Trevo warns you about any order that is still open.');
  await tap(page.getByRole('button', { name: /Close (the )?(day|session|till)/i }), 'The manager taps <b>Close day</b>.', 2500);
  const dlg = dialog(page);
  await hint(dlg.getByText(/Expected/).first(), 'Trevo shows the cash it <b>expects</b>: the opening cash, plus the cash taken today, minus cash refunds.');
  const expected = Number(((await dlg.getByText(/Expected/).first().innerText()).match(/[\d,]+(\.\d+)?/) || ['0'])[0].replace(/,/g, ''));
  await say('Count the drawer. Suppose you count <b>100 rupees less</b>.');
  await type(dlg.locator('input').first(), String(Math.max(0, expected - 100)));
  await hint(dlg.getByText(/short|less|differ|missing/i), 'Trevo shows the <b>difference</b>. The day can still be closed, and the difference stays in the day report for the owner.');
  const same = dlg.getByRole('button', { name: 'Same as expected' });
  if (await same.count()) await tap(same, 'Here we count again, and it was right after all: <b>Same as expected</b>.', 800);
  for (const more of await dlg.getByRole('button', { name: 'Same as expected' }).all()) await more.click().catch(() => {});
  await tap(dlg.getByRole('button', { name: /^Close session$/ }), 'Tap <b>Close session</b>.', 1500);
  const yes = page.getByRole('button', { name: 'Yes, close it' });
  if (await yes.isVisible({ timeout: 4000 }).catch(() => false)) await tap(yes, 'And confirm: <b>Yes, close it</b>.', 9000);
  // closed: either the summary of the day, or straight to tomorrow's Open POS Session form
  await check('the day is closed', async () => (await page.getByText(/day is closed/i).first().isVisible().catch(() => false)) || (await page.getByRole('button', { name: 'Open POS Session' }).isVisible().catch(() => false)), 60000);
  await say('The day is closed. Its sales are in the <b>books</b>, and the day report is ready for the owner. Tomorrow, open the till again.');
  await remember(['Every bill paid or cancelled', 'Count the cash; a difference is recorded', 'Close the day every night']);
  await endCard('That is a whole day in Trevo', 'Next: video 2, the settings. Thank you for watching!');
});

// ================================================================= VIDEO 2: Settings
await chapter('2', '01-home', 'manager', DESK, 'Settings: what you can change', 'Everything is in one place, in plain words', async ({ go, say, hint, titleCard, remember, page }) => {
  await go('/trevo/settings', 3000);
  await titleCard();
  await say('Only the <b>owner</b> and the <b>manager</b> see Settings. Waiters and cashiers never do.');
  for (const [g, text] of [
    ['Your restaurant', '<b>Your restaurant</b>: the name, branches, menu, rooms and staff.'],
    ['Money', '<b>Money</b>: the billing counters, ways to pay, VAT, and when the business day ends.'],
    ['Guests', '<b>Guests</b>: offers, guest points, the QR menu and guest ordering.'],
    ['Kitchen & service', '<b>Kitchen and service</b>: which kitchen cooks what, and the steps from the kitchen to the table.'],
    ['Getting started', '<b>Getting started</b>: the first-day guide and the <i>Ready to open?</i> check.'],
  ]) await hint(page.getByRole('heading', { name: g }), text);
  await hint(page.getByPlaceholder(/Find a setting/), 'Not sure where something is? <b>Search</b> for it here.');
  await remember(['Only owners and managers see Settings', 'Five groups, plus Advanced', 'Use the search box']);
});

await chapter('2', '02-restaurant', 'manager', DESK, 'Your restaurant', 'Branches, rooms, tables and staff', async ({ go, say, hint, titleCard, remember, page }) => {
  await go('/trevo/branch', 3000);
  await titleCard();
  await say('<b>Branches</b>: each restaurant location, with its address, its menu and its own bill numbers, so the bills of two branches never mix.');
  await say('In a branch you also switch <b>table reservations</b> on or off.');
  await go('/trevo/room', 2500);
  await say('<b>Rooms</b> group your tables: for example the main hall, the terrace, or an AC room.');
  await go('/trevo/table', 2500);
  await say('<b>Tables</b>: the name, the seats and the shape of each table, and the floor layout the waiters see.');
  await go('/trevo/user', 2500);
  await say('<b>Staff</b>: one login for each person. The <b>role</b> decides what they see: waiter, cashier, kitchen or manager.');
  await hint(page.getByRole('button', { name: /^Set PIN for/ }), 'Each manager sets a <b>PIN</b> here. Refunds need it: a manager without a PIN cannot approve a refund.');
  await say('When someone leaves, <b>disable</b> their login. Their old bills stay, with their name.');
  await remember(['Each branch has its own bill numbers', 'One login per person; the role decides what they see', 'Managers need a PIN for refunds']);
});

await chapter('2', '03-menu', 'manager', DESK, 'The menu', 'Dishes, prices, photos, and switching a dish off', async ({ go, say, tap, type, show, hint, check, titleCard, remember, page }) => {
  await go('/trevo/menu', 3000);
  await titleCard();
  await say('In <b>Menu</b> you add dishes, change prices and photos, and choose the kitchen that cooks each one.');
  await type(page.getByPlaceholder(/Search items/), 'Kheer');
  await tap(page.getByRole('main').getByRole('button', { name: /^Edit / }).first(), 'Open a dish.', 1500);
  await hint(dialog(page).getByText('Price (Rs)'), 'Change the <b>price</b> here. Bills already made keep their old price.');
  const onMenu = dialog(page).getByRole('switch').first();
  await show(onMenu, 'Kheer has run out today. Switch <b>On the menu</b> off.');
  await onMenu.click(); await page.waitForTimeout(500);
  await tap(dialog(page).getByRole('button', { name: /Save changes/i }), 'Tap <b>Save changes</b>.', 2500);
  const kheerOff = async (off) => {
    // menu dishes live inside each Trevo Menu, so they are read through it
    const res = await page.request.get(B + '/api/method/frappe.client.get_list', { params: { doctype: 'Trevo Menu Item', parent: 'Trevo Menu', filters: JSON.stringify([['item', '=', 'Kheer']]), fields: JSON.stringify(['disabled']), limit_page_length: '50' } });
    const rows = (await res.json()).message || [];
    // other branches have their own menus: switched off on this one, back on everywhere
    return rows.length > 0 && (off ? rows.some((x) => Number(x.disabled) === 1) : rows.every((x) => Number(x.disabled) === 0));
  };
  await check('Kheer is switched off on the menu', () => kheerOff(true));
  await say('Now <b>Kheer is gone</b> from every till and phone. Nobody can sell what the kitchen cannot make.');
  await go('/trevo/menu', 3000);
  await say('When the kitchen has Kheer again, <b>search</b> for it in Menu.');
  await type(page.getByPlaceholder(/Search items/), 'Kheer');
  await tap(page.getByRole('main').getByRole('button', { name: /^Edit / }).first(), 'Open it.', 1500);
  await tap(dialog(page).getByRole('switch').first(), 'Switch <b>On the menu</b> back on.', 400);
  await tap(dialog(page).getByRole('button', { name: /Save changes/i }), '<b>Save</b>, and it is back on every till at once.', 2500);
  await check('Kheer is back on the menu', () => kheerOff(false));
  await go('/trevo/settings/import-menu', 2500);
  await say('<b>Import menu</b> adds many dishes at once from a spreadsheet: one row per dish with its course and price. Nothing changes until you check the list and press Import.');
  await go('/trevo/settings/sample', 2500);
  await say('The <b>sample restaurant</b> is a starter menu to try Trevo. Remove it before your first real day.');
  await remember(['Switch a dish off when it runs out', 'A new price is only for new bills', 'Import many dishes from a spreadsheet']);
});

await chapter('2', '04-money', 'manager', DESK, 'Money', 'Ways to pay, VAT, and the day end', async ({ go, say, hint, titleCard, remember, page }) => {
  await go('/trevo/settings/payments', 3000);
  await titleCard();
  await say('<b>Payments</b>: switch on each way guests can pay at the till. Cash is always on.');
  await hint(page.getByRole('switch', { name: 'Card at the till' }), 'A switch that is on shows on the payment screen of every till. Each way to pay has its own account in the books, so you see how much came by card, eSewa or Khalti.');
  await hint(page.getByRole('switch', { name: 'Pay later' }), '<b>Pay later</b> lets a regular guest with a name and phone pay part now and the rest later. Never the walk-in guest.');
  await hint(page.getByRole('switch', { name: /Fonepay/ }), '<b>Fonepay</b> shows a QR with the exact amount, and the bill settles by itself. You need the merchant details from your bank.');
  await go('/trevo/settings/tax', 2500);
  await say('<b>Tax</b>: VAT <b>included</b> in the prices, <b>added</b> on top, or <b>off</b> if you are not VAT-registered. Nepal VAT is 13 percent.');
  await say('A change here is only for <b>new</b> orders. Bills already made keep the tax they had.');
  await go('/trevo/pos-profile', 2500);
  await say('<b>Billing counters</b>: each till has its own price list, ways to pay and staff.');
  await go('/trevo/settings/day-end', 2500);
  await say('<b>Day end</b>: when the business day finishes, for each branch. The till must be closed before orders are taken on the next day.');
  await hint(page.getByText('Count the stock at day end'), 'You can also ask for a <b>stock count</b> at closing. Trevo compares the shelf with what should be there and shows what went missing.');
  await remember(['Switch on the ways to pay you use', 'A VAT change is only for new bills', 'Close the till before the next day starts']);
});

await chapter('2', '05-guests', 'manager', DESK, 'Guests', 'Offers, guest points and the QR menu', async ({ go, say, hint, titleCard, remember, page }) => {
  await go('/trevo/settings/offers', 3000);
  await titleCard();
  await say('<b>Offers</b>: buy one get one, happy hour, festival discounts, or spend and save. The bill applies them by itself, and free plates go to the kitchen too.');
  await hint(page.getByRole('button', { name: 'New offer' }), 'Tap <b>New offer</b>: choose the kind, the dishes, the <b>days and hours</b>, and from when to when.');
  await go('/trevo/settings/guest-points', 2500);
  await say('<b>Guest points</b>: regular guests collect points on every paid bill and spend them later. Only guests with a name or phone collect, never the walk-in guest.');
  await go('/trevo/qr-codes', 2500);
  await say('<b>QR menu</b>: print a card for every table. Guests scan it and see the menu with photos and prices.');
  await go('/trevo/settings/guest-ordering', 2500);
  await say('<b>Guest ordering</b> lets guests order from that QR, with rules that keep out fake orders from people who are not in the restaurant.');
  await remember(['Offers are applied by the bill itself', 'Points only for guests with a name or phone', 'A QR card for every table']);
});

await chapter('2', '06-kitchen', 'manager', DESK, 'Kitchen and service', 'Who cooks what, and the steps to the table', async ({ go, say, hint, titleCard, remember, page }) => {
  await go('/trevo/production-unit', 3000);
  await titleCard();
  await say('<b>Kitchens and printers</b>: which kitchen or printer prepares each kind of dish. Drinks can go to the bar, momo to the kitchen.');
  await say('Cakes and bottles served from the counter can skip the kitchen.');
  await go('/trevo/settings/workflow', 3000);
  await say('<b>Kitchen to table</b>: the steps a ticket goes through. Start from the kind of place you run.');
  for (const [r, text] of [
    [/Counter or cafe/, '<b>Counter or cafe</b>: the order goes straight to ready.'],
    [/^Restaurant/, '<b>Restaurant</b>: the kitchen starts cooking, marks ready, and the waiter confirms the food reached the table.'],
    [/Hotel or fine dining/, '<b>Hotel or fine dining</b>: the head chef checks each plate, and the bill is paid only after serving.'],
  ]) await hint(page.getByRole('radio', { name: r }), text);
  await hint(page.getByText('Tell the waiter when the kitchen marks Ready'), '<b>Tell the waiter</b> is the bell you saw in video 1. Switch it off and the phone stays quiet.');
  await hint(page.getByText('Recall time (minutes)'), '<b>Recall time</b>: for how many minutes a cook can bring a ticket back after tapping Ready by mistake.');
  await remember(['Each dish goes to the right kitchen or printer', 'Pick the steps that match your place', 'New steps apply to the next tickets']);
});

await chapter('2', '07-start', 'manager', DESK, 'Getting started and advanced', 'The first day, the ready check, the app on phones', async ({ go, say, hint, titleCard, remember, endCard, page }) => {
  await go('/trevo/settings/start', 3000);
  await titleCard();
  await say('The <b>first-day guide</b>: five steps from a new Trevo to your first real day. Each one ticks itself off when it is done.');
  await go('/trevo/settings/ready', 3500);
  await say('<b>Ready to open?</b> looks at the whole restaurant and lists what is still missing.');
  await hint(page.getByText('PAN number').first(), 'For example the <b>PAN number</b>: with VAT on, the bills and the tax-office registers need your 9-digit PAN. Until it is there, nothing is sent to the IRD.');
  await hint(page.getByRole('button', { name: 'Fix' }).first(), 'Each missing thing has a <b>Fix</b> button that takes you straight there.');
  await go('/trevo/settings/install', 2500);
  await say('<b>Install the app</b>: put Trevo on every phone with its own icon. Scan the code with the phone camera.');
  await go('/trevo/aggregator', 2500);
  await say('In <b>Advanced</b>: <b>delivery apps</b> such as Foodmandu or Pathao keep their own prices and orders.');
  await go('/trevo/settings/report-access', 2500);
  await say('And <b>report access</b>: choose which reports your managers may see. The owner always sees everything; cashiers and waiters never do.');
  await remember(['Do the first-day guide in order', 'Ready to open? lists what is missing, with a Fix button', 'Add your PAN before the tax office can be told']);
  await endCard('Now you know the settings', 'Next: video 3, the reports and the tax office.');
});

// ================================================================= VIDEO 3: Reports, stock and the tax office
await chapter('3', '01-dashboard', 'manager', DESK, 'The dashboard', 'How the restaurant is doing today', async ({ go, say, hint, titleCard, remember, page }) => {
  await go('/trevo/dashboard', 3500);
  await titleCard();
  await say('The <b>dashboard</b> is the first thing the owner sees: today\'s sales, the orders on the floor, and what needs attention.');
  await hint(page.getByText(/Sales by hour/).first(), '<b>Sales by hour</b>: today against yesterday, so you see the busy hours.');
  await hint(page.getByText(/Top dishes/).first(), '<b>Top dishes</b>: what sells best today.');
  await hint(page.getByText(/running low|Needs attention/i).first(), 'And warnings, such as <b>ingredients running low</b>.');
  await remember(['Today at a glance', 'Compared with yesterday', 'Warnings need a look']);
});

await chapter('3', '02-sales', 'manager', DESK, 'Sales reports', 'By day, by dish, by staff and by hour', async ({ go, say, titleCard, remember }) => {
  await go('/trevo/reports', 3000);
  await titleCard();
  await say('<b>Reports</b> are grouped: sales, menu and guests, money, and the tax office. This restaurant has two months of history.');
  await go('/trevo/reports/daywise-sales', 3500);
  await say('<b>Day-wise sales</b>: the total of each day. Pick the dates at the top, and download the list as a spreadsheet.');
  await go('/trevo/reports/item-wise-sales', 3500);
  await say('<b>Item-wise sales</b>: how many of each dish were sold. Good for deciding what stays on the menu.');
  await go('/trevo/reports/employee-sales', 3500);
  await say('<b>Employee sales</b>: the sales of each waiter and cashier.');
  await go('/trevo/reports/time-wise-sales', 3500);
  await say('<b>Time-wise sales</b>: the busy and the quiet hours, to plan the staff.');
  await go('/trevo/reports/cancelled-invoices', 3500);
  await say('<b>Cancelled invoices</b>: every cancel, with who did it and the reason.');
  await remember(['Pick the dates at the top of a report', 'Download any report as a spreadsheet', 'Cancels and refunds are always listed']);
});

await chapter('3', '03-money', 'manager', DESK, 'Profit and guests', 'What is left after costs, and who comes back', async ({ go, say, titleCard, remember }) => {
  await go('/trevo/reports/daily-pnl', 3500);
  await titleCard();
  await say('<b>Daily profit and loss</b>: the sales, the cost of the ingredients the recipes used, and what is left.');
  await say('It is only right when every dish has a <b>recipe</b> and every ingredient a <b>buying price</b>.');
  await go('/trevo/reports/repeated-customers', 3500);
  await say('<b>Repeated customers</b>: guests who come back, and how much they spend.');
  await go('/trevo/guest-accounts', 3500);
  await say('<b>Guest accounts</b>: guests who pay later. See what each one owes, and collect it.');
  await remember(['Profit needs recipes and buying prices', 'See who comes back', 'Collect what pay-later guests owe']);
});

await chapter('3', '04-stock', 'manager', DESK, 'Stock and recipes', 'Every sale takes its ingredients out of stock', async ({ go, say, hint, titleCard, remember, page }) => {
  await go('/trevo/stock', 3500);
  await titleCard();
  await say('<b>Stock and recipes</b>: each dish has a recipe. For example, one plate of momo uses flour, buff and onion.');
  await say('Every sale takes those ingredients <b>out of stock</b> by itself, and supplier bills put them back <b>in</b>.');
  await hint(page.getByText(/running low|low stock|reorder/i).first(), 'Trevo warns you when an ingredient runs <b>low</b>, before the kitchen runs out.');
  await remember(['A recipe for every dish', 'Sales take stock out; purchases put it in', 'Count the shelf now and then']);
});

await chapter('3', '05-tax', 'manager', DESK, 'The tax office (IRD)', 'The registers and the monthly VAT', async ({ go, say, hint, titleCard, remember, endCard, page }) => {
  await go('/trevo/reports/ird/sales', 4000);
  await titleCard();
  await say('Every paid bill is sent to the <b>tax office</b> by itself, with the bill number printed on the paper. You do not type anything twice.');
  await say('The <b>IRD sales register</b> lists every bill: the date, the bill number, the guest\'s PAN if they gave one, the taxable amount and the VAT.');
  await hint(page.getByText(/PAN is not set/).first(), 'If your own <b>PAN</b> is missing, Trevo says so here. Add it in Settings before you register with the IRD.');
  await go('/trevo/reports/ird/sales-return', 3500);
  await say('The <b>sales return register</b>: every refund, as a credit note against the bill it returns.');
  await go('/trevo/reports/ird/cancellation', 3500);
  await say('The <b>cancellation register</b>: bills that were cancelled.');
  await go('/trevo/reports/ird/vat-summary', 4000);
  await say('The <b>monthly VAT summary</b>: the taxable sales and the VAT of each Nepali month, after refunds. Every amount is exact to the paisa.');
  await hint(page.getByRole('button', { name: /IRD Excel/ }), 'Each month, download the <b>IRD Excel</b> and file your VAT return with it.');
  await remember(['Bills reach the IRD by themselves', 'Refunds and cancels have their own registers', 'Each month: the VAT summary and the IRD Excel']);
  await endCard('You know Trevo now', 'A day in Trevo, the settings, and the reports. Thank you for watching!');
});

await browser.close();
let failed = 0;
for (const [v, clips] of Object.entries(clipsByVideo)) {
  if (!FAST) fs.writeFileSync(path.join(here, 'clips', `v${v}`, '_clips.json'), JSON.stringify(clips, null, 1));
  const now = clips.filter((c) => c.ran !== false);
  failed += now.filter((c) => !c.ok).length;
  console.log(`${FAST ? 'journey' : 'video'} ${v}:`, now.filter((c) => c.ok).length, 'ok,', now.filter((c) => !c.ok).length, 'failed');
}
if (FAST && failed) process.exitCode = 1;
