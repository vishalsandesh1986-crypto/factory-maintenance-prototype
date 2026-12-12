// App shell: top bar, bottom tabs, screen switching and one place for all taps.
import { t, setLang, getLang } from '../i18n.js';
import { esc, todayIST, monthOf, initials } from '../util.js';
import { icon, toast, showError, closeSheet, refreshSheet, formData, sheetOpen } from './core.js';
import * as L from '../logic.js';
import homeView from './home.js';
import machinesView from './machines.js';
import tasksView from './tasks.js';
import storeView from './storeview.js';
import staffView from './staff.js';
import settingsView from './settings.js';

export function createApp(store, root) {
  const actions = {}, forms = {}, inputs = {};
  const ui = {
    tab: 'home', seg: { machines: 'list', store: 'parts', staff: 'att' }, mFilter: 'all', bdFilter: 'ongoing',
    taskFilter: 'pending', lowOnly: false, q: {}, taskDate: todayIST(), attDate: todayIST(), month: monthOf(todayIST()),
    theme: localStorage.getItem('fm_theme') || 'auto',
  };
  const ctx = {
    store, ui,
    get s() { return store.s.state; },
    get me() { return store.s.me; },
    today: () => todayIST(),
    isMgr: () => L.isManager(store.s.me),
    isPartner: () => L.isPartner(store.s.me),
    on(name, fn) { actions[name] = fn; },
    form(name, fn) { forms[name] = fn; },
    input(name, fn) { inputs[name] = fn; },
    render,
    go(tab, seg) { ui.tab = tab; if (seg) ui.seg[tab] = seg; closeSheet(); render(); window.scrollTo(0, 0); },
    // run a command; shows the error if the rules say no. Returns true when done.
    async run(cmd, args, okMsg) {
      try {
        await store.run(cmd, args);
        if (okMsg) toast(okMsg);
        return true;
      } catch (e) { showError(e); return false; }
    },
  };

  function tabsFor() {
    if (ctx.isMgr()) {
      return [['home', 'home', t('home')], ['machines', 'machine', t('machines')], ['tasks', 'tasks', t('tasks')],
        ['store', 'store', t('store')], ['staff', 'staff', t('staff')]];
    }
    return [['home', 'home', t('home')], ['tasks', 'tasks', t('tasks')], ['machines', 'machine', t('machines')],
      ['staff', 'att', t('attendance')]];
  }
  function badge(tab) {
    const s = ctx.s;
    if (tab === 'machines') { const n = L.ongoingBreakdowns(s, ctx.me).length; return n ? n : 0; }
    if (tab === 'tasks') {
      const list = L.tasksForDate(s, todayIST(), ctx.isMgr() ? null : { staffId: ctx.me.id });
      return list.filter((x) => !x.done).length;
    }
    if (tab === 'store' && ctx.isMgr()) return L.lowStock(s).length;
    return 0;
  }

  function topBar() {
    const st = store.s, n = store.pendingCount();
    let cls = '', label = t('synced');
    if (store.backend.mode === 'demo') label = t('demoMode');
    else if (!st.online) { cls = 'off'; label = t('offline'); }
    else if (n) { cls = 'busy'; label = t('pendingSync', { n }); }
    const s = ctx.s;
    return '<header class="top"><div class="brand"><b>' + esc(s.settings.factory_name || 'Factory') + '</b><small><span class="sync ' + cls +
      '"></span>' + esc(label) + '</small></div><button class="avatar" data-a="settings" aria-label="' + esc(t('settings')) +
      '" style="background:' + esc(ctx.me.color || '#8fd0c5') + '">' + esc(initials(ctx.me.name)) + '</button></header>';
  }

  function render() {
    if (!ctx.s || !ctx.me) return;
    setLang(ctx.me.lang || 'en');
    applyTheme();
    const tabs = tabsFor();
    if (!tabs.some((x) => x[0] === ui.tab)) ui.tab = 'home';
    const views = { home: homeView, machines: machinesView, tasks: tasksView, store: storeView, staff: staffView };
    const y = window.scrollY;
    let html = '<div class="shell">' + topBar();
    if (store.backend.mode === 'demo' && ui.tab === 'home') html += '<div class="banner">' + esc(t('demoNote')) + '</div>';
    html += '<main id="main">' + views[ui.tab](ctx) + '</main></div>';
    html += '<nav class="tabs"><div class="in">' + tabs.map((x) => {
      const n = badge(x[0]);
      return '<button data-a="tab" data-tab="' + x[0] + '" class="' + (ui.tab === x[0] ? 'on' : '') + '">' + icon(x[1]) + esc(x[2]) +
        (n ? '<span class="dot">' + n + '</span>' : '') + '</button>';
    }).join('') + '</div></nav>';
    root.innerHTML = html;
    window.scrollTo(0, y);
    for (const k in ui.q) { const el = root.querySelector('[data-filter="' + k + '"]'); if (el && ui.q[k]) { el.value = ui.q[k]; filterList(el); } }
    refreshSheet();
  }
  function applyTheme() {
    let th = ui.theme;
    if (th === 'auto') th = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', th);
  }
  function filterList(el) {
    const q = el.value.trim().toLowerCase();
    ui.q[el.getAttribute('data-filter')] = el.value;
    const list = document.getElementById(el.getAttribute('data-target'));
    if (!list) return;
    const items = list.querySelectorAll('[data-k]');
    for (let i = 0; i < items.length; i++) items[i].style.display = !q || items[i].getAttribute('data-k').indexOf(q) >= 0 ? '' : 'none';
  }

  ctx.on('tab', (el) => ctx.go(el.getAttribute('data-tab')));
  ctx.on('closeSheet', () => closeSheet());
  ctx.on('seg', (el) => { ui.seg[el.getAttribute('data-tab')] = el.getAttribute('data-v'); render(); });
  ctx.on('set', (el) => { ui[el.getAttribute('data-k')] = el.getAttribute('data-v'); render(); });

  homeView.init && homeView.init(ctx);
  machinesView.init(ctx); tasksView.init(ctx); storeView.init(ctx); staffView.init(ctx); settingsView.init(ctx);

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest ? ev.target.closest('[data-a]') : null;
    if (!el) return;
    const fn = actions[el.getAttribute('data-a')];
    if (!fn) return;
    ev.preventDefault();
    Promise.resolve(fn(el, ev)).catch(showError);
  });
  document.addEventListener('submit', (ev) => {
    const f = ev.target, name = f.getAttribute('data-f');
    if (!name || !forms[name]) return;
    ev.preventDefault();
    const btn = f.querySelector('button[type=submit]');
    if (btn) { if (btn.disabled) return; btn.disabled = true; }
    Promise.resolve(forms[name](formData(f), f)).catch(showError).then(() => { if (btn && document.body.contains(btn)) btn.disabled = false; });
  });
  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.getAttribute && el.getAttribute('data-filter')) filterList(el);
    const n = el.getAttribute && el.getAttribute('data-i');
    if (n && inputs[n]) inputs[n](el, ev);
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target, n = el.getAttribute && el.getAttribute('data-i');
    if (n && inputs[n]) inputs[n](el, ev);
  });

  store.subscribe(() => { if (store.s.me && store.s.state) render(); });
  store.onSyncError = (code) => showError({ code });

  function openFromHash() {
    const m = /^#\/m\/(.+)$/.exec(location.hash || '');
    if (!m || !ctx.s) return;
    const code = decodeURIComponent(m[1]);
    history.replaceState(null, '', location.pathname + location.search);
    const mac = ctx.s.machines.find((x) => x.code.toLowerCase() === code.toLowerCase() && x.active);
    if (mac) { ui.tab = 'machines'; render(); actions.machine({ getAttribute: () => mac.id }); }
    else toast(t('notFoundMachine'), { err: true });
  }
  window.addEventListener('hashchange', openFromHash);
  window.addEventListener('online', () => { store.s.online = true; store.flush(); });
  window.addEventListener('offline', () => { store.s.online = false; render(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && store.backend.mode === 'live') store.scheduleReload(); });

  return { render, openFromHash, ctx, sheetOpen, getLang };
}
