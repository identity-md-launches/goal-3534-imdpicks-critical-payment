// Offline merged-module contract tests. All payments, chain data and research are synthetic.
// From web/: TMPDIR="$PWD/../test/scratch/native-merged/tmp" node --test tests/native-merged.test.mjs
// Only EIP-1193, JSON-RPC, HTTP bytes, browser storage and scheduling are simulated.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { keccak256, stringToHex, getAddress } from "viem";
import { edges, memoryStorage } from "./fixtures/native-merged/edges.mjs";

const web = fileURLToPath(new URL("..", import.meta.url));
const scratch = join(web, "../test/scratch/native-merged");
mkdirSync(scratch, { recursive: true });
const fixture = (name) => readFileSync(new URL(`./fixtures/native-merged/${name}`, import.meta.url));
const games = JSON.parse(fixture("games.json")), api = JSON.parse(fixture("api.json"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hash = (name) => keccak256(stringToHex(`offline-native-merged:${name}`));
// These identities are synthetic fixtures, never production configuration or signing accounts.
const ids = Object.fromEntries(["TX", "APPROVAL", "DONE", "REQUEST", "REQUEST_BLOCK_HASH", "DONE_BLOCK_HASH"].map((name) => [name, hash(name)]));
ids.PAYER = getAddress(hash("payer").slice(0, 42));
ids.TREASURY = getAddress(hash("treasury").slice(0, 42));
const JOB = api.job.id, OTHER_JOB = "89a23336-daa0-4ee1-9802-00fcc5d35a22";
const NOW = Date.parse("2035-06-01T12:00:00Z");

const bundled = await build({
  stdin: { contents: `
    export * from "./src/native/body";
    export * from "./src/native/payment";
    export * from "./src/native/orders";
    export * from "./src/native/client";
    export * from "./src/native/view";
    export { NATIVE_RESEARCH_OPEN } from "./src/native/policy";
    export { fetchNativeReport, eventsOf } from "./src/swarm";
    export { ReportView } from "./src/pages";
    export { jobBody, selectionIdOfBody } from "./src/orders";
    export { CHAIN, IMD, INTAKE, JOB_ACTION, intakeAbi, erc20Abi, INTAKE_DEPLOY_BLOCK, RPCS } from "./src/config";
    export { createWalletClient, custom, decodeFunctionData } from "viem";
    export { jsx } from "react/jsx-runtime";
    export { renderToStaticMarkup } from "react-dom/server";
  `, resolveDir: web, loader: "ts" },
  bundle: true, platform: "node", format: "esm", jsx: "automatic", write: false,
  metafile: true, logLevel: "silent",
  loader: { ".woff2": "empty", ".css": "empty" },
  // The real release policy is compiled as in an explicitly enabled test build.
  define: { "import.meta.env": JSON.stringify({ VITE_PAID_RESEARCH_OPEN: "true" }) },
  // Browser SSR avoids Node require() in a bundled ESM ReactDOM; React itself is real.
  alias: { "react-dom/server": join(web, "node_modules/react-dom/server.browser.js") },
});
const bundleFile = join(mkdtempSync(join(scratch, "bundle-")), "merged.mjs");
writeFileSync(bundleFile, bundled.outputFiles[0].contents);
globalThis.localStorage = memoryStorage();
globalThis.document = { documentElement: {}, addEventListener() {}, removeEventListener() {} };
// No request may escape the fixture transport, including during module initialization.
globalThis.fetch = async (url) => { throw new Error(`Unsimulated network request: ${String(url)}`); };
let instance = 0;
const reload = () => import(`${pathToFileURL(bundleFile).href}?instance=${instance++}`);
const source = await reload();

function delivery({ omitJson = false, snapshot = {} } = {}) {
  const served = new Map(), files = [];
  for (const name of ["report.md", ...(omitJson ? [] : ["report.json"])]) {
    const bytes = fixture(name), digest = sha256(bytes);
    const url = `https://api.imd.fun/artifacts/${digest}`;
    served.set(url, bytes);
    files.push({ name: name === "report.md" ? "report" : "report-json", path: `artifacts/${name}`,
      hash: digest, mediaType: name.endsWith("json") ? "application/json" : "text/markdown", bytes: bytes.length, url });
  }
  // Hash original snapshot bytes; neither completion nor artifact hashes are pre-filled constants.
  const raw = Buffer.from(JSON.stringify({ ...api.snapshot, files, ...snapshot }));
  return { raw, hash: keccak256(raw), uri: "https://native-merged.invalid/completion.json", served, files };
}

function setUp(t, options = {}) {
  t.mock.method(Date, "now", () => NOW);
  t.mock.method(globalThis.crypto, "randomUUID", () => JOB);
  globalThis.localStorage = memoryStorage();
  const body = source.nativeJobBody([...games].reverse());
  const d = delivery(options), f = edges(source, ids, body, api, d);
  t.mock.method(globalThis, "fetch", f.fetch);
  t.after(() => assert.deepEqual(f.state.unexpected, [], "every network/wallet request must be an explicitly simulated edge"));
  const wallet = source.createWalletClient({ chain: source.CHAIN, transport: source.custom(f.provider) });
  const legacy = source.jobBody(games);
  const pay = { payer: ids.PAYER, slipId: legacy.slipId, legacyId: legacy.legacyId, body, amount: f.amount, wallet,
    assertCurrent() {}, assertFresh() {}, async checkSchedule() {} };
  async function purchase(module = source) {
    const quote = await module.quoteNativePayment(ids.PAYER, body);
    assert.equal(quote.amount, f.amount);
    assert.equal(quote.balance, f.amount * 6n);
    assert.ok(quote.gas > 0n);
    const result = await module.submitNativePayment(pay);
    assert.deepEqual(result, { kind: "submitted", txHash: ids.TX });
    assert.deepEqual(f.state.writes.map((w) => w.functionName), ["approve", "request"]);
    const [approve, request] = f.state.writes;
    assert.equal(approve.to.toLowerCase(), module.IMD.toLowerCase());
    assert.equal(approve.args[0].toLowerCase(), module.INTAKE.toLowerCase());
    assert.equal(approve.args[1], f.amount);
    assert.equal(request.to.toLowerCase(), module.INTAKE.toLowerCase());
    assert.equal(request.from.toLowerCase(), ids.PAYER.toLowerCase());
    assert.equal(BigInt(request.value), 0n);
    assert.deepEqual(request.args.slice(0, 2), [module.JOB_ACTION, stringToHex(body)]);
    assert.equal(BigInt(request.args[2].target), 0n, "protocol no-callback sentinel, not a recipient");
    assert.equal(request.args[2].selector, "0x00000000");
    assert.deepEqual(request.args.slice(3), [module.IMD, f.amount]);
    const [saved] = module.nativeOrdersOf(ids.PAYER);
    assert.equal(saved.txHash, ids.TX); assert.equal(saved.body, body); assert.equal(saved.amount, f.amount.toString());
    assert.equal(saved.paid, undefined); assert.equal(saved.jobId, undefined);
    return saved;
  }
  return { ...f, body, d, pay, purchase };
}

function start(t, f, options = {}, module = source) {
  let sequence = 0;
  const timers = new Map(), states = [], admissions = [];
  const tracker = module.trackNative({ txHash: ids.TX,
    // Deliberately no read, fetchReport or saveJob injection: exercise all real peers.
    onChange: (s) => states.push(s), onAdmission: (id) => admissions.push(id), random: () => 0.5,
    schedule: (fn, ms) => { const id = ++sequence; timers.set(id, { fn, ms }); return id; },
    cancel: (id) => timers.delete(id), ...options });
  t.after(() => { tracker.stop(); assert.equal(timers.size, 0); });
  const state = () => states.at(-1);
  async function settle() {
    // Drain asynchronous reads/streams without a real-time delay or a mocked application peer.
    for (let i = 0; i < 1000; i++) {
      await new Promise(setImmediate);
      const s = state();
      if (timers.size || (s && !s.loading && (s.ready || s.mismatch || ["failed", "refused", "blocked"].includes(s.confirmation?.phase)))) return s;
    }
    assert.fail(`tracker did not settle: ${JSON.stringify(state())}`);
  }
  async function step() {
    assert.equal(timers.size, 1, "exactly one retry is scheduled");
    const [id, next] = timers.entries().next().value;
    timers.delete(id); next.fn(); return settle();
  }
  return { ...tracker, timers, states, admissions, state, settle, step,
    html: () => module.renderToStaticMarkup(module.jsx(module.NativeStatus, {
      state: state(), txHash: ids.TX, jobId: options.jobId, payer: ids.PAYER, onRetry() {} })) };
}
const noReady = (r) => { assert.equal(r.state().ready, false); assert.doesNotMatch(r.html(), /Report ready/); };
const noPaid = (r) => { noReady(r); assert.doesNotMatch(r.html(), /Payment confirmed by IMD/); };
const noReportReads = (f) => assert.ok(f.state.http.every((url) => !url.includes("/artifacts/") && url !== f.d.uri));

test("bundle contains the real merged modules and no earlier peer fixtures", () => {
  const inputs = Object.keys(bundled.metafile.inputs).map((p) => p.replaceAll("\\", "/"));
  for (const name of ["native/body.ts", "native/payment.ts", "native/orders.ts", "native/client.ts", "native/policy.ts", "native/view.tsx", "swarm.ts", "pages.tsx"])
    assert.ok(inputs.some((p) => p.endsWith(`src/${name}`)), name);
  assert.ok(inputs.every((p) => !p.includes("tests/fixtures/")));
  assert.equal(source.NATIVE_RESEARCH_OPEN, true);
});

test("selected games → real native body → exact approval and one Intake request → confirmation → admission → hash-checked rendered report", async (t) => {
  const f = setUp(t);
  const input = JSON.parse(f.body);
  assert.equal(input.skill, "research-report"); assert.equal(input.minCitations, 5);
  assert.deepEqual(input.outputs.map((o) => o.path), ["artifacts/report.md", "artifacts/report.json"]);
  assert.deepEqual(source.eventsOf(f.body).map((e) => ({ id: e.espnId, path: e.path, label: e.label, start: e.start })),
    games.map((g) => ({ id: g.espnId, path: g.league.path, label: g.label, start: g.start })));
  for (const g of games) for (const c of g.competitors) assert.ok(input.objective.includes(c.name));
  assert.equal(source.selectionIdOfBody(f.body), f.pay.slipId);
  await f.purchase();
  const r = start(t, f);
  await r.settle(); noPaid(r); noReportReads(f);
  f.confirm(); f.state.head = f.requestBlock + 2n;
  await r.step(); noPaid(r); assert.equal(r.state().confirmation.reason, "awaiting-confirmations");
  f.confirm();
  await r.step(); noPaid(r); assert.equal(r.state().confirmation.reason, "awaiting-index");
  f.state.indexed = true;
  await r.step(); noPaid(r); assert.equal(r.state().confirmation.reason, "awaiting-admission");
  f.entry.order.status = "paid";
  await r.step(); noReady(r); assert.match(r.html(), /Payment confirmed by IMD/);
  assert.equal(r.state().confirmation.reason, "awaiting-admission");
  assert.equal(source.nativeOrdersOf(ids.PAYER)[0].jobId, undefined);
  f.admit();
  await r.step(); noReady(r); noReportReads(f);
  assert.equal(r.state().confirmation.phase, "researching");
  assert.deepEqual(r.admissions, [JOB]);
  assert.equal(source.nativeOrdersOf(ids.PAYER)[0].requestId, ids.REQUEST);
  assert.equal(source.nativeOrdersOf(ids.PAYER)[0].jobId, JOB);
  f.job.state = f.result.state = "completed"; f.result.complete = true;
  await r.step(); noReady(r); noReportReads(f);
  assert.equal(r.state().confirmation.reason, "awaiting-confirmed-result");
  f.finish();
  await r.step();
  assert.equal(r.state().ready, true, r.state().report?.issues.join("; "));
  assert.equal(r.timers.size, 0);
  assert.equal(r.state().report.f.hashOk, true); assert.equal(r.state().report.f.jsonOk, true);
  assert.ok(r.state().report.f.artifacts.every((a) => a.ok === true));
  const html = r.html();
  assert.match(html, /Report ready/); assert.match(html, /Payment confirmed by IMD/);
  for (const text of ["Fixture Comets at Fixture Moons", "Fixture Ice at Fixture Snow", "Fixture Comets", "Fixture Snow", "62%", "38%", "43%", "57%", "rest model favours Comets", "special-teams model favours Snow"]) assert.ok(html.includes(text), text);
  for (const url of ["https://native-merged.invalid/nba/rest", "https://native-merged.invalid/nhl/special-teams"]) assert.ok(html.includes(`href="${url}"`), url);
  assert.ok(f.state.rpc.filter((q) => q.method === "eth_getTransactionReceipt" && q.params[0] === ids.DONE).length >= 2, "completion is checked again after download");
  assert.deepEqual(f.state.writes.map((w) => w.functionName), ["approve", "request"], "no extra transfer or signing backend");
});

for (const mismatch of ["requestId", "amount", "logIndex"]) {
  test(`confirmed receipt with mismatched Intake ${mismatch} stays unpaid`, async (t) => {
    const f = setUp(t); await f.purchase(); f.admit();
    f.entry[mismatch] = mismatch === "requestId" ? hash("other-request") : mismatch === "amount" ? "1" : 12;
    const r = start(t, f); await r.settle(); noPaid(r); noReportReads(f);
    assert.equal(r.state().confirmation.reason, "intake-entry-mismatch");
  });
}

for (const mismatch of ["missing Requested log", "Requested body", "missing payment transfer", "extra payment transfer"]) {
  test(`${mismatch} cannot become paid despite an indexed completed job`, async (t) => {
    const f = setUp(t); await f.purchase(); f.finish();
    if (mismatch === "missing Requested log") f.state.requestLogs = [f.transferred()];
    if (mismatch === "Requested body") f.state.requestLogs = [f.transferred(), f.requested({ body: stringToHex("different body") })];
    if (mismatch === "missing payment transfer") f.state.requestLogs = [f.requested()];
    if (mismatch === "extra payment transfer") f.state.requestLogs = [f.transferred(), { ...f.transferred(), logIndex: "0x9" }, f.requested()];
    const r = start(t, f); await r.settle(); noPaid(r); noReportReads(f);
    assert.equal(r.state().confirmation.phase, "pending");
    assert.equal(r.state().confirmation.reason, mismatch.startsWith("missing Requested") || mismatch === "Requested body" ? "requested-log-mismatch" : "payment-transfer-mismatch");
    assert.equal(f.state.http.length, 0, "bad chain evidence must be refused before consulting the index");
  });
}

for (const phase of ["refused", "failed"]) {
  test(`${phase} request is terminal, preserves the confirmed payment, and renders no report`, async (t) => {
    const f = setUp(t); await f.purchase(); f.confirm(); f.state.indexed = true;
    f.entry.order.status = "paid"; f.entry.state = phase;
    if (phase === "refused") f.entry.admission = { action: "job.open", result: { kind: "refused" } };
    const r = start(t, f); await r.settle(); noReady(r); noReportReads(f);
    assert.equal(r.state().confirmation.phase, phase);
    assert.match(r.html(), phase === "refused" ? /Research refused/ : /Research failed/);
    assert.match(r.html(), /Payment confirmed by IMD/); assert.equal(r.timers.size, 0);
  });
}

test("TODO native/client.ts loses the admitted job id when /result is still 404, so native/view cannot save it", {
  todo: "readNative assigns snapshot.jobId only after both job and result requests succeed (client.ts:226-232)",
}, async (t) => {
  const f = setUp(t); await f.purchase(); f.admit();
  f.state.resultResponse = api.unknown;
  const r = start(t, f); await r.settle(); noReady(r); noReportReads(f);
  assert.equal(r.state().confirmation.paid, true);
  assert.equal(r.state().confirmation.reason, "awaiting-index");
  assert.equal(source.nativeOrdersOf(ids.PAYER)[0].jobId, JOB, "admission must persist even while the result is unindexed");
});

test("TODO native/client.ts treats a confirmed refusal after job admission as admission-refusal-disagreement", {
  todo: "client.ts:212 rejects admitted.kind === job even when Completed status 1 confirms refusal",
}, async (t) => {
  const f = setUp(t); await f.purchase(); f.finish();
  f.entry.state = "refused"; f.state.completionStatus = 1; f.entry.completion.status = 1;
  f.job.state = f.result.state = "refused"; f.result.complete = false;
  const r = start(t, f); await r.settle(); noReady(r); noReportReads(f);
  assert.equal(r.state().confirmation.paid, true);
  assert.equal(r.state().confirmation.phase, "refused", "a confirmed refusal must end tracking after admission too");
  assert.equal(r.timers.size, 0);
});

test("confirmed failure after admission is terminal and cannot show a result", async (t) => {
  const f = setUp(t); await f.purchase(); f.finish();
  f.entry.state = "failed"; f.state.completionStatus = 2; f.entry.completion.status = 2;
  f.job.state = f.result.state = "failed"; f.result.complete = false;
  const r = start(t, f); await r.settle(); noReady(r); noReportReads(f);
  assert.equal(r.state().confirmation.phase, "failed");
  assert.match(r.html(), /Research failed/); assert.equal(r.timers.size, 0);
});

test("unknown transaction (API 404) and rate limit remain pending and retry without repayment", async (t) => {
  const f = setUp(t); await f.purchase(); f.confirm();
  const r = start(t, f); await r.settle(); noPaid(r);
  assert.equal(r.state().confirmation.reason, "awaiting-index");
  assert.equal(r.timers.values().next().value.ms, 30_000);
  f.state.intakeResponse = api.rateLimit;
  await r.step(); noPaid(r); noReportReads(f);
  assert.equal(r.state().confirmation.reason, "rate-limited");
  assert.equal(r.timers.values().next().value.ms, 42_000);
  f.state.intakeResponse = undefined; f.admit();
  await r.step(); assert.equal(r.state().confirmation.phase, "researching");
  assert.deepEqual(f.state.writes.map((w) => w.functionName), ["approve", "request"]);
});

for (const target of ["job", "result", "snapshot", "route"]) {
  test(`wrong ${target} job id cannot publish the report`, async (t) => {
    const f = setUp(t, target === "snapshot" ? { snapshot: { jobId: OTHER_JOB } } : {});
    await f.purchase(); f.finish();
    if (target === "job") f.job.id = OTHER_JOB;
    if (target === "result") f.result.jobId = OTHER_JOB;
    const r = start(t, f, target === "route" ? { jobId: OTHER_JOB } : {});
    await r.settle(); noReady(r);
    if (target === "route") { assert.equal(r.state().mismatch, true); noPaid(r); noReportReads(f); }
    else if (target === "snapshot") assert.ok(r.state().report.issues.some((s) => s.includes("snapshot is for job")));
    else { assert.equal(r.state().confirmation.reason, "job-identity-mismatch"); noReportReads(f); }
  });
}

for (const evidence of ["Completed log", "completion confirmations", "complete result"]) {
  test(`missing ${evidence} keeps an apparently completed job pending`, async (t) => {
    const f = setUp(t); await f.purchase(); f.finish();
    if (evidence === "Completed log") f.state.completeLog = false;
    if (evidence === "completion confirmations") f.state.head = f.doneBlock + 2n;
    if (evidence === "complete result") f.result.complete = false;
    const r = start(t, f); await r.settle(); noReady(r); noReportReads(f);
    assert.equal(r.state().confirmation.completion, undefined);
  });
}

for (const name of ["report.md", "report.json", "completion snapshot"]) {
  test(`tampered ${name} bytes never establish completion and are hidden from markup`, async (t) => {
    const f = setUp(t); await f.purchase(); f.finish();
    if (name === "completion snapshot") f.d.raw = Buffer.from(f.d.raw.toString().replace('"complete":true', '"complete":false'));
    else {
      const file = f.d.files.find((v) => v.path.endsWith(name));
      const original = f.d.served.get(file.url);
      // Same length distinguishes actual hash checking from a length-only check.
      f.d.served.set(file.url, Buffer.from(original.toString().replace("Fixture", "Altered")));
    }
    const r = start(t, f); await r.settle(); noReady(r);
    assert.doesNotMatch(r.html(), /Altered/);
    assert.ok(r.state().report.issues.length > 0);
    if (name === "completion snapshot") { assert.equal(r.state().report.f.hashOk, false); assert.equal(r.state().report.f.json, undefined); }
    else { assert.ok(r.state().report.f.missing.includes(name)); assert.equal(r.state().report.f.artifacts.find((a) => a.name === name).ok, false); }
    if (name === "report.md") assert.equal(r.state().report.f.text, undefined);
    if (name === "report.json") assert.equal(r.state().report.f.json, undefined);
  });
}

for (const kind of ["absent from snapshot", "HTTP 404"]) {
  test(`missing report.json (${kind}) keeps verified Markdown readable but incomplete`, async (t) => {
    const f = setUp(t, { omitJson: kind === "absent from snapshot" }); await f.purchase(); f.finish();
    if (kind === "HTTP 404") f.d.served.set(f.d.files.find((v) => v.path.endsWith("report.json")).url, null);
    const r = start(t, f); await r.settle(); noReady(r);
    assert.equal(r.state().report.f.hashOk, true); assert.equal(r.state().report.f.textOk, true);
    assert.equal(r.state().report.f.json, undefined);
    assert.match(r.html(), /Verified partial report/); assert.match(r.html(), /rest model favours Comets/);
    assert.ok(r.state().report.issues.some((s) => /missing structured output/.test(s)));
  });
}

test("reload reconstructs the saved order, rechecks confirmation, and opens the report without another write", async (t) => {
  const f = setUp(t); await f.purchase(); f.admit();
  const first = start(t, f); await first.settle(); first.stop();
  const persisted = globalThis.localStorage.entries();
  globalThis.localStorage = memoryStorage(persisted);
  const fresh = await reload(); // Fresh module state, including native/orders and the payment lock.
  const [saved] = fresh.nativeOrdersOf(ids.PAYER.toLowerCase());
  assert.equal(saved.txHash, ids.TX); assert.equal(saved.requestId, ids.REQUEST); assert.equal(saved.jobId, JOB);
  assert.equal(saved.paid, undefined);
  assert.deepEqual(await fresh.submitNativePayment(f.pay), { kind: "reopen", txHash: ids.TX });
  f.state.indexed = false;
  const route = fresh.parseNativeRoute(fresh.nativeJobHash(saved.jobId, saved.txHash));
  const recovered = start(t, f, { txHash: route.txHash, jobId: route.jobId }, fresh);
  await recovered.settle(); noPaid(recovered); noReportReads(f);
  f.finish(); await recovered.step();
  assert.equal(recovered.state().ready, true, recovered.state().report?.issues.join("; "));
  assert.match(recovered.html(), /Report ready/);
  assert.deepEqual(f.state.writes.map((w) => w.functionName), ["approve", "request"]);
});

test("chain evidence changing during artifact download prevents stale success", async (t) => {
  const f = setUp(t); await f.purchase(); f.finish();
  f.state.onArtifact = () => { f.state.head = f.requestBlock + 2n; };
  const r = start(t, f); await r.settle(); noPaid(r);
  assert.equal(r.state().confirmation.reason, "awaiting-confirmations");
  assert.equal(r.state().report, undefined);
});
