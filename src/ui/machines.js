// Machines tab: machine list, breakdowns and AMC (AMC lives here now, not on Home).
import { t, getLang } from '../i18n.js';
import { esc, money, monthOf, addYears, dayName, timeIST } from '../util.js';
import * as L from '../logic.js';
import { icon, openSheet, closeSheet, toast, empty, options, confirmBox, pill } from './core.js';
import { machineLabel, machineShort, staffName, partName, statusPill, thumb, probText, taskTitle, amcBadge, d, waLink, avatar } from './shared.js';
import { machineSvg } from '../art.js';
import { bdItem, taskRow } from './home.js';
import { shrinkPhoto, machineUrl, qrDataUrl, startScanner, codeFromScan } from '../io.js';

function seg(ctx, items) {
  const cur = ctx.ui.seg.machines;
  return '<div class="seg">' + items.map((x) => '<button data-a="seg" data-tab="machines" data-v="' + x[0] + '" class="' + (cur === x[0] ? 'on' : '') + '">' + esc(x[1]) + '</button>').join('') + '</div>';
}
function chips(key, cur, items) {
  return '<div class="chips">' + items.map((x) => '<button class="chip' + (cur === x[0] ? ' on' : '') + '" data-a="set" data-k="' + key + '" data-v="' + x[0] + '">' + esc(x[1]) + '</button>').join('') + '</div>';
}

function listView(ctx) {
  const s = ctx.s, ui = ctx.ui;
  let ms = ctx.isMgr() ? L.activeMachines(s) : L.myMachines(s, ctx.me);
  const counts = { all: ms.length, running: 0, down: 0, due: 0 };
  ms.forEach((m) => { counts[m.status]++; });
  if (ui.mFilter !== 'all') ms = ms.filter((m) => m.status === ui.mFilter);
  let h = '<input class="i search" type="search" placeholder="' + esc(t('searchMachines')) + '" data-filter="machines" data-target="mlist">';
  h += chips('mFilter', ui.mFilter, [['all', t('all') + ' ' + counts.all], ['running', t('running') + ' ' + counts.running],
    ['down', t('down') + ' ' + counts.down], ['due', t('due') + ' ' + counts.due]]);
  h += '<div class="list" id="mlist">' + (ms.length ? ms.map((m) => {
    const ws = L.machineWorkers(s, m.id).map((w) => w.name.split(' ')[0]).join(', ');
    return '<button class="item" data-a="machine" data-id="' + m.id + '" data-k="' + esc((machineLabel(m) + ' ' + ws + ' ' + m.location).toLowerCase()) + '">' + thumb(m) +
      '<span class="grow"><span class="t ell" style="display:block">' + esc(machineLabel(m)) + '</span><span class="s ell" style="display:block">' + esc(ws || '—') +
      (m.location ? ' · ' + esc(m.location) : '') + '</span></span><span class="end">' + statusPill(m) + '</span></button>';
  }).join('') : empty(t('noMachinesFilter'))) + '</div>';
  if (ctx.isMgr()) h += '<button class="btn ghost block" data-a="editMachine">+ ' + esc(t('addMachine')) + '</button>';
  return h;
}

function bdView(ctx) {
  const s = ctx.s, ui = ctx.ui;
  let list = L.visibleBreakdowns(s, ctx.me);
  const on = list.filter((b) => b.status === 'ongoing').length;
  if (ui.bdFilter === 'ongoing') list = list.filter((b) => b.status === 'ongoing');
  let h = '<button class="btn red block mb" data-a="reportBd">' + esc(t('reportBreakdown')) + '</button>';
  h += chips('bdFilter', ui.bdFilter, [['ongoing', t('ongoingOnly') + ' ' + on], ['all', t('all')]]);
  h += '<div class="list">' + (list.length ? list.slice(0, 200).map((b) => bdItem(s, b)).join('') : empty(t('noBreakdowns'))) + '</div>';
  return h;
}

function amcView(ctx) {
  const s = ctx.s, today = ctx.today();
  const ms = L.activeMachines(s).slice().sort((a, b) => (a.amc_due || '9999') < (b.amc_due || '9999') ? -1 : 1);
  let h = '<div class="list">' + ms.map((m) => '<button class="item" data-a="amc" data-id="' + m.id + '"><span class="grow"><span class="t ell" style="display:block">' +
    esc(machineLabel(m)) + '</span><span class="s ell" style="display:block">' + esc(m.amc_agency || t('noAmc')) + (m.amc_due ? ' · ' + esc(d(m.amc_due)) : '') +
    '</span></span><span class="end">' + amcBadge(m, today) + '</span></button>').join('') + '</div>';
  const ym = monthOf(today);
  h += '<div class="muted small" style="padding:0 4px">' + esc(t('amcPaid')) + ' · ' + esc(t('thisMonth')) + ': <b>' + esc(money(L.amcExpense(s, ym))) + '</b></div>';
  return h;
}

function view(ctx) {
  const cur = ctx.ui.seg.machines;
  if (ctx.isMgr()) {
    const h = seg(ctx, [['list', t('machines')], ['bd', t('breakdowns')], ['amc', t('amc')]]);
    return h + (cur === 'bd' ? bdView(ctx) : cur === 'amc' ? amcView(ctx) : listView(ctx));
  }
  if (cur === 'amc') ctx.ui.seg.machines = 'list';
  return seg(ctx, [['list', t('myMachines')], ['bd', t('breakdowns')]]) + (ctx.ui.seg.machines === 'bd' ? bdView(ctx) : listView(ctx));
}

// ---------------- machine detail ----------------
function machineSheet(ctx, id) {
  const s = ctx.s, m = s.machines.find((x) => x.id === id);
  if (!m) return empty(t('errNotFound'));
  const mgr = ctx.isMgr(), today = ctx.today(), ym = monthOf(today);
  const trouble = L.machineTrouble(s, ym)[m.id] || { count: 0, hours: 0 };
  let h = '<div class="hero">' + machineSvg(m.type) + '</div>';
  h += '<div class="row mb"><div class="grow">' + statusPill(m) + (m.location ? ' <span class="muted small">' + esc(m.location) + '</span>' : '') + '</div>';
  if (mgr) h += '<button class="btn sm ghost" data-a="editMachine" data-id="' + m.id + '">' + esc(t('edit')) + '</button>';
  h += '</div>';
  if (mgr) {
    h += '<div class="chips" style="margin-top:-4px">' + ['running', 'down', 'due'].map((st) => '<button class="chip' + (m.status === st ? ' on' : '') +
      '" data-a="setStatus" data-id="' + m.id + '" data-v="' + st + '">' + esc(t(st)) + '</button>').join('') + '</div>';
  }
  h += '<div class="facts">' +
    '<div class="fact"><div class="l">' + esc(t('breakdownsMonth')) + '</div><div class="v">' + trouble.count + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('downtimeMonth')) + '</div><div class="v">' + trouble.hours + ' ' + esc(t('hours')) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('partsCostMonth')) + '</div><div class="v">' + esc(money(L.partsExpense(s, ym, m.id))) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('amcDue')) + '</div><div class="v">' + esc(d(m.amc_due)) + '</div></div></div>';
  h += '<button class="btn red block" data-a="reportBd" data-id="' + m.id + '">' + esc(t('reportBreakdown')) + '</button>';

  const ws = L.machineWorkers(s, m.id);
  h += '<div class="row"><h3 class="grow">' + esc(t('assignedWorkers')) + '</h3>' + (mgr ? '<button class="btn sm ghost" data-a="editWorkers" data-id="' + m.id + '">' + esc(t('edit')) + '</button>' : '') + '</div>';
  h += '<div class="list">' + (ws.length ? ws.map((w) => '<div class="item">' + avatar(w, 30) + '<span class="grow" style="margin-left:10px">' + esc(w.name) + '</span></div>').join('') : empty('—')) + '</div>';

  const tasks = L.tasksForDate(s, today, { machineId: m.id });
  h += '<h3>' + esc(t('machineTasksToday')) + '</h3><div class="list">' + (tasks.length ? tasks.map((x) => taskRow(ctx, x, today)).join('') : empty(t('noTasksDay'))) + '</div>';

  if (mgr) {
    const tpls = s.task_templates.filter((x) => x.machine_id === m.id && x.active);
    h += '<div class="row"><h3 class="grow">' + esc(t('schedule')) + '</h3><button class="btn sm ghost" data-a="editTask" data-m="' + m.id + '">+ ' + esc(t('addTask')) + '</button></div>';
    h += '<div class="list">' + (tpls.length ? tpls.map((x) => '<button class="item" data-a="editTask" data-id="' + x.id + '" data-m="' + m.id + '"><span class="grow"><span class="t">' + esc(taskTitle(x)) +
      '</span><span class="s" style="display:block">' + esc(schedText(x)) + ' · ' + esc(x.staff_id ? staffName(s, x.staff_id) : t('unassigned')) + '</span></span>' + icon('chev') + '</button>').join('') : empty('—')) + '</div>';
  }

  const bds = L.visibleBreakdowns(s, ctx.me).filter((b) => b.machine_id === m.id);
  h += '<h3>' + esc(t('breakdownHistory')) + '</h3><div class="list">' + (bds.length ? bds.slice(0, 20).map((b) => bdItem(s, b)).join('') : empty(t('noBreakdownYet'))) + '</div>';
  const fits = s.part_moves.filter((x) => x.kind === 'issue' && x.machine_id === m.id).sort((a, b) => (a.move_date < b.move_date ? 1 : -1));
  h += '<h3>' + esc(t('fittingLog')) + '</h3><div class="list">' + (fits.length ? fits.slice(0, 20).map((x) => '<div class="item"><span class="grow"><span class="t">' + esc(partName(s, x.part_id)) + ' × ' + x.qty +
    '</span><span class="s" style="display:block">' + esc(d(x.move_date)) + ' · ' + esc(t('fittedBy')) + ': ' + esc(staffName(s, x.issued_to)) + '</span></span><span class="end b">' + esc(money(L.moveCost(x))) + '</span></div>').join('') : empty(t('noPartsYet'))) + '</div>';
  if (mgr) h += '<div class="btns"><button class="btn ghost" data-a="qr" data-id="' + m.id + '">' + esc(t('machineQr')) + '</button><button class="btn ghost" data-a="amc" data-id="' + m.id + '">' + esc(t('amc')) + '</button></div>';
  return h;
}
function schedText(x) {
  if (x.freq === 'weekly') return t('weekly') + ' · ' + dayName(x.weekday == null ? 1 : x.weekday, getLang());
  if (x.freq === 'monthly') return t('monthly') + ' · ' + x.monthday;
  return t('daily');
}

// ---------------- breakdown detail ----------------
function bdSheet(ctx, id) {
  const s = ctx.s, b = s.breakdowns.find((x) => x.id === id);
  if (!b) return empty(t('errNotFound'));
  const m = s.machines.find((x) => x.id === b.machine_id);
  let h = '<div class="row mb">' + (m ? thumb(m) : '') + '<div class="grow"><div class="b">' + esc(machineLabel(m)) + '</div><div>' +
    (b.status === 'ongoing' ? pill(t('ongoing'), 'red') : pill(t('resolved'), 'green')) + '</div></div></div>';
  h += '<div class="card pad"><div class="b">' + esc(probText(b)) + '</div>';
  if (b.photo_path) h += '<img class="photo" id="bdPhoto" alt="">';
  h += '<div class="small muted mt">' + esc(t('reportedBy')) + ': ' + esc(staffName(s, b.reported_by)) + ' · ' + esc(d(b.report_date)) + ' ' + esc(timeIST(b.reported_at)) + '</div>';
  if (b.part_needed_id && b.status === 'ongoing') h += '<div class="small mt">' + esc(t('partNeeded')) + ': <b>' + esc(partName(s, b.part_needed_id)) + '</b></div>';
  h += '</div>';
  if (b.status === 'resolved') {
    const moves = s.part_moves.filter((x) => x.breakdown_id === b.id);
    h += '<div class="facts"><div class="fact"><div class="l">' + esc(t('fixedBy')) + '</div><div class="v">' + esc(staffName(s, b.fixed_by)) + '</div></div>' +
      '<div class="fact"><div class="l">' + esc(t('downtime')) + '</div><div class="v">' + esc(L.downtimeHours(b)) + ' ' + esc(t('hours')) + '</div></div></div>';
    h += '<div class="card pad"><div class="small muted">' + esc(t('partsChanged')) + '</div>' + (moves.length ? moves.map((x) => '<div>' + esc(partName(s, x.part_id)) + ' × ' + x.qty + ' · ' + esc(money(L.moveCost(x))) + '</div>').join('') : '<div>' + esc(t('noPartsChanged')) + '</div>') +
      (b.fix_note ? '<div class="small muted mt">' + esc(t('fixNote')) + '</div><div>' + esc(b.fix_note) + '</div>' : '') + '</div>';
  }
  const can = ctx.isMgr() || (m && L.worksOn(s, ctx.me.id, m.id));
  if (b.status === 'ongoing' && can) h += '<button class="btn block" data-a="fixBd" data-id="' + b.id + '">' + esc(t('markFixed')) + '</button>';
  const msg = '⚠ ' + machineLabel(m) + '\n' + probText(b) + '\n' + t(b.status === 'ongoing' ? 'ongoing' : 'resolved') + ' · ' + d(b.report_date);
  h += '<a class="btn ghost block mt" target="_blank" rel="noopener" href="' + esc(waLink(msg)) + '">' + esc(t('shareWhatsApp')) + '</a>';
  return h;
}

// ---------------- forms ----------------
function reportForm(ctx, machineId) {
  const s = ctx.s;
  const ms = ctx.isMgr() ? L.activeMachines(s) : L.myMachines(s, ctx.me);
  return '<form data-f="reportBd"><label class="f"><span>' + esc(t('machine')) + '</span><select class="i" name="machine" required>' +
    options(ms.map((m) => ({ value: m.id, label: machineLabel(m) })), machineId, t('selectMachine')) + '</select></label>' +
    '<label class="f"><span>' + esc(t('reasonOpt')) + '</span><select class="i" name="problem_key">' +
    options(L.PROBLEM_PRESETS.map((k) => ({ value: k, label: t(k) })), '', t('noneOpt')) + '</select></label>' +
    '<label class="f"><span>' + esc(t('problem')) + '</span><textarea class="i" name="problem" placeholder="' + esc(t('problemPh')) + '"></textarea></label>' +
    '<label class="f"><span>' + esc(t('partNeeded')) + '</span><select class="i" name="part_needed">' +
    options(L.activeParts(s).map((p) => ({ value: p.id, label: p.name + ' (' + p.stock + ')' })), '', t('noneOpt')) + '</select></label>' +
    '<label class="photo-pick"><img id="phPrev" alt="" style="display:none">' + icon('camera') + '<span style="margin-left:8px" id="phTxt">' + esc(t('addPhoto')) +
    '</span><input type="file" accept="image/*" capture="environment" data-i="photo" style="display:none"></label>' +
    '<button class="btn red block" type="submit">' + esc(t('submitReport')) + '</button></form>';
}

function fixForm(ctx, b) {
  const s = ctx.s;
  const onMachine = L.machineWorkers(s, b.machine_id);
  const people = ctx.isMgr() ? onMachine.concat(L.activeStaff(s).filter((x) => onMachine.indexOf(x) < 0)) : [ctx.me];
  const parts = L.activeParts(s).map((p) => ({ value: p.id, label: p.name + ' (' + p.stock + ')' }));
  const row = (i, sel) => '<div class="grid2" style="grid-template-columns:1fr 80px"><select class="i" name="part' + i + '">' + options(parts, sel, '—') +
    '</select><input class="i" name="qty' + i + '" type="number" min="1" inputmode="numeric" value="1"></div><div style="height:8px"></div>';
  return '<form data-f="fixBd" data-id="' + b.id + '"><label class="f"><span>' + esc(t('fixedByWho')) + '</span><select class="i" name="fixed_by">' +
    options(people.map((p) => ({ value: p.id, label: p.name })), people[0] && people[0].id) + '</select></label>' +
    '<label class="f"><span>' + esc(t('partsUsed')) + '</span>' + row(0, b.part_needed_id || '') + row(1, '') + row(2, '') + '</label>' +
    '<label class="f"><span>' + esc(t('fixNote')) + '</span><textarea class="i" name="fix_note"></textarea></label>' +
    '<button class="btn block" type="submit">' + esc(t('markFixed')) + '</button></form>';
}

function machineForm(ctx, m) {
  m = m || { code: '', type: 'typeCircularLoom', no: 1, name: '', location: '', amc_agency: '', amc_phone: '', amc_due: '', notes: '' };
  const types = L.MACHINE_TYPES.map((k) => ({ value: k, label: t(k) }));
  return '<form data-f="saveMachine" data-id="' + (m.id || '') + '"><div class="grid2"><label class="f"><span>' + esc(t('code')) + '</span><input class="i" name="code" required value="' + esc(m.code) + '" placeholder="M-15"></label>' +
    '<label class="f"><span>' + esc(t('number')) + '</span><input class="i" name="no" type="number" min="1" inputmode="numeric" value="' + esc(m.no) + '"></label></div>' +
    '<label class="f"><span>' + esc(t('type')) + '</span><select class="i" name="type">' + options(types, m.type) + '</select></label>' +
    '<label class="f"><span>' + esc(t('nameOpt')) + '</span><input class="i" name="name" value="' + esc(m.name) + '"></label>' +
    '<label class="f"><span>' + esc(t('location')) + '</span><input class="i" name="location" value="' + esc(m.location) + '"></label>' +
    '<div class="grid2"><label class="f"><span>' + esc(t('amcAgency')) + '</span><input class="i" name="amc_agency" value="' + esc(m.amc_agency) + '"></label>' +
    '<label class="f"><span>' + esc(t('amcPhone')) + '</span><input class="i" name="amc_phone" type="tel" value="' + esc(m.amc_phone) + '"></label></div>' +
    '<label class="f"><span>' + esc(t('amcDue')) + '</span><input class="i" name="amc_due" type="date" value="' + esc(m.amc_due || '') + '"></label>' +
    '<label class="f"><span>' + esc(t('notes')) + '</span><textarea class="i" name="notes">' + esc(m.notes) + '</textarea></label>' +
    '<button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button>' +
    (m.id ? '<button class="btn ghost block mt" type="button" data-a="removeMachine" data-id="' + m.id + '" style="color:var(--red)">' + esc(t('remove')) + '</button>' : '') + '</form>';
}

function taskForm(ctx, tpl, machineId) {
  const s = ctx.s;
  tpl = tpl || { title_key: 'taskCleaning', title: '', freq: 'daily', weekday: 1, monthday: 1, staff_id: '' };
  const onM = L.machineWorkers(s, machineId);
  const people = onM.concat(L.activeStaff(s).filter((x) => x.role !== 'partner' && onM.indexOf(x) < 0));
  const lang = getLang();
  return '<form data-f="saveTask" data-id="' + (tpl.id || '') + '" data-m="' + machineId + '">' +
    '<label class="f"><span>' + esc(t('taskWhat')) + '</span><select class="i" name="title_key">' + options(L.TASK_PRESETS.map((k) => ({ value: k, label: t(k) })).concat([{ value: '_custom', label: t('customTask') }]),
      tpl.title_key || '_custom') + '</select></label>' +
    '<label class="f"><span>' + esc(t('taskTitle')) + ' (' + esc(t('optional')) + ')</span><input class="i" name="title" value="' + esc(tpl.title || '') + '"></label>' +
    '<label class="f"><span>' + esc(t('frequency')) + '</span><select class="i" name="freq">' + options([{ value: 'daily', label: t('daily') }, { value: 'weekly', label: t('weekly') }, { value: 'monthly', label: t('monthly') }], tpl.freq) + '</select></label>' +
    '<div class="grid2"><label class="f"><span>' + esc(t('weekdayLbl')) + '</span><select class="i" name="weekday">' + options([0, 1, 2, 3, 4, 5, 6].map((i) => ({ value: i, label: dayName(i, lang) })), tpl.weekday == null ? 1 : tpl.weekday) + '</select></label>' +
    '<label class="f"><span>' + esc(t('monthdayLbl')) + '</span><input class="i" name="monthday" type="number" min="1" max="28" value="' + esc(tpl.monthday || 1) + '"></label></div>' +
    '<label class="f"><span>' + esc(t('assignTo')) + '</span><select class="i" name="staff_id">' + options(people.map((p) => ({ value: p.id, label: p.name })), tpl.staff_id, t('unassigned')) + '</select></label>' +
    '<button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button>' +
    (tpl.id ? '<button class="btn ghost block mt" type="button" data-a="removeTask" data-id="' + tpl.id + '" style="color:var(--red)">' + esc(t('remove')) + '</button>' : '') + '</form>';
}

function amcSheet(ctx, id) {
  const s = ctx.s, m = s.machines.find((x) => x.id === id), today = ctx.today();
  if (!m) return empty(t('errNotFound'));
  let h = '<div class="facts"><div class="fact"><div class="l">' + esc(t('amcAgency')) + '</div><div class="v">' + esc(m.amc_agency || '—') + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('amcDue')) + '</div><div class="v">' + esc(d(m.amc_due)) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('amcLastDone')) + '</div><div class="v">' + esc(d(m.amc_last)) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('statusLabel')) + '</div><div class="v">' + amcBadge(m, today) + '</div></div></div>';
  if (m.amc_phone) h += '<a class="btn ghost block mb" href="tel:' + esc(m.amc_phone) + '">' + esc(t('call')) + ' ' + esc(m.amc_phone) + '</a>';
  if (ctx.isMgr()) {
    h += '<form data-f="amcDone" data-id="' + m.id + '" class="card pad"><div class="b mb">' + esc(t('markAmcDone')) + '</div><div class="grid2"><label class="f"><span>' + esc(t('completionDate')) +
      '</span><input class="i" type="date" name="date" value="' + today + '" required></label><label class="f"><span>' + esc(t('amcCost')) + '</span><input class="i" type="number" min="0" inputmode="numeric" name="cost"></label></div>' +
      '<label class="f"><span>' + esc(t('nextDue')) + '</span><input class="i" type="date" name="next_due" value="' + addYears(today, 1) + '"></label>' +
      '<label class="f"><span>' + esc(t('note')) + '</span><input class="i" name="note"></label><button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button></form>';
  }
  const logs = s.amc_logs.filter((a) => a.machine_id === m.id).sort((a, b) => (a.done_date < b.done_date ? 1 : -1));
  h += '<h3>' + esc(t('amcHistory')) + '</h3><div class="list">' + (logs.length ? logs.map((a) => '<div class="item"><span class="grow"><span class="t">' + esc(d(a.done_date)) +
    '</span><span class="s" style="display:block">' + esc(a.agency || '') + (a.note ? ' · ' + esc(a.note) : '') + '</span></span><span class="end b">' + esc(money(a.cost)) + '</span></div>').join('') : empty('—')) + '</div>';
  return h;
}

let photoData = null;
let scanner = null;

view.init = function (ctx) {
  const s = () => ctx.s;
  ctx.on('machine', (el) => {
    const id = el.getAttribute('data-id');
    openSheet({ live: true, title: () => machineLabel(s().machines.find((x) => x.id === id)), body: () => machineSheet(ctx, id), after: loadPhoto(ctx) });
  });
  ctx.on('bd', (el) => {
    const id = el.getAttribute('data-id');
    openSheet({ live: true, title: t('breakdowns'), body: () => bdSheet(ctx, id), after: loadPhoto(ctx, id) });
  });
  ctx.on('amc', (el) => {
    const id = el.getAttribute('data-id');
    openSheet({ live: true, title: () => t('amc') + ' · ' + machineShort(s().machines.find((x) => x.id === id)), body: () => amcSheet(ctx, id) });
  });
  ctx.on('reportBd', (el) => {
    photoData = null;
    openSheet({ title: t('reportBreakdown'), body: () => reportForm(ctx, el.getAttribute('data-id') || '') });
  });
  ctx.input('photo', async (el) => {
    const f = el.files && el.files[0];
    if (!f) return;
    try {
      photoData = await shrinkPhoto(f, ctx.store.backend.mode === 'demo' ? 800 : 1280, 0.6);
      const p = document.getElementById('phPrev'); p.src = photoData; p.style.display = 'block';
      document.getElementById('phTxt').textContent = t('changePhoto');
    } catch (e) { toast(t('photoFailed'), { err: true }); }
  });
  ctx.form('reportBd', async (f) => {
    if (!f.machine) return;
    const ok = await ctx.run('report_breakdown', { machine: f.machine, problem_key: f.problem_key || null, problem: f.problem.trim(),
      part_needed: f.part_needed || null, photo_data: photoData, date: ctx.today() }, t('breakdownReportedOk'));
    if (ok) { photoData = null; closeSheet(); }
  });
  ctx.on('fixBd', (el) => {
    const b = s().breakdowns.find((x) => x.id === el.getAttribute('data-id'));
    openSheet({ title: t('markFixed'), body: () => fixForm(ctx, b) });
  });
  ctx.form('fixBd', async (f, form) => {
    const parts = [];
    for (let i = 0; i < 3; i++) if (f['part' + i]) parts.push({ part_id: f['part' + i], qty: parseInt(f['qty' + i], 10) || 1 });
    const ok = await ctx.run('resolve_breakdown', { id: form.getAttribute('data-id'), fixed_by: f.fixed_by, fix_note: f.fix_note.trim(), parts, date: ctx.today() }, t('fixedOk'));
    if (ok) closeSheet();
  });
  ctx.on('setStatus', (el) => ctx.run('set_machine_status', { machine: el.getAttribute('data-id'), status: el.getAttribute('data-v') }, t('savedOk')));
  ctx.on('editMachine', (el) => {
    const m = s().machines.find((x) => x.id === el.getAttribute('data-id'));
    openSheet({ title: m ? t('editMachine') : t('addMachine'), body: () => machineForm(ctx, m) });
  });
  ctx.form('saveMachine', async (f, form) => {
    const id = form.getAttribute('data-id');
    const row = { code: f.code.trim().toUpperCase(), type: f.type, no: parseInt(f.no, 10) || 1, name: f.name.trim(), location: f.location.trim(),
      amc_agency: f.amc_agency.trim(), amc_phone: f.amc_phone.trim(), amc_due: f.amc_due || null, notes: f.notes.trim() };
    if (id) row.id = id;
    if (await ctx.run('save_machine', { row }, t('savedOk'))) closeSheet();
  });
  ctx.on('removeMachine', async (el) => {
    if (!(await confirmBox(t('removeMachineConfirm'), t('remove'), true))) return;
    await ctx.run('save_machine', { row: { id: el.getAttribute('data-id'), code: s().machines.find((x) => x.id === el.getAttribute('data-id')).code, active: false } }, t('removedOk'));
  });
  ctx.on('editWorkers', (el) => {
    const id = el.getAttribute('data-id');
    const cur = L.machineWorkers(s(), id).map((w) => w.id);
    const people = L.activeStaff(s()).filter((x) => x.role === 'worker');
    openSheet({ title: t('assignedWorkers'), body: () => '<form data-f="saveWorkers" data-id="' + id + '"><div class="card pad">' + people.map((p) =>
      '<label class="check"><input type="checkbox" name="w" value="' + p.id + '"' + (cur.indexOf(p.id) >= 0 ? ' checked' : '') + '>' + esc(p.name) + '</label>').join('') +
      '</div><button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button></form>' });
  });
  ctx.form('saveWorkers', async (f, form) => {
    if (await ctx.run('set_machine_workers', { machine: form.getAttribute('data-id'), staff: f.w || [] }, t('savedOk'))) {
      const id = form.getAttribute('data-id');
      openSheet({ live: true, title: () => machineLabel(s().machines.find((x) => x.id === id)), body: () => machineSheet(ctx, id) });
    }
  });
  ctx.on('editTask', (el) => {
    const tpl = s().task_templates.find((x) => x.id === el.getAttribute('data-id'));
    const mId = el.getAttribute('data-m');
    openSheet({ title: tpl ? t('editTask') : t('addTask'), body: () => taskForm(ctx, tpl, mId) });
  });
  ctx.form('saveTask', async (f, form) => {
    const id = form.getAttribute('data-id'), mId = form.getAttribute('data-m');
    const custom = f.title_key === '_custom';
    if (custom && !f.title.trim()) { toast(t('errNameRequired'), { err: true }); return; }
    const row = { machine_id: mId, title_key: custom ? null : f.title_key, title: f.title.trim(), freq: f.freq,
      weekday: f.freq === 'weekly' ? parseInt(f.weekday, 10) : null, monthday: f.freq === 'monthly' ? Math.min(28, Math.max(1, parseInt(f.monthday, 10) || 1)) : null,
      staff_id: f.staff_id || null, active: true };
    if (id) row.id = id;
    if (await ctx.run('save_template', { row }, t('savedOk'))) {
      openSheet({ live: true, title: () => machineLabel(s().machines.find((x) => x.id === mId)), body: () => machineSheet(ctx, mId) });
    }
  });
  ctx.on('removeTask', async (el) => {
    const tpl = s().task_templates.find((x) => x.id === el.getAttribute('data-id'));
    if (!(await confirmBox(taskTitle(tpl), t('remove'), true))) return;
    if (await ctx.run('save_template', { row: { id: tpl.id, machine_id: tpl.machine_id, active: false } }, t('removedOk'))) {
      openSheet({ live: true, title: () => machineLabel(s().machines.find((x) => x.id === tpl.machine_id)), body: () => machineSheet(ctx, tpl.machine_id) });
    }
  });
  ctx.form('amcDone', async (f, form) => {
    await ctx.run('amc_done', { machine: form.getAttribute('data-id'), date: f.date, cost: parseFloat(f.cost) || 0, note: f.note.trim(), next_due: f.next_due || null }, t('amcDoneOk'));
  });
  ctx.on('qr', async (el) => {
    const m = s().machines.find((x) => x.id === el.getAttribute('data-id'));
    const url = await qrDataUrl(machineUrl(m.code));
    openSheet({ title: t('machineQr'), body: () => '<div class="qrbox"><img src="' + url + '" alt=""><div>' + esc(m.code) + '</div><div style="font-weight:600;font-size:14px">' + esc(machineShort(m)) + '</div></div>' +
      '<button class="btn block" data-a="printQr" data-id="' + m.id + '">' + icon('print', '') + ' ' + esc(t('pdfPrint')) + '</button>' });
  });
  ctx.on('scan', () => {
    openSheet({
      title: t('scanTitle'),
      body: () => '<div class="scan"><video id="scanVideo" playsinline muted></video></div><p class="small muted" id="scanMsg"></p>' +
        '<form data-f="scanCode" class="row"><input class="i grow" name="code" placeholder="M-04" autocapitalize="characters"><button class="btn" style="margin-left:8px" type="submit">' + esc(t('open')) + '</button></form>',
      after: (sh) => {
        const v = sh.querySelector('#scanVideo');
        scanner = startScanner(v, (text) => { openMachineByCode(ctx, codeFromScan(text)); });
        scanner.ready.catch(() => { v.style.display = 'none'; sh.querySelector('#scanMsg').textContent = t('cameraError'); });
      },
      onClose: () => { if (scanner) { scanner.stop(); scanner = null; } },
    });
  });
  ctx.form('scanCode', (f) => openMachineByCode(ctx, f.code));
};

function openMachineByCode(ctx, code) {
  const m = ctx.s.machines.find((x) => x.active && x.code.toLowerCase() === String(code || '').trim().toLowerCase());
  if (!m) { toast(t('notFoundMachine'), { err: true }); return; }
  closeSheet(true);
  ctx.ui.tab = 'machines'; ctx.render();
  openSheet({ live: true, title: () => machineLabel(ctx.s.machines.find((x) => x.id === m.id)), body: () => machineSheet(ctx, m.id) });
}

function loadPhoto(ctx, bdId) {
  return (sh) => {
    if (!bdId) return;
    const b = ctx.s.breakdowns.find((x) => x.id === bdId);
    const img = sh.querySelector('#bdPhoto');
    if (!b || !img || !b.photo_path) return;
    ctx.store.backend.photoUrl(b.photo_path).then((u) => { if (u) img.src = u; else img.remove(); }).catch(() => img.remove());
  };
}

export { openMachineByCode };
export default view;
