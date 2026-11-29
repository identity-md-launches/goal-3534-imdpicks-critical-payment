/**
 * Scheduled ingestion. `node server/knowledge/ingest.ts [--once] [--interval-ms=900000] [--db=./imd-picks-data/knowledge.db] [--port=8788]`
 * Each pass, for every league: fetch (timeout, 3 attempts with exponential back-off), normalize, upsert participants
 * and events with stable ids, store schedule/odds/result observations with provenance (deduplicated by content
 * hash), record the run in ingest_runs, and report missing/stale data. A failing league never stops the others.
 * Optional read-only API: /k/health, /k/events?sport=&days=, /k/events/<id>, /k/freshness.
 */
import http from "node:http";
import { openDb, upsertSource, upsertParticipant, upsertEvent, observe, freshness, type Db } from "./store.ts";
import { LEAGUES, SOURCES, espnScoreboardUrl, parseEspn, type League } from "./sources.ts";
import { evaluateModels, settlePredictions } from "./track.ts";

export async function fetchJson(url: string, fetcher: typeof fetch = fetch, attempts = 3) {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetcher(url, { signal: AbortSignal.timeout(20_000), headers: { accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { json: await r.json(), attempts: i + 1 };
    } catch (e) { last = e; if (i < attempts - 1) await new Promise((res) => setTimeout(res, 500 * 2 ** i)); }
  }
  throw Object.assign(new Error(`fetch failed after ${attempts} attempts: ${String((last as Error)?.message ?? last)}`), { attempts });
}

export async function ingestLeague(db: Db, l: League, fetcher: typeof fetch = fetch, now = Date.now()) {
  const url = espnScoreboardUrl(l);
  const run = db.prepare("INSERT INTO ingest_runs (source_id, target, started_at) VALUES ('espn-site', ?, ?)").run(`${l.sport}/${l.league}`, now);
  const runId = Number(run.lastInsertRowid);
  try {
    const { json, attempts } = await fetchJson(url, fetcher);
    const p = parseEspn(json, l);
    // Events present but none parsed is a feed-shape failure, not an empty schedule: the run is recorded as failed.
    if (p.shape === "unsupported") throw Object.assign(new Error(`unsupported scoreboard shape: ${p.envelopes} envelopes, 0 competitions parsed`), { attempts });
    let inserted = 0, dup = 0;
    db.exec("BEGIN");
    for (const e of p.events) {
      const id = `${l.sport}:espn:${e.key}`;
      upsertEvent(db, { id, sport: l.sport, league: l.league, name: e.name, startAt: e.startAt, status: e.status, venue: e.venue, source: "espn-site" }, now);
      for (const s of e.sides) {
        const pid = upsertParticipant(db, { sport: l.sport, source: "espn", key: s.key, kind: s.kind, name: s.name, short: s.short }, now);
        db.prepare("INSERT INTO event_participants (event_id, participant_id, side, record) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET record = excluded.record").run(id, pid, s.side, s.record ?? null);
      }
      const add = (kind: string, payload: unknown) => (observe(db, { kind, eventId: id, source: "espn-site", url, payload }, now) ? inserted++ : dup++);
      add("schedule", { startAt: e.startAt, status: e.status, venue: e.venue ?? null });
      if (e.odds) add("odds", { provider: e.odds.provider?.name ?? null, details: e.odds.details ?? null, overUnder: e.odds.overUnder ?? null, moneyline: e.odds.moneyline ?? null, homeML: e.odds.homeTeamOdds?.moneyLine ?? null, awayML: e.odds.awayTeamOdds?.moneyLine ?? null });
      if (e.final) add("result", { sides: e.sides.map((s) => ({ key: s.key, score: s.score ?? null, winner: s.winner ?? null })) });
    }
    db.exec("COMMIT");
    db.prepare("UPDATE ingest_runs SET finished_at = ?, ok = 1, attempts = ?, inserted = ?, duplicates = ? WHERE id = ?").run(Date.now(), attempts, inserted, dup, runId);
    return { league: l.league, ok: true, shape: p.shape, events: p.events.length, inserted, duplicates: dup };
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* no open transaction */ }
    db.prepare("UPDATE ingest_runs SET finished_at = ?, ok = 0, attempts = ?, error = ? WHERE id = ?").run(Date.now(), (e as { attempts?: number }).attempts ?? 1, String((e as Error).message), runId);
    return { league: l.league, ok: false, error: String((e as Error).message) };
  }
}

export async function pass(db: Db, fetcher: typeof fetch = fetch, leagues = LEAGUES) {
  for (const s of SOURCES) upsertSource(db, s);
  const out = [];
  for (const l of leagues) out.push(await ingestLeague(db, l, fetcher));
  // Continuous learning: settle registered predictions against the provenance-stamped results just ingested, then
  // evaluate every model version chronologically (cutoff = now) and persist the decision.
  const settled = settlePredictions(db, Date.now());
  const evaluated = evaluateModels(db, Date.now());
  return Object.assign(out, { settled, evaluated });
}

export function api(db: Db) {
  return http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    const send = (c: number, b: unknown) => { res.writeHead(c, { "content-type": "application/json", "access-control-allow-origin": "*" }); res.end(JSON.stringify(b)); };
    if (req.method !== "GET") return send(405, { error: "read-only" });
    if (u.pathname === "/k/health") {
      const last = db.prepare("SELECT target, MAX(started_at) AS at, ok, error FROM ingest_runs GROUP BY target").all();
      return send(200, { runs: last });
    }
    if (u.pathname === "/k/freshness") return send(200, freshness(db, Date.now()));
    if (u.pathname === "/k/events") {
      const days = Math.min(30, Number(u.searchParams.get("days") ?? 7));
      const sport = u.searchParams.get("sport");
      const rows = db.prepare(`SELECT * FROM events WHERE start_at > ? AND start_at < ? ${sport ? "AND sport = ?" : ""} ORDER BY start_at`).all(...[Date.now() - 864e5, Date.now() + days * 864e5, ...(sport ? [sport] : [])]);
      return send(200, rows);
    }
    const m = u.pathname.match(/^\/k\/events\/(.+)$/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      const ev = db.prepare("SELECT * FROM events WHERE id = ?").get(id);
      if (!ev) return send(404, { error: "unknown event" });
      return send(200, { event: ev, participants: db.prepare("SELECT p.*, ep.side, ep.record FROM event_participants ep JOIN participants p ON p.id = ep.participant_id WHERE ep.event_id = ?").all(id),
        observations: db.prepare("SELECT kind, source_id, source_url, observed_at, fetched_at, stale_after, payload FROM observations WHERE event_id = ? ORDER BY fetched_at DESC LIMIT 200").all(id),
        conflicts: db.prepare("SELECT * FROM conflicts WHERE event_id = ?").all(id) });
    }
    send(404, { error: "not found" });
  });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
  const db = openDb(arg("db", "./imd-picks-data/knowledge.db"));
  const port = Number(arg("port", "0"));
  if (port) api(db).listen(port);
  const loop = async () => { const r = await pass(db); console.log(JSON.stringify({ at: new Date().toISOString(), r })); };
  await loop();
  if (!process.argv.includes("--once")) setInterval(loop, Number(arg("interval-ms", "900000")));
}
