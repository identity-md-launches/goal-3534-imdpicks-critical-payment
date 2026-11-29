// Engine tests: dynamic deadlines, report v3 validation and math, combined probabilities, scoring, leakage guard,
// and the knowledge store (migrations, dedupe, conflicts, immutable predictions). `node --test tests/` from web/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leadFor, recheck, deliverByFor, isPreEvent, TIERS } from "../src/engine/deadline.ts";
import { REPORT_SCHEMA, breakEven, combined, decimalOf, derive, ev, leakFree, noVig, roi, scores, validate } from "../src/engine/report.ts";
import { openDb, observe, upsertEvent, upsertSource } from "../server/knowledge/store.ts";
import { pass } from "../server/knowledge/ingest.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const at = (min) => new Date(NOW + min * 60_000).toISOString();
const samples = (n, events, sec) => Array.from({ length: n }, (_, i) => ({ events, seconds: sec + i, at: NOW - i * 3600_000 }));

test("deadline: no measurements -> conservative unvalidated fallback, never the old 3 h", () => {
  for (const [n, min] of [[1, 60], [5, 75], [14, 90]]) {
    const l = leadFor(n, null, NOW);
    assert.equal(l.leadMin, min); assert.equal(l.validated, false); assert.equal(l.basis, "unvalidated-fallback");
    assert.ok(l.leadMin < 180);
  }
});
test("deadline: targets 20/30/45 used only when measured p95 fits (validated)", () => {
  const stats = { measuredAt: NOW, samples: [...samples(25, 2, 300), ...samples(25, 6, 600), ...samples(25, 12, 1200)], queue: 0 };
  assert.deepEqual([1, 5, 14].map((n) => leadFor(n, stats, NOW).leadMin), [20, 30, 45]);
  assert.ok([1, 5, 14].every((n) => leadFor(n, stats, NOW).validated));
});
test("deadline: slow measured Swarm or a long queue lengthens the lead instead of validating the target", () => {
  const slow = { measuredAt: NOW, samples: samples(25, 2, 1800), queue: 0 };
  const l = leadFor(2, slow, NOW);
  assert.equal(l.basis, "measured-estimate"); assert.ok(l.leadMin > 20 && !l.validated);
  const queued = { measuredAt: NOW, samples: samples(25, 2, 300), queue: 12 };
  assert.ok(leadFor(2, queued, NOW).leadMin > 20);
  const old = { measuredAt: NOW, samples: samples(25, 2, 300).map((s) => ({ ...s, at: NOW - 40 * 864e5 })) };
  assert.equal(leadFor(2, old, NOW).basis, "unvalidated-fallback", "measurements older than 30 days do not validate");
});
test("deadline recheck before charging: 1, 5 and 14 events, exclusions converge", () => {
  const one = recheck([{ start: at(61) }], null, NOW); assert.equal(one.eligible.length, 1);
  const five = recheck([at(70), at(200), at(300), at(400), at(500)].map((start) => ({ start })), null, NOW);
  assert.equal(five.eligible.length, 4, "the 70-minute event misses the 4-7 event 75 min deadline"); assert.equal(five.lead.events, 4);
  const fourteen = recheck(Array.from({ length: 14 }, (_, i) => ({ start: at(85 + i * 30) })), null, NOW);
  assert.equal(fourteen.eligible.length, 13); assert.equal(fourteen.excluded[0].reason, "deadline-passed");
  const started = recheck([{ start: at(-5) }], null, NOW); assert.equal(started.excluded[0].reason, "started");
  assert.equal(recheck(Array.from({ length: 16 }, () => ({ start: at(1000) })), null, NOW).eligible.length, 14);
});
test("deliverBy: before the earliest start, inside the escrow's bounds; late is never pre-event", () => {
  const by = deliverByFor([{ start: at(90) }, { start: at(300) }], NOW);
  assert.equal(by, Math.floor((NOW + 88 * 60_000) / 1000));
  assert.equal(deliverByFor([{ start: at(11) }], NOW), null, "under the 10-minute minimum window plus margin");
  assert.equal(deliverByFor([{ start: at(10 * 1440) }], NOW), Math.floor(NOW / 1000) + 3 * 86400 - 600, "capped 10 minutes under 3 days");
  // Finding 08afe707: a browser clock ahead of the latest block must still produce a deadline the escrow accepts.
  const T = 1_800_000_000, skewed = deliverByFor([{ start: new Date((T + 5 * 86400) * 1000).toISOString() }], (T + 6) * 1000);
  assert.ok(skewed !== null && skewed <= T + 3 * 86400, "inside block.timestamp + MAX_DELIVERY_WINDOW");
  assert.equal(isPreEvent(NOW, at(1)), true); assert.equal(isPreEvent(NOW + 60_000, at(1)), false);
  assert.equal(TIERS.length, 3);
});

const P = (decimal, book = "DraftKings", observedAt = "2026-12-01T11:00:00Z") => ({ decimal, book, observedAt });
const market = (o) => derive({ id: "ml", kind: "winner", label: "Winner", settlement: "official result incl. OT", confidence: "medium", evidenceQuality: "moderate", verdict: "no-pick", supporting: ["a"], opposing: ["b"], risks: ["c"], mostLikely: "", bestValue: null, ...o });
const report = (markets, extra = {}) => ({ schema: REPORT_SCHEMA, reportId: "t", modelVersion: "m1", createdAt: at(-60), deliveredAt: at(-30), event: { id: "nhl:espn:1", sport: "nhl", name: "A vs B", start: at(0), participants: [{ id: "nhl:espn:a", name: "A" }, { id: "nhl:espn:b", name: "B" }] }, markets, sources: [{ url: "https://example.org", fetchedAt: at(-90), kind: "odds" }], agents: [{ role: "critic", model: "x", participated: true }], timing: "pre-event", disclaimer: "No guaranteed wins.", ...extra });

test("report v3: math, no-vig from the same market only, best value separate from most likely", () => {
  assert.ok(Math.abs(decimalOf(-150) - 1.6667) < 1e-4); assert.equal(decimalOf(200), 3);
  assert.equal(breakEven(2), 0.5); assert.ok(Math.abs(ev(0.55, 2) - 0.1) < 1e-12);
  const nv = noVig([P(1.8), P(2.1)]); assert.ok(Math.abs(nv[0] + nv[1] - 1) < 1e-12);
  assert.equal(noVig([P(1.8), P(2.1, "Other")]), null, "mixed books are not a valid no-vig");
  const m = market({ outcomes: [{ id: "a", label: "A", p: 0.6, interval: [0.52, 0.68], price: P(1.5) }, { id: "b", label: "B", p: 0.4, interval: [0.32, 0.48], price: P(2.8) }], verdict: "pick" });
  assert.equal(m.mostLikely, "a"); assert.equal(m.bestValue, "b", "highest probability and best value differ");
  assert.deepEqual(validate(report([{ ...m, verdict: "pick" }])), []);
});
test("report v3: validator rejects bad sums, intervals, invented prices, forced picks and unlabelled late reports", () => {
  const bad = market({ outcomes: [{ id: "o", label: "Over", p: 0.7, interval: [0.75, 0.8] }, { id: "u", label: "Under", p: 0.2, interval: [0.1, 0.3] }], verdict: "lean" });
  const errs = validate(report([bad]));
  assert.ok(errs.some((e) => e.includes("sum"))); assert.ok(errs.some((e) => e.includes("interval"))); assert.ok(errs.some((e) => e.includes("unpriced")));
  const forced = market({ outcomes: [{ id: "a", label: "A", p: 0.5, interval: [0.4, 0.6], price: P(1.8) }, { id: "b", label: "B", p: 0.5, interval: [0.4, 0.6], price: P(1.9) }], verdict: "pick" });
  assert.ok(validate(report([forced])).some((e) => e.includes("positive EV")));
  assert.ok(validate(report([], { deliveredAt: at(5) })).some((e) => e.includes("late")));
  const tampered = { ...forced, verdict: "no-pick", outcomes: forced.outcomes.map((o) => ({ ...o, ev: 0.3 })) };
  assert.ok(validate(report([tampered])).some((e) => e.includes("EV wrong")));
});
test("combined probability: independent events multiply; same-event legs are refused", () => {
  assert.ok(Math.abs(combined([{ eventId: "1", p: 0.6 }, { eventId: "2", p: 0.5 }]).p - 0.3) < 1e-12);
  assert.equal(combined([{ eventId: "1", p: 0.6 }, { eventId: "1", p: 0.5 }]).p, null);
});
test("scoring, ROI and leakage guard", () => {
  const s = scores([{ p: 0.8, won: true }, { p: 0.3, won: false }, { p: 0.6, won: false }]);
  assert.ok(Math.abs(s.brier - (0.04 + 0.09 + 0.36) / 3) < 1e-12); assert.equal(s.n, 3); assert.ok(s.logLoss > 0);
  assert.deepEqual(roi([{ decimal: 2.5, result: "win" }, { decimal: 1.9, result: "loss" }, { decimal: 2, result: "void" }]), { staked: 2, voids: 1, profit: 0.5, roi: 0.25 });
  const rows = [{ recordedAt: 1, knownAt: 5 }, { recordedAt: 2, knownAt: 20 }, { recordedAt: 15, knownAt: 16 }, { recordedAt: 3 }];
  assert.deepEqual(leakFree(rows, 10), [{ recordedAt: 1, knownAt: 5 }]);
});
test("knowledge store: migrations, dedupe, conflicts, immutable pre-event predictions, retry on failure", async () => {
  const db = openDb(":memory:");
  upsertSource(db, { id: "a", name: "A", url: "u", permission: "test" }); upsertSource(db, { id: "b", name: "B", url: "u", permission: "test" });
  upsertEvent(db, { id: "e1", sport: "nhl", league: "NHL", name: "x", startAt: NOW, status: "pre", source: "a" }, NOW);
  assert.equal(observe(db, { kind: "odds", eventId: "e1", source: "a", url: "u", payload: { ml: 1 } }, NOW), true);
  assert.equal(observe(db, { kind: "odds", eventId: "e1", source: "a", url: "u", payload: { ml: 1 } }, NOW + 1), false, "duplicate");
  upsertEvent(db, { id: "e1", sport: "nhl", league: "NHL", name: "x", startAt: NOW + 3600_000, status: "pre", source: "b" }, NOW);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM conflicts").get().n, 1);
  db.prepare("INSERT INTO predictions (id, event_id, market, outcome, probability, model_version, report_hash, recorded_at, event_start) VALUES ('p1','e1','ml','a',0.6,'m1','h',?,?)").run(NOW - 1, NOW);
  assert.throws(() => db.prepare("UPDATE predictions SET probability = 0.9").run(), /immutable/);
  assert.throws(() => db.prepare("DELETE FROM predictions").run(), /immutable/);
  assert.throws(() => db.prepare("INSERT INTO predictions (id, event_id, market, outcome, probability, model_version, report_hash, recorded_at, event_start) VALUES ('p2','e1','ml','a',0.6,'m1','h',?,?)").run(NOW + 1, NOW), /CHECK/);
  let calls = 0;
  const flaky = async () => { calls++; if (calls < 2) throw new Error("ECONNRESET"); return { ok: true, json: async () => ({ events: [{ id: "9", date: "2026-12-02T00:00Z", competitions: [{ id: "9", date: "2026-12-02T00:00Z", status: { type: { name: "STATUS_SCHEDULED" } }, competitors: [{ homeAway: "home", team: { id: "1", displayName: "H" } }, { homeAway: "away", team: { id: "2", displayName: "A" } }] }] }] }) }; };
  const r = await pass(db, flaky, [{ sport: "nhl", league: "NHL", path: "hockey/nhl" }]);
  assert.equal(r[0].ok, true); assert.equal(r[0].events, 1); assert.equal(calls, 2, "retried once");
  const down = await pass(db, async () => { throw new Error("outage"); }, [{ sport: "nba", league: "NBA", path: "basketball/nba" }]);
  assert.equal(down[0].ok, false, "an outage is recorded, not thrown");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ingest_runs WHERE ok = 0").get().n, 1);
});
