// V8.1 knowledge-engine regressions: sport/kind-scoped provider aliases (and the migration that splits merged rows),
// confirmation-time freshness, ESPN tennis groupings, and the prediction/settlement/evaluation writer.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDb, observe, upsertEvent, upsertParticipant, upsertSource, freshness } from "../server/knowledge/store.ts";
import { parseEspn } from "../server/knowledge/sources.ts";
import { pass as ingest } from "../server/knowledge/ingest.ts";
import { registerReport, settlePredictions, evaluateModels, MIN_EVAL } from "../server/knowledge/track.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");

test("ESPN team id 1 in NBA and NFL stays two participants", () => {
  const db = openDb(":memory:");
  const a = upsertParticipant(db, { sport: "nba", source: "espn", key: "1", kind: "team", name: "Atlanta Hawks" }, NOW);
  const b = upsertParticipant(db, { sport: "nfl", source: "espn", key: "1", kind: "team", name: "Atlanta Falcons" }, NOW);
  assert.notEqual(a, b);
  assert.deepEqual(db.prepare("SELECT id, sport, name FROM participants ORDER BY id").all().map((r) => ({ ...r })), [
    { id: "nba:espn:1", sport: "nba", name: "Atlanta Hawks" }, { id: "nfl:espn:1", sport: "nfl", name: "Atlanta Falcons" }]);
  assert.equal(upsertParticipant(db, { sport: "nba", source: "espn", key: "1", kind: "team", name: "Atlanta Hawks" }, NOW), a, "stable on re-ingest");
});

test("migration 002 splits participants an earlier version merged across sports", () => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "imd-k-"));
  const file = path.join(dir, "k.db");
  // Build a v1 database exactly as the old code left it: one alias (espn,1) -> nba:espn:1 named Falcons, linked to an NFL event.
  const raw = new DatabaseSync(file);
  raw.exec("CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);");
  raw.exec(fs.readFileSync(new URL("../server/knowledge/migrations/001_init.sql", import.meta.url), "utf8"));
  raw.prepare("INSERT INTO schema_migrations VALUES ('001_init.sql', 0)").run();
  raw.exec(`INSERT INTO sources VALUES ('espn-site','ESPN','u','public-terms-unverified',0);
    INSERT INTO participants VALUES ('nba:espn:1','nba','team','Atlanta Falcons',NULL,1,2);
    INSERT INTO participant_aliases VALUES ('espn','1','nba:espn:1');
    INSERT INTO events VALUES ('nba:espn:10','nba','NBA','Hawks game',5,'pre',NULL,'espn-site',1);
    INSERT INTO events VALUES ('nfl:espn:20','nfl','NFL','Falcons game',5,'pre',NULL,'espn-site',1);
    INSERT INTO event_participants VALUES ('nba:espn:10','nba:espn:1','home',NULL);
    INSERT INTO event_participants VALUES ('nfl:espn:20','nba:espn:1','home',NULL);`);
  raw.close();
  const db = openDb(file);
  assert.equal(db.prepare("SELECT participant_id FROM event_participants WHERE event_id = 'nfl:espn:20'").get().participant_id, "nfl:espn:1");
  assert.equal(db.prepare("SELECT participant_id FROM event_participants WHERE event_id = 'nba:espn:10'").get().participant_id, "nba:espn:1");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM participant_aliases").get().n, 2);
  // The next ingest rewrites the NBA row's name from the provider.
  upsertParticipant(db, { sport: "nba", source: "espn", key: "1", kind: "team", name: "Atlanta Hawks" }, NOW);
  assert.equal(db.prepare("SELECT name FROM participants WHERE id = 'nba:espn:1'").get().name, "Atlanta Hawks");
  assert.equal(db.prepare("SELECT name FROM participants WHERE id = 'nfl:espn:1'").get().name, "Atlanta Falcons");
});

test("a confirmed duplicate odds payload is fresh: one row, first fetch kept, confirmation time current", () => {
  const db = openDb(":memory:");
  upsertSource(db, { id: "a", name: "A", url: "u", permission: "test" });
  upsertEvent(db, { id: "e1", sport: "nba", league: "NBA", name: "x", startAt: NOW + 864e5, status: "pre", source: "a" }, NOW);
  assert.equal(observe(db, { kind: "odds", eventId: "e1", source: "a", url: "u", payload: { total: 218.5 } }, NOW), true);
  const later = NOW + 16 * 60_000;
  assert.equal(observe(db, { kind: "odds", eventId: "e1", source: "a", url: "u", payload: { total: 218.5 } }, later), false);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM observations").get().n, 1);
  assert.equal(db.prepare("SELECT fetched_at FROM observations").get().fetched_at, NOW, "history keeps the first observation");
  const f = freshness(db, later)[0];
  assert.equal(f.latest.odds, later); assert.ok(!f.stale.includes("odds"));
});

const tennis = { events: [{ id: "713-2026", name: "ATP Finals", date: "2026-11-15T00:00Z", groupings: [
  { grouping: { slug: "mens-singles" }, competitions: [
    { id: "170001", date: "2026-11-16T13:00Z", status: { type: { name: "STATUS_SCHEDULED" } }, competitors: [{ athlete: { id: "11", displayName: "Player A" } }, { athlete: { id: "12", displayName: "Player B" } }] },
    { id: "170002", date: "2026-11-16T19:00Z", status: { type: { name: "STATUS_FINAL", completed: true } }, competitors: [{ athlete: { id: "13", displayName: "Player C" }, winner: true }, { athlete: { id: "14", displayName: "Player D" }, winner: false }] },
    { id: "170002", date: "2026-11-16T19:00Z", status: { type: { name: "STATUS_FINAL", completed: true } }, competitors: [{ athlete: { id: "13", displayName: "Player C" } }, { athlete: { id: "14", displayName: "Player D" } }] }] },
  { grouping: { slug: "mens-doubles" }, competitions: [
    { id: "170100", date: "2026-11-16T11:00Z", status: { type: { name: "STATUS_SCHEDULED" } }, competitors: [{ team: { id: "t1", displayName: "Pair 1" } }, { team: { id: "t2", displayName: "Pair 2" } }] }] }] }] };
test("ESPN tennis groupings[].competitions are parsed and deduplicated; unsupported shapes are flagged", async () => {
  const L = { sport: "tennis", league: "ATP", path: "tennis/atp" };
  const p = parseEspn(tennis, L);
  assert.equal(p.shape, "ok"); assert.equal(p.events.length, 3, "two singles (one duplicate dropped) and one doubles match");
  assert.deepEqual(p.events.map((e) => e.key), ["713-2026-170001", "713-2026-170002", "713-2026-170100"]);
  assert.equal(p.events[1].final, true);
  assert.equal(parseEspn({ events: [] }, L).shape, "empty");
  assert.equal(parseEspn({ events: [{ id: "x", groupings: [{ nothing: true }] }] }, L).shape, "unsupported");
  const db = openDb(":memory:");
  const ok = await ingest(db, async () => ({ ok: true, json: async () => tennis }), [L]);
  assert.equal(ok[0].ok, true); assert.equal(ok[0].events, 3);
  const bad = await ingest(db, async () => ({ ok: true, json: async () => ({ events: [{ id: "x", groupings: [{}] }] }) }), [L]);
  assert.equal(bad[0].ok, false, "a feed whose shape is not understood is a failed run, not an empty success");
});

const rep = (eventId, start, p = 0.6, extra = {}) => ({ schema: "imd-picks.report/3", reportId: "r", modelVersion: "m1", createdAt: "x",
  event: { id: eventId, sport: "nba", name: "A at B", start, participants: [{ id: "nba:espn:1", name: "A" }, { id: "nba:espn:2", name: "B" }] },
  markets: [{ id: "ml", kind: "moneyline", label: "Winner", settlement: "official", outcomes: [{ id: "nba:espn:1", label: "A", p, interval: [0, 1], noVig: 0.55 }, { id: "nba:espn:2", label: "B", p: 1 - p, interval: [0, 1], noVig: 0.45 }],
    mostLikely: p >= 0.5 ? "nba:espn:1" : "nba:espn:2", bestValue: null, confidence: "medium", evidenceQuality: "moderate", verdict: "probability-only", supporting: ["a"], opposing: ["b"], risks: ["c"] }],
  sources: [{ url: "u", fetchedAt: "x", kind: "odds" }], agents: [{ role: "critic", model: "m", participated: true }], timing: "pre-event", disclaimer: "d", ...extra });
test("verified on-time reports become immutable predictions, settle from ingested results, and are evaluated", () => {
  const db = openDb(":memory:");
  upsertSource(db, { id: "espn-site", name: "E", url: "u", permission: "test" });
  const start = NOW + 3600_000;
  upsertEvent(db, { id: "nba:espn:401", sport: "nba", league: "NBA", name: "A at B", startAt: start, status: "pre", source: "espn-site" }, NOW);
  const r1 = registerReport(db, [rep("nba:espn:401", new Date(start).toISOString())], { requestId: "0xAB", resultHash: "0x01", confirmedAtMs: NOW, late: false });
  assert.equal(r1.inserted, 1);
  assert.equal(registerReport(db, [rep("nba:espn:401", new Date(start).toISOString())], { requestId: "0xab", resultHash: "0x01", confirmedAtMs: NOW, late: false }).inserted, 0, "stable id: idempotent");
  assert.equal(registerReport(db, [rep("nba:espn:401", new Date(start).toISOString())], { requestId: "0xcd", resultHash: "0x02", confirmedAtMs: start + 1, late: false }).inserted, 0, "confirmed after start: never pre-event");
  assert.equal(registerReport(db, [rep("nba:espn:401", new Date(start).toISOString())], { requestId: "0xef", resultHash: "0x03", confirmedAtMs: NOW, late: true }).inserted, 0, "escrow Late: outside the record");
  assert.equal(settlePredictions(db, start + 1).waiting, 1, "no result yet");
  observe(db, { kind: "result", eventId: "nba:espn:401", source: "espn-site", url: "https://site.api.espn.com/x", payload: { sides: [{ key: "1", score: "110", winner: true }, { key: "2", score: "100", winner: false }] } }, start + 3 * 3600_000);
  assert.equal(settlePredictions(db, start + 4 * 3600_000).settled, 1);
  const s = db.prepare("SELECT * FROM settlements").get();
  assert.equal(s.result, "win"); assert.match(s.result_source, /espn-site https:\/\/site.api.espn.com\/x fetched/);
  const ev = evaluateModels(db, start + 5 * 3600_000);
  assert.deepEqual(ev, [{ version: "m1", n: 1, decision: "insufficient-sample" }]);
  const row = db.prepare("SELECT * FROM model_evaluations").get();
  assert.equal(row.n, 1); assert.equal(row.baseline_n, 1); assert.ok(Math.abs(row.brier - 0.16) < 1e-9); assert.equal(MIN_EVAL, 50);
  assert.equal(evaluateModels(db, start - 1).length, 0, "nothing settled before the cutoff: no leakage");
});

// V9.1: the reviewer's reproduction. Model, bookmaker and prior model are scored on the same paired rows only.
test("promotion compares candidate, bookmaker and prior model on the same paired holdout", () => {
  const db = openDb(":memory:");
  const T0 = NOW - 400 * 3600_000;
  const put = (v, i, p, mp, res) => {
    const pid = `${v}:${i}`;
    db.prepare("INSERT INTO predictions (id, event_id, market, outcome, probability, model_version, report_hash, recorded_at, event_start, market_p) VALUES (?, ?, 'ml', 'home', ?, ?, '0x01', ?, ?, ?)")
      .run(pid, `nba:espn:${1000 + i}`, p, v, T0 + i * 60_000, T0 + i * 60_000 + 3600_000, mp);
    db.prepare("INSERT INTO settlements (prediction_id, result, result_source, known_at) VALUES (?, ?, 'espn-site test', ?)").run(pid, res, T0 + i * 60_000 + 4 * 3600_000);
  };
  for (let i = 0; i < 50; i++) put("cand", i, 0.70, 0.50, "loss");     // priced: the model loses to the book
  for (let i = 50; i < 100; i++) put("cand", i, 0.99, null, "win");     // unpriced: must not count for either side
  let ev = evaluateModels(db, NOW);
  assert.deepEqual(ev, [{ version: "cand", n: 50, decision: "kept" }], "withheld: paired Brier 0.49 vs book 0.25");
  let row = db.prepare("SELECT * FROM model_evaluations WHERE version = 'cand' ORDER BY id DESC").get();
  assert.equal(row.n, 50); assert.equal(row.baseline_n, 50);
  assert.ok(Math.abs(row.brier - 0.49) < 1e-9, String(row.brier)); assert.ok(Math.abs(row.baseline_brier - 0.25) < 1e-9);
  assert.equal(db.prepare("SELECT promoted FROM model_versions WHERE version = 'cand'").get().promoted, 0);

  // A model that beats the book on 50 paired rows is promoted; a later one is compared with it on the SAME rows.
  const db2 = openDb(":memory:");
  const put2 = (v, i, p, mp, res, at = T0 + i * 60_000) => {
    const pid = `${v}:${i}`;
    db2.prepare("INSERT INTO predictions (id, event_id, market, outcome, probability, model_version, report_hash, recorded_at, event_start, market_p) VALUES (?, ?, 'ml', 'home', ?, ?, '0x01', ?, ?, ?)")
      .run(pid, `nba:espn:${2000 + i}`, p, v, at, at + 3600_000, mp);
    db2.prepare("INSERT INTO settlements (prediction_id, result, result_source, known_at) VALUES (?, ?, 'espn-site test', ?)").run(pid, res, at + 4 * 3600_000);
  };
  for (let i = 0; i < 60; i++) put2("m1", i, 0.8, 0.6, "win");
  assert.deepEqual(evaluateModels(db2, NOW), [{ version: "m1", n: 60, decision: "promoted" }]);
  for (let i = 0; i < 60; i++) put2("m2", i, 0.7, 0.6, "win", T0 + i * 60_000 + 1000); // beats the book, loses to m1
  for (let i = 60; i < 120; i++) put2("m2", i, 0.99, 0.6, "win");                    // m1 never predicted these
  ev = evaluateModels(db2, NOW).find((x) => x.version === "m2");
  assert.deepEqual(ev, { version: "m2", n: 60, decision: "kept" }, "only the 60 rows both models predicted count, and m1 is better there");
  row = db2.prepare("SELECT * FROM model_evaluations WHERE version = 'm2' ORDER BY id DESC").get();
  assert.equal(row.prior_version, "m1"); assert.ok(Math.abs(row.prior_brier - 0.04) < 1e-9); assert.ok(Math.abs(row.brier - 0.09) < 1e-9);
  // Below MIN_EVAL paired rows nothing is promoted, however good the unpaired record looks.
  const db3 = openDb(":memory:");
  for (let i = 0; i < 49; i++) { const pid = `x:${i}`; db3.prepare("INSERT INTO predictions (id, event_id, market, outcome, probability, model_version, report_hash, recorded_at, event_start, market_p) VALUES (?, ?, 'ml', 'home', 0.9, 'x', '0x01', ?, ?, 0.5)").run(pid, `e${i}`, T0, T0 + 1); db3.prepare("INSERT INTO settlements VALUES (?, 'win', 's', ?)").run(pid, T0 + 2); }
  assert.deepEqual(evaluateModels(db3, NOW), [{ version: "x", n: 49, decision: "insufficient-sample" }]);
});
