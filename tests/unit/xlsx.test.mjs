// The Excel export must be a real .xlsx that Excel / Google Sheets / openpyxl can open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'fs';
import { execFileSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { buildXlsx } from '../../src/io.js';

test('buildXlsx makes a file openpyxl can read, with numbers kept as numbers', async () => {
  const blob = buildXlsx([{ name: 'Parts / Store', rows: [['Part', 'Qty', 'Cost ₹'], ['Bearing 6204 <A&B>', 4, 1280.5], ['मोटर', 1, 11500]] }]);
  const buf = Buffer.from(blob);
  assert.equal(buf.slice(0, 2).toString(), 'PK');
  const dir = mkdtempSync(join(tmpdir(), 'xl-')); const f = join(dir, 't.xlsx');
  writeFileSync(f, buf);
  let out;
  try {
    out = execFileSync('python3', ['-I', '-W', 'error', '-c', 'import openpyxl,sys,json; ws=openpyxl.load_workbook(sys.argv[1]).worksheets[0]; print(json.dumps([ws.title,[[c.value for c in r] for r in ws.iter_rows()]]))', f]).toString();
  } catch (e) { if (/No module named/.test(String(e.stderr))) return; throw e; }
  const [title, rows] = JSON.parse(out);
  assert.equal(title, 'Parts   Store');
  assert.deepEqual(rows[1], ['Bearing 6204 <A&B>', 4, 1280.5]);
  assert.deepEqual(rows[2], ['मोटर', 1, 11500]);
});
