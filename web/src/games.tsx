import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ARCHIVE_URL, MAX_GAMES, PAID_RESEARCH_OPEN } from "./config";
import { TIERS, countdownParts, leadFor, recheck, recheckAgainstFeed, type LatencyStats } from "./engine/deadline";
import { LOCALES, getLang, useT } from "./i18n";
import { formScore, lineLabels, summaryOf, type Summary } from "./insight";
import { QUESTION_MAX, setQuestion, toggleFavorite, useFavorites, useQuestion } from "./prefs";
import { TierTable, priceText } from "./tiers";
import { cleanLabel } from "./engine/labels";

export type League = { id: number; sport: string; name: string; path: string; teams: boolean };
export const LEAGUES: League[] = [
  { id: 0, sport: "UFC", name: "UFC", path: "mma/ufc", teams: false },
  { id: 1, sport: "NHL", name: "NHL", path: "hockey/nhl", teams: true },
  { id: 2, sport: "NFL", name: "NFL", path: "football/nfl", teams: true },
  { id: 3, sport: "NBA", name: "NBA", path: "basketball/nba", teams: true },
  { id: 4, sport: "MLB", name: "MLB", path: "baseball/mlb", teams: true },
  { id: 5, sport: "Football", name: "Premier League", path: "soccer/eng.1", teams: true },
  { id: 6, sport: "Football", name: "LaLiga", path: "soccer/esp.1", teams: true },
  { id: 7, sport: "Football", name: "Champions League", path: "soccer/uefa.champions", teams: true },
  { id: 8, sport: "Football", name: "MLS", path: "soccer/usa.1", teams: true },
  { id: 9, sport: "Tennis", name: "ATP", path: "tennis/atp", teams: false },
  { id: 10, sport: "Tennis", name: "WTA", path: "tennis/wta", teams: false },
];
export const SPORTS = ["UFC", "NHL", "NFL", "NBA", "MLB", "Tennis", "Football"];
export const leagueByName = (n: string) => LEAGUES.find((l) => l.name === n || l.name.toLowerCase() === n.toLowerCase());
/**
 * Measured Swarm delivery latency, read from the indexer's /latency endpoint when an archive is configured
 * (VITE_IMD_ARCHIVE_URL). Without measurements the deadline module uses its conservative unvalidated defaults.
 */
let latency: LatencyStats | null = null;
const latSubs = new Set<() => void>();
/**
 * V8.1: the feed is re-read every minute and again at the payment action. `measuredAt` is the indexer's own last good
 * pass, so a stalled indexer reads as stale and the deadline module reverts to the unvalidated window by itself.
 */
export async function refreshLatency(): Promise<LatencyStats | null> {
  if (!ARCHIVE_URL || typeof fetch === "undefined") return latency;
  try {
    const r = await fetch(`${ARCHIVE_URL}/latency`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const j = r.ok ? await r.json() : null;
    if (j && Array.isArray(j.samples)) {
      latency = { samples: j.samples, failures: Array.isArray(j.failures) ? j.failures : [], queue: Number(j.queue) || 0, measuredAt: typeof j.measuredAt === "number" ? j.measuredAt : undefined, source: ARCHIVE_URL! };
      slip = slip.slice(); latSubs.forEach((f) => f());
    }
  } catch { /* keep the last feed; leadFor treats it as stale once it is old */ }
  return latency;
}
if (ARCHIVE_URL && typeof window !== "undefined") { void refreshLatency(); setInterval(() => void refreshLatency(), 60_000); }
export const getLatency = () => latency;
export const useLatency = () => useSyncExternalStore((f) => (latSubs.add(f), () => latSubs.delete(f)), () => latency);
/** Minutes before start that research closes for an order of n events (dynamic, see engine/deadline.ts). */
export const leadMin = (n: number) => leadFor(Math.max(1, n), latency).leadMin;
const leadMs = (n: number) => leadMin(n) * 60_000;

export type Competitor = { name: string; logo?: string; record?: string; side?: "home" | "away" };
/** Bookmaker line as ESPN publishes it, with the provider named. American odds; no-vig probabilities are derived, not invented. */
export type Odds = { provider: string; details?: string; overUnder?: number; home?: number; away?: number; draw?: number };
export type Game = { key: string; league: League; label: string; title: string; start: string; competitors: Competitor[]; venue?: string; odds?: Odds; espnId: string };

/** American odds to the bookmaker's implied probability (vig included). */
export const implied = (a: number) => (a > 0 ? 100 / (a + 100) : -a / (-a + 100));
/** Implied probabilities with the bookmaker margin removed proportionally. Returns null when the book line is incomplete. */
export function noVig(o?: Odds) {
  if (!o || o.home === undefined || o.away === undefined) return null;
  const raw = { home: implied(o.home), away: implied(o.away), draw: o.draw !== undefined ? implied(o.draw) : 0 };
  const sum = raw.home + raw.away + raw.draw;
  return { home: raw.home / sum, away: raw.away / sum, draw: raw.draw ? raw.draw / sum : undefined, margin: sum - 1 };
}
export const pct = (p?: number | null, d = 0) => (p === undefined || p === null || Number.isNaN(p) ? "n/a" : `${(p * 100).toFixed(d)}%`);
export const american = (a?: number) => (a === undefined ? "n/a" : a > 0 ? `+${a}` : `${a}`);

const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");
const clean = cleanLabel;
const num = (v: unknown) => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/^EVEN$/i, "100")); return Number.isFinite(n) && n !== 0 ? n : undefined; };

type RawOdds = { provider?: { displayName?: string; name?: string }; details?: string; overUnder?: number; drawOdds?: { moneyLine?: number };
  homeTeamOdds?: { moneyLine?: number }; awayTeamOdds?: { moneyLine?: number };
  moneyline?: { home?: { close?: { odds?: string }; open?: { odds?: string } }; away?: { close?: { odds?: string }; open?: { odds?: string } }; draw?: { close?: { odds?: string } } } };
type RawComp = { id?: string; date?: string; startDate?: string; venue?: { fullName?: string }; odds?: RawOdds[]; status?: { type?: { state?: string } };
  competitors?: { homeAway?: string; records?: { summary?: string }[]; team?: { displayName?: string; logo?: string }; athlete?: { displayName?: string; fullName?: string; flag?: { href?: string } } }[] };
type Raw = { id?: string; name?: string; date?: string; competitions?: RawComp[]; groupings?: { competitions?: RawComp[] }[]; status?: { type?: { state?: string } } };

function parseOdds(r?: RawOdds): Odds | undefined {
  if (!r) return undefined;
  const o: Odds = {
    provider: r.provider?.displayName ?? r.provider?.name ?? "Bookmaker", details: r.details, overUnder: r.overUnder,
    home: num(r.moneyline?.home?.close?.odds ?? r.homeTeamOdds?.moneyLine ?? r.moneyline?.home?.open?.odds),
    away: num(r.moneyline?.away?.close?.odds ?? r.awayTeamOdds?.moneyLine ?? r.moneyline?.away?.open?.odds),
    draw: num(r.moneyline?.draw?.close?.odds ?? r.drawOdds?.moneyLine),
  };
  return o.details || o.home !== undefined ? o : undefined;
}

export function parse(json: { events?: Raw[] }, lg: League): Game[] {
  const out: Game[] = [];
  for (const ev of json.events ?? []) {
    for (const c of [...(ev.competitions ?? []), ...(ev.groupings ?? []).flatMap((g) => g.competitions ?? [])]) {
      const state = c.status?.type?.state ?? ev.status?.type?.state ?? "pre";
      if (state !== "pre") continue;
      let comps = (c.competitors ?? []).map((x) => ({
        name: x.team?.displayName ?? x.athlete?.displayName ?? x.athlete?.fullName ?? "TBD", logo: x.team?.logo ?? x.athlete?.flag?.href,
        record: x.records?.[0]?.summary, side: x.homeAway === "home" ? "home" as const : x.homeAway === "away" ? "away" as const : undefined,
      }));
      if (comps.length < 2 || comps.some((x) => x.name === "TBD")) continue;
      if (lg.teams) comps = [...comps].sort((a) => (a.side === "away" ? -1 : 1));
      out.push({
        key: `${lg.id}:${ev.id}:${c.id ?? ev.id}`, espnId: String(c.id ?? ev.id), league: lg, title: lg.teams ? lg.name : String(ev.name ?? lg.name),
        label: clean(lg.teams ? `${comps[0].name} at ${comps[1].name}` : `${comps[0].name} vs ${comps[1].name}`),
        start: String(c.date ?? c.startDate ?? ev.date), competitors: comps, venue: c.venue?.fullName, odds: parseOdds(c.odds?.[0]),
      });
    }
  }
  return out;
}

async function loadLeague(lg: League, signal: AbortSignal): Promise<Game[]> {
  const days = lg.teams ? 7 : 30;
  const now = new Date();
  const r = await fetch(`${ESPN}/${lg.path}/scoreboard?dates=${ymd(now)}-${ymd(new Date(now.getTime() + days * 864e5))}&limit=300`, { signal });
  if (r.ok) return parse(await r.json(), lg);
  if (r.status !== 400) throw new Error(`${lg.name} ${r.status}`);
  // Some leagues reject a date range: read the week day by day instead.
  const each = await Promise.all(Array.from({ length: 7 }, (_, i) =>
    fetch(`${ESPN}/${lg.path}/scoreboard?dates=${ymd(new Date(now.getTime() + i * 864e5))}&limit=300`, { signal }).then((x) => (x.ok ? x.json() : { events: [] }))));
  const seen = new Set<string>();
  return each.flatMap((j) => parse(j, lg)).filter((g) => !seen.has(g.key) && seen.add(g.key));
}

export async function loadGames(signal: AbortSignal) {
  const res = await Promise.allSettled(LEAGUES.map((l) => loadLeague(l, signal)));
  const events = res.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((g) => new Date(g.start).getTime() > Date.now())
    .sort((a, b) => +new Date(a.start) - +new Date(b.start));
  const failed = LEAGUES.filter((_, i) => res[i].status === "rejected").map((l) => l.name);
  return { events, failed, at: Date.now() };
}

/**
 * One shared schedule, so Home and Sports do not fetch twice. A successful load is reused for SCHEDULE_TTL, a load
 * with any failed league for RELOAD_AFTER_FAILURE. Every view using it re-checks on a timer and when the tab regains
 * focus; a stale schedule is refreshed in the background while the last one stays on screen.
 */
type Schedule = Awaited<ReturnType<typeof loadGames>>;
export const SCHEDULE_TTL = 120_000;
const RELOAD_AFTER_FAILURE = 60_000;
let state: { data: Schedule | null; err: string | null } = { data: null, err: null };
let inflight: Promise<void> | null = null;
const sched = new Set<() => void>();
const emit = (s: typeof state) => { state = s; sched.forEach((f) => f()); };
const stale = (d: Schedule | null) => !d || Date.now() - d.at >= (d.failed.length ? RELOAD_AFTER_FAILURE : SCHEDULE_TTL);
/** Starts a load when the schedule is stale (or always, when forced). Concurrent callers share one load. */
export function refreshSchedule(force = false) {
  if (inflight || (!force && !stale(state.data))) return inflight ?? Promise.resolve();
  if (!state.data && state.err) emit({ data: null, err: null });
  inflight = loadGames(new AbortController().signal)
    .then((x) => emit({ data: x, err: null }), (e) => emit({ data: state.data, err: state.data ? null : String(e?.message ?? e) }))
    .finally(() => { inflight = null; });
  return inflight;
}
export function retrySchedule() { refreshSchedule(true); }
export function useSchedule() {
  const s = useSyncExternalStore((f) => (sched.add(f), () => sched.delete(f)), () => state);
  useEffect(() => {
    refreshSchedule();
    const check = () => { if (document.visibilityState !== "hidden") refreshSchedule(); };
    const i = setInterval(check, 30_000);
    addEventListener("focus", check); document.addEventListener("visibilitychange", check);
    return () => { clearInterval(i); removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, []);
  return { data: s.data, err: s.err, retry: retrySchedule };
}

/* ---- the selection, saved in this browser ---- */
const SLIP = "imd-picks:slip";
const SAVED = "imd-picks:saved";
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? "") as T; } catch { return d; } };
let slip: Game[] = read<Game[]>(SLIP, []);
const ls = new Set<() => void>();
const setSlip = (s: Game[]) => { slip = s; localStorage.setItem(SLIP, JSON.stringify(s)); ls.forEach((f) => f()); };
export const useSlip = () => useSyncExternalStore((f) => (ls.add(f), () => ls.delete(f)), () => slip);
export const clearSlip = () => setSlip([]);
/** The events of a selection still open for research at the selection's own size: rechecked on every render and before paying. */
export const liveSlip = (s: Game[]) => recheck(s, latency).eligible;
export const excludedOf = (s: Game[]) => recheck(s, latency).excluded.map((x) => x.event);
/** Too late to add: the event's research deadline for a selection one larger than the current one has passed. */
export const tooSoon = (g: Game, n = slip.some((x) => x.key === g.key) ? slip.length : slip.length + 1) => new Date(g.start).getTime() - Date.now() < leadMs(n);
export function toggle(g: Game): "added" | "removed" | "full" | "too-soon" {
  if (slip.some((x) => x.key === g.key)) { setSlip(slip.filter((x) => x.key !== g.key)); return "removed"; }
  if (slip.length >= MAX_GAMES) return "full";
  if (tooSoon(g)) return "too-soon";
  setSlip([...slip, g]);
  return "added";
}
/**
 * V9.1 recheck at the charge boundary: re-reads the latency/queue feed and forces a fresh schedule load, then decides
 * with recheckAgainstFeed (engine/deadline.ts). A load that failed, or a selected league that did not answer, returns
 * status "unavailable": nothing is charged and the customer retries. An event missing from a league that answered is
 * removed. When anything the order depends on changed, the slip is replaced by the revised selection and `changed` is
 * true: the caller stops so the quote, tier, deadline, order key and job body are rebuilt and confirmed again.
 */
export async function recheckForPayment(s: Game[], now = () => Date.now()) {
  const t0 = Date.now();
  await Promise.all([refreshLatency(), refreshSchedule(true)]);
  const d = state.data;
  const feed = d && d.at >= t0 ? d : null;
  const r = recheckAgainstFeed(s, feed, latency, now());
  if (r.status === "ok" && r.changed) setSlip(r.eligible);
  return r;
}
export const removeKey = (k: string) => setSlip(slip.filter((x) => x.key !== k));

export type Saved = { id: string; name: string; savedAt: number; games: Game[] };
let saved: Saved[] = read<Saved[]>(SAVED, []);
const ss = new Set<() => void>();
const setSaved = (s: Saved[]) => { saved = s; localStorage.setItem(SAVED, JSON.stringify(s)); ss.forEach((f) => f()); };
export const useSaved = () => useSyncExternalStore((f) => (ss.add(f), () => ss.delete(f)), () => saved);
export const saveSelection = (name: string) => slip.length && setSaved([{ id: String(Date.now()), name: name || `Selection of ${slip.length}`, savedAt: Date.now(), games: slip }, ...saved].slice(0, 30));
export const deleteSaved = (id: string) => setSaved(saved.filter((s) => s.id !== id));
export const loadSaved = (s: Saved) => setSlip(liveSlip(s.games).slice(0, MAX_GAMES));

/** The locale of the language chosen on the site (EN or FR), in the browser's own time zone. */
export const locale = () => getLang() === "en" ? (typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("en") ? navigator.language : "en-US") : LOCALES[getLang()];
export const dayFmt = (s: string) => new Date(s).toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" });
export const timeFmt = (s: string) => new Date(s).toLocaleString(locale(), { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const stampFmt = (v: string | number) => new Date(v).toLocaleString(locale());
export const dateFmt = (v: string | number) => new Date(v).toLocaleDateString(locale());

const DAYS = [{ id: "any", label: "Any day" }, { id: "today", label: "Today" }, { id: "tomorrow", label: "Tomorrow" }, { id: "week", label: "Next 7 days" }, { id: "later", label: "Later" }];
const dayStart = (offset: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() + offset * 864e5; };
const inDay = (g: Game, f: string) => {
  const t = new Date(g.start).getTime();
  return f === "any" || (f === "today" && t < dayStart(1)) || (f === "tomorrow" && t >= dayStart(1) && t < dayStart(2)) || (f === "week" && t < dayStart(7)) || (f === "later" && t >= dayStart(7));
};
/** When research closes for an event in the current selection size (dynamic deadline, not a fixed cutoff). */
export const closesAt = (g: { start: string }, n = Math.max(1, slip.length)) => new Date(new Date(g.start).getTime() - leadMs(n)).toISOString();
/** A live countdown to a deadline, re-rendered every 15 seconds. */
export function Countdown({ to }: { to: string }) {
  const t = useT();
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((x) => x + 1), 15_000); return () => clearInterval(i); }, []);
  const ms = new Date(to).getTime() - Date.now();
  if (ms <= 0) return <span className="countdown closed">{t("Closed")}</span>;
  const p = countdownParts(ms);
  // Units localized with Intl (e.g. "1 h 05 min", "1 Std., 5 Min.", "1時間5分"); numbers stay numbers.
  const u = (v: number, unit: "day" | "hour" | "minute") => new Intl.NumberFormat(locale(), { style: "unit", unit, unitDisplay: "short" }).format(v);
  const txt = p.d > 0 ? `${u(p.d, "day")} ${u(p.h, "hour")}` : p.h > 0 ? `${u(p.h, "hour")} ${u(p.m, "minute")}` : u(Math.max(1, p.m), "minute");
  return <span className="countdown num">{t("Closes in {x}", { x: txt })}</span>;
}
/** One line saying how the deadlines are set: measured, or conservative defaults until measured. */
export function DeadlineBasis() {
  const t = useT();
  const lat = useLatency();
  const l = leadFor(1, lat);
  const n = lat?.samples.length ?? 0;
  return <p className="fine">{t("Research closes before each start: 1–3 events {a} min, 4–7 events {b} min, 8–14 events {c} min. Rechecked before you pay; events past it are greyed out.", { a: leadFor(1, lat).leadMin, b: leadFor(TIERS[1].maxEvents, lat).leadMin, c: leadFor(14, lat).leadMin })} {l.basis === "unvalidated-fallback" && n < 20 ? t("Deadlines use conservative defaults until enough Swarm deliveries are measured.") : t("Deadlines are set from {n} measured Swarm deliveries.", { n })}</p>;
}
const sideProb = (g: Game, c: Competitor) => { const nv = noVig(g.odds); return nv && c.side ? (c.side === "home" ? nv.home : nv.away) : undefined; };

export function Logo({ c, size = 28 }: { c: Competitor; size?: number }) {
  return c.logo ? <img src={c.logo} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" /> : <span className="mono-badge" aria-hidden="true">{c.name.slice(0, 1)}</span>;
}
const Star = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
);
export function FavButton({ name }: { name: string }) {
  const t = useT();
  const on = useFavorites().includes(name);
  return <button className={`icon-btn${on ? " on" : ""}`} aria-pressed={on} aria-label={t(on ? "Remove {x} from favorites" : "Add {x} to favorites", { x: name })} onClick={() => toggleFavorite(name)}><Star on={on} /></button>;
}

/** Side-by-side matchup: records, the bookmaker's no-vig split, the line, venue, local time and the research deadline. */
export function Matchup({ g }: { g: Game }) {
  const t = useT();
  const nv = noVig(g.odds);
  const [a, b] = g.competitors;
  const labels = lineLabels(g);
  return (
    <div className="matchup">
      <div className="mu-sides">{g.competitors.map((c) => (
        <div key={c.name} className="mu-side"><Logo c={c} size={44} /><span className="strong mu-name">{c.name}</span><span className="fine">{c.record ? `${t("Record")} ${c.record}` : " "}</span><FavButton name={c.name} /></div>
      ))}</div>
      {nv && a && b && (
        <div className="mu-bar" role="img" aria-label={`${t("Bookmaker no-vig")}: ${a.name} ${pct(sideProb(g, a), 1)}, ${b.name} ${pct(sideProb(g, b), 1)}${nv.draw !== undefined ? `, ${t("Draw")} ${pct(nv.draw, 1)}` : ""}`}>
          <span className="mu-a" style={{ flexGrow: sideProb(g, a) ?? 0 }}>{pct(sideProb(g, a))}</span>
          {nv.draw !== undefined && <span className="mu-d" style={{ flexGrow: nv.draw }}>{pct(nv.draw)}</span>}
          <span className="mu-b" style={{ flexGrow: sideProb(g, b) ?? 0 }}>{pct(sideProb(g, b))}</span>
        </div>
      )}
      <dl className="facts mu-facts">
        <div><dt>{t("Bookmaker no-vig")}</dt><dd>{g.odds ? g.odds.provider : t("No bookmaker line yet")}</dd></div>
        {g.odds?.details && labels.spread && <div><dt>{t(labels.spread)}</dt><dd className="num">{g.odds.details}</dd></div>}
        {g.odds?.overUnder !== undefined && <div><dt>{t(labels.total)}</dt><dd className="num">{g.odds.overUnder}</dd></div>}
        {nv && <div><dt>{t("Bookmaker margin")}</dt><dd className="num">{pct(nv.margin, 1)}</dd></div>}
        {g.venue && <div><dt>{t("Venue")}</dt><dd>{g.venue}</dd></div>}
        <div><dt>{t("Local time")}</dt><dd><time dateTime={g.start}>{timeFmt(g.start)}</time></dd></div>
        <div><dt>{t("Research closes")}</dt><dd><time dateTime={closesAt(g)}>{timeFmt(closesAt(g))}</time> <Countdown to={closesAt(g)} /></dd></div>
      </dl>
      <Center g={g} />
    </div>
  );
}
/** Recent form, momentum, head-to-head and the injury report, from ESPN's game summary. Nothing is filled in when ESPN has nothing. */
function Center({ g }: { g: Game }) {
  const t = useT();
  const [s, setS] = useState<{ data?: Summary | null; err?: string; n: number }>({ n: 0 });
  useEffect(() => {
    let live = true;
    summaryOf(g).then((data) => live && setS((x) => ({ data, n: x.n })), (e) => live && setS((x) => ({ err: String((e as Error)?.message ?? e), n: x.n })));
    return () => { live = false; };
  }, [g.key, s.n]); // eslint-disable-line
  if (!g.league.teams) return <p className="fine mu-note">{t("ESPN publishes no form, head-to-head or injury summary for individual {s} bouts and matches. The Swarm researches them from other sources and cites them in the report.", { s: g.league.sport })}</p>;
  if (s.err) return <p className="fine mu-note" role="alert">{t("Form and injuries could not be loaded from ESPN.")} <button className="linkish" onClick={() => setS((x) => ({ n: x.n + 1 }))}>{t("Retry")}</button></p>;
  if (s.data === undefined) return <p className="fine mu-note" role="status">{t("Loading form, head-to-head and injuries…")}</p>;
  const d = s.data;
  if (!d) return null;
  return (
    <div className="center">
      <div className="center-grid">
        {g.competitors.map((c) => {
          const f = d.form.find((x) => x.team === c.name);
          const m = formScore(f);
          const inj = d.injuries.filter((i) => i.team === c.name);
          return (
            <section key={c.name} className="center-col" aria-label={t("Recent form: {x}", { x: c.name })}>
              <h4 className="center-h">{c.name}</h4>
              {f ? <>
                <ol className="form-row" aria-label={t("Last {n} results", { n: f.games.length })}>{f.games.map((x, i) => (
                  <li key={i} className={`form-pip r-${x.result || "u"}`} title={`${x.atVs} ${x.opponent} ${x.score}`}><span aria-hidden="true">{x.result || "?"}</span><span className="sr">{`${x.result} ${x.atVs} ${x.opponent} ${x.score}`}</span></li>))}
                </ol>
                {m !== null && <p className="fine">{t("Momentum {x} of the last {n}", { x: pct(m), n: f.games.length })}</p>}
              </> : <p className="fine">{t("No recent form published.")}</p>}
              {inj.length ? (
                <details className="inj"><summary>{t("{n} on the injury report", { n: inj.length })}</summary><ul className="dots">{inj.slice(0, 12).map((i, k) => <li key={k}>{i.name}{i.position ? ` (${i.position})` : ""} · <span className="strong">{i.status}</span>{i.detail ? <span className="fine"> · {i.detail}</span> : null}</li>)}</ul></details>
              ) : <p className="fine">{t("No injuries listed by ESPN.")}</p>}
            </section>
          );
        })}
      </div>
      {d.h2h ? <div className="center-h2h"><p className="strong">{t("Head-to-head")}{d.h2h.summary ? ` · ${d.h2h.summary}` : ""}</p>{!!d.h2h.games.length && <ul className="dots">{d.h2h.games.map((x, i) => <li key={i}><span className="fine">{dateFmt(x.date)}</span> {x.line}</li>)}</ul>}</div>
        : <p className="fine">{t("No head-to-head published by ESPN.")}</p>}
      <p className="fine">{t("Expected lineups are not in ESPN's public feed; the Swarm checks confirmed lineups and news before it concludes. Source: ESPN, read {d}.", { d: stampFmt(d.fetchedAt) })}</p>
    </div>
  );
}

/** One event: the card body toggles the selection; Compare opens the matchup underneath. */
export function GameCard({ g, on, onPick }: { g: Game; on: boolean; onPick: (g: Game) => void }) {
  const t = useT();
  const favs = useFavorites();
  const [open, setOpen] = useState(false);
  const nv = noVig(g.odds);
  const soon = tooSoon(g);
  const id = `mu-${g.key.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <div className={`game${on ? " on" : ""}${soon && !on ? " off" : ""}`}>
      <button className="game-hit" aria-pressed={on} onClick={() => onPick(g)} disabled={soon && !on}>
        <span className="game-meta"><span className="league">{g.league.name}</span><time dateTime={g.start}>{timeFmt(g.start)}</time></span>
        <span className="teams">{g.competitors.map((c) => (
          <span key={c.name} className="team"><Logo c={c} /><span className="tname" title={c.name}>{c.name}{favs.includes(c.name) && <span className="fav-dot"><Star on /><span className="sr">{t("Favorite team")}</span></span>}</span>
            <span className="tside num">{c.record ? c.record : ""}{nv && c.side ? <span className="prob"> {pct(c.side === "home" ? nv.home : nv.away)}</span> : null}</span></span>
        ))}</span>
        <span className="game-foot">
          <span className="fine">{soon ? t("Starts too soon to research") : g.odds ? `${g.odds.provider}${g.odds.details ? ` · ${t(lineLabels(g).spread ?? "")} ${g.odds.details}` : ""}${nv?.draw ? ` · ${t("Draw")} ${pct(nv.draw)}` : ""}` : t("No bookmaker line yet")}</span>
          <span className="add">{on ? t("Added") : soon ? t("Closed") : t("Add")}</span>
        </span>
      </button>
      <button className="game-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? t("Hide") : t("Compare")}</button>
      {open && <div id={id}><Matchup g={g} /></div>}
    </div>
  );
}

export function GamesList({ limit, compact }: { limit?: number; compact?: boolean }) {
  const t = useT();
  const { data, err, retry } = useSchedule();
  const all = data?.events ?? null;
  const favs = useFavorites();
  const [sport, setSport] = useState("All");
  const [league, setLeague] = useState("all");
  const [day, setDay] = useState("any");
  const [q, setQ] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const s = useSlip();
  const picked = useMemo(() => new Set(s.map((g) => g.key)), [s]);
  const leagues = LEAGUES.filter((l) => sport === "All" || l.sport === sport);
  const shown = useMemo(() => {
    const x = q.trim().toLowerCase();
    return (all ?? []).filter((g) => (sport === "All" || sport === "Favorites" || g.league.sport === sport) && (sport !== "Favorites" || g.competitors.some((c) => favs.includes(c.name)))
      && (league === "all" || g.league.name === league) && inDay(g, day) && (!x || `${g.label} ${g.title} ${g.league.name}`.toLowerCase().includes(x))).slice(0, limit ?? 160);
  }, [all, sport, league, q, day, limit, favs]);
  const counts = useMemo(() => Object.fromEntries(SPORTS.map((x) => [x, (all ?? []).filter((g) => g.league.sport === x).length])), [all]);
  const favCount = (all ?? []).filter((g) => g.competitors.some((c) => favs.includes(c.name))).length;
  // A league that did not answer is unknown, not empty: no zero count and no "no events" sentence is shown for it.
  const failedNames = data?.failed ?? [];
  const sportDown = (x: string) => LEAGUES.some((l) => l.sport === x && failedNames.includes(l.name));
  const viewDown = failedNames.length > 0 && (sport === "All" || sport === "Favorites" || (league === "all" ? sportDown(sport) : failedNames.includes(league)));
  const unavailable = <span className="count num" title={t("Schedule unavailable")}>–<span className="sr">{t("Schedule unavailable")}</span></span>;
  const onPick = (g: Game) => {
    const r = toggle(g);
    setHint(r === "full" ? t("You can select at most {n} events. Remove one to add this.", { n: MAX_GAMES }) : r === "too-soon" ? t("This event is past its research deadline for a selection of this size.") : r === "added" ? t("Added {x}.", { x: g.label }) : t("Removed {x}.", { x: g.label }));
  };
  let dayHead = "";
  return (
    <section aria-labelledby="games-h" className="games">
      <h2 id="games-h" className={compact ? "" : "sr"}>{t("Upcoming events")}</h2>
      {!compact && (
        <div className="filters">
          <div className="chips" role="group" aria-label={t("Filter by sport")}>
            {["All", ...SPORTS, "Favorites"].map((x) => (
              <button key={x} className="chip" aria-pressed={sport === x} onClick={() => { setSport(x); setLeague("all"); }}>{t(x)}{all && x !== "All" ? ((x === "Favorites" ? favCount === 0 && failedNames.length > 0 : counts[x] === 0 && sportDown(x)) ? unavailable : <span className="count num">{x === "Favorites" ? favCount : counts[x]}</span>) : null}</button>
            ))}
          </div>
          <div className="filter-row">
            {sport !== "Favorites" && leagues.length > 1 && <label className="field-inline"><span>{t("League")}</span>
              <select value={league} onChange={(e) => setLeague(e.target.value)}><option value="all">{t("All leagues")}</option>{leagues.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}</select></label>}
            <label className="field-inline"><span>{t("Date")}</span>
              <select value={day} onChange={(e) => setDay(e.target.value)}>{DAYS.map((d) => <option key={d.id} value={d.id}>{t(d.label)}</option>)}</select></label>
            <label className="search"><span className="sr">{t("Search teams, fighters or players")}</span>
              <input type="search" placeholder={t("Search teams, fighters, players")} value={q} onChange={(e) => setQ(e.target.value)} /></label>
          </div>
        </div>
      )}
      <p className="hint" role="status">{hint ?? t("Tap an event to add it. Select 1 to {n} events from any sports.", { n: MAX_GAMES })}</p>
      {!compact && <DeadlineBasis />}
      {(err || (data && data.failed.length > 0)) && (
        <div className="load-fail" role="alert"><p className="err-text">{err || data!.failed.length === LEAGUES.length ? t("ESPN schedules could not be loaded.") : t("ESPN did not answer for: {x}.", { x: data!.failed.join(", ") })}</p>
          <button className="btn small ghost" onClick={retry}>{t("Retry schedules")}</button></div>
      )}
      {!all && !err && <ul className="grid" aria-hidden="true">{[0, 1, 2, 3].map((i) => <li key={i} className="game skeleton" />)}</ul>}
      {all && sport === "Favorites" && favs.length === 0 && <p className="muted pad">{t("No favorites yet. Tap the star beside a team or athlete in a matchup.")}</p>}
      {all && shown.length === 0 && !viewDown && !(sport === "Favorites" && favs.length === 0) && <p className="muted pad">{t(q ? "No upcoming {s}events match that search." : "No upcoming {s}events in this window.", { s: sport === "All" ? "" : `${t(sport)} ` })} {t("Team sports list the next 7 days, UFC and tennis the next 30.")}</p>}
      <ul className="grid">
        {shown.flatMap((g) => {
          const d = dayFmt(g.start);
          const head = !compact && d !== dayHead ? ((dayHead = d), <li key={`d-${d}`} className="day"><h3>{d}</h3></li>) : null;
          return [head, <li key={g.key}><GameCard g={g} on={picked.has(g.key)} onPick={onPick} /></li>];
        })}
      </ul>
    </section>
  );
}

/** The selection panel: what is selected, how many remain, the follow-up question and the one action. */
export function Slip({ onCheckout }: { onCheckout: () => void }) {
  const t = useT();
  const s = useSlip();
  const ok = liveSlip(s);
  const gone = excludedOf(s);
  const question = useQuestion();
  const [name, setName] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  return (
    <div className="slip">
      <div className="slip-head"><h2>{t("Your selection")}</h2><span className="slip-count num">{t("{n} of {m}", { n: s.length, m: MAX_GAMES })}</span></div>
      <div className="meter" aria-hidden="true"><span style={{ width: `${(s.length / MAX_GAMES) * 100}%` }} /></div>
      {s.length === 0 ? <p className="muted">{t("Add 1 to {n} upcoming events from any sports. The Swarm chooses the markets and may recommend no pick.", { n: MAX_GAMES })}</p> : (
        <>
          <ul className="slip-list">{s.map((g) => (
            <li key={g.key} className={`slip-game${ok.includes(g) ? "" : " stale"}`}>
              <span><span className="league">{g.league.name}</span><span className="block">{g.label}</span><span className="fine">{ok.includes(g) ? <>{timeFmt(g.start)} · <Countdown to={closesAt(g, ok.length)} /></> : t("Starts too soon, will be left out")}</span></span>
              <button className="x" aria-label={t("Remove {x}", { x: g.label })} onClick={() => removeKey(g.key)}>×</button>
            </li>))}
          </ul>
          <div className="slip-tools"><span className="fine">{t("Saved automatically in this browser.")}</span><button className="linkish plain fine" onClick={clearSlip}>{t("Clear all")}</button></div>
          <label className="q-field"><span className="fine strong">{t("Follow-up question for the Swarm (optional)")}</span>
            <textarea rows={2} maxLength={QUESTION_MAX} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t("e.g. How much does the back-to-back schedule matter?")} /></label>
          {question.trim() && <p className="fine">{t("Included in the next analysis of this selection at the same tier price. Asking about a selection already researched starts a new analysis, priced by its number of events.")}</p>}
        </>
      )}
      <div className="price"><span>{t("One analysis")}</span><span className="total num">{priceText(ok.length)} IMD</span></div>
      <TierTable n={ok.length} compact />
      <p className="fine">{t("plus Ethereum gas")}</p>
      {gone.length > 0 && <p className="note err" role="status">{t("{n} events passed their research deadline and will be left out: {x}", { n: gone.length, x: gone.map((g) => g.label).join(", ") })}</p>}
      {ok.length > 0 && <p className="fine">{t("Estimated delivery about {m} min after payment", { m: leadFor(ok.length, getLatency()).estimatedDeliveryMin })}</p>}
      <button className="btn primary block" disabled={ok.length === 0} onClick={onCheckout}>{ok.length ? (!PAID_RESEARCH_OPEN ? t("Preview checkout") : ok.length === 1 ? t("Research 1 event for {p} IMD", { p: priceText(1) }) : t("Research {n} events for {p} IMD", { n: ok.length, p: priceText(ok.length) })) : t("Add an event to continue")}</button>
      {s.length > 0 && (
        <form className="save-row" onSubmit={(e) => { e.preventDefault(); saveSelection(name.trim()); setName(""); setSavedMsg(t("Saved to My Research.")); }}>
          <label className="sr" htmlFor="save-name">{t("Name this selection")}</label>
          <input id="save-name" placeholder={t("Name this selection")} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          <button className="btn ghost small" type="submit">{t("Save")}</button>
          <span className="fine" role="status">{savedMsg}</span>
        </form>
      )}
    </div>
  );
}
