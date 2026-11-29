/**
 * Persistent prediction snapshots and a chronological out-of-sample evaluation.
 *
 * Every verified pick that was recorded on Ethereum before its event started is stored once, with the features the
 * report gave at prediction time (sport, market, stated probability, bookmaker probability, recorded price, confidence,
 * data quality) and, once ESPN posts the final, its result. A stored prediction is never rewritten: a later read of the
 * same pick can only add the result it did not have yet.
 *
 * The evaluation splits the snapshots by time at a cutoff that is frozen the first time there is enough data, together
 * with the recalibration fitted on the snapshots before it. Training uses only picks recorded before the cutoff whose
 * final result was available strictly before it: the feed's own final timestamp (`finalAt`) when it gives one, else
 * the first time this site observed the final (`observedAt`). A pick without either is never trained on, and an event
 * that started long ago but finalised late (postponed, delayed) is excluded until its final is known. Every pick
 * recorded after the cutoff is the holdout, scored with the frozen parameters.
 *
 * Promotion: a candidate version (the recalibration) is compared on the same priced holdout picks with the active
 * version (the stated probabilities, or an earlier selected version) and with the bookmaker's implied probability,
 * by Brier score and log loss. It is selected only when it beats both on both scores; the selection is stored with
 * its version, date and reason, and never edited. Nothing here changes a probability the Swarm stated.
 */
export type Snapshot = {
  id: string; recordedAt: number; start: number; sport: string; market: string;
  p: number; book?: number; odds?: number; confidence?: string | number; dataQuality?: string | number;
  result?: "won" | "lost";
  /** When this site first saw the final result. */
  observedAt?: number;
  /** When the feed itself says the result became final, if it says so. Trusted over observedAt. */
  finalAt?: number;
};
/** The rule used to choose training rows; stored with the freeze so a freeze made under an older rule is recomputed. */
export const TRAIN_RULE = "final-known-before-cutoff";
export type Frozen = { cutoff: number; frozenAt: number; a: number; b: number; trainN: number; trainFrom: number; trainTo: number; rule?: string };
export type SportRow = { sport: string; n: number; meanP: number; hitRate: number; brierRaw: number; brierCal: number };
export type Backtest =
  | { ok: false; reason: string; snapshots: number; settled: number; need: { train: number; holdout: number } }
  | { ok: true; frozen: Frozen; holdout: { n: number; from: number; to: number }; coverage: { settled: number; used: number; pending: number };
      brierRaw: number; brierCal: number; logLossRaw: number; logLossCal: number; accuracy: number; bySport: SportRow[];
      /** The bookmaker's implied probability on the same holdout picks that recorded one: the baseline to beat. */
      book: { n: number; brierSwarm: number; brierBook: number; logLossSwarm: number; logLossBook: number } | null;
      /** Promotion gate: candidate vs active version vs bookmaker on the same priced holdout picks. */
      promotion: Promotion;
      /** The version in use: the last selection, or null when the stated probabilities have never been replaced. */
      active: Selection | null };
export type Scores = { brier: number; logLoss: number };
export type Promotion = {
  candidate: string; incumbent: string;
  /** True when the candidate beat the active version and the bookmaker on both scores. A pass is a candidate result; `active` says what is in use. */
  promote: boolean; reason: string;
  gate: { n: number; candidate: Scores; incumbent: Scores; book: Scores } | null;
};
/** A version selected by the promotion gate. Appended, never edited. */
export type Selection = { version: string; at: number; reason: string; a: number; b: number; cutoff: number; holdout: number };
/** One evaluation in the auditable learning history. Appended, never edited. */
export type LearningEntry = { at: number; holdout: number; cutoff: number; brierRaw: number; brierCal: number; logLossRaw: number; logLossCal: number; brierBook: number | null; promote: boolean; reason: string; gateN?: number; selected?: string | null };

const SNAP = "imd-picks:snapshots:v1";
/** v2: freezes made under the earlier start + 24 h rule (v1) are ignored and recomputed under TRAIN_RULE. */
const FROZEN = "imd-picks:backtest:v2";
const SELECTED = "imd-picks:model-selection:v1";
export const MIN_TRAIN = 20;
export const MIN_HOLDOUT = 10;
/** When a pick's final result became available: the feed's final timestamp, else the first observation of it. */
export const knownAt = (s: Snapshot): number | undefined => (s.result ? s.finalAt ?? s.observedAt : undefined);

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };

export const loadSnapshots = (): Snapshot[] => read<Snapshot[]>(SNAP, []);
/**
 * Adds new snapshots and results. A snapshot already stored keeps its prediction fields as first recorded; only a
 * missing result (and when it was observed) is filled in.
 */
export function mergeSnapshots(incoming: Snapshot[], now = Date.now(), stored = loadSnapshots()): Snapshot[] {
  const byId = new Map(stored.map((s) => [s.id, s]));
  for (const s of incoming) {
    const old = byId.get(s.id);
    if (!old) byId.set(s.id, { ...s, observedAt: s.result ? s.observedAt ?? now : undefined });
    else if (!old.result && s.result) byId.set(s.id, { ...old, result: s.result, observedAt: s.observedAt ?? now, finalAt: s.finalAt });
  }
  const out = [...byId.values()].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
  return out;
}
export const saveSnapshots = (s: Snapshot[]) => write(SNAP, s);

const clamp = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const logit = (p: number) => Math.log(clamp(p) / (1 - clamp(p)));
const sig = (x: number) => 1 / (1 + Math.exp(-x));
export const recal = (p: number, a: number, b: number) => sig(a + b * logit(p));
/** Logistic recalibration p' = σ(a + b·logit p), fitted by Newton's method with a small ridge toward the identity (a 0, b 1). */
export function fitRecal(xs: { p: number; hit: boolean }[], ridge = 1): { a: number; b: number } {
  let a = 0, b = 1;
  for (let it = 0; it < 50; it++) {
    let ga = ridge * a, gb = ridge * (b - 1), haa = ridge, hab = 0, hbb = ridge;
    for (const x of xs) {
      const z = logit(x.p), q = sig(a + b * z), y = x.hit ? 1 : 0, w = q * (1 - q);
      ga += q - y; gb += (q - y) * z; haa += w; hab += w * z; hbb += w * z * z;
    }
    const det = haa * hbb - hab * hab;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) break;
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    a -= da; b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return { a, b };
}
const brierOf = (xs: { p: number; hit: boolean }[]) => xs.reduce((s, x) => s + (x.p - (x.hit ? 1 : 0)) ** 2, 0) / xs.length;
const logLossOf = (xs: { p: number; hit: boolean }[]) => -xs.reduce((s, x) => s + Math.log(x.hit ? clamp(x.p) : 1 - clamp(x.p)), 0) / xs.length;

/** Picks the cutoff once: the recording time of the snapshot at 70% of the settled history, if both sides are large enough. */
export function freeze(snaps: Snapshot[], now = Date.now()): Frozen | null {
  const settled = snaps.filter((s) => s.result).sort((a, b) => a.recordedAt - b.recordedAt);
  if (settled.length < MIN_TRAIN + MIN_HOLDOUT) return null;
  const cutoff = settled[Math.floor(settled.length * 0.7)].recordedAt;
  // Only labels that existed before the cutoff: a result first known at or after it is future data.
  const train = settled.filter((s) => { const k = knownAt(s); return s.recordedAt < cutoff && k !== undefined && k < cutoff; });
  const hold = settled.filter((s) => s.recordedAt >= cutoff);
  if (train.length < MIN_TRAIN || hold.length < MIN_HOLDOUT) return null;
  const { a, b } = fitRecal(train.map((s) => ({ p: s.p, hit: s.result === "won" })));
  return { cutoff, frozenAt: now, a, b, trainN: train.length, trainFrom: train[0].recordedAt, trainTo: train[train.length - 1].recordedAt, rule: TRAIN_RULE };
}

/** Scores the holdout with the frozen parameters. `frozen` is read from storage unless given (tests pass it in). */
export function evaluate(snaps: Snapshot[], frozen: Frozen | null, active: Selection | null = null): Backtest {
  const settled = snaps.filter((s) => s.result);
  if (!frozen) return { ok: false, reason: "Not enough timestamped data for a backtest", snapshots: snaps.length, settled: settled.length, need: { train: MIN_TRAIN, holdout: MIN_HOLDOUT } };
  const hold = settled.filter((s) => s.recordedAt >= frozen.cutoff).sort((a, b) => a.recordedAt - b.recordedAt);
  const pending = snaps.filter((s) => !s.result && s.recordedAt >= frozen.cutoff).length;
  if (hold.length < MIN_HOLDOUT) return { ok: false, reason: "Not enough timestamped data for a backtest", snapshots: snaps.length, settled: settled.length, need: { train: MIN_TRAIN, holdout: MIN_HOLDOUT } };
  const raw = hold.map((s) => ({ p: s.p, hit: s.result === "won", sport: s.sport }));
  const cal = raw.map((x) => ({ ...x, p: recal(x.p, frozen.a, frozen.b) }));
  const sports = [...new Set(raw.map((x) => x.sport))].sort();
  const withBook = hold.filter((s) => s.book !== undefined && s.book > 0 && s.book < 1);
  const book = withBook.length >= MIN_HOLDOUT ? (() => {
    const sw = withBook.map((s) => ({ p: s.p, hit: s.result === "won" })), bk = withBook.map((s) => ({ p: s.book!, hit: s.result === "won" }));
    return { n: withBook.length, brierSwarm: brierOf(sw), brierBook: brierOf(bk), logLossSwarm: logLossOf(sw), logLossBook: logLossOf(bk) };
  })() : null;
  const promotion = gate(withBook, frozen, active);
  return {
    book, promotion, active,
    ok: true, frozen, holdout: { n: hold.length, from: hold[0].recordedAt, to: hold[hold.length - 1].recordedAt },
    coverage: { settled: settled.length, used: frozen.trainN + hold.length, pending },
    brierRaw: brierOf(raw), brierCal: brierOf(cal), logLossRaw: logLossOf(raw), logLossCal: logLossOf(cal),
    accuracy: raw.filter((x) => x.p >= 0.5 === x.hit).length / raw.length,
    bySport: sports.map((sport) => {
      const r = raw.filter((x) => x.sport === sport), c = cal.filter((x) => x.sport === sport);
      return { sport, n: r.length, meanP: r.reduce((s, x) => s + x.p, 0) / r.length, hitRate: r.filter((x) => x.hit).length / r.length, brierRaw: brierOf(r), brierCal: brierOf(c) };
    }),
  };
}
export const versionOf = (a: number, b: number) => `recalibrated a=${a.toFixed(3)} b=${b.toFixed(3)}`;
/**
 * The promotion gate. Candidate, active version and bookmaker are scored on the same holdout picks that recorded a
 * bookmaker probability; with fewer than MIN_HOLDOUT of them nothing can be promoted.
 */
export function gate(priced: Snapshot[], frozen: Frozen, active: Selection | null): Promotion {
  const candidate = versionOf(frozen.a, frozen.b), incumbent = active?.version ?? "stated probabilities";
  if (priced.length < MIN_HOLDOUT) return { candidate, incumbent, promote: false, gate: null, reason: "Too few holdout picks have a bookmaker price to compare, so the active version stays" };
  const hit = (s: Snapshot) => s.result === "won";
  const sc = (f: (s: Snapshot) => number): Scores => { const xs = priced.map((s) => ({ p: f(s), hit: hit(s) })); return { brier: brierOf(xs), logLoss: logLossOf(xs) }; };
  const cand = sc((s) => recal(s.p, frozen.a, frozen.b));
  const inc = sc((s) => (active ? recal(s.p, active.a, active.b) : s.p));
  const book = sc((s) => s.book!);
  const same = candidate === incumbent;
  const beatsInc = cand.brier < inc.brier && cand.logLoss < inc.logLoss, beatsBook = cand.brier < book.brier && cand.logLoss < book.logLoss;
  const promote = !same && beatsInc && beatsBook;
  return {
    candidate, incumbent, promote, gate: { n: priced.length, candidate: cand, incumbent: inc, book },
    reason: same ? "The candidate is already the active version"
      : !beatsInc ? "The candidate does not lower both holdout scores against the active version, so the active version stays"
      : !beatsBook ? "The candidate does not beat the bookmaker baseline on both holdout scores, so the active version stays"
      : "The candidate lowers both holdout scores against the active version and the bookmaker baseline",
  };
}
export const loadSelections = (): Selection[] => read<Selection[]>(SELECTED, []);
/** Appends a selection when the gate passed. Earlier selections are never edited. */
export function recordSelection(b: Backtest, now = Date.now(), stored = loadSelections()): Selection[] {
  if (!b.ok || !b.promotion.promote) return stored;
  const next = [...stored, { version: b.promotion.candidate, at: now, reason: b.promotion.reason, a: b.frozen.a, b: b.frozen.b, cutoff: b.frozen.cutoff, holdout: b.holdout.n }];
  write(SELECTED, next);
  return next;
}
const HISTORY = "imd-picks:learning:v1";
export const loadHistory = (): LearningEntry[] => read<LearningEntry[]>(HISTORY, []);
/** Appends an evaluation to the learning history when the holdout has grown since the last entry. Entries are never edited. */
export function recordLearning(b: Backtest, now = Date.now(), stored = loadHistory()): LearningEntry[] {
  if (!b.ok) return stored;
  const last = stored[stored.length - 1];
  if (last && last.holdout === b.holdout.n && last.cutoff === b.frozen.cutoff) return stored;
  const next = [...stored, { at: now, holdout: b.holdout.n, cutoff: b.frozen.cutoff, brierRaw: b.brierRaw, brierCal: b.brierCal, logLossRaw: b.logLossRaw, logLossCal: b.logLossCal, brierBook: b.promotion.gate?.book.brier ?? null, promote: b.promotion.promote, reason: b.promotion.reason, gateN: b.promotion.gate?.n ?? 0, selected: b.promotion.promote ? b.promotion.candidate : null }];
  write(HISTORY, next);
  return next;
}
export const loadFrozen = () => read<Frozen | null>(FROZEN, null);
/** Stores new snapshots, freezes the cutoff the first time it can, and evaluates. */
export function runBacktest(incoming: Snapshot[], now = Date.now()): Backtest {
  const snaps = mergeSnapshots(incoming, now);
  saveSnapshots(snaps);
  let fr = loadFrozen();
  if (fr && fr.rule !== TRAIN_RULE) fr = null;
  if (!fr) { fr = freeze(snaps, now); if (fr) write(FROZEN, fr); }
  const sel = loadSelections();
  let out = evaluate(snaps, fr, sel[sel.length - 1] ?? null);
  recordLearning(out, now);
  if (out.ok && out.promotion.promote) { const s = recordSelection(out, now, sel); out = { ...out, active: s[s.length - 1] }; }
  return out;
}

/* ---------- Feedback carried into later briefs ---------- */
const FEEDBACK = "imd-picks:feedback:v1";
/** Saved with the time it was computed, so a fresh tab's checkout carries the latest verified record too. */
export const saveFeedback = (text: string, now = Date.now()) => write(FEEDBACK, { text, at: now });
export const loadFeedback = (): string => read<{ text?: string } | null>(FEEDBACK, null)?.text ?? "";
/** One sentence for the brief, from the frozen out-of-sample result only. */
export function backtestLine(b: Backtest): string {
  if (!b.ok) return "";
  const dir = b.frozen.b < 0.95 ? "stated probabilities were too extreme" : b.frozen.b > 1.05 ? "stated probabilities were too timid" : "stated probabilities were close to calibrated";
  const g = b.promotion.gate;
  return `out-of-sample check on ${b.holdout.n} later picks: Brier ${b.brierRaw.toFixed(3)} as stated vs ${b.brierCal.toFixed(3)} after recalibration fitted on ${b.frozen.trainN} earlier picks (${dir})${g ? `; on ${g.n} priced picks the bookmaker's Brier was ${g.book.brier.toFixed(3)}` : ""}; active version: ${b.active?.version ?? "stated probabilities"}.`;
}
