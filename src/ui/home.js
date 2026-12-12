// Home: what needs attention now, a few numbers, and quick actions. AMC is only a one-line alert here.
import { t, getLang } from '../i18n.js';
import { esc, money, fmtDateLong, fmtTime, timeIST, monthOf } from '../util.js';
import * as L from '../logic.js';
import { icon, empty } from './core.js';
import { machineLabel, probText, statusPill, thumb, taskTitle, d, crew } from './shared.js';

function alertRow(color, mark, text, action, extra) {
  return '<button class="alert ' + color + '" data-a="' + action + '"' + (extra || '') + '><span class="ic">' + mark + '</span><span class="grow">' +
    esc(text) + '</span>' + icon('chev') + '</button>';
}

function managerHome(ctx) {
  const s = ctx.s, today = ctx.today(), me = ctx.me;
  const mac = L.activeMachines(s);
  const down = mac.filter((m) => m.status === 'down').length;
  const tasks = L.tasksForDate(s, today), prog = L.taskProgress(tasks);
  const low = L.lowStock(s).length;
  const amc = L.amcDueSoon(s, today, 7).length;
  const people = crew(s), counts = L.attendanceCounts(s, today, people);
  const missed = L.missedTasks(s, today, 3).length;
  let h = '<div class="muted small">' + esc(t('goodMorning')) + ', ' + esc(me.name.split(' ')[0]) + ' · ' + esc(fmtDateLong(today, getLang())) + '</div>';
  h += '<h3>' + esc(t('needsAttention')) + '</h3>';
  let a = '';
  if (down) a += alertRow('red', '!', t('downAlert', { n: down }), 'goDown');
  if (prog.total - prog.done) a += alertRow('amber', prog.total - prog.done, t('tasksAlert', { n: prog.total - prog.done }), 'goTasks');
  if (low) a += alertRow('amber', low, t('lowAlert', { n: low }), 'goLow');
  if (amc) a += alertRow('blue', amc, t('amcAlert', { n: amc }), 'goAmc');
  if (counts.none) a += alertRow('blue', counts.none, t('attAlert', { n: counts.none }), 'goAtt');
  if (missed) a += alertRow('amber', missed, t('missedAlert', { n: missed }), 'goMissed');
  h += a || '<div class="alert ok"><span class="ic">✓</span><span class="grow">' + esc(t('nothingPending')) + '</span></div>';

  const running = mac.filter((m) => m.status === 'running').length;
  h += '<h3>' + esc(t('todayIs')) + '</h3><div class="kpis">' +
    '<button class="kpi" data-a="goMachines"><div class="n green">' + running + '<span class="muted small">/' + mac.length + '</span></div><div class="l">' + esc(t('running')) + '</div></button>' +
    '<button class="kpi" data-a="goDown"><div class="n' + (down ? ' red' : '') + '">' + down + '</div><div class="l">' + esc(t('down')) + '</div></button>' +
    '<button class="kpi" data-a="goAtt"><div class="n">' + counts.P + '<span class="muted small">/' + people.length + '</span></div><div class="l">' + esc(t('kpiPresent')) + '</div></button>' +
    '<button class="kpi wide" data-a="goTasks"><div style="flex:1"><div class="l">' + esc(t('kpiTasks')) + ' · ' + esc(t('progressLbl', { d: prog.done, t: prog.total })) +
    '</div><div class="bar"><i style="width:' + prog.pct + '%"></i></div></div><div class="n" style="margin-left:12px">' + prog.pct + '%</div></button>' +
    '<button class="kpi wide" data-a="goHistory"><div style="flex:1"><div class="n">' + esc(money(L.partsExpense(s, monthOf(today)))) + '</div><div class="l">' + esc(t('kpiParts')) + '</div></div>' + icon('chev') + '</button>' +
    '</div>';

  h += '<h3>' + esc(t('quickActions')) + '</h3><div class="actions">' +
    '<button class="act primary" data-a="reportBd">' + icon('alert') + esc(t('reportBreakdown')) + '</button>' +
    '<button class="act" data-a="issuePart">' + icon('part') + esc(t('issuePart')) + '</button>' +
    '<button class="act" data-a="goAtt">' + icon('att') + esc(t('markAttendance')) + '</button>' +
    '<button class="act" data-a="scan">' + icon('qr') + esc(t('scanQr')) + '</button></div>';

  const recent = L.visibleBreakdowns(s, me).slice(0, 3);
  h += '<div class="row"><h3 class="grow">' + esc(t('recentBreakdowns')) + '</h3><button class="btn sm ghost" data-a="goBd">' + esc(t('seeAll')) + '</button></div>';
  h += '<div class="list">' + (recent.length ? recent.map((b) => bdItem(s, b)).join('') : empty(t('noBreakdowns'))) + '</div>';
  return h;
}

export function bdItem(s, b) {
  const m = s.machines.find((x) => x.id === b.machine_id);
  return '<button class="item" data-a="bd" data-id="' + b.id + '">' + (m ? thumb(m) : '') + '<span class="grow"><span class="t ell" style="display:block">' +
    esc(machineLabel(m)) + '</span><span class="s ell" style="display:block">' + esc(probText(b)) + ' · ' + esc(d(b.report_date)) + '</span></span><span class="end">' +
    (b.status === 'ongoing' ? '<span class="pill red">' + esc(t('ongoing')) + '</span>' : '<span class="pill green">' + esc(t('resolved')) + '</span>') + '</span></button>';
}

export function myAttendanceCard(ctx) {
  const s = ctx.s, me = ctx.me, today = ctx.today();
  const a = L.attendanceOn(s, today)[me.id];
  let h = '<div class="card pad"><div class="row"><div class="grow"><div class="b">' + esc(t('attendance')) + '</div><div class="small muted">';
  if (!a) h += esc(t('notCheckedIn'));
  else {
    if (a.status !== 'P') h += esc(t({ A: 'absent', H: 'halfDay', L: 'leave' }[a.status] || 'present'));
    if (a.in_time) h += esc(t('checkedInAt', { t: fmtTime(a.in_time) }));
    if (a.out_time) h += ' · ' + esc(t('checkedOutAt', { t: fmtTime(a.out_time) }));
  }
  h += '</div></div>';
  if (!a || (a.status === 'P' && !a.in_time)) h += '<button class="btn" data-a="checkIn">' + esc(t('checkIn')) + '</button>';
  else if (a.status === 'P' && !a.out_time) h += '<button class="btn ghost" data-a="checkOut">' + esc(t('checkOut')) + '</button>';
  else h += '<span class="pill green">✓</span>';
  return h + '</div></div>';
}

function workerHome(ctx) {
  const s = ctx.s, today = ctx.today(), me = ctx.me;
  let h = '<div class="muted small">' + esc(t('goodMorning')) + ', ' + esc(me.name.split(' ')[0]) + ' · ' + esc(fmtDateLong(today, getLang())) + '</div><div style="height:10px"></div>';
  h += myAttendanceCard(ctx);
  h += '<div class="actions" style="margin-bottom:6px"><button class="act primary" data-a="reportBd">' + icon('alert') + esc(t('reportBreakdown')) +
    '</button><button class="act" data-a="scan">' + icon('qr') + esc(t('scanQr')) + '</button></div>';
  const ongoing = L.ongoingBreakdowns(s, me);
  if (ongoing.length) h += '<h3>' + esc(t('alerts')) + '</h3><div class="list">' + ongoing.map((b) => bdItem(s, b)).join('') + '</div>';
  const list = L.tasksForDate(s, today, { staffId: me.id }), prog = L.taskProgress(list);
  h += '<h3>' + esc(t('myTasksToday')) + ' · ' + esc(t('progressLbl', { d: prog.done, t: prog.total })) + '</h3>';
  h += '<div class="list">' + (list.length ? list.map((x) => taskRow(ctx, x, today)).join('') : empty(t('noTasks'))) + '</div>';
  if (list.length && prog.done === prog.total) h += '<div class="alert ok"><span class="ic">✓</span><span class="grow">' + esc(t('allDone')) + '</span></div>';
  const mine = L.myMachines(s, me);
  h += '<h3>' + esc(t('myMachines')) + '</h3><div class="list">' + mine.map((m) => '<button class="item" data-a="machine" data-id="' + m.id + '">' + thumb(m) +
    '<span class="grow"><span class="t">' + esc(machineLabel(m)) + '</span></span><span class="end">' + statusPill(m) + '</span></button>').join('') + '</div>';
  return h;
}

export function taskRow(ctx, x, date) {
  const s = ctx.s;
  const can = ctx.isMgr() || x.tpl.staff_id === ctx.me.id;
  const future = date > ctx.today();
  const who = x.tpl.staff_id ? s.staff.find((p) => p.id === x.tpl.staff_id) : null;
  return '<div class="task' + (x.done ? ' done' : '') + '"><button class="tick' + (x.done ? ' on' : '') + '" data-a="tick" data-id="' + x.tpl.id + '" data-date="' + date + '"' +
    (can && !future ? '' : ' disabled') + ' aria-label="' + esc(t('markDone')) + '">' + (x.done ? icon('check') : '') + '</button><div class="grow" style="min-width:0"><div class="t">' + esc(taskTitle(x.tpl)) +
    '</div><div class="s small muted ell">' + esc(machineLabel(x.machine)) + (who ? ' · ' + esc(who.name) : '') + '</div></div>' +
    (x.tpl.freq !== 'daily' ? '<span class="pill blue">' + esc(t(x.tpl.freq)) + '</span>' : '') + '</div>';
}

function view(ctx) { return ctx.isMgr() ? managerHome(ctx) : workerHome(ctx); }
view.init = function (ctx) {
  const ui = ctx.ui;
  ctx.on('goDown', () => { ui.mFilter = 'down'; ctx.go('machines', 'list'); });
  ctx.on('goMachines', () => { ui.mFilter = 'all'; ctx.go('machines', 'list'); });
  ctx.on('goTasks', () => { ui.taskDate = ctx.today(); ui.taskFilter = 'pending'; ctx.go('tasks'); });
  ctx.on('goMissed', () => {
    const m = L.missedTasks(ctx.s, ctx.today(), 3);
    ui.taskDate = m.length ? m[0].date : ctx.today(); ui.taskFilter = 'pending'; ctx.go('tasks');
  });
  ctx.on('goLow', () => { ui.lowOnly = true; ctx.go('store', 'parts'); });
  ctx.on('goHistory', () => ctx.go('store', 'history'));
  ctx.on('goAmc', () => ctx.go('machines', 'amc'));
  ctx.on('goBd', () => { ui.bdFilter = 'all'; ctx.go('machines', 'bd'); });
  ctx.on('goAtt', () => { ui.attDate = ctx.today(); ctx.go('staff', 'att'); });
  ctx.on('checkIn', () => ctx.run('mark_attendance', { staff: ctx.me.id, date: ctx.today(), status: 'P', in: timeIST() }, t('checkedInOk')));
  ctx.on('checkOut', () => ctx.run('mark_attendance', { staff: ctx.me.id, date: ctx.today(), status: 'P', out: timeIST() }, t('checkedOutOk')));
  ctx.on('tick', async (el) => {
    const id = el.getAttribute('data-id'), date = el.getAttribute('data-date');
    const done = ctx.s.task_logs.some((l) => l.template_id === id && l.log_date === date);
    await ctx.run('toggle_task', { template: id, date, done: !done }, done ? t('taskReopenedOk') : t('taskDoneOk'));
  });
};
export default view;
