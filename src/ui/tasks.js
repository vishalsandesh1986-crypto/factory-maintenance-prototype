// Tasks tab: one day at a time, pending first. Workers see only their own jobs.
import { t, getLang } from '../i18n.js';
import { esc, addDays, fmtDateLong } from '../util.js';
import * as L from '../logic.js';
import { empty } from './core.js';
import { taskRow } from './home.js';

export function dateBar(action, date, today) {
  const lbl = date === today ? t('today') : date === addDays(today, -1) ? t('yesterday') : fmtDateLong(date, getLang());
  return '<div class="datebar"><button class="btn ghost sm" data-a="' + action + '" data-v="-1" aria-label="' + esc(t('prevDay')) + '">‹</button>' +
    '<label class="grow c"><b>' + esc(lbl) + '</b><input type="date" class="hidden-date" data-i="' + action + 'Pick" value="' + date + '" max="' + today + '"></label>' +
    '<button class="btn ghost sm" data-a="' + action + '" data-v="1"' + (date >= today ? ' disabled' : '') + ' aria-label="' + esc(t('nextDay')) + '">›</button></div>';
}

function view(ctx) {
  const s = ctx.s, ui = ctx.ui, today = ctx.today(), date = ui.taskDate;
  const all = L.tasksForDate(s, date, ctx.isMgr() ? null : { staffId: ctx.me.id });
  const prog = L.taskProgress(all);
  let list = all;
  if (ui.taskFilter === 'pending') list = all.filter((x) => !x.done);
  else if (ui.taskFilter === 'done') list = all.filter((x) => x.done);
  let h = dateBar('taskDay', date, today);
  h += '<div class="card pad"><div class="row"><div class="grow b">' + esc(t('progressLbl', { d: prog.done, t: prog.total })) + '</div><div class="b">' + prog.pct + '%</div></div>' +
    '<div class="bar"><i style="width:' + prog.pct + '%"></i></div></div>';
  h += '<div class="chips">' + [['pending', t('pending') + ' ' + (prog.total - prog.done)], ['done', t('doneLbl') + ' ' + prog.done], ['all', t('all')]].map((x) =>
    '<button class="chip' + (ui.taskFilter === x[0] ? ' on' : '') + '" data-a="set" data-k="taskFilter" data-v="' + x[0] + '">' + esc(x[1]) + '</button>').join('') + '</div>';
  if (ctx.isMgr() && all.length > 6) h += '<input class="i search" type="search" placeholder="' + esc(t('searchTasks')) + '" data-filter="tasks" data-target="tlist">';
  h += '<div class="list" id="tlist">' + (list.length ? list.map((x) => {
    const row = taskRow(ctx, x, date);
    const k = (x.machine.code + ' ' + (x.machine.name || '') + ' ' + t(x.machine.type)).toLowerCase();
    return row.replace('<div class="task', '<div data-k="' + esc(k) + '" class="task');
  }).join('') : empty(ui.taskFilter === 'pending' && all.length ? t('allDone') : t('noTasksDay'))) + '</div>';
  if (ctx.isMgr()) h += '<p class="small muted c">' + esc(t('tasksHint')) + '</p>';
  return h;
}

view.init = function (ctx) {
  ctx.on('taskDay', (el) => {
    const n = +el.getAttribute('data-v');
    const d = addDays(ctx.ui.taskDate, n);
    if (d > ctx.today()) return;
    ctx.ui.taskDate = d; ctx.render();
  });
  ctx.input('taskDayPick', (el) => { if (el.value && el.value <= ctx.today()) { ctx.ui.taskDate = el.value; ctx.render(); } });
};
export default view;
