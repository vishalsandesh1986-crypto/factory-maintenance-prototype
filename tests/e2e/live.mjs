// End-to-end check of the Cloudflare version: site/ plus the real server code (server/api.js),
// with Node's SQLite standing in for D1. Phone-sized screen.
// Run: node build.mjs && node tests/e2e/live.mjs
import http from 'http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'fs';
import { join, extname } from 'path';
import { createRequire } from 'module';
import { handle } from '../../server/api.js';
import { createD1 } from '../d1shim.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const SITE = join(ROOT, 'site');
const SHOTS = join(ROOT, 'preview/shots'); mkdirSync(SHOTS, { recursive: true });
const req = createRequire('/tmp/pw/');
const chromium = (await import(req.resolve('@sparticuz/chromium'))).default;
const pwMod = await import(req.resolve('playwright-core')); const pw = (pwMod.chromium || pwMod.default.chromium);

const env = { DB: createD1() };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (q, r) => {
  const path = decodeURIComponent(q.url.split('?')[0]);
  if (path.indexOf('/api/') === 0) {
    const chunks = []; for await (const c of q) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const res = await handle(new Request('http://x' + q.url, { method: q.method, headers: q.headers, body: q.method === 'GET' ? undefined : body }), env);
    r.writeHead(res.status, Object.fromEntries(res.headers)); r.end(Buffer.from(await res.arrayBuffer())); return;
  }
  let p = path.endsWith('/') ? path + 'index.html' : path;
  const f = join(SITE, p);
  if (!f.startsWith(SITE) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f));
}).listen(0);
const URL0 = 'http://127.0.0.1:' + server.address().port + '/';
const api = async (method, p, body, token) => {
  const res = await fetch(URL0 + 'api/' + p, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { authorization: 'Bearer ' + token } : {}), body: body ? JSON.stringify(body) : undefined });
  return res.json();
};

const browser = await pw.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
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
const assert = (c, m) => { if (!c) throw new Error(m); };
const shot = (n) => page.screenshot({ path: join(SHOTS, n + '.png') });
const synced = () => page.waitForFunction(() => window.__fm && window.__fm.store.s.outbox.length === 0 && !window.__fm.store.s.syncing, null, { timeout: 8000 });
let owner;

console.log('E2E (Cloudflare live mode, 390x844 phone)');
await step('first open shows the owner setup form straight away', async () => {
  await page.goto(URL0);
  await page.waitForSelector('#of');
  assert(!(await page.locator('#toOwner').count()), 'first-time button should not show on the setup form');
  await shot('20-live-owner-setup');
});

await step('owner creates the first login and lands in the app', async () => {
  await page.fill('#of [name=n]', 'Pankaj');
  await page.fill('#of [name=fn]', 'Pankaj Industries');
  await page.fill('#of [name=u]', 'pankaj');
  await page.fill('#of [name=p]', '123456');
  await page.click('#of button[type=submit]');
  await page.waitForSelector('.shell');
  owner = await page.evaluate(() => localStorage.getItem('fm_token'));
  assert(/^[a-f0-9]{64}$/.test(owner), 'no token kept');
  const st = await api('GET', 'status');
  assert(st.needs_setup === false, 'server still needs setup');
});

await step('owner data from the server shows after reload', async () => {
  for (const [cmd, args] of [['save_machine', { row: { id: 'm1', code: 'L-01', name: 'Loom 1' } }],
    ['save_part', { row: { id: 'p1', name: 'Bearing 6204', stock: 8, min_stock: 2, cost: 120 } }],
    ['save_staff', { row: { id: 'w1', name: 'Ramesh', role: 'worker' } }],
    ['set_machine_workers', { machine: 'm1', staff: ['w1'] }]]) {
    const r = await api('POST', 'call', { cmd, args }, owner); assert(!r.error, cmd + ': ' + r.error);
  }
  const cl = await api('POST', 'create-login', { staff: 'w1', username: 'ramesh', pin: '111111' }, owner); assert(cl.ok, 'create-login ' + cl.error);
  await page.reload(); await page.waitForSelector('.shell');
  await page.waitForFunction(() => window.__fm.store.s.state.machines.some((m) => m.code === 'L-01'));
  const fn = await page.evaluate(() => window.__fm.store.s.state.settings.factory_name);
  assert(fn === 'Pankaj Industries', 'factory name ' + fn);
});

await step('report a breakdown with a photo: saved on the server, photo comes back', async () => {
  await page.locator('.tabs [data-tab=home]').click();
  await page.locator('main [data-a=reportBd]').first().click();
  await page.waitForSelector('form[data-f=reportBd]');
  await page.selectOption('form[data-f=reportBd] select[name=machine]', 'm1');
  await page.fill('form[data-f=reportBd] textarea[name=problem]', 'Shaft noise');
  await page.setInputFiles('input[data-i=photo]', join(ROOT, 'icons/icon-512.png'));
  await page.waitForSelector('#phPrev[src^="data:image"]', { timeout: 5000 });
  await page.locator('form[data-f=reportBd] button[type=submit]').click();
  await synced();
  const load = await api('GET', 'load', null, owner);
  const b = load.state.breakdowns.find((x) => x.problem === 'Shaft noise');
  assert(b && /^d1\//.test(b.photo_path), 'photo not stored on server');
  const url = await page.evaluate((p) => window.__fm.store.backend.photoUrl(p), b.photo_path);
  assert(/^blob:/.test(url), 'photo url ' + url);
  await shot('21-live-after-report');
});

await step('issue a part: stock changes on the server', async () => {
  const before = (await api('GET', 'load', null, owner)).state.parts[0].stock;
  await page.evaluate(() => window.__fm.store.run('move_stock', { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), part: 'p1', kind: 'issue', qty: 3, machine: 'm1' }));
  await synced();
  const after = (await api('GET', 'load', null, owner)).state.parts[0].stock;
  assert(after === before - 3, 'stock ' + before + ' -> ' + after);
});

await step('sign out: login form, no owner-setup button, wrong PIN shows an error', async () => {
  await page.evaluate(() => window.__fm.store.logout());
  await page.goto(URL0);
  await page.waitForSelector('#lf');
  await page.waitForTimeout(300);
  assert(!(await page.locator('#toOwner').count()), 'owner setup button still showing');
  await page.fill('#lf [name=u]', 'ramesh'); await page.fill('#lf [name=p]', '999999');
  await page.click('#lf button[type=submit]');
  await page.waitForSelector('#lf .err');
  await shot('22-live-wrong-pin');
});

await step('worker signs in and sees only own machine and the breakdown', async () => {
  await page.fill('#lf [name=u]', 'Ramesh'); await page.fill('#lf [name=p]', '111111');
  await page.click('#lf button[type=submit]');
  await page.waitForSelector('.shell');
  const s = await page.evaluate(() => ({ role: window.__fm.store.s.me.role, bd: window.__fm.store.s.state.breakdowns.length }));
  assert(s.role === 'worker' && s.bd === 1, JSON.stringify(s));
  assert(!(await page.locator('.tabs [data-tab=store]').count()), 'worker sees store tab');
  await shot('23-live-worker-home');
});

await step('server refuses what a worker may not do', async () => {
  const r = await page.evaluate(() => window.__fm.store.backend.call('save_part', { row: { id: 'zz', name: 'X', stock: 1 } }).then(() => 'saved', (e) => e.code));
  assert(r === 'not_allowed', 'got ' + r);
});

await step('no browser errors', async () => { assert(!errors.length, errors.join(' | ')); });
console.log(passed + ' passed, ' + failed + ' failed');
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
