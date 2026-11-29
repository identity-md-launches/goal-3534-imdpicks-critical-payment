# Security review: ImdPicksEscrow and its integration (2026-11-28)

**Reviewer:** the worker who wrote the code. This is not a third-party audit, and an external audit is recommended before deployment.
**Scope:**
- `contracts/src/ImdPicksEscrow.sol` and `contracts/src/Interfaces.sol`
- the SDK (`web/src/engine/sdk.ts`), the checkout (`web/src/escrow.tsx`) and the indexer (`web/server/indexer.ts`)
- their interaction with the live IMD token and IdentityMD Intake v2

**Method:**
- line-by-line review against the verified Intake source (Sourcify) and the deployed IMD bytecode
- 36 unit and fuzz tests, 4 invariants (128 runs × 60 calls), and 4 mainnet-fork tests against the real token and Intake
- a 25-step end-to-end run of the SDK and indexer on a local anvil fork

**Result:** no open critical or high findings. Two high-severity design risks were found during the review and fixed before the final code (H-1, H-2).

## Findings

| ID | Severity | Finding | Status | Evidence |
|---|---|---|---|---|
| H-1 | High | **Funds stranded if distribution runs inside the Intake callback.** The Intake gives callbacks a fixed 200,000-gas stipend inside a `try`. A callback that did the three transfers and the string storage could run out of gas. `complete()` would still succeed, and the outcome would never reach the escrow. | Fixed. `onResult`/`onFailure` only record the status and hash (no transfers). The new permissionless `settle()` pays out. | `test_settle_exactDistribution` (delivered=true under 200k); `test_fork_realTokenAndIntake_settle` (real stipend) |
| H-2 | High | **Escrow locked forever when no callback arrives.** The Intake skips the failure hook when the writer sends empty args, the owner can lower `callbackGas`, and the plane may never complete a job. | Fixed. After `RESULT_TIMEOUT` (3 days) a running order is refundable to the payer, callable by anyone. | `test_failureWithoutArgs_noCallback_timeoutRefund`, `test_callbackStarved_timeoutRefund`, `test_refund_beforeTimeout_reverts_afterTimeout_ok` |
| M-1 | Medium | **Order-id squatting or front-running.** With a global client id, an attacker could take a customer's id first. | Fixed. `orderId` includes the payer, `chainid` and the contract address (no cross-deployment replay). | `test_orderId_boundToPayer_noSquatting`, `test_orderId_includesChainAndContract` |
| M-2 | Medium | **Stale callback.** A late result for a failed or refunded request could mark the order delivered. | Fixed. Callbacks act only when `requestId == order.requestId` and the status is Submitted. Anything else emits `CallbackIgnored`. | `test_staleCallback_forOldRequest_ignored`, `test_lateResult_afterTimeoutRefund_ignored` |
| M-3 | Medium | **Token behaviour drift** (a fee on transfer, a `false` return, an upgrade or hook). The IMD token has an owner. | Mitigated. Every pull and every payout is checked by balance delta. Calls are SafeERC20-style. A non-reentrancy guard covers every state-changing entry point. | `test_feeOnTransferToken_rejected`, `test_falseReturningToken_rejected`, `test_reentrancy_*` |
| M-4 | Medium | **Intake price change.** A price above 0.5 IMD would underfund the job, and a price of 0 means it is not sold. | Fixed. `pay` reverts before any charge unless 0 < price ≤ 0.5 IMD. Exactly 0.5 is always sent. | `test_intakePriceAboveShare_reverts_noCharge`, `test_intakeNotSelling_reverts`, `test_intakePriceBelowShare_stillFundsHalf` |
| L-1 | Low | **Standing allowance to the Intake.** | Fixed. The escrow approves exactly 0.5 per request, checks that exactly 0.5 left, and resets any remainder to 0. | invariant `invariant_noStandingApproval` |
| L-2 | Low | **Excessive customer approval.** | The SDK approves exactly 1 IMD and only when short. The contract pulls exactly 1 IMD whatever the approval. | `test_largerApproval_onlyOneImdTaken`, e2e "approveExact approves exactly 1 IMD" |
| L-3 | Low | **Settle with a reverting recipient** (for example if the token blacklists one). | The whole settle reverts atomically. The order stays Delivered and can be settled later. Nothing is half-paid. | `test_failedTransferToRecipient_revertsWholeSettle` |
| L-4 | Low | **Malicious escrow address in site config.** | `verifyEscrow()` reads every constant on chain and the checkout refuses any mismatch. The indexer exits on mismatch. | e2e "verifyEscrow refuses a wrong address" |
| I-1 | Info | **IMD sent directly to the contract is unrecoverable.** There is no sweep, by design: no admin path exists. | Accepted. | `test_noAdminSurface` |
| I-2 | Info | **Trust in the Swarm writer.** The Intake's writer decides success or failure. A compromised writer could release an order to settlement, or force refunds. This trust is inherent to the Swarm. | Documented. | – |
| I-3 | Info | **Swarm half not refundable.** The Intake forwards payment to `payTo` in the same call, and no refund function exists. Refunds return the escrowed 0.5 IMD. | Disclosed in the customer UI in 11 languages. | `render-escrow-results.txt` |
| I-4 | Info | **Superseded: there is no re-run.** Earlier drafts let a failed order re-run, either free (spending the escrow, so no burn or rewards) or customer-paid (1.5 IMD in total). Both broke the fixed price or the fixed allocation. `retry` is removed: a failed or timed-out order refunds 0.5 IMD, and any further research is a new 1 IMD order. | Fixed (review 10ae7931). | `test_failedOrder_cannotBeChargedAgain_byPayerOrAnyone`, invariant `totalPaid == orders x 1e18` |
| I-5 | Info | **Token owner.** IMD is an OFT with an owner who sets LayerZero peers, which affects cross-chain supply. It cannot move the escrow's balance. | Documented. | selector dump |

## Properties checked

- Exact distribution:
  - 1 IMD in
  - 0.5 to the Swarm treasury
  - on success: 0.25 to `0x…dEaD`, 0.125 to W1, 0.125 to W2
  - on failure: 0.5 back to the payer
- Invariants, over random sequences of pay, deliver, fail, settle, refund, time jumps, an attempted `retry` call and unauthorized calls (7,680 calls, 0 reverts):
  - `balance == totalEscrowed`
  - `totalPaid == swarm + burned + w1 + w2 + refunded + escrowed`
  - `w1 == w2`
  - `burned == w1 + w2`
  - recipient balances equal the counters
  - no Intake allowance left open
- No admin surface: no owner, setter, withdraw, upgrade or pause. All recipients and amounts are `constant`.
- Unauthorized access: only the Intake can call the callbacks, and no function can charge an order a second time (there is no `retry`). `refund` always pays the payer, and `settle` always pays the fixed recipients.
- Duplicate charges: a second `pay` for the same order id reverts (`OrderExists`), and the SDK detects this in simulation without gas.
- Malicious inputs: event counts of 0 and 15 or more, an empty body, a body over 16,384 bytes, unknown request ids and unknown orders all revert or are ignored.

## Not covered

- formal verification
- an external audit
- a gas-griefing analysis of the plane's writer
- behaviour after any future upgrade of the Intake address. The escrow hard-codes v2, so a new Intake needs a new escrow.

## Review round 2026-11-28: findings and fixes

| ID | Severity | Finding | Status |
|---|---|---|---|
| R-1 (10ae7931) | High | A recovered order cost the customer 1.5 IMD (paid re-run). | Fixed: `retry` removed. The reviewer's proof fails on the previous tree (1.5e18 != 1e18) and passes now. |
| R-2 (e94b6596) | High | Customer recovery read escrow events in one unbounded `eth_getLogs` range. | Fixed: `windowed` bounded reads, progress kept across retries (`indexer.test.mjs`: 10,000-block limit test). |
| R-3 (70e23bc0) | High | The indexer rejected the Swarm manifest's bare-hex SHA-256. | Fixed: `normHash` / `hashOk` (test: bare SHA-256 verifies, complete=true). |
| R-4 (949d4c5b) | High | `/accounting` served developer totals to anyone over HTTP. | Fixed: 403 for every caller. Operator CLI `--accounting`. |
| R-5 (98d6dc8d) | High | The verified archive could not be retrieved by the website. | Fixed: `/reports/<requestId>[/<artifact>]`, and the site falls back to it (`VITE_IMD_ARCHIVE_URL`) with hash checks. |
| R-6 (beac1770) | Medium | A paused checkout still offered a paid re-run. | Fixed by removal: no re-run control or function exists. |
| R-7 (516bc213) | Medium | The failure page offered actions its order did not allow. | Fixed: `EscrowAttemptStatus` reads the order. |

---

# Final audit, round V (2026-11-28): payment engine V6

**Reviewer:** the worker, applying a smart-contract auditor's method. This is **not a third-party audit.** No external security firm or specialist was available to this job, and an external audit remains a production blocker (`docs/OPERATIONS.md` §10).

**Scope at this commit:**
- `ImdPicksEscrow.sol`, `ImdPicksRefundReserve.sol` (new), `Interfaces.sol` and `Deploy.s.sol`
- the ABI (`contracts/abi/ImdPicksEscrow.json`, unchanged by this round), the SDK (`web/src/engine/sdk.ts`, `reserve.ts`) and the indexer/keeper (`web/server/indexer.ts`)
- every existing test

**Method:**
- threat model per entry point (customer, Intake callbacks, permissionless settle/refund/topUp, token hooks)
- line-by-line comparison with the **verified Intake v2 source** fetched from Sourcify for `0xa43e…de82`
- live reads of the token and Intake on Ethereum Mainnet at block ≈ 26,516,088
- Foundry unit, fuzz, invariant and mainnet-fork tests against the real IMD token and the real Intake

**Result: no open critical or high finding.** Round V found one medium contract issue (V-1) and one medium automation gap (V-2), both fixed with regression tests. It also added the separately funded full-refund option (V-3).

## Round V findings

| ID | Severity | Finding | Status | Evidence |
|---|---|---|---|---|
| V-1 | Medium | **The result callback's requestId was not bound to the completed request.** The Intake's `complete()` checks the first two words of the args only on failure. For status 0 it forwards the writer's `args` unchecked. A writer error (or a compromised writer) completing request A with args naming another customer's still-open request B would have marked B Delivered, and B could have been settled without the Swarm completing it. | Fixed. `onResult` and `onFailure` act only when `INTAKE.requests(requestId)` names this escrow as payer and is already `completed`. `complete` sets that flag before it calls back, so a genuine callback always passes. Measured cost is a warm storage read, and the callback still fits a 100k stipend with a 2 KB URI. | `test_V1_resultArgsNamingAnotherOpenRequest_ignored`, `test_V1_callbackForUncompletedRequest_ignored`, fork `test_fork_V1_resultArgsNamingAnotherRequest_ignored` (real Intake) |
| V-2 | Medium | **Failed orders were not refunded automatically.** The keeper refunded only timed-out orders (`phase === "refund-available"`). An order the Swarm reported Failed waited for the customer to press "Get 0.5 IMD back". | Fixed in `indexer.ts`: the keeper refunds Failed and timed-out orders. | `indexer.test.mjs` "V-2: the keeper refunds a FAILED order without the customer…" |
| V-3 | Info (design) | **Full refund impossible from the escrow alone.** The Intake forwards 0.5 IMD to `payTo` when the job opens and has no refund path. | Added `ImdPicksRefundReserve` (optional, separately funded). For a Refunded order with Intake status 2 (failed) or a timeout, `topUp` pays the payer exactly 0.5 IMD once, from the reserve's own balance. Refusals (status 1) are excluded: an attacker could otherwise submit invalid bodies and move reserve IMD to the Swarm treasury for the price of gas. The reserve has no owner, no withdraw and no setter. It never touches the escrow, the burn share or the developer shares. | 11 reserve unit/fuzz tests, `invariant_reserve`, fork `test_fork_refundReserve_fullRefund`, indexer reserve test |
| V-4 | Low | **Late delivery after the timeout.** If the Swarm reports after 3 days and someone has already refunded, the result is ignored. The customer keeps the report and the 0.5 IMD, and the burn and rewards are forgone. If nobody refunded yet, the delivery wins and settles normally. | Accepted and documented. The customer is never harmed. | `test_lateResult_afterTimeoutRefund_ignored`, `test_refundRace_deliveryAfterTimeoutButBeforeRefund_wins` |
| V-5 | Low | **Starved callback** (the Intake owner lowers `callbackGas`). The write succeeds with `delivered=false`, and the escrow cannot learn the status from storage, because the Intake keeps the status only in its event. | Accepted. The order falls back to the timeout refund. `Deploy.s.sol` refuses a stipend below 100k. | fork `test_fork_starvedCallback_timeoutRefund` (real Intake, owner lowers the stipend on the fork) |
| V-6 | Info | **Intake owner powers:** `setPrice`, `setPayTo`, `setWriter`, `setCallbackGas`, two-step ownership. | Documented trust. A price above 0.5 makes `pay` revert before any charge. A price below 0.5 still funds exactly 0.5 (the Intake forwards `amount` whole). | `test_intakePriceAboveShare_reverts_noCharge`, `test_intakePriceBelowShare_stillFundsHalf` |
| V-8 | Medium (V10.1) | **The final Swarm recipient was mutable.** The escrow fixed the Intake address, but the Intake forwards the 0.5 IMD share to its owner-configurable `payTo`, and the escrow checked only the price and how much left its own account. | Fixed. `SWARM_TREASURY` is a compile-time constant (`0x4e0f…ADbc`, Intake `payTo()` at block 26,517,210). `_submit` reverts `SwarmTreasuryChanged` (the whole payment, so the payer is charged nothing) unless `INTAKE.payTo()` equals it, and proves the treasury's balance rose by exactly the share. `Deploy.s.sol` and `verifyEscrow` read it back. A migration pauses new orders instead of redirecting funds (`docs/ACTIVATION.md`, "Treasury migration"). | reviewer proof `Proof_4dc28df9a6d7` (fails on the V10 escrow, passes now), `test_V10_1_swarmTreasuryChanged_reverts_noCharge`, `testFuzz_V10_1_anyOtherTreasury_reverts`, fork `test_fork_V10_1_pinnedTreasury_and_payToChange_reverts` |
| V-7 | Info | **Monitoring:** `/health` always answered 200. | Fixed. `/health` answers 503 when stale and reports `deliveredUnsettled`, `refundDue`, `reportsPending`, `keeperErrors` and `ignoredCallbacks`. | `indexer.test.mjs` "health: 503 when stale…" |

## Requirement-by-requirement verification

| Requirement | Result | How |
|---|---|---|
| Exactly 1 IMD per analysis of 1–14 events | ✔ | `pay` pulls `PRICE` = 1e18 and proves the balance delta. Event counts 0 and ≥ 15 revert. Invariant `totalPaid == orders × 1e18`. |
| 0.500 genuine Swarm funding | ✔ | 0.5 IMD is approved to the real Intake, `requestWithFailure` forwards it to `payTo`, and the spent delta is checked. Fork test: treasury +0.5. |
| 0.250 verified permanent burn | ✔ | Transfer to `0x…dEaD`. IMD has no `burn()` and reverts on `address(0)` (fork test). The recipient delta is checked. |
| 0.125 to wallet 1, 0.125 to wallet 2 | ✔ | Constants. `settle` pays both in one call. Fork test with the real token: +0.125 each. |
| Exact automatic distribution | ✔ | `settle` is permissionless, and the keeper calls it on Delivered. Invariant: `burned == w1 + w2` and `w1 == w2`. |
| Immutable recipients | ✔ | `constant`, with no setter or admin (`test_noAdminSurface`, reserve `test_noAdminSurface`). |
| Token decimals | ✔ | 18, checked live, in the fork test, and in `Deploy.s.sol`. |
| Intake compatibility | ✔ | ABI and selectors checked against the verified source. The real `requestWithFailure`, `complete` and failure hook were exercised on the fork. |
| No unauthorized withdrawals or hidden fees | ✔ | The only outflows are `_send` to `BURN`/`WALLET_1`/`WALLET_2` in `settle`, to `payer` in `refund` and `topUp`, and the 0.5 to the Intake in `pay`. Invariant: `balance == totalEscrowed`. |
| No backdoors | ✔ | No owner, `delegatecall`, `selfdestruct`, upgrade or arbitrary call. The token address is a constant. |
| Reentrancy | ✔ | `nonReentrant` on `pay`, `settle`, `refund`, `fund` and `topUp`. Effects come before interactions. Token-hook reentrancy tests cover escrow and reserve. |
| Replay and duplicate payments | ✔ | `orderId = keccak256(chainid, contract, payer, clientOrderId)`, and a second `pay` reverts `OrderExists`. The SDK derives `clientOrderId` from the selection, and the reserve pays at most once per order. |
| Conditional escrow, timeout refunds, failed-job recovery | ✔ | 0.5 IMD is held until the outcome. Failed or no callback for 3 days → refund to the payer. The keeper does it automatically (V-2). |
| Free report retrieval retries | ✔ | The indexer retries with back-off at no charge. The browser falls back to the verified archive. |
| Never consume developer or burn reserves for another job, and never charge more than 1 IMD | ✔ | There is no `retry`. Invariants hold the split and 1 IMD per order. The reserve spends only its own funds. `invariant_reserve`: no customer is ever returned more than they paid. |
| Recoverable 0.500 disclosed | ✔ | Customer copy in 11 languages (unchanged): "If the Swarm fails or sends no report within 3 days, 0.5 IMD is refundable. The other half pays for the Swarm job as it starts." |
| Report download, hashes, storage, wallet recovery, receipts | ✔ (source + offline tests) | `indexer.test.mjs` (manifest, bare SHA-256, archive API, windowed recovery) and the e2e record in `docs/validation/engine-e2e-results.txt`. A live report through a deployed escrow is not verified (not deployed). |

## Previous findings re-verified at this commit

| Finding | Still corrected | Test that proves it (passing in `docs/validation/contracts-test-results.txt` / `indexer-test-results.txt`) |
|---|---|---|
| H-1 distribution inside the callback | ✔ | `test_settle_exactDistribution`, `test_fork_realTokenAndIntake_settle` |
| H-2 escrow locked without a callback | ✔ | `test_failureWithoutArgs_noCallback_timeoutRefund`, `test_callbackStarved_timeoutRefund`, `test_fork_starvedCallback_timeoutRefund` |
| M-1 order-id squatting | ✔ | `test_orderId_boundToPayer_noSquatting`, `test_orderId_includesChainAndContract` |
| M-2 stale callback | ✔ | `test_staleCallback_afterFailure_ignored`, `test_lateResult_afterTimeoutRefund_ignored` |
| M-3 token drift | ✔ | `test_feeOnTransferToken_rejected`, `test_falseReturningToken_rejected`, `test_reentrancy_*` |
| M-4 Intake price | ✔ | `test_intakePriceAboveShare_reverts_noCharge`, `test_intakeNotSelling_reverts` |
| L-1 standing allowance | ✔ | `invariant_noStandingApproval` |
| R-1 1.5 IMD re-run | ✔ | `test_failedOrder_cannotBeChargedAgain_byPayerOrAnyone`, `test_fork_refusedOrder_onlyRefund_noSecondCharge` |
| R-2…R-5 indexer and archive | ✔ | `indexer.test.mjs` (11/11 pass) |

## Test totals (this commit)

- **Foundry: 61/61 pass.**
  - escrow: 41 unit and fuzz tests, 1000 runs each
  - reserve: 11 unit and fuzz tests
  - invariants: 5, at 128 runs × 60 calls = 7,680 calls, 0 reverts
  - mainnet-fork tests: 8, against the real IMD and the real Intake
- **Indexer: 11/11 pass.**
- Typecheck (web and server): clean. i18n: 607 strings × 9 languages pass.

## Residual risks (not fixable in this repository)

- **Writer trust:** the Swarm writer decides success or failure (I-2). V-1 narrows a writer mistake, but a compromised writer can still deliver a bad report for a real request.
- **No external audit and no formal verification.**
- **Intake owner powers (V-6).** A new Intake needs a new escrow.
- **Reserve griefing on status 2:** an attacker who could reliably make the Swarm *fail* (not refuse) their own job could move reserve IMD to the Swarm treasury, at about 0.7M gas per order. It is bounded by the reserve's balance, gives the attacker no profit, and is disclosed.


## V8 round (2026-11-28)

See [`V8_REPORT.md`](V8_REPORT.md), section 1. Findings V8-1 to V8-7: the late-delivery settlement (V7 V-4, now fixed), the refund race, reserve protection, unverifiable artifacts, client-chosen deadline bounds, timestamp tolerance, and the ABI change. Tests: `docs/validation/contracts-test-results-v8.txt` (69/69).
