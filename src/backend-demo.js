// Demo backend: the whole "server" lives in this phone's localStorage and runs reducer.js.
import { apply, AppError } from './reducer.js';
import { buildSeed } from './seed.js';
import { todayIST, clone } from './util.js';

const KEY = 'fm_demo_state_v1', ME = 'fm_demo_me';

export function createDemoBackend(storage) {
  storage = storage || window.localStorage;
  let state = null;
  function save() { storage.setItem(KEY, JSON.stringify(state)); }
  function ensure() {
    if (state) return;
    try { state = JSON.parse(storage.getItem(KEY)); } catch (e) { state = null; }
    if (!state || !state.staff) { state = buildSeed(todayIST()); save(); }
  }
  return {
    mode: 'demo',
    async session() {
      ensure();
      const id = storage.getItem(ME);
      return state.staff.find((x) => x.id === id && x.active && x.login_email) || null;
    },
    demoUsers() { ensure(); return state.staff.filter((x) => x.active && x.login_email); },
    async pickDemoUser(id) { storage.setItem(ME, id); return this.session(); },
    async login(username, pin) {
      ensure();
      const u = state.staff.find((x) => x.active && x.username === username && x.login_email);
      if (!u || pin !== (u.demo_pin || '123456')) throw new AppError('login_failed');
      storage.setItem(ME, u.id); return u;
    },
    async logout() { storage.removeItem(ME); },
    async load() { ensure(); return clone(state); },
    async loadMonth() { return null; },
    async call(cmd, args) {
      ensure();
      const me = state.staff.find((x) => x.id === storage.getItem(ME));
      const a = Object.assign({}, args);
      if (cmd === 'report_breakdown' && a.photo_data) { a.photo_path = a.photo_data; delete a.photo_data; }
      const r = apply(state, me, cmd, a, { inPlace: true });
      save();
      return r.result;
    },
    async createLogin(staffId, username, pin) {
      ensure();
      const me = state.staff.find((x) => x.id === storage.getItem(ME));
      apply(state, me, 'prepare_login', { staff: staffId, username, email: username + '@demo' }, { inPlace: true });
      const x = state.staff.find((s) => s.id === staffId); x.user_id = 'demo-' + username; x.demo_pin = pin;
      save();
    },
    photoUrl(path) { return Promise.resolve(path || null); },
    subscribe() { return () => {}; },
    reset() { storage.removeItem(KEY); state = null; ensure(); },
  };
}
