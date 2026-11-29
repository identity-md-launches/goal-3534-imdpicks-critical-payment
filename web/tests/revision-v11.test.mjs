// V11 revision regressions for the site: the report loader (src/swarm.ts fetchReport) and the first-visit language
// (src/i18n.ts detect). The real source is bundled with the esbuild Vite installs and run against a fixture gateway.
// SIMULATED artifacts only, no live delivery. Run: cd web && node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { keccak256, stringToBytes } from "viem";

const web = fileURLToPath(new URL("..", import.meta.url));
const out = await build({
  stdin: { contents: 'export { fetchReport, retryMissing } from "./src/swarm.ts"; export { detect } from "./src/i18n.ts";', resolveDir: web, loader: "ts" },
  bundle: true, format: "esm", platform: "node", write: false, jsx: "automatic", logLevel: "silent",
  loader: { ".woff2": "empty", ".webp": "empty", ".css": "empty", ".svg": "empty", ".jpg": "empty" },
});
const file = join(mkdtempSync(join(tmpdir(), "imd-v11-")), "bundle.mjs");
writeFileSync(file, out.outputFiles[0].text);
const { fetchReport, retryMissing, detect } = await import(pathToFileURL(file).href);

const report = (espn) => ({ schema: "imd-picks.report/3", reportId: `r${espn}`, modelVersion: "swarm", createdAt: "2030-03-15T08:00:00Z",
  event: { id: `nba:espn:${espn}`, sport: "nba", name: `Team ${espn} at Home ${espn}`, start: "2030-04-01T12:00:00Z", participants: [{ id: "nba:espn:1", name: "A" }, { id: "nba:espn:2", name: "B" }] },
  markets: [{ id: "ml", kind: "moneyline", label: "Winner", settlement: "official result", outcomes: [{ id: "nba:espn:1", label: "A", p: 0.6, interval: [0.5, 0.7] }, { id: "nba:espn:2", label: "B", p: 0.4, interval: [0.3, 0.5] }],
    mostLikely: "nba:espn:1", bestValue: null, confidence: "medium", evidenceQuality: "moderate", verdict: "no-pick", supporting: ["form"], opposing: ["travel"], risks: ["injury"] }],
  sources: [{ url: "https://site.api.espn.com/x", fetchedAt: "2030-03-15T07:00:00Z", kind: "schedule" }], agents: [{ role: "critic", model: "m", participated: true }], timing: "pre-event", disclaimer: "No guaranteed wins." });

function fixture(sources, { withMd = true, extraAfter = 0 } = {}) {
  const files = {}, list = [];
  const add = (name, cid, bytes) => { files[`/ipfs/${cid}`] = bytes; list.push({ name, url: `ipfs://${cid}`, hash: keccak256(bytes) }); };
  for (let i = 0; i < sources; i++) add(`source${i}.md`, `bafysrc${i}`, stringToBytes("Source notes"));
  add("report.json", "bafyjson", stringToBytes(JSON.stringify({ schema: "imd-picks.report/3", reports: [report("401")] })));
  if (withMd) add("report.md", "bafymd", stringToBytes("# The Swarm report\n\nFull analysis."));
  for (let i = 0; i < extraAfter; i++) add(`extra${i}.md`, `bafyx${i}`, stringToBytes("extra"));
  const manifest = stringToBytes(JSON.stringify({ files: list }));
  files["/ipfs/bafymanifest"] = manifest;
  return { files, hash: keccak256(manifest) };
}
const serve = (files) => { globalThis.fetch = async (url) => { const hit = Object.entries(files).find(([k]) => String(url).endsWith(k)); return hit ? new Response(hit[1]) : new Response("not found", { status: 404 }); }; };

test("finding 69e1c1de: report.json and report.md after eight attachments are fetched, verified and shown", async () => {
  const f = fixture(8);
  serve(f.files);
  const r = await fetchReport("ipfs://bafymanifest", f.hash);
  assert.equal(r.manifest.length, 10);
  assert.equal(r.artifacts.length, 10);
  assert.deepEqual(r.missing, []);
  assert.ok(r.json && r.jsonOk, "the structured report is loaded");
  assert.equal(r.json.games[0].espnId, "401");
  assert.match(r.text, /^# The Swarm report/, "the primary text is report.md, not the first attachment");
});

test("finding 69e1c1de: a required file that does not load stays listed as missing and is recovered by retryMissing", async () => {
  const f = fixture(8);
  const down = { ...f.files }; delete down["/ipfs/bafyjson"];
  serve(down);
  const r = await fetchReport("ipfs://bafymanifest", f.hash);
  assert.ok(r.missing.includes("report.json"));
  assert.ok(!r.json);
  serve(f.files);
  const again = await retryMissing(r);
  assert.deepEqual(again.missing, []);
  assert.ok(again.json && again.jsonOk);
});

test("finding 69e1c1de: hashed files past the 32-file bound are reported missing, never silently dropped", async () => {
  const f = fixture(40);
  serve(f.files);
  const r = await fetchReport("ipfs://bafymanifest", f.hash);
  assert.ok(r.json && r.jsonOk);
  assert.equal(r.missing.length, 42 - 32);
});

test("finding 9d4a9f00: new visitors get English whatever the browser language; a saved choice is kept", () => {
  for (const nav of ["fr-FR", "ja-JP", "es", "pcm", "en-NG", "th-TH", ""]) assert.equal(detect(null, nav), "en");
  assert.equal(detect("fr", "en-US"), "fr");
  assert.equal(detect("ja", "fr-FR"), "ja");
  assert.equal(detect("en-NG", "ja-JP"), "en-NG");
  assert.equal(detect("xx", "fr-FR"), "en");
});
