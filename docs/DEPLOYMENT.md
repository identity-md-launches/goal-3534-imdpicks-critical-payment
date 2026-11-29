# IMD PICKS: deployed contracts on Ethereum Mainnet, and their integration

This round integrates the contracts deployed by launch job `0be50153-c313-4f1a-a2ad-ae2051dd66d9` from
<https://github.com/identity-md-launches/launch-3528-imd-picks>. **No contract was deployed, replaced, funded or
called with a transaction by this work, no private key was requested or used, and customer payments stay closed**
(`PAID_RESEARCH_OPEN = false` in `web/src/config.ts`). This file supersedes the "nothing deployed" status in
`docs/LAUNCH.md` and `docs/ADAPTATION.md` (copied unchanged from the launch repository).

## 1. What is deployed

| | Address | Constructor argument |
|---|---|---|
| `ImdPicksEscrow` | [`0xa1988b43DaFB75f25aDFaa6752BdC5d966038E98`](https://etherscan.io/address/0xa1988b43dafb75f25adfaa6752bdc5d966038e98) | `verifier` = `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69` |
| `ImdPicksRefundReserve` | [`0xC93f2CBc2E3C9EF3772aF8A6160ef36422772584`](https://etherscan.io/address/0xc93f2cbc2e3c9ef3772af8a6160ef36422772584) | `escrow` = `0xa1988b43…8E98` |

Both were created in one transaction by the IdentityMD project factory `0xff03410d0fe5fa8f7f59f743de35e333d9857120`
(sender `0xcecc29b0…a551`): tx
[`0x663752c3…1221e`](https://etherscan.io/tx/0x663752c3a7787961cb82bab2344039843db626df6673496ca5c4b9bad591221e),
block **26,517,914** (2026-11-29 02:26:23 UTC), status 1, 4,845,072 gas.

## 2. Verification (read-only, `contracts/verify-deployment.sh`)

Result: **all checks passed** — `docs/validation/deployment-verification-mainnet.txt`. The script:

- builds `contracts/src` (byte-identical to the launch repository's `src/`) with the launch configuration (solc
  0.8.28, cancun, optimizer 200, `bytecode_hash = none`) and compares it with `eth_getCode`: **escrow 11,765 bytes and
  reserve 6,464 bytes, identical outside the immutable slots**. The immutables hold exactly the constructor arguments
  (`VERIFIER` = `0x3322…4d69`, `ESCROW` = `0xa198…8e98`);
- reads the constructor arguments back (`VERIFIER()`, `ESCROW()`), and the reserve's own `VERIFIER()`;
- token, treasury and immutable recipients: `IMD()` on both = `0xD34a99Bc…63B7` (symbol IMD, 18 decimals),
  `INTAKE()` = `0xa43e6F75…DE82`, `SWARM_TREASURY()` = `0x4e0fA57B…ADbc` = the Intake's live `payTo()`, Intake price
  0.5 IMD, `WALLET_1()` = `0x83027AD9…41B0`, `WALLET_2()` = `0xA02c46e7…0A88`, `BURN()` = `0x…dEaD`,
  `ENGINE_VERSION()` 10, `SWARM_SHARE()` 0.5 IMD, reserve `TOP_UP()` 0.5 IMD and `TOPUP_GRACE()` 1 day, and the
  reserve's `checkEscrow()` accepts the escrow;
- **every event count 1–14**: `distributionOf(n)` and `minDeliveryWindowFor(n)` (table below); `priceFor(0)` and
  `priceFor(15)` revert; `MAX_DELIVERY_WINDOW` 3 days, `VERIFY_WINDOW` 6 hours;
- finds the deployment block by bisection of `eth_getCode` and the transaction from that block's receipts.

| Events | Price | Swarm | Burn | Each developer | Minimum delivery window (on chain) |
|---|---|---|---|---|---|
| 1–3 | 1 IMD | 0.5 | 0.25 | 0.125 | 15 min |
| 4 | 1 IMD | 0.5 | 0.25 | 0.125 | 25 min |
| 5–7 | 1.5 IMD | 0.5 | 0.5 | 0.25 | 25 min |
| 8–9 | 1.5 IMD | 0.5 | 0.5 | 0.25 | 40 min |
| 10–14 | 2 IMD | 0.5 | 0.75 | 0.375 | 40 min |

Re-run any time: `contracts/verify-deployment.sh` (needs Foundry; `ETH_RPC_URL` optional).

## 3. Integration

| Area | What it does now | Source |
|---|---|---|
| Configuration | `DEPLOYMENT` (escrow, reserve, verifier, block, tx, factory) is a compile-time constant; `ESCROW` and `RESERVE` derive from it, `ESCROW_FROM_BLOCK` = 26,517,914. No URL, storage or build variable can replace them. | `web/src/config.ts` |
| ABIs | Regenerated from the deployed source (launch repository), including `minDeliveryWindowFor`, `checkEscrow`, `VERIFIER`, reserve answer 7 `report-delivered`. | `contracts/abi/*.json`, `web/src/engine/abi.ts`, `reserve.ts` |
| Checkout | `EscrowCheckout` replaces the preview. It re-reads every constant (now also `VERIFIER` and the three window floors at 1/3/4/7/8/14 events) and refuses a mismatch; the Pay button stays disabled because `PAID_RESEARCH_OPEN` is false. | `web/src/escrow.tsx`, `web/src/engine/sdk.ts` |
| Dynamic deadlines | `deliverBy` = earliest start − 2 min, capped below 3 days, and offered only when it is at least the deployed floor (15/25/40 min) **plus 3 minutes** for signing and inclusion; otherwise the selection is not payable (the contract would revert `BadDeadline` and charge nothing). | `web/src/engine/deadline.ts` |
| Refunds | My Research lists the wallet's escrow orders from the deployment block and offers `refund` (permissionless; pays the payer). A refunded order now shows the reserve's live answer and, when eligible and covered, a "Return the 0.5 IMD Swarm share" button (`topUp`, simulated first). | `web/src/escrow.tsx` (`EscrowOrders`, `ReserveLine`) |
| Report recovery | The public report route resolves an escrow order from its Swarm request (`orderOfRequest`) and the archive fallback is unchanged (`VITE_IMD_ARCHIVE_URL`, set once the backend runs). | `web/src/pages.tsx`, `web/src/swarm.ts` |
| Accounting | `#/admin` (operator signature) reads the escrow's 7 counters and balance at one block, the reserve's funded / topped-up / available / coverage at the same block, and the full event history since the deployment block. | `EscrowLedger` |
| Developer dashboard | New "Deployed contracts" card: addresses, verifier, block, tx, live verification of both contracts, payment status. | `DeploymentCard` |
| Keeper / indexer | Defaults to the deployed escrow, reserve and start block; verifies both at start and refuses on a mismatch. Key from `KEEPER_PRIVATE_KEY_FILE` (preferred) or env; absent = read-only. | `web/server/indexer.ts` |

## 4. Refund limitations (disclosed to customers in the terms)

- **The 0.5 IMD Swarm share is never refunded by the escrow.** It is paid to the Swarm treasury when the job opens.
  The escrow refunds the rest: 0.5 IMD (1–4 events), 1 IMD (5–9) or 1.5 IMD (10–14).
- **The refund reserve is unfunded.** At this round's check `available()` = 0. Until someone funds it, no top-up is
  possible and a refund returns the escrowed part only. The reserve has no owner and no withdraw: IMD sent to it can
  only leave as a top-up.
- The reserve returns the Swarm share only for **no-report outcomes** (Swarm failure, empty result, no report by the
  deadline), and only **one day after the later of the refund and the order's 3-day outer delivery bound**. It never
  returns it after a report that was delivered on time and then rejected or left unattested (`report-delivered`),
  after a refusal, or after a late report.
- When the Intake completes a failure without a callback, or the callback runs out of gas, the escrow sees no outcome;
  the order still refunds the escrowed part after `deliverBy`, but the reserve answers `intake-completed` and does
  not top it up.
- Refunds are pull-based: someone (the customer, or the keeper) must send the `refund` transaction and pay its gas.
- If the verifier is silent for 6 hours after a delivery, the order becomes refundable and no burn or reward is paid.
- Open decision from the launch audit (`6809aab2`): the escrow prices by the declared event count and cannot read
  the job body; an understated count is rejected by the keeper and refunded the escrowed part only.

## 5. Why customer payments stay closed

The brief requires payments to stay disabled until the backend and a genuine end-to-end research delivery are
verified. Neither has happened: the backend in `deploy/` is prepared and tested locally but not hosted, the
verifier's key is with the requester only, and no paid 1-, 5- or 14-event order has been researched, delivered,
attested and settled through the deployed escrow. Opening payment is one line (`PAID_RESEARCH_OPEN = true`) plus a
rebuild, after the release gate in `docs/ACTIVATION.md` is met.
