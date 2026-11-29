// Indexer regression tests (no network, no chain): `node --test server/indexer.test.mjs` from web/ (Node 22.6+).
// A fake PublicClient serves encoded escrow logs, getOrder results and Intake Completed events; a fake fetcher serves
// report bytes. Each test reproduces one reviewed defect: CallbackIgnored, manifest files, the Swarm's bare SHA-256
// digests, the verified archive API, accounting never served over HTTP, and windowed order recovery.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { encodeAbiParameters, encodeEventTopics, encodeFunctionData, keccak256, parseAbi, sha256, stringToBytes, stringToHex, toHex } from "viem";
import { escrowAbi } from "../src/engine/abi.ts";
import { EXPECTED, ordersByPayer, resetPayerScans } from "../src/engine/sdk.ts";
import { handler, hashOk, healthOf, latencyOf, loadState, pass, saveState, storeReport, verifyArchived } from "./indexer.ts";
import { leadFor } from "../src/engine/deadline.ts";
const NOW_MS = Date.parse("2027-01-15T08:20:00Z");

const ESCROW = "0x1000000000000000000000000000000000000001";
const CUSTOMER = "0x2000000000000000000000000000000000000002";
const intakeAbi = parseAbi([
  "function requests(bytes32) view returns (address payer, address callbackTarget, bytes4 callbackSelector, bool completed)",
  "event Completed(bytes32 indexed requestId, uint8 status, bytes32 resultHash, string uri, bool delivered)",
]);
const id = (n) => toHex(BigInt(n), { size: 32 });
const STATUS = { None: 0, Submitted: 1, Delivered: 2, Failed: 3, Settled: 4, Refunded: 5, Late: 6 };

function escrowLog(eventName, args, block, logIndex = 0) {
  // V9: OrderPaid carries the tier price; tests that do not set it pay the tier price of their event count.
  if (eventName === "OrderPaid" && args.price === undefined) args = { ...args, price: args.events >= 10 ? 2n * 10n ** 18n : args.events >= 5 ? 15n * 10n ** 17n : 10n ** 18n };
  const ev = escrowAbi.find((x) => x.type === "event" && x.name === eventName);
  const topics = encodeEventTopics({ abi: escrowAbi, eventName, args });
  const rest = ev.inputs.filter((i) => !i.indexed);
  const data = encodeAbiParameters(rest, rest.map((i) => args[i.name]));
  return { address: ESCROW, topics, data, blockNumber: BigInt(block), transactionHash: id(0xabc000 + block * 10 + logIndex), logIndex };
}

/** A fake chain: escrow logs, orders by id, and Intake completions by request id. */
function chain({ head = 20n, logs = [], orders = {}, completed = {}, requested = {} }) {
  const calls = { completedQueries: 0, readArgs: [] };
  const pc = {
    getBlockNumber: async () => head,
    getLogs: async (q) => {
      if (q.event?.name === "Requested") { // V9.1: the Intake request (job body) the escrow submitted
        const b = requested[q.args.requestId];
        return b ? [{ args: { requestId: q.args.requestId, body: stringToHex(b) }, blockNumber: 5n }] : [];
      }
      if (q.event) { // the Intake's Completed event for one request
        calls.completedQueries++;
        const c = completed[q.args.requestId];
        return c ? [{ args: { requestId: q.args.requestId, ...c }, blockNumber: 15n }] : [];
      }
      return logs.filter((l) => l.blockNumber >= q.fromBlock && l.blockNumber <= q.toBlock);
    },
    readContract: async (q) => {
      encodeFunctionData({ abi: q.abi, functionName: q.functionName, args: q.args }); // rejects malformed args, as a node would
      calls.readArgs.push([q.functionName, ...(q.args ?? [])]);
      if (q.functionName === "getOrder") {
        const o = orders[q.args[0]];
        return o ?? { payer: "0x0000000000000000000000000000000000000000", events: 0, status: 0, retried: false, submittedAt: 0, deliverBy: 0, reportedAt: 0, finalizedAt: 0, escrow: 0n, requestId: id(0), bodyHash: id(0), resultHash: id(0), failStatus: 0, lateResultHash: id(0) };
      }
      if (q.functionName === "requests") return ["0x0000000000000000000000000000000000000000", ESCROW, "0x00000000", !!completed[q.args[0]]];
      throw new Error(`unexpected read ${q.functionName}`);
    },
  };
  return { pc, calls };
}
const order = (o) => ({ verifiedAt: 0, artifactsHash: id(0), payer: CUSTOMER, events: 2, retried: false, submittedAt: 1_800_000_000, deliverBy: 1_800_003_600, reportedAt: 0, finalizedAt: 0, lateResultHash: id(0), escrow: 5n * 10n ** 17n, price: 10n ** 18n, bodyHash: id(9), resultHash: id(0), failStatus: 0, ...o });

/** Serves bytes by the path after /ipfs/ (any gateway) or by full URL; records every requested URL. */
function fetcher(files, fail = new Set()) {
  const seen = [];
  const f = async (url) => {
    seen.push(url);
    const key = url.includes("/ipfs/") ? url.split("/ipfs/")[1] : url;
    if (fail.has(key) || !(key in files)) return new Response("no", { status: 404 });
    return new Response(files[key], { status: 200 });
  };
  return { f, seen };
}
const tmp = () => fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "imd-indexer-"));
const ctxOf = (pc, dataDir, fetch) => ({ pc, escrow: ESCROW, dataDir, confirmations: 0n, fetcher: fetch, log: () => {} });

test("CallbackIgnored is recorded without becoming an order, and an old '0x' record is discarded", async () => {
  const logs = [escrowLog("CallbackIgnored", { requestId: id(2), selector: "0x12345678" }, 10)];
  const { pc } = chain({ head: 10n, logs });
  const dir = tmp();
  const file = path.join(dir, "state.json");
  saveState(file, { cursor: "9", seen: {}, orders: { "0x": { orderId: "0x", requestIds: ["0x"], status: "Submitted", history: [], updatedAt: "", fetchAttempts: 0, nextFetchAt: 0 } } });
  let s = loadState(file, 0n);
  const ctx = ctxOf(pc, dir, fetcher({}).f);
  s = await pass(ctx, s);
  s = await pass(ctx, s); // a second pass (and a restart rescanning the same log) must also succeed
  assert.deepEqual(Object.keys(s.orders), []);
  assert.equal(s.cursor, "10");
  assert.equal(s.ignored.length, 1);
  assert.equal(s.ignored[0].requestId, id(2));
});

test("a delivered manifest's report files are downloaded, verified and stored; missing files retry alone", async () => {
  const report = "# Report\n\nThe Swarm's analysis.\n";
  const manifest = JSON.stringify({ files: [
    { name: "report.md", url: "ipfs://report-cid/report.md", hash: keccak256(stringToBytes(report)), mediaType: "text/markdown" },
    { path: "artifacts/report.json", url: "https://api.example/artifacts/report.json", hash: keccak256(stringToBytes('{"games":[]}')), mediaType: "application/json" },
  ] });
  const req = id(0x11), oid = id(0x51);
  const logs = [escrowLog("OrderPaid", { orderId: oid, payer: CUSTOMER, requestId: req, clientOrderId: id(1), events: 2, bodyHash: id(9), deliverBy: 1_800_003_600 }, 5)];
  const { pc } = chain({ head: 20n, logs, orders: { [oid]: order({ status: STATUS.Delivered, requestId: req }) },
    completed: { [req]: { status: 0, resultHash: keccak256(stringToBytes(manifest)), uri: "ipfs://manifest-cid/result.json", delivered: true } } });
  const dir = tmp();
  const files = { "manifest-cid/result.json": manifest, "report-cid/report.md": report, "https://api.example/artifacts/report.json": '{"games":[]}' };
  const first = fetcher(files, new Set(["https://api.example/artifacts/report.json"]));
  let s = await pass(ctxOf(pc, dir, first.f), { cursor: "0", seen: {}, orders: {} });
  let at = s.orders[oid].attempts[req];
  assert.equal(at.report.manifest, true);
  assert.equal(at.report.complete, false, "not complete while a hashed file is missing");
  assert.deepEqual(at.report.missing, ["artifacts/report.json"]);
  assert.ok(first.seen.some((u) => u.endsWith("/report-cid/report.md")), "report.md requested");
  assert.equal(fs.readFileSync(path.join(dir, at.report.files[0].path), "utf8"), report, "report.md bytes on disk");
  // Free retry: only the missing file is requested again; the manifest and report.md are reused from disk.
  at.nextFetchAt = 0;
  const second = fetcher(files);
  s = await pass(ctxOf(pc, dir, second.f), s);
  at = s.orders[oid].attempts[req];
  assert.deepEqual(second.seen, ["https://api.example/artifacts/report.json"]);
  assert.equal(at.report.complete, true);
  assert.equal(at.report.files.length, 2);
  assert.equal(fs.readFileSync(path.join(dir, at.report.files[1].path), "utf8"), '{"games":[]}');
  // Complete: a further pass downloads nothing.
  const third = fetcher(files);
  await pass(ctxOf(pc, dir, third.f), s);
  assert.deepEqual(third.seen, []);
});

test("a file whose bytes do not match the manifest hash is not stored and stays missing", async () => {
  const manifest = JSON.stringify({ files: [{ name: "report.md", url: "ipfs://r/report.md", hash: keccak256(stringToBytes("real")) }] });
  const req = id(0x12), oid = id(0x52);
  const logs = [escrowLog("OrderPaid", { orderId: oid, payer: CUSTOMER, requestId: req, clientOrderId: id(1), events: 1, bodyHash: id(9), deliverBy: 1_800_003_600 }, 5)];
  const { pc } = chain({ logs, orders: { [oid]: order({ status: STATUS.Delivered, requestId: req }) },
    completed: { [req]: { status: 0, resultHash: keccak256(stringToBytes(manifest)), uri: "ipfs://m/result.json", delivered: true } } });
  const s = await pass(ctxOf(pc, tmp(), fetcher({ "m/result.json": manifest, "r/report.md": "forged" }).f), { cursor: "0", seen: {}, orders: {} });
  const at = s.orders[oid].attempts[req];
  assert.equal(at.report.complete, false);
  assert.deepEqual(at.report.missing, ["report.md"]);
});

test("a record from an older state file is migrated: its flat outcome is dropped and re-read from the Intake", async () => {
  const id1 = id(0x21), oid = id(0x61);
  const good = "# Report\n";
  const old = { cursor: "20", seen: {}, orders: { [oid]: { orderId: oid, payer: CUSTOMER, requestIds: [id1], paidBlock: "5", status: "Submitted", uri: "ipfs://stale/result.json", swarmStatus: 2, fetchAttempts: 0, nextFetchAt: 0, history: [], updatedAt: "" } } };
  const dir = tmp();
  const file = path.join(dir, "state.json");
  saveState(file, old);
  const { pc, calls } = chain({ head: 20n, orders: { [oid]: order({ status: STATUS.Delivered, requestId: id1 }) },
    completed: { [id1]: { status: 0, resultHash: keccak256(stringToBytes(good)), uri: "ipfs://cid/report.md", delivered: true } } });
  const fx = fetcher({ "cid/report.md": good });
  const s = await pass(ctxOf(pc, dir, fx.f), loadState(file, 0n));
  const r = s.orders[oid];
  assert.equal(r.current, id1);
  assert.equal(r.attempts[id1].swarmStatus, 0);
  assert.equal(r.attempts[id1].report.complete, true);
  assert.ok(calls.completedQueries >= 1, "Intake Completed read again");
  assert.equal(fs.readFileSync(path.join(dir, r.attempts[id1].report.path), "utf8"), good);
  assert.equal("uri" in r, false, "no stale flat outcome left");
});

test("the Swarm manifest's bare-hex SHA-256 digest verifies (and 0x / upper case too); a malformed digest does not", async () => {
  const report = "# The Swarm's report\n" + "x".repeat(500);
  const bytes = stringToBytes(report);
  const bare = sha256(bytes).slice(2); // the format the genuine result.json uses: no 0x
  assert.equal(hashOk(bytes, bare), true);
  assert.equal(hashOk(bytes, `0X${bare.toUpperCase()}`), true);
  assert.equal(hashOk(bytes, keccak256(bytes)), true);
  assert.equal(hashOk(bytes, bare.slice(2)), false, "a 31-byte digest is not verifiable");
  assert.equal(hashOk(bytes, "0x" + "0".repeat(64)), null, "the zero hash means nothing to check");
  const manifest = JSON.stringify({ files: [{ path: "artifacts/report.md", url: "https://swarm.example/artifacts/report.md", hash: bare, mediaType: "text/markdown", bytes: bytes.length }] });
  const dir = tmp();
  const ctx = ctxOf({}, dir, fetcher({ "m/result.json": manifest, "https://swarm.example/artifacts/report.md": report }).f);
  const req = id(0x41);
  const r1 = await storeReport(ctx, req, "ipfs://m/result.json", keccak256(stringToBytes(manifest)));
  assert.equal(r1.complete, true);
  assert.deepEqual(r1.missing, []);
  assert.equal(r1.files[0].hashOk, true);
  assert.equal(r1.files[0].bytes, bytes.length);
  // A rerun with the stored state changes nothing and downloads nothing.
  const quiet = fetcher({});
  const r2 = await storeReport({ ...ctx, fetcher: quiet.f }, req, "ipfs://m/result.json", keccak256(stringToBytes(manifest)), r1);
  assert.equal(r2.complete, true);
  assert.deepEqual(quiet.seen, []);
});

/** Calls the HTTP handler without a socket and returns status, headers and body. */
function call(h, url, headers = {}) {
  return new Promise((resolve) => {
    let status = 0, head = {};
    const res = { writeHead: (c, hd) => { status = c; head = hd; }, end: (b) => resolve({ status, headers: head, body: b === undefined ? "" : Buffer.from(b).toString("utf8") }) };
    h({ url, method: "GET", headers }, res);
  });
}

test("the archive serves verified report files by request id and artifact while the original host is down", async () => {
  const body = "# archived report, 30 bytes!\n";
  const dir = tmp();
  const req = id(0x12);
  const up = fetcher({ "https://host.example/report.md": body });
  const stored = await storeReport(ctxOf({}, dir, up.f), req, "https://host.example/report.md", keccak256(stringToBytes(body)));
  assert.equal(stored.complete, true);
  const h = handler(path.join(dir, "state.json"), dir); // no state file: the archive describes itself
  const byName = await call(h, `/reports/${req}/report.md`);
  assert.equal(byName.status, 200);
  assert.equal(byName.body, body);
  assert.equal(keccak256(stringToBytes(byName.body)), stored.resultHash, "same bytes the chain hashes");
  assert.equal((await call(h, `/reports/${req}/result`)).body, body);
  const idx = JSON.parse((await call(h, `/reports/${req}`)).body);
  assert.equal(idx.complete, true);
  assert.equal(idx.main.url, "result");
  assert.equal((await call(h, `/reports/${req}/..%2Fstate.json`)).status, 404, "no path escapes the request's directory");
  assert.equal((await call(h, `/reports/${id(0x99)}/report.md`)).status, 404);
  // A manifest file is served by its manifest name (URL-encoded) or its file name.
  const md = "# manifest file\n";
  const manifest = JSON.stringify({ files: [{ path: "artifacts/report.md", url: "https://a.example/r.md", hash: sha256(stringToBytes(md)).slice(2) }] });
  const req2 = id(0x13);
  await storeReport(ctxOf({}, dir, fetcher({ "https://m.example/result.json": manifest, "https://a.example/r.md": md }).f), req2, "https://m.example/result.json", keccak256(stringToBytes(manifest)));
  assert.equal((await call(h, `/reports/${req2}/${encodeURIComponent("artifacts/report.md")}`)).body, md);
  assert.equal((await call(h, `/reports/${req2}/report.md`)).body, md);
});

test("developer accounting is never served over HTTP, with or without credentials", async () => {
  const dir = tmp();
  saveState(path.join(dir, "state.json"), { cursor: "0", seen: {}, orders: {}, lastPassAt: new Date().toISOString() });
  const h = handler(path.join(dir, "state.json"), dir);
  for (const headers of [{}, { origin: "https://visitor.example" }, { authorization: "Bearer x", cookie: "s=1" }]) {
    const r = await call(h, "/accounting", headers);
    assert.equal(r.status, 403);
    assert.doesNotMatch(r.body, /totalWallet|totalBurned|totalPaid/);
  }
  assert.equal((await call(h, "/health")).status, 200);
});

test("a customer's orders are found through a 10,000-block eth_getLogs limit, and a failed window keeps what was read", async () => {
  resetPayerScans();
  const FROM = 26_510_499n, HEAD = 26_525_633n, PAID = 26_515_633n;
  const oid = id(0x81), req = id(0x11);
  let failOnce = false;
  const ranges = [];
  const pc = {
    chain: { id: 1 },
    getBlockNumber: async () => HEAD,
    getContractEvents: async (q) => {
      ranges.push([q.fromBlock, q.toBlock, q.eventName]);
      if (q.toBlock - q.fromBlock + 1n > 10_000n) throw new Error("query exceeds max block range 10000");
      if (failOnce && q.fromBlock > PAID) { failOnce = false; throw new Error("upstream timeout"); }
      if (q.eventName === "OrderPaid" && q.args.payer === CUSTOMER && PAID >= q.fromBlock && PAID <= q.toBlock)
        return [{ args: { orderId: oid, payer: CUSTOMER, requestId: req, clientOrderId: id(1), events: 1, bodyHash: id(9) }, blockNumber: PAID, transactionHash: id(0xbeef) }];
      return [];
    },
    readContract: async (q) => { assert.equal(q.functionName, "getOrder"); return order({ status: STATUS.Delivered, requestId: req }); },
  };
  const got = await ordersByPayer(pc, ESCROW, CUSTOMER, FROM, { step: 20_000n });
  assert.equal(got.length, 1);
  assert.equal(got[0].requestBlock, PAID, "the request is paired with its own block");
  assert.ok(ranges.some(([f, t]) => t - f + 1n > 10_000n), "an over-limit window was refused");
  assert.ok(ranges.filter(([f, t]) => t - f + 1n <= 10_000n).length > 0, "and read again in halves");
  // The chain grows; the next window fails once. The order already read is kept and the read resumes after it.
  resetPayerScans();
  const first = await ordersByPayer(pc, ESCROW, CUSTOMER, FROM);
  assert.equal(first.length, 1);
  pc.getBlockNumber = async () => HEAD + 30_000n;
  failOnce = true;
  const before = ranges.length;
  const again = await ordersByPayer(pc, ESCROW, CUSTOMER, FROM).catch(() => ordersByPayer(pc, ESCROW, CUSTOMER, FROM));
  assert.equal(again.length, 1);
  assert.ok(ranges.slice(before).every(([f]) => f > HEAD), "nothing before the last block read is requested again");
});

// ---------------------------------------------------------------- audit round V (2026-11-28)

/** A fake keeper wallet: records every write; the fake chain simulates and confirms it. */
function keeperOn(pc, orders, reserve = {}) {
  const writes = [];
  const topUpOf = () => 5n * 10n ** 17n; // V10: the 0.5 IMD Swarm share, every tier
  pc.simulateContract = async (q) => {
    if (q.functionName === "topUp" && reserve.available < topUpOf(q.args[0])) throw new Error("ReserveTooLow");
    return { request: q };
  };
  pc.waitForTransactionReceipt = async () => ({ status: "success" });
  const orig = pc.readContract;
  pc.readContract = async (q) => {
    if (q.functionName === "eligibility") return [reserve.why?.[q.args[0]] ?? 0, CUSTOMER];
    if (q.functionName === "available") return reserve.available ?? 0n;
    if (q.functionName === "topUpOf") return topUpOf(q.args[0]);
    return orig(q);
  };
  const w = { account: { address: "0x3000000000000000000000000000000000000003", type: "json-rpc" }, chain: undefined,
    writeContract: async (req) => {
      writes.push([req.address, req.functionName, req.args[0]]);
      const o = orders[req.args[0]];
      if (req.functionName === "refund") { o.status = STATUS.Refunded; o.escrow = 0n; }
      if (req.functionName === "settle") { if (!o.verifiedAt) throw new Error("NotVerified"); o.status = STATUS.Settled; o.escrow = 0n; }
      if (req.functionName === "verifyDelivery") o.verifiedAt = 1_800_000_700;
      if (req.functionName === "rejectDelivery") { o.status = STATUS.Failed; o.failStatus = 3; }
      if (req.functionName === "topUp") reserve.available -= topUpOf(req.args[0]);
      return id(0xee00 + writes.length);
    } };
  return { w, writes };
}

test("V8.1 gate: the keeper refunds a FAILED order and does NOT settle a delivered order whose report is not retrieved", async () => {
  const failedOid = id(0x61), failedReq = id(0x21), delOid = id(0x62), delReq = id(0x22);
  const orders = { [failedOid]: order({ status: STATUS.Failed, requestId: failedReq, failStatus: 2 }), [delOid]: order({ status: STATUS.Delivered, requestId: delReq, reportedAt: 1_800_000_600, resultHash: id(0x77) }) };
  const logs = [
    escrowLog("OrderPaid", { orderId: failedOid, payer: CUSTOMER, requestId: failedReq, clientOrderId: id(1), events: 1, bodyHash: id(9), deliverBy: 1_800_003_600 }, 5),
    escrowLog("OrderPaid", { orderId: delOid, payer: CUSTOMER, requestId: delReq, clientOrderId: id(2), events: 14, bodyHash: id(9), deliverBy: 1_800_003_600 }, 6),
  ];
  const { pc } = chain({ head: 20n, logs, orders, completed: { [failedReq]: { status: 2, resultHash: id(0), uri: "", delivered: true } } });
  const { w, writes } = keeperOn(pc, orders);
  const s = await pass({ ...ctxOf(pc, tmp(), fetcher({}).f), keeper: w }, { cursor: "0", seen: {}, orders: {} });
  assert.deepEqual(writes.map((x) => x[1]), ["refund"], "no settlement call for an unverified delivery");
  assert.equal(s.orders[failedOid].status, "Refunded");
  assert.equal(s.orders[delOid].status, "Delivered");
  assert.equal(s.orders[delOid].verification, "pending");
});

const v3 = (start, extra = {}) => ({ schema: "imd-picks.report/3", reportId: "r1", modelVersion: "swarm-2026.11", createdAt: "2027-01-15T08:00:00Z",
  event: { id: "nba:espn:401", sport: "nba", name: "A at B", start, participants: [{ id: "nba:espn:1", name: "A" }, { id: "nba:espn:2", name: "B" }] },
  markets: [{ id: "ml", kind: "moneyline", label: "Winner", settlement: "official result incl. OT", outcomes: [{ id: "nba:espn:1", label: "A", p: 0.6, interval: [0.5, 0.7] }, { id: "nba:espn:2", label: "B", p: 0.4, interval: [0.3, 0.5] }],
    mostLikely: "nba:espn:1", bestValue: null, confidence: "medium", evidenceQuality: "moderate", verdict: "probability-only", supporting: ["form"], opposing: ["travel"], risks: ["injury"] }],
  sources: [{ url: "https://site.api.espn.com/x", fetchedAt: "2027-01-15T07:00:00Z", kind: "schedule" }], agents: [{ role: "critic", model: "m", participated: true }], timing: "pre-event", disclaimer: "No guaranteed wins.", ...extra });
/** A job body in jobBody()'s line format for these ESPN ids (all NBA, 12:00 UTC). */
// V9.2: the exact envelope checkout's jobBody() submits (web/src/orders.ts): JSON {skill, objective}, newlines escaped.
const objectiveFor = (ids) => `IMD PICKS slip of ${ids.length} events.\nEvents:\n` + ids.map((x, i) => `${i + 1}. [NBA] Team ${x} at Home ${x} | starts 2027-01-15T12:00:00.000Z | espn basketball/nba ${x}`).join("\n");
const bodyFor = (ids) => JSON.stringify({ skill: "research-report", objective: objectiveFor(ids) });
async function deliveredOrder(reportJson, o = {}, purchased = ["401"], body = bodyFor(purchased)) {
  const oid = id(0x71), req = id(0x31);
  const bytes = stringToBytes(JSON.stringify(reportJson));
  const h = keccak256(bytes);
  const events = purchased.length;
  const bodyHash = keccak256(stringToHex(body));
  const orders = { [oid]: order({ status: STATUS.Delivered, requestId: req, events, reportedAt: 1_800_000_600, deliverBy: 1_800_003_600, resultHash: h, bodyHash, price: events >= 10 ? 2n * 10n ** 18n : events >= 5 ? 15n * 10n ** 17n : 10n ** 18n, ...o }) };
  const logs = [escrowLog("OrderPaid", { orderId: oid, payer: CUSTOMER, requestId: req, clientOrderId: id(3), events, bodyHash, deliverBy: 1_800_003_600 }, 5)];
  const { pc } = chain({ head: 20n, logs, orders, completed: { [req]: { status: 0, resultHash: h, uri: "ipfs://bafyv3", delivered: true } }, requested: { [req]: body } });
  const { w, writes } = keeperOn(pc, orders);
  const s = await pass({ ...ctxOf(pc, tmp(), fetcher({ bafyv3: bytes }).f), keeper: w }, { cursor: "0", seen: {}, orders: {} });
  return { s, writes, oid, orders };
}
test("V8.1 gate: a retrieved, hash-verified, schema-valid v3 report is attested, then settled", async () => {
  const { s, writes, oid } = await deliveredOrder(v3("2027-01-15T12:00:00Z"));
  assert.deepEqual(writes.map((x) => x[1]), ["verifyDelivery", "settle"]);
  assert.equal(s.orders[oid].verification, "verified");
  assert.equal(s.orders[oid].status, "Settled");
});
test("V8.1 gate: a stored report that fails the v3 schema is rejected and refunded, never settled", async () => {
  const { s, writes, oid } = await deliveredOrder({ schema: "imd-picks.prediction/2.0.0", events: [] });
  assert.deepEqual(writes.map((x) => x[1]), ["rejectDelivery", "refund"]);
  assert.equal(s.orders[oid].verification, "invalid");
});
test("V8.1 gate: a report confirmed after the event start but labelled pre-event is invalid", async () => {
  const { writes } = await deliveredOrder(v3("2027-01-15T08:05:00Z")); // reportedAt 1_800_000_600 = 2027-01-15T08:10:00Z
  assert.deepEqual(writes.map((x) => x[1]), ["rejectDelivery", "refund"]);
});

const v3For = (espn) => v3("2027-01-15T12:00:00Z", { reportId: `r${espn}`, event: { id: `nba:espn:${espn}`, sport: "nba", name: `Team ${espn} at Home ${espn}`, start: "2027-01-15T12:00:00Z", participants: [{ id: "nba:espn:1", name: "A" }, { id: "nba:espn:2", name: "B" }] } });
const bundle = (ids) => ({ schema: "imd-picks.report/3", reports: ids.map(v3For) });
test("V9.1 gate: a valid report for ONE event of a five-event order is rejected and refunded, never attested", async () => {
  const { s, writes, oid } = await deliveredOrder(bundle(["401"]), {}, ["401", "402", "403", "404", "405"]);
  assert.deepEqual(writes.map((x) => x[1]), ["rejectDelivery", "refund"]);
  assert.equal(s.orders[oid].verification, "invalid");
  assert.ok(s.orders[oid].schemaErrors.some((e) => /4 purchased events have no report: espn 402, 403, 404, 405/.test(e)), s.orders[oid].schemaErrors.join("; "));
});
test("V9.1 gate: duplicate and unrelated events are rejected; the exact purchased set is attested and settled", async () => {
  const dup = await deliveredOrder(bundle(["401", "401"]), {}, ["401", "402"]);
  assert.deepEqual(dup.writes.map((x) => x[1]), ["rejectDelivery", "refund"]);
  assert.ok(dup.s.orders[dup.oid].schemaErrors.some((e) => /2 reports for one purchased event/.test(e)));
  const other = await deliveredOrder(bundle(["401", "999"]), {}, ["401", "402"]);
  assert.deepEqual(other.writes.map((x) => x[1]), ["rejectDelivery", "refund"]);
  assert.ok(other.s.orders[other.oid].schemaErrors.some((e) => /nba:espn:999: not one of the purchased events/.test(e)));
  const ids = ["401", "402", "403", "404", "405"];
  const full = await deliveredOrder(bundle([...ids].reverse()), {}, ids);
  assert.deepEqual(full.writes.map((x) => x[1]), ["verifyDelivery", "settle"]);
  assert.deepEqual(full.s.orders[full.oid].purchased, ids);
});
test("V9.2 gate: checkout's JSON body settles a complete bundle, rejects a partial one; legacy plain-text bodies still settle", async () => {
  const ids = ["401", "402"];
  const full = await deliveredOrder(bundle(ids), {}, ids);
  assert.deepEqual(full.writes.map((x) => x[1]), ["verifyDelivery", "settle"]);
  assert.deepEqual(full.s.orders[full.oid].purchased, ids);
  const partial = await deliveredOrder(bundle(["401"]), {}, ids);
  assert.deepEqual(partial.writes.map((x) => x[1]), ["rejectDelivery", "refund"]);
  assert.ok(partial.s.orders[partial.oid].schemaErrors.some((e) => /1 purchased event has no report: espn 402/.test(e)), partial.s.orders[partial.oid].schemaErrors.join("; "));
  const legacy = await deliveredOrder(bundle(ids), {}, ids, objectiveFor(ids));
  assert.deepEqual(legacy.writes.map((x) => x[1]), ["verifyDelivery", "settle"]);
  assert.deepEqual(legacy.s.orders[legacy.oid].purchased, ids);
});
test("V9.1 gate: an Intake body that does not match the committed bodyHash decides nothing and retries", async () => {
  const { s, writes, oid } = await deliveredOrder(bundle(["401"]), { bodyHash: id(9) });
  assert.deepEqual(writes, [], "no attestation, rejection or refund on an unverifiable purchase list");
  assert.equal(s.orders[oid].purchased, undefined);
  assert.equal(s.orders[oid].verification, "pending");
});
test("V9.1 verifyArchived: without the purchased list, or with a partial bundle, the delivery is invalid", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "r.json"), JSON.stringify(bundle(["7"])));
  const st = { path: "r.json", files: [] };
  const o = { reportedAt: 1_800_000_600, deliverBy: 1_800_003_600, events: 5 };
  assert.equal(verifyArchived(dir, st, o).ok, false);
  const v = verifyArchived(dir, st, o, ["7", "8", "9", "10", "11"]);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /4 purchased events have no report/.test(e)));
  assert.equal(verifyArchived(dir, st, { ...o, events: 1 }, ["7"]).ok, true);
});

test("reserve: a refunded failed order is topped up once; a refusal never; an empty reserve retries later", async () => {
  const RES = "0x4000000000000000000000000000000000000004";
  const a = id(0x71), ra = id(0x31), b = id(0x72), rb = id(0x32);
  const orders = { [a]: order({ status: STATUS.Failed, requestId: ra, failStatus: 2 }), [b]: order({ status: STATUS.Failed, requestId: rb, failStatus: 1 }) };
  const logs = [
    escrowLog("OrderPaid", { orderId: a, payer: CUSTOMER, requestId: ra, clientOrderId: id(1), events: 1, bodyHash: id(9), deliverBy: 1_800_003_600 }, 5),
    escrowLog("OrderPaid", { orderId: b, payer: CUSTOMER, requestId: rb, clientOrderId: id(2), events: 1, bodyHash: id(9), deliverBy: 1_800_003_600 }, 6),
  ];
  const done = { status: 2, resultHash: id(0), uri: "", delivered: true };
  const { pc } = chain({ head: 20n, logs, orders, completed: { [ra]: done, [rb]: { ...done, status: 1 } } });
  const reserve = { available: 0n, why: { [b]: 2 } };
  const { w, writes } = keeperOn(pc, orders, reserve);
  const ctx = { ...ctxOf(pc, tmp(), fetcher({}).f), keeper: w, reserve: RES };
  let s = await pass(ctx, { cursor: "0", seen: {}, orders: {} });
  assert.equal(s.orders[a].status, "Refunded");
  assert.match(s.orders[a].lastError, /reserve holds 0 wei, below this order's 500000000000000000 wei top-up/, "empty reserve: recorded, retried later");
  assert.equal(s.orders[b].topUp, "refused");
  reserve.available = 10n ** 18n; // the reserve is funded again
  s = await pass(ctx, s);
  s = await pass(ctx, s); // a third pass must not pay twice
  const tops = writes.filter((x) => x[1] === "topUp");
  assert.deepEqual(tops, [[RES, "topUp", a]], "exactly one top-up, only for the failed order");
  assert.equal(s.orders[a].topUp, "topped-up");
  assert.ok(s.orders[a].toppedUpTx);
});

for (const [events, price] of [[5, 15n * 10n ** 17n], [10, 2n * 10n ** 18n]]) {
  test(`reserve V10: a refunded ${events}-event order needs exactly the 0.5 IMD Swarm share, retries after funding and pays once`, async () => {
    const RES = "0x4000000000000000000000000000000000000004";
    const a = id(0x81 + events), ra = id(0x41 + events);
    const half = 5n * 10n ** 17n; // the top-up; the escrow refunds price - 0.5
    const orders = { [a]: order({ status: STATUS.Failed, requestId: ra, failStatus: 2, events, price, escrow: price - half }) };
    const logs = [escrowLog("OrderPaid", { orderId: a, payer: CUSTOMER, requestId: ra, clientOrderId: id(1), events, bodyHash: id(9), deliverBy: 1_800_003_600 }, 5)];
    const { pc } = chain({ head: 20n, logs, orders, completed: { [ra]: { status: 2, resultHash: id(0), uri: "", delivered: true } } });
    const reserve = { available: half - 1n, why: {} };
    const { w, writes } = keeperOn(pc, orders, reserve);
    const ctx = { ...ctxOf(pc, tmp(), fetcher({}).f), keeper: w, reserve: RES };
    let s = await pass(ctx, { cursor: "0", seen: {}, orders: {} });
    assert.equal(s.orders[a].status, "Refunded");
    assert.match(s.orders[a].lastError, new RegExp(`reserve holds ${half - 1n} wei, below this order's ${half} wei top-up`));
    assert.equal(writes.filter((x) => x[1] === "topUp").length, 0, "no top-up while the reserve cannot cover the tier");
    reserve.available = half; // funded to exactly this order's top-up
    s = await pass(ctx, s);
    s = await pass(ctx, s);
    assert.deepEqual(writes.filter((x) => x[1] === "topUp"), [[RES, "topUp", a]], "exactly one payout");
    assert.equal(reserve.available, 0n, `paid exactly ${half} wei`);
    assert.equal(s.orders[a].topUp, "topped-up");
  });
}

test("health: 503 when stale, and the counts a monitor alerts on", async () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  const s = { cursor: "9", head: "9", seen: {}, lastPassAt: "2026-11-28T11:59:00Z", orders: {
    x: { orderId: "x", status: "Delivered", requestIds: [], attempts: {}, history: [], updatedAt: "" },
    y: { orderId: "y", status: "Failed", requestIds: [], attempts: {}, history: [], updatedAt: "", lastError: "keeper: rpc" },
  } };
  const h = healthOf(s, 600_000, now);
  assert.equal(h.ok, true);
  assert.equal(h.deliveredUnsettled, 1);
  assert.equal(h.refundDue, 1);
  assert.equal(h.keeperErrors, 1);
  assert.equal(healthOf(s, 30_000, now).ok, false, "a pass older than the limit is stale");
  assert.equal(healthOf({ ...s, lastPassAt: undefined }, 600_000, now).stale, true);
});

test("V8.1 /latency: only verified deliveries are samples; failures are counted apart and cannot validate", () => {
  const s = { cursor: "0", seen: {}, lastPassAt: new Date(NOW_MS).toISOString(), orders: {
    a: { orderId: id(1), requestIds: [], status: "Settled", verification: "verified", attempts: {}, history: [], updatedAt: "", latencySec: 900, events: 2, reportedAt: 1_800_000_900 },
    b: { orderId: id(2), requestIds: [], status: "Late", attempts: {}, history: [], updatedAt: "", latencySec: 4000, events: 9, reportedAt: 1_800_004_000, lateReport: id(7) },
    c: { orderId: id(3), requestIds: [], status: "Submitted", attempts: {}, history: [], updatedAt: "" },
  } };
  const l = latencyOf(s);
  assert.equal(l.samples.length, 1);
  assert.deepEqual(l.samples[0], { events: 2, seconds: 900, at: 1_800_000_900_000 });
  assert.equal(l.failures.length, 1); assert.equal(l.failures[0].kind, "late");
  assert.equal(l.queue, 1); assert.equal(l.measuredAt, NOW_MS);
  assert.equal(healthOf(s, 1e12).late ?? healthOf(s, 1e12).counts?.late, 1);
  // The reviewer's reproduction: 20 fast FAILED one-event orders.
  const now = Date.now();
  const failedOnly = { cursor: "0", seen: {}, lastPassAt: new Date(now).toISOString(), orders: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}`,
    { orderId: id(100 + i), requestIds: [], status: "Failed", attempts: {}, history: [], updatedAt: "", latencySec: 60, events: 1, reportedAt: Math.floor(now / 1000) - i * 120 }])) };
  const f = latencyOf(failedOnly);
  assert.equal(f.samples.length, 0); assert.equal(f.failures.length, 20);
  const lead = leadFor(1, f, now);
  assert.equal(lead.validated, false); assert.equal(lead.leadMin, 60); assert.equal(lead.basis, "unvalidated-fallback");
  // A stale feed (no good pass for over 10 min) reverts to the unvalidated window even with good samples.
  const good = { measuredAt: now - 11 * 60_000, queue: 0, samples: Array.from({ length: 25 }, (_, i) => ({ events: 1, seconds: 300, at: now - i * 60_000 })) };
  assert.equal(leadFor(1, good, now).leadMin, 60);
  assert.equal(leadFor(1, { ...good, measuredAt: now }, now).leadMin, 20);
});
