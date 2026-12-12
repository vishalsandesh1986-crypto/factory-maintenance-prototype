// Real backend: Supabase (free tier). Postgres + login + photo storage + live updates.
import { createClient } from '@supabase/supabase-js';
import { RPC_ARGS, AppError } from './reducer.js';
import { addDays, todayIST, uuid, monthStart, monthEnd } from './util.js';

const TABLES = ['staff', 'machines', 'machine_workers', 'task_templates', 'parts', 'breakdowns', 'part_moves', 'amc_logs'];
const KNOWN = ['not_allowed', 'not_member', 'not_found', 'not_enough_stock', 'bad_qty', 'bad_kind', 'bad_status', 'bad_lang',
  'username_taken', 'short_password', 'no_login'];

export class OfflineError extends Error { constructor() { super('offline'); this.offline = true; } }

function isNetwork(err) {
  const m = String((err && (err.message || err.error_description)) || err || '');
  return /Failed to fetch|NetworkError|Load failed|network|fetch failed|timeout/i.test(m) ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);
}
function toErr(error) {
  if (isNetwork(error)) return new OfflineError();
  const m = String(error.message || '');
  for (const k of KNOWN) if (m.indexOf(k) >= 0) return new AppError(k);
  if (/duplicate key.*code/i.test(m)) return new AppError('code_taken');
  const e = new AppError('server_error'); e.detail = m; return e;
}

export function createSupabaseBackend(cfg) {
  const opts = { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'fm-auth' } };
  const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, opts);
  const domain = cfg.LOGIN_DOMAIN || 'staff.pankajfactory.app';
  const emailOf = (u) => String(u).trim().toLowerCase() + '@' + domain;
  const urlCache = {};

  async function q(p) { const r = await p; if (r.error) throw toErr(r.error); return r.data; }
  async function all(table, filter) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      let req = sb.from(table).select('*').range(from, from + 999);
      if (filter) req = filter(req);
      const rows = await q(req);
      out.push.apply(out, rows);
      if (rows.length < 1000) break;
    }
    return out;
  }
  async function whoami() {
    const r = await sb.rpc('whoami');
    if (r.error) throw toErr(r.error);
    return r.data && r.data.id ? r.data : null;
  }

  return {
    mode: 'live',
    client: sb,
    async session() {
      const s = await sb.auth.getSession();
      if (!s.data || !s.data.session) return null;
      return whoami();
    },
    async login(username, pin) {
      const r = await sb.auth.signInWithPassword({ email: emailOf(username), password: pin });
      if (r.error) { if (isNetwork(r.error)) throw new OfflineError(); throw new AppError('login_failed'); }
      const me = await whoami();
      if (!me) { await sb.auth.signOut(); throw new AppError('not_linked'); }
      return me;
    },
    async signupOwner(username, pin, name) {
      const r = await sb.auth.signUp({ email: emailOf(username), password: pin, options: { data: { name } } });
      if (r.error) { if (isNetwork(r.error)) throw new OfflineError(); throw new AppError('signup_failed'); }
      if (!r.data.session) { const s = await sb.auth.signInWithPassword({ email: emailOf(username), password: pin }); if (s.error) throw new AppError('signup_failed'); }
      const me = await whoami();
      if (!me) { await sb.auth.signOut(); throw new AppError('not_linked'); }
      return me;
    },
    async logout() { await sb.auth.signOut(); },
    async load() {
      const today = todayIST();
      const res = await Promise.all([
        q(sb.from('settings').select('*').eq('id', 1).maybeSingle()),
        ...TABLES.map((t) => all(t)),
        all('task_logs', (r) => r.gte('log_date', addDays(today, -62))),
        all('attendance', (r) => r.gte('att_date', addDays(today, -95))),
      ]);
      const s = { settings: res[0] || { id: 1, factory_name: '' } };
      TABLES.forEach((t, i) => { s[t] = res[i + 1]; });
      s.task_logs = res[TABLES.length + 1];
      s.attendance = res[TABLES.length + 2];
      return s;
    },
    async loadMonth(ym) {
      const a = monthStart(ym), b = monthEnd(ym);
      const r = await Promise.all([
        all('task_logs', (x) => x.gte('log_date', a).lte('log_date', b)),
        all('attendance', (x) => x.gte('att_date', a).lte('att_date', b)),
      ]);
      return { task_logs: r[0], attendance: r[1] };
    },
    async call(cmd, args) {
      args = Object.assign({}, args);
      if (cmd === 'report_breakdown' && args.photo_data) {
        args.photo_path = await this.uploadPhoto(args.photo_data);
        delete args.photo_data;
      }
      if (RPC_ARGS[cmd]) {
        const p = {};
        for (const k of RPC_ARGS[cmd]) p['p_' + k] = args[k] === undefined || args[k] === '' ? null : args[k];
        const r = await sb.rpc(cmd, p);
        if (r.error) throw toErr(r.error);
        return r.data;
      }
      const row = Object.assign({}, args.row);
      if (cmd === 'save_settings') { delete row.id; return q(sb.from('settings').update(row).eq('id', 1)); }
      const table = { save_staff: 'staff', save_machine: 'machines', save_part: 'parts', save_template: 'task_templates' }[cmd];
      if (!table) throw new AppError('unknown_command');
      for (const k of ['created_at', 'username', 'login_email', 'user_id', 'demo_pin']) delete row[k];
      if (args.isNew) return q(sb.from(table).insert(row));
      const id = row.id; delete row.id;
      if (table === 'parts') delete row.stock;
      return q(sb.from(table).update(row).eq('id', id));
    },
    // Partner makes a login for a staff member: reserve the username, then sign it up
    // with a separate client so the partner stays signed in.
    async createLogin(staffId, username, pin) {
      const email = emailOf(username);
      let r = await sb.rpc('prepare_login', { p_staff: staffId, p_username: username, p_email: email });
      if (r.error) throw toErr(r.error);
      const tmp = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY,
        { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'fm-tmp-' + uuid() } });
      r = await tmp.auth.signUp({ email, password: pin });
      if (r.error) {
        if (isNetwork(r.error)) throw new OfflineError();
        // already exists (e.g. login removed and given again): set the new PIN instead
        const s = await sb.rpc('admin_set_password', { p_staff: staffId, p_password: pin });
        if (s.error) throw toErr(s.error);
      }
      await tmp.auth.signOut().catch(() => {});
    },
    async uploadPhoto(dataUrl) {
      const blob = await (await fetch(dataUrl)).blob();
      const path = todayIST() + '/' + uuid() + '.jpg';
      const r = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (r.error) throw toErr(r.error);
      return path;
    },
    async photoUrl(path) {
      if (!path) return null;
      if (path.indexOf('data:') === 0) return path;
      const c = urlCache[path];
      if (c && c.exp > Date.now()) return c.url;
      const r = await sb.storage.from('photos').createSignedUrl(path, 3600);
      if (r.error) return null;
      urlCache[path] = { url: r.data.signedUrl, exp: Date.now() + 50 * 60000 };
      return r.data.signedUrl;
    },
    subscribe(onChange) {
      const ch = sb.channel('factory-db').on('postgres_changes', { event: '*', schema: 'public' }, () => onChange()).subscribe();
      return () => { sb.removeChannel(ch); };
    },
  };
}
