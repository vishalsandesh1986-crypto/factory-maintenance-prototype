// Staff tab: daily attendance, people & logins, and the monthly summary with wages.
import { t, roleLabel, getLang, LANGS } from '../i18n.js';
import { esc, money, monthOf, fmtMonth, prevMonth, nextMonth, fmtTime, timeIST, addDays, weekday, dayName } from '../util.js';
import * as L from '../logic.js';
import { openSheet, closeSheet, empty, options, toast, confirmBox, pill, showError } from './core.js';
import { avatar, crew, statusOfAtt, attLetter, staffName } from './shared.js';
import { dateBar } from './tasks.js';
import { myAttendanceCard } from './home.js';
import { buildXlsx, download, printHtml, htmlTable } from '../io.js';

const ST = ['P', 'A', 'H', 'L'];
const COLORS = ['#8fd0c5', '#f4b183', '#b4a7d6', '#a9d18e', '#f9d56e', '#9dc3e6', '#f4a6a6', '#c9c9c9'];

function seg(ctx) {
  const cur = ctx.ui.seg.staff;
  return '<div class="seg">' + [['att', t('attendance')], ['month', t('monthly')], ['people', t('people')]].map((x) =>
    '<button data-a="seg" data-tab="staff" data-v="' + x[0] + '" class="' + (cur === x[0] ? 'on' : '') + '">' + esc(x[1]) + '</button>').join('') + '</div>';
}

function attView(ctx) {
  const s = ctx.s, date = ctx.ui.attDate, today = ctx.today();
  const people = crew(s), on = L.attendanceOn(s, date), c = L.attendanceCounts(s, date, people);
  let h = dateBar('attDay', date, today);
  h += '<div class="counts">' + ST.map((k) => '<div class="cnt a' + k + '"><b>' + c[k] + '</b><span>' + esc(t({ P: 'present', A: 'absent', H: 'halfDay', L: 'leave' }[k])) + '</span></div>').join('') +
    '<div class="cnt"><b>' + c.none + '</b><span>' + esc(t('notMarked')) + '</span></div></div>';
  if (c.none) h += '<button class="btn block mb" data-a="markRest">' + esc(t('markRestPresent', { n: c.none })) + '</button>';
  h += '<div class="list">' + people.map((p) => {
    const a = on[p.id];
    const times = a && (a.in_time || a.out_time) ? fmtTime(a.in_time) + (a.out_time ? ' – ' + fmtTime(a.out_time) : '') : '';
    return '<div class="att"><button class="grow row plain" data-a="attDetail" data-id="' + p.id + '">' + avatar(p, 34) + '<span class="grow" style="margin-left:10px;min-width:0"><span class="t ell" style="display:block">' + esc(p.name) +
      '</span><span class="s small ell" style="display:block">' + esc(a ? statusOfAtt(a) : t('notMarked')) + (times ? ' · ' + esc(times) : '') + (a && Number(a.ot_hours) ? ' · OT ' + a.ot_hours + 'h' : '') + '</span></span></button>' +
      '<span class="pal">' + ST.map((k) => '<button class="' + k + (a && a.status === k ? ' on' : '') + '" data-a="markAtt" data-id="' + p.id + '" data-v="' + k + '" aria-label="' + esc(t({ P: 'present', A: 'absent', H: 'halfDay', L: 'leave' }[k])) + '">' + esc(attLetter(k)) + '</button>').join('') + '</span></div>';
  }).join('') + '</div>';
  h += '<p class="small muted c">' + esc(t('attHint')) + '</p>';
  return h;
}

function calendar(s, person, ym, today) {
  const sum = L.monthSummary(s, ym, [person], today)[0];
  const dates = L.monthDates(ym);
  let h = '<div class="cal">' + [0, 1, 2, 3, 4, 5, 6].map((i) => '<div class="h">' + esc(dayName(i, getLang(), true)) + '</div>').join('');
  for (let i = 0; i < weekday(dates[0]); i++) h += '<div></div>';
  for (const dd of dates) {
    const a = sum.days[dd];
    h += '<div class="' + (a ? a.status : '') + (dd > today ? ' fut' : '') + (dd === today ? ' today' : '') + '">' + (+dd.slice(8)) + '</div>';
  }
  h += '</div><div class="counts">' + ST.map((k) => '<div class="cnt a' + k + '"><b>' + sum[k] + '</b><span>' + esc(t({ P: 'present', A: 'absent', H: 'halfDay', L: 'leave' }[k])) + '</span></div>').join('') +
    '<div class="cnt"><b>' + sum.ot + '</b><span>OT h</span></div></div>';
  return h;
}

function monthBar(ctx) {
  const ym = ctx.ui.month;
  return '<div class="datebar"><button class="btn ghost sm" data-a="month" data-v="-1">‹</button><b class="grow c">' + esc(fmtMonth(ym, getLang())) +
    '</b><button class="btn ghost sm" data-a="month" data-v="1"' + (ym >= monthOf(ctx.today()) ? ' disabled' : '') + '>›</button></div>';
}

function monthView(ctx) {
  const s = ctx.s, ym = ctx.ui.month, today = ctx.today();
  const rows = L.monthSummary(s, ym, crew(s), today);
  const total = rows.reduce((x, r) => x + r.wages, 0);
  let h = monthBar(ctx);
  h += '<div class="facts"><div class="fact"><div class="l">' + esc(t('wageEstimate')) + '</div><div class="v">' + esc(money(total)) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('otTotal')) + '</div><div class="v">' + rows.reduce((x, r) => x + r.ot, 0) + ' h</div></div></div>';
  h += '<div class="tablewrap"><table class="sum"><thead><tr><th>' + esc(t('name')) + '</th><th>' + esc(t('shortP')) + '</th><th>' + esc(t('shortA')) + '</th><th>' + esc(t('shortH')) +
    '</th><th>' + esc(t('shortL')) + '</th><th>OT</th><th>' + esc(t('wages')) + '</th></tr></thead><tbody>' + rows.map((r) =>
    '<tr data-a="personMonth" data-id="' + r.staff.id + '"><td>' + esc(r.staff.name) + (r.unmarked ? '<small class="muted"> · ' + r.unmarked + ' ' + esc(t('notMarkedShort')) + '</small>' : '') + '</td><td>' + r.P + '</td><td>' + r.A +
    '</td><td>' + r.H + '</td><td>' + r.L + '</td><td>' + r.ot + '</td><td>' + (r.staff.daily_wage ? esc(money(r.wages)) : '—') + '</td></tr>').join('') + '</tbody></table></div>';
  h += '<p class="small muted">' + esc(t('wageRule')) + '</p>';
  h += '<div class="btns"><button class="btn ghost" data-a="attExcel">' + esc(t('excel')) + '</button><button class="btn ghost" data-a="attPdf">' + esc(t('pdfPrint')) + '</button></div>';
  return h;
}

function peopleView(ctx) {
  const s = ctx.s, part = ctx.isPartner();
  const people = L.activeStaff(s);
  let h = '<input class="i search" type="search" placeholder="' + esc(t('searchPeople')) + '" data-filter="people" data-target="slist">';
  h += '<div class="list" id="slist">' + people.map((p) => {
    const mac = s.machine_workers.filter((x) => x.staff_id === p.id).length;
    return '<button class="item" data-a="person" data-id="' + p.id + '" data-k="' + esc((p.name + ' ' + (p.phone || '') + ' ' + (p.username || '')).toLowerCase()) + '">' + avatar(p, 38) +
      '<span class="grow" style="margin-left:10px;min-width:0"><span class="t ell" style="display:block">' + esc(p.name) + '</span><span class="s small ell" style="display:block">' + esc(roleLabel(p.role)) +
      (p.role === 'worker' ? ' · ' + esc(t('nMachines', { n: mac })) : '') + '</span></span><span class="end">' + (p.login_email ? pill(t('hasLogin', { u: p.username || '' }), 'green') : pill(t('noLoginShort'), 'gray')) + '</span></button>';
  }).join('') + '</div>';
  if (part) h += '<button class="btn ghost block" data-a="editPerson">+ ' + esc(t('addPerson')) + '</button>';
  else h += '<p class="small muted c">' + esc(t('onlyOwnerPeople')) + '</p>';
  return h;
}

function workerView(ctx) {
  const ym = ctx.ui.month;
  return myAttendanceCard(ctx) + '<h3>' + esc(t('myMonth')) + '</h3>' + monthBar(ctx) + calendar(ctx.s, ctx.me, ym, ctx.today());
}

function view(ctx) {
  if (!ctx.isMgr()) return workerView(ctx);
  const cur = ctx.ui.seg.staff;
  return seg(ctx) + (cur === 'month' ? monthView(ctx) : cur === 'people' ? peopleView(ctx) : attView(ctx));
}

// ---------- sheets ----------
function attForm(ctx, staffId) {
  const s = ctx.s, date = ctx.ui.attDate, p = s.staff.find((x) => x.id === staffId);
  const a = L.attendanceOn(s, date)[staffId] || {};
  return '<p class="muted small">' + esc(p.name) + '</p><form data-f="attSave" data-id="' + staffId + '"><div class="seg">' + ST.map((k) => '<label class="segopt"><input type="radio" name="status" value="' + k + '"' +
    ((a.status || 'P') === k ? ' checked' : '') + '><span>' + esc(t({ P: 'present', A: 'absent', H: 'halfDay', L: 'leave' }[k])) + '</span></label>').join('') + '</div>' +
    '<div class="grid2"><label class="f"><span>' + esc(t('inTime')) + '</span><input class="i" type="time" name="in" value="' + esc(a.in_time ? a.in_time.slice(0, 5) : '') + '"></label>' +
    '<label class="f"><span>' + esc(t('outTime')) + '</span><input class="i" type="time" name="out" value="' + esc(a.out_time ? a.out_time.slice(0, 5) : '') + '"></label></div>' +
    '<div class="grid2"><label class="f"><span>' + esc(t('otHours')) + '</span><input class="i" type="number" min="0" max="16" step="0.5" inputmode="decimal" name="ot" value="' + esc(a.ot_hours || 0) + '"></label>' +
    '<label class="f"><span>' + esc(t('note')) + '</span><input class="i" name="note" value="' + esc(a.note || '') + '"></label></div>' +
    '<button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button>' +
    (a.id ? '<button class="btn ghost block mt" type="button" data-a="attClear" data-id="' + staffId + '">' + esc(t('clearMark')) + '</button>' : '') + '</form>';
}

function personSheet(ctx, id) {
  const s = ctx.s, p = s.staff.find((x) => x.id === id), part = ctx.isPartner();
  if (!p) return empty(t('errNotFound'));
  let h = '<div class="row mb">' + avatar(p, 48) + '<div class="grow" style="margin-left:12px"><div class="b">' + esc(p.name) + '</div><div class="small muted">' + esc(roleLabel(p.role)) +
    (p.phone ? ' · ' + esc(p.phone) : '') + '</div></div>' + (p.phone ? '<a class="btn sm ghost" href="tel:' + esc(p.phone) + '">' + esc(t('call')) + '</a>' : '') + '</div>';
  if (p.role !== 'partner') h += '<h3>' + esc(fmtMonth(ctx.ui.month, getLang())) + '</h3>' + calendar(s, p, ctx.ui.month, ctx.today());
  if (p.role === 'worker') {
    const ms = s.machines.filter((m) => m.active && L.worksOn(s, p.id, m.id));
    h += '<h3>' + esc(t('machines')) + '</h3><div class="small">' + (ms.length ? ms.map((m) => esc(m.code)).join(', ') : '—') + '</div>';
  }
  if (part) {
    h += '<h3>' + esc(t('appLogin')) + '</h3><div class="card pad">';
    if (p.login_email) {
      h += '<div class="small muted">' + esc(t('username')) + '</div><div class="b mb">' + esc(p.username || p.login_email.split('@')[0]) + '</div>' +
        '<div class="btns"><button class="btn ghost" data-a="resetPin" data-id="' + p.id + '">' + esc(t('resetPin')) + '</button>' +
        (p.id !== ctx.me.id ? '<button class="btn ghost" data-a="removeLogin" data-id="' + p.id + '" style="color:var(--red)">' + esc(t('removeLogin')) + '</button>' : '') + '</div>';
    } else {
      h += '<p class="small muted">' + esc(t('noLoginHint')) + '</p><button class="btn block" data-a="makeLogin" data-id="' + p.id + '">' + esc(t('makeLogin')) + '</button>';
    }
    h += '</div><button class="btn ghost block mt" data-a="editPerson" data-id="' + p.id + '">' + esc(t('edit')) + '</button>';
  }
  return h;
}

function personForm(ctx, p) {
  p = p || { name: '', role: 'worker', phone: '', lang: 'hi', daily_wage: 0, color: COLORS[Math.floor(Math.random() * COLORS.length)] };
  return '<form data-f="savePerson" data-id="' + (p.id || '') + '"><label class="f"><span>' + esc(t('name')) + '</span><input class="i" name="name" required value="' + esc(p.name) + '"></label>' +
    '<label class="f"><span>' + esc(t('role')) + '</span><select class="i" name="role"' + (p.id === ctx.me.id ? ' disabled' : '') + '>' + options(L.ROLES.map((r) => ({ value: r, label: roleLabel(r) })), p.role) + '</select></label>' +
    '<div class="grid2"><label class="f"><span>' + esc(t('phone')) + '</span><input class="i" name="phone" type="tel" value="' + esc(p.phone || '') + '"></label>' +
    '<label class="f"><span>' + esc(t('dailyWage')) + '</span><input class="i" name="daily_wage" type="number" min="0" inputmode="numeric" value="' + esc(p.daily_wage || 0) + '"></label></div>' +
    '<label class="f"><span>' + esc(t('language')) + '</span><select class="i" name="lang">' + options(LANGS.map((l) => ({ value: l.code, label: l.label })), p.lang) + '</select></label>' +
    '<input type="hidden" name="color" value="' + esc(p.color) + '">' +
    '<button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button>' +
    (p.id && p.id !== ctx.me.id ? '<button class="btn ghost block mt" type="button" data-a="removePerson" data-id="' + p.id + '" style="color:var(--red)">' + esc(t('removePerson')) + '</button>' : '') + '</form>';
}

function loginForm(ctx, p, reset) {
  const suggest = (p.name.split(' ')[0] || 'user').toLowerCase().replace(/[^a-z0-9]/g, '');
  return '<form data-f="' + (reset ? 'pinSave' : 'loginSave') + '" data-id="' + p.id + '">' +
    (reset ? '' : '<label class="f"><span>' + esc(t('username')) + '</span><input class="i" name="username" required autocapitalize="none" autocorrect="off" pattern="[a-z0-9]{3,20}" value="' + esc(suggest) + '"></label><p class="small muted">' + esc(t('usernameHint')) + '</p>') +
    '<label class="f"><span>' + esc(t('pin6')) + '</span><input class="i" name="pin" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="' + String(Math.floor(100000 + Math.random() * 900000)) + '"></label>' +
    '<p class="small muted">' + esc(t('pinHint')) + '</p><button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button></form>';
}

function attRows(ctx) {
  const s = ctx.s, ym = ctx.ui.month;
  const rows = L.monthSummary(s, ym, crew(s), ctx.today());
  const dates = L.monthDates(ym);
  const head = [t('name'), t('role'), t('present'), t('absent'), t('halfDay'), t('leave'), 'OT (h)', t('payableDays'), t('dailyWage'), t('wages')];
  const sumRows = rows.map((r) => [r.staff.name, roleLabel(r.staff.role), r.P, r.A, r.H, r.L, r.ot, r.payable, Number(r.staff.daily_wage) || 0, r.wages]);
  const grid = [[t('name')].concat(dates.map((x) => +x.slice(8)))].concat(rows.map((r) => [r.staff.name].concat(dates.map((x) => r.days[x] ? r.days[x].status : ''))));
  return { head, sumRows, grid };
}

view.init = function (ctx) {
  const s = () => ctx.s;
  ctx.on('attDay', (el) => {
    const dd = addDays(ctx.ui.attDate, +el.getAttribute('data-v'));
    if (dd > ctx.today()) return;
    ctx.ui.attDate = dd; ctx.store.ensureMonth(monthOf(dd)).catch(() => {}); ctx.render();
  });
  ctx.input('attDayPick', (el) => { if (el.value && el.value <= ctx.today()) { ctx.ui.attDate = el.value; ctx.store.ensureMonth(monthOf(el.value)).catch(() => {}); ctx.render(); } });
  ctx.on('markAtt', (el) => {
    const id = el.getAttribute('data-id'), st = el.getAttribute('data-v');
    const a = L.attendanceOn(s(), ctx.ui.attDate)[id];
    if (a && a.status === st) return;
    const args = { staff: id, date: ctx.ui.attDate, status: st, ot: a ? a.ot_hours : 0, note: a ? a.note : '' };
    if (st === 'P' && !a && ctx.ui.attDate === ctx.today()) args.in = timeIST();
    return ctx.run('mark_attendance', args);
  });
  ctx.on('markRest', async () => {
    const date = ctx.ui.attDate, on = L.attendanceOn(s(), date);
    const rest = crew(s()).filter((p) => !on[p.id]);
    for (const p of rest) { if (!(await ctx.run('mark_attendance', { staff: p.id, date, status: 'P', ot: 0, note: '' }))) return; }
    toast(t('markedN', { n: rest.length }));
  });
  ctx.on('attDetail', (el) => {
    const id = el.getAttribute('data-id');
    openSheet({ title: t('attendance') + ' · ' + staffName(s(), id), body: () => attForm(ctx, id) });
  });
  ctx.form('attSave', async (f, form) => {
    const ok = await ctx.run('mark_attendance', { staff: form.getAttribute('data-id'), date: ctx.ui.attDate, status: f.status || 'P', in: f.in || null, out: f.out || null,
      ot: parseFloat(f.ot) || 0, note: (f.note || '').trim() }, t('savedOk'));
    if (ok) closeSheet();
  });
  ctx.on('attClear', async (el) => {
    if (await ctx.run('clear_attendance', { staff: el.getAttribute('data-id'), date: ctx.ui.attDate }, t('savedOk'))) closeSheet();
  });
  ctx.on('person', (el) => {
    const id = el.getAttribute('data-id');
    openSheet({ live: true, title: () => staffName(s(), id), body: () => personSheet(ctx, id) });
  });
  ctx.on('personMonth', (el) => {
    const id = el.getAttribute('data-id');
    openSheet({ live: true, title: () => staffName(s(), id), body: () => personSheet(ctx, id) });
  });
  ctx.on('editPerson', (el) => {
    const p = s().staff.find((x) => x.id === el.getAttribute('data-id'));
    openSheet({ title: p ? t('editPerson') : t('addPerson'), body: () => personForm(ctx, p) });
  });
  ctx.form('savePerson', async (f, form) => {
    const id = form.getAttribute('data-id');
    const row = { name: f.name.trim(), phone: f.phone.trim(), daily_wage: parseFloat(f.daily_wage) || 0, lang: f.lang, color: f.color };
    if (f.role) row.role = f.role;
    if (id) row.id = id;
    if (await ctx.run('save_staff', { row }, t('savedOk'))) closeSheet();
  });
  ctx.on('removePerson', async (el) => {
    const p = s().staff.find((x) => x.id === el.getAttribute('data-id'));
    if (!(await confirmBox(t('removePersonConfirm', { n: p.name }), t('remove'), true))) return;
    if (p.login_email) await ctx.run('remove_login', { staff: p.id });
    await ctx.run('save_staff', { row: { id: p.id, name: p.name, active: false } }, t('removedOk'));
  });
  ctx.on('makeLogin', (el) => {
    const p = s().staff.find((x) => x.id === el.getAttribute('data-id'));
    openSheet({ title: t('makeLogin') + ' · ' + p.name, body: () => loginForm(ctx, p) });
  });
  ctx.on('resetPin', (el) => {
    const p = s().staff.find((x) => x.id === el.getAttribute('data-id'));
    openSheet({ title: t('resetPin') + ' · ' + p.name, body: () => loginForm(ctx, p, true) });
  });
  ctx.form('loginSave', async (f, form) => {
    const id = form.getAttribute('data-id'), username = f.username.trim().toLowerCase();
    if (!/^[a-z0-9]{3,20}$/.test(username)) { toast(t('errUsername'), { err: true }); return; }
    if (!/^[0-9]{6}$/.test(f.pin)) { toast(t('errShortPin'), { err: true }); return; }
    try {
      await ctx.store.createLogin(id, username, f.pin);
      showLoginCard(ctx, id, username, f.pin);
    } catch (e) { showError(e); }
  });
  ctx.form('pinSave', async (f, form) => {
    const id = form.getAttribute('data-id');
    if (!/^[0-9]{6}$/.test(f.pin)) { toast(t('errShortPin'), { err: true }); return; }
    if (await ctx.run('admin_set_password', { staff: id, password: f.pin })) {
      const p = s().staff.find((x) => x.id === id);
      showLoginCard(ctx, id, p.username || p.login_email.split('@')[0], f.pin);
    }
  });
  ctx.on('removeLogin', async (el) => {
    const p = s().staff.find((x) => x.id === el.getAttribute('data-id'));
    if (!(await confirmBox(t('removeLoginConfirm', { n: p.name }), t('remove'), true))) return;
    await ctx.run('remove_login', { staff: p.id }, t('removedOk'));
  });
  ctx.on('attExcel', () => {
    const r = attRows(ctx), ym = ctx.ui.month;
    download(buildXlsx([{ name: t('summary'), rows: [r.head].concat(r.sumRows) }, { name: t('daily'), rows: r.grid }]), 'attendance-' + ym + '.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  ctx.on('attPdf', () => {
    const r = attRows(ctx), ym = ctx.ui.month;
    printHtml('<h1>' + esc(ctx.s.settings.factory_name || '') + '</h1><h2>' + esc(t('attendance')) + ' · ' + esc(fmtMonth(ym, getLang())) + '</h2>' +
      htmlTable(r.head, r.sumRows) + '<p class="small">' + esc(t('wageRule')) + '</p>');
  });
};

function showLoginCard(ctx, id, username, pin) {
  const p = ctx.s.staff.find((x) => x.id === id);
  const url = location.origin + location.pathname;
  const msg = t('loginShareText', { n: p.name, u: username, d: pin }) + '\n' + url;
  openSheet({
    title: t('loginReady'),
    body: () => '<div class="card pad c"><div class="small muted">' + esc(t('username')) + '</div><div class="big b">' + esc(username) + '</div><div class="small muted mt">' + esc(t('pin6')) +
      '</div><div class="big b">' + esc(pin) + '</div></div><p class="small muted">' + esc(t('loginShareHint')) + '</p>' +
      '<a class="btn block" target="_blank" rel="noopener" href="https://wa.me/' + esc((p.phone || '').replace(/[^0-9]/g, '').replace(/^(\d{10})$/, '91$1')) + '?text=' + encodeURIComponent(msg) + '">' + esc(t('shareWhatsApp')) + '</a>',
  });
}

export { calendar };
export default view;
