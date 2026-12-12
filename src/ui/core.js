// Small UI helpers: icons, toast, bottom sheet, confirm, error text.
import { t } from '../i18n.js';
import { esc } from '../util.js';

const P = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>',
  machine: '<rect x="3" y="7" width="18" height="12" rx="2"/><circle cx="9" cy="13" r="3"/><path d="M15 11h3M15 15h3M7 7V4h4v3"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/>',
  store: '<path d="M3 8 12 3l9 5v11H3z"/><path d="M7 19v-7h10v7M7 15.5h10"/>',
  staff: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.4 3-5 6-5s5.4 1.6 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14c2.4.2 4 1.6 4.5 4.5"/>',
  att: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="m9 15 2 2 4-4"/>',
  alert: '<path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  part: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h3v3"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  wa: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.8z"/><path d="M9 9.5c.3 2.5 2.3 4.6 5 5l1.2-1.3-2-1-1 .8c-1-.4-1.8-1.2-2.2-2.2l.8-1-1-2z"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  sheet: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  chev: '<path d="m9 5 7 7-7 7"/>',
};
export function icon(name, cls) {
  return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || '') + '</svg>';
}

export function attr(o) {
  let s = '';
  for (const k in o) if (o[k] !== undefined && o[k] !== null && o[k] !== false) s += ' ' + k + '="' + esc(o[k] === true ? k : o[k]) + '"';
  return s;
}

let toastTimer = null;
export function toast(msg, opts) {
  opts = opts || {};
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.className = 'toast' + (opts.err ? ' err' : '');
  el.innerHTML = esc(msg) + (opts.action ? '<button type="button" id="toastAct">' + esc(opts.action) + '</button>' : '');
  el.style.display = 'block';
  if (opts.action) document.getElementById('toastAct').onclick = () => { el.style.display = 'none'; opts.onAction(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = 'none'; }, opts.ms || (opts.action ? 5000 : 2600));
}

export function errText(code) {
  const map = { not_allowed: 'errNotAllowed', not_member: 'errNotAllowed', not_enough_stock: 'notEnoughStock', bad_qty: 'errBadQty',
    not_found: 'errNotFound', code_taken: 'errCodeTaken', name_required: 'errNameRequired', code_required: 'errCodeRequired',
    short_password: 'errShortPin', username_taken: 'errUsernameTaken', login_failed: 'loginFailed', not_linked: 'notLinked',
    no_login: 'errNoLogin', bad_username: 'errUsername', offline: 'offline', locked: 'errLocked', setup_done: 'errSetupDone',
    no_db: 'errNoDb', busy: 'errBusy' };
  return t(map[code] || 'errGeneric');
}
export function showError(e) {
  const code = e && (e.code || (e.offline ? 'offline' : null));
  if (!code && typeof console !== 'undefined') console.error(e);
  toast(errText(code), { err: true });
}

// ---- bottom sheet ----
let sheetState = null;
export function openSheet(opts) {
  closeSheet(true);
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  const sh = document.createElement('div'); sh.className = 'sheet'; sh.setAttribute('role', 'dialog');
  document.body.appendChild(scrim); document.body.appendChild(sh);
  scrim.onclick = () => closeSheet();
  sheetState = { opts, scrim, sh };
  fillSheet();
  // next frame so the slide-in animation runs
  setTimeout(() => { scrim.classList.add('show'); sh.classList.add('show'); }, 10);
  document.body.style.overflow = 'hidden';
  return sh;
}
export function fillSheet() {
  if (!sheetState) return;
  const o = sheetState.opts;
  const top = sheetState.sh.scrollTop;
  sheetState.sh.innerHTML = '<div class="grab"></div><div class="head"><h2>' + esc(typeof o.title === 'function' ? o.title() : o.title) +
    '</h2><button class="x" type="button" data-a="closeSheet" aria-label="' + esc(t('close')) + '">✕</button></div>' + o.body();
  sheetState.sh.scrollTop = top;
  if (o.after) o.after(sheetState.sh);
}
export function refreshSheet() { if (sheetState && sheetState.opts.live) fillSheet(); }
export function sheetOpen() { return !!sheetState; }
export function sheetEl() { return sheetState ? sheetState.sh : null; }
export function closeSheet(now) {
  if (!sheetState) return;
  const s = sheetState; sheetState = null;
  if (s.opts.onClose) s.opts.onClose();
  document.body.style.overflow = '';
  if (now) { s.scrim.remove(); s.sh.remove(); return; }
  s.scrim.classList.remove('show'); s.sh.classList.remove('show');
  setTimeout(() => { s.scrim.remove(); s.sh.remove(); }, 230);
}

export function confirmBox(msg, okText, danger) {
  return new Promise((resolve) => {
    let done = false;
    openSheet({
      title: t('areYouSure'),
      body: () => '<p>' + esc(msg) + '</p><div class="btns"><button class="btn ghost" data-a="cfNo">' + esc(t('cancel')) +
        '</button><button class="btn ' + (danger ? 'red' : '') + '" data-a="cfYes">' + esc(okText || t('confirm')) + '</button></div>',
      after: (sh) => {
        sh.querySelector('[data-a=cfNo]').onclick = (e) => { e.stopPropagation(); done = true; closeSheet(); resolve(false); };
        sh.querySelector('[data-a=cfYes]').onclick = (e) => { e.stopPropagation(); done = true; closeSheet(); resolve(true); };
      },
      onClose: () => { if (!done) resolve(false); },
    });
  });
}

export function formData(form) {
  const o = {};
  const els = form.querySelectorAll('input,select,textarea');
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (!el.name) continue;
    if (el.type === 'checkbox') { if (!o[el.name]) o[el.name] = []; if (el.checked) o[el.name].push(el.value); }
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else o[el.name] = el.value;
  }
  return o;
}

export function pill(text, color) { return '<span class="pill ' + color + '">' + esc(text) + '</span>'; }
export function empty(text) { return '<div class="empty">' + esc(text) + '</div>'; }
export function options(list, selected, blank) {
  let s = blank !== undefined ? '<option value="">' + esc(blank) + '</option>' : '';
  for (const o of list) s += '<option value="' + esc(o.value) + '"' + (String(o.value) === String(selected) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
  return s;
}
