/**
 * V9 tiered pricing with the V10 distribution, mirrored exactly from ImdPicksEscrow.priceFor / splitOf
 * (contracts/src/ImdPicksEscrow.sol).
 * Framework-free and pure, so the checkout, the SDK, the indexer and the tests all use the same numbers.
 *
 *   1-4 events   -> 1.0 IMD
 *   5-9 events   -> 1.5 IMD
 *   10-14 events -> 2.0 IMD
 *   plus Ethereum gas, paid to the network (never to IMD PICKS).
 *
 * V10: every price sends exactly SWARM_SHARE (0.5 IMD, the Intake's flat price for one complete job of 1-14 events) to
 * Swarm research. The rest (0.5 / 1 / 1.5 IMD) is escrowed and, after a verified on-time report, split exactly in wei
 * 50% permanent burn, 25% developer wallet 1, 25% developer wallet 2:
 *   1 IMD   -> 0.5 / 0.25 / 0.125 / 0.125
 *   1.5 IMD -> 0.5 / 0.50 / 0.250 / 0.250
 *   2 IMD   -> 0.5 / 0.75 / 0.375 / 0.375
 * The escrow (burn + both wallets) is what a failed, late or undelivered order refunds.
 */
export const UNIT = 10n ** 18n;
export const MAX_EVENTS = 14;
/** V10: the Swarm share of every order, whatever its tier (ImdPicksEscrow.SWARM_SHARE). */
export const SWARM_SHARE = UNIT / 2n;

export type Tier = { tier: 1 | 2 | 3; min: number; max: number; price: bigint; depth: "standard" | "extended" | "deep" };
export const PRICE_TIERS: readonly Tier[] = Object.freeze([
  { tier: 1, min: 1, max: 4, price: UNIT, depth: "standard" },
  { tier: 2, min: 5, max: 9, price: (UNIT * 3n) / 2n, depth: "extended" },
  { tier: 3, min: 10, max: 14, price: UNIT * 2n, depth: "deep" },
] as Tier[]);

/** The tier of an analysis of `events` events; throws outside 1..14 (the contract reverts BadEventCount). */
export function tierFor(events: number): Tier {
  if (!Number.isInteger(events) || events < 1 || events > MAX_EVENTS) throw new RangeError(`events must be 1..${MAX_EVENTS}`);
  return PRICE_TIERS.find((t) => events >= t.min && events <= t.max)!;
}
export const priceFor = (events: number): bigint => tierFor(events).price;

export type Split = { swarm: bigint; burn: bigint; wallet1: bigint; wallet2: bigint; escrow: bigint };
/** Exact split of a tier price: identical integer arithmetic to ImdPicksEscrow.splitOf, which reverts NotATierPrice
 * for any other amount; so does this. */
export function splitOf(price: bigint): Split {
  if (!PRICE_TIERS.some((t) => t.price === price)) throw new RangeError(`not a tier price: ${price}`);
  const swarm = SWARM_SHARE, rest = price - swarm;
  const burn = rest / 2n, wallet1 = rest / 4n;
  const wallet2 = rest - burn - wallet1;
  return { swarm, burn, wallet1, wallet2, escrow: rest };
}

/** What a customer can get back for an order of this price, by outcome. Disclosed at checkout. */
export function refundCoverage(price: bigint) {
  const s = splitOf(price);
  return { escrowRefund: s.escrow, reserveTopUp: s.swarm, fullRefund: price };
}

/** Human IMD amount without trailing zeros: 1500000000000000000n -> "1.5". */
export function imd(wei: bigint): string {
  const neg = wei < 0n; const v = neg ? -wei : wei;
  const whole = v / UNIT, frac = (v % UNIT).toString().padStart(18, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
}

/** Load-time proof that every tier splits exactly and the wallets are equal; the site refuses to run otherwise. */
export function checkTiers(): boolean {
  return PRICE_TIERS.every((t) => {
    const s = splitOf(t.price);
    return s.swarm + s.burn + s.wallet1 + s.wallet2 === t.price && s.wallet1 === s.wallet2 && s.burn === s.wallet1 * 2n && s.swarm === SWARM_SHARE && s.escrow === t.price - SWARM_SHARE;
  }) && PRICE_TIERS[0].min === 1 && PRICE_TIERS[2].max === MAX_EVENTS
    && PRICE_TIERS.every((t, i) => i === 0 || t.min === PRICE_TIERS[i - 1].max + 1);
}
if (!checkTiers()) throw new Error("IMD PICKS price tiers do not split exactly");

/** The events a selection can add before the next tier, or null at the top tier. Shown next to the selection. */
export function nextTierIn(events: number): { more: number; price: bigint } | null {
  if (events < 1) return { more: 1, price: PRICE_TIERS[0].price };
  const t = tierFor(Math.min(events, MAX_EVENTS));
  const next = PRICE_TIERS[t.tier];
  return next ? { more: next.min - events, price: next.price } : null;
}

/** A flat-price (pre-V9) order escrowed 0.5 IMD; its stored price is 0. */
export const LEGACY_ESCROW = UNIT / 2n;
/** V10: what a late, failed or unverifiable order refunds from the escrow: its price minus the 0.5 IMD Swarm share
 * (0.5 / 1 / 1.5 IMD). A legacy flat-price order (stored price 0) escrowed 0.5 IMD. */
export const escrowRefundOf = (price: bigint) => (price > 0n ? splitOf(price).escrow : LEGACY_ESCROW);
