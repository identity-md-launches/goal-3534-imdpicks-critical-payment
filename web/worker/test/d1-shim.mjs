// The subset of the Cloudflare D1 API the Worker uses, on node:sqlite (an in-memory SQLite, as D1 is SQLite).
import { DatabaseSync } from "node:sqlite";

export function d1() {
  const db = new DatabaseSync(":memory:");
  const norm = (v) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v);
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...v) => stmt(sql, v.map(norm)),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
  });
  // D1 batch(): one transaction; any failing statement rolls the whole batch back.
  const batch = async (stmts) => {
    db.exec("BEGIN");
    try { const out = stmts.map((s) => ({ meta: { changes: Number(db.prepare(s.sql).run(...s.args).changes) } })); db.exec("COMMIT"); return out; }
    catch (e) { db.exec("ROLLBACK"); throw e; }
  };
  return { prepare: (sql) => stmt(sql), exec: async (sql) => db.exec(sql), batch, raw: db };
}
