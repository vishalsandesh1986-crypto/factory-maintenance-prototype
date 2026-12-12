// Small helpers shared by the whole app. All dates are India time (Asia/Kolkata).

let fixedNow = null; // tests can freeze the clock
export function setNow(d) { fixedNow = d ? new Date(d) : null; }
export function now() { return fixedNow ? new Date(fixedNow.getTime()) : new Date(); }

const pad = (n) => (n < 10 ? '0' : '') + n;

// IST = UTC+05:30, no daylight saving. Done by hand so it works on old phones too.
function istParts(d) {
  const x = new Date(d.getTime() + 330 * 60000);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), hh: x.getUTCHours(), mm: x.getUTCMinutes() };
}
export function todayIST() { const p = istParts(now()); return p.y + '-' + pad(p.m) + '-' + pad(p.d); }
export function timeIST(d) { const p = istParts(d ? new Date(d) : now()); return pad(p.hh) + ':' + pad(p.mm); }
export function dateIST(iso) { const p = istParts(new Date(iso)); return p.y + '-' + pad(p.m) + '-' + pad(p.d); }

export function parseYmd(s) { const a = s.split('-'); return new Date(Date.UTC(+a[0], +a[1] - 1, +a[2])); }
export function ymd(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
export function addDays(s, n) { const d = parseYmd(s); d.setUTCDate(d.getUTCDate() + n); return ymd(d); }
export function addYears(s, n) { const a = s.split('-'); let y = +a[0] + n, m = a[1], dd = a[2]; if (m === '02' && dd === '29') dd = '28'; return y + '-' + m + '-' + dd; }
export function daysBetween(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }
export function weekday(s) { return parseYmd(s).getUTCDay(); }
export function monthOf(s) { return s.slice(0, 7); }
export function monthStart(ym) { return ym + '-01'; }
export function monthEnd(ym) { const a = ym.split('-'); const d = new Date(Date.UTC(+a[0], +a[1], 0)); return ymd(d); }
export function daysInMonth(ym) { return +monthEnd(ym).slice(8, 10); }
export function prevMonth(ym) { const a = ym.split('-'); let y = +a[0], m = +a[1] - 1; if (m < 1) { m = 12; y--; } return y + '-' + pad(m); }
export function nextMonth(ym) { const a = ym.split('-'); let y = +a[0], m = +a[1] + 1; if (m > 12) { m = 1; y++; } return y + '-' + pad(m); }
export function hoursBetween(isoA, isoB) { return Math.round((new Date(isoB) - new Date(isoA)) / 360000) / 10; }

export function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = Array.prototype.map.call(b, (x) => (x + 256).toString(16).slice(1)).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

export function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function money(n) {
  const v = Math.round(Number(n) || 0);
  const neg = v < 0; let s = String(Math.abs(v));
  // Indian grouping: 12,34,567
  if (s.length > 3) { const last = s.slice(-3); let rest = s.slice(0, -3); rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ','); s = rest + ',' + last; }
  return (neg ? '-₹' : '₹') + s;
}

const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hi: ['जन', 'फ़र', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुला', 'अग', 'सितं', 'अक्टू', 'नवं', 'दिसं'],
  gu: ['જાન્યુ', 'ફેબ્રુ', 'માર્ચ', 'એપ્રિ', 'મે', 'જૂન', 'જુલા', 'ઑગ', 'સપ્ટે', 'ઑક્ટો', 'નવે', 'ડિસે'],
};
const DAYS = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hi: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'],
  gu: ['રવિવાર', 'સોમવાર', 'મંગળવાર', 'બુધવાર', 'ગુરુવાર', 'શુક્રવાર', 'શનિવાર'],
};
const DAYS_SHORT = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  hi: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'],
  gu: ['રવિ', 'સોમ', 'મંગળ', 'બુધ', 'ગુરુ', 'શુક્ર', 'શનિ'],
};
export function dayName(i, lang, short) { return ((short ? DAYS_SHORT : DAYS)[lang] || DAYS.en)[i]; }
export function fmtDate(s, lang) {
  if (!s) return '';
  const a = String(s).slice(0, 10).split('-');
  return +a[2] + ' ' + (MONTHS[lang] || MONTHS.en)[+a[1] - 1] + ' ' + a[0];
}
export function fmtDateShort(s, lang) {
  if (!s) return '';
  const a = String(s).slice(0, 10).split('-');
  return +a[2] + ' ' + (MONTHS[lang] || MONTHS.en)[+a[1] - 1];
}
export function fmtDateLong(s, lang) { return dayName(weekday(s), lang) + ', ' + fmtDate(s, lang); }
export function fmtMonth(ym, lang) { const a = ym.split('-'); return (MONTHS[lang] || MONTHS.en)[+a[1] - 1] + ' ' + a[0]; }
export function fmtTime(t) {
  if (!t) return '';
  const a = String(t).split(':'); let h = +a[0]; const m = a[1];
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return h + ':' + m + ' ' + ap;
}

export function initials(name) {
  return String(name || '?').trim().split(/\s+/).map((s) => s[0]).slice(0, 2).join('').toUpperCase();
}

export function byKey(list, key) { const o = {}; for (const x of list) o[x[key || 'id']] = x; return o; }
export function sortBy(list, fn, desc) {
  return list.slice().sort((a, b) => { const x = fn(a), y = fn(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
}
export function clone(o) { return JSON.parse(JSON.stringify(o)); }
