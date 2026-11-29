/**
 * Structured report schema v3 (multi-market) and its validator. Pure; used by the site, the backend and the tests.
 * Rules enforced: probabilities of a market's outcomes sum to 1 (±0.005); each interval contains its point estimate;
 * no-vig probabilities only from prices of the SAME market at the SAME book and observation; break-even = 1/decimal;
 * EV per unit = p * decimal - 1; edge = p - noVig; a "pick" needs a price, positive EV and evidence; a market with no
 * reliable price is reported without EV and can only be "no-pick" or "probability-only". Late reports are labelled.
 */
export const REPORT_SCHEMA = "imd-picks.report/3";
export type Price = { decimal: number; book: string; observedAt: string };
export type Outcome = { id: string; label: string; p: number; interval: [number, number]; price?: Price; noVig?: number; breakEven?: number; ev?: number; edge?: number };
export type Market = {
  id: string; kind: string; label: string; line?: number; settlement: string; outcomes: Outcome[];
  mostLikely: string; bestValue: string | null; confidence: "low" | "medium" | "high"; evidenceQuality: "weak" | "moderate" | "strong";
  verdict: "pick" | "lean" | "no-pick" | "probability-only"; supporting: string[]; opposing: string[]; risks: string[];
};
export type Report = {
  schema: typeof REPORT_SCHEMA; reportId: string; modelVersion: string; createdAt: string; deliveredAt?: string;
  event: { id: string; sport: string; name: string; start: string; participants: { id: string; name: string }[] };
  markets: Market[]; sources: { url: string; fetchedAt: string; kind: string }[];
  agents: { role: string; model: string; participated: boolean; summary?: string }[];
  timing: "pre-event" | "late"; disclaimer: string;
};

export const breakEven = (decimal: number) => 1 / decimal;
export const ev = (p: number, decimal: number) => p * decimal - 1;
/** Proportional no-vig from one market's full set of prices; null unless every outcome is priced at the same book and time. */
export function noVig(prices: (Price | undefined)[]): number[] | null {
  if (prices.length < 2 || prices.some((x) => !x || !(x.decimal > 1))) return null;
  const p = prices as Price[];
  if (new Set(p.map((x) => x.book)).size !== 1 || new Set(p.map((x) => x.observedAt)).size !== 1) return null;
  const inv = p.map((x) => 1 / x.decimal), s = inv.reduce((a, b) => a + b, 0);
  return inv.map((x) => x / s);
}
/** American odds -> decimal. */
export const decimalOf = (american: number) => (american > 0 ? 1 + american / 100 : 1 + 100 / -american);

/** Fills the derived numbers of a market from its probabilities and prices (never invents a price). */
export function derive(m: Market): Market {
  const nv = noVig(m.outcomes.map((o) => o.price));
  const outcomes = m.outcomes.map((o, i) => o.price ? { ...o, breakEven: breakEven(o.price.decimal), ev: ev(o.p, o.price.decimal), noVig: nv?.[i], edge: nv ? o.p - nv[i] : undefined } : { ...o, breakEven: undefined, ev: undefined, noVig: undefined, edge: undefined });
  const mostLikely = [...outcomes].sort((a, b) => b.p - a.p)[0]?.id ?? "";
  const priced = outcomes.filter((o) => o.ev !== undefined && o.ev > 0).sort((a, b) => (b.ev ?? 0) - (a.ev ?? 0));
  return { ...m, outcomes, mostLikely, bestValue: priced[0]?.id ?? null };
}

const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
export function validate(r: Report): string[] {
  const e: string[] = [];
  if (r.schema !== REPORT_SCHEMA) e.push(`schema must be ${REPORT_SCHEMA}`);
  if (!r.event?.id || !r.event.participants?.every((p) => p.id)) e.push("event and participant ids are required");
  if (!r.modelVersion) e.push("modelVersion is required");
  if (r.deliveredAt && Date.parse(r.deliveredAt) >= Date.parse(r.event.start) && r.timing !== "late") e.push("a report delivered at or after the start must be labelled late");
  if (r.timing === "pre-event" && !r.deliveredAt) e.push("pre-event timing needs deliveredAt");
  if (!r.agents?.length || !r.agents.some((a) => a.participated)) e.push("agent participation must be recorded");
  if (!r.sources?.length) e.push("sources are required");
  // Completeness: an event report is research only with at least one analysed market (a "no-pick" verdict counts; it
  // still carries probabilities, confidence and arguments). Metadata, sources and agent labels alone are incomplete.
  if (!Array.isArray(r.markets) || r.markets.length === 0) e.push("no market analysis: at least one market with probabilities, confidence, arguments and a verdict (no-pick included) is required");
  for (const m of Array.isArray(r.markets) ? r.markets : []) {
    if (!m || typeof m !== "object") { e.push("no market analysis: a market entry is not an object"); continue; }
    if (!Array.isArray(m.outcomes) || m.outcomes.length < 2) { e.push(`${m.id}: no market analysis: a market needs at least two outcomes with probabilities`); continue; }
    if (!["pick", "lean", "no-pick", "probability-only"].includes(m.verdict)) e.push(`${m.id}: verdict must be pick, lean, no-pick or probability-only`);
    if (!["low", "medium", "high"].includes(m.confidence)) e.push(`${m.id}: confidence must be low, medium or high`);
    if (!Array.isArray(m.risks)) e.push(`${m.id}: risks must be listed (an empty list when none)`);
    const sum = m.outcomes.reduce((a, o) => a + o.p, 0);
    if (!near(sum, 1, 0.005)) e.push(`${m.id}: probabilities sum to ${sum.toFixed(4)}`);
    if (!m.settlement) e.push(`${m.id}: settlement rule missing`);
    const nv = noVig(m.outcomes.map((o) => o.price));
    m.outcomes.forEach((o, i) => {
      if (!(o.p >= 0 && o.p <= 1)) e.push(`${m.id}/${o.id}: p out of range`);
      if (!(o.interval[0] <= o.p && o.p <= o.interval[1] && o.interval[0] >= 0 && o.interval[1] <= 1)) e.push(`${m.id}/${o.id}: interval must contain p`);
      if (o.price) {
        if (o.breakEven === undefined || !near(o.breakEven, 1 / o.price.decimal)) e.push(`${m.id}/${o.id}: break-even wrong`);
        if (o.ev === undefined || !near(o.ev, o.p * o.price.decimal - 1)) e.push(`${m.id}/${o.id}: EV wrong`);
        if (o.noVig !== undefined && (!nv || !near(o.noVig, nv[i]))) e.push(`${m.id}/${o.id}: no-vig must come from the same market, book and time`);
      } else if (o.ev !== undefined || o.noVig !== undefined || o.edge !== undefined) e.push(`${m.id}/${o.id}: EV/no-vig without a price`);
    });
    const top = [...m.outcomes].sort((a, b) => b.p - a.p)[0];
    if (top && m.mostLikely !== top.id) e.push(`${m.id}: mostLikely must be the highest probability`);
    if (m.verdict === "pick") {
      const bv = m.outcomes.find((o) => o.id === m.bestValue);
      if (!bv || bv.ev === undefined || bv.ev <= 0) e.push(`${m.id}: a pick needs a priced outcome with positive EV`);
      if (m.evidenceQuality === "weak") e.push(`${m.id}: no pick on weak evidence`);
    }
    if (m.outcomes.every((o) => !o.price) && (m.verdict === "pick" || m.verdict === "lean")) e.push(`${m.id}: unpriced market can only be no-pick or probability-only`);
    if (!m.opposing?.length) e.push(`${m.id}: opposing arguments are required`);
  }
  return e;
}

/**
 * Combined probability for a multi-leg selection. Legs on DIFFERENT events are treated as independent (product).
 * Legs on the SAME event are correlated; without a joint model the combination is refused (null), never guessed.
 */
export function combined(legs: { eventId: string; p: number }[]): { p: number | null; reason: string } {
  const ids = legs.map((l) => l.eventId);
  if (new Set(ids).size !== ids.length) return { p: null, reason: "same-event legs are correlated; no joint model, not combined" };
  return { p: legs.reduce((a, l) => a * l.p, 1), reason: "independent events: product of probabilities" };
}

/** Scoring for settled binary predictions (track record and model promotion). */
export function scores(xs: { p: number; won: boolean }[]) {
  const n = xs.length;
  if (!n) return { n, brier: NaN, logLoss: NaN, accuracy: NaN, calibration: [] as { bin: string; n: number; meanP: number; hitRate: number }[] };
  const clip = (p: number) => Math.min(1 - 1e-9, Math.max(1e-9, p));
  const brier = xs.reduce((a, x) => a + (x.p - (x.won ? 1 : 0)) ** 2, 0) / n;
  const logLoss = -xs.reduce((a, x) => a + (x.won ? Math.log(clip(x.p)) : Math.log(1 - clip(x.p))), 0) / n;
  const accuracy = xs.filter((x) => (x.p >= 0.5) === x.won).length / n;
  const bins = Array.from({ length: 10 }, (_, i) => xs.filter((x) => x.p >= i / 10 && (x.p < (i + 1) / 10 || (i === 9 && x.p === 1))));
  return { n, brier, logLoss, accuracy, calibration: bins.map((b, i) => ({ bin: `${i * 10}-${i * 10 + 10}%`, n: b.length, meanP: b.length ? b.reduce((a, x) => a + x.p, 0) / b.length : NaN, hitRate: b.length ? b.filter((x) => x.won).length / b.length : NaN })).filter((b) => b.n) };
}
/** Hypothetical flat-stake ROI over settled priced picks (voids excluded and counted). */
export function roi(xs: { decimal: number; result: "win" | "loss" | "void" }[]) {
  const s = xs.filter((x) => x.result !== "void");
  const profit = s.reduce((a, x) => a + (x.result === "win" ? x.decimal - 1 : -1), 0);
  return { staked: s.length, voids: xs.length - s.length, profit, roi: s.length ? profit / s.length : NaN };
}
/** Leakage guard: a training row is usable only if its result was known strictly before the cutoff. */
export const leakFree = <T extends { recordedAt: number; knownAt?: number }>(rows: T[], cutoff: number) => rows.filter((r) => r.recordedAt < cutoff && r.knownAt !== undefined && r.knownAt < cutoff);

/**
 * A delivered v3 report file (report.json): one Report per selected event, `{ schema, reports: Report[] }`, or a
 * single Report for a one-event order. Each report is validated against the CONFIRMED delivery time (the chain's
 * reportedAt), never the time the report claims for itself: a report confirmed at or after its event's start, or after
 * the order's escrow deadline, must say timing "late" and is never pre-event.
 */
export type Bundle = { schema: typeof REPORT_SCHEMA; requestId?: string; reports: Report[] };
export function parseBundle(v: unknown): Bundle | null {
  if (!v || typeof v !== "object") return null;
  const x = v as Partial<Bundle> & Partial<Report>;
  if (x.schema !== REPORT_SCHEMA) return null;
  if (Array.isArray(x.reports)) return x as Bundle;
  if (x.event && Array.isArray(x.markets)) return { schema: REPORT_SCHEMA, reports: [x as Report] };
  return null;
}
/**
 * V9.1: the ESPN ids of the events a job body purchased, in body order ("1. [NHL] A at B | starts … | espn hockey/nhl 7").
 * The same line format jobBody() writes and eventsOf() reads. V9.2: checkout submits the body as
 * JSON.stringify({ skill, objective }), whose newlines are escaped, so the event lines are read from the parsed
 * objective; a legacy plain-text body is read as it is. Call it only on a body whose hash has already been verified.
 */
export function objectiveText(body: string): string {
  try { const j = JSON.parse(body) as { objective?: unknown }; if (j && typeof j === "object" && typeof j.objective === "string") return j.objective; } catch { /* plain text */ }
  return body;
}
export function purchasedEventIds(body: string): string[] {
  return [...objectiveText(body).matchAll(/(?:^|\n)\d+\. \[[^\]\n]+\] [^\n]+? \| starts \S+ \| espn (\S+) (\S+)/g)].map((m) => m[2]);
}
/** The ESPN id inside a report event id "<sport>:espn:<espn id>"; undefined for any other shape. */
export const espnIdOf = (eventId: unknown) => (typeof eventId === "string" ? /^[a-z0-9.-]+:espn:([^:\s]+)$/i.exec(eventId)?.[1] : undefined);
/**
 * V9.1 completeness: exactly one report per purchased event. `purchased` are the ESPN ids from the Intake request whose
 * body hash the escrow committed. Missing, duplicate and unrelated events are each an error, so a partial delivery
 * can never be attested or settled as the complete paid delivery.
 */
export function completenessErrors(reports: { event?: { id?: unknown } }[], purchased: string[] | undefined, events: number | undefined): string[] {
  const errors: string[] = [];
  if (!purchased) return ["the purchased event list (the Intake request body committed by the escrow) is not available"];
  const want = [...new Set(purchased)];
  if (want.length !== purchased.length) errors.push("the purchased request lists an event twice");
  if (events !== undefined && want.length !== events) errors.push(`the purchased request lists ${want.length} events but the order is for ${events}`);
  const seen = new Map<string, number>();
  for (const r of reports) {
    const id = espnIdOf(r?.event?.id);
    if (!id) { errors.push(`${String(r?.event?.id ?? "?")}: event id is not "<sport>:espn:<espn id>"`); continue; }
    seen.set(id, (seen.get(id) ?? 0) + 1);
    if (!want.includes(id)) errors.push(`${String(r.event!.id)}: not one of the purchased events`);
  }
  for (const [id, n] of seen) if (n > 1 && want.includes(id)) errors.push(`espn ${id}: ${n} reports for one purchased event`);
  const missing = want.filter((id) => !seen.has(id));
  if (missing.length) errors.push(`${missing.length} purchased event${missing.length > 1 ? "s have" : " has"} no report: espn ${missing.join(", ")}`);
  return errors;
}
export function validateBundle(b: Bundle, confirmedAtMs: number, opts: { deliverByMs?: number; maxEvents?: number; purchased?: string[]; requireComplete?: boolean } = {}): { errors: string[]; reports: Report[] } {
  const errors: string[] = [];
  if (!b.reports.length) errors.push("the bundle has no reports");
  if (opts.maxEvents && b.reports.length > opts.maxEvents) errors.push(`the bundle has ${b.reports.length} reports for ${opts.maxEvents} events`);
  if (opts.requireComplete) errors.push(...completenessErrors(b.reports, opts.purchased, opts.maxEvents));
  const reports = b.reports.map((r) => {
    const late = confirmedAtMs >= Date.parse(r?.event?.start ?? "") || (opts.deliverByMs !== undefined && confirmedAtMs > opts.deliverByMs);
    const fixed = { ...r, deliveredAt: new Date(confirmedAtMs).toISOString() } as Report;
    if (late && r.timing !== "late") errors.push(`${r?.event?.id ?? "?"}: confirmed at ${fixed.deliveredAt}, after the deadline or start, but not labelled late`);
    for (const e of validate(fixed)) errors.push(`${r?.event?.id ?? "?"}: ${e}`);
    return late ? { ...fixed, timing: "late" as const } : fixed;
  });
  return { errors, reports };
}
