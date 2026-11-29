// A model of the deployed ImdPicksEscrow + Intake state machine (rules copied from contracts/src/ImdPicksEscrow.sol),
// exposed through the keeper's Chain interface. SIMULATED: no RPC, no real chain, no real Swarm.
import { keccak256, stringToHex, toHex, encodeAbiParameters } from "viem";

export const E = 10n ** 18n;
export const SWARM_SHARE = E / 2n;
export const VERIFIER = "0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69";
export const priceFor = (n) => { if (n < 1 || n > 14) throw new Error("BadEventCount"); return n >= 10 ? 2n * E : n >= 5 ? 15n * E / 10n : E; };
export const splitOf = (p) => p === E ? [SWARM_SHARE, E / 4n, E / 8n, E / 8n] : p === 15n * E / 10n ? [SWARM_SHARE, E / 2n, E / 4n, E / 4n] : [SWARM_SHARE, 3n * E / 4n, 3n * E / 8n, 3n * E / 8n];
export const minWindow = (n) => (n >= 8 ? 2400 : n >= 4 ? 1500 : 900);
const ZERO = `0x${"0".repeat(64)}`;
const ST = ["None", "Submitted", "Delivered", "Failed", "Settled", "Refunded", "Late"];

export class Model {
  constructor(now = 1_900_000_000) { this.now = now; this.block = 1000n; this.orders = new Map(); this.logs = []; this.requests = new Map(); this.transfers = []; this.txs = new Map(); this.sent = []; this.n = 0; this.reserve = { balance: 0n, topped: new Set() }; this.keeper = { address: VERIFIER }; this.dieAfterSend = false; }
  tick(sec) { this.now += sec; this.block += BigInt(Math.ceil(sec / 12)); }
  log(name, args) { this.block += 1n; const tx = keccak256(stringToHex(`tx${++this.n}`)); this.logs.push({ name, orderId: args.orderId ?? null, block: this.block, tx, logIndex: 0, args }); return tx; }
  pay(payer, events, { deliverIn = 3 * 3600, body, cid = "c" } = {}) {
    const price = priceFor(events); const deliverBy = this.now + deliverIn;
    if (deliverIn < minWindow(events) || deliverIn > 3 * 86400) throw new Error("BadDeadline");
    const clientOrderId = keccak256(stringToHex(cid));
    const orderId = keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [payer, clientOrderId]));
    if (this.orders.has(orderId)) throw new Error("OrderExists");
    const requestId = keccak256(stringToHex(`req${orderId}`));
    const bodyHex = stringToHex(body);
    this.orders.set(orderId, { orderId, payer, events, status: 1, submittedAt: this.now, deliverBy, reportedAt: 0, finalizedAt: 0, escrow: price - SWARM_SHARE, requestId, bodyHash: keccak256(bodyHex), resultHash: ZERO, failStatus: 0, lateResultHash: ZERO, verifiedAt: 0, artifactsHash: ZERO, price });
    this.requests.set(requestId, { orderId, body: bodyHex, completed: false });
    this.transfers.push({ to: "swarm", amount: SWARM_SHARE, orderId });
    this.log("OrderPaid", { orderId, payer, requestId, clientOrderId, events, price });
    return { orderId, requestId };
  }
  deliver(orderId, bytes, uri = "ipfs://bafyreport") {
    const o = this.orders.get(orderId); const r = this.requests.get(o.requestId);
    const resultHash = keccak256(bytes); r.completed = { status: 0, resultHash, uri };
    if (o.status !== 1) return;
    o.reportedAt = this.now;
    if (this.now > o.deliverBy) { o.status = 6; o.lateResultHash = resultHash; this.log("OrderDeliveredLate", { orderId, requestId: o.requestId, resultHash, uri }); return; }
    o.status = 2; o.resultHash = resultHash; this.log("OrderDelivered", { orderId, requestId: o.requestId, resultHash, uri });
  }
  fail(orderId, status = 2) { const o = this.orders.get(orderId); this.requests.get(o.requestId).completed = { status, resultHash: ZERO, uri: "" }; if (o.status !== 1) return; o.status = 3; o.reportedAt = this.now; o.failStatus = status; this.log("OrderFailed", { orderId, requestId: o.requestId, status }); }
  refundable(o) { if (o.escrow === 0n) return [false, false]; if (o.status === 3 || o.status === 6) return [true, false]; if (o.status === 1 && this.now > o.deliverBy) return [true, true]; if (o.status === 2 && o.verifiedAt === 0 && this.now > o.reportedAt + 6 * 3600) return [true, true]; return [false, false]; }
  /** Executes one call with the contract's checks first; throws (and changes nothing) on a revert. */
  call(kind, orderId, args, from) {
    const o = this.orders.get(orderId); if (!o) throw new Error("UnknownOrder");
    if (kind === "refund") { const [ok, timedOut] = this.refundable(o); if (!ok) throw new Error("NotRefundable"); const amt = o.escrow; if (o.status === 2) o.failStatus = 3; o.escrow = 0n; o.status = 5; o.finalizedAt = this.now; this.transfers.push({ to: o.payer, amount: amt, orderId }); this.log("OrderRefunded", { orderId, payer: o.payer, amount: amt, timedOut }); return; }
    if (kind === "settle") { if (o.status !== 2) throw new Error(`WrongStatus(${ST[o.status]})`); if (!o.verifiedAt) throw new Error("NotVerified"); const [, b, w1, w2] = splitOf(o.price); if (b + w1 + w2 !== o.escrow) throw new Error("mismatch"); o.escrow = 0n; o.status = 4; o.finalizedAt = this.now; this.transfers.push({ to: "burn", amount: b, orderId }, { to: "wallet1", amount: w1, orderId }, { to: "wallet2", amount: w2, orderId }); this.log("OrderSettled", { orderId, burned: b, wallet1: w1, wallet2: w2 }); return; }
    if (kind === "verifyDelivery") { if (from.toLowerCase() !== VERIFIER) throw new Error("NotVerifier"); if (o.status !== 2 || o.verifiedAt) throw new Error("WrongStatus"); if (this.now > o.reportedAt + 6 * 3600) throw new Error("VerifyWindowClosed"); if (args[0] !== o.resultHash || args[1] === ZERO) throw new Error("BadArtifacts"); o.verifiedAt = this.now; o.artifactsHash = args[1]; this.log("DeliveryVerified", { orderId, resultHash: args[0], artifactsHash: args[1] }); return; }
    if (kind === "rejectDelivery") { if (from.toLowerCase() !== VERIFIER) throw new Error("NotVerifier"); if (o.status !== 2 || o.verifiedAt) throw new Error("WrongStatus"); o.status = 3; o.failStatus = 3; this.log("DeliveryRejected", { orderId, reason: args[0] }); return; }
    if (kind === "topUp") { if (o.status !== 5 || this.reserve.topped.has(orderId)) throw new Error("NotEligible"); if (this.reserve.balance < SWARM_SHARE) throw new Error("ReserveEmpty"); this.reserve.balance -= SWARM_SHARE; this.reserve.topped.add(orderId); this.transfers.push({ to: o.payer, amount: SWARM_SHARE, orderId, reserve: true }); return; }
    throw new Error(`unknown ${kind}`);
  }
  get chain() {
    const m = this;
    const view = (o) => ({ ...o, status: ST[o.status] });
    return {
      get keeper() { return m.keeper; },
      head: async () => m.block + 10n,
      events: async (f, t) => m.logs.filter((l) => l.block >= f && l.block <= t),
      order: async (id) => { const o = m.orders.get(id); return o ? view(o) : { orderId: id, status: "None", escrow: 0n, requestId: ZERO }; },
      progress: async (rid) => { const r = m.requests.get(rid); return r?.completed ? { completed: true, ...r.completed } : { completed: false }; },
      body: async (rid) => m.requests.get(rid)?.body,
      receipt: async (tx) => m.txs.get(tx) ?? null,
      reserveStatus: async (id) => { const o = m.orders.get(id); const eligible = o.status === 5 && (o.failStatus !== 0 || o.reportedAt === 0) && !m.reserve.topped.has(id); return { why: m.reserve.topped.has(id) ? "already-topped-up" : eligible ? "eligible" : "report-delivered", covered: m.reserve.balance >= SWARM_SHARE }; },
      send: async (kind, orderId, args = [], onSent) => {
        if (!m.keeper) throw new Error("no key");
        m.call(kind, orderId, args, m.keeper.address); // simulation and execution in one: a revert throws before anything is "sent"
        const tx = toHex(++m.n, { size: 32 }); m.txs.set(tx, "success"); m.sent.push({ kind, orderId });
        await onSent?.(tx);
        if (m.dieAfterSend) { m.dieAfterSend = false; throw new Error("invocation ended before the receipt"); }
        return tx;
      },
    };
  }
}

// Fixtures in the exact formats the site submits (web/src/orders.ts jobBody) and the Swarm delivers (imd-picks.report/3).
export const bodyFor = (ids, start = "2030-04-01T12:00:00.000Z") => JSON.stringify({ skill: "research-report", objective: `IMD PICKS slip of ${ids.length} events.\nEvents:\n` + ids.map((x, i) => `${i + 1}. [NBA] Team ${x} at Home ${x} | starts ${start} | espn basketball/nba ${x}`).join("\n") });
export const reportFor = (espn, start = "2030-04-01T12:00:00Z", extra = {}) => ({ schema: "imd-picks.report/3", reportId: `r${espn}`, modelVersion: "swarm", createdAt: "2030-03-15T08:00:00Z",
  event: { id: `nba:espn:${espn}`, sport: "nba", name: `Team ${espn} at Home ${espn}`, start, participants: [{ id: "nba:espn:1", name: "A" }, { id: "nba:espn:2", name: "B" }] },
  markets: [{ id: "ml", kind: "moneyline", label: "Winner", settlement: "official result incl. OT", outcomes: [{ id: "nba:espn:1", label: "A", p: 0.6, interval: [0.5, 0.7] }, { id: "nba:espn:2", label: "B", p: 0.4, interval: [0.3, 0.5] }],
    mostLikely: "nba:espn:1", bestValue: null, confidence: "medium", evidenceQuality: "moderate", verdict: "no-pick", supporting: ["form"], opposing: ["travel"], risks: ["injury"] }],
  sources: [{ url: "https://site.api.espn.com/x", fetchedAt: "2030-03-15T07:00:00Z", kind: "schedule" }], agents: [{ role: "critic", model: "m", participated: true }], timing: "pre-event", disclaimer: "No guaranteed wins.", ...extra });
export const bundleFor = (ids) => ({ schema: "imd-picks.report/3", reports: ids.map((x) => reportFor(x)) });
export const ids = (n) => Array.from({ length: n }, (_, i) => String(401 + i));
/** A gateway fetcher serving `files` by CID path suffix; every other URL is a 404. Counts requests. */
export function gateway(files) {
  const f = async (url) => { f.calls++; const hit = Object.entries(files).find(([k]) => String(url).endsWith(k)); return hit ? new Response(hit[1]) : new Response("not found", { status: 404 }); };
  f.calls = 0; return f;
}
