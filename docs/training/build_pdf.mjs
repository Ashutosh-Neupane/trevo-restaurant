// Builds Trevo-Training.pdf from the screenshots in ./shots. Run capture.mjs and capture_late.mjs first.
import { chromium } from '../../e2e/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(here, 'shots');
const small = path.join(shots, 'small');
const has = (n) => fs.existsSync(path.join(small, n + '.jpg'));
const version = (() => { try { return execSync('git rev-parse --short HEAD', { cwd: here }).toString().trim(); } catch { return 'dev'; } })();
const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// Shrink the screenshots (JPEG, at most 1500 px wide) so the PDF stays small.
const browser = await chromium.launch();
{
  fs.mkdirSync(small, { recursive: true });
  const page = await browser.newPage();
  for (const f of fs.readdirSync(shots).filter((x) => x.endsWith('.png'))) {
    const b64 = fs.readFileSync(path.join(shots, f)).toString('base64');
    const jpg = await page.evaluate(async (data) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode();
      const k = Math.min(1, 1500 / img.width); const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82).split(',')[1];
    }, b64);
    fs.writeFileSync(path.join(small, f.replace('.png', '.jpg')), Buffer.from(jpg, 'base64'));
  }
  await page.close();
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fig = (name, caption, kind = 'desk') => (has(name) ? `<figure class="${kind}"><img src="shots/small/${name}.jpg"><figcaption>${caption}</figcaption></figure>` : `<p class="missing">[screenshot ${name} missing]</p>`);
const phones = (items) => `<div class="phones">${items.map(([n, c]) => fig(n, c, 'phone')).join('')}</div>`;
const steps = (list) => `<ol>${list.map((s) => `<li>${s}</li>`).join('')}</ol>`;
const tip = (t) => `<p class="tip"><b>Tip.</b> ${t}</p>`;

const chapters = [
  ['Who does what', `
    <p>Trevo has four kinds of people. Each one sees only what they need.</p>
    <table>
      <tr><th>Who</th><th>Uses</th><th>Does</th></tr>
      <tr><td><b>Manager</b></td><td>Computer or phone</td><td>Sets up the menu, tables and staff. Opens and closes the day. Looks at sales and profit.</td></tr>
      <tr><td><b>Waiter</b></td><td>Phone</td><td>Picks a table, adds dishes, sends the order to the kitchen.</td></tr>
      <tr><td><b>Kitchen</b></td><td>Screen in the kitchen</td><td>Sees new orders, taps <i>Ready</i> when the food is done.</td></tr>
      <tr><td><b>Cashier</b></td><td>Computer or tablet</td><td>Takes the money and prints the bill.</td></tr>
    </table>
    ${tip('Everything runs in the browser. Nobody needs the old Frappe desk screens for daily work.')}`],

  ['1. Set up once: the menu', `
    <p>Open <b>Menu</b>. Every dish is a card with its photo and price. <b>Tap anywhere on a card</b> to change that dish.</p>
    ${fig('menu', 'The menu. Course buttons on top show how many dishes each course has.')}
    ${steps(['Tap a card to open the dish.', 'Change the name, price, course, or photo. Tap <b>Change photo</b> to use a new picture.', 'Switch <b>On the menu</b> off to hide a dish everywhere without deleting it.', 'Tap <b>Save changes</b>.'])}
    ${fig('dish', 'Changing a dish: photo, name, price, course, recipe.')}
    <p>Courses (Momo, Drinks, Desserts…) group dishes on the POS and the QR menu. Tap <b>Courses</b>, then <b>Change icon</b> on any course to pick a picture for it.</p>
    ${fig('courses', 'Courses and their icons.')}
    <h3>Many dishes at once</h3>
    <p>Have your menu in a spreadsheet? Open <b>Settings → Import menu</b>. Save the sheet as a CSV file with the columns <b>Dish</b>, <b>Course</b>, <b>Price</b> and <b>Food type</b> (Veg, Non-Veg or Egg; it may be empty). Tap <b>Example file</b> to see the layout.</p>
    ${steps(['Tap <b>Choose CSV file</b>.', 'Trevo shows every row and what will happen: <i>New dish</i>, <i>Update</i> (the dish exists, so only its price changes) or <i>Not imported</i> with the reason.', 'Fix the rows marked <i>Not imported</i> in your sheet if you want them, or ignore them.', 'Tap <b>Import</b>. Nothing is saved before this.'])}
    ${fig('import-menu', 'Import menu: the list is checked first. The red row has a price that is not a number, so it is left out.')}`],

  ['2. Set up once: stock and recipes', `
    <p>A <b>recipe</b> says what goes into one dish, for example 5 momos = flour, buff meat, onion. When a bill is paid, Trevo takes those ingredients out of stock by itself. Nobody types anything.</p>
    ${fig('stock', 'Ingredients: how much is left, and what it is worth.')}
    ${fig('recipes', 'Recipes: what every dish costs to make.')}
    ${steps(['<b>Add purchase</b> when you buy ingredients. Stock goes up.', 'Every paid bill takes the used ingredients out.', 'Open <b>Recipes</b> to see the cost of each dish and fix a missing recipe.'])}
    ${tip('The sample restaurant comes with prices and opening stock that are only examples. Put your real prices in before you trust the profit numbers.')}`],

  ['3. Set up once: people, tables, QR', `
    ${fig('staff', 'Staff: add a person, choose their role, give them a password.')}
    ${fig('tables-setup', 'Tables. Add as many as you have.')}
    ${fig('qr', 'QR codes: print one for each table so guests can see the menu and order.')}
    <p>Pick a role for each person: <b>Manager</b>, <b>Waiter</b>, <b>Cashier</b> or <b>Kitchen</b>. Do not give the manager role to people who do not need it.</p>`],

  ['3a. Guests ordering from the table QR', `
    <p>Guests can scan the QR on their table and order from their phone. Because anyone could scan a photo of that QR from home, Trevo protects you in three ways. You set them in <b>Settings → Guest ordering</b>.</p>
    ${fig('guest-ordering', 'Settings → Guest ordering: the three protections.')}
    <h3>1. The table must be open</h3>
    <p>On a free table the QR only shows the menu. When guests sit down, the waiter taps the <b>⋮</b> on the table and chooses <b>Let guests order</b>. The table shows <b>Guests can order</b> for 90 minutes (you can change the time), or until the waiter taps <b>Stop guest ordering</b>. A table that already has a running order is open by itself.</p>
    <h3>2. The waiter accepts the order</h3>
    <p>The guest sends the order and sees <b>Waiting for your waiter to confirm</b>. The waiter's phone buzzes and the Tables page shows <b>Guest orders waiting for you</b> with <b>Accept</b> and <b>Decline</b>. Only after Accept does the order go to the kitchen. If the waiter declines, the guest sees the reason the waiter typed. If nobody answers in 15 minutes the order is dropped and the guest is asked to send it again, so nothing is ever cooked by surprise.</p>
    <p>You choose when a waiter must accept: <b>First order of a table</b> (the default: later orders of the same table go straight to the kitchen), <b>Every order</b>, or <b>Never</b>.</p>
    <h3>3. Limits</h3>
    <p>Set the most dishes and the most money in one guest order. A bigger order is refused with a clear message, and the guest asks the waiter. Enter 0 for no limit.</p>
    ${tip('Kitchen tablets and table tablets that you place yourself are not affected. Pickup, delivery and orders from home, and paying at the table by Fonepay, are not part of this yet.')}`],

  ['3b. Your first day: the guide and Ready to open?', `
    <p>New to Trevo? Open <b>Settings → First-day guide</b>. It has five steps in order: your restaurant, your menu, your people, money, and keeping it safe. A step ticks itself off when its work is done. The step you should do next has a coloured frame and a button that takes you to the right page.</p>
    ${fig('first-day-guide', 'First-day guide: finished steps are green, the next step is framed.')}
    <p>The guide and the list below use the same checks, so they always agree.</p>
    <p>Open <b>Settings → Ready to open?</b>. Trevo looks at your restaurant and lists what is still missing: your PAN number, real prices, recipes, staff for each role, a recent backup, a secure address for phones, and that background jobs are running.</p>
    ${fig('ready-to-open', 'Ready to open?: a green tick means done, an amber warning means do it before you open. Tap <b>Fix</b> to go to the right page.')}
    ${steps(['Work down the amber lines. Each one says what to do and has a <b>Fix</b> button.', 'Tap <b>Check again</b>. The count at the top goes down.', 'When it says <b>Ready to open</b>, do the real-world checks that a screen cannot do: print a bill, use a waiter phone on the shop Wi-Fi and take one full order.'])}
    ${tip('Grey lines are only good to know, for example VAT being off. They never stop you from opening.')}`],

  ['4. Set up once: how food reaches the table', `
    ${fig('workflow', 'Settings → Kitchen to table. Pick the kind of place, then change the steps if you like.')}
    <table>
      <tr><th>Kind of place</th><th>Steps on a kitchen ticket</th></tr>
      <tr><td><b>Counter or cafe</b></td><td>Ordered → Ready. The waiter is told. Nothing more.</td></tr>
      <tr><td><b>Restaurant</b></td><td>Ordered → Cooking → Ready → Served. The waiter taps Served when the food is on the table.</td></tr>
      <tr><td><b>Hotel or fine dining</b></td><td>Ordered → Cooking → Quality check → Ready → Served. Only the head chef or a manager passes the check. The bill is paid only after Served, and the day-end stock check is switched on.</td></tr>
      <tr><td><b>Takeaway and delivery</b></td><td>Ordered → Cooking → Packed → Ready.</td></tr>
    </table>
    ${fig('workflow-hotel', 'A hotel kitchen: Cooking, then a Quality check that only the head chef or a manager can pass.')}
    <p>Under <b>Your steps</b> you can rename a step, add up to five, remove one, and say who taps it: the kitchen, or only a manager or head chef. Ordered and Ready are always there. Trevo saves the steps as a Frappe Workflow on the kitchen ticket, so each step is kept with who did it and when.</p>
    ${fig('dayend-settings', 'Settings → Day end: when one business day ends, and the day-end stock check switch.')}
    ${tip('A small cafe can leave the stock check off. A big hotel kitchen should turn it on.')}`],

  ['5. Open the day', `
    <p>Before the first order, the cashier (or a manager) opens a <b>POS session</b>. It counts the cash in the drawer at the start.</p>
    ${fig('open-session', 'POS → Open POS Session.')}
    ${fig('open-session-cash', 'Type the cash in the drawer (or leave zero) and confirm.')}
    ${tip('If yesterday’s session is still open, Trevo shows <b>Close old session</b> first. A manager closes it, then opens the new day.')}`],

  ['6. Waiter: take an order', `
    <p>The waiter works on a phone.</p>
    ${steps(['Open <b>Tables</b> and tap the table.', 'Tap the green <b>+</b> on each dish.', 'Tap <b>View</b> to check the order.', 'Tap <b>Send to kitchen</b>.'])}
    ${phones([['waiter-tables', 'Pick a table.'], ['waiter-menu', 'Dishes. Search or tap a course.'], ['waiter-added', 'Added dishes show at the bottom.']])}
    ${phones([['waiter-cart', 'Check the order, then send.'], ['waiter-sent', 'Sent. The kitchen sees it right away.']])}`],

  ['7. Kitchen: make the food', `
    ${fig('kitchen', 'The kitchen screen. New orders appear by table with a timer. The left button is the next step (here: Start cooking).')}
    ${fig('kitchen-cooking', 'After Start cooking the ticket shows its step, Cooking, at the top.')}
    <p>Tap <b>Ready</b> when the food is done. The waiter is told at once.</p>
    ${fig('kitchen-ready', 'Ready. The order moves out of the list.')}
    <p>Free plates from an offer (for example Buy 1 get 1) are on the ticket too, with a note such as "offer: 1 free on the bill". Cook them like any other plate.</p>
    <p>The left button on each ticket takes the next step set in chapter 4 (for example <b>Start cooking</b>, then <b>Pack</b>). The step shows at the top of the ticket. If a step needs the head chef, <b>Ready</b> stays grey until they pass it.</p>
    ${tip('Tapped Ready by mistake? Open <b>Recall</b> at the top. Orders marked ready in the last <b>30 minutes</b> can be put back on the board. After that, the waiter adds the dish again as a new order.')}`],

  ['8. Cashier: take the money', `
    ${fig('cashier-orders', 'Orders: every open table and its total.')}
    ${steps(['Tap the table.', 'Check the bill. Tap <b>Payment</b>.', 'Choose Cash, Fonepay, eSewa, card or another way the manager switched on. Tap <b>Pay</b>.'])}
    <p><b>Regular guests.</b> Pick the guest by name or phone before paying. Then the payment screen also shows:</p>
    <ul><li><b>Guest points</b>: tap <b>Use</b> to pay part of the bill with points.</li><li><b>Pay later</b>: switch it on if the guest pays part or nothing now. The rest stays on their account (see chapter 14). It is never offered for the walk-in guest.</li></ul>
    ${fig('cashier-bill', 'The bill, with the VAT already inside the price.')}
    ${fig('cashier-payment', 'Payment. Mixed payments (some cash, some QR) are allowed.')}
    ${fig('cashier-paid', 'Done. Print the bill from here.')}
    ${tip('The bill is printed only <b>after</b> payment. Before payment the paper is only an estimate, not a real bill.')}`],

  ['9. Fonepay: paying by QR', `
    <p>Guests can pay by scanning a Fonepay QR with their banking app. Trevo shows the QR, asks Fonepay if it was paid, and marks the bill paid <b>only when Fonepay says yes</b>. Nobody can type "paid" by hand.</p>
    <p><b>Set up once (owner).</b> One Fonepay account serves every branch, so the owner (or a manager of every branch) sets it up. Open <b>Settings → Payments</b>, switch Fonepay on, and type the merchant code, API username, password and secret key you got from your bank. The password and secret key are saved safely and never shown again. While you are still testing, switch <b>Test mode</b> on and type the test address your bank gave you.</p>
    ${fig('fonepay-settings', 'Settings → Payments. (Example words here, not real keys.)')}
    <p><b>Taking a payment (cashier).</b></p>
    ${steps(['Open the table and tap <b>Payment</b>.', 'Type the amount that is paid by Fonepay in the <b>Fonepay</b> row. The rest can be cash.', 'Tap <b>Show Fonepay QR</b>. The guest scans it.', 'Wait. The screen says <b>Payment received</b> by itself, then the bill is closed.'])}
    ${fig('fonepay-payment', 'Payment: part or all of the bill by Fonepay.')}
    ${fig('fonepay-qr', 'The QR with a countdown (this one is an example and cannot be paid).')}
    <p><b>When things are not smooth</b></p>
    ${fig('fonepay-offline', 'If Trevo cannot reach Fonepay it says so and keeps trying. Do not take the QR away: if the guest has paid, the bill updates as soon as Fonepay answers.')}
    <table>
      <tr><th>What you see</th><th>What it means</th></tr>
      <tr><td>"Cannot reach Fonepay right now"</td><td>Internet or Fonepay problem. Wait a little. Trevo never cancels a QR it could not check.</td></tr>
      <tr><td>"This QR has run out"</td><td>Tap <b>New QR</b>. Trevo asks Fonepay first, so a guest who paid at the last second is not charged twice.</td></tr>
      <tr><td>The guest paid after you closed the screen</td><td>Trevo keeps asking Fonepay for a while and records the money. Open the bill again: it shows as paid.</td></tr>
      <tr><td>Bill cancelled after a Fonepay payment</td><td>Trevo warns you. Give the money back in the Fonepay merchant portal; Trevo cannot refund it.</td></tr>
    </table>
    ${tip('Fonepay needs your bank to give test access first. Until then try everything with cash, and switch Fonepay on only when the bank has confirmed your keys.')}`],

  ['10. Manager: see how the day went', `
    ${fig('dashboard', 'Dashboard: today at a glance.')}
    ${fig('today-sales', 'Today’s sales.')}
    ${fig('profit', 'Profit: sales without VAT, minus food used, minus daily costs you type in. Add costs such as gas, rent or wages for the day.')}`],

  ['11. End of the day: count the stock', `
    <p>If the day-end check is on, count what is on the shelf at closing. Trevo compares it with what <b>should</b> be there: what you had, plus what you bought, minus what the recipes used.</p>
    ${steps(['Open <b>Stock &amp; recipes</b> and tap <b>Day-end count</b>.', 'Type what you really see for each ingredient.', 'Tap <b>Save</b>.'])}
    ${fig('stock-count', 'Type the real amount for each ingredient.')}
    <p>The difference is what went missing, was wasted or was eaten. Nobody has to write down every spill.</p>
    ${fig('dayend-check', 'Day-end check: should be, found, difference and what it is worth. (Numbers here are from a quiet test day.)')}
    <p>Last, a manager closes the POS session and counts the cash in the drawer.</p>`],

  ['12. Offers: buy 1 get 1, happy hour, festival deals', `
    <p>Open <b>Settings → Offers</b>. The bill applies an offer by itself; nobody types a discount. Free plates are added to the bill at Rs 0 and go to the kitchen too.</p>
    ${fig('offers', 'Offers with what they give and when.')}
    ${steps(['Tap <b>New offer</b> and pick a kind: Buy 1 get 1, Free dish with a dish, Happy hour, Day of the week, Percent off, Rupees off, Spend and save, or Spend and get a free dish.', 'Pick the dishes (a whole course with one switch).', 'Under <b>When</b>, pick the days and, for happy hour, the hours. Leave the dates empty to run it until you switch it off.', 'Tap <b>Save offer</b>. The switch on the list turns it off and on.'])}
    ${fig('offer-kinds', 'The kinds of offer.')}
    ${fig('offer-bogo', 'Buy 1 get 1: "Guest buys 1, gets 1 free". Buy 2 get 1 works the same way.')}
    <p><b>Offers with a code.</b> For a voucher, a flyer or a message to regular guests, switch on <b>Guests need a code</b> inside a money-off offer (percent off, rupees off, special price, or spend and save). Type a code such as <b>WELCOME10</b> and, if you like, how many times it can be used. Free-dish offers have no code option.</p>
    ${fig('offer-code', 'An offer that needs a code. The list shows the code and how many times it was used.')}
    ${steps(['At the till, open the bill and tap <b>Payment</b>.', 'Under <b>Guest code</b>, type the guest\'s code and tap <b>Use code</b>.', 'The bill drops at once and shows <b>applied</b>, with what was saved. Tap <b>Take off</b> if the guest changes their mind.', 'Tap <b>Pay</b> as usual.'])}
    <p>Trevo says so clearly when a code is not known, has run out, is out of date, or gives nothing on this bill (for example the bill is below the smallest amount). A code counts once per bill, even if the bill is paid in parts or merged into the day's invoice.</p>
    ${tip('Offers are ERPNext Pricing Rules and codes are ERPNext Coupon Codes, so the accounts and the IRD registers show the real price and the discount.')}`],

  ['13. Guest points', `
    <p>Regular guests (with a name and phone, never the walk-in guest) collect points on each bill and spend them on a later bill.</p>
    ${fig('guest-points', 'Settings → Guest points: how much a guest spends for one point, and what a point is worth.')}
    ${steps(['Switch <b>Guest points</b> on and set the numbers.', 'At the till, pick the guest by name or phone. The payment screen shows their points.', 'Tap <b>Use</b> to pay part of the bill with points.'])}`],

  ['14. Ways to pay: eSewa, Khalti, card, pay later', `
    <p><b>Settings → Payments</b> lists every way to pay. Switch on what you accept; the cashier then sees it on the payment screen. Each one gets its own account, so the day-end count shows how much came in each way.</p>
    ${fig('payments', 'Ways to pay, Fonepay, and pay later.')}
    <table>
      <tr><th>Way</th><th>How it is checked</th></tr>
      <tr><td>Cash</td><td>Counted at day end.</td></tr>
      <tr><td>Fonepay</td><td>Trevo shows the QR and Fonepay confirms the payment itself. Needs the merchant details from your bank or Fonepay.</td></tr>
      <tr><td>eSewa, Khalti, card, bank transfer</td><td>The cashier looks at the guest's phone or the card machine before saving. Checked against the statement later.</td></tr>
      <tr><td>Pay later</td><td>Only for a named guest. The rest stays on their account until they pay.</td></tr>
    </table>
    ${fig('guest-accounts', 'Guest accounts: who owes money. Take payment saves it in ERPNext.')}`],

  ['15. Reports', `
    <p><b>Reports</b> has sales by day, month, hour and service; dishes; customers; staff; and the IRD / VAT registers for the tax office.</p>
    ${fig('reports', 'All reports.')}
    ${fig('report-month', 'Month by month.')}
    ${fig('report-employee', 'Sales by waiter.')}
    ${fig('report-sales-register', 'IRD sales register, with Nepali dates and PAN.')}
    ${tip('The pictures come from a demo copy with a year of made-up sales, never from your real restaurant.')}`],

  ['If something goes wrong', `
    <table>
      <tr><th>What you see</th><th>What to do</th></tr>
      <tr><td>"Close old session"</td><td>A manager closes yesterday's session, then opens today's.</td></tr>
      <tr><td>Stock says bills could not update</td><td>Stock &amp; recipes → <b>Retry</b>. Check that the dishes have recipes.</td></tr>
      <tr><td>A dish never reaches the kitchen</td><td>Its course must belong to a kitchen. Ask the manager to check Settings.</td></tr>
      <tr><td>Profit looks too high</td><td>Add the day's costs (gas, rent, wages) and check ingredient prices.</td></tr>
      <tr><td>Fonepay says "confirmed only 0"</td><td>Fonepay has not told Trevo the QR was paid. Wait, or take cash. Never type it in as paid.</td></tr>
      <tr><td>"Too late to recall" in the kitchen</td><td>Recall works for 30 minutes after Ready. After that, the waiter adds the dish again as a new order.</td></tr>
      <tr><td>"Not enough money"</td><td>Take the rest, or for a named regular guest switch on <b>Pay later</b>.</td></tr>
      <tr><td>Staff cannot see a page</td><td>Their role does not allow it. A manager can change the role.</td></tr>
    </table>`],
];

const css = `
@page { size: A4; margin: 16mm 14mm 18mm; }
* { box-sizing: border-box; }
body { font: 11pt/1.5 -apple-system, "Inter", "Segoe UI", sans-serif; color: #1f2937; margin: 0; }
h1 { font-size: 30pt; margin: 0 0 4mm; color: #064e3b; }
h2 { font-size: 17pt; color: #065f46; border-bottom: 2px solid #10b981; padding-bottom: 2mm; margin: 0 0 5mm; }
h3 { font-size: 13pt; color: #065f46; margin: 6mm 0 2mm; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }
.cover .sub { font-size: 14pt; color: #4b5563; margin-bottom: 14mm; }
.cover .meta { color: #6b7280; font-size: 10pt; }
.cover .bar { width: 28mm; height: 3mm; background: #10b981; border-radius: 2mm; margin-bottom: 8mm; }
section { page-break-before: always; }
section:first-of-type { page-break-before: auto; }
figure { margin: 4mm 0; break-inside: avoid; }
figure img { width: 100%; border: 1px solid #d1d5db; border-radius: 3mm; display: block; }
figure.phone img { width: auto; max-height: 140mm; max-width: 100%; margin: 0 auto; }
figcaption { font-size: 9pt; color: #6b7280; margin-top: 1.5mm; text-align: center; }
.phones { display: flex; gap: 6mm; justify-content: center; align-items: flex-start; }
.phones figure { flex: 1; text-align: center; }
table { border-collapse: collapse; width: 100%; margin: 4mm 0; font-size: 10pt; }
th, td { border: 1px solid #d1d5db; padding: 2mm 3mm; text-align: left; vertical-align: top; }
th { background: #ecfdf5; }
ol { padding-left: 6mm; } li { margin-bottom: 1.5mm; }
.tip { background: #ecfdf5; border-left: 3mm solid #10b981; padding: 2.5mm 4mm; border-radius: 1.5mm; }
.missing { color: #b91c1c; }
`;

const body = `
<div class="cover"><div class="bar"></div><h1>Trevo Restaurant</h1><div class="sub">Staff training guide: set up, take orders, cook, get paid, close the day</div>
<div class="meta">Made on ${today} from the real screens · app version ${version}<br>This guide is rebuilt from the app, so the pictures always match it.</div></div>
${chapters.map(([t, h]) => `<section><h2>${esc(t)}</h2>${h}</section>`).join('\n')}`;

const htmlPath = path.join(here, 'Trevo-Training.html');
fs.writeFileSync(htmlPath, `<!doctype html><html><head><meta charset="utf-8"><title>Trevo Restaurant: staff training</title><style>${css}</style></head><body>${body}</body></html>`);
const page = await browser.newPage();
await page.goto('file://' + htmlPath);
await page.waitForTimeout(1500);
await page.pdf({ path: path.join(here, 'Trevo-Training.pdf'), format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:8px;color:#9ca3af;width:100%;text-align:center">Trevo Restaurant · training guide · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>', margin: { top: '16mm', bottom: '18mm', left: '14mm', right: '14mm' } });
await browser.close();
const kb = Math.round(fs.statSync(path.join(here, 'Trevo-Training.pdf')).size / 1024);
console.log('Trevo-Training.pdf', kb, 'KB');
