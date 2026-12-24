// Screenshot of the POS ordering screen (copy only): node e2e/checks/pos_shot.mjs <role> <path> <out.png> [mobile]
import { chromium } from '../node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const B = process.env.E2E_BASE_URL || 'http://trevo-e2e.localhost:8050';
const [who, path, out, mobile] = process.argv.slice(2);
const c = JSON.parse(fs.readFileSync(new URL('../creds.json', import.meta.url), 'utf8'));
const b = await chromium.launch();
const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 860 } });
await ctx.request.post(B + '/api/method/login', { form: c[who] });
const p = await ctx.newPage(); await p.goto(B + path); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(3500);
// on the copy: open today's session if the counter is closed
const open = p.getByRole('button', { name: 'Open POS Session' });
if (await open.isVisible().catch(() => false)) {
  await open.click(); await p.waitForTimeout(800);
  const go = p.locator('button:visible').filter({ hasText: /zero|confirm|Open POS Session/i }).first();
  if (await go.isVisible().catch(() => false)) await go.click();
  await p.waitForTimeout(5000); await p.goto(B + path); await p.waitForTimeout(4000);
}
if (process.env.SCROLL_MENU) { await p.mouse.move(400, 500); await p.mouse.wheel(0, 900); await p.waitForTimeout(1500); }
await p.screenshot({ path: out }); await b.close();
