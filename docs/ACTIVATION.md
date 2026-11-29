# IMD PICKS V10.1: production activation guide

> **Launch adaptation.** The contracts are now launched through IdentityMD's project factory: see `docs/LAUNCH.md`
> and `ADAPTATION.md`, which take precedence over this guide where they differ. The sources live at the repository
> root only (`src/`, `test/`, `script/`); `contracts/deploy.sh` and `contracts/test.sh` build from the root with
> `bytecode_hash = "none"`. The verifier is fixed to `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69`
> (`VERIFIER_ADDRESS`, when set, must equal it) and both contracts are always deployed, so `DEPLOY_REFUND_RESERVE`
> is no longer read. The shortest delivery window is 15 / 25 / 40 minutes for 1-3 / 4-7 / 8-14 events.

Payment stays **paused** until every step below is done and signed off. This repository deployed nothing and
sent no transaction. The guide is for the requester's separately authorized deployment. It supersedes the
deployment sections of `docs/OPERATIONS.md` and `docs/PAYMENT_ENGINE.md` where they differ. Those files
described the V7/V8 constants: a 1 IMD flat price, `RESULT_TIMEOUT`, no `VERIFIER_ADDRESS`, and
`DEPLOY_REFUND_RESERVE=true`. All of these are outdated.

## 1. What gets deployed

| Contract | Source | Constructor | Notes |
|---|---|---|---|
| `ImdPicksEscrow` (ENGINE_VERSION 10) | `contracts/src/ImdPicksEscrow.sol` | `verifier`: the archive keeper's address (required, non-zero) | No owner, admin, pause, upgrade, withdraw or setter. Token, Intake, burn address, both wallets, prices and split are compile-time constants. |
| `ImdPicksRefundReserve` (optional) | `contracts/src/ImdPicksRefundReserve.sol` | the escrow deployed in the same run | Separately funded. Pays a refunded payer the 0.5 IMD Swarm share once. No owner and no withdraw. |

### Fixed constants (read back by `Deploy.s.sol` after deployment)

| Constant | Value |
|---|---|
| Chain | Ethereum Mainnet, chain id 1 |
| `IMD` | `0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7` (18 decimals, symbol IMD, verified on chain) |
| `INTAKE` | `0xa43e6F75ee006411F79Ac1C84120606C2330DE82`, action `job.open@job-1`, `priceOf` = 0.5 IMD |
| `BURN` | `0x000000000000000000000000000000000000dEaD`. IMD has no `burn()`, and `transfer(address(0))` reverts. |
| `WALLET_1` | `0x83027AD9d0D5374335086c539dADD1db983441B0` |
| `WALLET_2` | `0xA02c46e76283677Ca4cB7cf152474477C0f40A88` |
| `SWARM_TREASURY` | `0x4e0fA57Bde726079356537E2F34d671E9F41ADbc` (Intake `payTo()` at block 26,517,210). `pay` reverts unless `INTAKE.payTo()` equals it. |
| Prices | 1–4 events 1 IMD; 5–9 events 1.5 IMD; 10–14 events 2 IMD (unchanged from V9) |
| `SWARM_SHARE` | 0.5 IMD for every tier |
| Split on a verified, on-time delivery | 1 IMD: 0.5 Swarm / 0.25 burn / 0.125 / 0.125. 1.5 IMD: 0.5 / 0.5 / 0.25 / 0.25. 2 IMD: 0.5 / 0.75 / 0.375 / 0.375 |
| Refund (failure, late, unverifiable, no report) | price − 0.5 IMD from the escrow (0.5 / 1 / 1.5). Plus 0.5 IMD from the reserve when it is deployed, funded and the order is eligible. |
| Windows | `MIN_DELIVERY_WINDOW` 10 min, `MAX_DELIVERY_WINDOW` 3 days, `VERIFY_WINDOW` 6 h, reserve `TOPUP_GRACE` 1 day, counted from the later of the refund and `submittedAt` + 3 days |

## 2. Values only the requester can provide

| Value | Used by | Notes |
|---|---|---|
| `VERIFIER_ADDRESS` | `deploy.sh` (constructor) | The address of the keeper key that runs `web/server/indexer.ts` and attests artifacts. It can only choose settle-or-refund for a delivered order. It can never move funds elsewhere. |
| `DEPLOYER_ACCOUNT` | `deploy.sh broadcast` | A `cast wallet import` keystore name on the requester's machine. Never put a raw key in the environment. |
| `KEEPER_PRIVATE_KEY` | indexer | The private key of `VERIFIER_ADDRESS`. It pays gas only. Keep it in a secret store, never in this repository. |
| Reserve funding (IMD) | `ImdPicksRefundReserve.fund` | Optional. Funded IMD can only leave as 0.5 IMD top-ups to refunded payers. |
| `ETHERSCAN_API_KEY` | `deploy.sh broadcast` | Optional. Without it, source is verified on Sourcify. |

## 3. Infrastructure

| Component | What | Estimated cost |
|---|---|---|
| Static site | `dist/`, published by the IMD publisher to IPFS/ENS. Rebuild with the `VITE_*` values below. | Included in IMD hosting |
| Indexer + keeper | `node server/indexer.ts` (Node 22.6+) on a small always-on VM (1 vCPU, 1 GB RAM, 10 GB disk for the report archive), behind HTTPS for `VITE_IMD_ARCHIVE_URL` | About US$5–20 per month |
| Ethereum RPC | Any Mainnet JSON-RPC with `eth_getLogs`. The default is `https://ethereum-rpc.publicnode.com`. A paid plan avoids rate limits. | US$0–50 per month |
| Keeper gas | ETH on `VERIFIER_ADDRESS` for `verifyDelivery` + `settle` (about 283k gas per delivered order), `refund` (about 127k) and `topUp` (about 145k) | About 0.0003 ETH per order at 1 gwei, or 0.0057 ETH at 20 gwei |
| Monitoring | Poll `/health` on the indexer (503 when stale or when settle/refund is overdue) | Free tier of any uptime monitor |

## 4. Gas and deployment cost (measured on a Mainnet fork, block 26,517,065)

| Step | Gas | At 1 gwei | At 5 gwei | At 20 gwei |
|---|---|---|---|---|
| Deploy escrow + reserve (script total, forge estimate) | 4,326,784 | 0.0043 ETH | 0.0216 ETH | 0.0865 ETH |
| Customer `approve` (2 IMD) | 55,568 | 0.00006 | 0.0003 | 0.0011 |
| Customer `pay`, 14 events, 7.1 KB body (execution, excluding calldata) | 607,852 | 0.0006 | 0.0030 | 0.0122 |
| Keeper `verifyDelivery` | 81,698 | 0.00008 | 0.0004 | 0.0016 |
| Keeper `settle` | 200,908 | 0.0002 | 0.0010 | 0.0040 |
| `refund` | 127,429 | 0.0001 | 0.0006 | 0.0025 |
| Reserve `topUp` | 144,745 | 0.0001 | 0.0007 | 0.0029 |

Source: `docs/validation/contracts-fork-results-v10.txt` and `docs/validation/deploy-dry-run-v10.txt`. At the time of
the dry run, the forge estimate at the live 0.084 gwei max fee was 0.00036 ETH for the whole deployment. Re-run the dry run
just before deploying.

## 5. Activation checklist (in order; stop at the first failure)

Run every block from the **repository root** in one `bash` shell. Steps that need another directory run in their own
`( cd … && … )` subshell, so the shell always returns to the root. Fill in the variables of step 0 first; each later
step refuses to run (`${VAR:?}`) while a value it needs is missing. Every `cast` call names its RPC explicitly.

```bash
set -euo pipefail
# 0. Configuration. Fill in the values only the requester has; nothing here is a default.
export RPC_URL="https://ethereum-rpc.publicnode.com"   # any Ethereum Mainnet JSON-RPC with eth_getLogs
export ETH_RPC_URL="$RPC_URL"                          # deploy.sh reads ETH_RPC_URL
export VERIFIER_ADDRESS=""                             # the archive keeper's address (constructor; required)
export DEPLOYER_ACCOUNT="imd-deployer"                 # a `cast wallet import` keystore name (broadcast only)
export DEPLOY_REFUND_RESERVE="1"                       # 1 = also deploy the optional reserve, 0 = escrow only
export ESCROW_ADDRESS=""                               # filled in after step 5, from the deploy output
export RESERVE_ADDRESS=""                              # filled in after step 5 when the reserve is deployed
export START_BLOCK=""                                  # the deployment receipt's blockNumber (step 5)
export RESERVE_FUND_WEI=""                             # optional reserve funding, in wei (e.g. 5000000000000000000 = 5 IMD)
export ARCHIVE_URL=""                                  # https URL of the indexer host (step 8), for the site build
IMD=0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7
INTAKE=0xa43e6F75ee006411F79Ac1C84120606C2330DE82
# Tooling: Foundry >= 1.9 and solc 0.8.28. forge installs solc on first use; on a read-only machine download it and
# export FOUNDRY_SOLC=/path/to/solc-0.8.28 (sha256 9a0fb7e0db2c0641dbae1c5cc645dc686820c83af516226abb1c0a2f76636f25).

# 1. Unit, fuzz (1000 runs) and invariant (128 x 60) tests; refreshes contracts/abi/ImdPicksEscrow.json.
( cd contracts && ./test.sh )
# 2. Mainnet-fork tests against the real IMD token and Intake (nothing is broadcast).
( cd contracts && FORK_URL="$RPC_URL" ./test.sh --match-path test/ImdPicksEscrow.fork.t.sol )
# 3. Web, SDK and keeper tests, typecheck and translation coverage.
( cd web && npm ci && node --test tests/*.test.mjs server/indexer.test.mjs && npx tsc --noEmit && npx tsc --noEmit -p server/tsconfig.json && node scripts/i18n-check.mjs )

# 4. Pre-deployment read-back of the live Intake: price 0.5 IMD, stipend >= 100k, payTo = the pinned Swarm treasury.
cast call "$INTAKE" "priceOf(bytes32,address)(uint256)" "$(cast format-bytes32-string job.open@job-1)" "$IMD" --rpc-url "$RPC_URL"
cast call "$INTAKE" "callbackGas()(uint64)" --rpc-url "$RPC_URL"
test "$(cast call "$INTAKE" "payTo()(address)" --rpc-url "$RPC_URL")" = "0x4e0fA57Bde726079356537E2F34d671E9F41ADbc"
#    Dry run on a fork with the real verifier address. No key, no broadcast.
( cd contracts && : "${VERIFIER_ADDRESS:?set VERIFIER_ADDRESS in step 0}" && ./deploy.sh dry )

# 5. AUTHORIZED deployment only: the requester signs with their own keystore.
cast wallet import "$DEPLOYER_ACCOUNT" --interactive    # once, on the requester's machine
( cd contracts && : "${VERIFIER_ADDRESS:?}" && ./deploy.sh broadcast )   # verifies on Sourcify (Etherscan with ETHERSCAN_API_KEY)
#    Now set ESCROW_ADDRESS, RESERVE_ADDRESS and START_BLOCK in step 0 from the printed addresses and the receipt.

# 6. Read back the live constants (expect 10, 5e17, the verifier, the pinned treasury, and the three splits).
: "${ESCROW_ADDRESS:?set ESCROW_ADDRESS from step 5}"
cast call "$ESCROW_ADDRESS" "ENGINE_VERSION()(uint256)" --rpc-url "$RPC_URL"
cast call "$ESCROW_ADDRESS" "SWARM_SHARE()(uint256)" --rpc-url "$RPC_URL"
cast call "$ESCROW_ADDRESS" "VERIFIER()(address)" --rpc-url "$RPC_URL"
cast call "$ESCROW_ADDRESS" "SWARM_TREASURY()(address)" --rpc-url "$RPC_URL"
for n in 1 5 14; do cast call "$ESCROW_ADDRESS" "distributionOf(uint256)(uint256,uint256,uint256,uint256,uint256)" "$n" --rpc-url "$RPC_URL"; done

# 7. Optional reserve funding (irrecoverable by design): approve exactly, then fund.
if [ -n "$RESERVE_ADDRESS" ] && [ -n "$RESERVE_FUND_WEI" ]; then
  cast send "$IMD" "approve(address,uint256)" "$RESERVE_ADDRESS" "$RESERVE_FUND_WEI" --account "$DEPLOYER_ACCOUNT" --rpc-url "$RPC_URL"
  cast send "$RESERVE_ADDRESS" "fund(uint256)" "$RESERVE_FUND_WEI" --account "$DEPLOYER_ACCOUNT" --rpc-url "$RPC_URL"
fi

# 8. Start the indexer/keeper on the always-on host. KEEPER_PRIVATE_KEY is the key of VERIFIER_ADDRESS, exported from
#    a secret store in that host's environment (never written into this repository or this file).
( cd web && : "${START_BLOCK:?}" "${KEEPER_PRIVATE_KEY:?export it from the secret store}" && \
  ESCROW_ADDRESS="$ESCROW_ADDRESS" START_BLOCK="$START_BLOCK" RPC_URL="$RPC_URL" RESERVE_ADDRESS="$RESERVE_ADDRESS" \
  PORT=8080 DATA_DIR=/var/lib/imd-picks node server/indexer.ts )
#    Same-block accounting snapshot from the operator console (prints the block it was read at and reconciles: true).
( cd web && ESCROW_ADDRESS="$ESCROW_ADDRESS" RPC_URL="$RPC_URL" RESERVE_ADDRESS="$RESERVE_ADDRESS" node server/indexer.ts --accounting )

# 9. Rebuild the site against the deployment; payment stays closed (PAID_RESEARCH_OPEN = false).
( cd web && : "${START_BLOCK:?}" "${ARCHIVE_URL:?}" && VITE_IMD_ESCROW="$ESCROW_ADDRESS" VITE_IMD_ESCROW_BLOCK="$START_BLOCK" VITE_IMD_ARCHIVE_URL="$ARCHIVE_URL" npm run build )
```

10. **End-to-end verification on Mainnet, with payment still closed to the public.** From an operator wallet, run one
    order per tier (1, 5 and 14 events) with `sdk.pay` or `cast send`. Confirm on Etherscan:
    - the pinned Swarm treasury `0x4e0fA57Bde726079356537E2F34d671E9F41ADbc` (= Intake `payTo`) received exactly 0.5 IMD per order;
    - after the keeper's `verifyDelivery` + `settle`, the burn address received 0.25 / 0.5 / 0.75, and each wallet received 0.125 / 0.25 / 0.375;
    - `node server/indexer.ts --accounting` (step 8) reports `reconciles: true` for one block, and `#/admin` shows the
      same snapshot block and the three settle legs attributed to their requests.

    Run one refund path as well: either a short `deliverBy` that lapses, or a rejected delivery. Confirm the payer
    receives price − 0.5 and, with a funded reserve, 0.5 more after the grace (a no-report refund: 4 days after
    payment at the earliest).
11. **Research-quality sign-off (release blocker, open).** 0.5 IMD opens the Intake job and funded a historical
    14-bout report, but complete V10 delivery at V9 depth and quality is unverified (`docs/V10_REPORT.md` §1). Before
    opening payment, the requester or the Swarm operator must supply an attributable 0.5 IMD run of a
    production-shaped 14-event brief and a comparable V9 baseline, and sign off that depth and quality match.
12. **Open payment.** Only after steps 10 and 11 are signed off: set `PAID_RESEARCH_OPEN = true` in `web/src/config.ts`
    (a source change, deliberately not an environment variable), rebuild, and publish the new `dist/`.

### Treasury migration

The escrow pins the Swarm treasury (`SWARM_TREASURY = 0x4e0fA57Bde726079356537E2F34d671E9F41ADbc`, the Intake's
`payTo()` read at block 26,517,210). Every `pay` reads `INTAKE.payTo()` and reverts with `SwarmTreasuryChanged`,
charging nothing, if it differs; it also proves the treasury's balance rose by exactly 0.5 IMD. If the Intake owner
moves `payTo` (an authorized migration by IdentityMD), the escrow therefore pauses itself for new orders instead of
redirecting the Swarm share, and the site refuses the escrow at load (`verifyEscrow`: "Intake payTo is …"). Open orders
are unaffected: settle and refund never touch the treasury. To resume, confirm the new treasury with IdentityMD,
change the constant in a new escrow source, re-run steps 1–10 and deploy a new escrow; the old one keeps serving its
open orders until they are final.

### Refund reserve operations

- **Fund in small tranches.** The reserve has no withdraw and can only pay orders of the one escrow fixed at its
  deployment. If that escrow stops taking orders (a treasury migration above, or the Intake priced at 0 or above
  0.5 IMD), every IMD the reserve holds beyond 0.5 per still-eligible old order can never leave. Fund it in tranches
  of about 0.5 IMD × the failures expected per period, and before a planned migration stop funding and let it run
  down. A replacement escrow needs its own, new reserve; the old reserve cannot serve it.
- **Failure args are required.** A no-report refund is topped up only if the Intake still records the request as not
  completed. A Swarm failure completed WITHOUT a callback (status != 0 with empty args, or a callback that reverted
  or ran out of gas) leaves the order with no recorded outcome, and the reserve then refuses it for good
  (`IntakeCompleted`), costing the customer the 0.5 IMD Swarm share. The Intake writer must therefore always send
  failure args `abi.encode(requestId, status, ...)`; alert on every `Completed(status != 0)` for an escrow request
  that the escrow did not record as `OrderFailed`.
- **Slow reports.** A no-report top-up waits until 1 day after the later of the refund and payment + 3 days. Intake
  requests never expire, so a report or refusal later than that can still land on an already topped-up order; the
  reserve cannot take the top-up back (bounded at 0.5 IMD per order).

### Rollback

The escrow has no pause. To stop new orders, set `PAID_RESEARCH_OPEN = false`, rebuild and republish. Open orders
still settle or refund through the permissionless functions, so no funds are stranded. If the Intake raises its
price above 0.5 IMD, `pay` reverts for every tier before any charge (`IntakePriceAboveShare`). Keep payment closed
and contact IdentityMD: a new price needs a new escrow source and deployment.
