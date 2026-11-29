/**
 * Source adapters. Each declares its permission status; nothing is labelled "permitted" that has not been verified.
 * - espn-site: ESPN's public, unauthenticated site API, which the website already reads in the browser. Its terms
 *   for third-party server-side use are NOT verified: confirm or license before production (see docs/KNOWLEDGE_ENGINE.md).
 * - the-odds-api: licensed odds feed, needs ODDS_API_KEY (paid plans for volume). Not run without a key.
 */
export type League = { sport: string; league: string; path: string };
export const LEAGUES: League[] = [
  { sport: "ufc", league: "UFC", path: "mma/ufc" },
  { sport: "nhl", league: "NHL", path: "hockey/nhl" },
  { sport: "nba", league: "NBA", path: "basketball/nba" },
  { sport: "nfl", league: "NFL", path: "football/nfl" },
  { sport: "mlb", league: "MLB", path: "baseball/mlb" },
  { sport: "football", league: "Premier League", path: "soccer/eng.1" },
  { sport: "football", league: "UEFA Champions League", path: "soccer/uefa.champions" },
  { sport: "tennis", league: "ATP", path: "tennis/atp" },
  { sport: "tennis", league: "WTA", path: "tennis/wta" },
];
export const SOURCES = [
  { id: "espn-site", name: "ESPN site API (public, unauthenticated)", url: "https://site.api.espn.com/apis/site/v2/sports/", permission: "public-terms-unverified" },
  { id: "the-odds-api", name: "The Odds API", url: "https://api.the-odds-api.com/v4/", permission: "licensed-with-key", needsKey: true },
];
export const espnScoreboardUrl = (l: League, ymd?: string) => `https://site.api.espn.com/apis/site/v2/sports/${l.path}/scoreboard${ymd ? `?dates=${ymd}` : ""}`;

type Json = Record<string, any>;
export type Parsed = {
  /** "ok": events parsed; "empty": the provider returned no events (a real empty scoreboard); "unsupported": the
   *  provider returned events but none had a recognised competition shape (ingestion health must flag it). */
  shape: "ok" | "empty" | "unsupported"; envelopes: number;
  events: { key: string; name: string; startAt: number; status: string; venue?: string;
    sides: { key: string; name: string; short?: string; kind: string; side: string; record?: string; score?: string; winner?: boolean }[];
    odds?: Json; final: boolean }[];
};
/** ESPN scoreboard JSON -> normalized events. Team sports and individual sports (UFC cards, tennis draws) alike. */
export function parseEspn(j: Json, l: League): Parsed {
  const out: Parsed["events"] = [];
  const seen = new Set<string>();
  const envelopes: Json[] = Array.isArray(j?.events) ? j.events : [];
  for (const ev of envelopes) {
    // Team sports and UFC cards carry event.competitions; ESPN's ATP/WTA tournaments carry their matches in
    // event.groupings[].competitions (one grouping per draw: singles, doubles...). Read both.
    const grouped: Json[] = (Array.isArray(ev.groupings) ? ev.groupings : []).flatMap((g: Json) => (Array.isArray(g?.competitions) ? g.competitions : []));
    const direct: Json[] = Array.isArray(ev.competitions) ? ev.competitions : [];
    const comps = direct.length || grouped.length ? [...direct, ...grouped] : [ev];
    for (const c of comps) {
      const sides = (c.competitors ?? []).map((x: Json, i: number) => {
        const who = x.team ?? x.athlete ?? {};
        return { key: String(who.id ?? x.id ?? `${ev.id}-${i}`), name: String(who.displayName ?? who.fullName ?? who.name ?? "?"), short: who.abbreviation ?? who.shortName,
          kind: x.team ? "team" : "athlete", side: String(x.homeAway ?? (i === 0 ? "a" : "b")), record: x.records?.[0]?.summary, score: x.score !== undefined ? String(x.score) : undefined, winner: x.winner };
      });
      if (sides.length < 2) continue;
      const st = c.status?.type ?? ev.status?.type ?? {};
      // Deduplicated by provider, tournament (envelope) and competition id.
      const key = String(comps.length > 1 || (c.id !== undefined && String(c.id) !== String(ev.id)) ? `${ev.id}-${c.id}` : ev.id);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, name: sides.map((s: { name: string }) => s.name).join(" vs "), startAt: Date.parse(c.date ?? ev.date),
        status: String(st.name ?? "unknown"), venue: c.venue?.fullName, sides, odds: c.odds?.[0], final: !!st.completed });
    }
  }
  const events = out.filter((e) => Number.isFinite(e.startAt));
  return { events, envelopes: envelopes.length, shape: events.length ? "ok" : envelopes.length ? "unsupported" : "empty" };
}
