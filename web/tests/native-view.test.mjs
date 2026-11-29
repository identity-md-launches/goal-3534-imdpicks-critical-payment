// Offline status-view regressions. Real trackNative, NativeStatus and ReportView; injected reads/downloads.
// Run from web/: TMPDIR="$PWD/../test/scratch/status-view/tmp" node --test tests/native-view.test.mjs
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { build } from "esbuild";
import ts from "typescript";
import { TX, REQUEST, JOB, OTHER_JOB, PAYER, BODY, COMPLETION, snapshot, report, predictions, REASONS, UNKNOWN_REASON } from "./fixtures/native-view/scenarios.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = join(web, "../test/scratch/status-view");
mkdirSync(scratch, { recursive: true });
const source = ts.createSourceFile("view.tsx", readFileSync(join(web, "src/native/view.tsx"), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const bundled = await build({
  stdin: { contents: `
    export * from "./src/native/view";
    export { translationCalls, translations } from "./tests/fixtures/native-view/i18n";
    export { jsx } from "react/jsx-runtime";
    export { renderToStaticMarkup } from "react-dom/server";
  `, resolveDir: web, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic", logLevel: "silent",
  alias: { "react-dom/server": join(web, "node_modules/react-dom/server.browser.js") },
  plugins: [{ name: "record-view-translations", setup(builder) {
    builder.onResolve({ filter: /^\.\.\/i18n$/ }, (args) => args.importer === join(web, "src/native/view.tsx")
      ? { path: join(web, "tests/fixtures/native-view/i18n.ts") } : undefined);
  } }],
});
const file = join(mkdtempSync(join(scratch, "bundle-")), "view.mjs");
writeFileSync(file, bundled.outputFiles[0].text);
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { documentElement: {}, addEventListener() {}, removeEventListener() {} };
let networkCalls = 0;
globalThis.fetch = async () => { networkCalls++; throw new Error("Unexpected network access in an offline view test"); };
after(() => assert.equal(networkCalls, 0, "no RPC, API or artifact requests are permitted"));
const ui = await import(pathToFileURL(file).href);
const htmlEscape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
function status(state, props = {}) {
  ui.translationCalls.length = 0;
  return ui.renderToStaticMarkup(ui.jsx(ui.NativeStatus, { state, txHash: TX, jobId: JOB, payer: PAYER, onRetry() {}, ...props }));
}
async function flush() { for (let i = 0; i < 20; i++) await Promise.resolve(); }
function clock() {
  let next = 0;
  const tasks = new Map();
  return { tasks,
    schedule: (fn, ms) => { const id = ++next; tasks.set(id, { fn, ms }); return id; },
    cancel: (id) => tasks.delete(id),
    run() { assert.equal(tasks.size, 1); const [id, { fn }] = tasks.entries().next().value; tasks.delete(id); fn(); },
  };
}
function start(t, { read = async () => snapshot(), fetchReport = async () => report(), ...options } = {}) {
  const time = clock(), states = [], downloads = [], saved = [], admissions = [];
  const tracker = ui.trackNative({ txHash: TX, jobId: JOB, random: () => 0.5, schedule: time.schedule, cancel: time.cancel,
    read, fetchReport: async (...args) => { downloads.push(args); return fetchReport(...args); },
    saveJob: (...args) => saved.push(args), onChange: (state) => states.push(state), onAdmission: (id) => admissions.push(id), ...options,
  });
  t.after(tracker.stop);
  return { ...tracker, time, states, downloads, saved, admissions, get state() { return states.at(-1); } };
}

for (const reason of ["awaiting-confirmations", "awaiting-index", "api-unavailable", "read-unavailable"]) {
  test(`job route retains current paid confirmation without a job ID: ${reason}`, async (t) => {
    const r = start(t, { read: async () => snapshot({ jobId: undefined, phase: "pending", completion: undefined, reason }) });
    await flush();
    const html = status(r.state);
    assert.match(html, /Payment confirmed by IMD/);
    assert.ok(html.includes(`Job ID: ${JOB}`));
    assert.ok(html.includes(`Your confirmed order: ${PAYER}`));
    assert.ok(html.includes(htmlEscape(REASONS[reason])));
    assert.doesNotMatch(html, /Report ready|Transaction and job do not match|Swarm report/);
    assert.equal(r.downloads.length, 0);
    assert.deepEqual(r.saved, []);
    assert.deepEqual(r.admissions, []);
    assert.equal(r.state.ready, false);
    assert.equal(r.time.tasks.size, 1);
  });
}

test("the job ID in the address never supplies payment evidence", async (t) => {
  const r = start(t, { read: async () => snapshot({ paid: false, jobId: undefined, phase: "pending", reason: "awaiting-paid-order" }) });
  await flush();
  const html = status(r.state);
  assert.ok(html.includes(`Job ID: ${JOB}`));
  assert.ok(html.includes(REASONS["awaiting-paid-order"]));
  assert.doesNotMatch(html, /Payment confirmed by IMD|Your confirmed order|Report ready|Swarm report/);
  assert.equal(r.downloads.length, 0);
});

test("a tx-only URL keeps confirmed payment without inventing a job ID", async (t) => {
  const r = start(t, { jobId: undefined, read: async () => snapshot({ jobId: undefined, phase: "pending" }) });
  await flush();
  const html = status(r.state, { jobId: undefined, payer: null });
  assert.match(html, /Payment confirmed by IMD/);
  assert.ok(html.includes(`Payer: ${PAYER}`));
  assert.doesNotMatch(html, /Job ID|Report ready/);
});

test("a different job or transaction still hides the payment, payer, reason and report", async (t) => {
  for (const extra of [{ jobId: OTHER_JOB }, { txHash: REQUEST }]) {
    const rejected = snapshot({ ...extra, reason: "read-unavailable" });
    const r = start(t, { read: async () => rejected });
    await flush();
    assert.equal(r.state.mismatch, true);
    assert.equal(r.downloads.length, 0);
    assert.equal(r.saved.length, 0);
    for (const state of [r.state, { confirmation: rejected, report: report(), loading: false, ready: true }]) {
      const html = status(state);
      assert.doesNotMatch(html, /Payment confirmed by IMD|Your confirmed order|Job ID|Report ready|Swarm report|read-unavailable|Verified research/);
    }
    assert.match(status(r.state), /Transaction and job do not match/);
  }
});

test("job and transaction matching remain case insensitive", async (t) => {
  const r = start(t, { read: async () => snapshot({ txHash: TX.toUpperCase(), jobId: JOB.toUpperCase() }) });
  await flush();
  assert.match(status(r.state), /Report ready|Payment confirmed by IMD/);
  assert.equal(r.state.ready, true);
});

test("index recovery proceeds through read, verified download and reconfirmation", async (t) => {
  let recovered = false;
  const calls = [];
  const r = start(t, {
    read: async (hash, signal) => {
      calls.push("read"); assert.equal(hash, TX); assert.ok(signal instanceof AbortSignal);
      return recovered ? snapshot() : snapshot({ jobId: undefined, completion: undefined, phase: "pending", reason: "awaiting-index" });
    },
    fetchReport: async (input, signal) => {
      calls.push("download"); assert.deepEqual(input, { requestId: REQUEST, jobId: JOB, body: BODY, ...COMPLETION });
      assert.ok(signal instanceof AbortSignal); return report();
    },
  });
  await flush();
  assert.match(status(r.state), /Payment confirmed by IMD/);
  assert.doesNotMatch(status(r.state), /Report ready/);
  recovered = true; r.time.run(); await flush();
  assert.deepEqual(calls, ["read", "read", "download", "read"]);
  assert.match(status(r.state), /Report ready/);
  assert.match(status(r.state), /Verified research/);
  assert.equal(r.time.tasks.size, 0);
});

test("losing a job ID after download retains current payment but cannot publish the report", async (t) => {
  let reads = 0;
  const r = start(t, { read: async () => ++reads === 1 ? snapshot() : snapshot({ jobId: undefined, phase: "pending", completion: undefined, reason: "read-unavailable" }) });
  await flush();
  assert.equal(r.downloads.length, 1);
  assert.equal(r.state.report, undefined);
  assert.match(status(r.state), /Payment confirmed by IMD/);
  assert.doesNotMatch(status(r.state), /Report ready|Verified research/);
});

test("a new unpaid snapshot removes the old payment confirmation even if its job ID is absent", async (t) => {
  let paid = true;
  const r = start(t, { read: async () => snapshot({ jobId: undefined, phase: "pending", completion: undefined, paid }) });
  await flush(); assert.match(status(r.state), /Payment confirmed by IMD/);
  paid = false; r.time.run(); await flush();
  assert.doesNotMatch(status(r.state), /Payment confirmed by IMD|Report ready|Your confirmed order/);
});

// Exercise the production session effect (including its real admission callback) with injected tracker IO.
// This needs no DOM library; it models the browser's same-document location/history behavior explicitly.
function sessionEffect() {
  const session = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "NativeResearchSession");
  let effect;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "useEffect") effect = node.arguments[0];
    ts.forEachChild(node, visit);
  }
  assert.ok(session); visit(session); assert.ok(effect);
  return ts.transpileModule(`(${effect.getText(source)})()`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
}
function browserHistory() {
  const entries = ["#/picks", `#/tx/${TX}`], changes = [], listeners = new Set();
  let index = 1;
  const changed = () => { changes.push(entries[index]); listeners.forEach((fn) => fn()); };
  const location = {
    get hash() { return entries[index]; },
    set hash(value) { if (value === entries[index]) return; entries.splice(index + 1); entries.push(value); index++; changed(); },
    replace(value) { if (value === entries[index]) return; entries[index] = value; changed(); },
  };
  return { entries, changes, location, listeners, back() { if (index > 0) { index--; changed(); } } };
}
test("admission replaces the tx history entry, notifies the router and Back reaches the previous page", async (t) => {
  const browser = browserHistory(), time = clock(), states = [], visibilityListeners = new Set();
  let route;
  browser.listeners.add(() => { route = ui.parseNativeRoute(browser.location.hash); });
  const cleanup = vm.runInNewContext(sessionEffect(), {
    txHash: TX, jobId: undefined, location: browser.location, nativeJobHash: ui.nativeJobHash,
    document: { hidden: false, addEventListener: (_name, fn) => visibilityListeners.add(fn), removeEventListener: (_name, fn) => visibilityListeners.delete(fn) },
    setState: (state) => states.push(state), setRetry() {},
    trackNative: (options) => ui.trackNative({ ...options,
      read: async () => snapshot({ phase: "researching", completion: undefined }),
      fetchReport: async () => { assert.fail("an admitted research job must not load a report"); }, saveJob() {},
      schedule: time.schedule, cancel: time.cancel,
    }),
  });
  t.after(cleanup);
  await flush();
  assert.deepEqual(browser.entries, ["#/picks", ui.nativeJobHash(JOB, TX)]);
  assert.deepEqual(route, { kind: "job", jobId: JOB, txHash: TX });
  assert.match(status(states.at(-1)), /Payment confirmed by IMD/);
  // A subsequent admission poll does not add another history entry or hashchange.
  time.run(); await flush(); assert.equal(browser.changes.length, 1);
  cleanup(); assert.equal(visibilityListeners.size, 0); assert.equal(time.tasks.size, 0);
  browser.back(); assert.equal(browser.location.hash, "#/picks"); assert.equal(route, null);
});

for (const [reason, message] of Object.entries(REASONS)) {
  test(`reader reason is a translated sentence with a small diagnostic code: ${reason}`, async (t) => {
    const r = start(t, { read: async () => snapshot({ phase: "pending", completion: undefined, reason }) });
    await flush();
    const html = status(r.state);
    assert.ok(html.includes(htmlEscape(message)), `${reason}: missing customer sentence`);
    assert.ok(ui.translationCalls.includes(message), `${reason}: sentence must pass through t()`);
    assert.match(html, new RegExp(`<small[^>]*>${reason}</small>`));
    assert.doesNotMatch(html, /Report ready/);
    assert.equal(r.downloads.length, 0);
  });
}

test("reason fixtures cover all current reader reasons and incoming terminal classifications", () => {
  const client = readFileSync(join(web, "src/native/client.ts"), "utf8");
  const codes = new Set([...client.matchAll(/(?:new PendingRead\(|reason:\s*)"([a-z-]+)"/g)].map((match) => match[1]));
  for (const match of client.matchAll(/terminal\("[a-z]+",\s*"([a-z-]+)"\)/g)) codes.add(match[1]);
  for (const state of ["failed", "refused", "blocked"]) codes.add(`request-${state}`);
  for (const state of ["failed", "refused", "blocked", "cancelled"]) codes.add(`job-${state}`);
  for (const reason of ["awaiting-receipt", "unsupported-transaction", "not-an-intake-request"]) codes.add(reason);
  for (const reason of codes) assert.ok(Object.hasOwn(REASONS, reason), `Reader reason has no regression case: ${reason}`);
});

test("unknown reason codes use a translated fallback and remain escaped in small print", async (t) => {
  for (const reason of ["future-reader-code", "toString", "<img src=x onerror=alert(1)>"]) {
    const r = start(t, { read: async () => snapshot({ phase: "pending", reason }) });
    await flush();
    const html = status(r.state);
    assert.ok(html.includes(htmlEscape(UNKNOWN_REASON)));
    assert.ok(ui.translationCalls.includes(UNKNOWN_REASON));
    assert.ok(html.includes(`<small class="fine">${htmlEscape(reason)}</small>`));
    assert.doesNotMatch(html, /<img/);
  }
});

test("conflicting IMD records are identified as disagreements, not ordinary index waiting", async (t) => {
  for (const reason of ["job-completion-disagreement", "job-result-disagreement", "intake-completion-disagreement", "admission-refusal-disagreement"]) {
    const r = start(t, { read: async () => snapshot({ phase: "pending", reason }) });
    await flush();
    const html = status(r.state);
    assert.match(html, /IMD records disagree/);
    assert.ok(html.includes(htmlEscape(REASONS[reason])));
    assert.doesNotMatch(html, /Confirmation may take time|Awaiting IMD confirmation|Report ready/);
  }
});

test("terminal failures keep confirmed payment and show the failure reason without a report", async (t) => {
  for (const phase of ["failed", "refused", "blocked"]) {
    const r = start(t, { read: async () => snapshot({ phase, reason: `job-${phase}` }) });
    await flush();
    const html = status(r.state);
    assert.ok(html.includes(`Research ${phase}`));
    assert.ok(html.includes(REASONS[`job-${phase}`]));
    assert.match(html, /Payment confirmed by IMD/);
    assert.doesNotMatch(html, /Report ready|Swarm report/);
    assert.equal(r.time.tasks.size, 0);
  }
});

test("report issues pass through t() even when the rejected snapshot has no displayable report", async (t) => {
  const issue = "completion snapshot is not JSON", translated = "Le rapport est illisible.";
  ui.translations.set(issue, translated);
  t.after(() => ui.translations.clear());
  const r = start(t, { fetchReport: async () => report({ f: { url: "https://example.test/report", hashOk: true, jsonOk: false }, complete: false, issues: [issue] }) });
  await flush();
  const html = status(r.state);
  assert.ok(ui.translationCalls.includes(issue));
  assert.ok(html.includes(`<li>${translated}</li>`));
  assert.doesNotMatch(html, /completion snapshot is not JSON|Verified:|Swarm report/);
});

for (const [name, fields] of [
  ["another job's rejected snapshot", { hashOk: true, jsonOk: false }],
  ["a snapshot with no verified files", { hashOk: true, jsonOk: false, artifacts: [] }],
  ["unverified prose and predictions", { hashOk: false, text: "UNVERIFIED PROSE", jsonOk: false, json: predictions }],
  ["unverified artifacts under a verified snapshot", { hashOk: true, textOk: false, text: "UNVERIFIED PROSE", jsonOk: false, json: predictions, artifacts: [] }],
  ["empty verified text", { hashOk: true, textOk: true, text: "  \n", jsonOk: false }],
  ["an empty verified prediction object", { hashOk: true, jsonOk: true, json: {} }],
  ["an empty verified prediction list", { hashOk: true, jsonOk: true, json: { games: [] } }],
]) {
  test(`ReportView stays unmounted for ${name}`, async (t) => {
    const issue = `snapshot is for job ${OTHER_JOB}, not ${JOB}`;
    const r = start(t, { fetchReport: async () => report({ f: { url: "https://example.test/report", ...fields }, complete: false, issues: [issue] }) });
    await flush();
    const html = status(r.state);
    assert.ok(html.includes(issue));
    assert.match(html, /Payment confirmed by IMD/);
    assert.doesNotMatch(html, /Verified:|Swarm report|Open the original|Verified partial report|Report ready|UNVERIFIED PROSE|62%/);
  });
}

for (const [name, fields] of [
  ["legacy verified text", { hashOk: true, jsonOk: false, text: "# Verified research" }],
  ["verified artifact text", { hashOk: true, jsonOk: false, textOk: true, artifacts: [], text: "# Verified research" }],
  ["verified predictions", { hashOk: true, jsonOk: true, json: predictions, textOk: false, text: "UNVERIFIED PROSE", artifacts: [] }],
]) {
  test(`ReportView still displays ${name} while incomplete`, async (t) => {
    const r = start(t, { fetchReport: async () => report({ f: { url: "https://example.test/report", ...fields }, complete: false, issues: ["report incomplete"] }) });
    await flush();
    const html = status(r.state);
    assert.match(html, /Swarm report|Verified partial report/);
    assert.match(html, /report incomplete/);
    assert.doesNotMatch(html, /Report ready|UNVERIFIED PROSE/);
    if (fields.json) {
      for (const content of ["62%", "Verified form research", "Travel uncertainty", "https://example.test/source", "Offline fixture source"]) assert.ok(html.includes(content));
    } else assert.match(html, /Verified research/);
  });
}
