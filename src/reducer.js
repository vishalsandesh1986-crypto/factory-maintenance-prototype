// The same rules as the database functions in supabase/schema.sql, written in JS.
// Used (1) as the whole backend in demo mode and (2) for instant screen updates
// before the server answers. Every command throws Error(code) with the SAME codes
// the server uses, so the UI shows the same message either way.
import { uuid, addYears, hoursBetween, now, clone, todayIST, dateIST } from './util.js';

export class AppError extends Error { constructor(code) { super(code); this.code = code; } }
const fail = (code) => { throw new AppError(code); };

const isMgr = (me) => me && (me.role === 'partner' || me.role === 'store');
const isPartner = (me) => me && me.role === 'partner';
const worksOn = (s, me, machineId) => s.machine_workers.some((x) => x.machine_id === machineId && x.staff_id === me.id);
const find = (list, id) => list.find((x) => x.id === id);

export function emptyState() {
  return { settings: { id: 1, factory_name: 'My Factory', address: '', shift_text: '' }, staff: [], machines: [],
    machine_workers: [], task_templates: [], task_logs: [], parts: [], part_moves: [], breakdowns: [],
    amc_logs: [], attendance: [] };
}

// Commands that go to a database function (RPC). Their args are the RPC args without "p_".
export const RPC_ARGS = {
  toggle_task: ['id', 'template', 'date', 'done'],
  report_breakdown: ['id', 'machine', 'problem_key', 'problem', 'part_needed', 'photo_path', 'date'],
  move_stock: ['id', 'part', 'kind', 'qty', 'machine', 'to', 'breakdown', 'note', 'date'],
  resolve_breakdown: ['id', 'fixed_by', 'fix_note', 'parts', 'date'],
  set_machine_status: ['machine', 'status'],
  amc_done: ['id', 'machine', 'date', 'cost', 'note', 'next_due'],
  mark_attendance: ['id', 'staff', 'date', 'status', 'in', 'out', 'ot', 'note'],
  clear_attendance: ['staff', 'date'],
  set_my_lang: ['lang'],
  set_machine_workers: ['machine', 'staff'],
  prepare_login: ['staff', 'username', 'email'],
  admin_set_password: ['staff', 'password'],
  remove_login: ['staff'],
};
export const RPC = Object.keys(RPC_ARGS);
// Commands that write a table row directly (allowed by row-level security).
export const TABLE = { save_settings: 'settings', save_staff: 'staff', save_machine: 'machines', save_part: 'parts',
  save_template: 'task_templates' };

function moveStock(s, me, a, today) {
  if (find(s.part_moves, a.id)) return find(s.parts, a.part).stock;
  let delta;
  const qty = Number(a.qty);
  if (a.kind === 'issue') {
    if (!isMgr(me) && !(a.breakdown && worksOn(s, me, a.machine))) fail('not_allowed');
    if (!(qty >= 1)) fail('bad_qty');
    delta = -qty;
  } else if (a.kind === 'receive') {
    if (!isMgr(me)) fail('not_allowed');
    if (!(qty >= 1)) fail('bad_qty');
    delta = qty;
  } else if (a.kind === 'adjust') {
    if (!isMgr(me)) fail('not_allowed');
    if (!qty) fail('bad_qty');
    delta = qty;
  } else fail('bad_kind');
  const p = find(s.parts, a.part);
  if (!p) fail('not_found');
  if (p.stock + delta < 0) fail('not_enough_stock');
  p.stock += delta;
  s.part_moves.push({ id: a.id, part_id: a.part, kind: a.kind, qty, unit_cost: p.cost, machine_id: a.machine || null,
    issued_to: a.to || null, breakdown_id: a.breakdown || null, by_staff: me.id, move_date: a.date || today,
    note: a.note || '', created_at: now().toISOString() });
  return p.stock;
}

const handlers = {
  toggle_task(s, me, a) {
    const t = find(s.task_templates, a.template);
    if (!t) fail('not_found');
    if (!isMgr(me) && t.staff_id !== me.id) fail('not_allowed');
    const i = s.task_logs.findIndex((l) => l.template_id === a.template && l.log_date === a.date);
    if (a.done) {
      if (i < 0) s.task_logs.push({ id: a.id || uuid(), template_id: a.template, log_date: a.date, done_by: me.id,
        done_at: now().toISOString(), note: '' });
    } else if (i >= 0) s.task_logs.splice(i, 1);
  },
  report_breakdown(s, me, a, today) {
    if (!isMgr(me) && !worksOn(s, me, a.machine)) fail('not_allowed');
    if (find(s.breakdowns, a.id)) return;
    const m = find(s.machines, a.machine);
    if (!m) fail('not_found');
    s.breakdowns.push({ id: a.id, machine_id: a.machine, reported_at: now().toISOString(), report_date: a.date || today,
      problem_key: a.problem_key || null, problem: a.problem || '', part_needed_id: a.part_needed || null,
      photo_path: a.photo_path || null, status: 'ongoing', reported_by: me.id, fixed_by: null, resolved_at: null,
      fix_note: '', downtime_hours: null });
    m.status = 'down';
  },
  move_stock(s, me, a, today) { return moveStock(s, me, a, today); },
  resolve_breakdown(s, me, a, today) {
    const b = find(s.breakdowns, a.id);
    if (!b) fail('not_found');
    if (!isMgr(me) && !worksOn(s, me, b.machine_id)) fail('not_allowed');
    if (b.status === 'resolved') return;
    for (const x of a.parts || []) {
      moveStock(s, me, { id: x.move_id, part: x.part_id, kind: 'issue', qty: x.qty, machine: b.machine_id,
        to: a.fixed_by || me.id, breakdown: b.id, note: '', date: a.date || today }, today);
    }
    const t = now().toISOString();
    Object.assign(b, { status: 'resolved', fixed_by: a.fixed_by || me.id, fix_note: a.fix_note || '', resolved_at: t,
      downtime_hours: hoursBetween(b.reported_at, t) });
    if (!s.breakdowns.some((x) => x.machine_id === b.machine_id && x.status === 'ongoing')) {
      const m = find(s.machines, b.machine_id); if (m) m.status = 'running';
    }
  },
  set_machine_status(s, me, a) {
    if (!isMgr(me)) fail('not_allowed');
    const m = find(s.machines, a.machine); if (m) m.status = a.status;
  },
  amc_done(s, me, a) {
    if (!isMgr(me)) fail('not_allowed');
    if (find(s.amc_logs, a.id)) return;
    const m = find(s.machines, a.machine);
    if (!m) fail('not_found');
    s.amc_logs.push({ id: a.id, machine_id: m.id, done_date: a.date, agency: m.amc_agency, cost: Number(a.cost) || 0,
      note: a.note || '', by_staff: me.id, created_at: now().toISOString() });
    m.amc_last = a.date;
    m.amc_due = a.next_due || addYears(a.date, 1);
    if (m.status === 'due') m.status = 'running';
  },
  mark_attendance(s, me, a) {
    const mgr = isMgr(me);
    if (!mgr && (a.staff !== me.id || a.date !== todayIST() || a.status !== 'P')) fail('not_allowed');
    if (['P', 'A', 'H', 'L'].indexOf(a.status) < 0) fail('bad_status');
    const r = s.attendance.find((x) => x.staff_id === a.staff && x.att_date === a.date);
    if (!r) {
      s.attendance.push({ id: a.id || uuid(), staff_id: a.staff, att_date: a.date, status: a.status, in_time: a.in || null,
        out_time: a.out || null, ot_hours: mgr ? Number(a.ot) || 0 : 0, marked_by: me.id, note: mgr ? a.note || '' : '',
        updated_at: now().toISOString() });
      return;
    }
    r.status = a.status;
    if (mgr) {
      r.in_time = a.in || r.in_time; r.out_time = a.out || r.out_time;
      r.ot_hours = Number(a.ot) || 0; r.note = a.note || '';
    } else {
      r.in_time = r.in_time || a.in || null; r.out_time = r.out_time || a.out || null;
    }
    r.marked_by = me.id; r.updated_at = now().toISOString();
  },
  clear_attendance(s, me, a) {
    if (!isMgr(me)) fail('not_allowed');
    s.attendance = s.attendance.filter((x) => !(x.staff_id === a.staff && x.att_date === a.date));
  },
  set_my_lang(s, me, a) {
    if (['en', 'hi', 'gu'].indexOf(a.lang) < 0) fail('bad_lang');
    const x = find(s.staff, me.id); if (x) x.lang = a.lang;
  },
  set_machine_workers(s, me, a) {
    if (!isMgr(me)) fail('not_allowed');
    s.machine_workers = s.machine_workers.filter((x) => x.machine_id !== a.machine)
      .concat((a.staff || []).map((id) => ({ machine_id: a.machine, staff_id: id })));
  },
  prepare_login(s, me, a) {
    if (!isPartner(me)) fail('not_allowed');
    const email = String(a.email).toLowerCase();
    if (s.staff.some((x) => x.login_email === email && x.id !== a.staff)) fail('username_taken');
    const x = find(s.staff, a.staff); if (!x) fail('not_found');
    x.username = a.username; x.login_email = email;
  },
  admin_set_password(s, me, a) {
    if (!isPartner(me)) fail('not_allowed');
    if (String(a.password || '').length < 6) fail('short_password');
    const x = find(s.staff, a.staff); if (!x || !x.login_email) fail('no_login');
    x.demo_pin = a.password; // demo mode only; the real server stores a hash in auth.users
  },
  remove_login(s, me, a) {
    if (!isPartner(me) || a.staff === me.id) fail('not_allowed');
    const x = find(s.staff, a.staff); if (x) { x.user_id = null; x.login_email = null; x.username = null; }
  },
  // ---- direct row saves ----
  save_settings(s, me, a) {
    if (!isPartner(me)) fail('not_allowed');
    Object.assign(s.settings, a.row, { id: 1 });
  },
  save_staff(s, me, a) {
    if (!isPartner(me)) fail('not_allowed');
    const row = pick(a.row, ['id', 'name', 'role', 'lang', 'phone', 'color', 'daily_wage', 'active']);
    if (!row.name || !String(row.name).trim()) fail('name_required');
    upsert(s.staff, row, { lang: 'en', phone: '', color: '#8fd0c5', daily_wage: 0, active: true, role: 'worker',
      username: null, login_email: null, user_id: null, created_at: now().toISOString() });
  },
  save_machine(s, me, a) {
    if (!isMgr(me)) fail('not_allowed');
    const row = pick(a.row, ['id', 'code', 'type', 'name', 'no', 'status', 'location', 'amc_agency', 'amc_phone',
      'amc_last', 'amc_due', 'notes', 'active']);
    if (!row.code || !String(row.code).trim()) fail('code_required');
    if (s.machines.some((m) => m.code.toLowerCase() === String(row.code).toLowerCase() && m.id !== row.id)) fail('code_taken');
    upsert(s.machines, row, { type: 'typeOther', name: '', no: 1, status: 'running', location: '', amc_agency: '',
      amc_phone: '', amc_last: null, amc_due: null, notes: '', active: true, created_at: now().toISOString() });
  },
  save_part(s, me, a) {
    if (!isMgr(me)) fail('not_allowed');
    const exists = find(s.parts, a.row.id);
    // stock can be set only when the part is first added; after that it changes through move_stock
    const row = pick(a.row, exists ? ['id', 'name', 'rack', 'min_stock', 'cost', 'unit', 'active']
      : ['id', 'name', 'rack', 'stock', 'min_stock', 'cost', 'unit', 'active']);
    if (!row.name || !String(row.name).trim()) fail('name_required');
    if (!exists && Number(row.stock) < 0) fail('bad_qty');
    upsert(s.parts, row, { rack: '', stock: 0, min_stock: 0, cost: 0, unit: 'pc', active: true, created_at: now().toISOString() });
  },
  save_template(s, me, a) {
    if (!isMgr(me)) fail('not_allowed');
    const row = pick(a.row, ['id', 'machine_id', 'title_key', 'title', 'freq', 'weekday', 'monthday', 'staff_id', 'active']);
    upsert(s.task_templates, row, { title_key: null, title: '', freq: 'daily', weekday: null, monthday: null,
      staff_id: null, active: true, created_at: now().toISOString() });
  },
};

function pick(o, keys) { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; }
function upsert(list, row, defaults) {
  if (!row.id) row.id = uuid();
  const x = find(list, row.id);
  if (x) Object.assign(x, row); else list.push(Object.assign({}, defaults, row));
}

// Run one command on a copy of the state. Returns { state, result }. Throws AppError.
export function apply(state, me, cmd, args, opts) {
  if (!me) fail('not_member');
  const h = handlers[cmd];
  if (!h) fail('unknown_command');
  const s = (opts && opts.inPlace) ? state : clone(state);
  const result = h(s, me, args || {}, todayIST());
  return { state: s, result };
}

export function commandNames() { return Object.keys(handlers); }
export { dateIST };
