// Tests the Cloudflare server (server/api.js) against a local SQLite stand-in for D1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, _resetForTests } from '../../server/api.js';
import { createD1 } from '../d1shim.mjs';
import { todayIST } from '../../src/util.js';

function client(env) {
  return async (method, path, body, token) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await handle(new Request('https://x.test/api/' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env);
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.indexOf('json') >= 0 ? await res.json() : new Uint8Array(await res.arrayBuffer()), ct };
  };
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('no database bound gives no_db', async () => {
  _resetForTests();
  const r = await client({})('GET', 'status');
  assert.equal(r.status, 503); assert.equal(r.body.error, 'no_db');
});

test('full flow: setup, logins, roles, photos, stock, lockout', async () => {
  _resetForTests();
  const env = { DB: createD1() };
  const api = client(env);
  assert.equal((await api('GET', 'status')).body.needs_setup, true);
  assert.equal((await api('GET', 'load')).status, 401);

  const s1 = await api('POST', 'setup', { username: 'pankaj', pin: '123456', name: 'Pankaj', factory: 'Pankaj Industries', lang: 'hi' });
  assert.equal(s1.status, 200, JSON.stringify(s1.body));
  const owner = s1.body.token;
  assert.equal(s1.body.me.role, 'partner');
  assert.equal((await api('GET', 'status')).body.needs_setup, false);
  const s2 = await api('POST', 'setup', { username: 'evil', pin: '123456', name: 'X' });
  assert.equal(s2.status, 403); assert.equal(s2.body.error, 'setup_done');

  let load = await api('GET', 'load', null, owner);
  assert.equal(load.body.state.settings.factory_name, 'Pankaj Industries');
  assert.equal(load.body.state.staff.length, 1);

  // owner adds a machine, a part, a worker and a store manager
  const call = (tok, cmd, args) => api('POST', 'call', { cmd, args }, tok);
  assert.equal((await call(owner, 'save_machine', { row: { id: 'm1', code: 'L-01', name: 'Loom 1' } })).status, 200);
  assert.equal((await call(owner, 'save_machine', { row: { id: 'm2', code: 'L-02', name: 'Loom 2' } })).status, 200);
  assert.equal((await call(owner, 'save_part', { row: { id: 'p1', name: 'Bearing', stock: 10, min_stock: 2, cost: 100 } })).status, 200);
  assert.equal((await call(owner, 'save_staff', { row: { id: 'w1', name: 'Ramesh', role: 'worker' } })).status, 200);
  assert.equal((await call(owner, 'save_staff', { row: { id: 's1', name: 'Jignesh', role: 'store' } })).status, 200);
  assert.equal((await call(owner, 'set_machine_workers', { machine: 'm1', staff: ['w1'] })).status, 200);
  assert.equal((await api('POST', 'create-login', { staff: 'w1', username: 'ramesh', pin: '111111' }, owner)).status, 200);
  assert.equal((await api('POST', 'create-login', { staff: 's1', username: 'ramesh', pin: '222222' }, owner)).body.error, 'username_taken');
  assert.equal((await api('POST', 'create-login', { staff: 's1', username: 'jignesh', pin: '222222' }, owner)).status, 200);

  // worker logs in and only sees own machine's breakdowns and own attendance
  const wl = await api('POST', 'login', { username: 'Ramesh', pin: '111111' });
  assert.equal(wl.status, 200, JSON.stringify(wl.body));
  const worker = wl.body.token;
  assert.equal(wl.body.me.demo_pin, undefined);
  assert.equal((await call(worker, 'save_part', { row: { id: 'p2', name: 'X', stock: 1 } })).body.error, 'not_allowed');
  assert.equal((await call(worker, 'report_breakdown', { id: 'b2', machine: 'm2', problem: 'x' })).body.error, 'not_allowed');
  const rb = await call(worker, 'report_breakdown', { id: 'b1', machine: 'm1', problem: 'Thread cut', photo_data: PNG, photo_path: 'someone/else.jpg' });
  assert.equal(rb.status, 200, JSON.stringify(rb.body));
  await call(owner, 'report_breakdown', { id: 'b3', machine: 'm2', problem: 'Motor' });
  await call(owner, 'mark_attendance', { id: 'a1', staff: 's1', date: todayIST(), status: 'P' });
  assert.equal((await call(worker, 'mark_attendance', { id: 'a2', staff: 'w1', date: todayIST(), status: 'P' })).status, 200);
  load = await api('GET', 'load', null, worker);
  assert.deepEqual(load.body.state.breakdowns.map((b) => b.id), ['b1']);
  assert.deepEqual(load.body.state.attendance.map((a) => a.staff_id), ['w1']);
  const b1 = load.body.state.breakdowns[0];
  assert.match(b1.photo_path, /^d1\/[a-f0-9-]{36}$/);
  const ph = await api('GET', 'photo/' + b1.photo_path.slice(3), null, worker);
  assert.equal(ph.status, 200); assert.equal(ph.ct, 'image/png'); assert.equal(ph.body[1], 0x50);
  assert.equal((await call(owner, 'report_breakdown', { id: 'b4', machine: 'm1', photo_data: 'data:text/html;base64,AAAA' })).body.error, 'bad_photo');
  load = await api('GET', 'load', null, owner);
  assert.equal(load.body.state.breakdowns.length, 2);
  assert.equal(load.body.state.machines.find((m) => m.id === 'm1').status, 'down');

  // fixing with a part takes stock; the same request sent twice takes it once
  const fix = { id: 'b1', fix_note: 'ok', parts: [{ move_id: 'mv1', part_id: 'p1', qty: 2 }] };
  assert.equal((await call(worker, 'resolve_breakdown', fix)).status, 200);
  assert.equal((await call(worker, 'resolve_breakdown', fix)).status, 200);
  const mv = { id: 'mv2', part: 'p1', kind: 'issue', qty: 3 };
  assert.equal((await call(owner, 'move_stock', mv)).body.result, 5);
  assert.equal((await call(owner, 'move_stock', mv)).body.result, 5);
  assert.equal((await call(owner, 'move_stock', { id: 'mv3', part: 'p1', kind: 'issue', qty: 99 })).body.error, 'not_enough_stock');
  load = await api('GET', 'load', null, owner);
  assert.equal(load.body.state.parts[0].stock, 5);
  assert.equal(load.body.state.machines.find((m) => m.id === 'm1').status, 'running');

  // store manager cannot manage people or logins
  const sm = (await api('POST', 'login', { username: 'jignesh', pin: '222222' })).body.token;
  assert.equal((await call(sm, 'save_staff', { row: { id: 'x', name: 'X' } })).body.error, 'not_allowed');
  assert.equal((await api('POST', 'create-login', { staff: 'w1', username: 'abc', pin: '333333' }, sm)).body.error, 'not_allowed');
  assert.equal((await call(sm, 'move_stock', { id: 'mv4', part: 'p1', kind: 'receive', qty: 5 })).body.result, 10);
  assert.equal((await call(sm, 'prepare_login', { staff: 'w1', username: 'x', email: 'x' })).body.error, 'not_allowed');

  // a new PIN signs the worker out everywhere; the old PIN stops working
  assert.equal((await call(owner, 'admin_set_password', { staff: 'w1', password: '444444' })).status, 200);
  assert.equal((await api('GET', 'session', null, worker)).status, 401);
  assert.equal((await api('POST', 'login', { username: 'ramesh', pin: '111111' })).body.error, 'login_failed');
  const w2 = (await api('POST', 'login', { username: 'ramesh', pin: '444444' })).body.token;
  assert.ok(w2);

  // removing the login signs them out and blocks login
  assert.equal((await call(owner, 'remove_login', { staff: 'w1' })).status, 200);
  assert.equal((await api('GET', 'session', null, w2)).status, 401);
  assert.equal((await api('POST', 'login', { username: 'ramesh', pin: '444444' })).body.error, 'login_failed');

  // turning someone off signs them out
  assert.equal((await call(owner, 'save_staff', { row: { id: 's1', name: 'Jignesh', role: 'store', active: false } })).status, 200);
  assert.equal((await api('GET', 'ver', null, sm)).status, 401);

  // 5 wrong PINs lock the username for a while, even with the right PIN after
  for (let i = 0; i < 4; i++) assert.equal((await api('POST', 'login', { username: 'pankaj', pin: '000000' })).body.error, 'login_failed');
  assert.equal((await api('POST', 'login', { username: 'pankaj', pin: '000000' })).body.error, 'locked');
  const locked = await api('POST', 'login', { username: 'pankaj', pin: '123456' });
  assert.equal(locked.status, 429); assert.equal(locked.body.error, 'locked');

  // the owner's open session still works; logout ends it
  assert.equal((await api('GET', 'session', null, owner)).status, 200);
  assert.equal((await api('POST', 'logout', {}, owner)).status, 200);
  assert.equal((await api('GET', 'session', null, owner)).status, 401);
  assert.equal((await api('GET', 'session', null, 'f'.repeat(64))).status, 401);
});

test('a write retries when someone else saved in between', async () => {
  _resetForTests();
  const env = { DB: createD1() };
  const api = client(env);
  const owner = (await api('POST', 'setup', { username: 'own', pin: '123456', name: 'O' })).body.token;
  await api('POST', 'call', { cmd: 'save_part', args: { row: { id: 'p1', name: 'Belt', stock: 10 } } }, owner);
  // make the first commit attempt see a changed version once
  const real = env.DB.batch; let bumped = false;
  env.DB.batch = async (list) => {
    if (!bumped && /guard/.test(list[0].sql) && /<>/.test(list[0].sql)) { bumped = true; env.DB._raw.exec("UPDATE meta SET v = v + 1 WHERE k = 'ver'"); }
    return real(list);
  };
  const r = await api('POST', 'call', { cmd: 'move_stock', args: { id: 'mv1', part: 'p1', kind: 'issue', qty: 4 } }, owner);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.result, 6); assert.ok(bumped);
  const load = await api('GET', 'load', null, owner);
  assert.equal(load.body.state.parts[0].stock, 6);
  assert.equal(load.body.state.part_moves.length, 1);
});
