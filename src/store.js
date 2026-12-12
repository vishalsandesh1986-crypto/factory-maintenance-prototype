// App data store: shows changes on screen at once, keeps a queue of changes on the phone
// while there is no internet, and sends them to the server in order when it comes back.
import { apply, AppError, RPC_ARGS } from './reducer.js';
import { uuid, monthOf, todayIST } from './util.js';

const OUTBOX = 'fm_outbox_v1', CACHE = 'fm_cache_v1';
const NEEDS_ID = ['toggle_task', 'report_breakdown', 'move_stock', 'amc_done', 'mark_attendance'];

export function createStore(backend, storage) {
  storage = storage || window.localStorage;
  const listeners = [];
  const st = {
    backend, state: null, me: null, outbox: [], online: true, syncing: false, lastError: null, loadedMonths: {},
  };
  try { st.outbox = JSON.parse(storage.getItem(OUTBOX)) || []; } catch (e) { st.outbox = []; }

  function emit() { for (const f of listeners) f(st); }
  function saveOutbox() { storage.setItem(OUTBOX, JSON.stringify(st.outbox)); }
  function saveCache() {
    if (backend.mode !== 'live' || !st.me) return;
    try { storage.setItem(CACHE, JSON.stringify({ me: st.me.id, state: st.state })); } catch (e) { /* storage full: skip */ }
  }
  function readCache() {
    try { const c = JSON.parse(storage.getItem(CACHE)); return c && c.state ? c : null; } catch (e) { return null; }
  }
  function refreshMe() {
    if (!st.me || !st.state) return;
    const x = st.state.staff.find((s) => s.id === st.me.id);
    if (x) st.me = x;
  }
  // replay changes that the server has not confirmed yet on top of a fresh server copy
  function withPending(server) {
    let s = server;
    for (const it of st.outbox) {
      try { s = apply(s, st.me, it.cmd, it.args).state; } catch (e) { /* the server will report it */ }
    }
    return s;
  }

  let reloadTimer = null;
  const api = {
    get s() { return st; },
    backend,
    subscribe(f) { listeners.push(f); return () => listeners.splice(listeners.indexOf(f), 1); },
    async start() {
      let me = null;
      try { me = await backend.session(); }
      catch (e) {
        if (e && e.offline) {
          const c = readCache();
          if (c) { st.state = c.state; st.me = c.state.staff.find((x) => x.id === c.me) || null; st.online = false; emit(); return st.me; }
        }
        throw e;
      }
      if (!me) return null;
      st.me = me;
      await api.reload(true);
      return st.me;
    },
    async afterLogin(me) { st.me = me; await api.reload(true); return st.me; },
    async reload(first) {
      try {
        const server = await backend.load();
        st.online = true;
        st.state = withPending(server);
        st.loadedMonths = {};
        refreshMe(); saveCache(); emit();
        if (st.outbox.length) api.flush();
      } catch (e) {
        if (e && e.offline) {
          st.online = false;
          if (first && !st.state) { const c = readCache(); if (c) st.state = c.state; }
          emit();
          return;
        }
        throw e;
      }
    },
    scheduleReload() { clearTimeout(reloadTimer); reloadTimer = setTimeout(() => api.reload().catch(() => {}), 700); },
    async run(cmd, args) {
      args = Object.assign({}, args || {});
      if (NEEDS_ID.indexOf(cmd) >= 0 && !args.id) args.id = uuid();
      if (cmd === 'resolve_breakdown') args.parts = (args.parts || []).map((p) => Object.assign({ move_id: uuid() }, p));
      if (args.row) {
        args.row = Object.assign({}, args.row);
        const table = { save_staff: 'staff', save_machine: 'machines', save_part: 'parts', save_template: 'task_templates' }[cmd];
        if (table) {
          args.isNew = !args.row.id || !st.state[table].some((x) => x.id === args.row.id);
          if (!args.row.id) args.row.id = uuid();
        }
      }
      const local = Object.assign({}, args);
      if (local.photo_data) { local.photo_path = local.photo_data; delete local.photo_data; }
      const r = apply(st.state, st.me, cmd, local); // throws AppError -> caller shows message, nothing queued
      st.state = r.state; refreshMe();
      if (backend.mode === 'demo') {
        await backend.call(cmd, args);
        emit();
        return r.result;
      }
      st.outbox.push({ cmd, args, at: Date.now() });
      saveOutbox(); saveCache(); emit();
      api.flush();
      return r.result;
    },
    async flush() {
      if (st.syncing || backend.mode === 'demo') return;
      st.syncing = true; emit();
      let failed = false;
      try {
        while (st.outbox.length) {
          const it = st.outbox[0];
          try {
            await backend.call(it.cmd, it.args);
          } catch (e) {
            if (e && e.offline) { st.online = false; break; }
            st.lastError = e && e.code ? e.code : 'server_error';
            failed = true;
          }
          st.outbox.shift(); saveOutbox();
          st.online = true;
        }
      } finally {
        st.syncing = false;
      }
      emit();
      if (!st.outbox.length) await api.reload().catch(() => {});
      if (failed && api.onSyncError) api.onSyncError(st.lastError);
    },
    // older months for reports / attendance (live mode loads ~3 months at start)
    async ensureMonth(ym) {
      if (backend.mode !== 'live' || st.loadedMonths[ym]) return;
      const r = await backend.loadMonth(ym);
      if (!r) return;
      for (const k of ['task_logs', 'attendance']) {
        const ids = {}; for (const x of st.state[k]) ids[x.id] = 1;
        for (const x of r[k]) if (!ids[x.id]) st.state[k].push(x);
      }
      st.loadedMonths[ym] = 1; emit();
    },
    async logout() {
      await backend.logout();
      st.me = null; st.state = null; st.outbox = []; saveOutbox();
      try { storage.removeItem(CACHE); } catch (e) { /* ignore */ }
      emit();
    },
    // logins are made on the server straight away (needs internet), then the data is reloaded
    async createLogin(staffId, username, pin) {
      await backend.createLogin(staffId, username, pin);
      await api.reload();
    },
    pendingCount() { return st.outbox.length; },
    errorCode(e) { return e instanceof AppError || (e && e.code) ? e.code : 'server_error'; },
    monthOfToday() { return monthOf(todayIST()); },
  };
  return api;
}
export { RPC_ARGS };
