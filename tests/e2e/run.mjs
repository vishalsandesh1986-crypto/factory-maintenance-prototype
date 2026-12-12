// End-to-end check in demo mode on a phone-sized screen. Saves screenshots for the preview PDF.
// Run: node tests/e2e/run.mjs   (needs playwright-core + @sparticuz/chromium in /tmp/pw/node_modules)
import http from 'http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'fs';
import { join, extname } from 'path';
import { createRequire } from 'module';

const ROOT = new URL('../../', import.meta.url).pathname;
const SHOTS = join(ROOT, 'preview/shots');
mkdirSync(SHOTS, { recursive: true });
const req = createRequire('/tmp/pw/');
const chromium = (await import(req.resolve('@sparticuz/chromium'))).default;
const pwMod = await import(req.resolve('playwright-core')); const pw = (pwMod.chromium || pwMod.default.chromium);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0].split('#')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = join(ROOT, p);
  if (!f.startsWith(ROOT) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' });
  r.end(readFileSync(f));
}).listen(0);
const URL0 = 'http://127.0.0.1:' + server.address().port + '/';

const browser = await pw.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
// fonts from Google are not reachable in the test box; the phone loads them
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const page = await ctx.newPage(); page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/fonts|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('dialog', (d) => d.dismiss());

let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ': ' + e.message.split('\n')[0]); }
}
const shot = (n, full) => page.screenshot({ path: join(SHOTS, n + '.png'), fullPage: !!full });
const tap = async (sel) => { await page.locator(sel).first().click(); await page.waitForTimeout(250); };
const sheetClose = async () => { if (await page.locator('.sheet .x').count()) { await tap('.sheet .x'); await page.waitForTimeout(300); } };
const text = (sel) => page.locator(sel).first().innerText();
const assert = (c, m) => { if (!c) throw new Error(m); };
async function pickUser(name) {
  await page.goto(URL0);
  await page.waitForSelector('.login, .shell');
  if (await page.locator('.shell').count()) { await page.evaluate(() => window.__fm.store.logout()); await page.goto(URL0); }
  await page.waitForSelector('.login [data-u]');
  await page.locator('.login [data-u]', { hasText: name }).first().click();
  await page.waitForSelector('.shell');
  await page.waitForTimeout(300);
}

console.log('E2E (demo mode, 390x844 phone)');
await page.goto(URL0);
await page.evaluate(() => { localStorage.clear(); });
await page.goto(URL0);

await step('login screen shows demo people', async () => {
  await page.waitForSelector('.login [data-u]');
  assert(await page.locator('.login [data-u]').count() >= 5, 'expected demo users');
  await shot('01-login');
});

await step('owner home: alerts, numbers, quick actions; no AMC block, no language switch in header', async () => {
  await pickUser('Rakesh');
  assert((await text('main')).includes('Needs attention'), 'needs attention missing');
  assert(await page.locator('.top [data-l], .top select').count() === 0, 'language switch still in header');
  assert(!(await page.locator('main').innerText()).includes('AMC due list'), 'AMC list on home');
  await shot('02-home-owner');
  await shot('02b-home-owner-full', true);
});

await step('machines list + filter + machine detail with AMC inside', async () => {
  await tap('.tabs [data-tab=machines]');
  await shot('03-machines');
  await tap('[data-a=set][data-k=mFilter][data-v=down]');
  assert(await page.locator('#mlist .item').count() >= 1, 'no down machines');
  await tap('[data-a=set][data-k=mFilter][data-v=all]');
  await tap('#mlist .item');
  await page.waitForSelector('.sheet.show');
  await page.waitForTimeout(300);
  await shot('04-machine-detail');
  await sheetClose();
  await tap('[data-a=seg][data-v=amc]');
  assert(await page.locator('[data-a=amc]').count() > 5, 'AMC list missing');
  await shot('05-amc-in-machines');
});

await step('report breakdown with a photo', async () => {
  await tap('.tabs [data-tab=home]');
  await tap('main [data-a=reportBd]');
  await page.waitForSelector('form[data-f=reportBd]');
  await page.selectOption('form[data-f=reportBd] select[name=machine]', { index: 2 });
  await page.selectOption('form[data-f=reportBd] select[name=problem_key]', 'probBelt');
  await page.fill('form[data-f=reportBd] textarea[name=problem]', 'Belt slipping, noise');
  await page.setInputFiles('input[data-i=photo]', join(ROOT, 'icons/icon-512.png'));
  await page.waitForSelector('#phPrev[src^="data:image"]', { timeout: 5000 });
  await shot('06-report-breakdown');
  await tap('form[data-f=reportBd] button[type=submit]');
  await page.waitForTimeout(400);
  const n = await page.evaluate(() => window.__fm.store.s.state.breakdowns.filter((b) => b.problem === 'Belt slipping, noise' && b.photo_path).length);
  assert(n === 1, 'breakdown not saved with photo');
});

await step('fix the breakdown with a part (stock goes down)', async () => {
  const before = await page.evaluate(() => { const s = window.__fm.store.s.state; const p = s.parts.find((x) => x.stock > 2); return { id: p.id, stock: p.stock }; });
  await tap('.tabs [data-tab=machines]');
  await tap('[data-a=seg][data-v=bd]');
  await tap('main [data-a=bd]');
  await page.waitForSelector('.sheet.show');
  await page.waitForTimeout(300);
  await shot('07-breakdown-detail');
  await tap('.sheet [data-a=fixBd]');
  await page.selectOption('form[data-f=fixBd] select[name=part0]', before.id);
  await page.fill('form[data-f=fixBd] input[name=qty0]', '2');
  await page.fill('form[data-f=fixBd] textarea[name=fix_note]', 'Belt changed');
  await tap('form[data-f=fixBd] button[type=submit]');
  await page.waitForTimeout(400);
  const after = await page.evaluate((id) => window.__fm.store.s.state.parts.find((x) => x.id === id).stock, before.id);
  assert(after === before.stock - 2, 'stock did not go down: ' + before.stock + ' -> ' + after);
});

await step('tasks: tick a job', async () => {
  await tap('.tabs [data-tab=tasks]');
  const n0 = await page.locator('#tlist .tick:not(.on)').count();
  await tap('#tlist .tick:not(.on)');
  await page.waitForTimeout(300);
  const n1 = await page.locator('#tlist .tick:not(.on)').count();
  assert(n1 === n0 - 1, 'tick did not work');
  await shot('08-tasks');
});

await step('store: low stock, issue part, receive stock, history', async () => {
  await tap('.tabs [data-tab=store]');
  await shot('09-store');
  await tap('main [data-a=issuePart]');
  await page.selectOption('form[data-f=issuePart] select[name=part]', { index: 1 });
  await page.selectOption('form[data-f=issuePart] select[name=machine]', { index: 1 });
  await page.fill('form[data-f=issuePart] input[name=qty]', '1');
  await shot('10-issue-part');
  await tap('form[data-f=issuePart] button[type=submit]');
  await tap('main [data-a=receivePart]');
  await page.selectOption('form[data-f=receivePart] select[name=part]', { index: 1 });
  await page.fill('form[data-f=receivePart] input[name=qty]', '10');
  await tap('form[data-f=receivePart] button[type=submit]');
  await tap('[data-a=lowOnly][data-v="1"]');
  await shot('11-low-stock');
  await tap('[data-a=seg][data-tab=store][data-v=history]');
  await shot('12-store-history');
  // asking for more than in stock must be refused
  const p = await page.evaluate(() => window.__fm.store.s.state.parts[0]);
  const err = await page.evaluate(async (id) => { try { await window.__fm.store.run('move_stock', { part: id, kind: 'issue', qty: 99999, machine: window.__fm.store.s.state.machines[0].id }); return 'no error'; } catch (e) { return e.code; } }, p.id);
  assert(err === 'not_enough_stock', 'over-issue not refused: ' + err);
});

await step('attendance: mark, mark rest present, detail with OT', async () => {
  await tap('.tabs [data-tab=staff]');
  await shot('13-attendance');
  const btn = page.locator('[data-a=markRest]');
  if (await btn.count()) await tap('[data-a=markRest]');
  await page.waitForTimeout(400);
  const c = await page.evaluate(() => { const s = window.__fm.store.s.state; const d = window.__fm.store.s.state && new Date(); return s.attendance.length; });
  assert(c > 0, 'no attendance');
  await tap('.att [data-a=markAtt][data-v=H]');
  await tap('.att [data-a=attDetail]');
  await page.fill('form[data-f=attSave] input[name=ot]', '2');
  await tap('form[data-f=attSave] button[type=submit]');
  await page.waitForTimeout(300);
  await shot('14-attendance-marked');
  await tap('[data-a=seg][data-tab=staff][data-v=month]');
  await shot('15-attendance-month');
  const dl = page.waitForEvent('download');
  await tap('[data-a=attExcel]');
  const d = await dl;
  const path = join(ROOT, 'preview/attendance-sample.xlsx');
  await d.saveAs(path);
  assert(statSync(path).size > 1000, 'xlsx too small');
});

await step('people & login making (owner only)', async () => {
  await tap('[data-a=seg][data-tab=staff][data-v=people]');
  await shot('16-people');
  await tap('#slist .item');
  await page.waitForTimeout(300);
  await shot('17-person');
  await sheetClose();
});

await step('settings: language only here, switch to Hindi and Gujarati', async () => {
  await tap('.top [data-a=settings]');
  await page.waitForSelector('.sheet [data-a=setLang]');
  await shot('18-settings');
  await tap('.sheet [data-a=setLang][data-v=hi]');
  await page.waitForTimeout(400);
  await sheetClose();
  assert((await text('.tabs')).includes('होम'), 'Hindi tabs missing: ' + (await text('.tabs')));
  await tap('.tabs [data-tab=home]');
  await shot('19-home-hindi');
  await tap('.top [data-a=settings]');
  await tap('.sheet [data-a=setLang][data-v=gu]');
  await page.waitForTimeout(300);
  await sheetClose();
  await shot('20-home-gujarati');
  await tap('.top [data-a=settings]');
  await tap('.sheet [data-a=setLang][data-v=en]');
  await page.waitForTimeout(300);
});

await step('reports: monthly numbers + Excel download; dark mode', async () => {
  await tap('.sheet [data-a=reports]');
  await page.waitForSelector('.sheet [data-a=repXlsx]');
  await shot('21-reports');
  const dl = page.waitForEvent('download');
  await tap('.sheet [data-a=repXlsx][data-v=repBreakdowns]');
  await (await dl).saveAs(join(ROOT, 'preview/breakdowns-sample.xlsx'));
  await sheetClose();
  await tap('.top [data-a=settings]');
  await tap('.sheet [data-a=setTheme][data-v=dark]');
  await sheetClose();
  await shot('22-dark-mode');
  await tap('.top [data-a=settings]');
  await tap('.sheet [data-a=setTheme][data-v=light]');
  await sheetClose();
});

await step('machine QR link opens the machine', async () => {
  await page.goto(URL0 + '#/m/M-04');
  await page.waitForSelector('.sheet.show', { timeout: 5000 });
  assert((await text('.sheet .head')).includes('M-04'), 'wrong machine');
  await sheetClose();
});

await step('data stays after reload', async () => {
  await page.reload();
  await page.waitForSelector('.shell');
  const n = await page.evaluate(() => window.__fm.store.s.state.breakdowns.filter((b) => b.problem === 'Belt slipping, noise').length);
  assert(n === 1, 'breakdown lost after reload');
});

await step('worker: own tasks, check-in, sees only own machines, no store tab', async () => {
  await pickUser('Ramesh');
  assert(await page.locator('.tabs [data-tab=store]').count() === 0, 'worker sees store');
  await shot('23-home-worker');
  if (await page.locator('main [data-a=checkIn]').count()) await tap('main [data-a=checkIn]');
  await page.waitForTimeout(300);
  await shot('24-home-worker-checkedin');
  await tap('.tabs [data-tab=machines]');
  const mine = await page.evaluate(() => { const s = window.__fm.store.s; return s.state.machine_workers.filter((x) => x.staff_id === s.me.id).length; });
  const shown = await page.locator('#mlist .item').count();
  assert(shown === mine, 'worker sees ' + shown + ' machines, owns ' + mine);
  const err = await page.evaluate(async () => { try { await window.__fm.store.run('save_part', { row: { name: 'X' } }); return 'no error'; } catch (e) { return e.code; } });
  assert(err === 'not_allowed', 'worker could add part');
  await tap('.tabs [data-tab=staff]');
  await shot('25-worker-attendance');
});

await step('store manager can mark attendance but cannot add people', async () => {
  await pickUser('Jignesh');
  await tap('.tabs [data-tab=staff]');
  await tap('[data-a=seg][data-tab=staff][data-v=people]');
  assert(await page.locator('[data-a=editPerson]').count() === 0, 'store manager can add people');
});

assert(true);
console.log(errors.length ? 'Browser errors:\n  ' + errors.join('\n  ') : 'No browser errors.');
console.log(passed + ' passed, ' + failed + ' failed');
await browser.close(); server.close();
process.exit(failed || errors.length ? 1 : 0);
