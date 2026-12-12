// Store tab: parts with stock, issue / receive / adjust, and the history of parts given out.
import { t } from '../i18n.js';
import { esc, money, monthOf, fmtMonth, prevMonth, nextMonth } from '../util.js';
import { getLang } from '../i18n.js';
import * as L from '../logic.js';
import { openSheet, closeSheet, empty, options, toast, confirmBox, pill } from './core.js';
import { machineLabel, staffName, partName, d, waLink } from './shared.js';

function stockPill(p) {
  if (p.stock <= 0) return pill(t('outOfStock'), 'red');
  if (p.stock <= p.min_stock) return pill(t('lowStock'), 'amber');
  return pill(t('inStock'), 'green');
}

function partsView(ctx) {
  const s = ctx.s, ui = ctx.ui;
  const all = L.activeParts(s), low = L.lowStock(s);
  const list = ui.lowOnly ? low : all;
  let h = '<div class="facts"><div class="fact"><div class="l">' + esc(t('stockValue')) + '</div><div class="v">' + esc(money(L.stockValue(s))) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('lowStock')) + '</div><div class="v' + (low.length ? ' red' : '') + '">' + low.length + '</div></div></div>';
  h += '<div class="btns mb"><button class="btn" data-a="issuePart">' + esc(t('issuePart')) + '</button><button class="btn ghost" data-a="receivePart">' + esc(t('receiveStock')) + '</button></div>';
  h += '<input class="i search" type="search" placeholder="' + esc(t('searchParts')) + '" data-filter="parts" data-target="plist">';
  h += '<div class="chips"><button class="chip' + (!ui.lowOnly ? ' on' : '') + '" data-a="lowOnly" data-v="0">' + esc(t('all')) + ' ' + all.length +
    '</button><button class="chip' + (ui.lowOnly ? ' on' : '') + '" data-a="lowOnly" data-v="1">' + esc(t('lowStock')) + ' ' + low.length + '</button></div>';
  if (ui.lowOnly && low.length) h += '<a class="btn ghost block mb" target="_blank" rel="noopener" href="' + esc(waLink(orderText(ctx, low))) + '">' + esc(t('waOrderList')) + '</a>';
  h += '<div class="list" id="plist">' + (list.length ? list.map((p) => '<button class="item" data-a="part" data-id="' + p.id + '" data-k="' + esc((p.name + ' ' + p.rack).toLowerCase()) +
    '"><span class="grow"><span class="t ell" style="display:block">' + esc(p.name) + '</span><span class="s" style="display:block">' + esc(t('rack')) + ' ' + esc(p.rack || '—') +
    ' · ' + esc(money(p.cost)) + '/' + esc(p.unit || 'pc') + '</span></span><span class="end" style="text-align:right"><span class="b" style="display:block;font-size:18px">' + p.stock +
    '</span>' + stockPill(p) + '</span></button>').join('') : empty(t('noLowStock'))) + '</div>';
  h += '<button class="btn ghost block" data-a="editPart">+ ' + esc(t('addPart')) + '</button>';
  return h;
}

function orderText(ctx, low) {
  return t('orderListTitle') + ' · ' + (ctx.s.settings.factory_name || '') + '\n' + low.map((p, i) => (i + 1) + '. ' + p.name + ' — ' + t('inStockN', { n: p.stock }) +
    ', ' + t('needN', { n: Math.max(1, p.min_stock * 2 - p.stock) })).join('\n');
}

function historyView(ctx) {
  const s = ctx.s, ym = ctx.ui.month;
  const moves = s.part_moves.filter((x) => monthOf(x.move_date) === ym).sort((a, b) => (a.move_date + a.created_at < b.move_date + b.created_at ? 1 : -1));
  const lang = getLang();
  let h = '<div class="datebar"><button class="btn ghost sm" data-a="month" data-v="-1">‹</button><b class="grow c">' + esc(fmtMonth(ym, lang)) +
    '</b><button class="btn ghost sm" data-a="month" data-v="1"' + (ym >= monthOf(ctx.today()) ? ' disabled' : '') + '>›</button></div>';
  h += '<div class="facts"><div class="fact"><div class="l">' + esc(t('partsIssuedValue')) + '</div><div class="v">' + esc(money(L.partsExpense(s, ym))) + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('entries')) + '</div><div class="v">' + moves.length + '</div></div></div>';
  // top machines by parts cost
  const per = {};
  moves.filter((x) => x.kind === 'issue' && x.machine_id).forEach((x) => { per[x.machine_id] = (per[x.machine_id] || 0) + L.moveCost(x); });
  const top = Object.keys(per).sort((a, b) => per[b] - per[a]).slice(0, 3);
  if (top.length) {
    h += '<h3>' + esc(t('topCostMachines')) + '</h3><div class="list">' + top.map((id) => '<div class="item"><span class="grow">' + esc(machineLabel(s.machines.find((m) => m.id === id))) +
      '</span><span class="end b">' + esc(money(per[id])) + '</span></div>').join('') + '</div>';
  }
  h += '<h3>' + esc(t('allEntries')) + '</h3><div class="list">' + (moves.length ? moves.map((x) => {
    const kind = x.kind === 'issue' ? pill(t('issued'), 'amber') : x.kind === 'receive' ? pill(t('received'), 'green') : pill(t('adjusted'), 'gray');
    const sub = x.kind === 'issue' ? machineLabel(s.machines.find((m) => m.id === x.machine_id)) + ' · ' + staffName(s, x.issued_to) : (x.note || staffName(s, x.by_staff));
    return '<div class="item"><span class="grow"><span class="t">' + esc(partName(s, x.part_id)) + ' × ' + x.qty + '</span><span class="s ell" style="display:block">' + esc(d(x.move_date)) +
      ' · ' + esc(sub) + '</span></span><span class="end" style="text-align:right">' + kind + (x.kind === 'issue' ? '<span class="small b" style="display:block">' + esc(money(L.moveCost(x))) + '</span>' : '') + '</span></div>';
  }).join('') : empty(t('noEntries'))) + '</div>';
  return h;
}

function view(ctx) {
  const cur = ctx.ui.seg.store;
  return '<div class="seg">' + [['parts', t('parts')], ['history', t('history')]].map((x) => '<button data-a="seg" data-tab="store" data-v="' + x[0] + '" class="' +
    (cur === x[0] ? 'on' : '') + '">' + esc(x[1]) + '</button>').join('') + '</div>' + (cur === 'history' ? historyView(ctx) : partsView(ctx));
}

// ---------- sheets ----------
function partSheet(ctx, id) {
  const s = ctx.s, p = s.parts.find((x) => x.id === id);
  if (!p) return empty(t('errNotFound'));
  let h = '<div class="facts"><div class="fact"><div class="l">' + esc(t('inStock')) + '</div><div class="v">' + p.stock + ' ' + esc(p.unit || '') + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('minStock')) + '</div><div class="v">' + p.min_stock + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('rack')) + '</div><div class="v">' + esc(p.rack || '—') + '</div></div>' +
    '<div class="fact"><div class="l">' + esc(t('costEach')) + '</div><div class="v">' + esc(money(p.cost)) + '</div></div></div>';
  h += '<div class="btns"><button class="btn" data-a="issuePart" data-id="' + p.id + '">' + esc(t('issuePart')) + '</button><button class="btn ghost" data-a="receivePart" data-id="' + p.id + '">' + esc(t('receiveStock')) + '</button></div>';
  h += '<div class="btns"><button class="btn ghost" data-a="adjustPart" data-id="' + p.id + '">' + esc(t('adjustStock')) + '</button><button class="btn ghost" data-a="editPart" data-id="' + p.id + '">' + esc(t('edit')) + '</button></div>';
  const moves = s.part_moves.filter((x) => x.part_id === p.id).sort((a, b) => (a.move_date + a.created_at < b.move_date + b.created_at ? 1 : -1)).slice(0, 25);
  h += '<h3>' + esc(t('history')) + '</h3><div class="list">' + (moves.length ? moves.map((x) => '<div class="item"><span class="grow"><span class="t">' +
    esc(x.kind === 'issue' ? t('issued') : x.kind === 'receive' ? t('received') : t('adjusted')) + ' ' + (x.kind === 'issue' ? '−' : x.qty > 0 ? '+' : '') + (x.kind === 'issue' ? x.qty : x.qty) +
    '</span><span class="s ell" style="display:block">' + esc(d(x.move_date)) + ' · ' + esc(x.kind === 'issue' ? machineLabel(s.machines.find((m) => m.id === x.machine_id)) : (x.note || staffName(s, x.by_staff))) +
    '</span></span></div>').join('') : empty(t('noEntries'))) + '</div>';
  return h;
}

function partOptions(s, sel) { return options(L.activeParts(s).map((p) => ({ value: p.id, label: p.name + ' (' + p.stock + ')' })), sel, t('selectPart')); }

function issueForm(ctx, partId) {
  const s = ctx.s;
  const people = L.activeStaff(s).filter((x) => x.role !== 'partner');
  const ongoing = L.ongoingBreakdowns(s, ctx.me);
  return '<form data-f="issuePart"><label class="f"><span>' + esc(t('part')) + '</span><select class="i" name="part" required>' + partOptions(s, partId) + '</select></label>' +
    '<label class="f"><span>' + esc(t('qty')) + '</span><input class="i" name="qty" type="number" min="1" inputmode="numeric" value="1" required></label>' +
    '<label class="f"><span>' + esc(t('forMachine')) + '</span><select class="i" name="machine" required>' + options(L.activeMachines(s).map((m) => ({ value: m.id, label: machineLabel(m) })), '', t('selectMachine')) + '</select></label>' +
    '<label class="f"><span>' + esc(t('givenTo')) + '</span><select class="i" name="to">' + options(people.map((p) => ({ value: p.id, label: p.name })), '', '—') + '</select></label>' +
    (ongoing.length ? '<label class="f"><span>' + esc(t('forBreakdown')) + '</span><select class="i" name="breakdown">' + options(ongoing.map((b) => ({ value: b.id, label: machineLabel(s.machines.find((m) => m.id === b.machine_id)) })), '', t('noneOpt')) + '</select></label>' : '') +
    '<label class="f"><span>' + esc(t('note')) + '</span><input class="i" name="note"></label>' +
    '<button class="btn block" type="submit">' + esc(t('issuePart')) + '</button></form>';
}
function receiveForm(ctx, partId, adjust) {
  return '<form data-f="' + (adjust ? 'adjustPart' : 'receivePart') + '"><label class="f"><span>' + esc(t('part')) + '</span><select class="i" name="part" required>' + partOptions(ctx.s, partId) + '</select></label>' +
    '<label class="f"><span>' + esc(adjust ? t('adjustBy') : t('qtyReceived')) + '</span><input class="i" name="qty" type="number"' + (adjust ? '' : ' min="1"') + ' inputmode="numeric" required></label>' +
    (adjust ? '<p class="small muted">' + esc(t('adjustHint')) + '</p>' : '') +
    '<label class="f"><span>' + esc(adjust ? t('reason') : t('supplierBill')) + '</span><input class="i" name="note"' + (adjust ? ' required' : '') + '></label>' +
    '<button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button></form>';
}
function partForm(ctx, p) {
  const isNew = !p;
  p = p || { name: '', rack: '', stock: 0, min_stock: 2, cost: 0, unit: 'pc' };
  return '<form data-f="savePart" data-id="' + (p.id || '') + '"><label class="f"><span>' + esc(t('partName')) + '</span><input class="i" name="name" required value="' + esc(p.name) + '"></label>' +
    '<div class="grid2"><label class="f"><span>' + esc(t('rack')) + '</span><input class="i" name="rack" value="' + esc(p.rack) + '"></label>' +
    '<label class="f"><span>' + esc(t('unit')) + '</span><input class="i" name="unit" value="' + esc(p.unit || 'pc') + '"></label></div>' +
    '<div class="grid2">' + (isNew ? '<label class="f"><span>' + esc(t('openingStock')) + '</span><input class="i" name="stock" type="number" min="0" inputmode="numeric" value="0"></label>' : '') +
    '<label class="f"><span>' + esc(t('minStock')) + '</span><input class="i" name="min_stock" type="number" min="0" inputmode="numeric" value="' + esc(p.min_stock) + '"></label>' +
    '<label class="f"><span>' + esc(t('costEach')) + '</span><input class="i" name="cost" type="number" min="0" step="0.01" inputmode="decimal" value="' + esc(p.cost) + '"></label></div>' +
    '<button class="btn block" type="submit">' + esc(t('saveBtn')) + '</button>' +
    (!isNew ? '<button class="btn ghost block mt" type="button" data-a="removePart" data-id="' + p.id + '" style="color:var(--red)">' + esc(t('remove')) + '</button>' : '') + '</form>';
}

view.init = function (ctx) {
  const s = () => ctx.s;
  ctx.on('lowOnly', (el) => { ctx.ui.lowOnly = el.getAttribute('data-v') === '1'; ctx.render(); });
  ctx.on('month', (el) => {
    const n = +el.getAttribute('data-v');
    const ym = n < 0 ? prevMonth(ctx.ui.month) : nextMonth(ctx.ui.month);
    if (ym > monthOf(ctx.today())) return;
    ctx.ui.month = ym; ctx.store.ensureMonth(ym).catch(() => {}); ctx.render();
  });
  ctx.on('part', (el) => {
    const id = el.getAttribute('data-id');
    openSheet({ live: true, title: () => partName(s(), id), body: () => partSheet(ctx, id) });
  });
  ctx.on('issuePart', (el) => openSheet({ title: t('issuePart'), body: () => issueForm(ctx, el.getAttribute('data-id') || '') }));
  ctx.on('receivePart', (el) => openSheet({ title: t('receiveStock'), body: () => receiveForm(ctx, el.getAttribute('data-id') || '') }));
  ctx.on('adjustPart', (el) => openSheet({ title: t('adjustStock'), body: () => receiveForm(ctx, el.getAttribute('data-id') || '', true) }));
  ctx.on('editPart', (el) => {
    const p = s().parts.find((x) => x.id === el.getAttribute('data-id'));
    openSheet({ title: p ? t('editPart') : t('addPart'), body: () => partForm(ctx, p) });
  });
  ctx.form('issuePart', async (f) => {
    const ok = await ctx.run('move_stock', { part: f.part, kind: 'issue', qty: parseInt(f.qty, 10), machine: f.machine, to: f.to || null,
      breakdown: f.breakdown || null, note: (f.note || '').trim(), date: ctx.today() }, t('issuedOk'));
    if (ok) closeSheet();
  });
  ctx.form('receivePart', async (f) => {
    const ok = await ctx.run('move_stock', { part: f.part, kind: 'receive', qty: parseInt(f.qty, 10), note: (f.note || '').trim(), date: ctx.today() }, t('receivedOk'));
    if (ok) closeSheet();
  });
  ctx.form('adjustPart', async (f) => {
    const ok = await ctx.run('move_stock', { part: f.part, kind: 'adjust', qty: parseInt(f.qty, 10), note: (f.note || '').trim(), date: ctx.today() }, t('savedOk'));
    if (ok) closeSheet();
  });
  ctx.form('savePart', async (f, form) => {
    const id = form.getAttribute('data-id');
    const row = { name: f.name.trim(), rack: f.rack.trim(), unit: f.unit.trim() || 'pc', min_stock: parseInt(f.min_stock, 10) || 0, cost: parseFloat(f.cost) || 0 };
    if (id) row.id = id; else row.stock = parseInt(f.stock, 10) || 0;
    if (await ctx.run('save_part', { row }, t('savedOk'))) closeSheet();
  });
  ctx.on('removePart', async (el) => {
    const p = s().parts.find((x) => x.id === el.getAttribute('data-id'));
    if (!(await confirmBox(t('removePartConfirm', { n: p.name }), t('remove'), true))) return;
    await ctx.run('save_part', { row: { id: p.id, name: p.name, active: false } }, t('removedOk'));
  });
  void toast;
};
export default view;
