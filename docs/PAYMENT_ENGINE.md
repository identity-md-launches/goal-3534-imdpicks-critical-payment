# IMD PICKS payment engine: integration guide

> **Deployment and activation:** follow [`docs/ACTIVATION.md`](ACTIVATION.md) (V10.1). Where this guide's "Going live"
> or deployment notes differ, they are outdated.

Source only. **Nothing was deployed, signed or sent.** The live site keeps using the existing checkout, and paid research stays paused (`PAID_RESEARCH_OPEN = false`), until a separately authorized deployment completes the steps in "Going live" below.

## Verified facts (read-only, Ethereum Mainnet, chain id 1, block ≈ 26,515,633, 2026-11-28)

| Fact | Value | How verified |
|---|---|---|
| IMD token | `0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7`, `decimals()` 18 | `cast call`, and `test_fork_tokenFacts` |
| Token type | OpenZeppelin v5 ERC-20 inside a LayerZero OFT, with an owner (`0x047F…54B7`) | selector dump of the deployed code |
| Burn mechanism | No `burn()`/`burnFrom()`. `transfer(address(0))` reverts with `ERC20InvalidReceiver`, so the permanent burn is a transfer to `0x…dEaD`, which no key controls (it held 875.58 IMD) | fork test |
| Permit | No `DOMAIN_SEPARATOR()`, so there is no EIP-2612 permit. The approval is a separate transaction for exactly 1 IMD | fork test |
| Swarm Intake v2 | `0xa43e6F75ee006411F79Ac1C84120606C2330DE82`, source verified on Sourcify (solc 0.8.26) | Sourcify v2 API |
| Intake price | `priceOf("job.open@job-1", IMD)` = **0.5 IMD**, so the 0.500 IMD share covers exactly one job | `cast call` and fork test |
| Intake mechanics | `requestWithFailure` pulls the amount with `transferFrom` and forwards it straight to `payTo` (`0x4e0f…ADbc`), keeping nothing. `complete()` by the `writer` (`0x3d3C…25CB`) calls the payer's result selector (status 0), or its failure selector (status 1 refused, 2 failed), once, with a fixed 200,000-gas stipend and the result recorded as `delivered` | Intake source |
| Body limit | 16,384 bytes. The existing brief is 5.1 / 5.7 / 7.1 KB for 1 / 5 / 14 events | Intake source; previous round's measurements |

## Architecture

```
customer ──approve(1 IMD exact)──▶ IMD
customer ──pay(clientOrderId, events, body)──▶ ImdPicksEscrow
             │ transferFrom 1 IMD (balance delta must be exactly 1e18)
             │ approve Intake 0.5 → Intake.requestWithFailure(job.open@job-1, body, onResult, onFailure, IMD, 0.5)
             │ (0.5 IMD forwarded to the Swarm treasury in the same tx; 0.5 IMD stays in escrow)
Swarm writer ──Intake.complete()──▶ escrow.onResult  → Delivered ──settle() (anyone)──▶ 0.25 dEaD, 0.125 W1, 0.125 W2
                                  └▶ escrow.onFailure → Failed ──refund() (anyone, pays payer) (no re-run: nothing more is ever charged)
no callback within 3 days ─────────────────────────────▶ refund() opens (timeout)
```

The payment and the Swarm submission are atomic: one transaction both charges 1 IMD and opens the job, or reverts and charges nothing. Settlement is conditional: the burn and the developer rewards happen only after the Swarm has delivered. Full atomic settlement in the payment transaction is not compatible with real Swarm funding, because the outcome is only known later. The Intake gives the callback 200k gas, so distributing inside the callback would risk an out-of-gas failure that strands the funds. The callback therefore only records the outcome, and `settle()` pays out.

### State machine (`ImdPicksEscrow.Status`)

| From | Event | To | Funds |
|---|---|---|---|
| None | `pay` (customer) | Submitted | 1 IMD in; 0.5 to the Swarm; 0.5 escrowed |
| Submitted | `onResult` (Intake only, current request only) | Delivered | – |
| Submitted | `onFailure` (Intake only) | Failed | – |
| Submitted, 3 days without a callback | `refund` (anyone) | Refunded | 0.5 back to the payer |
| Delivered | `settle` (anyone) | Settled | exactly 0.25 burned, 0.125 to W1, 0.125 to W2, always |
| Failed | `refund` (anyone) | Refunded | 0.5 back to the payer |

Settled and Refunded are final. There is no `retry`: an order is one Swarm job and one charge of exactly 1 IMD (a customer who wants the research again after a refund opens a new 1 IMD order). A late or stale callback (a result after a failure or after a timeout refund, or an unknown request) is recorded as `CallbackIgnored`, never reverted.

### Unique order IDs, idempotency, replay and duplicates

- `orderId = keccak256(chainid, escrow, payer, clientOrderId)`. Because the payer is part of it, nobody can occupy another customer's id. Because the chain and contract are part of it, an id cannot be replayed on another deployment.
- The SDK derives `clientOrderId` from the selection's stable key (sorted event identities and the question, the same `slipId` as the existing duplicate key) plus an attempt number. The same selection therefore maps to the same order, and a second `pay` reverts with `OrderExists`. It is simulated first, so it costs no gas. A new attempt opens only after a refund.
- Recovery needs no browser storage: `findOrder()` re-derives the ids from the chain, and `paidFromReceipt(txHash)` recovers an order from a transaction hash.

## Files

| Path | What |
|---|---|
| `contracts/src/ImdPicksEscrow.sol` | the contract: no owner, no admin, all constants |
| `contracts/src/Interfaces.sol` | minimal IMD and Intake interfaces |
| `contracts/test/*.t.sol` | unit, fuzz, invariant and mainnet-fork tests, with a faithful Intake model in `test/utils/Mocks.sol` |
| `contracts/script/Deploy.s.sol` | deployment script for future authorized use: checks chain 1, decimals, Intake price ≤ 0.5 and callback stipend, then deploys |
| `contracts/test.sh` | reproducible build and test. Writes `contracts/abi/ImdPicksEscrow.json` |
| `contracts/abi/ImdPicksEscrow.json` | the ABI |
| `web/src/engine/abi.ts` | the same ABI as a typed TS constant (`node web/scripts/gen-abi.mjs`) |
| `web/src/engine/sdk.ts` | TypeScript SDK (viem): `verifyEscrow`, `quote`, `approveExact`, `pay`, `paidFromReceipt`, `findOrder`, `getOrder`, `swarmProgress`, `settle`, `refund`, `orderOfRequest`, `ordersByPayer` (bounded `windowed` log reads from `VITE_IMD_ESCROW_BLOCK`), `requestBlockOf`, `phaseOf`, `accounting`, `escrowEvents` |
| `web/src/escrow.tsx` | React: `EscrowCheckout` (customer), `EscrowStatus` (pure status view), `EscrowLedger` (admin accounting) |
| `web/server/indexer.ts` | Node backend: durable, idempotent indexer, report retrieval and storage, optional keeper, read-only HTTP API |

The contract repository has no `foundry.toml` and no `lib/`: build configuration is out of scope for this job. `contracts/test.sh` passes the compiler settings as environment variables (solc 0.8.28, cancun, optimizer 200), and the tests declare the cheatcodes they use (`test/utils/Base.sol`) instead of vendoring forge-std.

## Commands

```bash
cd contracts && ./test.sh                                                     # unit + fuzz (1000 runs) + invariant (128×60); fork tests skip
cd contracts && FORK_URL=https://ethereum-rpc.publicnode.com ./test.sh        # also runs the 4 mainnet-fork tests (local fork, nothing broadcast)
cd web && node scripts/gen-abi.mjs                                            # refresh the TS ABI after a contract change
cd web && npx tsc --noEmit -p server                                          # typecheck the indexer
ESCROW_ADDRESS=0x… START_BLOCK=… RPC_URL=… node web/server/indexer.ts --once  # one indexer pass (Node ≥ 22.6, run from the repo root after `cd web && npm ci`)
```

## Website integration

- `web/src/config.ts`: `ESCROW` is `null` in this export. Build with `VITE_IMD_ESCROW=<deployed address> npm run build` to switch the checkout to `EscrowCheckout`. Before offering payment, the checkout calls `verifyEscrow()`, which reads every constant of that contract (token, Intake, burn address, both wallets, all amounts, the timeout) and refuses the contract if any value differs. A wrong or malicious address can therefore never take payment.
- Customers see the selected events, their IMD balance, 1 IMD, the estimated gas, the payment status (Payment → Swarm research → Report), the order and Swarm task ids, an "Open the report" link to the existing `#/r/<requestId>/<block>` view, and the failure, timeout, refund and free-retry states. The internal split does not appear. The required disclosure, "If the Swarm fails or sends no report within 3 days, 0.5 IMD is refundable. The other half pays for the Swarm job as it starts.", is shown in all 11 languages.
- `#/admin`, after the existing operator signature, adds `EscrowLedger`. It shows lifetime totals from the contract (paid, Swarm funded, burned, wallet 1, wallet 2, refunded, escrowed, balance), whether they reconcile exactly, and the escrow's event history.
- MetaMask and Rabby over EIP-6963, the 11 languages, the 7 sports and every existing page are unchanged. The legacy four-transfer checkout stays the default while `ESCROW` is null.

## Backend (`web/server/indexer.ts`)

- Durable records: one JSON state file, written atomically (temp file, then rename), keyed by `orderId`. Each log is applied once (`txHash:logIndex`), so restarts and re-reads are idempotent.
- Persistent task ids: every Intake `requestId` of an order is kept, one per order (`orderOfRequest` maps it back on chain).
- Status tracking: escrow state plus the Intake's `requests(id).completed` and its `Completed` event.
- Report storage: the report is downloaded through four IPFS gateways, verified against the on-chain `resultHash` (keccak-256 or sha-256), and stored under `DATA_DIR/reports/<requestId>/`. A failed download is retried for free with exponential back-off, capped at 1 hour.
- Keeper (optional, `KEEPER_PRIVATE_KEY`): calls `settle` on delivered orders and `refund` on timed-out ones. Both are permissionless and can only pay the fixed recipients or the payer. The key needs gas only.
- HTTP (optional, `PORT`): `/health`, `/orders/<id>`, `/orders?payer=0x…`, and the verified report archive `/reports/<requestId>` and `/reports/<requestId>/<artifact>`. `/accounting` answers 403: developer accounting is only in the signed-in `#/admin` view or `node server/indexer.ts --accounting` on the operator machine.

## Going live: exact missing pieces

1. **Deployment (requester).** An authorized key with ETH for gas (the contract is 7,728 bytes, about 1.75M gas). Run `forge script script/Deploy.s.sol --rpc-url … --broadcast --account …` from `contracts/`, with the same env-var compiler settings as `test.sh`. Verify the source on Sourcify or Etherscan.
2. **Site build.** Set `VITE_IMD_ESCROW`, rebuild and publish (the publisher pins `dist/`).
3. **Release gate.** Record real 1-, 5- and 14-event payments (approve, pay, Swarm delivery, report, settle) and one refund path. Then set `PAID_RESEARCH_OPEN = true`. No funded wallet or browser extension was available here.
4. **Swarm/Intake operator (IdentityMD), confirmations needed:**
   - that the plane accepts `job.open@job-1` requests paid by a contract and sends `complete()` with callback args `(requestId, resultHash, uri)`
   - that on refusal or failure it sends non-empty failure args. Otherwise orders fall back to the 3-day timeout refund.
   - that `callbackGas` stays ≥ 100k. `onResult` was measured to succeed under the live 200k stipend on a fork.
   - that the price stays ≤ 0.5 IMD. If it rises, `pay` reverts and nothing is charged.
   - There is no Swarm refund API: the 0.5 IMD forwarded to `payTo` cannot be returned by any contract, so refunds cover the escrowed 0.5 IMD only. This is disclosed to customers.
5. **Indexer hosting.** A server or container running Node ≥ 22.6, an RPC endpoint that serves `eth_getLogs` over the escrow's history, and persistent disk.
   - "Permanent" storage beyond the Swarm's own IPFS pin and the on-chain hash needs an IPFS pinning account, for example Pinata or Filebase API credentials. None was provided, so the indexer keeps a local verified copy only.
6. **Independent audit.** The review in `docs/SECURITY_AUDIT.md` (copy: `artifacts/audit-report.md`) is the worker's own. An external audit is recommended before real funds flow.
7. **Pricing limitation.** The Intake sells one job at a flat 0.5 IMD whatever the number of events (1–14). There is no per-event price, so a 14-event job and a 1-event job cost the same.

## Revision 2026-11-28 (review round): what the code does now

- **Price.** A customer pays exactly 1 IMD per order, once. `retry` was removed from `ImdPicksEscrow` (with `OrderRetried`, `totalRerunPaid`, `Order.retried`, `AlreadyRetried`, `NotPayer`). A Failed order, or one with no report after 3 days, can only be refunded its 0.5 IMD (to the payer, by anyone). The burn and the two developer rewards are fixed at 0.25 / 0.125 / 0.125 for every delivered order. Proof: `contracts/test/ImdPicksEscrow.t.sol` `test_failedOrder_cannotBeChargedAgain_byPayerOrAnyone`, `test_customerDebit_isExactlyOneImd_onDelivery`, `test_refundThenNewOrder_isASeparateOneImdAnalysis`, the invariant `totalPaid == orders x 1 IMD`, and the fork test `test_fork_refusedOrder_onlyRefund_noSecondCharge`.
- **Configuration.** `VITE_IMD_ESCROW` (address) and `VITE_IMD_ESCROW_BLOCK` (its deployment block) are required together after an authorized deployment. Every escrow event read (`ordersByPayer`, `requestBlockOf`, `escrowEvents`, `swarmProgress`) goes through `windowed`: 5,000-block `eth_getLogs` windows, split in halves down to 250 blocks when a provider refuses a range, never earlier than the Intake deployment block 26,164,897. Orders already read are kept per payer, and Retry continues after the last block read. Optional `VITE_IMD_ARCHIVE_URL` points at the indexer HTTP API: report downloads fall back to `/reports/<requestId>/result` and `/reports/<requestId>/<manifest file>` after the original gateways fail, and every archived byte is checked against the on-chain hash and the manifest hashes.
- **Indexer.** Declared digests are normalised (`normHash`: bare hex or 0x, any case), so the Swarm manifest's bare SHA-256 verifies. Each request directory has an `index.json`, and the HTTP API serves those verified files. `/accounting` is 403.
- **Report route.** `#/r/<requestId>/<block>`. On a failed escrow request the page reads `orderOfRequest` and the order and shows only what that order allows: the 0.5 IMD refund, "refunded", or "This attempt ended. Open My Research for the current order status."

## Final audit round (2026-11-28): what changed

- `onResult`/`onFailure` confirm the callback's requestId with `INTAKE.requests(requestId)`: it must name this escrow as payer and be completed (audit V-1). There is no ABI change: `contracts/abi/ImdPicksEscrow.json` and `web/src/engine/abi.ts` are unchanged.
- New optional `contracts/src/ImdPicksRefundReserve.sol` (constructor argument: the escrow deployed in the same run) and its SDK `web/src/engine/reserve.ts` (`verifyReserve`, `reserveStatus`, `topUp`). Funded separately with `fund(amount)`, it is not withdrawable. For a Refunded order whose Intake status was 2 (failed), or which timed out, `topUp(orderId)` pays the payer the second 0.5 IMD, once. Refusals (status 1) get the escrowed 0.5 only.
- The keeper refunds Failed orders automatically (V-2) and, with `RESERVE_ADDRESS`, tops refunded orders up.
- `/health` reports staleness (503) and backlog counts.
- Deployment: `contracts/deploy.sh dry|broadcast` (wraps `script/Deploy.s.sol`; `DEPLOY_REFUND_RESERVE=1` adds the reserve).
- Every operational detail (constants, gas, environment variables, hosting, archive, monitoring, recovery, the activation checklist and remaining blockers) is in `docs/OPERATIONS.md`.
- Customer copy is unchanged. It discloses that 0.5 IMD is refundable and that the other half pays the Swarm when the job starts. If a reserve is deployed and funded, the copy can be extended to the full refund in a later, authorized round.
