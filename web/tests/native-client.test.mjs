// Bundle the real TypeScript with Vite's esbuild dependency, as in the report-reader tests.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import {
  BODY, DONE, DONE_BLOCK, DONE_TIME, hash, JOB, OTHER, PAYER, REQUEST, REQUEST_BLOCK, RESULT, scenario, TREASURY, TX, URI,
} from "./fixtures/native-client/scenario.mjs";

const configExports = "publicClient, INTAKE, IMD, JOB_ACTION, intakeAbi, erc20Abi";
const bundle = await build({
  stdin: {
    contents: `export { readNative } from "./src/native/client.ts"; export { ${configExports} } from "./src/config.ts";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const config = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const { readNative, publicClient } = config;
const intakePath = `/intake/1/${TX}`;
const jobPath = `/jobs/${JOB}`;

function setUp(t) {
  const f = scenario(config);
  const calls = [];
  t.mock.method(publicClient, "getTransactionReceipt", async ({ hash }) => f.receipts[hash]);
  t.mock.method(publicClient, "getTransaction", async () => f.tx);
  t.mock.method(publicClient, "getChainId", async () => f.chainId);
  t.mock.method(publicClient, "getBlockNumber", async () => f.head);
  t.mock.method(publicClient, "getBlock", async ({ blockNumber }) => f.blocks[blockNumber]);
  t.mock.method(publicClient, "readContract", async (params) => {
    assert.equal(params.address, config.INTAKE);
    assert.equal(params.functionName, "payTo");
    assert.equal(params.blockNumber, REQUEST_BLOCK);
    return TREASURY;
  });
  const responses = new Map([
    [intakePath, () => Response.json(f.intake)],
    [jobPath, () => Response.json(f.job)],
    [jobPath + "/result", () => Response.json(f.result)],
  ]);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "https://api.imd.fun");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    calls.push(pathname);
    return responses.get(pathname)(options);
  });
  return { f, calls, responses };
}

test("selects the entry by both identities, binds missing intake payer through the job, and verifies no-callback completion", async (t) => {
  const { f, calls } = setUp(t);
  f.intake.entries.unshift(
    { ...f.entry, logIndex: 12, order: { status: "unpaid" } },
    { ...f.entry, requestId: hash(77), admission: { result: { kind: "job", jobId: "wrong" } } },
  );
  assert.deepEqual(await readNative(TX), {
    txHash: TX, phase: "verifying", paid: true, payer: PAYER, requestId: REQUEST, body: BODY, jobId: JOB,
    completion: { resultHash: RESULT, uri: URI, deliveredAtMs: Number(DONE_TIME) * 1000 },
  });
  assert.deepEqual(calls, [intakePath, jobPath, jobPath + "/result"]);
});

const invalidPayments = {
  "wrong Intake receipt target": (f) => { f.receipts[TX].to = OTHER; },
  "wrong calldata": (f) => { f.tx.input = "0x1234"; },
  "wrong chain RPC": (f) => { f.chainId = 2; },
  "wrong chain transaction": (f) => { f.tx.chainId = 2; },
  "wrong Requested emitter": (f) => { f.receipts[TX].logs[1].address = OTHER; },
  "wrong Requested payer": (f) => { f.receipts[TX].logs[1] = f.requested({ payer: OTHER }); },
  "wrong Requested action": (f) => { f.receipts[TX].logs[1] = f.requested({ action: hash(8) }); },
  "wrong Requested asset": (f) => { f.receipts[TX].logs[1] = f.requested({ asset: OTHER }); },
  "wrong Requested amount": (f) => { f.receipts[TX].logs[1] = f.requested({ amount: 1n }); },
  "wrong Requested body": (f) => { f.receipts[TX].logs[1] = f.requested({ body: "0x7b7d" }); },
  "wrong transfer emitter": (f) => { f.receipts[TX].logs[0].address = OTHER; },
  "wrong transfer amount": (f) => { f.receipts[TX].logs[0] = f.transfer({ value: 1n }); },
  "wrong transfer recipient": (f) => { f.receipts[TX].logs[0] = f.transfer({ to: OTHER }); },
  "reorged request block": (f) => { f.blocks[REQUEST_BLOCK].hash = hash(80); },
  "two blocks beyond the request": (f) => { f.head = REQUEST_BLOCK + 2n; },
};
for (const [name, change] of Object.entries(invalidPayments)) {
  test(`${name} cannot become paid even with a completed API cache`, async (t) => {
    const { f, calls } = setUp(t);
    change(f);
    const s = await readNative(TX);
    assert.equal(s.phase, "pending");
    assert.equal(s.paid, false);
    assert.equal(s.completion, undefined);
    assert.ok(s.retryAfterMs > 0);
    assert.deepEqual(calls, []);
  });
}

const wrongEntries = {
  "request ID": (f) => { f.entry.requestId = hash(7); },
  "log index": (f) => { f.entry.logIndex = 12; },
  "duplicate matches": (f) => { f.intake.entries.push({ ...f.entry }); },
  "transaction hash": (f) => { f.intake.transactionHash = DONE; },
  "chain ID": (f) => { f.intake.chainId = 2; },
  "payer": (f) => { f.entry.payer = OTHER; },
  "action": (f) => { f.entry.action = "oracle.request"; },
  "version": (f) => { f.entry.actionVersion = "job-2"; },
  "asset": (f) => { f.entry.asset = OTHER; },
  "amount": (f) => { f.entry.amount = "500000000000000001"; },
  "order action": (f) => { f.entry.order.action = "oracle.request"; },
  "order status": (f) => { f.entry.order.status = "unpaid"; },
};
for (const [name, change] of Object.entries(wrongEntries)) {
  test(`API disagreement on ${name} leaves payment unresolved`, async (t) => {
    const { f, calls } = setUp(t);
    change(f);
    const s = await readNative(TX);
    assert.equal(s.phase, "pending");
    assert.equal(s.paid, false);
    assert.equal(s.body, BODY);
    assert.equal(s.completion, undefined);
    assert.deepEqual(calls, [intakePath]);
  });
}

const unresolved = {
  "missing admission even with a top-level job ID": (f) => { delete f.entry.admission; f.entry.jobId = JOB; },
  "wrong job ID": (f) => { f.job.id = "substitute"; },
  "wrong job payer": (f) => { f.job.paidBy = OTHER; },
  "wrong result ID": (f) => { f.result.jobId = "substitute"; },
  "unknown intake state": (f) => { f.entry.state = "new-state"; },
  "unknown job state": (f) => { f.job.state = f.result.state = "new-state"; f.result.complete = false; },
  "result ahead of the job": (f) => { f.job.state = "executing"; },
  "result incomplete": (f) => { f.result.complete = false; },
  "complete API result before confirmed index completion": (f) => { f.entry.completion.state = "submitted"; },
  "complete API result before depth": (f) => { f.head = DONE_BLOCK + 2n; },
  "reorged completion": (f) => { f.blocks[DONE_BLOCK].hash = hash(99); },
  "reverted completion transaction": (f) => { f.receipts[DONE].status = "reverted"; },
  "wrong completion emitter": (f) => { f.receipts[DONE].logs[0].address = OTHER; },
  "wrong completion request ID": (f) => { f.receipts[DONE].logs = [f.completed({ requestId: hash(79) })]; },
  "forged completion URI": (f) => { f.entry.completion.uri += "?forged"; },
  "forged completion result hash": (f) => { f.entry.completion.resultHash = hash(79); },
  "forged completion status": (f) => { f.entry.completion.status = 2; },
  "conflicting terminal states": (f) => { f.entry.state = "failed"; },
};
for (const [name, change] of Object.entries(unresolved)) {
  test(`${name} cannot release completion evidence`, async (t) => {
    const { f } = setUp(t);
    change(f);
    const s = await readNative(TX);
    assert.equal(s.phase, "pending");
    assert.equal(s.paid, true);
    assert.equal(s.completion, undefined);
    assert.ok(s.retryAfterMs > 0);
  });
}

test("maps confirmed request revert to failed without payment", async (t) => {
  const { f } = setUp(t);
  f.receipts[TX].status = "reverted";
  assert.deepEqual(await readNative(TX), { txHash: TX, phase: "failed", paid: false, reason: "request-reverted" });
});

test("retries and promotes the same transaction as the index and chain progress", async (t) => {
  const { f } = setUp(t);
  const { completion } = f.entry;
  f.entry.completion = null;
  f.entry.state = "admitted";
  f.job.state = f.result.state = "executing";
  f.result.complete = false;
  const active = await readNative(TX);
  assert.equal(active.phase, "researching");
  assert.equal(active.jobId, JOB);
  assert.ok(active.retryAfterMs > 0);

  f.job.state = f.result.state = "completed";
  f.result.complete = true;
  assert.equal((await readNative(TX)).phase, "pending");
  f.entry.completion = completion;
  assert.equal((await readNative(TX)).phase, "verifying");

  f.blocks[REQUEST_BLOCK].hash = hash(78);
  const reorg = await readNative(TX);
  assert.equal(reorg.phase, "pending");
  assert.equal(reorg.paid, false);
  assert.equal(reorg.completion, undefined);
});

for (const state of ["failed", "cancelled", "blocked", "refused"]) {
  test(`maps job state ${state}`, async (t) => {
    const { f } = setUp(t);
    f.entry.state = "admitted";
    f.entry.completion = null;
    f.job.state = f.result.state = state;
    f.result.complete = false;
    const s = await readNative(TX);
    assert.equal(s.phase, state === "cancelled" ? "failed" : state);
    assert.equal(s.reason, "job-" + state);
    assert.equal(s.paid, true);
    assert.equal(s.completion, undefined);
  });
}

for (const [status, phase] of [[1, "refused"], [2, "failed"]]) {
  test(`confirmed Completed status ${status} maps to ${phase} without a job`, async (t) => {
    const { f } = setUp(t);
    f.entry.state = phase;
    delete f.entry.admission;
    f.entry.completion.status = status;
    f.receipts[DONE].logs = [f.completed({ status })];
    const s = await readNative(TX);
    assert.equal(s.phase, phase);
    assert.equal(s.paid, true);
    assert.equal(s.completion, undefined);
  });
}

test("maps refusal at admission and leaves payment confirmation independent", async (t) => {
  const { f } = setUp(t);
  f.entry.state = "refused";
  f.entry.admission.result = { kind: "refused" };
  f.entry.completion = null;
  f.entry.order = null;
  const s = await readNative(TX);
  assert.equal(s.phase, "refused");
  assert.equal(s.paid, false);
});

test("404, rate limit and transport errors remain retryable", async (t) => {
  const { responses } = setUp(t);
  responses.set(intakePath, () => new Response(null, { status: 404 }));
  const indexing = await readNative(TX);
  assert.equal(indexing.reason, "awaiting-index");
  assert.equal(indexing.paid, false);
  responses.set(intakePath, () => new Response(null, { status: 429, headers: { "Retry-After": "42" } }));
  const limited = await readNative(TX);
  assert.equal(limited.reason, "rate-limited");
  assert.equal(limited.retryAfterMs, 42_000);
  responses.set(intakePath, () => { throw new TypeError("connection dropped"); });
  const unavailable = await readNative(TX);
  assert.equal(unavailable.phase, "pending");
  assert.equal(unavailable.reason, "read-unavailable");
});

test("aborting stops an in-flight API request and prevents further reads", async (t) => {
  const { responses, calls } = setUp(t);
  const abort = new AbortController();
  responses.set(intakePath, ({ signal }) => {
    abort.abort();
    assert.equal(signal.aborted, true);
    return new Promise(() => {});
  });
  await assert.rejects(readNative(TX, abort.signal), { name: "AbortError" });
  assert.deepEqual(calls, [intakePath]);
});

test("the snapshot has a deadline even if the RPC does not settle", async (t) => {
  const { calls } = setUp(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  publicClient.getTransactionReceipt.mock.mockImplementation(() => new Promise(() => {}));
  const pending = readNative(TX);
  t.mock.timers.tick(15_000);
  const s = await pending;
  assert.equal(s.phase, "pending");
  assert.equal(s.reason, "read-timeout");
  assert.deepEqual(calls, []);
});
