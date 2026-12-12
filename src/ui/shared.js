// Labels and small pieces used by several screens.
import { t } from '../i18n.js';
import { esc, initials, daysBetween, fmtDate } from '../util.js';
import { machineSvg } from '../art.js';
import { pill } from './core.js';
import { getLang } from '../i18n.js';

export function machineLabel(m) {
  if (!m) return '—';
  return (m.name ? m.name : t(m.type) + ' ' + m.no) + ' · ' + m.code;
}
export function machineShort(m) { return m ? (m.name || t(m.type) + ' ' + m.no) : '—'; }
export function staffName(s, id) { const x = s.staff.find((p) => p.id === id); return x ? x.name : '—'; }
export function partName(s, id) { const x = s.parts.find((p) => p.id === id); return x ? x.name : '—'; }
export function statusPill(m) {
  if (m.status === 'running') return pill(t('running'), 'green');
  if (m.status === 'down') return pill(t('down'), 'red');
  return pill(t('due'), 'amber');
}
export function avatar(p, size) {
  const z = size || 38;
  return '<span class="avatar" style="width:' + z + 'px;height:' + z + 'px;background:' + esc(p.color || '#8fd0c5') + '">' + esc(initials(p.name)) + '</span>';
}
export function thumb(m) { return '<span class="thumb">' + machineSvg(m.type) + '</span>'; }
export function probText(b) {
  const k = b.problem_key ? t(b.problem_key) : '';
  if (k && b.problem) return k + ' — ' + b.problem;
  return k || b.problem || t('reasonNotKnown');
}
export function taskTitle(tpl) { return tpl.title_key ? t(tpl.title_key) : (tpl.title || '—'); }
export function freqText(tpl) { return t(tpl.freq === 'monthly' ? 'monthly' : tpl.freq); }
export function amcBadge(m, today) {
  if (!m.amc_due) return pill(t('noAmc'), 'gray');
  const n = daysBetween(today, m.amc_due);
  if (n < 0) return pill(t('overdueDays', { n: -n }), 'red');
  if (n === 0) return pill(t('dueToday'), 'red');
  if (n <= 30) return pill(t('inDays', { n }), 'amber');
  return pill(t('inDays', { n }), 'green');
}
export function d(s) { return s ? fmtDate(s, getLang()) : '—'; }
export function statusOfAtt(a) {
  if (!a) return t('notMarked');
  return t({ P: 'present', A: 'absent', H: 'halfDay', L: 'leave' }[a.status]);
}
export function attLetter(st) { return t('short' + st); }
export function crew(s) {
  // people whose attendance is tracked: everyone active except partners (owners)
  return s.staff.filter((x) => x.active && x.role !== 'partner').sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'store' ? -1 : 1));
}
export function waLink(text) { return 'https://wa.me/?text=' + encodeURIComponent(text); }
