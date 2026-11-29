// fetchNativeReport (src/swarm.ts): native IMD.fun completion snapshot -> SHA-256 checked artifacts -> validated v3 report.
// Offline: the real source is bundled with Vite's esbuild and run against a fixture fetch. The snapshot shape follows the
// historical job 3be0bfc6-0c5d-429d-b70e-1a4c89fe2c2a (format only; no live request). Run: cd web && node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { keccak256 } from "viem";

const web = fileURLToPath(new URL("..", import.meta.url));
const out = await build({
  stdin: { contents: 'export { fetchNativeReport, declaredOutputs, fetchReport } from "./src/swarm.ts";', resolveDir: web, loader: "ts" },
  bundle: true, format: "esm", platform: "node", write: false, jsx: "automatic", logLevel: "silent",
  loader: { ".woff2": "empty", ".webp": "empty", ".css": "empty", ".svg": "empty", ".jpg": "empty" },
});
const file = join(mkdtempSync(join(tmpdir(), "imd-native-")), "bundle.mjs");
writeFileSync(file, out.outputFiles[0].text);
const { fetchNativeReport, declaredOutputs } = await import(pathToFileURL(file).href);

const enc = (s) => new TextEncoder().encode(s);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const JOB = "3be0bfc6-0c5d-429d-b70e-1a4c89fe2c2a";
const REQ = "0x" + "ab".repeat(32);
const DELIVERED = Date.parse("2030-03-15T09:00:00Z");
const body = (ids, outputs) => JSON.stringify({ skill: "research", objective: ids.map((id, i) => `${i + 1}. [NBA] Team ${id} at Home ${id} | starts 2030-04-01T12:00:00Z | espn basketball/nba ${id}`).join("\n"), ...(outputs ? { outputs } : {}) });

const report = (espn, over = {}) => ({ schema: "imd-picks.report/3", reportId: `r${espn}`, modelVersion: "swarm", createdAt: "2030-03-15T08:00:00Z",
  event: { id: `nba:espn:${espn}`, sport: "nba", name: `Team ${espn} at Home ${espn}`, start: "2030-04-01T12:00:00Z", participants: [{ id: "nba:espn:1", name: "A" }, { id: "nba:espn:2", name: "B" }] },
  markets: [{ id: "ml", kind: "moneyline", label: "Winner", settlement: "official result", outcomes: [{ id: "nba:espn:1", label: "A", p: 0.6, interval: [0.5, 0.7] }, { id: "nba:espn:2", label: "B", p: 0.4, interval: [0.3, 0.5] }],
    mostLikely: "nba:espn:1", bestValue: null, confidence: "medium", evidenceQuality: "moderate", verdict: "no-pick", supporting: ["form"], opposing: ["travel"], risks: ["injury"] }],
  sources: [{ url: "https://site.api.espn.com/x", fetchedAt: "2030-03-15T07:00:00Z", kind: "schedule" }], agents: [{ role: "critic", model: "m", participated: true }], timing: "pre-event", disclaimer: "No guaranteed wins.", ...over });

/** Builds served files and the snapshot; `tamper(name, bytes)` may change served bytes after hashing. */
function delivery({ jobId = JOB, reports = [report("401")], md = "# Swarm report\n\nResearch with [ESPN](https://espn.com).", json = true, extra = [], snap = {}, tamper } = {}) {
  const served = {}, files = [];
  const add = (name, mediaType, bytes) => { const h = sha(bytes); served[`/artifacts/${h}`] = tamper?.(name, bytes) ?? bytes; files.push({ name: name.replace(/\..*$/, ""), path: `artifacts/${name}`, hash: h, mediaType, bytes: bytes.length, url: `https://api.imd.fun/artifacts/${h}` }); };
  if (md !== null) add("report.md", "text/markdown", enc(md));
  if (json) add("report.json", "application/json", enc(JSON.stringify({ schema: "imd-picks.report/3", requestId: REQ, reports })));
  for (const [n, t, s] of extra) add(n, t, enc(s));
  const raw = enc(JSON.stringify({ jobId, projectId: jobId, state: "completed", complete: true, files, delivery: { requested: true, mode: "research" }, ...snap }));
  served["/ipfs/bafysnapshot"] = raw;
  return { served, hash: keccak256(raw), raw };
}
const serve = (served) => { globalThis.fetch = async (url) => { const k = Object.keys(served).find((k) => String(url).endsWith(k)); return k ? new Response(served[k]) : new Response("not found", { status: 404 }); }; };
const run = (d, ids = ["401"], over = {}) => { serve(d.served); return fetchNativeReport({ requestId: REQ, jobId: JOB, body: body(ids), resultHash: d.hash, uri: "ipfs://bafysnapshot", deliveredAtMs: DELIVERED, ...over }); };

test("successful v3 bundle: verified, complete, probabilities/uncertainty/citations preserved", async () => {
  const r = await run(delivery());
  assert.deepEqual(r.issues, []);
  assert.equal(r.complete, true);
  assert.equal(r.f.hashOk, true); assert.equal(r.f.jsonOk, true); assert.equal(r.f.jsonSource, "artifact");
  assert.ok(r.f.text.includes("Swarm report"));
  const m = r.f.json.v3.reports[0].markets[0];
  assert.equal(m.outcomes[0].p, 0.6); assert.deepEqual(m.outcomes[0].interval, [0.5, 0.7]);
  assert.equal(r.f.json.v3.reports[0].sources[0].url, "https://site.api.espn.com/x");
  assert.equal(r.f.json.games[0].likelyWinner, "A");
  assert.ok(r.f.artifacts.every((a) => a.ok === true));
});

test("raw snapshot bytes are hashed: reserialized or changed live metadata does not verify", async () => {
  const d = delivery();
  const live = JSON.parse(new TextDecoder().decode(d.raw));
  live.delivery.commit = "later-commit"; // the mutable /jobs/<id>/result gains fields after completion
  const reser = enc(JSON.stringify(live, null, 2));
  const r = await run({ served: { ...d.served, "/ipfs/bafysnapshot": reser }, hash: d.hash });
  assert.equal(r.complete, false); assert.equal(r.f.hashOk, false);
  assert.ok(r.issues.some((i) => /Keccak-256/.test(i)));
  // Same JSON value, different whitespace: still refused (bytes, not parsed values, are hashed).
  const r2 = await run({ served: { ...d.served, "/ipfs/bafysnapshot": enc(JSON.stringify(JSON.parse(new TextDecoder().decode(d.raw)), null, 1)) }, hash: d.hash });
  assert.equal(r2.f.hashOk, false);
});

test("wrong job, not complete, wrong state are refused", async () => {
  assert.ok((await run(delivery({ jobId: "00000000-0000-0000-0000-000000000001" }))).issues.some((i) => /not 3be0bfc6/.test(i)));
  const r = await run(delivery({ snap: { complete: false, state: "running" } }));
  assert.equal(r.complete, false); assert.equal(r.issues.length, 2);
});

test("wrong artifact hash or size stays incomplete and is never rendered", async () => {
  const r = await run(delivery({ tamper: (n, b) => (n === "report.json" ? enc(new TextDecoder().decode(b).replace("0.6", "0.7")) : undefined) }));
  assert.equal(r.complete, false); assert.ok(r.f.missing.includes("report.json"));
  assert.equal(r.f.artifacts.find((a) => a.name === "report.json").ok, false);
  assert.equal(r.f.json, undefined);
  const r2 = await run(delivery({ tamper: (n, b) => (n === "report.md" ? enc(new TextDecoder().decode(b) + " ") : undefined) }));
  assert.equal(r2.complete, false); assert.equal(r2.f.text, undefined);
  assert.ok(r2.issues.some((i) => /report\.md.*length/.test(i)));
});

test("incomplete event coverage, invalid probabilities, missing citations and false timing are not complete", async () => {
  const cov = await run(delivery(), ["401", "402"]);
  assert.equal(cov.complete, false); assert.ok(cov.issues.some((i) => /no report: espn 402/.test(i)));
  const bad = report("401"); bad.markets[0].outcomes[1].p = 0.2; bad.markets[0].outcomes[1].interval = [0.1, 0.3];
  const pr = await run(delivery({ reports: [bad] }));
  assert.equal(pr.complete, false); assert.ok(pr.issues.some((i) => /probabilities sum/.test(i)));
  const nc = await run(delivery({ reports: [report("401", { sources: [] })] }));
  assert.equal(nc.complete, false); assert.ok(nc.issues.some((i) => /sources are required|no citations/.test(i)));
  const bu = await run(delivery({ reports: [report("401", { sources: [{ url: "javascript:alert(1)", fetchedAt: "x", kind: "odds" }] })] }));
  assert.equal(bu.complete, false); assert.ok(bu.issues.some((i) => /http\(s\) URL/.test(i)));
  const late = await run(delivery(), ["401"], { deliveredAtMs: Date.parse("2030-04-01T13:00:00Z") });
  assert.equal(late.complete, false); assert.ok(late.issues.some((i) => /not labelled late/.test(i)));
});

test("historical Markdown-only delivery is readable but incomplete; no report.json is made up", async () => {
  const fx = readFileSync(new URL("./fixtures/native-report/historical-snapshot.json", import.meta.url), "utf8");
  const md = enc("# Historical report\n\nOnly Markdown.");
  const h = sha(md);
  const raw = enc(fx.replaceAll("REPLACED_BY_TEST", h).replace('"bytes":0', `"bytes":${md.length}`));
  serve({ "/ipfs/bafysnapshot": raw, [`/artifacts/${h}`]: md });
  const r = await fetchNativeReport({ requestId: REQ, jobId: JOB, body: "plain historical body", resultHash: keccak256(raw), uri: "ipfs://bafysnapshot", deliveredAtMs: Date.parse("2026-11-28T03:06:48.760Z") });
  assert.equal(r.complete, false); assert.equal(r.f.hashOk, true);
  assert.ok(r.f.text.includes("Historical report"));
  assert.equal(r.f.json, undefined); assert.equal(r.f.bodies["report.json"], undefined);
  assert.ok(r.issues.some((i) => /missing structured output/.test(i)));
});

test("declared translation is required and media types must match", async () => {
  assert.deepEqual(declaredOutputs(body(["401"], ["report.es.md"])).map((o) => o.name), ["report.es.md", "report.md", "report.json"]);
  const d = delivery();
  serve(d.served);
  const r = await fetchNativeReport({ requestId: REQ, jobId: JOB, body: body(["401"], [{ path: "report.es.md", mediaType: "text/markdown" }]), resultHash: d.hash, uri: "ipfs://bafysnapshot", deliveredAtMs: DELIVERED });
  assert.equal(r.complete, false); assert.ok(r.f.missing.includes("report.es.md"));
  const ok = delivery({ extra: [["report.es.md", "text/markdown", "# Informe"]] }); serve(ok.served);
  const r2 = await fetchNativeReport({ requestId: REQ, jobId: JOB, body: body(["401"], ["report.es.md"]), resultHash: ok.hash, uri: "ipfs://bafysnapshot", deliveredAtMs: DELIVERED });
  assert.equal(r2.complete, true, r2.issues.join("; ")); assert.equal(r2.f.bodies["report.es.md"], "# Informe");
  const wrongType = delivery({ extra: [["report.es.md", "application/json", "{}"]] }); serve(wrongType.served);
  const r3 = await fetchNativeReport({ requestId: REQ, jobId: JOB, body: body(["401"], [{ path: "report.es.md", mediaType: "text/markdown" }]), resultHash: wrongType.hash, uri: "ipfs://bafysnapshot", deliveredAtMs: DELIVERED });
  assert.equal(r3.complete, false);
});

test("unreadable sources, redirects off HTTPS and oversize bodies are reported, never guessed", async () => {
  globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
  const r = await fetchNativeReport({ requestId: REQ, jobId: JOB, body: body(["401"]), resultHash: "0x" + "11".repeat(32), uri: "ipfs://bafysnapshot", deliveredAtMs: DELIVERED });
  assert.equal(r.complete, false); assert.ok(r.issues.some((i) => /CORS/.test(i)));
  const d = delivery();
  globalThis.fetch = async (url) => { const res = new Response(d.served[Object.keys(d.served).find((k) => String(url).endsWith(k))]); if (String(url).includes("/artifacts/")) Object.defineProperty(res, "url", { value: "http://evil.example/x" }); return res; };
  const r2 = await fetchNativeReport({ requestId: REQ, jobId: JOB, body: body(["401"]), resultHash: d.hash, uri: "ipfs://bafysnapshot", deliveredAtMs: DELIVERED });
  assert.equal(r2.complete, false); assert.ok(r2.issues.some((i) => /off HTTPS/.test(i)));
  const big = delivery({ md: "x".repeat(10) }); big.served[Object.keys(big.served).find((k) => k.startsWith("/artifacts/"))] = enc("x".repeat(5000));
  const r3 = await run(big);
  assert.equal(r3.complete, false); assert.ok(r3.issues.some((i) => /exceeds/.test(i)));
});
