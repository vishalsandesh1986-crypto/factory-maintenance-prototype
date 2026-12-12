// Settings (opened from the round button top-right): profile, language, theme, factory details,
// reports & exports, QR stickers, backup, install help, sign out. Language lives only here now.
import { t, roleLabel, getLang, LANGS } from '../i18n.js';
import { esc, money, monthOf, fmtMonth, prevMonth, nextMonth, monthStart, monthEnd } from '../util.js';
import * as L from '../logic.js';
import { openSheet, closeSheet, toast, confirmBox, empty } from './core.js';
import { avatar, machineLabel, machineShort, staffName, partName, probText, taskTitle, crew, d } from './shared.js';
import { buildXlsx, download, printHtml, htmlTable, qrDataUrl, machineUrl } from '../io.js';

export const APP_VERSION = '1.0.0';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function settingsBody(ctx) {
  const me = ctx.me, s = ctx.s, demo = ctx.store.backend.mode === 'demo';
  let h = '<div class="row mb">' + avatar(me, 48) + '<div class="grow" style="margin-left:12px"><div class="b">' + esc(me.name) + '</div><div class="small muted">' +
    esc(roleLabel(me.role)) + (me.username ? ' · ' + esc(me.username) : '') + '</div></div></div>';
  h += '<h3>' + esc(t('language')) + '</h3><div class="seg">' + LANGS.map((l) => '<button data-a="setLang" data-v="' + l.code + '" class="' + (getLang() === l.code ? 'on' : '') + '">' + esc(l.label) + '</button>').join('') + '</div>';
  h += '<h3>' + esc(t('theme')) + '</h3><div class="seg">' + [['auto', t('themeAuto')], ['light', t('themeLight')], ['dark', t('themeDark')]].map((x) =>
    '<button data-a="setTheme" data-v="' + x[0] + '" class="' + (ctx.ui.theme === x[0] ? 'on' : '') + '">' + esc(x[1]) + '</button>').join('') + '</div>';
  h += '<div class="list mt">';
  if (ctx.isMgr()) {
    h += row('reports', 'sheet', t('reports'), t('reportsSub'));
    h += row('qrStickers', 'qr', t('qrStickers'), t('qrStickersSub'));
  }
  if (ctx.isPartner()) {
    h += row('factoryForm', 'machine', t('factoryDetails'), s.settings.factory_name || '');
    h += row('backup', 'sheet', t('backup'), t('backupSub'));
  }
  h += row('installHelp', 'phone', t('installApp'), t('installSub'));
  if (demo) {
    h += row('switchUser', 'staff', t('switchUser'), t('switchUserSub'));
    h += row('resetDemo', 'alert', t('resetDemo'), t('resetDemoSub'));
  }
  h += '</div>';
  if (!demo) {
    const n = ctx.store.pendingCount();
    h += '<p class="small muted">' + esc(ctx.store.s.online ? (n ? t('pendingSync', { n }) : t('synced')) : t('offlineSaved')) + '</p>';
  }
  h += '<button class="btn ghost block mt" data-a="signOut">' + esc(demo ? t('switchUser') : t('signOut')) + '</button>';
  h += '<p class="small muted c mt">' + esc(t('appName')) + ' · v' + APP_VERSION + '</p>';
  return h;
}
function row(action, ic, title, sub) {
  return '<button class="item" data-a="' + action + '"><span class="grow"><span class="t" style="display:block">' + esc(title) + '</span>' +
    (sub ? '<span class="s small ell" style="display:block">' + esc(sub) + '</span>' : '') + '</span><span class="end">›</span></button>';
}

function factoryForm(ctx) {
  const st = ctx.s.settings;
  return '<form data-f="saveFactory"><label class="f"><span>' + esc(t('factoryName')) + '</span><input class="i" name="factory_name" required value="' + esc(st.factory_name || '') + '"></label>' +
    '<label class="f"><span>' + esc(t('address')) + '</span><textarea class="i" name="address">' + esc(st.address || '') + '</textarea></label>' +
    '<label class="f"><span>' + esc(t('shiftTime')) + '</span><input class="i" name="shift_text" placeholder="8:00 AM – 8:00 PM" value="' + esc(st.shift_text || '') + '"></label>' +
    '<button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button></form>';
}

// ---------------- reports ----------------
const REPORTS = ['repSummary', 'repBreakdowns', 'repParts', 'repTasks', 'repAttendance', 'repStock', 'repAmc'];

function reportsBody(ctx) {
  const ym = ctx.ui.month, s = ctx.s;
  const parts = L.partsExpense(s, ym), amc = L.amcExpense(s, ym);
  const bds = s.breakdowns.filter((b) => monthOf(b.report_date) === ym);
  let h = '<div class="datebar"><button class="btn ghost sm" data-a="repMonth" data-v="-1">‹</button><b class="grow c">' + esc(fmtMonth(ym, getLang())) +
    '</b><button class="btn ghost sm" data-a="repMonth" data-v="1"' + (ym >= monthOf(ctx.today()) ? ' disabled' : '') + '>›</button></div>';
  h += '<div class="facts"><div class="fact"><div class="l">' + esc(t('partsCost')) + '</div><div class="v">' + esc(money(parts)) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('amcPaid')) + '</div><div class="v">' + esc(money(amc)) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('breakdowns')) + '</div><div class="v">' + bds.length + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('downtime')) + '</div><div class="v">' + Math.round(bds.reduce((x, b) => x + L.downtimeHours(b), 0)) + ' ' + esc(t('hours')) + '</div></div></div>';
  h += '<p class="small muted">' + esc(t('reportsHint')) + '</p><div class="list">' + REPORTS.map((k) => '<div class="item"><span class="grow t">' + esc(t(k)) + '</span>' +
    '<button class="btn sm ghost" data-a="repXlsx" data-v="' + k + '">' + esc(t('excel')) + '</button><button class="btn sm ghost" style="margin-left:6px" data-a="repPdf" data-v="' + k + '">PDF</button></div>').join('') + '</div>';
  return h;
}

export function reportData(ctx, key, ym) {
  const s = ctx.s, today = ctx.today();
  const inMonth = (dd) => dd && monthOf(dd) === ym;
  const M = (id) => machineLabel(s.machines.find((m) => m.id === id));
  if (key === 'repBreakdowns') {
    return { head: [t('date'), t('machine'), t('problem'), t('reportedBy'), t('statusLabel'), t('fixedBy'), t('downtime') + ' (h)', t('partsChanged'), t('fixNote')],
      rows: s.breakdowns.filter((b) => inMonth(b.report_date)).sort((a, b) => (a.reported_at < b.reported_at ? -1 : 1)).map((b) => [d(b.report_date), M(b.machine_id), probText(b),
        staffName(s, b.reported_by), t(b.status === 'ongoing' ? 'ongoing' : 'resolved'), b.fixed_by ? staffName(s, b.fixed_by) : '', L.downtimeHours(b),
        s.part_moves.filter((x) => x.breakdown_id === b.id).map((x) => partName(s, x.part_id) + ' ×' + x.qty).join(', '), b.fix_note || '']) };
  }
  if (key === 'repParts') {
    const list = s.part_moves.filter((x) => inMonth(x.move_date)).sort((a, b) => (a.move_date < b.move_date ? -1 : 1));
    return { head: [t('date'), t('part'), t('type'), t('qty'), t('costEach'), t('total'), t('machine'), t('givenTo'), t('note')],
      rows: list.map((x) => [d(x.move_date), partName(s, x.part_id), t(x.kind === 'issue' ? 'issued' : x.kind === 'receive' ? 'received' : 'adjusted'), x.qty, Number(x.unit_cost) || 0,
        x.kind === 'issue' ? L.moveCost(x) : '', x.machine_id ? M(x.machine_id) : '', x.issued_to ? staffName(s, x.issued_to) : '', x.note || '']) };
  }
  if (key === 'repTasks') {
    const rows = [];
    for (const dd of L.monthDates(ym)) {
      if (dd > today) break;
      for (const x of L.tasksForDate(s, dd)) rows.push([d(dd), machineLabel(x.machine), taskTitle(x.tpl), x.tpl.staff_id ? staffName(s, x.tpl.staff_id) : '', x.done ? t('doneLbl') : t('missed'),
        x.log ? staffName(s, x.log.done_by) : '']);
    }
    return { head: [t('date'), t('machine'), t('task'), t('assignTo'), t('statusLabel'), t('doneBy')], rows };
  }
  if (key === 'repAttendance') {
    const sum = L.monthSummary(s, ym, crew(s), today);
    return { head: [t('name'), t('present'), t('absent'), t('halfDay'), t('leave'), 'OT (h)', t('payableDays'), t('dailyWage'), t('wages')],
      rows: sum.map((r) => [r.staff.name, r.P, r.A, r.H, r.L, r.ot, r.payable, Number(r.staff.daily_wage) || 0, r.wages]) };
  }
  if (key === 'repStock') {
    return { head: [t('part'), t('rack'), t('inStock'), t('minStock'), t('unit'), t('costEach'), t('stockValue'), t('statusLabel')],
      rows: L.activeParts(s).map((p) => [p.name, p.rack || '', p.stock, p.min_stock, p.unit || '', Number(p.cost) || 0, p.stock * (Number(p.cost) || 0),
        p.stock <= 0 ? t('outOfStock') : p.stock <= p.min_stock ? t('lowStock') : t('inStock')]) };
  }
  if (key === 'repAmc') {
    return { head: [t('machine'), t('amcAgency'), t('amcPhone'), t('amcLastDone'), t('amcDue'), t('amcPaid') + ' (' + fmtMonth(ym, getLang()) + ')'],
      rows: L.activeMachines(s).map((m) => [machineLabel(m), m.amc_agency || '', m.amc_phone || '', d(m.amc_last), d(m.amc_due),
        s.amc_logs.filter((a) => a.machine_id === m.id && inMonth(a.done_date)).reduce((x, a) => x + (Number(a.cost) || 0), 0)]) };
  }
  // summary per machine
  const tr = L.machineTrouble(s, ym);
  const rows = L.activeMachines(s).map((m) => {
    const r = tr[m.id] || { count: 0, hours: 0 };
    let due = 0, done = 0;
    for (const dd of L.monthDates(ym)) { if (dd > today) break; for (const x of L.tasksForDate(s, dd, { machineId: m.id })) { due++; if (x.done) done++; } }
    return [machineLabel(m), t(m.status), r.count, Math.round(r.hours * 10) / 10, L.partsExpense(s, ym, m.id),
      s.amc_logs.filter((a) => a.machine_id === m.id && inMonth(a.done_date)).reduce((x, a) => x + (Number(a.cost) || 0), 0), due ? Math.round((done / due) * 100) + '%' : '—'];
  });
  return { head: [t('machine'), t('statusLabel'), t('breakdowns'), t('downtime') + ' (h)', t('partsCost'), t('amcPaid'), t('tasksDone')], rows };
}

function reportTitle(ctx, key, ym) { return t(key) + ' · ' + fmtMonth(ym, getLang()); }

// ---------------- backup ----------------
function backupSheets(ctx) {
  const s = ctx.s;
  const tbl = (name, list, cols) => ({ name, rows: [cols].concat(list.map((r) => cols.map((c) => (r[c] === null || r[c] === undefined ? '' : typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c])))) });
  const keys = (list, extra) => { const o = {}; list.forEach((r) => Object.keys(r).forEach((k) => { o[k] = 1; })); (extra || []).forEach((k) => delete o[k]); return Object.keys(o); };
  const out = [];
  for (const k of ['staff', 'machines', 'machine_workers', 'task_templates', 'task_logs', 'parts', 'part_moves', 'breakdowns', 'amc_logs', 'attendance']) {
    const list = s[k] || [];
    out.push(tbl(k, list, keys(list, ['demo_pin', 'user_id'])));
  }
  out.unshift({ name: 'settings', rows: [Object.keys(s.settings), Object.keys(s.settings).map((k) => s.settings[k] == null ? '' : s.settings[k])] });
  return out;
}

// ---------------- QR stickers ----------------
async function printStickers(ctx, ids) {
  const s = ctx.s;
  const ms = L.activeMachines(s).filter((m) => !ids || ids.indexOf(m.id) >= 0);
  const imgs = await Promise.all(ms.map((m) => qrDataUrl(machineUrl(m.code))));
  printHtml('<h1>' + esc(s.settings.factory_name || '') + '</h1><div class="stickers">' + ms.map((m, i) => '<div class="stk"><img src="' + imgs[i] + '" alt=""><b>' + esc(m.code) + '</b>' +
    esc(machineShort(m)) + '<div style="font-size:10px">' + esc(t('scanToOpen')) + '</div></div>').join('') + '</div>');
}

function installBody() {
  return '<ol class="steps"><li>' + esc(t('installIos1')) + '</li><li>' + esc(t('installIos2')) + '</li><li>' + esc(t('installIos3')) + '</li></ol>' +
    '<h3>Android</h3><ol class="steps"><li>' + esc(t('installAnd1')) + '</li><li>' + esc(t('installAnd2')) + '</li></ol><p class="small muted">' + esc(t('installNote')) + '</p>';
}

function view() { return ''; }
view.init = function (ctx) {
  const openSettings = () => openSheet({ live: true, title: t('settings'), body: () => settingsBody(ctx) });
  ctx.on('settings', openSettings);
  ctx.on('setLang', async (el) => {
    const l = el.getAttribute('data-v');
    if (await ctx.run('set_my_lang', { lang: l })) { ctx.render(); openSettings(); }
  });
  ctx.on('setTheme', (el) => {
    ctx.ui.theme = el.getAttribute('data-v');
    try { localStorage.setItem('fm_theme', ctx.ui.theme); } catch (e) { /* ignore */ }
    ctx.render();
  });
  ctx.on('factoryForm', () => openSheet({ title: t('factoryDetails'), body: () => factoryForm(ctx) }));
  ctx.form('saveFactory', async (f) => {
    if (await ctx.run('save_settings', { row: { factory_name: f.factory_name.trim(), address: f.address.trim(), shift_text: f.shift_text.trim() } }, t('savedOk'))) openSettings();
  });
  ctx.on('reports', () => openSheet({ live: true, title: t('reports'), body: () => reportsBody(ctx) }));
  ctx.on('repMonth', (el) => {
    const ym = +el.getAttribute('data-v') < 0 ? prevMonth(ctx.ui.month) : nextMonth(ctx.ui.month);
    if (ym > monthOf(ctx.today())) return;
    ctx.ui.month = ym;
    ctx.store.ensureMonth(ym).catch(() => {});
    openSheet({ live: true, title: t('reports'), body: () => reportsBody(ctx) });
  });
  ctx.on('repXlsx', (el) => {
    const k = el.getAttribute('data-v'), ym = ctx.ui.month;
    const r = reportData(ctx, k, ym);
    download(buildXlsx([{ name: t(k), rows: [r.head].concat(r.rows) }]), k.replace('rep', '').toLowerCase() + '-' + ym + '.xlsx', XLSX);
  });
  ctx.on('repPdf', (el) => {
    const k = el.getAttribute('data-v'), ym = ctx.ui.month;
    const r = reportData(ctx, k, ym);
    closeSheet(true);
    printHtml('<h1>' + esc(ctx.s.settings.factory_name || '') + '</h1><h2>' + esc(reportTitle(ctx, k, ym)) + '</h2>' + (r.rows.length ? htmlTable(r.head, r.rows) : '<p>' + esc(t('noEntries')) + '</p>') +
      '<p style="font-size:10px">' + esc(monthStart(ym)) + ' – ' + esc(monthEnd(ym)) + '</p>');
  });
  ctx.on('backup', () => {
    download(buildXlsx(backupSheets(ctx)), 'factory-backup-' + ctx.today() + '.xlsx', XLSX);
    toast(t('backupDone'));
  });
  ctx.on('qrStickers', async () => { closeSheet(true); await printStickers(ctx, null); });
  ctx.on('printQr', async (el) => { const id = el.getAttribute('data-id'); closeSheet(true); await printStickers(ctx, id ? [id] : null); });
  ctx.on('installHelp', () => openSheet({ title: t('installApp'), body: installBody }));
  ctx.on('signOut', async () => {
    if (ctx.store.backend.mode !== 'demo' && ctx.store.pendingCount() && !(await confirmBox(t('signOutPending'), t('signOut'), true))) return;
    closeSheet(true);
    await ctx.store.logout();
    location.reload();
  });
  ctx.on('switchUser', async () => { closeSheet(true); await ctx.store.logout(); location.reload(); });
  ctx.on('resetDemo', async () => {
    if (!(await confirmBox(t('resetDemoConfirm'), t('resetDemo'), true))) return;
    ctx.store.backend.reset();
    await ctx.store.reload();
    toast(t('savedOk'));
  });
  void empty;
};
export default view;
