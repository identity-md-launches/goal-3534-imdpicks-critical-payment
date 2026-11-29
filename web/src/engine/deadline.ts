/**
 * Dynamic research deadlines (V8). Replaces the fixed three-hour cutoff.
 *
 * An event can be included in an order only while `start - now >= leadMs(n)`, where n is the number of events in
 * the order. The lead time is derived from MEASURED Swarm delivery latency (Intake request -> Intake completion,
 * recorded per order by the indexer, `server/indexer.ts` -> /latency), the current queue and the event count:
 *
 *   estimate = p95(latency of the order's size tier) + queue * median(latency) / PARALLEL + REFRESH + SAFETY
 *
 * Initial targets: 1-3 events 20 min, 4-7 events 30 min, 8-14 events 45 min before start. A target is used ONLY when
 * it is validated: at least MIN_SAMPLES measured deliveries in the tier within the window, and the estimate fits
 * inside the target. Otherwise the lead is the larger of the estimate and the conservative unvalidated fallback.
 * Nothing here is a guess presented as a measurement: `basis` says which rule produced the number.
 *
 * Pure functions, no DOM: used by the site, the checkout recheck, the SDK (deliverBy) and the tests.
 */
export type LatencySample = { events: number; seconds: number; at: number /* unix ms of completion */ };
/**
 * `samples` are VERIFIED report deliveries only (report retrieved, hashes and schema verified, on time); failures,
 * refusals, timeouts and late reports are counted separately in `failures` and can never validate a target.
 * `measuredAt` is the feed's own timestamp (the indexer's last good pass); a feed older than FEED_STALE_MS, or one
 * without a timestamp, is treated as no measurement at all.
 */
export type LatencyStats = { samples: LatencySample[]; failures?: { events: number; at: number; kind: string }[]; queue?: number; measuredAt?: number; source?: string };
export type Tier = { maxEvents: number; targetMin: number; fallbackMin: number };

export const TIERS: readonly Tier[] = [
  { maxEvents: 3, targetMin: 20, fallbackMin: 60 },
  { maxEvents: 7, targetMin: 30, fallbackMin: 75 },
  { maxEvents: 14, targetMin: 45, fallbackMin: 90 },
];
export const MIN_SAMPLES = 20; // deliveries per tier before a target can be validated
export const WINDOW_MS = 30 * 864e5; // only the last 30 days of measurements count
export const REFRESH_MIN = 5; // final refresh of lineups, injuries, goalies and odds before the Swarm finalizes
export const SAFETY_MIN = 5;
export const FEED_STALE_MS = 10 * 60_000; // a latency/queue feed older than this reverts to the unvalidated window
export const MAX_FAILURE_SHARE = 0.1; // a tier whose recent attempts fail more often than this is not validated
export const PARALLEL = 4; // Swarm jobs assumed to run concurrently when converting queue depth to wait time
export const DELIVERY_MARGIN_MS = 2 * 60_000; // the report must land this long before the earliest start
export const MIN_DELIVERY_WINDOW_S = 600; // ImdPicksEscrow.MIN_DELIVERY_WINDOW
export const MAX_DELIVERY_WINDOW_S = 3 * 86400; // ImdPicksEscrow.MAX_DELIVERY_WINDOW
/** Slack under the 3-day cap: the escrow measures it from the block timestamp, which trails the browser clock (finding 08afe707). */
export const MAX_WINDOW_SLACK_S = 600;
/** Deployed ImdPicksEscrow.minDeliveryWindowFor: 15 / 25 / 40 minutes for 1-3 / 4-7 / 8-14 events. */
export const minWindowS = (events: number) => (events >= 8 ? 2400 : events >= 4 ? 1500 : 900);
/** Time allowed for signing and block inclusion between computing deliverBy and the payment being mined. */
export const INCLUSION_SLACK_S = 180;

export const tierOf = (n: number): Tier => TIERS.find((t) => n <= t.maxEvents) ?? TIERS[TIERS.length - 1];

export const quantile = (xs: number[], q: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};

export type Lead = {
  events: number; leadMin: number; targetMin: number; validated: boolean;
  basis: "validated-target" | "measured-estimate" | "unvalidated-fallback";
  samples: number; p95Min: number | null; queue: number; estimateMin: number | null; estimatedDeliveryMin: number;
};

/** Lead time for an order of `n` events. */
export function leadFor(n: number, feed: LatencyStats | null | undefined, now = Date.now()): Lead {
  const stats = feed && typeof feed.measuredAt === "number" && now - feed.measuredAt <= FEED_STALE_MS ? feed : null;
  const tier = tierOf(Math.max(1, n));
  const lo = TIERS.indexOf(tier) === 0 ? 1 : TIERS[TIERS.indexOf(tier) - 1].maxEvents + 1;
  const recent = (stats?.samples ?? []).filter((s) => now - s.at <= WINDOW_MS && s.seconds > 0 && s.events >= lo && s.events <= tier.maxEvents);
  const all = (stats?.samples ?? []).filter((s) => now - s.at <= WINDOW_MS && s.seconds > 0);
  const queue = Math.max(0, stats?.queue ?? 0);
  const p95 = recent.length ? quantile(recent.map((s) => s.seconds), 0.95) / 60 : null;
  const med = all.length ? quantile(all.map((s) => s.seconds), 0.5) / 60 : null;
  const estimate = p95 === null ? null : p95 + (queue * (med ?? p95)) / PARALLEL + REFRESH_MIN + SAFETY_MIN;
  const base = { events: n, targetMin: tier.targetMin, samples: recent.length, p95Min: p95 === null ? null : round1(p95), queue, estimateMin: estimate === null ? null : round1(estimate) };
  const failed = (stats?.failures ?? []).filter((f) => now - f.at <= WINDOW_MS && f.events >= lo && f.events <= tier.maxEvents).length;
  const reliable = failed / Math.max(1, failed + recent.length) <= MAX_FAILURE_SHARE;
  if (estimate !== null && recent.length >= MIN_SAMPLES && reliable) {
    if (estimate <= tier.targetMin) return { ...base, leadMin: tier.targetMin, validated: true, basis: "validated-target", estimatedDeliveryMin: Math.ceil(estimate - SAFETY_MIN) };
    return { ...base, leadMin: Math.ceil(estimate), validated: false, basis: "measured-estimate", estimatedDeliveryMin: Math.ceil(estimate - SAFETY_MIN) };
  }
  const lead = Math.max(tier.fallbackMin, estimate === null ? 0 : Math.ceil(estimate));
  return { ...base, leadMin: lead, validated: false, basis: "unvalidated-fallback", estimatedDeliveryMin: Math.ceil(estimate === null ? lead - SAFETY_MIN - DELIVERY_MARGIN_MS / 60_000 : estimate - SAFETY_MIN) };
}
const round1 = (x: number) => Math.round(x * 10) / 10;

/** When research closes for an event if it were part of an order of `n` events. */
export const closesAtMs = (startIso: string, n: number, stats?: LatencyStats | null, now = Date.now()) =>
  new Date(startIso).getTime() - leadFor(n, stats, now).leadMin * 60_000;

export type Eligibility<T> = { eligible: T[]; excluded: { event: T; reason: "deadline-passed" | "started" | "removed" }[]; lead: Lead };
/**
 * Recheck immediately before charging: drops every event whose research window has closed for the order's size.
 * Removing events can only shorten the lead, so the loop converges; a dropped event never comes back in the same pass.
 */
export function recheck<T extends { start: string }>(events: T[], stats?: LatencyStats | null, now = Date.now()): Eligibility<T> {
  let keep = events.slice(0, 14);
  const excluded: Eligibility<T>["excluded"] = events.slice(14).map((event) => ({ event, reason: "deadline-passed" as const }));
  for (;;) {
    const lead = leadFor(Math.max(1, keep.length), stats, now);
    const out = keep.filter((e) => new Date(e.start).getTime() - now < lead.leadMin * 60_000);
    if (!out.length) return { eligible: keep, excluded, lead };
    for (const e of out) excluded.push({ event: e, reason: new Date(e.start).getTime() <= now ? "started" : "deadline-passed" });
    keep = keep.filter((e) => !out.includes(e));
    if (!keep.length) return { eligible: [], excluded, lead };
  }
}

/**
 * V9.1 pre-payment recheck against a freshly loaded schedule. Pure, so the decision is testable without a browser.
 * `feed` must be a schedule loaded AFTER the customer pressed pay (null when that load failed outright). The order may
 * proceed only when every selected league answered in that load and every selected event is still listed there as
 * scheduled; a league that did not answer makes the whole check "unavailable" (review and retry, nothing is charged),
 * and an event missing from a league that did answer is excluded as "removed" (cancelled, postponed or started).
 * Start times and odds come from the fresh feed only, never from the browser's saved copy, and the deadline and tier
 * are recomputed from what is left.
 */
export type PayFeed<T> = { events: T[]; failed: string[] };
export type PayCheck<T> = Eligibility<T> & { status: "ok" | "unavailable"; unavailable: string[]; removed: T[]; moved: T[]; changed: boolean };
export function recheckAgainstFeed<T extends { key: string; start: string; league: { name: string }; odds?: unknown }>(sel: T[], feed: PayFeed<T> | null, stats?: LatencyStats | null, now = Date.now()): PayCheck<T> {
  const leagues = [...new Set(sel.map((g) => g.league.name))];
  const unavailable = feed ? leagues.filter((l) => feed.failed.includes(l)) : leagues;
  if (!feed || unavailable.length) return { status: "unavailable", unavailable, eligible: [], excluded: [], removed: [], moved: [], changed: true, lead: leadFor(Math.max(1, sel.length), stats, now) };
  const removed: T[] = [], fresh: T[] = [], moved: T[] = [];
  for (const g of sel) {
    const cur = feed.events.find((x) => x.key === g.key);
    if (!cur) { removed.push(g); continue; }
    fresh.push(cur);
    if (cur.start !== g.start || JSON.stringify(cur.odds ?? null) !== JSON.stringify(g.odds ?? null)) moved.push(cur);
  }
  const r = recheck(fresh, stats, now);
  const excluded = [...removed.map((event) => ({ event, reason: "removed" as const })), ...r.excluded];
  const changed = r.eligible.length !== sel.length || moved.length > 0;
  return { ...r, excluded, status: "ok", unavailable: [], removed, moved, changed };
}

/** The escrow's per-order deadline: before the earliest start, inside the contract's bounds. Null when not payable. */
export function deliverByFor(events: { start: string }[], nowMs = Date.now()): number | null {
  if (!events.length) return null;
  const earliest = Math.min(...events.map((e) => new Date(e.start).getTime()));
  const nowS = Math.floor(nowMs / 1000);
  const by = Math.min(Math.floor((earliest - DELIVERY_MARGIN_MS) / 1000), nowS + MAX_DELIVERY_WINDOW_S - MAX_WINDOW_SLACK_S);
  // The deployed escrow reverts BadDeadline (charging nothing) below its per-size floor; the site never offers that.
  return by >= nowS + Math.max(MIN_DELIVERY_WINDOW_S, minWindowS(events.length) + INCLUSION_SLACK_S) ? by : null;
}

/** Whether a report delivered at `deliveredMs` may be labelled pre-event for an event starting at `startIso`. */
export const isPreEvent = (deliveredMs: number, startIso: string) => deliveredMs < new Date(startIso).getTime();

/** "1 h 05 min" / "12 min" / "45 s" countdown text (numbers only; units are localized by the caller's t()). */
export function countdownParts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
