# IMD PICKS V8: payment security, dynamic deadlines, knowledge engine (2026-11-28)

Continues V7 (job 159c62f6). Nothing was deployed, no transaction was sent, and payments stay paused
(`PAID_RESEARCH_OPEN = false`, `ESCROW = null` in `web/src/config.ts`). Design, domain, branding, languages, reports and
predictions from earlier rounds are unchanged; `artifacts/samples/` and the report archive were not touched.

## 1. Payment security: what changed and why

**The V7 late-delivery bug (audit V-4).** In V7, a report the Intake delivered *after* the 3-day timeout but before anyone
called `refund` was marked Delivered and settled: the customer paid the burn and both developer rewards for a report that
was late, possibly after the events had started. The refund and a late delivery also raced: which one won depended on
which transaction landed first.

**V8 fix (`contracts/src/ImdPicksEscrow.sol`, `ENGINE_VERSION = 8`).**
- `pay(clientOrderId, events, deliverBy, body)`. Each order now has its own deadline, `deliverBy`. The client sets it from
  the dynamic research deadline: the earliest event start minus 2 minutes. The contract bounds it to 10 minutes–3 days
  after payment (`BadDeadline` reverts and nothing is charged).
- The block timestamp decides the outcome; transaction order does not. A verified result reported at or before
  `deliverBy` means Delivered, then `settle` (0.250 burn to 0x…dEaD, 0.125 to each wallet). A failure means Failed, then
  `refund`. Anything after `deliverBy` can only end in a refund. A result reported after the deadline is **Late**
  (status 6): refundable, never settled, kept for the customer and marked late.
- Verified artifacts: a status-0 callback with a zero result hash or an empty URI is recorded as Failed
  (`failStatus = 3`, "unverifiable-artifact"). It is never Delivered.
- If a report arrives after a timeout refund, it is recorded (`lateResultHash`, `OrderDeliveredLate(afterRefund=true)`)
  and no funds move. A replayed callback is ignored.
- Audit trail: `deliverBy`, `reportedAt` and `finalizedAt` per order; the `ordersSettled`, `ordersRefunded` and
  `lateReports` counters; `deliverBy` in `OrderPaid`.
- Unchanged: exactly 1 IMD per order (`orderId` is bound to payer, chain and contract; a duplicate reverts). The
  0.500 IMD for the Swarm is paid to the Intake in the same transaction, with an exact approval that is reset afterwards.
  There is no owner, admin, pause, withdraw or setter. Recipients are compile-time constants, and transfers are checked
  by balance delta behind a reentrancy lock.

**Refund reserve protection (`ImdPicksRefundReserve.sol`).** The reserve tops up the other 0.500 IMD, once per order and
only to the payer, in these cases:
- the Swarm failed (status 2);
- the artifact could not be verified (status 3);
- no report arrived at all. This case is paid only after `TOPUP_GRACE = 1 day` and only while the Intake still records
  the request as not completed.

It refuses refusals (status 1) and late reports (the customer holds the report). It also refuses requests the Intake
completed without the escrow recording an outcome (a starved callback). The new `Ineligible` reasons are `LateReport`,
`GracePending` and `IntakeCompleted`.

**Customer disclosure (checkout, 11 languages).** If the Swarm fails or the report is not delivered by the deadline
(shown as a local time), 0.5 IMD is refundable. A late report stays available, is marked late, and is never charged as
on time. The other 0.5 IMD pays for the Swarm job. The separately funded reserve can return it after a failure or a
missing report while it holds funds. The checkout also shows the estimated delivery time.

**Tests (`bash contracts/test.sh`, `FORK_URL=<mainnet RPC>` for the fork suite): 69 passed, 0 failed.** These include
unit, fuzz (1,000 runs), invariant and 8 mainnet-fork tests against the real IMD token and Intake. Output is in
`docs/validation/contracts-test-results-v8.txt`. New V8 tests:
- `test_V8_lateDelivery_beforeRefund_isLate_refundedNotSettled` (the V7 bug)
- `test_V8_race_refundThenLateReport_recordedNoFunds` (replay included)
- `test_V8_deadlineBoundary_exactSecond`
- `test_V8_badDeadline_reverts_noCharge`
- `test_V8_unverifiableArtifact_isFailure`
- `testFuzz_V8_settleXorRefund` (settle and refund are never both possible; the escrow is released at most once)
- reserve tests `test_V8_lateReport_notToppedUp`, `test_V8_reportAfterTimeoutRefund_notToppedUp` and
  `test_V8_intakeCompletedWithoutEscrowRecord_notToppedUp`

The existing reentrancy, unauthorized-callback, fee-on-transfer, false-return, blocked-recipient and
no-admin-surface tests still pass. On the fork, `test_fork_tokenFacts` verifies IMD decimals 18 and symbol IMD, and
that a transfer to address(0) reverts, which is why the burn goes to 0x…dEaD.

Measured gas on the fork: approve 50,066; pay with 14 events 562,044; Intake.complete including onResult 87,122;
settle 195,816; refund 110,103; reserve topUp 138,000.

**Independent review of the V8 diff (worker self-review; not a third-party audit).**

| ID | Severity | Finding | Status |
|---|---|---|---|
| V8-1 | High | A late delivery settled and charged burn and rewards (V7 V-4) | Fixed, tested |
| V8-2 | High | Refund and late delivery raced on transaction order | Fixed: decided by timestamp against `deliverBy`; fuzzed |
| V8-3 | Medium | The reserve could fully refund a timed-out order whose report later arrived | Fixed: grace period, Intake completion check, `lateResultHash` |
| V8-4 | Medium | A status-0 callback with an empty hash or URI was accepted as a delivery | Fixed: becomes Failed (3) |
| V8-5 | Low | `deliverBy` is chosen by the client, and the contract cannot see event start times | Accepted. A short deadline only risks the customer's own 0.5 IMD (it never touches the reserve). The SDK derives it from the earliest start, and it is part of the job body (`bodyHash`). |
| V8-6 | Low | Validators can move timestamps by seconds around `deliverBy` | Accepted. It only affects reports landing within seconds of the deadline; both outcomes are safe. |
| V8-7 | Info | Struct and ABI changed (`getOrder`, `pay`) | SDK, ABI (`web/src/engine/abi.ts`), indexer and tests are updated |

## 2. Three-hour cutoff removed

`web/src/engine/deadline.ts` replaces `TOO_SOON = 3 h` everywhere it was used. It drives:
- Sports greying and the add-to-selection check;
- the Home featured events;
- the follow-up loader;
- the selection panel, with a per-event countdown and a notice about removed events;
- the matchup "Research closes" row (local time plus a live countdown);
- tutorials and checkout.

The texts are translated in all 11 languages (`web/src/i18n-ui/v10.ts`; `node web/scripts/i18n-check.mjs` passes, 613 strings
× 9 languages).

How the lead time is set:
- It comes from measured Swarm latency: Intake request to callback, per order, from the indexer's new `/latency`
  endpoint. It uses the p95 for the order's size tier over the last 30 days, plus queue wait, a 5-minute final data
  refresh and a 5-minute safety margin.
- The targets of 20, 30 and 45 minutes (1–3, 4–7 and 8–14 events) are used **only when validated**: at least 20
  measured deliveries in the tier, with an estimate that fits inside the target.
- Until then, conservative unvalidated defaults of 60, 75 and 90 minutes apply, and the UI says so.
- No Swarm latency has been measured on a deployed V8 escrow yet. The targets are therefore not validated, and the
  export shows the defaults.

The selection is rechecked before charging (`recheck()`, run on every render of the checkout). An event past its deadline
for the order's size is dropped, and the order's `deliverBy` is set before the earliest start. A late report is never
labelled pre-event: there is the on-chain Late status, the "late" phase in the UI, the report-schema rule, and the
`predictions` table CHECK that `recorded_at < event_start`. Tests in `web/tests/engine.test.mjs` cover 1, 5 and
14-event requests, validation, slow and queued Swarm, stale measurements and the `deliverBy` bounds.

## 3–7. Data, intelligence, markets, reports, learning

- **Knowledge engine (`web/server/knowledge/`, `docs/KNOWLEDGE_ENGINE.md`).**
  - SQLite through the built-in `node:sqlite`, with migrations.
  - Stable participant ids with cross-source aliases.
  - Observations of 9 kinds with source, URL, observed and fetched times and a freshness horizon, deduplicated by
    content hash.
  - Conflict log, ingest-run log with retries and back-off, freshness and missing-data report, read-only API, and a
    scheduler (`--interval-ms`).
  - Immutable `predictions` table (triggers), `settlements` and `model_versions`.
  - **Live run on this machine: 2 passes over 9 leagues across 7 sports. 18 of 18 runs succeeded, storing 61 events,
    86 participants and 61 schedule, 29 odds and 18 result observations. The second pass added 0 duplicates.** Output
    is in `docs/validation/knowledge-ingest-results.txt`. ATP/WTA returned 0 events at the time of the run.
- **Report schema v3 (`web/src/engine/report.ts`).** It covers:
  - event and participant ids, and every outcome of each market;
  - probability with an interval, price, book and observation time;
  - break-even, same-market no-vig, EV and edge;
  - highest probability kept separate from best value;
  - confidence, evidence quality, supporting and opposing arguments, risks, sources, model version and agent
    participation;
  - a verdict: pick, lean, no-pick or probability-only;
  - pre-event or late timing.

  The validator rejects:
  - probabilities that do not sum to 1, or intervals that do not contain the estimate;
  - no-vig taken from mixed books or mixed times, and EV without a price;
  - a pick without positive EV, or one made on weak evidence;
  - unpriced picks, and late reports not labelled late.

  Also in this module: correlation-aware combined probability (independent events multiply; same-event legs are refused),
  Brier, log loss, calibration bins, flat-stake ROI with voids, and a leakage guard. The existing `web/src/backtest.ts`
  (frozen cutoff, out-of-sample holdout, comparison with the market baseline before promotion) is unchanged.

## Requirement status (evidence above; nothing below is claimed beyond it)

| # | Requirement | Status | Evidence / what is missing |
|---|---|---|---|
| 1 | Late-refund bug, races, idempotency, reserve, artifacts, never charge twice | **Completed (source)** | Contract and 69 tests. Not deployed: deploying needs the requester's authorization, a deployer key and ETH for gas. |
| 1 | Token, decimals, Intake, burn verified | Completed | Fork test against chain 1 |
| 2 | 3 h cutoff removed; dynamic deadlines, countdowns, recheck, late handling | **Completed**; targets **not validated** | Validation needs ≥20 real deliveries per tier from a deployed escrow and a running indexer |
| 3 | Persistent databases and scheduled ingestion | **Partial** | Schedules, odds and results run live from ESPN's public site API, whose third-party terms are **unverified**. Statistics, rankings, injuries, lineups and news need licensed feeds (for example Sportradar, Stats Perform, or The Odds API for odds, which needs `ODDS_API_KEY` on a paid plan), plus a host for the DB and scheduler. |
| 4 | Independent Swarm intelligence with real agents | **Blocked in this job** | It runs inside the IdentityMD Swarm through a paid Intake job. Running one is a live transaction, which this job forbids. No agent counts are claimed. |
| 5 | Multi-market research | **Partial** | Schema, maths and validation are done. Prop and alternative-market prices need a licensed odds feed. |
| 6 | Genuine new multi-market sample reports | **Blocked** | Needs a real paid Swarm job (live transaction). No sample was fabricated or reconstructed. |
| 7 | Continuous learning and track record | **Partial** | Immutable store, scoring, leakage guard and the existing frozen-cutoff backtest are in place. Promotion needs settled predictions, and there is not yet an operator to run it. |
| 8 | Customer experience and 11 languages | **Partial** | The deadline, countdown, estimate and late/refund texts are added and translated. The existing matchup, form, H2H, saved selections, favorites, dashboard, tutorials, sharing and downloads are preserved. No browser check ran on this machine. |
| 9 | Production integration | **Partial** | The indexer has a keeper that refunds Late orders, `/latency` and health counts, plus the SDK, ABI and deploy script. Deployment and hosting are outside this job. |
| 9 | Short alias imdpicksai.imd.site / imdpicks.imd.site | **Blocked: no permission** | This job cannot create or rename imd.site names. The IdentityMD plane publishes the export under `imd-picks-you-select-the-ga-e617.identitymd.eth`. An alias needs the plane operator to assign the name to this project. |
| 10 | Acceptance tests | **Partial** | Foundry 69/69, indexer 12/12, engine 10/10, i18n check passed, build and typecheck passed. Browser and visual probes did not run (Chromium could not start: missing `libnspr4.so`). |

## Activation checklist (do not activate before every line is true)
1. The requester authorizes deployment of the V8 `ImdPicksEscrow` (and optionally `ImdPicksRefundReserve`) from
   `contracts/script/Deploy.s.sol`. The script checks every constant, including `ENGINE_VERSION == 8` and the delivery
   windows.
2. Verify both contracts on Sourcify or Etherscan, and re-run `FORK_URL=… bash contracts/test.sh` at the deployment block.
3. Run `web/server/indexer.ts` with `ESCROW_ADDRESS`, `START_BLOCK`, `PORT` and optionally `KEEPER_PRIVATE_KEY`
   (a gas-only key) and `RESERVE_ADDRESS`. Expose `/latency`, `/health` and `/reports` over HTTPS.
4. Fund the reserve if full refunds are promised, and show its balance (the checkout already says "while it holds funds").
5. Place one real 1-IMD order with a test wallet you own. Confirm the delivery, settlement split, burn and archive
   retrieval, then record the latency.
6. Build with `VITE_IMD_ESCROW=<address> VITE_IMD_ARCHIVE_URL=<https indexer>`. Flip `PAID_RESEARCH_OPEN` only after
   step 5 succeeds.
7. Keep the unvalidated 60/75/90-minute defaults until `/latency` has ≥20 deliveries per tier.
