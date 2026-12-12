// A small stand-in for Cloudflare D1, built on Node's own SQLite, so the server can be tested here.
import { DatabaseSync } from 'node:sqlite';

export function createD1(file = ':memory:') {
  const db = new DatabaseSync(file);
  const plain = (r) => (r ? Object.assign({}, r) : null);
  function stmt(sql, params) {
    return {
      sql, params,
      bind: (...p) => stmt(sql, p),
      async all() { return { success: true, results: db.prepare(sql).all(...params).map(plain), meta: {} }; },
      async first(col) { const r = plain(db.prepare(sql).get(...params)); return col ? (r ? r[col] : null) : r; },
      async run() { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
      _exec() { const st = db.prepare(sql); return /^\s*(select|with)/i.test(sql) ? { results: st.all(...params).map(plain) } : (st.run(...params), { results: [] }); },
    };
  }
  return {
    prepare: (sql) => stmt(sql, []),
    async batch(list) {
      db.exec('BEGIN');
      try { const out = list.map((s) => s._exec()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw new Error('D1_ERROR: ' + e.message); }
    },
    _raw: db,
  };
}
