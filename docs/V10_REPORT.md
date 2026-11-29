# IMD PICKS V10: payment distribution report (revised in V10.1)

Scope: payment distribution and the components that depend on it. Customer prices are unchanged from V9: 1 IMD for 1–4
events, 1.5 IMD for 5–9, 2 IMD for 10–14, plus gas. Design, sports, languages, intelligence, learning, reports and
infrastructure are unchanged. Nothing was deployed, signed or sent. Payment stays paused (`PAID_RESEARCH_OPEN = false`,
and no `VITE_IMD_ESCROW` is set).

## 1. Pre-implementation check: does 0.5 IMD fund complete Swarm research for up to 14 events?

**Result (corrected in V10.1): 0.5 IMD opens the Intake job and funded a historical 14-bout report. Complete V10
delivery at V9 depth and quality is unverified.** This is recorded as an open **release blocker** (activation step 11 in
`docs/ACTIVATION.md`), pending evidence that only the requester or the Swarm operator can supply. Payment stays paused,
so nothing is sold on the unverified claim. The earlier wording ("yes, nothing blocks it") overstated the evidence and
is withdrawn.

Read on Ethereum Mainnet at block 26,517,065, rechecked at 26,517,210 (public endpoint of record:
`https://ethereum-rpc.publicnode.com`):

| Fact | Value | How |
|---|---|---|
| Intake `priceOf("job.open@job-1", IMD)` | `500000000000000000` (0.5 IMD) | `cast call 0xa43e…DE82 "priceOf(bytes32,address)"` |
| IMD `decimals()` / `symbol()` | 18 / `IMD` | `cast call` |
| Intake `callbackGas()` | 200,000 | `cast call` |
| Intake `payTo()` | `0x4e0fA57Bde726079356537E2F34d671E9F41ADbc` (now pinned in the escrow as `SWARM_TREASURY`) | `cast call` |
| IMD at the burn address `0x…dEaD` | 875.58 IMD | `balanceOf` |

What the evidence establishes:

- **Funding of the job opening.** The Intake sells one job at a flat price per action and asset. `priceOf(action,
  asset)` takes no body size or event-count input, so a 14-event job and a 1-event job open for the same 0.5 IMD.
- **The body fits.** A 14-event body measures 7.1 KB, inside the Intake's 16,384-byte limit (`test_fork_gasFigures`).
- **The fork tests prove payment mechanics only, not research.** `test_fork_V10_tiers_realIntake_settle` opens real
  Intake jobs for 1, 5, 12 and 14 events with exactly 0.5 IMD, but its body is a fixture with `"events":[]`, and the
  delivery is a synthetic callback (`ipfs://bafytier`) with a synthetic attestation (`keccak256("artifacts")`). No
  event was researched and no artifact was fetched. These tests show that funds move correctly; they are no evidence of
  research depth or quality.
- **One historical data point.** A 0.5 IMD Intake job did deliver a 14-bout UFC report (Intake logs at blocks
  26,510,890 and 26,510,925, status 0; recovered copy `artifacts/samples/recovered-ufc-report.v2.json`). Its schema-2
  recovery reports no agents (`agents.reported = false`) and there is no V9 report of the same events to compare it
  with, so it shows that 14 events can be delivered for 0.5 IMD, not that V9 depth and quality are preserved.

What is missing (release blocker, pending the requester or the Swarm operator):

1. An attributable 0.5 IMD run of a production-shaped 14-event brief (the real `jobBody()` output with 14 listed
   events), with its report, agent list and artifacts.
2. A comparable V9 baseline: the same or a similar 14-event selection researched under V9 funding, so depth (agents,
   sources, markets covered) and quality can be compared.
3. A sign-off from the requester or the Swarm operator that the two match.

These require a live paid job, which this round may not run (no live transactions). Until they exist, the site says
only "0.5 IMD opens one Swarm job for your selection" (`web/src/tiers.tsx`), and `PAID_RESEARCH_OPEN` stays false.

Residual risks (stated, not hidden):

- The Intake owner can change the price (`setPrice`). Above 0.5 IMD, `pay` reverts for every tier before any charge.
- The Intake owner can move `payTo` (`setPayTo`). Since V10.1, `pay` then reverts (`SwarmTreasuryChanged`) and charges
  nothing; see "Treasury migration" in `docs/ACTIVATION.md`.
- How much compute the Swarm spends inside a job is not observable on chain.

## 2. What changed

| Area | Change | Files |
|---|---|---|
| Escrow | `SWARM_SHARE = 5e17` for every tier. `splitOf(price)` = 0.5 Swarm, then of the rest 50% burn / 25% wallet 1 / 25% wallet 2, exact in wei. It reverts `NotATierPrice` for any other amount. New `distributionOf(events)` view. `pay` escrows `price − 0.5`. `settle` asserts burn + w1 + w2 == escrow. `ENGINE_VERSION = 10`. | `contracts/src/ImdPicksEscrow.sol` |
| Reserve | `TOP_UP = 5e17` for every tier (replaces `MIN_TOP_UP`/`MAX_TOP_UP`). `coverage()` returns the number of top-ups. The constructor requires ENGINE_VERSION 10 and `SWARM_SHARE == TOP_UP`. | `contracts/src/ImdPicksRefundReserve.sol` |
| Deployment | Reads back all three splits, `SWARM_SHARE` and `VERIFIER`. `deploy.sh` requires `VERIFIER_ADDRESS`. Fixed the outdated `DEPLOY_REFUND_RESERVE=true` instruction (the flag is `1`). | `contracts/script/Deploy.s.sol`, `contracts/deploy.sh` |
| ABI / SDK | ABI regenerated (75 entries). `EXPECTED.SWARM_SHARE` and `ENGINE_VERSION: 10n` are checked against a configured escrow. Reserve SDK verifies `TOP_UP`. | `contracts/abi/ImdPicksEscrow.json`, `web/src/engine/abi.ts`, `sdk.ts`, `reserve.ts` |
| Pricing mirror | `splitOf`, `refundCoverage`, `escrowRefundOf` and the load-time `checkTiers` proof follow V10. | `web/src/engine/pricing.ts` |
| Intake funding | The job brief's funding line states 0.5 IMD, the full Intake price. | `web/src/orders.ts` |
| Customer copy | Payment terms, How It Works disclosures and escrow status say "0.5 IMD pays the Swarm job, whatever the number of events" and "everything except the 0.5 IMD Swarm share is refundable". Five new strings in 9 languages. | `web/src/tiers.tsx`, `pages.tsx`, `escrow.tsx`, `web/src/i18n-ui/v14.ts` |
| Developer dashboard | `#/admin` (signed in) shows the per-tier distribution as three bar charts in IMD, derived from `splitOf`. Wallet rows show 0.125 / 0.25 / 0.375. | `web/src/pages.tsx` |
| Keeper / accounting | The reserve top-up message and test use the fixed 0.5 IMD. Accounting reconciliation is unchanged: paid = Swarm + burn + w1 + w2 + refunds + escrow. | `web/server/indexer.ts`, `indexer.test.mjs` |

Unchanged: the four-transfer legacy checkout (`checkout.tsx`) stays closed behind `PAID_RESEARCH_OPEN`. Its 1 IMD
legs (0.5 / 0.25 / 0.125 / 0.125) already equal the V10 tier-1 distribution.

## 3. Security properties kept

- No owner, admin, pause, upgrade, withdraw, sweep or setter, in either contract (`test_noAdminSurface`).
- Recipients are immutable compile-time constants. The verifier is immutable and can only pick settle-or-refund.
- No duplicate charge: the order id is bound to payer + client id + chain + contract (`OrderExists`). `expectedPrice` must equal the tier price. Approval is exact. There is no re-run.
- No refund race: before `deliverBy` only delivery or failure can happen, after it only a refund. Attestation is possible only inside `VERIFY_WINDOW`, refund of an unverified delivery only after it (`testFuzz_V8_settleXorRefund`, new `testFuzz_V10_refundPlusSwarmIsPrice`).
- No hidden fee: `splitOf` sums exactly to the price and refuses any other amount (`test_V10_splitOf_onlyTierPrices`, `testFuzz_V10_splitOf_rejectsNonTier`). `settle` re-checks the sum.
- Reentrancy lock, balance-delta checks on every transfer, no standing Intake allowance (invariant).

## 4. Verification (actual results, this round)

| Check | Command | Result | Log |
|---|---|---|---|
| Unit + fuzz (1000) + invariant (128 × 60) | `FOUNDRY_SOLC=<solc 0.8.28> contracts/test.sh` | **94 passed, 0 failed**. 5 invariants over 7,680 calls, 0 reverts | `docs/validation/contracts-test-results-v10.txt` |
| Mainnet fork, real IMD + Intake | `FORK_URL=… FORK_BLOCK=26517065 contracts/test.sh --match-path test/ImdPicksEscrow.fork.t.sol` | **10 passed, 0 failed**. Tiers 1/5/14 each fund 0.5 IMD and settle 0.25/0.5/0.75 burn and 0.125/0.25/0.375 per wallet. A 12-event failure refunds 1.5 | `docs/validation/contracts-fork-results-v10.txt` |
| Deployment simulation | `VERIFIER_ADDRESS=0x…0001 DEPLOY_REFUND_RESERVE=1 contracts/deploy.sh dry` | Pre-checks and read-backs pass. 4,326,784 gas | `docs/validation/deploy-dry-run-v10.txt` |
| Web/SDK/keeper tests | `cd web && node --test tests/*.test.mjs server/indexer.test.mjs` | **53 passed, 0 failed** | `docs/validation/web-tests-v10.txt` |
| Typecheck | `npx tsc --noEmit` and `npx tsc --noEmit -p server/tsconfig.json` | clean | none |
| Translations | `node scripts/i18n-check.mjs` | PASS: 643 strings × 9 languages, placeholders kept | none |
| Production build | `npm run build` | ok (one Vite chunk-size warning, as in V9) | none |
| Design probe | `node .imd/reads/skills/design-critic/scripts/taste.mjs` | **16/16 passed** at 320/390/1440 | `docs/validation/taste-results-v10.txt` |
| Browser interactions | Playwright script on the served `dist/` at 390 and 1440 | **36/36 passed** | `docs/validation/web-interaction-v10.txt` |

Independent verification of the three distributions: the same numbers are asserted separately in Solidity unit tests
(`test_V10_tier1_fourEvents_settle`, `test_V9_tier2_fiveEvents_settle`, `test_V9_tier3_fourteenEvents_settle`,
`test_V10_distributionOf_everyEventCount`), in the invariant handler's own ledger (`burnExpected`, `w1Expected`,
Swarm = orders × 0.5), on the real token and Intake on a fork, in the deploy script's read-back, and in the TypeScript
mirror (`tests/pricing.test.mjs`).

The dry run used `0x…0001` as a simulation-only verifier. A real deployment needs the requester's keeper address (see
`docs/ACTIVATION.md`).

## 5. V10.1 revision (reviewer findings)

| Finding | Fix | Evidence |
|---|---|---|
| Swarm funding sign-off cited a job-opening fork test as research evidence | §1 rewritten: job opening funded; V9-depth delivery unverified, recorded as release blocker (activation step 11). Checkout terms now say "0.5 IMD opens one Swarm job for your selection" (9 languages, `web/src/i18n-ui/v15.ts`) | this file §1, `web/src/tiers.tsx` |
| Swarm recipient could change after deployment (Intake `payTo` is owner-settable) | `SWARM_TREASURY` constant; `_submit` reverts `SwarmTreasuryChanged` unless `INTAKE.payTo()` equals it, and checks the treasury's balance rose by exactly 0.5 IMD. `Deploy.s.sol` and `verifyEscrow` read it back | reviewer proof `Proof_4dc28df9a6d7` fails on the old escrow (`0 != 500000000000000000`) and passes now; `test_V10_1_swarmTreasuryChanged_reverts_noCharge`, `testFuzz_V10_1_anyOtherTreasury_reverts`, fork `test_fork_V10_1_pinnedTreasury_and_payToChange_reverts` (real Intake, owner `setPayTo` on the fork) |
| Activation commands could not be followed | `docs/ACTIVATION.md` §5: variables at the repo root, `( cd … && … )` subshells, `--rpc-url "$RPC_URL"` on every `cast` call, `--accounting` step, `${VAR:?}` guards | `bash -n` passes; read-back commands run against Mainnet |
| Dashboard left V10 settle legs unattributed | `engine/legs.ts` `classifyLegs`: escrow legs bound by `OrderSettled` (amount for amount) joined to `OrderPaid` (order → request); direct legs keep the calldata rule; per-engine breakdown shown | `web/tests/revision-v10-1.test.mjs` |
| Escrow checkout skipped the legacy Intake duplicate lookup | `findOnchainDuplicate` runs on load and again at approval and payment; `sdk.escrowPayGate` closes payment while it is pending or failed, or when a legacy request exists (except after an escrow refund) | `web/tests/revision-v10-1.test.mjs` |
| Accounting read counters at different blocks | `sdk.accounting` reads one block, then all 7 counters and the balance at it; the ledger shows the block and reads a fresh snapshot on request | `web/tests/revision-v10-1.test.mjs` |
| On-time unverified report shown as "No report by the deadline" | `sdk.verificationOf`: "Report received. We're checking its files." then "We couldn't verify the report within 6 hours…"; polling continues until verification has an outcome | `web/tests/revision-v10-1.test.mjs` |
| Split charts: hidden tier captions, unequal scales | visible figure captions, fixed label / track / value columns (`.bars.aligned`) | `web/src/charts.tsx`, `web/src/styles.css` |

Contract results this round: **97 passed, 0 failed** (70 escrow unit/fuzz, 11 reserve, 1 invariant suite, 15 fork on
real IMD + Intake at block 26,517,210), `docs/validation/contracts-test-results-v10-1.txt`. Deployment dry run with a
simulation-only verifier `0x…0001`: pre-checks and read-backs pass including the pinned treasury, 4,477,468 gas
(`docs/validation/deploy-dry-run-v10-1.txt`).
