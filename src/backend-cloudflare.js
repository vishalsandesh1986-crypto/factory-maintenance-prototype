// Real backend on Cloudflare (free plan): the app talks to /api on the same site.
// Data and logins live in Cloudflare D1. See server/api.js.
import { AppError } from './reducer.js';

export class OfflineError extends Error { constructor() { super('offline'); this.offline = true; } }
const TOKEN = 'fm_token';

export function createCloudflareBackend(cfg) {
  const base = (cfg.API || '/api').replace(/\/$/, '');
  let token = null;
  try { token = localStorage.getItem(TOKEN); } catch (e) { token = null; }
  const photoCache = {};
  function setToken(t) { token = t; try { if (t) localStorage.setItem(TOKEN, t); else localStorage.removeItem(TOKEN); } catch (e) { /* ignore */ } }

  async function api(path, body, raw) {
    let res;
    try {
      res = await fetch(base + '/' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, token ? { authorization: 'Bearer ' + token } : {}),
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
      });
    } catch (e) { throw new OfflineError(); }
    if (raw && res.ok) return res;
    let j = null;
    try { j = await res.json(); } catch (e) { j = null; }
    if (!res.ok) {
      if (res.status >= 502 && res.status <= 504 && !j) throw new OfflineError();
      const code = (j && j.error) || 'server_error';
      if (code === 'not_signed_in') setToken(null);
      throw new AppError(code);
    }
    return j;
  }

  return {
    mode: 'live',
    async status() { return api('status'); },
    async session() {
      if (!token) return null;
      try { return (await api('session')).me; } catch (e) { if (e.code === 'not_signed_in') return null; throw e; }
    },
    async login(username, pin) {
      const r = await api('login', { username, pin });
      setToken(r.token); return r.me;
    },
    async signupOwner(username, pin, name, extra) {
      const r = await api('setup', Object.assign({ username, pin, name }, extra || {}));
      setToken(r.token); return r.me;
    },
    async logout() { try { await api('logout', {}); } catch (e) { /* offline: forget the token anyway */ } setToken(null); },
    async load() { return (await api('load')).state; },
    async loadMonth(ym) { return api('month?ym=' + encodeURIComponent(ym)); },
    async call(cmd, args) { return (await api('call', { cmd, args })).result; },
    async createLogin(staffId, username, pin) { await api('create-login', { staff: staffId, username, pin }); },
    async photoUrl(path) {
      if (!path) return null;
      if (path.indexOf('data:') === 0) return path;
      if (photoCache[path]) return photoCache[path];
      const id = path.replace(/^d1\//, '');
      const res = await api('photo/' + id, undefined, true);
      const url = URL.createObjectURL(await res.blob());
      photoCache[path] = url; return url;
    },
    // no push from the server on the free plan: check a small version number every 25 s
    subscribe(onChange) {
      let last = null, stopped = false, timer = null;
      async function tick() {
        if (stopped) return;
        if (document.visibilityState === 'visible' && token) {
          try { const v = (await api('ver')).v; if (last !== null && v !== last) onChange(); last = v; } catch (e) { /* offline: try later */ }
        }
        timer = setTimeout(tick, 25000);
      }
      tick();
      return () => { stopped = true; clearTimeout(timer); };
    },
  };
}
