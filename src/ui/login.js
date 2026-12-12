// Sign-in screen. Live: username + 6-digit PIN (and a one-time owner setup).
// Demo: pick a sample person to see the app as them.
import { t, setLang, getLang, LANGS, roleLabel } from '../i18n.js';
import { esc } from '../util.js';
import { errText } from './core.js';
import { avatar } from './shared.js';

export function showLogin(root, store, onDone) {
  const backend = store.backend, demo = backend.mode === 'demo';
  let mode = 'login', err = '', busy = false, setupOpen = true;
  try { const l = localStorage.getItem('fm_login_lang'); if (l) setLang(l); } catch (e) { /* ignore */ }

  function langRow() {
    return '<div class="seg small">' + LANGS.map((l) => '<button type="button" data-l="' + l.code + '" class="' + (getLang() === l.code ? 'on' : '') + '">' + esc(l.label) + '</button>').join('') + '</div>';
  }
  function draw() {
    let h = '<div class="login"><div class="logo">⚙</div><h1>' + esc(t('appName')) + '</h1><p class="muted">' + esc(t('loginSub')) + '</p>';
    if (demo) {
      h += '<div class="banner">' + esc(t('demoLoginNote')) + '</div><div class="list">' + backend.demoUsers().map((u) => '<button class="item" data-u="' + u.id + '">' + avatar(u, 36) +
        '<span class="grow" style="margin-left:10px"><span class="t" style="display:block">' + esc(u.name) + '</span><span class="s small">' + esc(roleLabel(u.role)) + '</span></span><span class="end">›</span></button>').join('') + '</div>';
    } else if (mode === 'login') {
      h += '<form id="lf" class="card pad"><label class="f"><span>' + esc(t('username')) + '</span><input class="i" name="u" autocapitalize="none" autocorrect="off" autocomplete="username" required></label>' +
        '<label class="f"><span>' + esc(t('pin6')) + '</span><input class="i" name="p" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password" required></label>' +
        (err ? '<p class="err">' + esc(err) + '</p>' : '') + '<button class="btn block" type="submit"' + (busy ? ' disabled' : '') + '>' + esc(busy ? t('pleaseWait') : t('signIn')) + '</button></form>' +
        '<p class="small muted c">' + esc(t('forgotPin')) + '</p>' + (setupOpen ? '<button class="btn ghost block" type="button" id="toOwner">' + esc(t('ownerSetup')) + '</button>' : '');
    } else {
      h += '<form id="of" class="card pad"><p class="small muted">' + esc(t('ownerSetupHint')) + '</p><label class="f"><span>' + esc(t('name')) + '</span><input class="i" name="n" required></label>' +
        '<label class="f"><span>' + esc(t('factoryName')) + '</span><input class="i" name="fn"></label>' +
        '<label class="f"><span>' + esc(t('username')) + '</span><input class="i" name="u" autocapitalize="none" autocorrect="off" required></label>' +
        '<label class="f"><span>' + esc(t('pin6')) + '</span><input class="i" name="p" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label>' +
        (err ? '<p class="err">' + esc(err) + '</p>' : '') + '<button class="btn block" type="submit"' + (busy ? ' disabled' : '') + '>' + esc(t('createOwner')) + '</button></form>' +
        '<button class="btn ghost block" type="button" id="toLogin">' + esc(t('backToLogin')) + '</button>';
    }
    h += '<div class="mt">' + langRow() + '</div></div>';
    root.innerHTML = h;
    wire();
  }
  async function go(fn) {
    busy = true; err = ''; draw();
    try { const me = await fn(); busy = false; onDone(me); }
    catch (e) { busy = false; err = e && e.offline ? t('offlineLogin') : errText(e && e.code); draw(); }
  }
  function wire() {
    root.querySelectorAll('[data-l]').forEach((b) => { b.onclick = () => { setLang(b.getAttribute('data-l')); try { localStorage.setItem('fm_login_lang', getLang()); } catch (e) { /* ignore */ } draw(); }; });
    root.querySelectorAll('[data-u]').forEach((b) => { b.onclick = () => go(() => backend.pickDemoUser(b.getAttribute('data-u'))); });
    const lf = root.querySelector('#lf');
    if (lf) lf.onsubmit = (e) => { e.preventDefault(); go(() => backend.login(lf.u.value.trim().toLowerCase(), lf.p.value.trim())); };
    const of = root.querySelector('#of');
    if (of) of.onsubmit = (e) => {
      e.preventDefault();
      const u = of.u.value.trim().toLowerCase();
      if (!/^[a-z0-9]{3,20}$/.test(u)) { err = t('errUsername'); draw(); return; }
      go(() => backend.signupOwner(u, of.p.value.trim(), of.n.value.trim(), { factory: of.fn.value.trim(), lang: getLang() }));
    };
    const a = root.querySelector('#toOwner'); if (a) a.onclick = () => { mode = 'owner'; err = ''; draw(); };
    const b = root.querySelector('#toLogin'); if (b) b.onclick = () => { mode = 'login'; err = ''; draw(); };
  }
  draw();
  // Cloudflare: ask the server whether the owner login is still to be made
  if (!demo && backend.status) {
    backend.status().then((st) => {
      const was = mode + setupOpen;
      setupOpen = !!st.needs_setup;
      if (st.needs_setup && mode === 'login') mode = 'owner';
      if (!st.needs_setup && mode === 'owner') mode = 'login';
      if (!busy && was !== mode + setupOpen) draw();      // redraw only when something changed, so typed text stays
    }).catch((e) => { if (e && e.code === 'no_db') { err = errText('no_db'); if (!busy) draw(); } });
  }
}
