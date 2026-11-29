// Customer-interface tests. All confirmations and payments are SIMULATED and injected through trackNative's
// read, fetchReport and saveJob options; every other module (native/policy, native/orders, native/client, swarm) is the real one.
// Run from web/: TMPDIR="$PWD/../test/scratch" node --test tests/native-ui.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import ts from "typescript";
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, cpSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { spawnSync } from "node:child_process";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(web, "..");
const scratch = join(root, "test/scratch");
mkdirSync(scratch, { recursive: true });
const bundled = await build({
  stdin: { contents: `export * from "./src/native/view"; export { nativeJobBody } from "./src/native/body"; export { eventsOf, objectiveOf } from "./src/swarm"; export { leagueByName } from "./src/games"; export { ReportView, reportLangOf, shareHash } from "./src/pages"; export { How } from "./src/pages"; export { WalletProvider } from "./src/wallet"; export { TierTable, PayTerms, priceText } from "./src/tiers"; export { LANGS, hasEntry, setLang, tr } from "./src/i18n"; export { NATIVE_KEYS, NATIVE_ROWS } from "./src/i18n-ui/native"; export { seedNativeOrders } from "./tests/fixtures/native-ui/orders"; export { jsx } from "react/jsx-runtime"; export { renderToStaticMarkup } from "react-dom/server";`, resolveDir: web, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic", logLevel: "silent",
  // ReactDOM's node server bundle has require() calls; use the browser SSR entry, which is still offline.
  alias: { "react-dom/server": join(web, "node_modules/react-dom/server.browser.js") },
});
const file = join(mkdtempSync(join(scratch, "native-ui-")), "bundle.mjs");
writeFileSync(file, bundled.outputFiles[0].text);
// In-memory Web Storage with key()/length, as the real native/orders module enumerates it. Never persisted.
const store = new Map();
globalThis.localStorage = { get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null, getItem: (k) => store.has(k) ? store.get(k) : null,
  setItem: (k, v) => { store.set(String(k), String(v)); }, removeItem: (k) => { store.delete(k); }, clear: () => store.clear() };
globalThis.document = { documentElement: {}, addEventListener() {}, removeEventListener() {} };
const ui = await import(pathToFileURL(file).href);
const { trackNative, parseNativeRoute, nativeJobHash, nativeRetryDelay, payerMatches, jsx, renderToStaticMarkup: render } = ui;
// Fixture-only IDs, never used as configuration or sent to an RPC.
const TX = "0x" + "a7".repeat(32), REQUEST = "0x" + "b8".repeat(32), RESULT = "0x" + "c9".repeat(32);
const JOB = "23c78a90-c1d2-4e5f-8a90-123456789abc", OTHER = "34d89b01-d2e3-4f60-9b01-23456789abcd";
const PAYER = "0x" + "a1".repeat(20), STRANGER = "0x" + "b2".repeat(20);
const BODY = `Report language: English (en)\n1. [NBA] Away at Home | starts 2030-04-01T12:00:00Z | espn basketball/nba 401`;
const COMPLETE = { resultHash: RESULT, uri: "ipfs://offline-report", deliveredAtMs: Date.parse("2030-03-31T12:00:00Z") };
const confirming = (extra = {}) => ({ txHash: TX, phase: "verifying", paid: true, payer: PAYER, requestId: REQUEST, jobId: JOB, body: BODY, completion: COMPLETE, ...extra });
const fetched = (extra = {}) => ({ f: { hashOk: true, jsonOk: false, text: "# Verified research\n\n[Cited research](https://www.espn.com/nba/) supports this analysis.", url: "https://example.test/report" }, complete: true, issues: [], ...extra });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function clock() {
  let next = 0; const tasks = new Map();
  return { tasks, schedule: (fn, ms) => { const id = ++next; tasks.set(id, { fn, ms }); return id; }, cancel: (id) => tasks.delete(id),
    run: () => { const [id, task] = tasks.entries().next().value ?? []; assert.ok(task, "a poll must be scheduled"); tasks.delete(id); task.fn(); return task.ms; } };
}
function start(extra = {}) {
  const time = clock(), states = [], admissions = [], saved = [];
  const tracker = trackNative({ txHash: TX, read: async () => confirming(), fetchReport: async () => fetched(), saveJob: (...args) => saved.push(args), onChange: (s) => states.push(s), onAdmission: (j) => admissions.push(j), random: () => 0.5, schedule: time.schedule, cancel: time.cancel, ...extra });
  return { ...tracker, time, states, admissions, saved, get state() { return states.at(-1); } };
}
const status = (state, extra = {}) => render(jsx(ui.NativeStatus, { state, txHash: TX, jobId: JOB, payer: PAYER, onRetry() {}, ...extra }));

test("routes: tx immediately, admitted job with tx, standalone UUID recovery and malformed links", () => {
  assert.deepEqual(parseNativeRoute(`#/tx/${TX}`), { kind: "tx", txHash: TX });
  assert.deepEqual(parseNativeRoute(nativeJobHash(JOB, TX)), { kind: "job", jobId: JOB, txHash: TX });
  assert.deepEqual(parseNativeRoute(`#/job/${JOB}`), { kind: "job", jobId: JOB });
  for (const path of ["#/tx/nope", "#/tx/", "#/job/not-a-uuid", `#/job/${JOB}?tx=nope`, `#/job/${JOB}?tx=${TX}&tx=${TX}`, `#/tx/${TX}/extra`, `#/tx/${TX}?tx=${TX}`]) assert.equal(parseNativeRoute(path).kind, "invalid", path);
  assert.equal(parseNativeRoute("#/sports"), null);
  assert.equal(parseNativeRoute(`#/r/${REQUEST}/12`), null, "historical report route remains separate");
});

test("new purchases mount only NativeCheckout; real submission callback closes and navigates to tx immediately", () => {
  const src = ts.createSourceFile("main.tsx", readFileSync(join(web, "src/main.tsx"), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const checkouts = [], imports = [];
  function visit(n) {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && /Checkout|Preview/.test(n.tagName.getText(src))) checkouts.push(n);
    if (ts.isImportDeclaration(n)) imports.push(n.getText(src));
    ts.forEachChild(n, visit);
  } visit(src);
  assert.equal(checkouts.length, 1);
  assert.equal(checkouts[0].tagName.getText(src), "NativeCheckout");
  assert.ok(imports.some((s) => /NativeCheckout/.test(s) && /["']\.\/checkout["']/.test(s)));
  assert.ok(imports.some((s) => /NATIVE_RESEARCH_OPEN/.test(s) && /native\/policy/.test(s)));
  const callbacks = Object.fromEntries(checkouts[0].attributes.properties.filter(ts.isJsxAttribute).map((a) => [a.name.text, a.initializer.expression.getText(src)]));
  let open = true; const location = { hash: "#/picks" };
  const context = vm.createContext({ location, setPay: (value) => { open = value; } });
  const callback = (source) => vm.runInContext(ts.transpile(`(${source})`, { target: ts.ScriptTarget.ES2022 }), context);
  callback(callbacks.onClose)(); assert.equal(open, false);
  open = true; callback(callbacks.onSubmitted)(TX);
  assert.equal(open, false); assert.equal(location.hash, `#/tx/${TX}`);
});

test("pending and index lag poll at about 30 seconds, never load a report or claim paid", async () => {
  let loads = 0;
  const r = start({ read: async () => ({ txHash: TX, phase: "pending", paid: false }), fetchReport: async () => { loads++; return fetched(); } });
  await flush(); assert.equal(r.state.ready, false); assert.equal(loads, 0);
  assert.equal(r.time.tasks.values().next().value.ms, 30_000);
  assert.match(status(r.state), /Awaiting IMD confirmation/);
  assert.doesNotMatch(status(r.state), /Payment confirmed by IMD|Report ready/);
  assert.match(status(r.state), /do not pay again/);
  r.stop(); assert.equal(r.time.tasks.size, 0);
});

test("admission persists the specified mapping and supports reload directly from the tx URL", async () => {
  const r = start({ read: async () => confirming({ phase: "researching", completion: undefined }) });
  await flush(); assert.deepEqual(r.saved, [[TX, REQUEST, JOB]]); assert.deepEqual(r.admissions, [JOB]); r.stop();
  const route = parseNativeRoute(nativeJobHash(JOB, TX));
  const reloaded = start({ txHash: route.txHash, jobId: route.jobId });
  await flush(); assert.equal(reloaded.state.ready, true); reloaded.stop();
});

test("verified success requires a matching paid confirmation after fetch and stops polling", async () => {
  const calls = [];
  const r = start({ jobId: JOB, read: async (hash, signal) => { calls.push(["read", hash]); assert.ok(signal instanceof AbortSignal); return confirming(); },
    fetchReport: async (input, signal) => { calls.push(["fetch", input]); assert.ok(signal instanceof AbortSignal); return fetched(); } });
  await flush();
  assert.deepEqual(calls.map(([kind]) => kind), ["read", "fetch", "read"]);
  assert.deepEqual(calls[1][1], { requestId: REQUEST, jobId: JOB, body: BODY, ...COMPLETE });
  assert.equal(r.state.ready, true); assert.equal(r.time.tasks.size, 0);
  assert.match(status(r.state), /Report ready/); assert.match(status(r.state), /Payment confirmed by IMD/);
  r.stop();
});

test("unpaid verifying response never loads a report or earns a paid/completed badge", async () => {
  let loads = 0;
  const r = start({ read: async () => confirming({ paid: false }), fetchReport: async () => { loads++; return fetched(); } });
  await flush(); assert.equal(loads, 0); assert.equal(r.saved.length, 0);
  const html = status({ ...r.state, report: fetched(), ready: true });
  assert.doesNotMatch(html, /Payment confirmed by IMD|Report ready|Verified research/); r.stop();
});

test("a route UUID must equal confirmation.jobId; mismatch hides payment and report and permits recovery", async () => {
  let loads = 0;
  const r = start({ jobId: OTHER, fetchReport: async () => { loads++; return fetched(); } });
  await flush(); assert.equal(r.state.mismatch, true); assert.equal(r.state.ready, false); assert.equal(loads, 0);
  const html = status(r.state, { jobId: OTHER });
  assert.match(html, /Transaction and job do not match/); assert.match(html, /Intake transaction hash/);
  assert.doesNotMatch(html, /Payment confirmed by IMD|Report ready|Verified research/); assert.equal(r.time.tasks.size, 0); r.stop();
});

test("a different tx returned by the reader cannot be used for admission or payment", async () => {
  const r = start({ read: async () => confirming({ txHash: REQUEST }) });
  await flush(); assert.equal(r.state.mismatch, true); assert.equal(r.saved.length, 0); assert.equal(r.admissions.length, 0); r.stop();
});

test("unadmitted UUID is not a payment receipt even when the tx has paid=true", async () => {
  const r = start({ jobId: JOB, read: async () => confirming({ jobId: undefined }) });
  await flush(); assert.equal(r.state.ready, false); assert.equal(r.saved.length, 0);
  assert.doesNotMatch(status(r.state), /Payment confirmed by IMD|Report ready/); r.stop();
});

test("readable verified partial text and issues survive retries until complete=true", async () => {
  let complete = false;
  const r = start({ fetchReport: async () => fetched({ complete, issues: complete ? [] : ["report.json has not verified yet"] }) });
  await flush(); assert.equal(r.state.ready, false);
  let html = status(r.state);
  assert.match(html, /Verified partial report/); assert.match(html, /Verified research/); assert.match(html, /report.json has not verified yet/);
  assert.doesNotMatch(html, /Report ready/);
  complete = true; r.time.run(); await flush(); html = status(r.state);
  assert.match(html, /Report ready/); assert.doesNotMatch(html, /Verified partial report/); assert.equal(r.time.tasks.size, 0); r.stop();
});

test("confirmation changes while a report downloads invalidate the fetched report", async () => {
  let reads = 0;
  const r = start({ read: async () => ++reads === 1 ? confirming() : confirming({ paid: false, phase: "pending", completion: undefined }) });
  await flush(); assert.equal(r.state.ready, false); assert.equal(r.state.report, undefined);
  assert.doesNotMatch(status(r.state), /Report ready|Payment confirmed by IMD|Verified research/); r.stop();
});

test("changed result hash, body, timestamp or job after fetch cannot publish a stale report", async () => {
  for (const extra of [{ completion: { ...COMPLETE, resultHash: REQUEST } }, { body: BODY + "\nnew brief" }, { completion: { ...COMPLETE, deliveredAtMs: COMPLETE.deliveredAtMs + 1 } }, { jobId: OTHER }]) {
    let reads = 0; const r = start({ jobId: JOB, read: async () => ++reads === 1 ? confirming() : confirming(extra) });
    await flush(); assert.equal(r.state.ready, false); assert.equal(r.state.report, undefined); r.stop();
  }
});

test("terminal failed/refused/blocked jobs stop; manual retry reads again without sending a payment", async () => {
  for (const phase of ["failed", "refused", "blocked"]) {
    let failed = true;
    const r = start({ jobId: JOB, read: async () => failed ? confirming({ phase, paid: phase !== "failed", reason: "Simulated terminal outcome" }) : confirming() });
    await flush(); assert.equal(r.time.tasks.size, 0); assert.equal(r.state.ready, false);
    assert.match(status(r.state), /Research (failed|refused|blocked)/);
    assert.match(status(r.state), /Simulated terminal outcome/);
    failed = false; r.retry(); await flush(); assert.equal(r.state.ready, true); r.stop();
  }
});

test("transport errors back off, respect Retry-After, clear ready and allow manual retry", async () => {
  let fail = true;
  const r = start({ read: async () => { if (fail) throw Object.assign(new Error("private transport details"), { retryAfterMs: 150_000 }); return confirming(); } });
  await flush(); assert.equal(r.state.ready, false); assert.equal(r.time.tasks.values().next().value.ms, 150_000);
  assert.match(status(r.state), /Retry without paying again/); assert.doesNotMatch(status(r.state), /private transport details/);
  fail = false; r.retry(); await flush(); assert.equal(r.state.ready, true); assert.equal(r.time.tasks.size, 0); r.stop();
  assert.equal(nativeRetryDelay(0, undefined, 0), 25_500);
  assert.equal(nativeRetryDelay(0, undefined, 1), 34_500);
  assert.equal(nativeRetryDelay(0, 180_000, 0), 180_000);
  assert.equal(nativeRetryDelay(20, undefined, 0.5), 300_000);
});

test("no overlapping reads, including repeated manual retry of a reader ignoring abort", async () => {
  let release, active = 0, max = 0, calls = 0;
  const r = start({ read: async () => { calls++; active++; max = Math.max(max, active); if (calls === 1) await new Promise((resolve) => { release = resolve; }); active--; return { txHash: TX, phase: "pending", paid: false }; } });
  r.retry(); r.retry(); assert.equal(calls, 1);
  release(); await flush(); assert.equal(calls, 2); assert.equal(max, 1); assert.equal(r.state.ready, false); r.stop();
});

test("visibility pauses polling and aborts in-flight reads, then resumes once on return", async () => {
  let release, signal, reads = 0;
  const r = start({ read: async (_tx, s) => { reads++; signal = s; if (reads === 1) await new Promise((resolve) => { release = resolve; }); return { txHash: TX, phase: "pending", paid: false }; } });
  r.setVisible(false); assert.equal(signal.aborted, true); release(); await flush();
  assert.equal(r.time.tasks.size, 0); assert.equal(reads, 1);
  r.setVisible(true); await flush(); assert.equal(reads, 2); assert.equal(r.time.tasks.size, 1); r.stop();
  const hidden = start({ visible: false }); await flush(); assert.equal(hidden.states.length, 0); hidden.setVisible(true); await flush(); assert.equal(hidden.state.ready, true); hidden.stop();
});

test("unmount/account change cancellation fences late responses and never saves old mappings", async () => {
  let release, signal;
  const old = start({ read: async (_tx, s) => { signal = s; await new Promise((resolve) => { release = resolve; }); return confirming(); } });
  const emitted = old.states.length; old.stop(); assert.equal(signal.aborted, true);
  const next = start({ read: async () => confirming({ payer: STRANGER }) }); await flush();
  release(); await flush(); assert.equal(old.states.length, emitted); assert.equal(old.saved.length, 0);
  assert.equal(next.state.ready, true); assert.doesNotMatch(status(next.state), /Your confirmed order/); next.stop();
  const src = readFileSync(join(web, "src/native/view.tsx"), "utf8");
  assert.match(src, /const key = `\$\{address/); assert.match(src, /\[txHash, jobId, address\]/);
});

test("stop during artifact download fences late report and final confirmation", async () => {
  let release, signal, reads = 0;
  const r = start({ read: async () => { reads++; return confirming(); }, fetchReport: async (_input, s) => { signal = s; await new Promise((resolve) => { release = resolve; }); return fetched(); } });
  await flush(); r.stop(); assert.equal(signal.aborted, true); release(); await flush();
  assert.equal(reads, 1); assert.equal(r.state.ready, false); assert.equal(r.time.tasks.size, 0);
});

test("payer labels require a matching connected customer; local records are never payment proof", () => {
  assert.equal(payerMatches(PAYER.toUpperCase(), PAYER), true);
  assert.equal(payerMatches(PAYER, STRANGER), false); assert.equal(payerMatches(PAYER, null), false);
  const state = { confirmation: confirming(), report: fetched(), loading: false, ready: true };
  assert.match(status(state), /Your confirmed order/);
  assert.doesNotMatch(status(state, { payer: STRANGER }), /Your confirmed order/);
  ui.seedNativeOrders([{ txHash: TX, payer: PAYER, slipId: REQUEST, body: BODY, amount: "500000000000000000", createdAt: COMPLETE.deliveredAtMs, requestId: REQUEST, jobId: JOB },
    { txHash: REQUEST, payer: STRANGER, slipId: RESULT, body: "someone else's order", amount: "1", createdAt: COMPLETE.deliveredAtMs }]);
  const html = render(jsx(ui.NativeOrders, { payer: PAYER }));
  assert.match(html, /Away at Home/); assert.match(html, new RegExp(`job/${JOB}\\?tx=${TX}`));
  assert.doesNotMatch(html, /someone else|Payment confirmed by IMD|Report ready/);
});

test("real ReportView renders probabilities, research and citations against body events and actual delivery time", () => {
  const f = fetched().f;
  f.jsonOk = true;
  f.json = { generatedAt: "2030-03-31T11:00:00Z", games: [{ espnId: "401", league: "NBA", label: "Away at Home", probability: 0.62, bookmakerProbability: 0.55,
    verdict: "pick", confidence: "medium", pick: { market: "moneyline", selection: "Home" }, supporting: ["Verified form research"], opposing: ["Travel uncertainty"],
    sources: [{ url: "https://www.espn.com/nba/", title: "ESPN fixture source", accessedAt: "2030-03-31T10:00:00Z" }] }] };
  const html = status({ confirmation: confirming(), report: { f, complete: true, issues: [] }, ready: true, loading: false });
  assert.match(html, /Away at Home/); assert.match(html, /62%/); assert.match(html, /Verified form research/);
  assert.match(html, /https:\/\/www.espn.com\/nba\//); assert.match(html, /ESPN fixture source/); assert.match(html, /Travel uncertainty/);
  // v3 timestamp validation is performed by the preserved ReportView against the deliveredAtMs passed by NativeStatus.
  const src = readFileSync(join(web, "src/native/view.tsx"), "utf8");
  assert.match(src, /events=\{eventsOf\(s.body!\)\}/); assert.match(src, /deliveredAtMs=\{input.deliveredAtMs\}/);
});

test("native copy uses the live checkout quote; historical escrow pricing helpers are preserved", () => {
  const html = render(jsx(ui.TierTable, { n: 14 }));
  assert.match(html, /current IMD fee is quoted at checkout/); assert.doesNotMatch(html, /Price tiers|1\.5 IMD|2 IMD|refund/);
  assert.equal(ui.priceText(14), "2", "legacy receipt and recovery amount remains unchanged");
  assert.match(render(jsx(ui.PayTerms, { n: 14, due: "historical deadline" })), /historical deadline/);
});

test("all native strings, including nested view.tsx keys, have translations in every supported catalogue", () => {
  for (const { id } of ui.LANGS) {
    if (id === "en" || id === "en-NG") continue;
    assert.equal(ui.NATIVE_ROWS[id].length, ui.NATIVE_KEYS.length, id);
    ui.setLang(id);
    for (const key of ui.NATIVE_KEYS) { assert.ok(ui.hasEntry(id, key), `${id}: ${key}`); assert.ok(ui.tr(key), `${id}: empty ${key}`); }
  }
  const source = ts.createSourceFile("view.tsx", readFileSync(join(web, "src/native/view.tsx"), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const keys = new Set();
  function literal(n) { if (ts.isStringLiteral(n)) keys.add(n.text); else if (ts.isConditionalExpression(n)) { literal(n.whenTrue); literal(n.whenFalse); } }
  function visit(n) { if (ts.isCallExpression(n) && n.expression.getText(source) === "t" && n.arguments[0]) literal(n.arguments[0]); ts.forEachChild(n, visit); } visit(source);
  for (const { id } of ui.LANGS) for (const key of keys) assert.ok(ui.hasEntry(id, key), `nested native UI: ${id}: ${key}`);
  ui.setLang("en");
});


test("standalone UUID and invalid links render transaction recovery without paid or complete claims", () => {
  for (const route of [{ kind: "job", jobId: JOB }, { kind: "invalid" }]) {
    const html = render(jsx(ui.WalletProvider, { children: jsx(ui.NativeResearch, { route }) }));
    assert.match(html, /Intake transaction hash/); assert.match(html, /Recover research/);
    assert.doesNotMatch(html, /Payment confirmed by IMD|Report ready/);
    if (route.kind === "job") assert.match(html, /job ID alone does not confirm payment/);
  }
});

test("incomplete admission and missing/invalid delivery timestamps cannot invoke the report reader", async () => {
  for (const extra of [{ requestId: undefined }, { body: undefined }, { completion: undefined },
    { completion: { ...COMPLETE, deliveredAtMs: NaN } }, { completion: { ...COMPLETE, deliveredAtMs: 0 } }]) {
    let loads = 0;
    const r = start({ read: async () => confirming(extra), fetchReport: async () => { loads++; return fetched(); } });
    await flush(); assert.equal(loads, 0); assert.equal(r.state.ready, false); r.stop();
  }
});

test("retryable report errors retain verified partial research and never turn it into a ready report", async () => {
  let fail = false;
  const r = start({ fetchReport: async () => { if (fail) throw new Error("gateway unavailable"); return fetched({ complete: false, issues: ["one file missing"] }); } });
  await flush(); fail = true; r.time.run(); await flush();
  assert.equal(r.state.ready, false); assert.ok(r.state.error);
  const html = status(r.state); assert.match(html, /Verified research/); assert.match(html, /one file missing/); assert.doesNotMatch(html, /Report ready/);
  r.stop();
});

test("unverified partial prose and predictions are excluded from the native report display", () => {
  const report = { f: { hashOk: false, jsonOk: false, text: "unverified prose", url: "https://example.test/report", json: { games: [{ label: "unverified event", probability: 0.99 }] } }, complete: false, issues: ["hash mismatch"] };
  const html = status({ confirmation: confirming(), report, loading: false, ready: false });
  assert.doesNotMatch(html, /unverified prose|unverified event|99%/); assert.match(html, /hash mismatch/);
});

test("known native orders use tx/job tracking links even when listed by historical archive readers", () => {
  ui.seedNativeOrders([{ txHash: TX, payer: PAYER, requestId: REQUEST, jobId: JOB, slipId: RESULT, body: BODY, amount: "1", createdAt: COMPLETE.deliveredAtMs }]);
  assert.equal(ui.shareHash({ tx: TX, payer: PAYER, requestId: REQUEST, block: 123n }), nativeJobHash(JOB, TX));
  assert.equal(ui.shareHash({ tx: TX, payer: STRANGER, requestId: REQUEST, block: 123n }), `#/r/${REQUEST}/123`);
  assert.equal(ui.shareHash({ requestId: RESULT, block: 123n }), `#/r/${RESULT}/123`);
});

test("customer source typechecks as merged, with the real native peers, in a disposable scratch copy", () => {
  const dir = mkdtempSync(join(scratch, "native-typecheck-"));
  cpSync(join(web, "src"), join(dir, "src"), { recursive: true });
  symlinkSync(join(web, "node_modules"), join(dir, "node_modules"), "dir");
  const config = JSON.parse(readFileSync(join(web, "tsconfig.json"), "utf8")); config.include = ["src"];
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(config));
  const checked = spawnSync(process.execPath, [join(web, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", dir], { encoding: "utf8", timeout: 60_000 });
  assert.equal(checked.status, 0, checked.stdout + checked.stderr + (checked.error ?? ""));
});

test("the view reads a job body exactly as native/body.ts writes it (JSON with objective and outputs)", () => {
  const league = ui.leagueByName("NBA");
  const game = { key: "nba-401", league, label: "Away at Home", title: "Away at Home", start: "2030-04-01T12:00:00Z", espnId: "401",
    competitors: [{ name: "Away", side: "away" }, { name: "Home", side: "home" }] };
  const body = ui.nativeJobBody([game]);
  const envelope = JSON.parse(body);
  assert.equal(typeof envelope.objective, "string"); assert.ok(Array.isArray(envelope.outputs));
  assert.ok(envelope.outputs.some((o) => o.path === "artifacts/report.json"));
  assert.ok(!body.includes("\n1. [NBA]"), "the event line lives inside the JSON objective, not as a raw body line");
  const events = ui.eventsOf(body);
  assert.equal(events.length, 1); assert.equal(events[0].label, "Away at Home");
  assert.equal(ui.reportLangOf(body), "en");
  const f = fetched().f;
  f.jsonOk = true;
  f.json = { generatedAt: "2030-03-31T11:00:00Z", games: [{ espnId: "401", league: "NBA", label: "Away at Home", probability: 0.62, bookmakerProbability: 0.55,
    verdict: "pick", confidence: "medium", pick: { market: "moneyline", selection: "Home" }, supporting: ["Verified form research"], opposing: ["Travel uncertainty"],
    sources: [{ url: "https://www.espn.com/nba/", title: "ESPN fixture source", accessedAt: "2030-03-31T10:00:00Z" }] }] };
  const html = status({ confirmation: confirming({ body }), report: { f, complete: true, issues: [] }, ready: true, loading: false });
  assert.match(html, /Report ready/); assert.match(html, /Payment confirmed by IMD/);
  assert.match(html, /Away at Home/); assert.match(html, /62%/); assert.match(html, /Verified form research/);
  assert.match(html, /ESPN fixture source/); assert.match(html, /Travel uncertainty/);
  assert.doesNotMatch(html, /&quot;objective&quot;|artifacts\/report\.json/, "the raw JSON envelope is never shown to the customer");
  // Same body, unpaid: nothing from the report is rendered.
  const unpaid = status({ confirmation: confirming({ body, paid: false }), report: { f, complete: true, issues: [] }, ready: true, loading: false });
  assert.doesNotMatch(unpaid, /Report ready|Payment confirmed by IMD|Verified form research|62%/);
});
