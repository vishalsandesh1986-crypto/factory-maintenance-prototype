// Pure read-only calculations on a data snapshot. No DOM here, so it is easy to test.
import { weekday, daysBetween, monthOf, hoursBetween, now, byKey, sortBy, daysInMonth, monthStart, addDays } from './util.js';

export const ROLES = ['partner', 'store', 'worker'];
export const MACHINE_TYPES = ['typeCircularLoom', 'typeFlatLoom', 'typeExtruder', 'typeLamination', 'typeCutting',
  'typeStitching', 'typePrinting', 'typeWinding', 'typeCompressor', 'typeOther'];
export const TASK_PRESETS = ['taskCleaning', 'taskDust', 'taskOil', 'taskBelt', 'taskBolt', 'taskThread', 'taskGrease',
  'taskBearing', 'taskBlade', 'taskMotor', 'taskChain', 'taskFilter'];
export const PROBLEM_PRESETS = ['probShuttle', 'probMotor', 'probBelt', 'probBlade', 'probNeedle', 'probHeater',
  'probBearing', 'probGear', 'probElectric', 'probOther'];

export function isManager(me) { return !!me && (me.role === 'partner' || me.role === 'store'); }
export function isPartner(me) { return !!me && me.role === 'partner'; }

export function maps(s) {
  return {
    staff: byKey(s.staff), machines: byKey(s.machines), parts: byKey(s.parts),
    templates: byKey(s.task_templates), breakdowns: byKey(s.breakdowns),
  };
}

export function activeMachines(s) { return sortBy(s.machines.filter((m) => m.active), (m) => m.code); }
export function activeParts(s) { return sortBy(s.parts.filter((p) => p.active), (p) => p.name.toLowerCase()); }
export function activeStaff(s) { return sortBy(s.staff.filter((x) => x.active), (x) => ROLES.indexOf(x.role) + x.name.toLowerCase()); }

export function machineWorkers(s, machineId) {
  const ids = s.machine_workers.filter((x) => x.machine_id === machineId).map((x) => x.staff_id);
  return s.staff.filter((x) => ids.indexOf(x.id) >= 0 && x.active);
}
export function worksOn(s, staffId, machineId) {
  return s.machine_workers.some((x) => x.machine_id === machineId && x.staff_id === staffId);
}
export function myMachines(s, me) {
  return activeMachines(s).filter((m) => worksOn(s, me.id, m.id));
}

// Which scheduled jobs fall on a given date
export function templateOnDate(tpl, date) {
  if (!tpl.active) return false;
  if (tpl.freq === 'daily') return true;
  if (tpl.freq === 'weekly') return weekday(date) === Number(tpl.weekday == null ? 1 : tpl.weekday);
  if (tpl.freq === 'monthly') return +date.slice(8, 10) === Number(tpl.monthday || 1);
  return false;
}

export function tasksForDate(s, date, opts) {
  opts = opts || {};
  const m = byKey(s.machines);
  const logs = {};
  for (const l of s.task_logs) if (l.log_date === date) logs[l.template_id] = l;
  const out = [];
  for (const tpl of s.task_templates) {
    const mac = m[tpl.machine_id];
    if (!mac || !mac.active || !templateOnDate(tpl, date)) continue;
    if (opts.staffId && tpl.staff_id !== opts.staffId) continue;
    if (opts.machineId && tpl.machine_id !== opts.machineId) continue;
    out.push({ tpl, machine: mac, log: logs[tpl.id] || null, done: !!logs[tpl.id] });
  }
  return sortBy(out, (x) => x.machine.code + (x.tpl.freq === 'daily' ? '0' : '1') + (x.tpl.title_key || x.tpl.title));
}

export function taskProgress(list) {
  const done = list.filter((x) => x.done).length;
  return { done, total: list.length, pct: list.length ? Math.round((done / list.length) * 100) : 100 };
}

// Tasks that were due on earlier days but never ticked (last n days)
export function missedTasks(s, today, days) {
  const out = [];
  for (let i = 1; i <= days; i++) {
    const d = addDays(today, -i);
    for (const x of tasksForDate(s, d)) if (!x.done && x.tpl.created_at && x.tpl.created_at.slice(0, 10) <= d) out.push({ date: d, ...x });
  }
  return out;
}

export function lowStock(s) { return activeParts(s).filter((p) => p.stock <= p.min_stock); }

export function amcDays(m, today) { return m.amc_due ? daysBetween(today, m.amc_due) : null; }
export function amcDueSoon(s, today, within) {
  return sortBy(activeMachines(s).filter((m) => m.amc_due && amcDays(m, today) <= within), (m) => m.amc_due);
}

export function visibleBreakdowns(s, me) {
  const list = isManager(me) ? s.breakdowns : s.breakdowns.filter((b) => worksOn(s, me.id, b.machine_id));
  return sortBy(list, (b) => b.reported_at, true);
}
export function ongoingBreakdowns(s, me) { return visibleBreakdowns(s, me).filter((b) => b.status === 'ongoing'); }

export function downtimeHours(b) {
  if (b.status === 'resolved' && b.downtime_hours != null) return Number(b.downtime_hours);
  return hoursBetween(b.reported_at, b.resolved_at || now().toISOString());
}

export function moveCost(mv) { return (Number(mv.unit_cost) || 0) * Math.abs(Number(mv.qty) || 0); }
export function issues(s) { return sortBy(s.part_moves.filter((x) => x.kind === 'issue'), (x) => x.move_date + x.created_at, true); }
export function partsExpense(s, ym, machineId) {
  let sum = 0;
  for (const mv of s.part_moves) {
    if (mv.kind !== 'issue' || monthOf(mv.move_date) !== ym) continue;
    if (machineId && mv.machine_id !== machineId) continue;
    sum += moveCost(mv);
  }
  return sum;
}
export function amcExpense(s, ym) {
  return s.amc_logs.filter((a) => monthOf(a.done_date) === ym).reduce((t, a) => t + (Number(a.cost) || 0), 0);
}
export function stockValue(s) { return activeParts(s).reduce((t, p) => t + p.stock * (Number(p.cost) || 0), 0); }

// Breakdown count & downtime per machine for a month (for the "problem machines" list)
export function machineTrouble(s, ym) {
  const out = {};
  for (const b of s.breakdowns) {
    if (monthOf(b.report_date) !== ym) continue;
    const r = out[b.machine_id] || (out[b.machine_id] = { count: 0, hours: 0 });
    r.count++; r.hours += downtimeHours(b);
  }
  return out;
}

// ---- attendance ----
export function attendanceOn(s, date) {
  const o = {};
  for (const a of s.attendance) if (a.att_date === date) o[a.staff_id] = a;
  return o;
}
export function attendanceCounts(s, date, staffList) {
  const on = attendanceOn(s, date);
  const c = { P: 0, A: 0, H: 0, L: 0, none: 0 };
  for (const x of staffList) { const a = on[x.id]; if (a) c[a.status]++; else c.none++; }
  return c;
}
export function monthSummary(s, ym, staffList, today) {
  const days = daysInMonth(ym);
  const lastDay = today && monthOf(today) === ym ? +today.slice(8, 10) : days;
  return staffList.map((x) => {
    const rows = s.attendance.filter((a) => a.staff_id === x.id && monthOf(a.att_date) === ym);
    const c = { P: 0, A: 0, H: 0, L: 0, ot: 0 };
    for (const a of rows) { c[a.status]++; c.ot += Number(a.ot_hours) || 0; }
    const payable = c.P + c.H * 0.5;
    const wage = Number(x.daily_wage) || 0;
    return { staff: x, ...c, unmarked: Math.max(0, lastDay - rows.length), payable, wages: Math.round(payable * wage),
      days: rows.reduce((o, a) => { o[a.att_date] = a; return o; }, {}) };
  });
}
export function monthDates(ym) {
  const out = []; const n = daysInMonth(ym);
  for (let i = 0; i < n; i++) out.push(addDays(monthStart(ym), i));
  return out;
}
