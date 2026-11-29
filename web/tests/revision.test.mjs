// V9.1 revision regression tests (no network, no browser): `node --test tests/revision.test.mjs` from web/.
// Each test reproduces one reviewed finding against the pure module the site, SDK or keeper uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { recheckAgainstFeed } from "../src/engine/deadline.ts";
import { cleanLabel } from "../src/engine/labels.ts";
import { purchasedEventIds, completenessErrors } from "../src/engine/report.ts";
import { escrowRefundOf, imd, priceFor } from "../src/engine/pricing.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const NHL = { name: "NHL" }, NBA = { name: "NBA" };
const ev = (id, start, league = NHL, odds) => ({ key: `${league.name}:${id}:${id}`, start, league, odds });
const saved = ev(7, "2026-12-01T14:00:00Z");

test("pre-payment recheck: a successful refresh WITHOUT the selected event excludes it as removed", () => {
  const r = recheckAgainstFeed([saved], { events: [], failed: [] }, null, NOW);
  assert.equal(r.status, "ok");
  assert.deepEqual(r.eligible, []); assert.equal(r.changed, true); assert.equal(r.excluded.length, 1);
  assert.equal(r.excluded[0].reason, "removed");
});
test("pre-payment recheck: a failed league or failed load is 'unavailable', never eligible", () => {
  const all = recheckAgainstFeed([saved], { events: [], failed: ["NHL", "NBA"] }, null, NOW);
  assert.equal(all.status, "unavailable"); assert.deepEqual(all.eligible, []); assert.deepEqual(all.unavailable, ["NHL"]);
  const none = recheckAgainstFeed([saved], null, null, NOW);
  assert.equal(none.status, "unavailable"); assert.deepEqual(none.eligible, []);
  // A failure in a league the selection does not use does not block it.
  const other = recheckAgainstFeed([saved], { events: [saved], failed: ["NBA"] }, null, NOW);
  assert.equal(other.status, "ok"); assert.deepEqual(other.eligible.map((g) => g.key), [saved.key]); assert.equal(other.changed, false);
});
test("pre-payment recheck: start times come from the fresh feed; a moved start past the deadline is excluded", () => {
  const moved = recheckAgainstFeed([saved], { events: [ev(7, "2026-12-01T12:40:00Z")], failed: [] }, null, NOW);
  assert.deepEqual(moved.eligible, []); assert.equal(moved.changed, true); assert.equal(moved.excluded.length, 1);
  const later = recheckAgainstFeed([saved], { events: [ev(7, "2026-12-01T15:00:00Z")], failed: [] }, null, NOW);
  assert.equal(later.changed, true, "a moved start is a change the customer confirms");
  assert.equal(later.eligible[0].start, "2026-12-01T15:00:00Z");
});
test("pre-payment recheck: dropping events recomputes the tier", () => {
  const sel = Array.from({ length: 5 }, (_, i) => ev(100 + i, "2026-12-02T12:00:00Z", NBA));
  const r = recheckAgainstFeed(sel, { events: sel.slice(0, 4), failed: [] }, null, NOW);
  assert.equal(r.eligible.length, 4);
  assert.equal(imd(priceFor(sel.length)), "1.5"); assert.equal(imd(priceFor(r.eligible.length)), "1");
});

test("labels keep non-Latin participant names in full and stay one job-body line", () => {
  const l = cleanLabel("Félix Auger-Aliassime vs Даниил Медведев");
  assert.equal(l, "Félix Auger-Aliassime vs Даниил Медведев");
  assert.equal(cleanLabel("大坂なおみ vs  Iga\nŚwiątek | x y"), "大坂なおみ vs Iga Świątek x y");
  const long = "A".repeat(90) + " vs " + "Б".repeat(90);
  assert.equal(cleanLabel(long).length, long.length, "never truncated");
  // jobBody's line format with that label still parses back to the purchased ESPN id.
  const body = `1. [ATP] ${l} | starts 2026-12-01T14:00:00.000Z | espn tennis/atp 171234`;
  assert.deepEqual(purchasedEventIds(body), ["171234"]);
});

test("artifact completeness: one report per purchased event, no partial, duplicate or unrelated delivery", () => {
  const rep = (id) => ({ event: { id } });
  const p5 = ["7", "8", "9", "10", "11"];
  const e = completenessErrors([rep("nhl:espn:7")], p5, 5);
  assert.ok(e.some((x) => /4 purchased events have no report/.test(x)), e.join("; "));
  assert.ok(completenessErrors([rep("nhl:espn:7"), rep("nhl:espn:7")], ["7", "8"], 2).some((x) => /2 reports for one purchased event/.test(x)));
  assert.ok(completenessErrors([rep("nhl:espn:7"), rep("nhl:espn:99")], ["7", "8"], 2).some((x) => /not one of the purchased events/.test(x)));
  assert.ok(completenessErrors([rep("nhl:espn:7")], undefined, 1).length > 0, "no purchase list: never complete");
  assert.deepEqual(completenessErrors(p5.map((x) => rep(`nhl:espn:${x}`)), p5, 5), []);
});

test("V10 late refund amount is the archived order's price minus the 0.5 IMD Swarm share; legacy flat orders keep 0.5 IMD", () => {
  assert.equal(imd(escrowRefundOf(10n ** 18n)), "0.5");
  assert.equal(imd(escrowRefundOf(15n * 10n ** 17n)), "1");
  assert.equal(imd(escrowRefundOf(2n * 10n ** 18n)), "1.5");
  assert.equal(imd(escrowRefundOf(0n)), "0.5");
});

test("V9.2: the purchased events are read from the JSON body checkout's real jobBody() submits, and from legacy plain text", async () => {
  // Bundle the unmodified web/src/orders.ts (extensionless imports) so the test uses the exact body checkout sends.
  const { build } = await import("esbuild");
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path"), url = await import("node:url");
  const here = path.dirname(url.fileURLToPath(import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "imd-jobbody-"));
  const out = path.join(dir, "orders.mjs");
  await build({ entryPoints: [path.join(here, "../src/orders.ts")], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
  const { jobBody } = await import(url.pathToFileURL(out).href);
  const g = (espnId, league, pathName, start) => ({ key: `${pathName}:${espnId}`, label: `Away ${espnId} at Home ${espnId}`, start: Date.parse(start), espnId, league: { name: league, path: pathName } });
  const one = jobBody([g("7", "NHL", "hockey/nhl", "2026-12-01T14:00:00.000Z")]);
  assert.equal(JSON.parse(one.body).skill, "research-report", "checkout sends the JSON envelope");
  assert.ok(!one.body.includes("\n"), "its newlines are escaped, so a raw-text scan finds no event line");
  assert.deepEqual(purchasedEventIds(one.body), ["7"]);
  assert.deepEqual(completenessErrors([{ event: { id: "nhl:espn:7" } }], purchasedEventIds(one.body), 1), []);
  const five = jobBody(["1", "2", "3", "4", "5"].map((x, i) => g(`40${x}`, i % 2 ? "NBA" : "UFC", i % 2 ? "basketball/nba" : "mma/ufc", "2026-12-02T01:00:00.000Z")));
  const ids = purchasedEventIds(five.body);
  assert.equal(ids.length, 5);
  assert.deepEqual([...ids].sort(), ["401", "402", "403", "404", "405"]);
  assert.ok(completenessErrors([{ event: { id: "nba:espn:401" } }], ids, 5).some((x) => /4 purchased events have no report/.test(x)), "a partial bundle stays incomplete");
  // Legacy plain-text bodies keep parsing.
  assert.deepEqual(purchasedEventIds("IMD PICKS slip of 1 event.\nEvents:\n1. [NHL] A at B | starts 2026-12-01T14:00:00.000Z | espn hockey/nhl 7"), ["7"]);
  // A JSON body without a string objective is not mistaken for an event list.
  assert.deepEqual(purchasedEventIds(JSON.stringify({ skill: "research-report" })), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
