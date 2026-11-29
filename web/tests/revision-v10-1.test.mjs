// V10.1 revision regression tests (no network, no browser): `node --test tests/revision-v10-1.test.mjs` from web/.
// Each test replays one reviewed finding against the exact pure module the dashboard, SDK or checkout uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyLegs } from "../src/engine/legs.ts";
import { accounting, escrowPayGate, keepPolling, phaseOf, settlementsOf, verificationOf, verifyEscrow, EXPECTED, VERIFY_WINDOW_S } from "../src/engine/sdk.ts";

const E = 10n ** 18n;
const ESCROW = "0x1111111111111111111111111111111111111111";
const IMD = EXPECTED.IMD;
const REQ = "0x" + "ab".repeat(32), ORDER = "0x" + "cd".repeat(32), SETTLE_TX = "0x" + "ee".repeat(32);
const rules = (extra = {}) => ({ imd: IMD, requestIdOf: () => null, shares: { developer: [E / 8n, E / 4n], developer2: [E / 8n], burn: [E / 4n] }, ...extra });

test("dashboard: a settled 14-event escrow order attributes its 0.75 / 0.375 / 0.375 IMD legs to the request", () => {
  const rows = [{ requestId: REQ, payer: ESCROW, block: 100n }];
  const legs = [
    { to: "burn", from: ESCROW, value: 75n * E / 100n, tx: SETTLE_TX, block: 120n },
    { to: "developer", from: ESCROW, value: 375n * E / 1000n, tx: SETTLE_TX, block: 120n },
    { to: "developer2", from: ESCROW, value: 375n * E / 1000n, tx: SETTLE_TX, block: 120n },
  ];
  // Without the escrow rule (the reviewed behaviour) all three were unattributed.
  const before = classifyLegs(legs, new Map([[SETTLE_TX, { input: "0x6198e339" + ORDER.slice(2), to: ESCROW, from: "0x2222222222222222222222222222222222222222" }]]), rows, rules());
  assert.equal(before.attributed.length, 0);
  const events = [
    { name: "OrderPaid", orderId: ORDER, block: 100n, tx: "0x" + "01".repeat(32), logIndex: 0, args: { requestId: REQ, price: 2n * E } },
    { name: "OrderSettled", orderId: ORDER, block: 120n, tx: SETTLE_TX, logIndex: 4, args: { burned: 75n * E / 100n, wallet1: 375n * E / 1000n, wallet2: 375n * E / 1000n } },
  ];
  const settlements = settlementsOf(events);
  assert.equal(settlements.length, 1);
  const after = classifyLegs(legs, new Map(), rows, rules({ escrow: ESCROW, settlements }));
  assert.equal(after.unattributed.length, 0, JSON.stringify(after.unattributed.map((l) => l.why)));
  assert.equal(after.attributed.length, 3);
  assert.ok(after.attributed.every((l) => l.requestId === REQ && l.engine === "escrow"));
  const sum = (to) => after.attributed.filter((l) => l.to === to).reduce((s, l) => s + l.value, 0n);
  assert.equal(sum("burn"), 75n * E / 100n); assert.equal(sum("developer"), 375n * E / 1000n); assert.equal(sum("developer2"), 375n * E / 1000n);
});

test("dashboard: escrow transfers that do not match a settlement amount, or repeat one, stay unattributed", () => {
  const rows = [{ requestId: REQ, payer: ESCROW, block: 100n }];
  const settlements = [{ tx: SETTLE_TX, requestId: REQ, burn: E / 4n, wallet1: E / 8n, wallet2: E / 8n }];
  const legs = [
    { to: "burn", from: ESCROW, value: E / 4n, tx: SETTLE_TX, block: 120n },
    { to: "burn", from: ESCROW, value: E / 4n, tx: SETTLE_TX, block: 120n },
    { to: "developer", from: ESCROW, value: E, tx: SETTLE_TX, block: 120n },
    { to: "developer2", from: ESCROW, value: E / 8n, tx: "0x" + "99".repeat(32), block: 121n },
  ];
  const r = classifyLegs(legs, new Map(), rows, rules({ escrow: ESCROW, settlements }));
  assert.equal(r.attributed.length, 1);
  assert.deepEqual(r.unattributed.map((l) => l.why), ["a second leg for the same request", "not the settled amount", "an escrow transfer with no OrderSettled in its transaction"]);
});

test("accounting: every counter and the balance are read at ONE block, so a settlement between reads cannot break reconciliation", async () => {
  // Block 100: tier-3 order paid, 1.5 escrowed. Block 101: settled.
  const at = {
    100n: { totalPaid: 2n * E, totalSwarmFunded: E / 2n, totalBurned: 0n, totalWallet1: 0n, totalWallet2: 0n, totalRefunded: 0n, totalEscrowed: 3n * E / 2n, balance: 3n * E / 2n },
    101n: { totalPaid: 2n * E, totalSwarmFunded: E / 2n, totalBurned: 3n * E / 4n, totalWallet1: 3n * E / 8n, totalWallet2: 3n * E / 8n, totalRefunded: 0n, totalEscrowed: 0n, balance: 0n },
  };
  const seen = [];
  let head = 100n;
  const pc = {
    getBlockNumber: async () => head,
    readContract: async ({ functionName, blockNumber }) => {
      seen.push(blockNumber);
      head = 101n; // the chain moves on after the first read
      const b = blockNumber ?? head; // a read without a block would see "latest"
      return functionName === "balanceOf" ? at[b].balance : at[b][functionName];
    },
  };
  const a = await accounting(pc, ESCROW);
  assert.equal(a.block, 100n);
  assert.ok(seen.length === 8 && seen.every((b) => b === 100n), `reads at ${seen}`);
  assert.equal(a.reconciles, true);
  const b = await accounting(pc, ESCROW); // a fresh snapshot
  assert.equal(b.block, 101n); assert.equal(b.reconciles, true);
});

const order = (o) => ({ orderId: ORDER, payer: ESCROW, events: 14, status: "Delivered", submittedAt: 1000, deliverBy: 10_000, reportedAt: 10_000 - 120, finalizedAt: 0, lateResultHash: "0x" + "0".repeat(64), escrow: 3n * E / 2n, requestId: REQ, bodyHash: REQ, resultHash: REQ, failStatus: 0, verifiedAt: 0, artifactsHash: "0x" + "0".repeat(64), price: 2n * E, ...o });

test("checkout: an on-time, unverified delivery is 'checking', then 'expired' (verification refund), never 'no report'", () => {
  const o = order();
  assert.equal(verificationOf(o, o.deliverBy + 600), "checking");
  assert.equal(phaseOf(o, o.deliverBy + 600), "report-ready");
  assert.equal(keepPolling(o, o.deliverBy + 600), true, "keeps polling until verification has an outcome");
  const late = o.reportedAt + VERIFY_WINDOW_S + 1;
  assert.equal(phaseOf(o, late), "refund-available");
  assert.equal(verificationOf(o, late), "expired");
  assert.equal(keepPolling(o, late), false);
  assert.equal(verificationOf(order({ verifiedAt: o.reportedAt + 60 }), late), "verified");
  // A submitted order past its deadline is the missing-report case: no verification state.
  assert.equal(verificationOf(order({ status: "Submitted", reportedAt: 0 }), o.deliverBy + 1), null);
});

test("checkout: a selection already paid through the legacy Intake checkout is never offered a new escrow charge", () => {
  const none = { latest: null, canPay: true };
  assert.equal(escrowPayGate(none, { requestId: REQ }), "legacy-paid");
  assert.equal(escrowPayGate(none, undefined), "checking", "payment waits for the legacy lookup");
  assert.equal(escrowPayGate(none, "error"), "lookup-failed", "an unavailable lookup keeps payment closed");
  assert.equal(escrowPayGate(none, null), "ok");
  assert.equal(escrowPayGate(null, null), "checking");
  assert.equal(escrowPayGate({ latest: order({ status: "Submitted" }), canPay: false }, null), "escrow-paid");
  // The explicit new-order path after an eligible escrow refund is kept.
  assert.equal(escrowPayGate({ latest: order({ status: "Refunded" }), canPay: true }, { requestId: REQ }), "ok");
});

test("verifyEscrow: an Intake whose payTo is not the pinned Swarm treasury is refused", async () => {
  const consts = { ...EXPECTED };
  const pc = (payTo) => ({
    getCode: async () => "0x60",
    readContract: async ({ address, functionName, args }) => {
      if (functionName === "payTo") return payTo;
      if (functionName === "decimals") return 18;
      if (functionName === "priceFor") { const n = Number(args[0]); return n >= 10 ? 2n * E : n >= 5 ? 3n * E / 2n : E; }
      if (functionName === "splitOf") { const p = args[0], r = p - E / 2n; return [E / 2n, r / 2n, r / 4n, r - r / 2n - r / 4n]; }
      if (functionName === "minDeliveryWindowFor") { const n = Number(args[0]); return n >= 8 ? 2400n : n >= 4 ? 1500n : 900n; }
      return consts[functionName];
    },
  });
  assert.deepEqual(await verifyEscrow(pc(EXPECTED.SWARM_TREASURY), ESCROW), []);
  const bad = await verifyEscrow(pc("0x3333333333333333333333333333333333333333"), ESCROW);
  assert.equal(bad.length, 1); assert.match(bad[0], /pinned Swarm treasury/);
});
