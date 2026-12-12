// Cloudflare server (Pages Functions + D1, free plan). One file, no other services.
// - Data: every row is a JSON document in table "docs" (tbl, id). The rules are the SAME
//   reducer the app uses (src/reducer.js), so the phone and the server always agree.
// - Login: username + 6 digit PIN, stored as a PBKDF2 hash. Sessions are random tokens
//   (only their SHA-256 is stored). 5 wrong PINs lock that username for 15 minutes.
// - Photos: shrunk on the phone (about 60-150 KB) and kept in D1. No R2 (it needs a card).
// - Live updates: a version number goes up on every change; phones check it every ~25 s.
import { apply, AppError } from '../src/reducer.js';
import { uuid, todayIST, addDays, monthStart, monthEnd, now } from '../src/util.js';

const SMALL = ['settings', 'staff', 'machines', 'machine_workers', 'task_templates', 'parts'];
const DATE_OF = { task_logs: 'log_date', attendance: 'att_date', part_moves: 'move_date', breakdowns: 'report_date', amc_logs: 'done_date' };
const ALL_TABLES = SMALL.concat(Object.keys(DATE_OF));
const PBKDF2_ITER = 20000;               // kept low: the free plan allows ~10 ms of CPU per request
const SESSION_DAYS = 90;
const MAX_FAILS = 5, LOCK_MIN = 15;
const MAX_BODY = 900 * 1024, MAX_PHOTO = 600 * 1024;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS docs (tbl TEXT NOT NULL, id TEXT NOT NULL, d TEXT, st TEXT, data TEXT NOT NULL, PRIMARY KEY (tbl, id))',
  'CREATE INDEX IF NOT EXISTS docs_d ON docs (tbl, d)',
  'CREATE TABLE IF NOT EXISTS logins (staff_id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL, iter INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, staff_id TEXT NOT NULL, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS fails (k TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, data TEXT NOT NULL, created TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS guard (x INTEGER CHECK (x = 0))',
  "INSERT OR IGNORE INTO meta (k, v) VALUES ('ver', 0)",
];

// ---------- small helpers ----------
class HttpError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const hex = (buf) => Array.from(new Uint8Array(buf)).map((b) => (b < 16 ? '0' : '') + b.toString(16)).join('');
function randomHex(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return hex(b); }
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
async function pinHash(pin, salt, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: iter }, key, 256);
  return hex(bits);
}
function sameText(a, b) { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
const keyOf = (tbl, row) => (tbl === 'machine_workers' ? row.machine_id + '|' + row.staff_id : tbl === 'settings' ? '1' : row.id);
const cleanUser = (u) => String(u || '').trim().toLowerCase();
const goodUser = (u) => /^[a-z0-9][a-z0-9._-]{2,29}$/.test(u);
const goodPin = (p) => /^\d{6}$/.test(String(p || ''));
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

// Light checks on what a phone sends: sizes and shapes. The reducer checks the rules.
function checkArgs(cmd, a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new AppError('bad_request');
  const walk = (v, depth) => {
    if (depth > 4) throw new AppError('bad_request');
    if (typeof v === 'string' && v.length > 4000) throw new AppError('too_long');
    if (Array.isArray(v)) { if (v.length > 60) throw new AppError('bad_request'); v.forEach((x) => walk(x, depth + 1)); }
    else if (v && typeof v === 'object') { const k = Object.keys(v); if (k.length > 40) throw new AppError('bad_request'); k.forEach((x) => walk(v[x], depth + 1)); }
  };
  const photo = a.photo_data; delete a.photo_data;
  walk(a, 0);
  for (const k of ['date', 'next_due']) if (a[k] != null && a[k] !== '' && !isDate(a[k])) throw new AppError('bad_date');
  const idOk = (v) => typeof v === 'string' && v.length <= 64;
  for (const k of ['id', 'template', 'machine', 'part', 'staff', 'breakdown', 'to', 'fixed_by', 'part_needed']) {
    if (cmd === 'set_machine_workers' && k === 'staff') { if (!Array.isArray(a.staff) || !a.staff.every(idOk)) throw new AppError('bad_request'); continue; }
    if (a[k] != null && !idOk(a[k])) throw new AppError('bad_request');
  }
  if (a.row && (typeof a.row !== 'object' || Array.isArray(a.row))) throw new AppError('bad_request');
  if (a.row && a.row.id != null && (typeof a.row.id !== 'string' || a.row.id.length > 64)) throw new AppError('bad_request');
  if (cmd === 'save_settings') {
    const r = {}; for (const k of ['factory_name', 'address', 'shift_text', 'phone']) if (typeof a.row[k] === 'string') r[k] = a.row[k].slice(0, 200);
    a.row = r;
  }
  if (cmd === 'report_breakdown' && photo) {
    if (typeof photo !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > MAX_PHOTO) throw new AppError('bad_photo');
    return photo;
  }
  return null;
}

// ---------- database ----------
let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready = true;
}
export function _resetForTests() { ready = false; }

async function rows(db, sql, ...bind) { const r = await db.prepare(sql).bind(...bind).all(); return r.results || []; }
async function version(db) { const r = await db.prepare("SELECT v FROM meta WHERE k = 'ver'").first(); return r ? r.v : 0; }

function emptyLoaded() { const s = {}; for (const t of ALL_TABLES) s[t] = []; s.settings = null; return s; }
function addRows(s, list) {
  for (const r of list) { const o = JSON.parse(r.data); if (r.tbl === 'settings') s.settings = o; else s[r.tbl].push(o); }
}
const ph = (n) => new Array(n).fill('?').join(',');

// Load the rows one command can touch: all small tables, plus the few big-table rows it needs.
async function loadFor(db, cmd, a) {
  const s = emptyLoaded();
  addRows(s, await rows(db, 'SELECT tbl, data FROM docs WHERE tbl IN (' + ph(SMALL.length) + ')', ...SMALL));
  addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl = 'breakdowns' AND (st = 'ongoing' OR id = ?)", String(a.id || '')));
  if (cmd === 'toggle_task' && isDate(a.date)) addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl = 'task_logs' AND d = ?", a.date));
  if ((cmd === 'mark_attendance' || cmd === 'clear_attendance') && isDate(a.date)) addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl = 'attendance' AND d = ?", a.date));
  const moveIds = [];
  if (cmd === 'move_stock' && a.id) moveIds.push(String(a.id));
  if (cmd === 'resolve_breakdown' && Array.isArray(a.parts)) for (const p of a.parts) if (p && p.move_id) moveIds.push(String(p.move_id));
  if (moveIds.length) addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl = 'part_moves' AND id IN (" + ph(moveIds.length) + ')', ...moveIds));
  if (cmd === 'amc_done' && a.id) addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl = 'amc_logs' AND id = ?", String(a.id)));
  if (!s.settings) s.settings = { id: 1, factory_name: 'My Factory', address: '', shift_text: '' };
  return s;
}

function snapshot(s) {
  const m = {};
  for (const t of ALL_TABLES) {
    m[t] = new Map();
    const list = t === 'settings' ? [s.settings] : s[t];
    for (const r of list) m[t].set(keyOf(t, r), JSON.stringify(r));
  }
  return m;
}
function upsertStmt(db, tbl, row) {
  const d = DATE_OF[tbl] ? row[DATE_OF[tbl]] || null : null;
  const st = tbl === 'breakdowns' ? row.status : null;
  return db.prepare('INSERT INTO docs (tbl, id, d, st, data) VALUES (?, ?, ?, ?, ?) ON CONFLICT (tbl, id) DO UPDATE SET d = excluded.d, st = excluded.st, data = excluded.data')
    .bind(tbl, keyOf(tbl, row), d, st, JSON.stringify(row));
}
function diffStmts(db, before, s) {
  const out = [];
  for (const t of ALL_TABLES) {
    const list = t === 'settings' ? [s.settings] : s[t];
    const seen = new Set();
    for (const r of list) {
      const k = keyOf(t, r); seen.add(k);
      if (before[t].get(k) !== JSON.stringify(r)) out.push(upsertStmt(db, t, r));
    }
    for (const k of before[t].keys()) if (!seen.has(k)) out.push(db.prepare('DELETE FROM docs WHERE tbl = ? AND id = ?').bind(t, k));
  }
  return out;
}
// Write all changes at once, only if nobody else changed anything since we read (else retry).
async function commit(db, ver, stmts) {
  const all = [db.prepare("INSERT INTO guard (x) SELECT 1 WHERE (SELECT v FROM meta WHERE k = 'ver') <> ?").bind(ver)]
    .concat(stmts, [db.prepare("UPDATE meta SET v = v + 1 WHERE k = 'ver'")]);
  try { await db.batch(all); return true; } catch (e) {
    if (/CHECK|constraint/i.test(String(e && e.message))) return false;
    throw e;
  }
}
async function change(db, fn) {
  for (let i = 0; i < 4; i++) {
    const ver = await version(db);
    const r = await fn();
    if (!r.stmts.length) return r.result;
    if (await commit(db, ver, r.stmts)) return r.result;
  }
  throw new HttpError(409, 'busy');
}

// ---------- who is calling ----------
async function currentUser(db, req) {
  const h = req.headers.get('authorization') || '';
  const m = /^Bearer ([a-f0-9]{64})$/.exec(h);
  if (!m) throw new HttpError(401, 'not_signed_in');
  const s = await db.prepare('SELECT staff_id, expires FROM sessions WHERE token = ?').bind(await sha256(m[1])).first();
  if (!s || s.expires < Date.now()) throw new HttpError(401, 'not_signed_in');
  const r = await db.prepare("SELECT data FROM docs WHERE tbl = 'staff' AND id = ?").bind(s.staff_id).first();
  const me = r && JSON.parse(r.data);
  if (!me || !me.active || !me.login_email) throw new HttpError(401, 'not_signed_in');
  return me;
}
async function newSession(db, staffId) {
  const token = randomHex(32);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()),
    db.prepare('INSERT INTO sessions (token, staff_id, expires) VALUES (?, ?, ?)').bind(await sha256(token), staffId, Date.now() + SESSION_DAYS * 864e5),
  ]);
  return token;
}
const publicMe = (me) => { const x = Object.assign({}, me); delete x.demo_pin; return x; };

// ---------- what each person may read ----------
function filterFor(me, s) {
  if (me.role === 'partner' || me.role === 'store') return s;
  const mine = new Set(s.machine_workers.filter((x) => x.staff_id === me.id).map((x) => x.machine_id));
  s.breakdowns = s.breakdowns.filter((b) => mine.has(b.machine_id));
  s.attendance = s.attendance.filter((x) => x.staff_id === me.id);
  return s;
}
function stripSecrets(s) { s.staff = s.staff.map(publicMe); return s; }

// ---------- routes ----------
async function route(req, env, path) {
  const db = env.DB;
  if (!db) throw new HttpError(503, 'no_db');
  await init(db);
  const method = req.method;
  let body = {};
  if (method === 'POST') {
    const text = await req.text();
    if (text.length > MAX_BODY) throw new HttpError(413, 'too_big');
    try { body = text ? JSON.parse(text) : {}; } catch (e) { throw new HttpError(400, 'bad_request'); }
    if (!body || typeof body !== 'object') throw new HttpError(400, 'bad_request');
  }

  if (path === 'status' && method === 'GET') {
    const n = await db.prepare('SELECT COUNT(*) AS n FROM logins').first();
    return { ok: true, needs_setup: !n || n.n === 0 };
  }

  // first login: the owner. Only works while nobody has a login yet.
  if (path === 'setup' && method === 'POST') {
    const u = cleanUser(body.username), name = String(body.name || '').trim().slice(0, 80);
    if (!goodUser(u)) throw new AppError('bad_username');
    if (!goodPin(body.pin)) throw new AppError('short_password');
    if (!name) throw new AppError('name_required');
    const n = await db.prepare('SELECT COUNT(*) AS n FROM logins').first();
    if (n && n.n > 0) throw new HttpError(403, 'setup_done');
    const id = uuid(), salt = randomHex(16), t = now().toISOString();
    const me = { id, name, role: 'partner', lang: ['en', 'hi', 'gu'].indexOf(body.lang) >= 0 ? body.lang : 'en', phone: '',
      color: '#f2c94c', daily_wage: 0, active: true, username: u, login_email: u, user_id: id, created_at: t };
    const settings = { id: 1, factory_name: String(body.factory || '').trim().slice(0, 80) || 'My Factory', address: '', shift_text: '' };
    try {
      await db.batch([
        db.prepare('INSERT INTO logins (staff_id, username, salt, hash, iter) SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM logins)')
          .bind(id, u, salt, await pinHash(String(body.pin), salt, PBKDF2_ITER), PBKDF2_ITER),
        db.prepare('INSERT INTO guard (x) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM logins WHERE staff_id = ?)').bind(id),
        upsertStmt(db, 'staff', me),
        db.prepare("INSERT OR IGNORE INTO docs (tbl, id, data) VALUES ('settings', '1', ?)").bind(JSON.stringify(settings)),
        db.prepare("UPDATE meta SET v = v + 1 WHERE k = 'ver'"),
      ]);
    } catch (e) { throw new HttpError(403, 'setup_done'); }
    return { token: await newSession(db, id), me };
  }

  if (path === 'login' && method === 'POST') {
    const u = cleanUser(body.username);
    const k = 'u:' + u;
    const f = await db.prepare('SELECT n, until FROM fails WHERE k = ?').bind(k).first();
    if (f && f.until > Date.now()) throw new HttpError(429, 'locked');
    const l = goodUser(u) ? await db.prepare('SELECT staff_id, salt, hash, iter FROM logins WHERE username = ?').bind(u).first() : null;
    const ok = l && goodPin(body.pin) && sameText(await pinHash(String(body.pin), l.salt, l.iter), l.hash);
    const r = ok && await db.prepare("SELECT data FROM docs WHERE tbl = 'staff' AND id = ?").bind(l.staff_id).first();
    const me = r && JSON.parse(r.data);
    if (!me || !me.active) {
      const n = (f ? f.n : 0) + 1;
      await db.prepare('INSERT INTO fails (k, n, until) VALUES (?, ?, ?) ON CONFLICT (k) DO UPDATE SET n = excluded.n, until = excluded.until')
        .bind(k, n >= MAX_FAILS ? 0 : n, n >= MAX_FAILS ? Date.now() + LOCK_MIN * 60000 : 0).run();
      throw new HttpError(401, n >= MAX_FAILS ? 'locked' : 'login_failed');
    }
    if (f) await db.prepare('DELETE FROM fails WHERE k = ?').bind(k).run();
    return { token: await newSession(db, me.id), me: publicMe(me) };
  }

  // everything below needs a signed-in person
  const me = await currentUser(db, req);

  if (path === 'session' && method === 'GET') return { me: publicMe(me) };
  if (path === 'ver' && method === 'GET') return { v: await version(db) };
  if (path === 'logout' && method === 'POST') {
    const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization') || '');
    if (m) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha256(m[1])).run();
    return { ok: true };
  }

  if (path === 'load' && method === 'GET') {
    const today = todayIST();
    const s = emptyLoaded();
    addRows(s, await rows(db, 'SELECT tbl, data FROM docs WHERE tbl IN (' + ph(SMALL.length) + ", 'breakdowns', 'part_moves', 'amc_logs')", ...SMALL));
    addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl = 'task_logs' AND d >= ?", addDays(today, -62)));
    addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl = 'attendance' AND d >= ?", addDays(today, -95)));
    if (!s.settings) s.settings = { id: 1, factory_name: 'My Factory', address: '', shift_text: '' };
    return { state: stripSecrets(filterFor(me, s)), v: await version(db) };
  }
  if (path === 'month' && method === 'GET') {
    const ym = new URL(req.url).searchParams.get('ym') || '';
    if (!/^\d{4}-\d{2}$/.test(ym)) throw new AppError('bad_date');
    const a = monthStart(ym), b = monthEnd(ym);
    const s = emptyLoaded();
    addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl IN ('task_logs', 'attendance') AND d >= ? AND d <= ?", a, b));
    addRows(s, await rows(db, "SELECT tbl, data FROM docs WHERE tbl = 'machine_workers'"));
    filterFor(me, s);
    return { task_logs: s.task_logs, attendance: s.attendance };
  }

  if (path.indexOf('photo/') === 0 && method === 'GET') {
    const id = path.slice(6);
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new HttpError(404, 'not_found');
    const p = await db.prepare('SELECT data FROM photos WHERE id = ?').bind(id).first();
    if (!p) throw new HttpError(404, 'not_found');
    const m = /^data:([^;]+);base64,(.*)$/.exec(p.data);
    const bin = atob(m[2]); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, { headers: { 'content-type': m[1], 'cache-control': 'private, max-age=86400' } });
  }

  // partner gives someone a login (or a new PIN if they had one)
  if (path === 'create-login' && method === 'POST') {
    const u = cleanUser(body.username), staffId = String(body.staff || '');
    if (!goodUser(u)) throw new AppError('bad_username');
    if (!goodPin(body.pin)) throw new AppError('short_password');
    const taken = await db.prepare('SELECT staff_id FROM logins WHERE username = ?').bind(u).first();
    if (taken && taken.staff_id !== staffId) throw new AppError('username_taken');
    const salt = randomHex(16), hash = await pinHash(String(body.pin), salt, PBKDF2_ITER);
    await change(db, async () => {
      const s = await loadFor(db, 'prepare_login', {});
      const before = snapshot(s);
      apply(s, me, 'prepare_login', { staff: staffId, username: u, email: u }, { inPlace: true });
      const x = s.staff.find((p) => p.id === staffId); x.user_id = staffId;
      return { result: null, stmts: diffStmts(db, before, s).concat([
        db.prepare('DELETE FROM logins WHERE staff_id = ?').bind(staffId),
        db.prepare('INSERT INTO logins (staff_id, username, salt, hash, iter) VALUES (?, ?, ?, ?, ?)').bind(staffId, u, salt, hash, PBKDF2_ITER),
        db.prepare('DELETE FROM sessions WHERE staff_id = ?').bind(staffId),
      ]) };
    });
    return { ok: true };
  }

  if (path === 'call' && method === 'POST') {
    const cmd = String(body.cmd || ''), a = Object.assign({}, body.args || {});
    if (cmd === 'prepare_login') throw new AppError('not_allowed');           // use create-login
    const photo = checkArgs(cmd, a);
    let pinRow = null;
    if (cmd === 'admin_set_password') {
      if (!goodPin(a.password)) throw new AppError('short_password');
      const salt = randomHex(16);
      pinRow = { salt, hash: await pinHash(String(a.password), salt, PBKDF2_ITER) };
    }
    const result = await change(db, async () => {
      const args = Object.assign({}, a);
      const extra = [];
      if (photo) {
        const pid = uuid();
        args.photo_path = 'd1/' + pid;
        extra.push(db.prepare('INSERT INTO photos (id, data, created) VALUES (?, ?, ?)').bind(pid, photo, now().toISOString()));
      } else if (cmd === 'report_breakdown') args.photo_path = null;    // a phone cannot point at someone else's photo
      const s = await loadFor(db, cmd, args);
      const fresh = s.staff.find((x) => x.id === me.id) || me;
      const before = snapshot(s);
      const r = apply(s, fresh, cmd, args, { inPlace: true });
      for (const x of s.staff) delete x.demo_pin;
      const stmts = diffStmts(db, before, s);
      if (cmd === 'admin_set_password') {
        extra.push(db.prepare('UPDATE logins SET salt = ?, hash = ?, iter = ? WHERE staff_id = ?').bind(pinRow.salt, pinRow.hash, PBKDF2_ITER, a.staff));
        if (a.staff !== me.id) extra.push(db.prepare('DELETE FROM sessions WHERE staff_id = ?').bind(a.staff));
      }
      if (cmd === 'remove_login') {
        extra.push(db.prepare('DELETE FROM logins WHERE staff_id = ?').bind(a.staff), db.prepare('DELETE FROM sessions WHERE staff_id = ?').bind(a.staff));
      }
      if (cmd === 'save_staff' && a.row && a.row.active === false) {
        extra.push(db.prepare('DELETE FROM sessions WHERE staff_id = ?').bind(a.row.id));
      }
      // nothing changed (e.g. the same command sent twice): write nothing.
      // A PIN change or login removal always writes, since the PIN itself is not part of the app data.
      const always = cmd === 'admin_set_password' || cmd === 'remove_login';
      return { result: r.result === undefined ? null : r.result, stmts: stmts.length || always ? stmts.concat(extra) : [] };
    });
    return { result };
  }

  throw new HttpError(404, 'not_found');
}

export async function handle(req, env) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, '');
  try {
    const out = await route(req, env, path);
    return out instanceof Response ? out : json(200, out);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.code });
    if (e instanceof AppError || (e && e.code && typeof e.code === 'string' && /^[a-z_]+$/.test(e.code))) return json(400, { error: e.code });
    return json(500, { error: 'server_error' });
  }
}
