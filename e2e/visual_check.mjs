// Visual check: every page, as each role, on the throw-away copy. Waits for the page to settle, then records server
// errors, browser errors, error words on screen and a screenshot.   node e2e/visual_check.mjs <out dir>
import { chromium } from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const B = process.env.E2E_BASE_URL || 'http://trevo-e2e.localhost:8050';
if (/\/\/ury\./.test(B)) throw new Error('copy only');
const OUT = process.argv[2] || path.join(here, 'visual-out');
fs.mkdirSync(OUT, { recursive: true });
const creds = JSON.parse(fs.readFileSync(path.join(here, 'creds.json'), 'utf8'));
const src = fs.readFileSync(path.join(here, 'monkey.mjs'), 'utf8');
const MANAGER_PAGES = eval(src.match(/const MANAGER_PAGES = (\[[\s\S]*?\]);/)[1]);
const PLAN = {
  owner: MANAGER_PAGES,
  manager: [...MANAGER_PAGES, '/pos', '/pos/tables', '/pos/orders', '/pos/dashboard', '/kitchen'],
  cashier: ['/pos', '/pos/tables', '/pos/orders', '/pos/dashboard', '/trevo/dashboard'],
  waiter: ['/pos/tables', '/pos/orders', '/pos/dashboard'],
  kitchen: ['/kitchen'],
};
const BAD = /Something went wrong|Traceback|Internal Server Error|undefined|NaN|\[object Object\]|There was an error|Page not found|404/;
const rows = [];
const browser = await chromium.launch();
for (const [who, pages] of Object.entries(PLAN)) {
  const mobile = who === 'waiter';
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 860 } });
  const login = await ctx.request.post(B + '/api/method/login', { form: creds[who] });
  if (!login.ok()) { rows.push({ who, page: '(login)', problems: ['login failed ' + login.status()] }); continue; }
  const p = await ctx.newPage();
  for (const page of pages) {
    const problems = [];
    const onResp = (r) => { if (r.status() >= 400 && r.url().includes('/api/')) problems.push(`api ${r.status()} ${r.url().split('/api/')[1].split('?')[0]}`); };
    const onCons = (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text().slice(0, 140)); };
    const onErr = (e) => problems.push('page error: ' + String(e).slice(0, 140));
    p.on('response', onResp); p.on('console', onCons); p.on('pageerror', onErr);
    const t0 = Date.now();
    try {
      await p.goto(B + page, { timeout: 30000 });
      await p.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(1500);
      // wait out "Loading" (up to 10 s more) so a slow page is not mistaken for a stuck one
      for (let i = 0; i < 10 && /Loading/.test(await p.locator('body').innerText()); i++) await p.waitForTimeout(1000);
    } catch (e) { problems.push('open: ' + String(e.message).split('\n')[0]); }
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const text = (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const m = text.match(BAD); if (m) problems.push(`on screen: "${text.slice(Math.max(0, m.index - 40), m.index + 60)}"`);
    if (/Loading/.test(text)) problems.push('still says Loading after 25 s');
    if (/Access Denied|Cannot open the POS/.test(text)) problems.push('refused: ' + text.match(/(Access Denied|Cannot open the POS)[^.]*\.?[^.]*/)[0].slice(0, 120));
    const shot = `${who}${page.replace(/\//g, '_')}.png`;
    await p.screenshot({ path: path.join(OUT, shot) }).catch(() => {});
    rows.push({ who, page, secs, problems: [...new Set(problems)], shot, words: text.length });
    p.off('response', onResp); p.off('console', onCons); p.off('pageerror', onErr);
  }
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(rows, null, 1));
const bad = rows.filter((r) => r.problems.length);
console.log(`${rows.length} pages checked, ${bad.length} with something to look at`);
for (const r of bad) console.log(`- ${r.who} ${r.page} (${r.secs}s): ${r.problems.join(' | ')}`);
const slow = rows.filter((r) => parseFloat(r.secs) > 6);
console.log('slow (>6 s):', slow.map((r) => `${r.who} ${r.page} ${r.secs}s`).join(', ') || 'none');
