// Check (copy only): the owner of a session from an earlier day is offered "Close old session", not "ask a manager".
// First make the manager's open session look like yesterday's on the copy, then: node e2e/checks/own_old_session.mjs out.png
import { chromium } from '../node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const B='http://trevo-e2e.localhost:8050'; const c=JSON.parse(fs.readFileSync(new URL('../creds.json', import.meta.url),'utf8'));
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1280,height:800}});
await ctx.request.post(B+'/api/method/login',{form:c.manager});
const p=await ctx.newPage(); await p.goto(B+'/pos'); await p.waitForTimeout(7000);
console.log('SCREEN:', (await p.locator('body').innerText()).replace(/\s+/g,' ').slice(0,260));
const btn = p.getByRole('button', { name: /close now/i });
console.log('Close now button:', await btn.count());
await p.getByRole('button', { name: /close old session/i }).click(); await p.waitForTimeout(4000);
console.log('AFTER CLICK:', (await p.locator('[role=dialog]').last().innerText().catch(()=> 'no dialog')).replace(/\s+/g,' ').slice(0,300));
await p.screenshot({ path: process.argv[2] });
await b.close();
