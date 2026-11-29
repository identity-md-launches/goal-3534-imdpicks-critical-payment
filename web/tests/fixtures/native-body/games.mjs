// Synthetic events for offline tests only. These are not schedules or research claims.
const leagues = [
  { id: 0, sport: "UFC", name: "UFC", path: "mma/ufc", teams: false },
  { id: 1, sport: "NHL", name: "NHL", path: "hockey/nhl", teams: true },
  { id: 2, sport: "NFL", name: "NFL", path: "football/nfl", teams: true },
  { id: 3, sport: "NBA", name: "NBA", path: "basketball/nba", teams: true },
  { id: 4, sport: "MLB", name: "MLB", path: "baseball/mlb", teams: true },
  { id: 5, sport: "Football", name: "Premier League", path: "soccer/eng.1", teams: true },
  { id: 9, sport: "Tennis", name: "ATP", path: "tennis/atp", teams: false },
];
const names = [
  ["Fixture Á", "Fixture Б"], ["Fixture Montréal", "Fixture 東京"],
  ["Fixture Γ", "Fixture Δ"], ["Fixture ไทย", "Fixture Lagos"],
  ["Fixture São Paulo", "Fixture München"], ["Fixture 京都", "Fixture Zürich"],
  ["Fixture Świątek", "Fixture 大坂"],
];
export const games = Array.from({ length: 14 }, (_, i) => {
  const league = leagues[i % leagues.length], [away, home] = names[i % names.length];
  const espnId = String(990001 + i);
  return {
    key: `${league.id}:${espnId}:${espnId}`, league, espnId,
    start: "2035-06-05T20:00:00+02:00", title: "Synthetic test fixture",
    label: `${away} at ${home}`,
    competitors: [{ name: away, side: "away" }, { name: home, side: "home" }],
    odds: { provider: "Fixture Book", away: 150, home: -160, details: "Home -1.5", overUnder: 6.5 },
  };
});
