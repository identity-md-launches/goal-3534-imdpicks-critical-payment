# IMD PICKS V10: launch on Ethereum Mainnet

Status: **source ready, nothing deployed.** This repository deployed nothing, signed nothing, funded nothing and
activated nothing. IdentityMD's deployer launches the two contracts through the project factory once the remaining
steps (manifest, final independent review) are accepted. The contract addresses, the deployment transaction hashes
and the explorer verification exist only after that, and come from the deployment handoff.

What changed for the launch, and why, is in `ADAPTATION.md` at the repository root.

## 1. What is deployed

| Order | Contract | Source | Constructor argument |
|---|---|---|---|
| 1 | `ImdPicksEscrow` | `src/ImdPicksEscrow.sol` | `verifier` = `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69` |
| 2 | `ImdPicksRefundReserve` | `src/ImdPicksRefundReserve.sol` | `escrow` = the address of contract 1 |

ABI-encoded constructor arguments, as an explorer asks for them:

- `ImdPicksEscrow`: `0x0000000000000000000000003322e6dd06ade8377f1f1bcb766f6133d7b64d69`
- `ImdPicksRefundReserve`: the escrow's address, left-padded to 32 bytes.

Compiler settings (root `foundry.toml`, the only build configuration): solc 0.8.28, EVM version cancun, optimizer
on with 200 runs, `bytecode_hash = "none"`. Runtime: escrow 11,765 bytes, reserve 5,010 bytes.

No new token is created. There is no owner, admin, pause, upgrade, proxy, withdraw or setter in either contract.

## 2. Fixed values (compile-time constants of the escrow)

| What | Value |
|---|---|
| IMD token | `0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7` |
| IdentityMD Intake | `0xa43e6F75ee006411F79Ac1C84120606C2330DE82` |
| Swarm treasury (pinned; must equal `Intake.payTo()` on every payment) | `0x4e0fA57Bde726079356537E2F34d671E9F41ADbc` |
| Developer wallet 1 | `0x83027AD9d0D5374335086c539dADD1db983441B0` |
| Developer wallet 2 | `0xA02c46e76283677Ca4cB7cf152474477C0f40A88` |
| Burn | transfer to `0x000000000000000000000000000000000000dEaD` (IMD has no `burn` and refuses the zero address) |
| Verifier (immutable, constructor) | `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69` |

| Events | Price | Swarm | Burn | Each developer wallet |
|---|---|---|---|---|
| 1-4 | 1 IMD | 0.5 | 0.25 | 0.125 |
| 5-9 | 1.5 IMD | 0.5 | 0.5 | 0.25 |
| 10-14 | 2 IMD | 0.5 | 0.75 | 0.375 |

Numbers chosen for the launch (named constants in `src/ImdPicksEscrow.sol`): the shortest delivery window a payment
may declare is 15 minutes for 1-3 events, 25 minutes for 4-7 and 40 minutes for 8-14
(`MIN_DELIVERY_WINDOW_SMALL`, `_MEDIUM`, `_LARGE`; `minDeliveryWindowFor(events)`). Unchanged: longest window
3 days, verify window 6 hours, reserve top-up 0.5 IMD after a 1-day grace for a no-report refund.

## 3. Treasury and constructor arguments, verified on chain

Read from Ethereum Mainnet at block 26,517,657 (read-only calls; an RPC such as
`https://ethereum-rpc.publicnode.com` returns the same):

| Call | Result |
|---|---|
| `Intake.payTo()` | `0x4e0fA57Bde726079356537E2F34d671E9F41ADbc` = the pinned `SWARM_TREASURY` (an EOA) |
| `Intake.priceOf("job.open@job-1", IMD)` | `500000000000000000` (0.5 IMD = `SWARM_SHARE`) |
| `Intake.callbackGas()` | `200000` |
| `Intake.writer()` | `0x3d3C0Df7C1a17d384545e9D7C8228897bD9625CB` |
| `Intake.owner()` | `0x047F606fD5b2BaA5f5C6c4aB8958E45CB6B054B7` |
| IMD `symbol()`, `decimals()` | `IMD`, `18` |
| code at the verifier and at both developer wallets | 23 bytes each: EIP-7702 delegation (`0xef0100...`) |

To re-check before the launch: `cast call 0xa43e6F75ee006411F79Ac1C84120606C2330DE82 "payTo()(address)" --rpc-url <mainnet RPC>`.
The escrow re-checks it on every payment and reverts, charging nothing, if it ever differs.

## 4. Audit

The audit of the imported code reported 8 findings (4 medium, 3 low, 1 info; no critical or high). Each was
reproduced against the source as it arrived. Disposition, with the detail in `ADAPTATION.md`:

| Finding | Severity | Result |
|---|---|---|
| `f44a20ff` failure reported after a timeout refund is ignored | medium | fixed, tested |
| `01d76ce7` payer-chosen deadline with a 10-minute floor | medium | fixed with per-size floors, tested; residual stated |
| `98720c13` reserve tops up delivered-then-rejected orders | medium | fixed, tested |
| `6809aab2` declared event count is not tied to the body | medium | **open decision for the requester**; its cost to the system is bounded and tested |
| `418b72cc` Intake owner can halt new payments | low | design trust assumption, unchanged |
| `0dfd646d` fork tests pass without running | low | fixed |
| `a252b8a6` second source tree built without `bytecode_hash = "none"` | low | fixed |
| `282eae5f` coverage and trust assumptions | info | recorded |

Trust assumptions that remain, by design:

- The immutable verifier can attest a delivered report (the escrow settles to the fixed recipients) or reject or
  ignore it (the escrow refunds the payer). It can do nothing else and cannot be rotated. If it is silent for
  6 hours, deliveries refund and no burn or reward is paid for them.
- On Mainnet the verifier and both developer wallets carry EIP-7702 delegation code: a call with
  `msg.sender == VERIFIER` can be originated by whatever that delegate contract authorises. Token receipts are
  unaffected.
- The Intake owner sets the job price, `payTo`, the writer and the callback gas. Raising the price above 0.5 IMD or
  changing `payTo` stops new payments (nothing is redirected); escrowed funds stay refundable or settleable.
- The Intake writer reports every outcome before verification.
- The Swarm share (0.5 IMD) is forwarded when the job opens and cannot be returned by the escrow. Only the
  separately funded reserve returns it, and only for outcomes with no report at all.

Tools: the review and the tests in this repository. Slither and Mythril were not available on the build machine and
were not run. A full independent audit reads this result before anything deploys.

## 5. Tests

| Run | Result | Output |
|---|---|---|
| `forge build` | succeeds | |
| `forge test` (offline: unit, fuzz at 1,000 runs, invariant 128 runs x 60 calls, `fail_on_revert`) | 112 passed, 0 failed, 15 skipped (the fork suite) | `docs/validation/contracts-test-results-launch.txt` |
| `FORK_URL=<mainnet RPC> FORK_BLOCK=26517657 forge test --match-path test/ImdPicksEscrow.fork.t.sol` (real IMD token and Intake, local fork, nothing broadcast) | 15 passed | `docs/validation/contracts-fork-results-launch.txt` |
| `contracts/deploy.sh dry` (fork simulation, no key, no broadcast) | two CREATE transactions, every constant read back, about 4.9M gas estimated for both | |

## 6. Website and backend integration

Machine-readable: `contracts/integration.mainnet.json` (addresses are `null` until the launch). ABIs:
`contracts/abi/ImdPicksEscrow.json`, `contracts/abi/ImdPicksRefundReserve.json`; the site's TypeScript ABI
`web/src/engine/abi.ts` is generated from the first.

After the launch, with the addresses from the deployment handoff:

| Where | Setting | Value |
|---|---|---|
| Site build | `VITE_IMD_ESCROW` | the `ImdPicksEscrow` address |
| Site build | `VITE_IMD_ESCROW_BLOCK` | its deployment block |
| Indexer | `ESCROW_ADDRESS`, `START_BLOCK` | the same address and block |
| Indexer | `RESERVE_ADDRESS` | the `ImdPicksRefundReserve` address |
| Indexer | `RPC_URL` | an Ethereum Mainnet RPC |
| Indexer | `KEEPER_PRIVATE_KEY` | the verifier's own key, from the operator's secret store only |

Compatibility with the existing site (`https://imd-picks-you-select-the-ga-e617.imd.site/`), which was not rebuilt
or changed:

- `pay`, `settle`, `refund`, `verifyDelivery`, `rejectDelivery`, every event and every constant the site's
  `verifyEscrow` compares (`MIN_DELIVERY_WINDOW` = 600 included) are unchanged.
- The site computes `deliverBy` as the earliest start minus 2 minutes, with a lead of at least 20 / 30 / 45 minutes:
  at least 18 / 28 / 43 minutes ahead, above the new floors of 15 / 25 / 40. A payment that arrives below the floor
  reverts `BadDeadline` and charges nothing.
- `ImdPicksRefundReserve.eligibility` may now answer `7` (`report-delivered`); answers 0-6 are unchanged. The keeper
  simulates `topUp` first, so an ineligible order costs no gas.
- New read-only helpers: `ImdPicksEscrow.minDeliveryWindowFor(events)` and `ImdPicksRefundReserve.checkEscrow()`.

## 7. Not done, on purpose

- No deployment, broadcast, signature or explorer verification: those belong to the launch.
- Customer payments are not activated (`PAID_RESEARCH_OPEN` stays `false`).
- The refund reserve is not funded. IMD sent to it can only ever leave as a top-up; fund it only in amounts the
  funder accepts never to recover.
- No other website was created, and IMD agent #1927 and its server were not touched.

## 8. Open decision for the requester

Finding `6809aab2`: the escrow prices an order by the event count the payer declares and cannot read the job body.
A payer who understates the count is rejected by the verifier's indexer and refunded the escrowed remainder, having
paid the 0.5 IMD Swarm share, which the reserve no longer returns. Closing it on chain means either a new `pay`
signature (a fixed-shape event list, which the existing site does not send) or letting a count mismatch settle
instead of refund. Neither was done without the requester's word.
