/**
 * IMD PICKS structured prediction output, schema version 2.
 *
 * Every report, whether the Swarm delivered report.json in this schema, in the older flat format, or only a
 * report.md whose summary table was recovered, is converted into one versioned shape: event and participant ids,
 * complete market outcomes, odds with sportsbook and time, break-even and no-vig probabilities, EV, edge, the
 * highest-probability and best-value labels, the verdict, arguments, risks, sources and the agent participation the
 * report itself states. Nothing is invented: a value the source does not give stays null, and the original prediction
 * is carried verbatim in `original`, so converting never rewrites what was predicted.
 */
import type { MarketCall, Report, ReportGame, Source } from "./swarm";

export const SCHEMA = "imd-picks.prediction/2.0.0";
/** Version of the research brief the site sends (orders.ts jobBody). */
export const BRIEF_VERSION = "imd-picks-brief/5.0.0";
/** Version of this converter and its calculations. */
export const CONVERTER = "imd-picks-converter/2.0.0";

export type Origin = "swarm-v2" | "swarm-json" | "recovered-summary-table";
export type Verdict = "pick" | "no-pick" | "insufficient-evidence";
export type Odds = { decimal: number | null; american: number | null; sportsbook: string | null; observedAt: string | null };
export type Outcome = {
  id: string; label: string; participantId: string | null; line: number | null;
  probability: number | null; probabilitySource: "stated" | "derived-complement" | null;
  interval: [number, number] | null; odds: Odds;
  breakEven: number | null; noVig: number | null; ev: number | null; edge: number | null; edgeBasis: "no-vig" | "break-even" | null;
  statedEv: number | null; recommended: boolean;
};
export type MarketType = "moneyline" | "1x2" | "spread" | "total" | "team-total" | "btts" | "method" | "round" | "distance" | "player" | "other";
export type Market = {
  id: string; type: MarketType; label: string; line: number | null; outcomes: Outcome[];
  /** True when every outcome of the market is listed with a probability and the probabilities sum to 1 ± 0.03. */
  complete: boolean; probabilitySum: number | null; overround: number | null;
  highestProbability: string | null; bestValue: string | null; recommended: string | null;
  settlement: { rule: string; automatic: boolean };
};
export type Participant = { id: string; name: string; role: "home" | "away" | "side-a" | "side-b" };
export type Event = {
  eventId: string; espnId: string | null; league: string | null; sport: string | null; label: string; start: string | null;
  participants: Participant[];
  likelyWinner: { participantId: string | null; name: string; probability: number | null } | null;
  markets: Market[]; verdict: Verdict;
  confidence: string | number | null; uncertainty: string | number | null; evidenceQuality: string | number | null;
  supporting: string[]; opposing: string[]; risks: string[]; sources: Source[];
  original: ReportGame;
};
export type Issue = { level: "error" | "warning"; code: string; where: string; detail: string };
export type ReportV2 = {
  schema: typeof SCHEMA; converter: string; briefVersion: string | null; modelVersion: string | null;
  origin: Origin; generatedAt: string | null; convertedAt: string;
  /** `uri` and `resultHash` are what the Swarm wrote on Ethereum; `verified` is true only when the bytes matched that hash. */
  source: { requestId: string | null; resultHash: string | null; uri: string | null; url?: string | null; verified: boolean };
  /** The verified original report text, unchanged, when the predictions were recovered from it. */
  originalReport?: { mediaType: "text/markdown"; text: string } | null;
  agents: { reported: boolean; count: number | null; roles: string[] };
  events: Event[];
  summary: {
    highestProbability: { eventId: string; label: string; selection: string; probability: number } | null;
    leastCertain: { eventId: string; label: string; selection: string; probability: number } | null;
    bestValue: { eventId: string; label: string; selection: string; ev: number } | null;
    picks: number; noPicks: number; insufficient: number;
  };
  validation: Issue[];
};

/* ---------- odds math ---------- */
const fin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const num = (v: unknown): number | null => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/^\+/, "")); return Number.isFinite(n) ? n : null; };
/** A probability given as 0.59, 59 or "59%"; null when absent or out of range. */
export const prob = (v: unknown): number | null => { const n = num(v); if (n === null) return null; const q = n > 1 ? n / 100 : n; return q >= 0 && q <= 1 ? q : null; };
export const americanToDecimal = (a: number) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
export const decimalToAmerican = (d: number) => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));
/** Decimal odds from a decimal (1.01–1000) or American (±100 and beyond) price. */
export function parseOdds(v: unknown): number | null {
  const s = String(v ?? "").trim();
  const n = num(v);
  if (n === null) return null;
  if (/^[+-]\d{3,}$/.test(s) || Math.abs(n) >= 100) return Math.abs(n) >= 100 ? americanToDecimal(n) : null;
  return n > 1 ? n : null;
}
export const breakEven = (d: number | null) => (d && d > 1 ? 1 / d : null);
/** Proportional no-vig probabilities: only for a market whose every outcome has a price. */
export function noVig(decimals: (number | null)[]): (number | null)[] {
  if (decimals.length < 2 || decimals.some((d) => !d || d <= 1)) return decimals.map(() => null);
  const imp = decimals.map((d) => 1 / d!);
  const s = imp.reduce((a, b) => a + b, 0);
  return imp.map((x) => x / s);
}
export const overround = (decimals: (number | null)[]) => (decimals.length >= 2 && decimals.every((d) => d && d > 1) ? decimals.reduce<number>((acc, d) => acc + 1 / (d as number), 0) - 1 : null);
/** Expected value per unit staked at decimal odds d with win probability p (a push is not modelled). */
export const expectedValue = (p: number | null, d: number | null) => (p !== null && d && d > 1 ? p * d - 1 : null);

/* ---------- market classification and settlement rules ---------- */
export function marketType(name: string): MarketType {
  const x = name.toLowerCase();
  if (/btts|both teams/.test(x)) return "btts";
  if (/team total/.test(x)) return "team-total";
  if (/total|over|under|o\/u/.test(x)) return "total";
  if (/spread|handicap|puck line|run line|line\b/.test(x) && !/money/.test(x)) return "spread";
  if (/1x2|match result|three.?way|full.?time result/.test(x)) return "1x2";
  if (/method|ko|tko|submission|decision/.test(x)) return "method";
  if (/distance/.test(x)) return "distance";
  if (/round/.test(x)) return "round";
  if (/money|winner|moneyline|h2h|to win|match winner/.test(x)) return "moneyline";
  if (/scorer|player|points|rebounds|assists|yards|strikeouts|hits|shots|saves|aces|double fault|touchdown|home run|three|corners/.test(x)) return "player";
  return "other";
}
const RULES: Record<MarketType, [string, boolean]> = {
  moneyline: ["Winner of the event as ESPN records it at the final. A draw or no contest voids a two-way moneyline.", true],
  "1x2": ["Result after regulation time (90 minutes plus stoppage time): home, draw or away.", true],
  spread: ["Selection's score plus the line against the opponent's score at the final; exactly level is a push (void).", true],
  total: ["Combined final score against the line: over wins above it, under below it; exactly on it is a push (void).", true],
  "team-total": ["One team's final score against the line; exactly on it is a push (void).", true],
  btts: ["Both teams score at least once in regulation time.", true],
  method: ["Official method of victory (KO/TKO, submission, decision). ESPN does not publish it reliably: settled manually.", false],
  round: ["Official round and time of the finish. Settled manually.", false],
  distance: ["Whether the bout reaches the scheduled final bell. Settled manually.", false],
  player: ["Official player statistics after the event. No licensed stats feed is connected: settled manually.", false],
  other: ["Settled manually against the official result.", false],
};
/** Number of outcomes a market of this type has when it is complete; null when it depends on the event. */
const OUTCOMES: Partial<Record<MarketType, number>> = { "1x2": 3, spread: 2, total: 2, "team-total": 2, btts: 2, distance: 2 };

export type Final = { scores: Record<string, number>; winner: string | null; draw?: boolean; noContest?: boolean; regulation?: boolean };
const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const same = (a: string, b: string) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || x.endsWith(` ${y}`) || y.endsWith(` ${x}`)); };
/** Settles one outcome by the market's rule. Anything the rule cannot decide from the final is "manual", never guessed. */
export function settleOutcome(m: Pick<Market, "type" | "line">, o: Pick<Outcome, "label" | "line">, f: Final): "won" | "lost" | "void" | "manual" {
  const names = Object.keys(f.scores);
  const scoreOf = (n: string) => { const k = names.find((x) => same(x, n)); return k === undefined ? null : f.scores[k]; };
  const other = (n: string) => { const k = names.find((x) => !same(x, n)); return k === undefined ? null : f.scores[k]; };
  const line = o.line ?? m.line;
  switch (m.type) {
    case "moneyline":
      if (f.noContest || f.draw) return "void";
      if (!f.winner) return "manual";
      return same(f.winner, o.label) ? "won" : names.length === 0 || names.some((n) => same(n, o.label)) || f.winner ? "lost" : "manual";
    case "1x2": {
      if (/^draw$|^tie$|^x$/i.test(o.label.trim())) return f.draw ? "won" : f.winner ? "lost" : "manual";
      if (f.draw) return "lost";
      return f.winner ? (same(f.winner, o.label) ? "won" : "lost") : "manual";
    }
    case "total": {
      if (line === null || names.length !== 2) return "manual";
      const t = names.reduce((s, n) => s + f.scores[n], 0);
      const over = /^o(ver)?\b/i.test(o.label.trim()), under = /^u(nder)?\b/i.test(o.label.trim());
      if (!over && !under) return "manual";
      return t === line ? "void" : (t > line) === over ? "won" : "lost";
    }
    case "spread": {
      const a = scoreOf(o.label.replace(/\s*[+-]\d+(\.\d+)?\s*$/, "")), b = other(o.label.replace(/\s*[+-]\d+(\.\d+)?\s*$/, ""));
      const l = line ?? num(/([+-]\d+(?:\.\d+)?)\s*$/.exec(o.label)?.[1]);
      if (a === null || b === null || l === null) return "manual";
      const d = a + l - b;
      return d === 0 ? "void" : d > 0 ? "won" : "lost";
    }
    case "btts": {
      if (names.length !== 2) return "manual";
      const both = names.every((n) => f.scores[n] > 0);
      const yes = /^y(es)?$/i.test(o.label.trim()), no = /^no?$/i.test(o.label.trim());
      return yes ? (both ? "won" : "lost") : no ? (both ? "lost" : "won") : "manual";
    }
    default: return "manual";
  }
}

/* ---------- building and labelling markets ---------- */
const slug = (x: string) => norm(x).replace(/ /g, "-").slice(0, 60) || "x";
/** Fills break-even, no-vig, EV, edge, completeness and the labels from the outcomes' own probabilities and prices. */
export function finishMarket(m: Omit<Market, "complete" | "probabilitySum" | "overround" | "highestProbability" | "bestValue" | "recommended" | "settlement">): Market {
  const outs = m.outcomes.map((o) => ({ ...o }));
  const expected = OUTCOMES[m.type] ?? (m.type === "moneyline" ? 2 : null);
  // A strictly two-outcome market with one stated probability: the other is its complement, labelled as derived.
  if (expected === 2 && outs.length === 2 && outs.filter((o) => o.probability !== null).length === 1 && m.type !== "moneyline") {
    const known = outs.find((o) => o.probability !== null)!;
    const miss = outs.find((o) => o.probability === null)!;
    miss.probability = 1 - known.probability!; miss.probabilitySource = "derived-complement";
  }
  // No-vig and overround need one bookmaker's quote for every mutually exclusive outcome: the market's full outcome
  // count, all priced, by the same sportsbook in the same quote snapshot. Otherwise they stay unavailable and the edge
  // falls back to the outcome's own break-even (edgeBasis "break-even").
  const oneQuote = expected !== null && outs.length === expected && outs.every((o) => o.odds.decimal !== null && o.odds.decimal > 1)
    && !!outs[0]?.odds.sportsbook && !!outs[0]?.odds.observedAt && !outs[0].odds.observedAt.includes("/")
    && outs.every((o) => o.odds.sportsbook === outs[0].odds.sportsbook && o.odds.observedAt === outs[0].odds.observedAt);
  const nv = oneQuote ? noVig(outs.map((o) => o.odds.decimal)) : outs.map(() => null);
  outs.forEach((o, i) => {
    o.breakEven = breakEven(o.odds.decimal);
    o.noVig = nv[i];
    o.ev = expectedValue(o.probability, o.odds.decimal);
    o.edgeBasis = o.probability === null ? null : o.noVig !== null ? "no-vig" : o.breakEven !== null ? "break-even" : null;
    o.edge = o.edgeBasis === "no-vig" ? o.probability! - o.noVig! : o.edgeBasis === "break-even" ? o.probability! - o.breakEven! : null;
  });
  const withP = outs.filter((o) => o.probability !== null);
  const sum = withP.length ? withP.reduce((s, o) => s + o.probability!, 0) : null;
  const complete = withP.length === outs.length && outs.length >= 2 && (expected === null || outs.length === expected) && sum !== null && Math.abs(sum - 1) <= 0.03;
  // The highest-probability label needs every outcome's probability: on an incomplete market it is withheld.
  const top = complete ? [...withP].sort((a, b) => b.probability! - a.probability!) : [];
  const highestProbability = top.length && top[0].probability! > (top[1]?.probability ?? -1) ? top[0].id : null;
  const val = outs.filter((o) => o.ev !== null && o.ev > 0).sort((a, b) => b.ev! - a.ev!)[0];
  const rec = outs.find((o) => o.recommended);
  const [rule, automatic] = RULES[m.type];
  return { ...m, outcomes: outs, complete, probabilitySum: sum, overround: oneQuote ? overround(outs.map((o) => o.odds.decimal)) : null, highestProbability, bestValue: val?.id ?? null, recommended: rec?.id ?? null, settlement: { rule, automatic } };
}
const outcome = (marketId: string, label: string, p: Omit<Partial<Outcome>, "odds"> & { odds?: Partial<Odds> }): Outcome => {
  const d = p.odds?.decimal ?? null;
  return {
    id: `${marketId}:${slug(label)}${p.line !== undefined && p.line !== null ? `:${p.line}` : ""}`, label, participantId: p.participantId ?? null, line: p.line ?? null,
    probability: p.probability ?? null, probabilitySource: p.probability !== null && p.probability !== undefined ? "stated" : null, interval: p.interval ?? null,
    odds: { decimal: d, american: p.odds?.american ?? (d ? decimalToAmerican(d) : null), sportsbook: p.odds?.sportsbook ?? null, observedAt: p.odds?.observedAt ?? null },
    breakEven: null, noVig: null, ev: null, edge: null, edgeBasis: null, statedEv: p.statedEv ?? null, recommended: !!p.recommended,
  };
};

/* ---------- legacy conversion ---------- */
type Sent = { espnId?: string; path?: string; league?: string; label: string; start: string };
export function participantsOf(label: string, eventId: string): Participant[] {
  const at = /\s+(?:at|@)\s+/i.test(label);
  const parts = label.split(/\s+(?:vs\.?|v\.?|at|@)\s+/i).map((x) => x.trim()).filter(Boolean);
  if (parts.length !== 2) return [];
  // "A at B": B is at home. "A vs B": no home side is implied.
  return parts.map((name, i) => ({ id: `${eventId}#${slug(name)}`, name, role: at ? (i === 0 ? "away" : "home") : i === 0 ? "side-a" : "side-b" }));
}
const pidOf = (ps: Participant[], name?: string | null) => (name ? ps.find((p) => same(p.name, name))?.id ?? null : null);
const sportOf = (path?: string | null, league?: string | null) => {
  const x = `${path ?? ""} ${league ?? ""}`.toLowerCase();
  return /mma|ufc/.test(x) ? "ufc" : /hockey|nhl/.test(x) ? "nhl" : /basketball|nba/.test(x) ? "nba" : /football\/nfl|\bnfl\b/.test(x) ? "nfl" : /baseball|mlb/.test(x) ? "mlb" : /tennis|atp|wta/.test(x) ? "tennis" : /soccer|football|premier|liga|serie|bundesliga|ligue|champions|mls/.test(x) ? "football" : null;
};
const verdictOf = (g: ReportGame): Verdict => (g.verdict === "insufficient-evidence" ? "insufficient-evidence" : g.verdict === "no-pick" || !g.pick ? "no-pick" : "pick");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") as string[] : typeof v === "string" && v ? [v] : []);

export function eventFromLegacy(g: ReportGame, sent?: Sent, at?: string): Event {
  const espnId = g.espnId ?? sent?.espnId ?? null;
  const path = sent?.path ?? null;
  const label = g.label ?? sent?.label ?? "";
  const eventId = espnId ? `espn:${path ?? g.league ?? "event"}:${espnId}` : `label:${slug(label)}@${(g.start ?? sent?.start ?? "").slice(0, 10)}`;
  const ps = participantsOf(label, eventId);
  const groups = new Map<string, MarketCall[]>();
  for (const m of g.markets ?? []) {
    if (!m || typeof m !== "object") continue;
    const name = String(m.market ?? (g.pick?.market ?? "Market"));
    const key = `${marketType(name)}|${name.toLowerCase().replace(/\s+/g, " ").trim()}|${marketType(name) === "total" || marketType(name) === "spread" ? Math.abs(num(m.line) ?? 0) : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const markets: Market[] = [];
  for (const [key, calls] of groups) {
    const name = String(calls[0].market ?? "Market");
    const type = marketType(name);
    const line = type === "total" ? num(calls[0].line) : null;
    const id = `${eventId}/${slug(key)}`;
    const outs = calls.map((c) => outcome(id, String(c.selection ?? "n/a"), {
      participantId: pidOf(ps, c.selection), line: type === "spread" || type === "player" || type === "team-total" ? num(c.line) : type === "total" ? num(c.line) : null,
      probability: prob(c.probability), odds: { decimal: parseOdds(c.odds) ?? (prob(c.bookmakerProbability) ? 1 / prob(c.bookmakerProbability)! : null), sportsbook: c.sportsbook ?? null, observedAt: c.observedAt ?? at ?? null },
      statedEv: num(c.value), recommended: !!c.recommended,
    }));
    // Every participant of a two-sided winner market is listed, even the side the source gave no price for.
    if (type === "moneyline" && ps.length === 2) for (const p of ps) if (!outs.some((o) => same(o.label, p.name))) outs.push(outcome(id, p.name, { participantId: p.id, probability: null }));
    markets.push(finishMarket({ id, type, label: name, line, outcomes: outs }));
  }
  if (!markets.some((m) => m.type === "moneyline") && g.likelyWinner && ps.length === 2) {
    const id = `${eventId}/moneyline`;
    const wp = prob(g.winnerProbability);
    markets.unshift(finishMarket({ id, type: "moneyline", label: "Moneyline", line: null, outcomes: ps.map((p) => outcome(id, p.name, { participantId: p.id, probability: same(p.name, g.likelyWinner!) ? wp : null })) }));
  }
  const src = (g.sources ?? []).map((s) => (typeof s === "string" ? { url: s } : s));
  return {
    eventId, espnId, league: g.league ?? sent?.league ?? null, sport: sportOf(path, g.league ?? sent?.league), label, start: g.start ?? sent?.start ?? null, participants: ps,
    likelyWinner: g.likelyWinner ? { participantId: pidOf(ps, g.likelyWinner), name: g.likelyWinner, probability: prob(g.winnerProbability) } : null,
    markets, verdict: verdictOf(g),
    confidence: g.confidence ?? null, uncertainty: g.uncertainty ?? null, evidenceQuality: g.dataQuality ?? null,
    supporting: list(g.supporting), opposing: list(g.opposing), risks: [...list(g.risks), ...(g.upsetRisk !== undefined ? [`Upset risk: ${g.upsetRisk}`] : [])], sources: src,
    original: JSON.parse(JSON.stringify(g)) as ReportGame,
  };
}

/** The best outcome of an event for the summary: the top of its first complete winner-type market. */
const topOf = (e: Event) => {
  const m = e.markets.find((x) => (x.type === "moneyline" || x.type === "1x2") && x.complete && x.highestProbability);
  const o = m?.outcomes.find((x) => x.id === m.highestProbability);
  return o && o.probability !== null ? { eventId: e.eventId, label: e.label, selection: o.label, probability: o.probability } : null;
};
export function summarize(events: Event[]): ReportV2["summary"] {
  const tops = events.map(topOf).filter((x): x is NonNullable<typeof x> => !!x);
  const sorted = [...tops].sort((a, b) => b.probability - a.probability);
  const vals = events.flatMap((e) => e.markets.flatMap((m) => m.outcomes.filter((o) => o.id === m.bestValue && o.ev !== null).map((o) => ({ eventId: e.eventId, label: e.label, selection: o.label, ev: o.ev! }))));
  return {
    highestProbability: sorted[0] ?? null, leastCertain: sorted.length > 1 ? sorted[sorted.length - 1] : null,
    bestValue: vals.sort((a, b) => b.ev - a.ev)[0] ?? null,
    picks: events.filter((e) => e.verdict === "pick").length, noPicks: events.filter((e) => e.verdict === "no-pick").length, insufficient: events.filter((e) => e.verdict === "insufficient-evidence").length,
  };
}

/** Checks the calculations and labels of a converted report. Errors mean a stated figure cannot be right. */
export function validate(r: Pick<ReportV2, "events">): Issue[] {
  const out: Issue[] = [];
  for (const e of r.events) {
    for (const m of e.markets) {
      const where = `${e.label} · ${m.label}`;
      for (const o of m.outcomes) {
        if (o.probability !== null && (o.probability < 0 || o.probability > 1)) out.push({ level: "error", code: "probability-range", where, detail: `${o.label}: ${o.probability}` });
        if (o.odds.decimal !== null && o.odds.decimal <= 1) out.push({ level: "error", code: "odds-range", where, detail: `${o.label}: ${o.odds.decimal}` });
        if (o.interval && o.probability !== null && (o.interval[0] > o.probability || o.interval[1] < o.probability)) out.push({ level: "error", code: "interval", where, detail: `${o.label}: ${o.probability} outside ${o.interval.join("–")}` });
        if (o.statedEv !== null && o.ev !== null && Math.abs(o.statedEv - o.ev) > 0.015) out.push({ level: "warning", code: "ev-mismatch", where, detail: `${o.label}: stated ${(o.statedEv * 100).toFixed(1)}%, recomputed ${(o.ev * 100).toFixed(1)}%` });
        if (o.recommended && o.ev !== null && o.ev <= 0) out.push({ level: "warning", code: "recommended-without-value", where, detail: `${o.label}: EV ${(o.ev * 100).toFixed(1)}%` });
      }
      if (m.probabilitySum !== null && m.outcomes.every((o) => o.probability !== null) && m.outcomes.length >= 2 && Math.abs(m.probabilitySum - 1) > 0.03 && m.type !== "player" && m.type !== "other")
        out.push({ level: "error", code: "probability-sum", where, detail: `outcomes sum to ${(m.probabilitySum * 100).toFixed(1)}%` });
      if (!m.complete) out.push({ level: "warning", code: "incomplete-market", where, detail: "not every outcome has a probability, so no highest-probability label is given" });
    }
    if (e.verdict === "pick" && !e.markets.some((m) => m.recommended)) out.push({ level: "warning", code: "pick-without-market", where: e.label, detail: "the pick is not among the listed market outcomes" });
    const top = topOf(e);
    if (e.likelyWinner?.probability != null && top && !same(top.selection, e.likelyWinner.name)) out.push({ level: "error", code: "likely-winner", where: e.label, detail: `${e.likelyWinner.name} is named most probable but ${top.selection} has the higher probability` });
  }
  return out;
}

/** Converts any report into schema version 2. A report already in version 2 is re-derived from its own outcomes. */
export function toV2(r: Report | ReportV2, ctx: { origin?: Origin; requestId?: string; resultHash?: string; uri?: string; url?: string; verified: boolean; events: Sent[]; observedAt?: string; now?: string; originalText?: string }): ReportV2 {
  // "verified" needs the hash it was verified against: without an on-chain result hash nothing is claimed.
  const verified = ctx.verified && !!ctx.resultHash;
  const src = { requestId: ctx.requestId ?? null, resultHash: ctx.resultHash ?? null, uri: ctx.uri ?? null, url: ctx.url ?? null, verified };
  const originalReport = ctx.originalText ? { mediaType: "text/markdown" as const, text: ctx.originalText } : null;
  const now = ctx.now ?? new Date().toISOString();
  if ((r as ReportV2).schema?.startsWith("imd-picks.prediction/2")) {
    const v = r as ReportV2;
    const events = v.events.map((e) => ({ ...e, markets: e.markets.map((m) => finishMarket({ id: m.id, type: m.type ?? marketType(m.label), label: m.label, line: m.line ?? null, outcomes: m.outcomes.map((o) => ({ ...outcome(m.id, o.label, { ...o, probability: prob(o.probability), interval: Array.isArray(o.interval) && o.interval.length === 2 ? [prob(o.interval[0]) ?? 0, prob(o.interval[1]) ?? 1] : null, odds: { ...o.odds, decimal: parseOdds(o.odds?.decimal ?? o.odds?.american) } }), id: o.id ?? outcome(m.id, o.label, {}).id })) })) }));
    const out = { ...v, converter: CONVERTER, convertedAt: now, origin: "swarm-v2" as const, source: src, originalReport, events };
    return { ...out, summary: summarize(events), validation: validate(out) };
  }
  const legacy = r as Report;
  const games = legacy.games ?? [];
  const find = (g: ReportGame) => ctx.events.find((e) => (g.espnId && e.espnId === g.espnId) || (!!g.label && same(e.label, g.label)));
  const events = games.map((g) => eventFromLegacy(g, find(g), ctx.observedAt));
  const base = {
    schema: SCHEMA, converter: CONVERTER, briefVersion: null, modelVersion: null, origin: ctx.origin ?? "swarm-json", generatedAt: legacy.generatedAt ?? null, convertedAt: now,
    source: src, originalReport,
    agents: fin(legacy.agents?.count) ? { reported: true, count: legacy.agents!.count!, roles: legacy.agents?.roles ?? [] } : { reported: false, count: null, roles: [] },
    events,
  } satisfies Omit<ReportV2, "summary" | "validation">;
  return { ...base, summary: summarize(events), validation: validate(base) };
}

/** Flattens a version-2 report delivered by the Swarm into the older shape the Track Record and cards read. */
export function legacyFromV2(v: ReportV2): Report {
  return {
    generatedAt: v.generatedAt ?? undefined, agents: v.agents?.reported ? { count: v.agents.count ?? undefined, roles: v.agents.roles } : undefined,
    games: (v.events ?? []).map((e) => {
      const rec = e.markets?.flatMap((m) => m.outcomes.filter((o) => o.id === m.recommended || o.recommended).map((o) => ({ m, o })))[0];
      return {
        espnId: e.espnId ?? undefined, league: e.league ?? undefined, label: e.label, start: e.start ?? undefined, verdict: e.verdict,
        likelyWinner: e.likelyWinner?.name, winnerProbability: e.likelyWinner?.probability ?? undefined,
        // The structured market type, participant and line travel with the pick, so settlement uses the market's own rule.
        pick: rec ? { market: rec.m.label, selection: rec.o.label, side: e.participants?.find((p) => p.id === rec.o.participantId)?.role.replace(/^side-.*/, "") || null, type: rec.m.type ?? marketType(rec.m.label), line: rec.o.line ?? rec.m.line ?? undefined, participantId: rec.o.participantId ?? undefined } : null,
        probability: rec?.o.probability ?? undefined, bookmakerProbability: rec?.o.breakEven ?? (rec?.o.odds?.decimal ? 1 / rec.o.odds.decimal : undefined), edge: rec?.o.edge ?? undefined,
        confidence: e.confidence ?? undefined, uncertainty: e.uncertainty ?? undefined, dataQuality: e.evidenceQuality ?? undefined,
        supporting: e.supporting, opposing: e.opposing, upsetRisk: e.risks?.join("; ") || undefined, sources: e.sources,
        markets: (e.markets ?? []).flatMap((m) => m.outcomes.map((o) => ({ market: m.label, type: m.type, selection: o.label, line: o.line ?? m.line ?? undefined, odds: o.odds?.decimal ?? undefined, probability: o.probability ?? undefined, bookmakerProbability: o.breakEven ?? undefined, value: o.ev ?? o.statedEv ?? undefined, confidence: e.confidence ?? undefined, recommended: o.id === m.recommended || o.recommended }))),
      };
    }),
  };
}
