# Knowledge engine (web/server/knowledge)

**Requirements.** Node 22.5+ (uses the built-in `node:sqlite`; this machine ran Node 24.21). There are no extra
dependencies.

**Run it.** From `web/`:
- One pass: `node server/knowledge/ingest.ts --once --db=./imd-picks-data/knowledge.db`
- Scheduler and API: `node server/knowledge/ingest.ts --interval-ms=900000 --port=8788`. The API is read-only:
  `/k/health`, `/k/events?sport=nhl&days=7`, `/k/events/<id>`, `/k/freshness`.

**Storage.** `migrations/001_init.sql` is applied once and recorded in `schema_migrations`. The tables are:
- `sources`, which records each source's permission status;
- `participants` and `participant_aliases`, for stable ids across sources;
- `events` and `event_participants`;
- `observations`, typed as schedule, stats, ranking, injury, lineup, odds, result, news or performance;
- `conflicts` and `ingest_runs`;
- `predictions` (immutable, pre-event only), `settlements` and `model_versions`.

**Reliability.** Fetches time out after 20 s and are tried 3 times with exponential back-off. Each league is isolated,
and a failure is recorded in `ingest_runs` rather than thrown. Observations are deduplicated by kind, entity, source and
content hash. Disagreeing start times are logged in `conflicts`. Each kind has a freshness horizon (odds 15 min,
lineups 30 min, injuries 6 h, …), and `/k/freshness` lists missing or stale kinds per upcoming event.

**Sources.**
- `espn-site` (live): schedules, records, odds where ESPN carries them, and results. It is public and unauthenticated,
  but its terms for server-side third-party use are **not verified**. Confirm them or license a feed before production.
- `the-odds-api`: odds for all markets. It needs `ODDS_API_KEY` (paid plans for volume) and has not been run.
- Not connected: statistics, rankings, injuries, lineups, goalies and news at production quality. These need a licensed
  provider such as Sportradar or Stats Perform, chosen and paid for by the requester.

**Hosting.** Any always-on Node host with a persistent disk works, for example a small VM or container with a volume
for the DB. Back the DB up daily. Run the escrow indexer alongside it.
