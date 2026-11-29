// V9 tiered pricing with the V10 distribution: boundaries, exact splits, refunds and the job body's funding line. `node --test tests/` from web/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PRICE_TIERS, checkTiers, imd, nextTierIn, priceFor, refundCoverage, splitOf, tierFor } from "../src/engine/pricing.ts";

const E = 10n ** 18n;

test("pricing: boundaries 1/4/5/9/10/14 map to 1, 1, 1.5, 1.5, 2, 2 IMD", () => {
  const want = { 1: E, 4: E, 5: (3n * E) / 2n, 9: (3n * E) / 2n, 10: 2n * E, 14: 2n * E };
  for (const [n, p] of Object.entries(want)) assert.equal(priceFor(Number(n)), p, `n=${n}`);
  for (let n = 1; n <= 14; n++) assert.equal(tierFor(n).tier, n <= 4 ? 1 : n <= 9 ? 2 : 3);
});

test("pricing: 0, 15, fractions and NaN are refused (the contract reverts BadEventCount)", () => {
  for (const n of [0, 15, -1, 2.5, NaN]) assert.throws(() => priceFor(n), RangeError);
});

test("pricing V10: Swarm 0.5 for every tier; burn 0.25/0.5/0.75; each wallet 0.125/0.25/0.375; exact in wei", () => {
  assert.ok(checkTiers());
  const H = 5n * 10n ** 17n;
  const exp = [
    [E, H, 25n * 10n ** 16n, 125n * 10n ** 15n],
    [(3n * E) / 2n, H, H, 25n * 10n ** 16n],
    [2n * E, H, 75n * 10n ** 16n, 375n * 10n ** 15n],
  ];
  for (const [p, sw, bu, w] of exp) {
    const s = splitOf(p);
    assert.deepEqual([s.swarm, s.burn, s.wallet1, s.wallet2], [sw, bu, w, w]);
    assert.equal(s.swarm + s.burn + s.wallet1 + s.wallet2, p);
    assert.equal(s.escrow, s.burn + s.wallet1 + s.wallet2);
    assert.equal(s.escrow, p - H);
  }
});

test("pricing V10: splitOf refuses any amount that is not a tier price (the contract reverts NotATierPrice)", () => {
  for (const p of [0n, 1n, 5n * 10n ** 17n, E - 1n, E + 1n, 3n * E]) assert.throws(() => splitOf(p), RangeError);
});

test("pricing V10: refunds by tier (escrow price - 0.5: 0.5/1/1.5; reserve tops up 0.5; never more than paid)", () => {
  const want = [5n * 10n ** 17n, E, 15n * 10n ** 17n];
  for (const [i, t] of PRICE_TIERS.entries()) {
    const c = refundCoverage(t.price);
    assert.equal(c.escrowRefund, want[i]);
    assert.equal(c.reserveTopUp, 5n * 10n ** 17n);
    assert.equal(c.escrowRefund + c.reserveTopUp, c.fullRefund);
    assert.equal(c.fullRefund, t.price);
  }
});

test("pricing: display amounts and next-tier hints", () => {
  assert.equal(imd(E), "1"); assert.equal(imd((3n * E) / 2n), "1.5"); assert.equal(imd(1875n * 10n ** 14n), "0.1875");
  assert.deepEqual(nextTierIn(4), { more: 1, price: (3n * E) / 2n });
  assert.deepEqual(nextTierIn(7), { more: 3, price: 2n * E });
  assert.equal(nextTierIn(14), null);
});

test("pricing: tiers are contiguous and cover exactly 1..14", () => {
  const covered = PRICE_TIERS.flatMap((t) => Array.from({ length: t.max - t.min + 1 }, (_, i) => t.min + i));
  assert.deepEqual(covered, Array.from({ length: 14 }, (_, i) => i + 1));
});
