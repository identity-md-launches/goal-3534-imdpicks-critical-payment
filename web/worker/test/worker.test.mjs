// Settlement Worker tests. SIMULATED: the escrow, Intake, gateways and D1 are local models (test/model.mjs,
// test/d1-shim.mjs). They prove the keeper's decisions and the HTTP surface, not live Mainnet behaviour.
// Run: cd web && node --test worker/test/
import test from "node:test";
import assert from "node:assert/strict";
import { keccak256, stringToBytes, stringToHex } from "viem";
import { pass } from "../src/keeper.ts";
import { Store } from "../src/store.ts";
import worker, { runPass, originAllowed, authorized, limited } from "../src/index.ts";
import { keeperAccount } from "../src/chain.ts";
import { d1 } from "./d1-shim.mjs";
import { Model, E, SWARM_SHARE, splitOf, priceFor, bodyFor, bundleFor, reportFor, ids, gateway } from "./model.mjs";

const PAYER = "0x00000000000000000000000000000000000000c1";
const setup = (files = {}) => { const m = new Model(); const db = d1(); const store = new Store(db); const fetcher = gateway(files); return { m, db, store, fetcher }; };
const ctxOf = ({ m, store, fetcher }, extra = {}) => ({ store, chain: m.chain, fetcher, budget: { left: 1000 }, nowMs: () => m.now * 1000, startBlock: 1000n, reserve: true, confirmations: 0n, ...extra });
const bytesOf = (v) => stringToBytes(JSON.stringify(v));
const sumTo = (m, orderId, to) => m.transfers.filter((t) => t.orderId === orderId && t.to === to).reduce((s, t) => s + t.amount, 0n);
/** Pays an order for n events, has the Swarm deliver `report` (default: complete, valid) and returns everything. */
function delivered(n, report = bundleFor(ids(n)), opts = {}) {
  const bytes = bytesOf(report);
  const s = setup({ "/ipfs/bafyreport": bytes, ...(opts.files ?? {}) });
  const { orderId } = s.m.pay(PAYER, n, { body: bodyFor(opts.purchased ?? ids(n)), deliverIn: opts.deliverIn ?? 4 * 3600 });
  s.m.tick(opts.after ?? 1200);
  s.m.deliver(orderId, bytes);
  return { ...s, orderId, bytes };
}

for (const n of [1, 4, 5, 9, 10, 14]) {
  test(`tier for ${n} events: verified complete report is attested and settled with the exact split`, async () => {
    const t = delivered(n);
    const r = await pass(ctxOf(t));
    assert.deepEqual(t.m.sent.map((x) => x.kind), ["verifyDelivery", "settle"]);
    const [sw, burn, w1, w2] = splitOf(priceFor(n));
    assert.equal(sumTo(t.m, t.orderId, "swarm"), SWARM_SHARE);
    assert.equal(sumTo(t.m, t.orderId, "burn"), burn);
    assert.equal(sumTo(t.m, t.orderId, "wallet1"), w1);
    assert.equal(sumTo(t.m, t.orderId, "wallet2"), w2);
    assert.equal(sw + burn + w1 + w2, priceFor(n));
    assert.equal(sumTo(t.m, t.orderId, PAYER), 0n);
    const d = await t.store.get(t.orderId);
    assert.equal(d.status, "Settled"); assert.equal(d.verification, "verified"); assert.equal(d.purchased.length, n);
    assert.equal(r.errors.length, 0);
    // Idempotent: another pass sends nothing.
    await pass(ctxOf(t)); assert.equal(t.m.sent.length, 2);
  });
}

test("prices: 1-4 = 1 IMD, 5-9 = 1.5 IMD, 10-14 = 2 IMD; 0 and 15 events are refused", () => {
  assert.deepEqual([1, 4, 5, 9, 10, 14].map(priceFor), [E, E, 15n * E / 10n, 15n * E / 10n, 2n * E, 2n * E]);
  assert.throws(() => priceFor(0)); assert.throws(() => priceFor(15));
});

test("incomplete coverage: a report missing one purchased event is rejected and refunded, never settled", async () => {
  const t = delivered(5, bundleFor(ids(4)));
  await pass(ctxOf(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["rejectDelivery", "refund"]);
  assert.equal(sumTo(t.m, t.orderId, PAYER), priceFor(5) - SWARM_SHARE);
  assert.equal(sumTo(t.m, t.orderId, "burn"), 0n);
  const d = await t.store.get(t.orderId);
  assert.equal(d.verification, "invalid"); assert.match(d.schemaErrors.join(" "), /no report/);
});

test("a report for an event that was not purchased is rejected", async () => {
  const t = delivered(1, bundleFor(["999"]), { purchased: ["401"] });
  await pass(ctxOf(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["rejectDelivery", "refund"]);
});

test("schema-invalid report (fabricated certainty: probabilities not summing to 1) is rejected", async () => {
  const bad = { schema: "imd-picks.report/3", reports: [reportFor("401", undefined, { markets: [{ ...reportFor("401").markets[0], outcomes: [{ id: "nba:espn:1", label: "A", p: 0.9, interval: [0.8, 1] }, { id: "nba:espn:2", label: "B", p: 0.4, interval: [0.3, 0.5] }] }] })] };
  const t = delivered(1, bad);
  await pass(ctxOf(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["rejectDelivery", "refund"]);
});

test("manifest delivery: every hashed file must be retrieved; a wrong-bytes file blocks attestation and is retried", async () => {
  const rep = bytesOf(bundleFor(["401"]));
  const manifest = { files: [{ name: "report.json", url: "ipfs://bafyjson", hash: keccak256(rep) }, { name: "report.md", url: "ipfs://bafymd", hash: keccak256(stringToBytes("# md")) }] };
  const t = delivered(1, manifest, { files: { "/ipfs/bafyjson": rep, "/ipfs/bafymd": stringToBytes("# tampered") } });
  const r = await pass(ctxOf(t));
  assert.equal(t.m.sent.length, 0);
  assert.match(r.errors[0], /not completely retrieved.*report\.md/);
  const d = await t.store.get(t.orderId);
  assert.equal(d.reportComplete, false);
  // The gateway now serves the right bytes: the next due pass attests and settles.
  const ok = { ...t, fetcher: gateway({ "/ipfs/bafyreport": t.bytes, "/ipfs/bafyjson": rep, "/ipfs/bafymd": stringToBytes("# md") }) };
  t.m.tick(3600);
  await pass(ctxOf(ok));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["verifyDelivery", "settle"]);
  const files = await t.store.artifacts((await t.store.get(t.orderId)).requestId);
  assert.deepEqual(files.map((f) => f.name).sort(), ["report.json", "report.md", "result"]);
});

test("gateway serving the wrong bytes for the on-chain hash: nothing attested; refunded after VERIFY_WINDOW", async () => {
  const t = delivered(2);
  const evil = { ...t, fetcher: gateway({ "/ipfs/bafyreport": stringToBytes("{\"forged\":true}") }) };
  await pass(ctxOf(evil));
  assert.equal(t.m.sent.length, 0);
  t.m.tick(6 * 3600 + 60);
  await pass(ctxOf(evil));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["refund"]);
  assert.equal(sumTo(t.m, t.orderId, PAYER), priceFor(2) - SWARM_SHARE);
});

test("no delivery by deliverBy: refunded once; the reserve top-up follows only when funded", async () => {
  const s = setup();
  const { orderId } = s.m.pay(PAYER, 3, { body: bodyFor(ids(3)), deliverIn: 1800 });
  await pass(ctxOf(s)); assert.equal(s.m.sent.length, 0);
  s.m.tick(1900);
  await pass(ctxOf(s));
  assert.deepEqual(s.m.sent.map((x) => x.kind), ["refund"]);
  assert.equal(sumTo(s.m, orderId, PAYER), E - SWARM_SHARE);
  assert.match((await s.store.get(orderId)).lastError ?? "", /reserve holds less/);
  s.m.reserve.balance = 5n * E; s.m.tick(3700);
  await pass(ctxOf(s));
  assert.deepEqual(s.m.sent.map((x) => x.kind), ["refund", "topUp"]);
  assert.equal(sumTo(s.m, orderId, PAYER), E); // full price back once the reserve pays the Swarm share
  s.m.tick(7200); await pass(ctxOf(s)); assert.equal(s.m.sent.length, 2); // no second top-up
});

test("Swarm failure and late delivery are refunded and never settled", async () => {
  const s = setup({ "/ipfs/bafyreport": bytesOf(bundleFor(ids(1))) });
  const a = s.m.pay(PAYER, 1, { body: bodyFor(ids(1)), cid: "a" });
  const b = s.m.pay(PAYER, 6, { body: bodyFor(ids(6)), cid: "b", deliverIn: 1600 });
  s.m.fail(a.orderId);
  s.m.tick(1700); s.m.deliver(b.orderId, bytesOf(bundleFor(ids(6))));
  await pass(ctxOf(s));
  assert.deepEqual(s.m.sent.map((x) => x.kind).sort(), ["refund", "refund"]);
  assert.equal((await s.store.get(b.orderId)).status, "Refunded");
  assert.equal(sumTo(s.m, b.orderId, "burn"), 0n);
});

test("refund race: the customer refunds first; the keeper's simulation reverts and nothing is sent twice", async () => {
  const s = setup();
  const { orderId } = s.m.pay(PAYER, 1, { body: bodyFor(ids(1)), deliverIn: 1000 });
  await pass(ctxOf(s));
  s.m.tick(1100);
  s.m.call("refund", orderId, [], PAYER); // permissionless refund by the customer
  await pass(ctxOf(s));
  assert.equal(s.m.sent.length, 0);
  assert.equal(sumTo(s.m, orderId, PAYER), E - SWARM_SHARE); // exactly once
  assert.equal((await s.store.get(orderId)).status, "Refunded");
});

test("concurrent invocations: the D1 lease lets one pass act; no duplicate transactions", async () => {
  const t = delivered(5);
  const [a, b] = await Promise.all([pass(ctxOf(t), "A"), pass(ctxOf(t), "B")]);
  assert.equal([a.ran, b.ran].filter(Boolean).length, 1);
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["verifyDelivery", "settle"]);
});

test("many concurrent customer orders are all tracked; the per-pass bound defers the rest to the next minute", async () => {
  const s = setup({ "/ipfs/bafyreport": bytesOf(bundleFor(ids(1))) });
  const orders = Array.from({ length: 25 }, (_, i) => s.m.pay(`0x${(i + 1).toString(16).padStart(40, "0")}`, 1, { body: bodyFor(ids(1)), cid: `o${i}` }));
  s.m.tick(600); for (const o of orders) s.m.deliver(o.orderId, bytesOf(bundleFor(ids(1))));
  const r1 = await pass(ctxOf(s, { maxOrdersPerPass: 10 }));
  assert.equal(r1.ingested, 50); assert.equal(r1.processed, 10);
  s.m.tick(61); await pass(ctxOf(s, { maxOrdersPerPass: 10 }));
  s.m.tick(61); await pass(ctxOf(s, { maxOrdersPerPass: 10 }));
  assert.equal(s.m.sent.filter((x) => x.kind === "settle").length, 25);
  assert.equal(new Set(s.m.sent.filter((x) => x.kind === "settle").map((x) => x.orderId)).size, 25);
});

test("invocation ends after sending, before the receipt: the next pass resolves the pending tx and does not resend", async () => {
  const t = delivered(1);
  t.m.dieAfterSend = true;
  await pass(ctxOf(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["verifyDelivery"]);
  assert.ok((await t.store.get(t.orderId)).pending);
  t.m.tick(120);
  await pass(ctxOf(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["verifyDelivery", "settle"]);
});

test("free-tier subrequest budget: work stops early and resumes on the next pass", async () => {
  const t = delivered(1);
  const r = await pass(ctxOf(t, { budget: { left: 7 } }));
  assert.equal(r.processed, 0); assert.equal(t.m.sent.length, 0);
  t.m.tick(60);
  await pass(ctxOf(t));
  assert.deepEqual(t.m.sent.map((x) => x.kind), ["verifyDelivery", "settle"]);
});

test("read-only Worker (no verifier key): the report is archived, nothing is sent", async () => {
  const t = delivered(1);
  t.m.keeper = null;
  await pass(ctxOf(t));
  assert.equal(t.m.sent.length, 0);
  const d = await t.store.get(t.orderId);
  assert.equal(d.verification, "verified");
  assert.equal((await t.store.artifact(d.requestId, "result")).size, t.bytes.length);
});

test("a tampered Intake request body (bodyHash mismatch) is never used to judge coverage", async () => {
  const t = delivered(1);
  t.m.requests.get(t.m.orders.get(t.orderId).requestId).body = stringToHex(bodyFor(["999"]));
  const r = await pass(ctxOf(t));
  assert.equal(t.m.sent.length, 0); assert.match(r.errors[0], /bodyHash/);
});

test("verifier key: malformed or foreign keys are refused; nothing is ever sent with them", () => {
  assert.equal(keeperAccount(undefined).account, null);
  assert.match(keeperAccount("0x1234").problem, /32 bytes/);
  assert.match(keeperAccount(`0x${"11".repeat(32)}`).problem, /not the escrow's VERIFIER/);
});

const envOf = (db, extra = {}) => ({ DB: db, ALLOWED_ORIGINS: "https://imdpicks.com,https://*.imd-picks.pages.dev", ADMIN_TOKEN: "x".repeat(40), ...extra });
const call = (env, path, init = {}) => worker.fetch(new Request(`https://w.example${path}`, init), env, { waitUntil() {} });

test("HTTP: CORS only for allowed origins; recovery by wallet; archived bytes served; admin needs the token", async () => {
  const t = delivered(1);
  const env = envOf(t.db);
  await runPass(env, { chain: t.m.chain, fetcher: t.fetcher, nowMs: () => t.m.now * 1000, startBlock: 1000n });
  let r = await call(env, `/orders?payer=${PAYER}`, { headers: { origin: "https://imdpicks.com", "cf-connecting-ip": "1" } });
  assert.equal(r.headers.get("access-control-allow-origin"), "https://imdpicks.com");
  const list = await r.json(); assert.equal(list.orders.length, 1); assert.equal(list.orders[0].status, "Settled");
  r = await call(env, `/orders/${t.orderId}`, { headers: { origin: "https://evil.example", "cf-connecting-ip": "1" } });
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  const rid = list.orders[0].requestId;
  r = await call(env, `/reports/${rid}/result`, { headers: { "cf-connecting-ip": "1" } });
  assert.equal(keccak256(new Uint8Array(await r.arrayBuffer())), keccak256(t.bytes));
  assert.equal((await call(env, "/admin/pass", { method: "POST", headers: { "cf-connecting-ip": "1" } })).status, 401);
  assert.equal((await call(env, "/admin/pass", { method: "POST", headers: { authorization: "Bearer wrong", "cf-connecting-ip": "1" } })).status, 401);
  assert.equal((await call(env, "/orders/0x12", { headers: { "cf-connecting-ip": "1" } })).status, 404);
  assert.equal((await call(env, "/orders?payer=nope", { headers: { "cf-connecting-ip": "1" } })).status, 400);
  assert.equal((await call(env, "/orders", { method: "DELETE", headers: { "cf-connecting-ip": "1" } })).status, 405);
});

test("HTTP: /capacity stays closed until the switch, the key, a fresh keeper, gas and queue room all agree", async () => {
  const s = setup();
  const env = envOf(s.db);
  let c = await (await call(env, "/capacity", { headers: { "cf-connecting-ip": "2" } })).json();
  assert.equal(c.accepting, false);
  assert.deepEqual(c.reasons, ["payments-switched-off", "verifier-key-not-configured", "keeper-not-running"]);
  await s.store.setMeta("lastPassAt", String(Date.now()));
  for (let i = 0; i < 8; i++) s.m.pay(PAYER, 1, { body: bodyFor(ids(1)), cid: `q${i}` });
  await runPass(env, { chain: s.m.chain, fetcher: s.fetcher, nowMs: () => s.m.now * 1000, startBlock: 1000n });
  await s.store.setMeta("lastPassAt", String(Date.now()));
  c = await (await call({ ...env, PAYMENTS_OPEN: "true" }, "/capacity", { headers: { "cf-connecting-ip": "2" } })).json();
  assert.ok(c.reasons.includes("queue-full")); assert.ok(!c.reasons.includes("payments-switched-off"));
});

test("helpers: origin wildcards, constant-time auth, rate limit", async () => {
  assert.equal(originAllowed("https://abc.imd-picks.pages.dev", "https://*.imd-picks.pages.dev"), true);
  assert.equal(originAllowed("https://imd-picks.pages.dev.evil.com", "https://*.imd-picks.pages.dev"), false);
  assert.equal(originAllowed("http://imdpicks.com", "https://imdpicks.com"), false);
  assert.equal(await authorized(new Request("https://x", { headers: { authorization: `Bearer ${"t".repeat(40)}` } }), "t".repeat(40)), true);
  assert.equal(await authorized(new Request("https://x", { headers: { authorization: "Bearer short" } }), "short"), false); // tokens under 32 chars are refused
  let blocked = false; for (let i = 0; i < 5; i++) blocked = limited("9.9.9.9", 3, 1000);
  assert.equal(blocked, true); assert.equal(limited("9.9.9.9", 3, 70_000), false);
});
