// Sample factory data (from the prototype), with dates moved so it always looks "current".
// Used by demo mode and by the optional "load sample data" SQL file.
import { addDays, daysBetween, weekday, monthOf } from './util.js';

const PROTO_TODAY = '2026-12-10';

function idMaker(prefix) {
  let n = 0;
  return () => { n++; const h = (prefix * 1000000 + n).toString(16).padStart(12, '0'); return '00000000-0000-4000-8000-' + h; };
}
function rng(seed) { let x = seed; return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; }
function istIso(date, hh, mm) { return new Date(date + 'T' + String(hh).padStart(2, '0') + ':' + String(mm || 0).padStart(2, '0') + ':00+05:30').toISOString(); }

export function buildSeed(today) {
  const shift = daysBetween(PROTO_TODAY, today);
  const d = (s) => addDays(s, shift);
  const sid = idMaker(1), mid = idMaker(2), tid = idMaker(3), pid = idMaker(4), lid = idMaker(5), bid = idMaker(6),
    vid = idMaker(7), aid = idMaker(8), att = idMaker(9);
  const R = rng(42);

  const people = [
    ['u1', 'Rakesh Shah', 'partner', 'en', '#e9b949', 0, 'rakesh'],
    ['u2', 'Amit Patel', 'partner', 'hi', '#7fc8a9', 0, 'amit'],
    ['u3', 'Chirag Desai', 'partner', 'gu', '#f2a65a', 0, 'chirag'],
    ['u4', 'Nilesh Patel', 'partner', 'gu', '#a3b8e8', 0, 'nilesh'],
    ['u5', 'Jignesh Patel', 'store', 'hi', '#d98cb3', 900, 'jignesh'],
    ['w1', 'Rameshbhai Patel', 'worker', 'en', '#8fd0c5', 700, 'ramesh'],
    ['w2', 'Sureshbhai Desai', 'worker', 'gu', '#9ccfe0', 650],
    ['w3', 'Mahesh Kumar', 'worker', 'gu', '#c3aed6', 650, 'mahesh'],
    ['w4', 'Dineshbhai Patel', 'worker', 'gu', '#b5d99c', 650],
    ['w5', 'Vijay Singh', 'worker', 'hi', '#f4b6a0', 750],
    ['w6', 'Anilbhai Patel', 'worker', 'gu', '#e7c87a', 650],
    ['w7', 'Rajesh Kumar', 'worker', 'hi', '#a8c5e8', 650],
    ['w8', 'Prakashbhai Patel', 'worker', 'gu', '#d6b4e0', 700],
    ['w9', 'Kamlesh Patel', 'worker', 'gu', '#9fd8b9', 650],
    ['w10', 'Hitesh Desai', 'worker', 'gu', '#f0c0c0', 600],
    ['w11', 'Bhaveshbhai Patel', 'worker', 'gu', '#c0d8f0', 600],
    ['w12', 'Sanjay Kumar', 'worker', 'hi', '#e0d0a0', 700],
    ['w13', 'Arvindbhai Patel', 'worker', 'gu', '#b0e0d0', 600],
    ['w14', 'Nareshbhai Patel', 'worker', 'gu', '#d0c0e8', 600],
  ];
  const S = {};
  const staff = people.map((p) => {
    const id = sid(); S[p[0]] = id;
    return { id, name: p[1], role: p[2], lang: p[3], phone: '', username: p[6] || null,
      login_email: p[6] ? p[6] + '@demo' : null, user_id: p[6] ? 'demo-' + p[6] : null, color: p[4],
      daily_wage: p[5], active: true, created_at: istIso(d('2026-11-01'), 9) };
  });

  const amc = {
    'M-01': ['2026-01-20', '2027-01-20', 0], 'M-02': ['2026-02-05', '2027-02-05', 0], 'M-03': ['2025-12-14', '2026-12-14', 1],
    'M-04': ['2026-01-08', '2027-01-08', 1], 'M-05': ['2025-12-28', '2026-12-28', 1], 'M-06': ['2026-03-01', '2027-03-01', 2],
    'M-07': ['2025-12-11', '2026-12-11', 0], 'M-08': ['2026-01-25', '2027-01-25', 2], 'M-09': ['2026-02-14', '2027-02-14', 2],
    'M-10': ['2025-12-22', '2026-12-22', 0], 'M-11': ['2026-01-30', '2027-01-30', 0], 'M-12': ['2025-12-06', '2026-12-06', 2],
    'M-13': ['2026-02-20', '2027-02-20', 1], 'M-14': ['2025-12-19', '2026-12-19', 0],
  };
  const agencies = [['Shree Machine Services', '9825000101'], ['Gujarat Loom Services', '9825000202'], ['Patel Engineering Works', '9825000303']];
  const mdefs = [
    ['M-01', 'typeExtruder', 1, 'running', ['w5', 'w12'], 'Shed 1'], ['M-02', 'typeExtruder', 2, 'running', ['w5', 'w7'], 'Shed 1'],
    ['M-03', 'typeCircularLoom', 1, 'running', ['w1', 'w2'], 'Shed 2'], ['M-04', 'typeCircularLoom', 2, 'down', ['w1', 'w4'], 'Shed 2'],
    ['M-05', 'typeCircularLoom', 3, 'running', ['w2', 'w9'], 'Shed 2'], ['M-06', 'typeFlatLoom', 1, 'running', ['w3', 'w13'], 'Shed 2'],
    ['M-07', 'typeLamination', 1, 'running', ['w6', 'w10'], 'Shed 3'], ['M-08', 'typeCutting', 1, 'due', ['w8', 'w11'], 'Shed 3'],
    ['M-09', 'typeCutting', 2, 'running', ['w8', 'w14'], 'Shed 3'], ['M-10', 'typeStitching', 1, 'running', ['w3', 'w6'], 'Shed 4'],
    ['M-11', 'typeStitching', 2, 'running', ['w11', 'w13'], 'Shed 4'], ['M-12', 'typePrinting', 1, 'running', ['w7', 'w10'], 'Shed 4'],
    ['M-13', 'typeWinding', 1, 'running', ['w9', 'w14'], 'Shed 1'], ['M-14', 'typeCompressor', 1, 'running', ['w12'], 'Utility'],
  ];
  const M = {};
  const machine_workers = [];
  const machines = mdefs.map((x) => {
    const id = mid(); M[x[0]] = id;
    const a = amc[x[0]];
    for (const w of x[4]) machine_workers.push({ machine_id: id, staff_id: S[w] });
    return { id, code: x[0], type: x[1], name: '', no: x[2], status: x[3], location: x[5], amc_agency: agencies[a[2]][0],
      amc_phone: agencies[a[2]][1], amc_last: d(a[0]), amc_due: d(a[1]), notes: '', active: true,
      created_at: istIso(d('2026-11-01'), 9) };
  });

  const wk = weekday(today);
  const tdefs = [
    ['M-03', 'taskCleaning', 'daily', 'w1', 1], ['M-03', 'taskThread', 'daily', 'w2', 1], ['M-04', 'taskCleaning', 'daily', 'w1', 0],
    ['M-04', 'taskGrease', 'weekly', 'w4', 0], ['M-01', 'taskOil', 'daily', 'w5', 1], ['M-01', 'taskCleaning', 'daily', 'w12', 1],
    ['M-02', 'taskOil', 'daily', 'w5', 0], ['M-06', 'taskCleaning', 'daily', 'w3', 0], ['M-06', 'taskBelt', 'daily', 'w3', 0],
    ['M-10', 'taskCleaning', 'daily', 'w3', 1], ['M-08', 'taskBlade', 'weekly', 'w8', 0], ['M-08', 'taskCleaning', 'daily', 'w11', 1],
    ['M-07', 'taskGrease', 'weekly', 'w6', 1], ['M-07', 'taskDust', 'daily', 'w10', 0], ['M-05', 'taskThread', 'daily', 'w2', 1],
    ['M-05', 'taskBearing', 'weekly', 'w9', 0], ['M-14', 'taskFilter', 'weekly', 'w12', 0], ['M-12', 'taskCleaning', 'daily', 'w7', 1],
    ['M-09', 'taskBolt', 'daily', 'w14', 0], ['M-11', 'taskChain', 'weekly', 'w13', 1], ['M-13', 'taskDust', 'daily', 'w9', 1],
    ['M-04', 'taskBearing', 'weekly', 'w1', 0], ['M-01', 'taskMotor', 'monthly', 'w5', 0], ['M-14', 'taskMotor', 'monthly', 'w12', 0],
  ];
  const task_templates = [], task_logs = [];
  for (const x of tdefs) {
    const id = tid();
    task_templates.push({ id, machine_id: M[x[0]], title_key: x[1], title: '', freq: x[2],
      weekday: x[2] === 'weekly' ? wk : null, monthday: x[2] === 'monthly' ? 5 : null, staff_id: S[x[3]], active: true,
      created_at: istIso(addDays(today, -20), 9) });
    if (x[4]) task_logs.push({ id: lid(), template_id: id, log_date: today, done_by: S[x[3]], done_at: istIso(today, 9, 15), note: '' });
    // history: last 12 days, about 9 in 10 done
    for (let i = 1; i <= 12; i++) {
      const day = addDays(today, -i);
      if (x[2] === 'weekly' && weekday(day) !== wk) continue;
      if (x[2] === 'monthly' && +day.slice(8) !== 5) continue;
      if (R() < 0.9) task_logs.push({ id: lid(), template_id: id, log_date: day, done_by: S[x[3]], done_at: istIso(day, 9, 30), note: '' });
    }
  }

  const pdefs = [
    ['p1', 'Shuttle (Loom)', 'A-1', 6, 4, 850], ['p2', 'Bearing 6204', 'A-2', 14, 6, 320],
    ['p3', 'Main Belt (V-Belt B-52)', 'B-1', 3, 4, 640], ['p4', 'Grease (1 kg tin)', 'B-3', 9, 5, 450],
    ['p5', 'Cutting Blade 8-inch', 'C-1', 11, 5, 280], ['p6', 'Stitching Needle Set', 'C-2', 22, 10, 150],
    ['p7', 'Heating Element 2 kW', 'D-1', 2, 2, 1750], ['p8', 'Gear Set (Loom)', 'A-3', 4, 2, 2400],
    ['p9', 'Air Filter (Compressor)', 'D-2', 7, 3, 390], ['p10', 'Machine Oil (1 litre)', 'B-2', 18, 8, 260],
    ['p11', 'Motor 3 HP', 'D-3', 1, 1, 11500], ['p12', 'Tension Spring Set', 'A-4', 16, 6, 120],
  ];
  const P = {}, cost = {};
  const parts = pdefs.map((x) => {
    const id = pid(); P[x[0]] = id; cost[x[0]] = x[5];
    return { id, name: x[1], rack: x[2], stock: x[3], min_stock: x[4], cost: x[5], unit: x[0] === 'p10' ? 'litre' : 'pc',
      active: true, created_at: istIso(d('2026-11-01'), 9) };
  });

  const bdefs = [
    ['M-04', '2026-12-10', 'probShuttle', 'ongoing', [['p1', 1]], null, 'w1', null, 11],
    ['M-05', '2026-12-08', 'probBearing', 'resolved', [['p2', 2]], 3, 'w9', 'w9', 10],
    ['M-08', '2026-12-05', 'probBlade', 'resolved', [['p5', 1]], 1, 'w8', 'w8', 14],
    ['M-02', '2026-11-27', 'probBelt', 'resolved', [['p3', 1]], 2, 'w5', 'w5', 9],
    ['M-10', '2026-11-24', 'probNeedle', 'resolved', [['p6', 1]], 1, 'w3', 'w3', 16],
    ['M-07', '2026-11-12', 'probHeater', 'resolved', [['p7', 1]], 5, 'w6', 'w6', 10],
    ['M-01', '2026-10-30', 'probMotor', 'resolved', [['p11', 1]], 8, 'w12', 'w5', 8],
    ['M-09', '2026-12-09', null, 'resolved', [], 2, 'w14', 'w8', 15],
  ];
  const breakdowns = [], part_moves = [];
  for (const b of bdefs) {
    const id = bid(); const date = d(b[1]);
    const rep = istIso(date, b[8], 0);
    const res = b[5] != null ? new Date(new Date(rep).getTime() + b[5] * 3600000).toISOString() : null;
    breakdowns.push({ id, machine_id: M[b[0]], reported_at: rep, report_date: date, problem_key: b[2], problem: '',
      part_needed_id: b[3] === 'ongoing' && b[4][0] ? P[b[4][0][0]] : null, photo_path: null, status: b[3],
      reported_by: S[b[6]], fixed_by: b[7] ? S[b[7]] : null, resolved_at: res, fix_note: '', downtime_hours: b[5] });
    if (b[3] === 'resolved') for (const pp of b[4]) {
      part_moves.push({ id: vid(), part_id: P[pp[0]], kind: 'issue', qty: pp[1], unit_cost: cost[pp[0]], machine_id: M[b[0]],
        issued_to: S[b[7]], breakdown_id: id, by_staff: S.u5, move_date: date, note: '', created_at: res });
    }
  }
  // routine issues + stock received
  const extra = [['p4', 'M-07', 'w6', '2026-12-03', 1], ['p1', 'M-03', 'w2', '2026-11-18', 1], ['p10', 'M-01', 'w12', '2026-11-15', 2],
    ['p10', 'M-02', 'w5', '2026-12-09', 1], ['p9', 'M-14', 'w12', '2026-12-02', 1]];
  for (const e of extra) {
    part_moves.push({ id: vid(), part_id: P[e[0]], kind: 'issue', qty: e[4], unit_cost: cost[e[0]], machine_id: M[e[1]],
      issued_to: S[e[2]], breakdown_id: null, by_staff: S.u5, move_date: d(e[3]), note: '', created_at: istIso(d(e[3]), 11) });
  }
  for (const r of [['p2', '2026-12-01', 10], ['p6', '2026-12-01', 12], ['p10', '2026-11-20', 10]]) {
    part_moves.push({ id: vid(), part_id: P[r[0]], kind: 'receive', qty: r[2], unit_cost: cost[r[0]], machine_id: null,
      issued_to: null, breakdown_id: null, by_staff: S.u5, move_date: d(r[1]), note: '', created_at: istIso(d(r[1]), 12) });
  }

  const amc_logs = machines.map((m, i) => ({ id: aid(), machine_id: m.id, done_date: m.amc_last, agency: m.amc_agency,
    cost: 3500 + (i % 5) * 1000, note: '', by_staff: S.u1, created_at: istIso(m.amc_last, 12) }));

  // attendance: from the 1st of last month... keep it short: last 25 days + today (partly marked)
  const attendance = [];
  const crew = staff.filter((x) => x.role !== 'partner');
  for (let i = 25; i >= 1; i--) {
    const day = addDays(today, -i);
    if (weekday(day) === 0) continue; // Sunday off
    for (const x of crew) {
      const r = R();
      const status = r < 0.86 ? 'P' : r < 0.91 ? 'H' : r < 0.96 ? 'A' : 'L';
      const inn = status === 'P' || status === 'H' ? '08:0' + Math.floor(R() * 10) : null;
      const out = status === 'P' ? (R() < 0.2 ? '21:00' : '20:00') : status === 'H' ? '14:00' : null;
      attendance.push({ id: att(), staff_id: x.id, att_date: day, status, in_time: inn, out_time: out,
        ot_hours: out === '21:00' ? 1 : 0, marked_by: S.u5, note: '', updated_at: istIso(day, 20) });
    }
  }
  crew.slice(0, 13).forEach((x, i) => {
    attendance.push({ id: att(), staff_id: x.id, att_date: today, status: i === 4 ? 'L' : 'P', in_time: i === 4 ? null : '08:0' + (i % 9),
      out_time: null, ot_hours: 0, marked_by: S.u5, note: '', updated_at: istIso(today, 8, 30) });
  });

  return {
    settings: { id: 1, factory_name: 'Green Net & Tarpaulin', address: 'GIDC Estate, Gujarat', shift_text: 'Shift A · 8 AM – 8 PM' },
    staff, machines, machine_workers, task_templates, task_logs, parts, part_moves, breakdowns, amc_logs, attendance,
  };
}
export { monthOf };
