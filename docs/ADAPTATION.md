# ADAPTATION: IMD PICKS V10 contracts, made launchable

This is the requester's own project. The V10 payment escrow and the refund reserve were reused as they are; nothing
was redesigned, no token was added, and no contract was rewritten. Every change below is there because the launch
kind (`evm_contracts`: the project factory deploys both contracts in one transaction and makes no initialization
call) required it, or because a finding of the audit of the imported code reproduced.

Nothing was deployed, broadcast, signed or funded by this work. The launch is deployed by IdentityMD's deployer
through the project factory after the remaining steps are accepted; the contract addresses and transaction hashes
exist only after that (see `docs/LAUNCH.md`).

## What the launch deploys

| # | Contract | Constructor | Argument |
|---|---|---|---|
| 1 | `ImdPicksEscrow` | `constructor(address verifier)` | `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69`, the brief's immutable verifier, as a static address (it is a signer the contract checks, not an owner, so it is not `$owner`) |
| 2 | `ImdPicksRefundReserve` | `constructor(address escrow)` | the address of contract 1 (`$contract:ImdPicksEscrow`) |

Both constructors are nonpayable, take one `address`, call no other contract and require no code anywhere. There
is no owner, admin, pause, mint, proxy, initializer, `DELEGATECALL`, `CALLCODE` or `SELFDESTRUCT` in either
contract, before or after this work, so `$owner` is not used by any constructor. Runtime sizes with the root
configuration (`bytecode_hash = "none"`): escrow 11,765 bytes, reserve 5,010 bytes.

## Changes

| # | File | Change | Why |
|---|---|---|---|
| 1 | `src/ImdPicksRefundReserve.sol` | The constructor no longer requires code at the escrow or reads its getters; it stores the address (zero is refused). The same check moved, unchanged, into `checkEscrow()`, which `fund` and `topUp` run first on every call. | Launch rule: a constructor runs where no other contract is in reach, so it must not call one or require code; "check the live contract on first use instead". A reserve bound to anything but the V10 escrow still accepts and pays nothing. |
| 2 | `src/ImdPicksEscrow.sol` (`onFailure`, `onResult`) | A failure callback, or a status-0 completion without a hash or URI, that arrives after a timeout refund is now recorded (`failStatus`, `reportedAt`, `OrderFailed`), the way a late report already was. No funds move. | Audit finding `f44a20ff` (reproduced). |
| 3 | `src/ImdPicksEscrow.sol` (`pay`, `minDeliveryWindowFor`, three constants) | The shortest delivery window is now 15 minutes for 1-3 events, 25 for 4-7 and 40 for 8-14, instead of 10 minutes for every order. `MIN_DELIVERY_WINDOW` (10 minutes) keeps its name and value. | Audit finding `01d76ce7` (reproduced). |
| 4 | `src/ImdPicksRefundReserve.sol` (`eligibility`, enum value `ReportDelivered = 7`) | An order whose report was delivered on time (`resultHash != 0`) and which then refunded, because the verifier rejected it or did not attest it in 6 hours, is not topped up. | Audit finding `98720c13` (reproduced). |
| 5 | `test/ImdPicksEscrow.fork.t.sol`, `test/utils/Base.sol` | Without `FORK_URL` the fork tests are reported as SKIPPED (`vm.skip`), not PASSED. Four fork tests added for changes 2-4 and the live treasury. | Audit finding `0dfd646d` (reproduced). |
| 6 | `contracts/deploy.sh`, `contracts/test.sh`, `script/Deploy.s.sol`; `contracts/src`, `contracts/test`, `contracts/script` removed | One source tree and one build configuration: the wrappers build from the repository root with the root `foundry.toml`. The script fixes the verifier to the brief's address, always deploys both contracts (escrow first) and creates them from the compiled artifacts. | Audit finding `a252b8a6` (reproduced by reading; see below). |
| 7 | `contracts/abi/ImdPicksEscrow.json`, `contracts/abi/ImdPicksRefundReserve.json` (new), `web/src/engine/abi.ts`, `web/src/engine/reserve.ts` | ABIs regenerated from the root build (the reserve had none); the SDK's list of reserve answers gained `report-delivered`. | Deliverable (ABI), and so the committed ABIs match changes 1-4. |
| 8 | `test/LaunchAdaptation.t.sol` (new), `test/ImdPicksEscrow.t.sol`, `test/ImdPicksRefundReserve.t.sol`, `test/ImdPicksEscrow.invariant.t.sol` | 26 new tests; two existing tests changed with the behaviour they encoded (below); the invariant handler gained a verifier rejection and asserts no top-up ever follows a report or a refusal. | "Every change is tested." |
| 9 | `.gitignore` | `out/`, `cache/`, `broadcast/` | Build output of the root configuration stays out of the tree. |
| 10 | `README.md`, `docs/LAUNCH.md` (new), `docs/ACTIVATION.md`, `docs/validation/contracts-*-launch.txt` (new), `contracts/integration.mainnet.json` (new) | Launch notes, chosen constants, integration configuration, test results. | Deliverables. |

`foundry.toml` and every other build file are untouched. No dependency was added.

### 1. Reserve constructor (launch rule)

Before: `new ImdPicksRefundReserve(escrow)` reverted `NotEscrow` unless `escrow` had code and returned the V10
constants. The factory's checks run a constructor on a chain where the escrow may not exist, where that reverts.
After: the constructor stores the address; `checkEscrow()` is public, makes the identical comparison and is the
first statement of `fund` and `topUp`. It is a view with no state, so there is no flag to set and nothing an
earlier caller can influence. A direct token transfer to a mis-bound reserve cannot be stopped by any contract, and
it can never be paid out, because `topUp` runs the check too.

Tests: `test_launch_reserveConstructor_makesNoCall_checksOnFirstUse`, `..._zeroEscrow_reverts`,
`test_launch_reserve_wrongContract_refusedOnFundAndTopUp`, `test_launch_reserve_realEscrow_passesCheck`,
`test_nonEscrow_refusedOnFirstUse` (was `test_constructor_refusesNonEscrow`, which encoded the constructor check),
and `LaunchRehearsalTest`, which deploys both contracts with CREATE2 in one call on a chain with neither the IMD
token nor the Intake, in both orders, and scans the runtime for size and forbidden opcodes as the launch floor does.

### 2. Finding f44a20ff: an outcome reported after a timeout refund (medium, fixed)

Reproduced against the source as it arrived: refund first, failure second left `failStatus` 0 and the reserve
answered `IntakeCompleted` for good. Fixed as the audit proposed, in the escrow only. `onFailure` records a failure
for an order that is `Refunded` with `reportedAt == 0` and `failStatus == 0` (the only state a timeout refund of a
`Submitted` order leaves): `failStatus` 1 for a refusal, 2 otherwise. `onResult` records `failStatus` 3 for a
completion with no hash or no URI in the same state; before, a non-zero hash with an empty URI was stored as a late
report. The reserve needed no change: it already tops up `failStatus >= 2` at once and refuses 1. Only one outcome
is ever recorded per order, and no callback moves funds.

Not changed, as the audit says it needs a scope decision: when the Intake completes a failure with empty `args` it
makes no callback at all, and when a callback is starved of gas the escrow sees nothing either. The reserve cannot
tell those two apart, so both still end as `IntakeCompleted` (not topped up). Test:
`test_f44a_failureWithoutCallback_stillRefused`.

Tests: the seven `test_f44a_*` tests and `test_fork_launch_failureAfterTimeoutRefund_recorded_toppedUp` (real
Intake, live 200,000 gas stipend).

### 3. Finding 01d76ce7: the payer-chosen deadline (medium, fixed with a floor; residual stated)

Reproduced: a 14-event order paid with `deliverBy = now + 600` and delivered at 601 seconds refunded 1.5 IMD, with
no burn and no developer share. Late-report refunds are a customer protection of the design and stay. What changed
is the floor the payer cannot undercut, per size band of the project's own latency model
(`web/src/engine/deadline.ts`: lead targets of 20 / 30 / 45 minutes for 1-3 / 4-7 / 8-14 events):

| Events | Floor (`minDeliveryWindowFor`) | Site's shortest honest deadline (target minus its 2-minute margin) |
|---|---|---|
| 1-3 | 15 minutes (`MIN_DELIVERY_WINDOW_SMALL`) | 18 minutes |
| 4-7 | 25 minutes (`MIN_DELIVERY_WINDOW_MEDIUM`) | 28 minutes |
| 8-14 | 40 minutes (`MIN_DELIVERY_WINDOW_LARGE`) | 43 minutes |

These three numbers are mine to choose (the brief leaves them open). Each is the target minus 5 minutes: the
site's 2-minute delivery margin plus 3 minutes for signing and inclusion, so the existing site's orders are
accepted; and a validated target is at least 10 minutes above the measured p95 delivery time, so each floor is
above it. `MIN_DELIVERY_WINDOW` stays 10 minutes because the built site's `verifyEscrow` refuses an escrow whose
constant differs (`EXPECTED.MIN_DELIVERY_WINDOW = 600`); it is now a lower bound that every floor exceeds.

Residual, accepted: a Swarm that takes longer than the floor still delivers late and the order refunds. A payment
mined more than about 3 minutes after the site computed the tightest possible deadline reverts `BadDeadline` and
charges nothing.

Tests: the five `test_01d7_*` tests including a fuzz test, `test_fork_launch_shortDeadline_reverts_noCharge`, and
`test_V8_badDeadline_reverts_noCharge` (changed: it encoded the flat 10-minute floor).

### 4. Finding 98720c13: the reserve and delivered reports (medium, fixed)

Reproduced: delivered on time, rejected by the verifier, refunded, topped up at once; net cost to the payer 0, the
reserve down 0.5 IMD, the report public. Fixed in the reserve only, with the option the audit names: an order whose
`resultHash` is set is refused (`ReportDelivered`), whether the verifier rejected it or left it unattested. The
escrow sets `resultHash` only for an on-time delivery with a hash and a URI, so outcomes with no report at all
(Swarm failure, empty result, timeout) are topped up exactly as before. The new enum value is appended, so the
existing values 0-6 keep their meaning for the indexer.

Trade-off the requester should know: a customer whose on-time report really was unretrievable (a broken URI) now
gets the escrowed remainder back but not the 0.5 IMD Swarm share from the reserve. The contract cannot tell that
case from a rejection the payer caused, and the reserve's own rule is to refuse causes a payer can trigger.

Tests: the five `test_9872_*` tests, `test_fork_launch_rejectedDelivery_notToppedUp`, and the invariant handler.

### 5. Finding 6809aab2: the declared event count (medium, reproduced, NOT changed on chain)

Reproduced: `pay(events = 1)` with a body listing 14 events is accepted at 1 IMD. It is left as it is, for these
reasons, and it is the one open decision for the requester:

- The audit names two fixes. The first replaces the opaque body with a fixed-shape list, which changes `pay`'s
  signature: the existing site calls `pay(clientOrderId, events, deliverBy, expectedPrice, body)`, and the brief
  says to preserve compatibility and not to create another website. It would also not be sound for a free-text
  job body, since a label or the objective can name more events than the list has entries.
- The second makes a count mismatch settle instead of refund. The audit says that needs the requester's decision,
  and the requester's own backend already decides the other way: the indexer rejects a mismatched delivery
  (`web/server/indexer.ts`, `rejectDelivery`), and the brief restricts the verifier to its existing functions.
- What a payer gains is bounded by this work: with change 4 a rejected, understated order costs the payer the full
  0.5 IMD Swarm share and the reserve never returns it. 0.5 IMD is the Intake's own public price for one job of up
  to 14 events, so the payer obtains nothing through the escrow that the Intake does not sell at that price.
  Burn and developer shares are still lost on such an order, as they are on any rejected delivery.

Test pinning the bound: `test_6809_understatedCount_rejected_costsSwarmShare_reserveRefuses`.

### 6. Finding 418b72cc: the Intake owner can halt new payments (low, no change)

Reproduces as described, and is the agreed design: the pinned `SWARM_TREASURY` and the price ceiling are what stop
the Swarm share from being redirected or raised. The escrow itself has no pause and no setter; escrowed funds can
always be settled or refunded without the Intake. Existing tests cover it
(`test_V10_1_swarmTreasuryChanged_reverts_noCharge`, `test_intakePriceAboveShare_reverts_noCharge`,
`test_fork_V10_1_pinnedTreasury_and_payToChange_reverts`). Trust assumption: the Intake owner
`0x047F606fD5b2BaA5f5C6c4aB8958E45CB6B054B7` sets `price`, `payTo`, `writer` and `callbackGas`.

### 7. Finding 0dfd646d: fork tests passing without running (low, fixed)

Reproduced: 97 passed, 0 skipped with no `FORK_URL`. Now the offline run reports them as skipped (112 passed,
15 skipped), and with a Mainnet RPC all 15 run.

### 8. Finding a252b8a6: second source tree and build configuration (low, fixed)

Confirmed by reading: `contracts/` had no `foundry.toml`, its scripts set compiler, EVM version and optimizer by
environment and no `bytecode_hash`, the reserve was off by default, and `diff -r src contracts/src` was empty. I did
not rebuild both ways to re-measure the 41 extra bytes. `contracts/src`, `contracts/test` and `contracts/script`
(byte-identical copies) are removed, so a fix can no longer leave a stale copy; `contracts/deploy.sh` and
`contracts/test.sh` keep their names and usage and now run from the root. `script/Deploy.s.sol` accepts
`VERIFIER_ADDRESS` only when it equals the brief's verifier. It creates both contracts from the compiled artifacts
(`vm.getCode`): with `new`, the larger contracts pushed the script itself past 24,576 bytes and `forge build
--sizes` failed. The rehearsal on a Mainnet fork records two CREATE transactions and reads every constant back.

### 9. Finding 282eae5f (info): no change

Its trust assumptions stand and are restated in `docs/LAUNCH.md`: the immutable verifier decides settle or refund
for a delivered order and cannot be rotated; the verifier and both developer wallets are EOAs with EIP-7702
delegation code on Mainnet; the Intake writer decides every outcome before verification.

## What did not change

Prices (1 / 1.5 / 2 IMD), the split (Swarm 0.5; burn 0.25 / 0.5 / 0.75; each developer 0.125 / 0.25 / 0.375), the
IMD token, the Intake, both developer wallets, the pinned Swarm treasury, the burn (a transfer to
`0x000000000000000000000000000000000000dEaD`: the project's existing permanent-burn address, because the IMD token
has no `burn` and reverts on a transfer to the zero address), `pay`'s signature, `settle`, `refund`,
`verifyDelivery`, `rejectDelivery`, the 6-hour verify window, the 3-day maximum window, the reserve's 0.5 IMD
top-up and 1-day grace (its starting point changed in the revision below), every event and every error. The verifier's authority is still exactly `verifyDelivery`
and `rejectDelivery`.

## Revision (reopened findings)

| Finding | File(s) | Change |
|---|---|---|
| `13f34e47` (medium, reproduced) | `src/ImdPicksRefundReserve.sol` | `eligibility` waits `TOPUP_GRACE` after the later of `finalizedAt` and `submittedAt + MAX_DELIVERY_WINDOW` (new constant `ESCROW_MAX_DELIVERY_WINDOW = 3 days`, checked against the escrow). A payer-chosen 15-minute deadline no longer lets the top-up run one day later, before a report the escrow would still accept. Header reworded: a report or refusal more than 4 days after payment can still follow a top-up (Intake requests never expire); closing that fully would remove top-ups for silently dropped jobs, a requester decision. Tests: `test_13f3_*`, `testFuzz_13f3_noTopUpBeforeOuterBound`; two existing tests now warp to `submittedAt + 4 days` instead of `refund + 1 day`. |
| `08afe707` (medium, reproduced) | `web/src/engine/deadline.ts`, `web/tests/engine.test.mjs` | `deliverByFor` caps the deadline at `now + 3 days − 600 s` (`MAX_WINDOW_SLACK_S`), so a browser clock ahead of the latest block no longer produces a deadline `pay` rejects with `BadDeadline`. The pinned test value is updated and a skewed-clock case added. Contracts unchanged. The prebuilt `dist/` is not rebuilt here. |
| `55cc31e8` (low, reproduced) | `src/ImdPicksRefundReserve.sol`, `test/utils/Fixture.sol`, `test/ImdPicksEscrow.fork.t.sol` | `checkEscrow` also requires `WALLET_1`, `WALLET_2`, `BURN`, `INTAKE`, `SWARM_TREASURY`, `VERIFIER` (new constant: the brief's verifier), `MAX_DELIVERY_WINDOW` and `splitOf` of all three tiers to match the brief. The NatSpec now says the guarantee rests on the deployment binding. The test fixture and fork suite deploy the escrow with the brief's verifier (pranked) so the reserve accepts them. Tests: `test_55cc_*` with a look-alike escrow. `contracts/abi/ImdPicksRefundReserve.json` regenerated. |
| `1691d704` (low, reproduced) | reserve header, `docs/ACTIVATION.md` | Documentation only, as the reviewer proposed: the no-callback failure exception is stated, and failure args plus an indexer alert are an operational requirement. Behaviour unchanged (`test_f44a_failureWithoutCallback_stillRefused`). |
| `7c38c4c7` (low, reproduced) | `docs/ACTIVATION.md` | Documentation only: "Refund reserve operations" tells the funder to fund in small tranches and run it down before a migration. No sweep was added, because the brief forbids withdrawals. |

## Checked on Ethereum Mainnet (read-only, block 26,517,657)

Source: an Ethereum Mainnet RPC (the project names `https://ethereum-rpc.publicnode.com`).

- `Intake(0xa43e6F75ee006411F79Ac1C84120606C2330DE82).payTo()` = `0x4e0fA57Bde726079356537E2F34d671E9F41ADbc`,
  equal to the escrow's pinned `SWARM_TREASURY`. It is an EOA (no code).
- `priceOf("job.open@job-1", IMD)` = 0.5 IMD; `callbackGas` = 200,000; `writer` =
  `0x3d3C0Df7C1a17d384545e9D7C8228897bD9625CB`.
- IMD `0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7`: symbol `IMD`, 18 decimals, has code.
- Verifier and both developer wallets: 23 bytes of EIP-7702 delegation code each.

## Results

- `forge build`: succeeds with the root configuration.
- `forge test` with `FOUNDRY_FUZZ_SEED=0xe3e7e8810e6595a060d5192c61089d8da67c7e0707a2b6bc94560ad515764d4a`:
  119 passed, 0 failed, 15 skipped (the fork suite, no network). `docs/validation/contracts-test-results-launch.txt`.
- Fork suite against Mainnet state: 15 passed (block 26,517,657; re-run in the revision at the latest block, about 26517855, with the brief's verifier). `docs/validation/contracts-fork-results-launch.txt`.
- Revision: `node --test --test-name-pattern=deliverBy web/tests/engine.test.mjs` passes (1/1).
- Not run: Slither and Mythril (not provided on this machine), and the full `web/` test suites (they need
  `npm install`; the two `web/` files touched are a generated ABI and one appended label).
