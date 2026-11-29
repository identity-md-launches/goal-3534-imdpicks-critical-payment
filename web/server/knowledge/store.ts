/**
 * Knowledge-engine storage: SQLite through Node's built-in node:sqlite (Node 22.5+; no native dependency),
 * forward-only migrations from ./migrations, provenance-keeping upserts, dedupe, conflict detection and freshness.
 */
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type Db = InstanceType<typeof DatabaseSync>;
const MIG_DIR = path.join(path.dirname(new URL(import.meta.url).pathname), "migrations");

export function openDb(file: string): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);");
  const done = new Set((db.prepare("SELECT name FROM schema_migrations").all() as { name: string }[]).map((r) => r.name));
  for (const f of fs.readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    db.exec("BEGIN");
    try { db.exec(fs.readFileSync(path.join(MIG_DIR, f), "utf8")); db.prepare("INSERT INTO schema_migrations VALUES (?, ?)").run(f, Date.now()); db.exec("COMMIT"); }
    catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  return db;
}

/** Freshness horizon per kind (ms): odds and lineups go stale fast, schedules and rankings slowly. */
export const STALE_MS: Record<string, number> = {
  odds: 15 * 60_000, lineup: 30 * 60_000, injury: 6 * 3600_000, news: 6 * 3600_000, schedule: 12 * 3600_000,
  result: 365 * 864e5, stats: 24 * 3600_000, ranking: 7 * 864e5, performance: 365 * 864e5,
};
export const hashOf = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

export function upsertSource(db: Db, s: { id: string; name: string; url: string; permission: string; needsKey?: boolean }) {
  db.prepare("INSERT INTO sources (id, name, url, permission, needs_key) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, url=excluded.url, permission=excluded.permission, needs_key=excluded.needs_key")
    .run(s.id, s.name, s.url, s.permission, s.needsKey ? 1 : 0);
}
export function upsertParticipant(db: Db, p: { sport: string; source: string; key: string; kind: string; name: string; short?: string }, now: number) {
  // Scoped by sport and kind (migration 002): providers reuse numeric ids across leagues.
  const alias = db.prepare("SELECT participant_id FROM participant_aliases WHERE source_id = ? AND sport = ? AND kind = ? AND source_key = ?").get(p.source, p.sport, p.kind, p.key) as { participant_id: string } | undefined;
  const id = alias?.participant_id ?? `${p.sport}:${p.source}:${p.key}`;
  db.prepare("INSERT INTO participants (id, sport, kind, name, short_name, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, short_name=excluded.short_name, last_seen=excluded.last_seen")
    .run(id, p.sport, p.kind, p.name, p.short ?? null, now, now);
  db.prepare("INSERT OR IGNORE INTO participant_aliases (source_id, sport, kind, source_key, participant_id) VALUES (?, ?, ?, ?, ?)").run(p.source, p.sport, p.kind, p.key, id);
  return id;
}
/** Upserts an event; a start time that differs from another source's record of the same id is logged as a conflict. */
export function upsertEvent(db: Db, e: { id: string; sport: string; league: string; name: string; startAt: number; status: string; venue?: string; source: string }, now: number) {
  const prev = db.prepare("SELECT start_at, source_id FROM events WHERE id = ?").get(e.id) as { start_at: number; source_id: string } | undefined;
  if (prev && prev.source_id !== e.source && Math.abs(prev.start_at - e.startAt) > 60_000) {
    db.prepare("INSERT INTO conflicts (event_id, field, a_source, a_value, b_source, b_value, detected_at) VALUES (?, 'start_at', ?, ?, ?, ?, ?)").run(e.id, prev.source_id, String(prev.start_at), e.source, String(e.startAt), now);
  }
  db.prepare("INSERT INTO events (id, sport, league, name, start_at, status, venue, source_id, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, start_at=excluded.start_at, status=excluded.status, venue=excluded.venue, source_id=excluded.source_id, fetched_at=excluded.fetched_at")
    .run(e.id, e.sport, e.league, e.name, e.startAt, e.status, e.venue ?? null, e.source, now);
}
/**
 * Stores one observation once (same kind/entity/source/content = duplicate). Returns whether it was new.
 * A duplicate is not a new row, but it IS a confirmation: the first fetch time stays as history (fetched_at) and the
 * latest successful confirmation (confirmed_at) and the freshness horizon move forward.
 */
export function observe(db: Db, o: { kind: string; eventId?: string; participantId?: string; source: string; url: string; observedAt?: number; payload: unknown }, now: number): boolean {
  const h = hashOf(o.payload);
  const until = now + (STALE_MS[o.kind] ?? 3600_000);
  const r = db.prepare("INSERT OR IGNORE INTO observations (kind, event_id, participant_id, source_id, source_url, observed_at, fetched_at, stale_after, payload, hash, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(o.kind, o.eventId ?? "", o.participantId ?? "", o.source, o.url, o.observedAt ?? now, now, until, JSON.stringify(o.payload), h, now);
  if (Number(r.changes) > 0) return true;
  db.prepare("UPDATE observations SET confirmed_at = MAX(COALESCE(confirmed_at, fetched_at), ?), stale_after = MAX(stale_after, ?) WHERE kind = ? AND event_id = ? AND participant_id = ? AND source_id = ? AND hash = ?")
    .run(now, until, o.kind, o.eventId ?? "", o.participantId ?? "", o.source, h);
  return false;
}
/** Per upcoming event: which kinds are present, their latest fetch time, and which are missing or stale. */
export function freshness(db: Db, now: number, horizonMs = 7 * 864e5) {
  const evs = db.prepare("SELECT id, sport, name, start_at FROM events WHERE start_at > ? AND start_at < ? ORDER BY start_at").all(now, now + horizonMs) as { id: string; sport: string; name: string; start_at: number }[];
  const want = ["schedule", "odds", "injury", "lineup", "stats"];
  return evs.map((e) => {
    const rows = db.prepare("SELECT kind, MAX(COALESCE(confirmed_at, fetched_at)) AS at, MAX(stale_after) AS until FROM observations WHERE event_id = ? GROUP BY kind").all(e.id) as { kind: string; at: number; until: number }[];
    const by = Object.fromEntries(rows.map((r) => [r.kind, r]));
    return { ...e, missing: want.filter((k) => !by[k]), stale: rows.filter((r) => r.until < now).map((r) => r.kind), latest: Object.fromEntries(rows.map((r) => [r.kind, r.at])) };
  });
}
