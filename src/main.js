// Start-up: pick the backend (real Supabase, or demo on this phone), sign in, then show the app.
import { createStore } from './store.js';
import { createApp } from './ui/app.js';
import { showLogin } from './ui/login.js';
import { t } from './i18n.js';
import { esc } from './util.js';

const cfg = window.FM_CONFIG || {};
const root = document.getElementById('app');
let backend = null, store = null, app = null;

function showApp() {
  if (!app) app = createApp(store, root);
  app.render();
  app.openFromHash();
  if (backend.mode === 'live' && !showApp.sub) showApp.sub = backend.subscribe(() => store.scheduleReload());
}

async function boot() {
  try {
    // only the code that is needed is downloaded: the real server library, or the demo data
    backend = cfg.API
      ? (await import('./backend-cloudflare.js')).createCloudflareBackend(cfg)
      : cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY
        ? (await import('./backend-supabase.js')).createSupabaseBackend(cfg)
        : (await import('./backend-demo.js')).createDemoBackend();
    store = createStore(backend);
    window.__fm = { store, backend };
    const me = await store.start();
    if (me && store.s.state) return showApp();
  } catch (e) {
    root.innerHTML = '<div class="login"><h1>' + esc(t('appName')) + '</h1><p class="err">' + esc(t('startError')) + '</p><button class="btn" onclick="location.reload()">' + esc(t('retry')) + '</button></div>';
    if (window.console) console.error(e);
    return;
  }
  showLogin(root, store, async (me) => {
    await store.afterLogin(me);
    showApp();
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
boot();
