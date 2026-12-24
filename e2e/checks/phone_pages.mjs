// Phone screenshots of pages, on the demo site (Administrator). node e2e/checks/phone_pages.mjs <outdir> <path>...
// Also lists elements whose text overflows its box (the "font touching" problem).
import { chromium } from '../node_modules/playwright-core/index.mjs';
const B = process.env.BASE || 'http://trevo-demo.localhost:8050';
const [out, ...paths] = process.argv.slice(2);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await ctx.request.post(B + '/api/method/login', { form: { usr: 'Administrator', pwd: 'admin' } });
const p = await ctx.newPage();
for (const path of paths) {
  await p.goto(B + path); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(3000);
  const issues = await p.evaluate(() => {
    const out = [];
    const W = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > W + 2) out.push(`page scrolls sideways: ${document.documentElement.scrollWidth}px > ${W}px`);
    for (const el of document.querySelectorAll('td, th, button, a, span, p, h1, h2, h3, label, div')) {
      if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const s = getComputedStyle(el);
      if (s.overflow === 'hidden' && s.textOverflow === 'ellipsis') continue;
      if (el.scrollWidth > el.clientWidth + 1 && s.overflowX === 'visible') out.push(`text spills out of <${el.tagName.toLowerCase()}>: "${el.textContent.trim().slice(0, 40)}"`);
      const pad = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
      if ((el.tagName === 'TD' || el.tagName === 'TH') && pad < 8) out.push(`cell with ${pad}px padding: "${el.textContent.trim().slice(0, 30)}"`);
    }
    return [...new Set(out)].slice(0, 12);
  });
  const name = path.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
  await p.screenshot({ path: `${out}/${name}.png` });
  console.log(`== ${path}\n` + (issues.length ? issues.map((i) => '  ' + i).join('\n') : '  ok'));
}
await b.close();
