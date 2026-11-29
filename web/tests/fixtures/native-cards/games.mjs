// Synthetic, offline report fields: these are not research or live orders.
const sources = Array.from({ length: 5 }, (_, i) => ({
  url: `https://example.com/source-${i + 1}`, title: `Source ${i + 1}`, accessedAt: "2030-03-31T10:00:00Z",
}));
const base = {
  label: "Away at Home", start: "2030-04-01T12:00:00Z",
  probability: 0.62, bookmakerProbability: 0.55,
  likelyWinner: "Home", winnerProbability: 0.64, confidence: "medium",
  supporting: ["Form from [stats](https://example.com/stats)."],
  opposing: ["Travel from [schedule](http://example.com/schedule)."],
  risks: ["Late [injury](https://example.com/injury) update.", "Ignore [unsafe](javascript:alert) and <script>bad</script>."],
  markets: [
    { market: "moneyline", selection: "Home", probability: 0.62 },
    { market: "moneyline", selection: "Away", probability: 0.38 },
  ], sources,
};
export const games = [
  { ...base, league: "NBA", verdict: "pick", pick: { market: "moneyline", selection: "Home" } },
  { ...base, label: "No-pick game", verdict: "no-pick" },
  { ...base, label: "Probability-only game", verdict: "probability-only" },
  { ...base, label: "Insufficient evidence game", verdict: "insufficient-evidence" },
];
export const fetched = (game) => ({
  url: "https://example.com/report.md", hashOk: true, jsonOk: true, jsonSource: "artifact",
  json: { games: [game] },
});
