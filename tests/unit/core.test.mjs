import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setNow, todayIST, addDays, money, fmtTime } from '../../src/util.js';
import { buildSeed } from '../../src/seed.js';
import { apply } from '../../src/reducer.js';
import * as L from '../../src/logic.js';

setNow('2026-12-12T06:30:00Z'); // 12:00 noon IST
const today = todayIST();
const fresh = () => buildSeed(today);
const by = (s, name) => s.staff.find((x) => x.name === name);
const mac = (s, code) => s.machines.find((m) => m.code === code);
const err = (fn, code) => assert.throws(fn, (e) => e.code === code);

test('util basics', () => {
  assert.equal(today, '2026-12-12');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(money(1234567), '₹12,34,567');
  assert.equal(fmtTime('20:05'), '8:05 PM');
});

test('seed looks like the prototype', () => {
  const s = fresh();
  assert.equal(s.machines.length, 14);
  assert.equal(s.parts.length, 12);
  assert.equal(s.staff.filter((x) => x.role === 'worker').length, 14);
  assert.equal(mac(s, 'M-04').status, 'down');
  assert.equal(s.breakdowns.filter((b) => b.status === 'ongoing').length, 1);
  const ids = new Set(); for (const k of Object.keys(s)) if (Array.isArray(s[k])) for (const r of s[k]) if (r.id) { assert.ok(!ids.has(r.id), 'dup id'); ids.add(r.id); }
});

test('tasks for today and toggling with permissions', () => {
  const s = fresh();
  const list = L.tasksForDate(s, today);
  assert.ok(list.length >= 20);
  const ramesh = by(s, 'Rameshbhai Patel'), mahesh = by(s, 'Mahesh Kumar');
  const mine = list.find((x) => x.tpl.staff_id === ramesh.id && !x.done);
  const s2 = apply(s, ramesh, 'toggle_task', { id: 'x1', template: mine.tpl.id, date: today, done: true }).state;
  assert.ok(L.tasksForDate(s2, today).find((x) => x.tpl.id === mine.tpl.id).done);
  err(() => apply(s, mahesh, 'toggle_task', { id: 'x2', template: mine.tpl.id, date: today, done: true }), 'not_allowed');
  const s3 = apply(s2, by(s, 'Jignesh Patel'), 'toggle_task', { template: mine.tpl.id, date: today, done: false }).state;
  assert.ok(!L.tasksForDate(s3, today).find((x) => x.tpl.id === mine.tpl.id).done);
});

test('weekly and monthly schedule', () => {
  assert.ok(L.templateOnDate({ active: true, freq: 'weekly', weekday: 6 }, '2026-12-12'));
  assert.ok(!L.templateOnDate({ active: true, freq: 'weekly', weekday: 1 }, '2026-12-12'));
  assert.ok(L.templateOnDate({ active: true, freq: 'monthly', monthday: 12 }, '2026-12-12'));
  assert.ok(!L.templateOnDate({ active: false, freq: 'daily' }, '2026-12-12'));
});

test('breakdown: worker only on own machine, stock, fix brings machine back', () => {
  let s = fresh();
  const ramesh = by(s, 'Rameshbhai Patel');
  err(() => apply(s, ramesh, 'report_breakdown', { id: 'b1', machine: mac(s, 'M-10').id }), 'not_allowed');
  s = apply(s, ramesh, 'report_breakdown', { id: 'b1', machine: mac(s, 'M-03').id, problem_key: 'probBelt' }).state;
  assert.equal(mac(s, 'M-03').status, 'down');
  s = apply(s, ramesh, 'report_breakdown', { id: 'b1', machine: mac(s, 'M-03').id }).state; // idempotent
  assert.equal(s.breakdowns.filter((b) => b.id === 'b1').length, 1);
  const belt = s.parts.find((p) => p.name.indexOf('V-Belt') >= 0);
  err(() => apply(s, ramesh, 'resolve_breakdown', { id: 'b1', parts: [{ part_id: belt.id, qty: 99, move_id: 'm1' }] }), 'not_enough_stock');
  s = apply(s, ramesh, 'resolve_breakdown', { id: 'b1', fix_note: 'new belt', parts: [{ part_id: belt.id, qty: 1, move_id: 'm1' }] }).state;
  assert.equal(mac(s, 'M-03').status, 'running');
  assert.equal(s.parts.find((p) => p.id === belt.id).stock, belt.stock - 1);
  assert.equal(s.part_moves.find((m) => m.id === 'm1').issued_to, ramesh.id);
  // worker cannot issue a part without a breakdown
  err(() => apply(s, ramesh, 'move_stock', { id: 'm2', part: belt.id, kind: 'issue', qty: 1, machine: mac(s, 'M-03').id }), 'not_allowed');
});

test('store: receive, adjust, low stock and order list', () => {
  let s = fresh();
  const j = by(s, 'Jignesh Patel');
  const belt = s.parts.find((p) => p.name.indexOf('V-Belt') >= 0);
  assert.ok(L.lowStock(s).some((p) => p.id === belt.id));
  s = apply(s, j, 'move_stock', { id: 'r1', part: belt.id, kind: 'receive', qty: 5 }).state;
  assert.ok(!L.lowStock(s).some((p) => p.id === belt.id));
  s = apply(s, j, 'move_stock', { id: 'a1', part: belt.id, kind: 'adjust', qty: -2 }).state;
  assert.equal(s.parts.find((p) => p.id === belt.id).stock, belt.stock + 3);
  err(() => apply(s, j, 'move_stock', { id: 'a2', part: belt.id, kind: 'adjust', qty: -100 }), 'not_enough_stock');
  err(() => apply(s, j, 'save_part', { row: { id: belt.id, name: '' } }), 'name_required');
  s = apply(s, j, 'save_part', { row: { id: belt.id, name: 'Belt B52', stock: 999 } }).state;
  assert.equal(s.parts.find((p) => p.id === belt.id).stock, belt.stock + 3, 'edit cannot change stock');
});

test('AMC done moves due date a year', () => {
  let s = fresh();
  const p = by(s, 'Rakesh Shah');
  const m = mac(s, 'M-08');
  s = apply(s, p, 'amc_done', { id: 'amc1', machine: m.id, date: today, cost: 4500 }).state;
  assert.equal(mac(s, 'M-08').amc_due, '2027-12-12');
  assert.equal(mac(s, 'M-08').status, 'running');
  assert.equal(L.amcExpense(s, '2026-12'), 4500 + s.amc_logs.filter((a) => a.id !== 'amc1' && a.done_date.slice(0, 7) === '2026-12').reduce((t, a) => t + a.cost, 0));
  err(() => apply(s, by(s, 'Mahesh Kumar'), 'amc_done', { id: 'amc2', machine: m.id, date: today }), 'not_allowed');
});

test('attendance rules and monthly wages', () => {
  let s = fresh();
  const w = by(s, 'Mahesh Kumar'), j = by(s, 'Jignesh Patel');
  s.attendance = s.attendance.filter((a) => !(a.staff_id === w.id && a.att_date === today));
  err(() => apply(s, w, 'mark_attendance', { staff: w.id, date: addDays(today, -1), status: 'P' }), 'not_allowed');
  err(() => apply(s, w, 'mark_attendance', { staff: w.id, date: today, status: 'A' }), 'not_allowed');
  err(() => apply(s, w, 'mark_attendance', { staff: j.id, date: today, status: 'P' }), 'not_allowed');
  s = apply(s, w, 'mark_attendance', { id: 'at1', staff: w.id, date: today, status: 'P', in: '08:05', ot: 5 }).state;
  let r = s.attendance.find((a) => a.id === 'at1');
  assert.equal(r.ot_hours, 0); assert.equal(r.in_time, '08:05');
  s = apply(s, w, 'mark_attendance', { staff: w.id, date: today, status: 'P', in: '09:00', out: '20:10' }).state;
  r = s.attendance.find((a) => a.id === 'at1');
  assert.equal(r.in_time, '08:05', 'worker cannot change in time'); assert.equal(r.out_time, '20:10');
  s = apply(s, j, 'mark_attendance', { staff: w.id, date: today, status: 'H', ot: 2 }).state;
  r = s.attendance.find((a) => a.id === 'at1');
  assert.equal(r.status, 'H'); assert.equal(r.ot_hours, 2);
  const sum = L.monthSummary(s, '2026-12', [w], today)[0];
  assert.equal(sum.payable, sum.P + sum.H * 0.5);
  assert.equal(sum.wages, Math.round(sum.payable * w.daily_wage));
});

test('breakdown visibility for workers', () => {
  const s = fresh();
  const w = by(s, 'Mahesh Kumar');
  const vis = L.visibleBreakdowns(s, w);
  assert.ok(vis.length > 0);
  assert.ok(vis.every((b) => L.worksOn(s, w.id, b.machine_id)));
  assert.equal(L.visibleBreakdowns(s, by(s, 'Rakesh Shah')).length, s.breakdowns.length);
});

test('staff and machine masters: who can edit', () => {
  let s = fresh();
  const p = by(s, 'Rakesh Shah'), j = by(s, 'Jignesh Patel'), w = by(s, 'Mahesh Kumar');
  err(() => apply(s, j, 'save_staff', { row: { name: 'X' } }), 'not_allowed');
  s = apply(s, p, 'save_staff', { row: { id: 'n1', name: 'New Worker', role: 'worker', daily_wage: 500 } }).state;
  assert.ok(s.staff.find((x) => x.id === 'n1'));
  s = apply(s, j, 'save_machine', { row: { id: 'mx', code: 'M-15', type: 'typeCutting', no: 3 } }).state;
  err(() => apply(s, j, 'save_machine', { row: { id: 'my', code: 'm-15' } }), 'code_taken');
  err(() => apply(s, w, 'save_machine', { row: { id: 'mz', code: 'M-16' } }), 'not_allowed');
  s = apply(s, p, 'prepare_login', { staff: 'n1', username: 'newone', email: 'newone@x' }).state;
  err(() => apply(s, p, 'prepare_login', { staff: w.id, username: 'newone', email: 'newone@x' }), 'username_taken');
  err(() => apply(s, p, 'remove_login', { staff: p.id }), 'not_allowed');
});

test('expense and downtime numbers', () => {
  const s = fresh();
  assert.ok(L.partsExpense(s, '2026-12') > 0);
  const t = L.machineTrouble(s, '2026-12');
  assert.ok(Object.keys(t).length >= 3);
  assert.ok(L.stockValue(s) > 0);
});
