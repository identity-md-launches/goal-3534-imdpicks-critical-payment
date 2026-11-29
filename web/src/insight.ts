import type { Game } from "./games";

/**
 * Matchup Center data, read live from ESPN's public game summary (the same keyless API the schedules use).
 * Only fields ESPN actually returns are shown; anything missing is reported as not published, never filled in.
 * ESPN serves summaries for team sports only. UFC bouts and tennis matches have no summary route (HTTP 400/404).
 */
const ESPN = "https://site.api.espn.com/apis/site/v2/sports";

export type FormGame = { result: string; opponent: string; atVs: string; score: string; date: string };
export type Form = { team: string; games: FormGame[] };
export type Injury = { team: string; name: string; position?: string; status: string; detail?: string };
export type H2HGame = { date: string; line: string };
export type H2H = { title: string; summary: string; games: H2HGame[] };
export type Summary = { form: Form[]; injuries: Injury[]; h2h: H2H | null; fetchedAt: number };

type RawTeam = { displayName?: string; abbreviation?: string };
type RawL5 = { team?: RawTeam; events?: { gameResult?: string; atVs?: string; score?: string; gameDate?: string; opponent?: RawTeam }[] };
type RawInj = { team?: RawTeam; injuries?: { status?: string; athlete?: { displayName?: string; position?: { abbreviation?: string } }; type?: { description?: string }; details?: { type?: string; detail?: string } }[] };
type RawSeries = { title?: string; summary?: string; events?: { date?: string; statusType?: { completed?: boolean }; competitors?: { team?: RawTeam; score?: string; winner?: boolean }[] }[] };
type RawSummary = { lastFiveGames?: RawL5[]; injuries?: RawInj[]; seasonseries?: RawSeries[]; headToHeadGames?: RawSeries[] };

/** Pure parser, exported for tests. */
export function parseSummary(j: RawSummary, now = Date.now()): Summary {
  const form: Form[] = (j.lastFiveGames ?? []).map((t) => ({
    team: t.team?.displayName ?? "",
    games: (t.events ?? []).slice(0, 5).map((e) => ({ result: e.gameResult ?? "", opponent: e.opponent?.displayName ?? e.opponent?.abbreviation ?? "", atVs: e.atVs ?? "", score: e.score ?? "", date: e.gameDate ?? "" })),
  })).filter((f) => f.team && f.games.length);
  const injuries: Injury[] = (j.injuries ?? []).flatMap((t) => (t.injuries ?? []).map((i) => ({
    team: t.team?.displayName ?? "", name: i.athlete?.displayName ?? "", position: i.athlete?.position?.abbreviation,
    status: i.status ?? i.type?.description ?? "", detail: [i.details?.type, i.details?.detail].filter(Boolean).join(", ") || undefined,
  }))).filter((i) => i.name && i.status);
  const series = (j.headToHeadGames?.[0] ?? j.seasonseries?.[0]) as RawSeries | undefined;
  const h2h: H2H | null = series ? {
    title: series.title ?? "", summary: series.summary ?? "",
    games: (series.events ?? []).filter((e) => e.statusType?.completed !== false && e.competitors?.every((c) => c.score !== undefined && c.score !== ""))
      .slice(0, 5).map((e) => ({ date: e.date ?? "", line: (e.competitors ?? []).map((c) => `${c.team?.displayName ?? "?"} ${c.score}`).join(" · ") })),
  } : null;
  return { form, injuries, h2h: h2h && (h2h.summary || h2h.games.length) ? h2h : null, fetchedAt: now };
}

const cache = new Map<string, { p: Promise<Summary | null>; at: number }>();
/** How long one ESPN summary (form, injuries, lineups) is reused before it is read again. */
export const SUMMARY_TTL = 5 * 60_000;
/** The summary for one team-sport event, reused for SUMMARY_TTL. Individual sports return null (ESPN does not serve them). */
export function summaryOf(g: Game): Promise<Summary | null> {
  if (!g.league.teams) return Promise.resolve(null);
  const k = `${g.league.path}/${g.espnId}`;
  const hit = cache.get(k);
  let p = hit && Date.now() - hit.at < SUMMARY_TTL ? hit.p : undefined;
  if (!p) {
    p = fetch(`${ESPN}/${g.league.path}/summary?event=${g.espnId}`).then(async (r) => {
      if (!r.ok) throw new Error(`ESPN summary HTTP ${r.status}`);
      return parseSummary(await r.json());
    });
    p.catch(() => cache.delete(k));
    cache.set(k, { p, at: Date.now() });
  }
  return p;
}

/** Points from a form string: W=1, D=0.5, L=0. Used for the momentum bar; null when there is no form. */
export const formScore = (f?: Form) => (f && f.games.length ? f.games.reduce((s, x) => s + (x.result === "W" ? 1 : x.result === "D" || x.result === "T" ? 0.5 : 0), 0) / f.games.length : null);

/**
 * Correct names for the line ESPN attaches to an event. In team sports with a points line, `details` is a spread
 * ("BOS -5.5"): NBA/NFL point spread, NHL puck line, MLB run line. In football (soccer), UFC and tennis ESPN puts the
 * favourite's moneyline there ("ARS -150"), which is a price, not a spread. Totals are points, goals, runs, games or rounds.
 */
export function lineLabels(g: Pick<Game, "league" | "odds">) {
  const s = g.league.sport;
  const d = g.odds?.details ?? "";
  const n = Number(/([+-]?\d+(?:\.\d+)?)\s*$/.exec(d)?.[1]);
  const spreadLike = Number.isFinite(n) && Math.abs(n) < 50 && (/\.\d\s*$/.test(d) || ((s === "NBA" || s === "NFL") && Math.abs(n) < 30));
  const spread = !d ? null : !spreadLike ? "Favourite's price" : s === "NHL" ? "Puck line" : s === "MLB" ? "Run line" : s === "Football" ? "Handicap" : "Point spread";
  const total = s === "NHL" || s === "Football" ? "Total goals" : s === "MLB" ? "Total runs" : s === "Tennis" ? "Total games" : s === "UFC" ? "Total rounds" : "Total points";
  return { spread, total };
}
