// Regression tests for the reviewer findings of the V11 revision. SIMULATED: escrow, Intake, gateways and D1 are the
// local models of test/model.mjs and test/d1-shim.mjs; only an invented token is used. Run: cd web && node --test worker/test/
import test from "node:test";
import assert from "node:assert/strict";
import { HttpRequestError, ContractFunctionExecutionError, keccak256, stringToBytes } from "viem";
import { pass, safeError, ARCHIVE_MAX_BYTES } from "../src/keeper.ts";
import { Store, CHUNK_BYTES } from "../src/store.ts";
import worker, { runPass, publicOrder } from "../src/index.ts";
import { d1 } from "./d1-shim.mjs";
import { Model, E, SWARM_SHARE, priceFor, bodyFor, bundleFor, ids, gateway } from "./model.mjs";

const PAYER = "0x00000000000000000000000000000000000000c1";
const SECRET = "REVIEW_DUMMY_SECRET";
const RPC = `https://rpc.example.invalid/v2/${SECRET}`;
const setup = (files = {}) => { const m = new Model(); const db = d1(); return { m, db, store: new Store(db), fetcher: gateway(files) }; };
const ctxOf = ({ m, store, fetcher }, extra = {}) => ({ store, chain: m.chain, fetcher, budget: { left: 1000 }, nowMs: () => m.now * 1000, startBlock: 1000n, reserve: true, confirmations: 0n, ...extra });
const bytesOf = (v) => stringToBytes(JSON.stringify(v));
const sumTo = (m, orderId, to) => m.transfers.filter((t) => t.orderId === orderId && t.to === to).reduce((s, t) => s + t.amount, 0n);
function delivered(n, report = bundleFor(ids(n)), opts = {}) {
  const bytes = opts.bytes ?? bytesOf(report);
  const s = setup({ "/ipfs/bafyreport": bytes, ...(opts.files ?? {}) });
  const { orderId } = s.m.pay(PAYER, n, { body: bodyFor(ids(n)), deliverIn: 4 * 3600 });
  s.m.tick(1000);
  s.m.deliver(orderId, bytes);
  return { ...s, orderId, bytes };
}
const envOf = (db, extra = {}) => ({ DB: db, ADMIN_TOKEN: "x".repeat(40), RPC_URL: RPC, ...extra });
const call = (env, path) => worker.fetch(new Request(`https://w.example${path}`, { headers: { "cf-connecting-ip": "7" } }), env, { waitUntil() {} });
const deps = (t) => ({ chain: t.chain ?? t.m.chain, fetcher: t.fetcher, nowMs: () => t.m.now * 1000, startBlock: 1000n });

test("finding 23871db8: an RPC failure never puts the RPC URL or its token into public order, recovery or health JSON", async () => {
  const t = delivered(1);
  const chain = t.m.chain;
  let once = true;
  const order = chain.order;
  chain.order = async (id) => { if (once) { once = false; throw new HttpRequestError({ status: 503, url: RPC, body: { method: "eth_call" } }); } return order(id); };
  const env = envOf(t.db);
  await runPass(env, { ...deps(t), chain });
  const raw = JSON.stringify(await t.store.get(t.orderId));
  assert.ok(!raw.includes(SECRET) && !raw.includes("rpc.example.invalid"), "the stored order holds no URL or token");
  for (const path of [`/orders/${t.orderId}`, `/orders?payer=${PAYER}`, "/health"]) {
    const body = await (await call(env, path)).text();
    assert.ok(!body.includes(SECRET) && !body.includes("rpc.example.invalid"), `${path} leaks nothing`);
  }
  const d = await (await call(env, `/orders/${t.orderId}`)).json();
  assert.match(d.lastError, /^rpc-unavailable: .*HTTP 503/);
  // A wrapped viem error (a contract read whose transport failed) is classified the same way.
  const wrapped = new ContractFunctionExecutionError(new HttpRequestError({ status: 429, url: RPC }), { abi: [], functionName: "orders" });
  assert.match(safeError(wrapped), /^rpc-unavailable/); assert.ok(!safeError(wrapped).includes(SECRET));
  // Rows an older Worker wrote with a raw message are re-sanitized on the way out; configured secrets are redacted anywhere.
  const legacy = publicOrder({ orderId: "0x1", status: "Submitted", history: [], lastError: `HTTP request failed.\n\nStatus: 503\nURL: ${RPC}` });
  assert.match(legacy.lastError, /^rpc-unavailable/);
  assert.equal(safeError(new Error(`boom ${SECRET}xyz`), [SECRET + "xyz"]), "boom [redacted]");
  assert.equal(safeError(new Error("gateway rpc.example.invalid/v2/KEY failed")), "gateway [url] failed");
  // The order then settles normally on the next pass.
  t.m.tick(120); await runPass(env, deps(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["verifyDelivery", "settle"]);
});

test("finding 66f32188: a metadata-only report (markets: []) is rejected as incomplete and refunded, never settled", async () => {
  const b = bundleFor(ids(1)); b.reports[0].markets = [];
  const t = delivered(1, b);
  await pass(ctxOf(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["rejectDelivery", "refund"]);
  const d = await t.store.get(t.orderId);
  assert.equal(d.status, "Refunded"); assert.equal(d.verification, "invalid");
  assert.match(d.schemaErrors.join(" "), /no market analysis/);
  assert.equal(sumTo(t.m, t.orderId, "burn"), 0n); assert.equal(sumTo(t.m, t.orderId, "wallet1"), 0n);
  assert.equal(sumTo(t.m, t.orderId, PAYER), priceFor(1) - SWARM_SHARE);
  // A market without outcomes, verdict or confidence is not analysis either.
  const c = bundleFor(ids(1)); c.reports[0].markets = [{ id: "ml", kind: "moneyline", label: "Winner", settlement: "x", outcomes: [], opposing: ["y"], risks: [] }];
  const u = delivered(1, c);
  await pass(ctxOf(u));
  assert.deepEqual(u.m.sent.map((x) => x.kind), ["rejectDelivery", "refund"]);
});

test("finding 04d44236: an interrupted ingestion write is replayed; the paid order is rebuilt and refunded at its deadline", async () => {
  const s = setup();
  const { orderId } = s.m.pay(PAYER, 1, { body: bodyFor(ids(1)), deliverIn: 3 * 3600 });
  const raw = s.db.raw, prepare = raw.prepare.bind(raw);
  let fail = true;
  raw.prepare = (sql) => { if (fail && /^INSERT INTO orders/.test(sql)) { fail = false; throw new Error("D1_ERROR: the invocation ended"); } return prepare(sql); };
  const r1 = await pass(ctxOf(s));
  assert.match(r1.errors.join(" "), /^pass: D1_ERROR/);
  raw.prepare = prepare;
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM seen").get().n, 0, "the seen marker rolled back with the order write");
  assert.equal(await s.store.get(orderId), null);
  assert.equal(await s.store.meta("cursor"), null, "the cursor did not move past the uncommitted range");
  s.m.tick(4 * 3600);
  const r2 = await pass(ctxOf(s));
  assert.ok(r2.ingested >= 1);
  assert.deepEqual(s.m.sent.map((x) => x.kind), ["refund"]);
  assert.equal((await s.store.get(orderId)).status, "Refunded");
  assert.equal(sumTo(s.m, orderId, PAYER), E - SWARM_SHARE);
});

test("finding 28204521: a 1.5 MB+ report is archived completely (D1 chunks) before settling and is downloadable", async () => {
  const big = { ...bundleFor(ids(1)), notes: "x".repeat(1_500_001) };
  const t = delivered(1, big);
  assert.ok(t.bytes.length > 1_500_000 && t.bytes.length > CHUNK_BYTES);
  const env = envOf(t.db);
  await runPass(env, deps(t));
  const d = await t.store.get(t.orderId);
  assert.equal(d.status, "Settled"); assert.equal(d.reportComplete, true);
  const a = await t.store.artifact(d.requestId, "result");
  assert.equal(a.body.length, t.bytes.length);
  const r = await call(env, `/reports/${d.requestId}/result`);
  assert.equal(r.status, 200);
  assert.equal(keccak256(new Uint8Array(await r.arrayBuffer())), keccak256(t.bytes));
  assert.ok(t.db.raw.prepare("SELECT COUNT(*) AS n FROM artifact_chunks").get().n >= 2);
});

test("finding 28204521: above the supported archive size nothing is settled; the order is refunded when the window closes", async () => {
  const t = delivered(1, { ...bundleFor(ids(1)), notes: "x".repeat(1_200_000) });
  const r = await pass(ctxOf(t, { archiveMaxBytes: 1_000_000 }));
  assert.equal(t.m.sent.length, 0);
  assert.match(r.errors.join(" "), /archive-too-large/);
  assert.match((await t.store.get(t.orderId)).lastError, /archive-too-large/);
  t.m.tick(6 * 3600 + 120);
  await pass(ctxOf(t, { archiveMaxBytes: 1_000_000 }));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["refund"]);
  assert.equal(sumTo(t.m, t.orderId, "burn"), 0n);
  assert.ok(ARCHIVE_MAX_BYTES >= 20_000_000);
});

const manifestOf = (before, rep, md = stringToBytes("# Report\n\nThe structured report.")) => {
  const files = {}; const list = [];
  for (let i = 0; i < before; i++) { const b = stringToBytes(`Source notes ${i}`); files[`/ipfs/bafysrc${i}`] = b; list.push({ name: `source${i}.md`, url: `ipfs://bafysrc${i}`, hash: keccak256(b) }); }
  files["/ipfs/bafyjson"] = rep; files["/ipfs/bafymd"] = md;
  list.push({ name: "report.json", url: "ipfs://bafyjson", hash: keccak256(rep) }, { name: "report.md", url: "ipfs://bafymd", hash: keccak256(md) });
  return { manifest: { files: list }, files };
};

test("finding 69e1c1de (Worker side): report.json after eight attachments is found and verified", async () => {
  const { manifest, files } = manifestOf(8, bytesOf(bundleFor(ids(1))));
  const t = delivered(1, manifest, { files });
  await pass(ctxOf(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["verifyDelivery", "settle"]);
  const names = (await t.store.artifacts((await t.store.get(t.orderId)).requestId)).map((f) => f.name);
  assert.ok(names.includes("report.json") && names.includes("report.md") && names.includes("source7.md"));
});

test("finding 69e1c1de (Worker side): hashed files past the 32-file bound stay missing; nothing settles as complete", async () => {
  const { manifest, files } = manifestOf(40, bytesOf(bundleFor(ids(1))));
  const t = delivered(1, manifest, { files });
  const r = await pass(ctxOf(t));
  assert.equal(t.m.sent.length, 0);
  assert.match(r.errors.join(" "), /not completely retrieved/);
  assert.equal((await t.store.get(t.orderId)).missing.length, 42 - 32);
});
