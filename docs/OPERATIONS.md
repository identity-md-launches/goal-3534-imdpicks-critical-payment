# IMD PICKS payment engine: deployment, operations and production activation

> **Superseded for deployment.** The deployment commands and activation checklist below describe V7/V8 (flat 1 IMD,
> no `VERIFIER_ADDRESS`, no pinned treasury) and are outdated. Use the versioned checklist in
> [`docs/ACTIVATION.md`](ACTIVATION.md) (V10.1). The operations, archive and monitoring sections remain valid.

Source and procedures only. **Nothing was deployed, signed or sent in this round.** The website keeps paid research paused (`PAID_RESEARCH_OPEN = false` in `web/src/config.ts:93`, `ESCROW = null`) until a separately authorized deployment and a genuine end-to-end live verification complete the checklist at the end of this file.

The final security report is `docs/SECURITY_AUDIT.md` (round V at the end). The integration guide is `docs/PAYMENT_ENGINE.md`.

## 1. What gets deployed

| Contract | Required | Constructor arguments | Notes |
|---|---|---|---|
| `contracts/src/ImdPicksEscrow.sol` | yes | none | Every address and amount is a compile-time constant (below). No owner, admin, setter, pause, upgrade or withdraw. |
| `contracts/src/ImdPicksRefundReserve.sol` | optional | `escrow` = the escrow deployed in the same script run | Separately funded full refund. No owner, no withdraw. IMD sent to it can only leave as a 0.5 IMD top-up to a refunded payer. |

### Verified constructor configuration (compile-time constants, read back by `Deploy.s.sol` after deployment)

| Constant | Value | Verified |
|---|---|---|
| `IMD` | `0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7`, symbol "IMD", `decimals()` 18 | `cast call` at block ≈ 26,516,088; `test_fork_tokenFacts` |
| `INTAKE` | `0xa43e6F75ee006411F79Ac1C84120606C2330DE82` (IdentityMD Intake v2, Sourcify-verified, not a proxy: EIP-1967 slot empty) | `priceOf("job.open@job-1", IMD)` = 0.5 IMD, `callbackGas` = 200,000, `writer` = `0x3d3C…25CB`, `payTo` = `0x4e0f…ADbc`, `owner` = `0x047F…54B7` |
| `ACTION` | `"job.open@job-1"` (right-padded bytes32) | fork tests |
| `BURN` | `0x000000000000000000000000000000000000dEaD` (IMD has no `burn()`; `transfer(address(0))` reverts) | `test_fork_tokenFacts` |
| `WALLET_1` | `0x83027AD9d0D5374335086c539dADD1db983441B0` | constant; `test_constants_exactSplit` |
| `WALLET_2` | `0xA02c46e76283677Ca4cB7cf152474477C0f40A88` | constant; `test_constants_exactSplit` |
| `PRICE` / `SWARM_SHARE` / `BURN_SHARE` / `WALLET_SHARE` / `ESCROW_SHARE` | 1e18 / 5e17 / 25e16 / 125e15 (each wallet) / 5e17 wei | `test_constants_exactSplit`, invariants |
| `RESULT_TIMEOUT` / `MAX_EVENTS` / `MAX_BODY_BYTES` | 3 days / 14 / 16,384 | unit tests |

Compiler: solc **0.8.28**, EVM **cancun**, optimizer **on, 200 runs**. Both `contracts/test.sh` and `contracts/deploy.sh` set exactly these values (there is no `foundry.toml` in this repository). Use the same settings for source verification on Sourcify or Etherscan.

## 2. Gas estimates (measured on a local fork of Mainnet, real IMD and real Intake)

| Step | Who pays | Gas | Source |
|---|---|---|---|
| Deploy escrow + reserve (script total) | deployer | 3,113,735 (forge estimate; ≈ 0.00026 ETH at the 0.084 gwei max fee seen at the time) | `docs/validation/deploy-dry-run.txt` |
| `approve` exactly 1 IMD | customer | 50,066 | `test_fork_gasFigures` |
| `pay` (14 events, 7.1 KB body) | customer | 561,090 execution, plus 21,000 base and about 110,000 for calldata: about 0.7M in total | `test_fork_gasFigures` |
| `Intake.complete` including `onResult` | Swarm writer | 81,730 (the callback fits easily in the 200,000 stipend, also with a 2 KB URI under a 100,000 stipend) | `test_fork_gasFigures`, `test_onResult_gasUnderStipend_longUri` |
| `settle` (burn + both wallets) | keeper (anyone) | 173,582 | `test_fork_gasFigures` |
| `refund` | keeper or customer | 87,763 | `test_fork_gasFigures` |
| reserve `topUp` | keeper (anyone) | 135,003 | `test_fork_refundReserve_fullRefund` |

Gas prices change. Re-run `./deploy.sh dry` right before deploying for a current figure.

## 3. Deployment commands (for the separately authorized deployment only)

```bash
# 0. Tooling: Foundry ≥ 1.9 and solc 0.8.28 (forge installs it, or set FOUNDRY_SOLC=/path/to/solc-0.8.28).
# 1. Re-run every test, including the mainnet-fork tests (nothing is broadcast).
cd contracts
FORK_URL=https://ethereum-rpc.publicnode.com ./test.sh

# 2. Dry run: simulate the deployment on a fork. No key, no broadcast. Prints addresses and gas.
ETH_RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_REFUND_RESERVE=1 ./deploy.sh dry

# 3. Authorized deployment. The requester signs with their own keystore account; no raw key in the environment.
cast wallet import imd-deployer --interactive          # once, on the requester's machine
ETH_RPC_URL=https://ethereum-rpc.publicnode.com DEPLOYER_ACCOUNT=imd-deployer DEPLOY_REFUND_RESERVE=1 ./deploy.sh broadcast
#    It verifies the source on Sourcify. Set ETHERSCAN_API_KEY to verify on Etherscan instead.

# 4. Record the escrow address and its deployment block (the receipt's blockNumber).
```

`Deploy.s.sol` refuses to run unless:
- the chain is 1
- IMD and the Intake have code, and IMD has 18 decimals
- the Intake price is above 0 and at most 0.5 IMD
- `callbackGas` ≥ 100,000

After deploying it reads every constant back and reverts the script if any differs.

## 4. Environment variables (names and meaning only; no secret belongs in this repository)

### Website build (`web/`, read by Vite at build time; all public values)

| Variable | Required | Value |
|---|---|---|
| `VITE_IMD_ESCROW` | after deployment | the deployed `ImdPicksEscrow` address. Unset, the site keeps the existing checkout. |
| `VITE_IMD_ESCROW_BLOCK` | with the above | the escrow's deployment block (event reads start there) |
| `VITE_IMD_ARCHIVE_URL` | recommended | public base URL of the indexer's HTTP API (for example `https://archive.example.org`), used as the verified fallback for report downloads |

Opening payment also needs a source change, `PAID_RESEARCH_OPEN = true` in `web/src/config.ts`. It is not an environment variable, so a stray variable can never open payment. Do this only at checklist step 9.

### Indexer / keeper / archive (`web/server/indexer.ts`, Node ≥ 22.6)

| Variable | Required | Value |
|---|---|---|
| `ESCROW_ADDRESS` | yes | deployed escrow. The process exits if `verifyEscrow` finds any constant different. |
| `START_BLOCK` | yes | the escrow's deployment block |
| `RPC_URL` | yes in production | an Ethereum Mainnet JSON-RPC that serves `eth_getLogs` (5,000-block windows; it falls back to smaller ones). Default `https://ethereum-rpc.publicnode.com`. |
| `DATA_DIR` | yes in production | persistent directory for `state.json` and `reports/<requestId>/…` (default `./imd-picks-data`) |
| `PORT` | for the archive API | HTTP port of the read-only API (`/health`, `/orders…`, `/reports…`) |
| `KEEPER_PRIVATE_KEY` | for automatic settlement and refunds | **secret**. A dedicated hot key holding only ETH for gas, never IMD. It has no power over funds: `settle`, `refund` and `topUp` are permissionless and pay only fixed recipients or the payer. Inject it from the host's secret store, never from a file in the repository. |
| `RESERVE_ADDRESS` | if the reserve is deployed | deployed `ImdPicksRefundReserve`. It is checked at start against `ESCROW_ADDRESS`. |
| `CONFIRMATIONS` | no | blocks to wait before reading logs (default 3) |
| `INTERVAL_MS` | no | pass interval (default 30,000) |
| `HEALTH_STALE_MS` | no | `/health` answers 503 when no pass succeeded for this long (default 600,000) |

### Deployment (`contracts/deploy.sh`)

`ETH_RPC_URL`, `DEPLOYER_ACCOUNT` (keystore name), `DEPLOY_REFUND_RESERVE` (0/1), and `ETHERSCAN_API_KEY` (optional, **secret**).

## 5. Backend hosting requirements

- **One always-on process:** `cd web && npm ci && node server/indexer.ts`. It runs on a small VM or container: 1 vCPU, 512 MB RAM, Node ≥ 22.6, and outbound HTTPS to the RPC and the IPFS gateways.
- **Persistent disk** mounted at `DATA_DIR`. `state.json` is written atomically (temp file and rename). Each report is stored under `reports/<requestId>/` with an `index.json`. Plan about 1 MB per report.
- **Public HTTPS** in front of `PORT`, through a reverse proxy with TLS. The API is read-only (GET/HEAD) and serves developer accounting to nobody (403).
- **Process supervisor** (systemd `Restart=always`, or a container restart policy). A restart is safe: the cursor and the set of applied logs make every pass idempotent.
- Example systemd unit (values are placeholders the operator fills in; the key comes from a credential store):

```ini
[Service]
WorkingDirectory=/srv/imd-picks/web
ExecStart=/usr/bin/node server/indexer.ts
Environment=ESCROW_ADDRESS=<deployed escrow> START_BLOCK=<deployment block> RPC_URL=<mainnet rpc> DATA_DIR=/var/lib/imd-picks PORT=8787
EnvironmentFile=/etc/imd-picks/keeper.env      # KEEPER_PRIVATE_KEY=… (mode 0600, root-owned, outside the repo)
Restart=always
```

## 6. Archive storage

- The **primary copy** is the Swarm's own IPFS pin, at the URI in the Intake's `Completed` event. The **integrity anchor** is the `resultHash` stored on chain in the escrow order. Every downloaded byte is checked against it, and every manifest file against its own hash (keccak-256 or sha-256).
- The **verified local copy** is kept by the indexer in `DATA_DIR/reports`. The website falls back to it through `VITE_IMD_ARCHIVE_URL` and re-checks the hashes in the browser.
- **Durable off-site copy (blocker, the operator's choice):** back up `DATA_DIR` daily (for example `restic`/`rclone` to object storage), and/or pin each report CID with an IPFS pinning service. No pinning-service account or credentials were provided, so none is configured. Supplying them is a production prerequisite.

## 7. Monitoring

Poll `GET /health` every minute from an external uptime monitor. It returns HTTP 200 when healthy and **503 when stale**, as JSON:

| Field | Alert when |
|---|---|
| `stale` / HTTP 503 | no successful pass for `HEALTH_STALE_MS`. Causes: RPC down, process crashed, disk full. |
| `head` vs chain head | lags by more than 50 blocks |
| `deliveredUnsettled` | stays above 0 for more than 30 minutes. The keeper is not running or has no gas. |
| `refundDue` | stays above 0 for more than 30 minutes. Same cause. |
| `reportsPending` | stays above 0 for more than 6 hours (gateways failing; retries back off up to 1 hour) |
| `keeperErrors` | above 0. Read `lastError` on `/orders/<id>`. |
| `ignoredCallbacks` | increases. The Intake called back for an unknown or stale request: investigate with IdentityMD. |

Also alert when the keeper's ETH balance falls below about 0.01 ETH, and, if the reserve is deployed, when `available()` falls below 5 IMD (reserve top-ups would then wait).

## 8. Recovery procedures (none needs a developer to move funds)

| Situation | What happens automatically | What anyone can do by hand |
|---|---|---|
| Indexer down for hours or days | Nothing is lost. On restart it reads every log after its cursor, in windows, and catches up. | — |
| Keeper down or out of gas | Orders wait in Delivered, Failed or timeout. No funds are at risk. | The customer presses "Get 0.5 IMD back" on the site. Anyone can call `settle(orderId)` or `refund(orderId)` (for example with `cast send`). |
| Swarm sends no callback (outage, starved callback, empty failure args) | After 3 days the keeper refunds 0.5 IMD, plus 0.5 from the reserve if one is deployed and funded. | The customer can refund on the site. |
| Report download fails | Free retries with exponential back-off (15 s to 1 h). The site retries through the archive. | `node server/indexer.ts --once` forces a pass. |
| `state.json` lost or corrupted | — | Delete it and restart with `START_BLOCK` set: the state is rebuilt from chain events, and the reports are downloaded again and re-verified. |
| Customer cleared the browser | — | The site's "My Research" rebuilds the orders from the wallet address (`ordersByPayer`). A transaction hash also recovers an order (`paidFromReceipt`). |
| Reserve empty | The top-up is recorded as a keeper error and retried every pass. | Fund the reserve (`approve`, then `fund(amount)`). |
| Intake price above 0.5 IMD, or `callbackGas` below 100k | `pay` reverts before any charge if the price exceeds 0.5. A low stipend falls back to the timeout refund. | Pause the site (`PAID_RESEARCH_OPEN = false`) and contact IdentityMD. A new Intake address needs a new escrow. |

## 9. Production activation checklist (step by step)

1. ☐ An external smart-contract audit of `ImdPicksEscrow.sol` and `ImdPicksRefundReserve.sol` at the commit to be deployed, with any critical or high finding fixed and re-tested.
2. ☐ IdentityMD (the Intake operator) confirms in writing:
   - it accepts `job.open@job-1` requests paid by a contract
   - on success it calls `complete(requestId, 0, resultHash, uri, abi.encode(requestId, resultHash, uri))`
   - on refusal or failure it sends non-empty failure args
   - `callbackGas` stays ≥ 100k
   - the price stays ≤ 0.5 IMD
3. ☐ `cd contracts && FORK_URL=<mainnet rpc> ./test.sh`: everything passes at the commit to be deployed.
4. ☐ `./deploy.sh dry` against current Mainnet: every pre-check passes, and the gas is accepted.
5. ☐ Authorized deployment with `./deploy.sh broadcast` (the requester's keystore). Source verified on Sourcify or Etherscan. Escrow address and block recorded in `docs/PAYMENT_ENGINE.md`.
6. ☐ If the reserve is wanted: deployed in the same run, and funded with `fund()` in an amount the funder accepts never to recover.
7. ☐ Indexer and keeper hosted (section 5), with `/health` monitored (section 7), the keeper funded with gas, and the backups or pinning of section 6 configured.
8. ☐ Site rebuilt with `VITE_IMD_ESCROW`, `VITE_IMD_ESCROW_BLOCK` and `VITE_IMD_ARCHIVE_URL`, and still with `PAID_RESEARCH_OPEN = false`. The checkout shows "verified" for the contract.
9. ☐ **Genuine end-to-end live verification**, by an allowlisted operator wallet, with payment opened only for that build:
   - real 1-, 5- and 14-event orders: approve, pay, Swarm delivery, report downloaded and its hash verified, settle (burn and both wallets credited exactly)
   - recovery from a fresh browser through "My Research"
   - one failure or timeout refund (plus a reserve top-up if deployed)
   - every transaction hash recorded in the README's "Release gate"
10. ☐ Only then set `PAID_RESEARCH_OPEN = true`, rebuild and publish.

## 10. Remaining blockers (none can be closed from this repository)

1. **Deployment authorization and key:** a separately authorized deployment by the requester. Out of scope here.
2. **External audit:** this round's review is the worker's own, not a third-party audit (see `docs/SECURITY_AUDIT.md`).
3. **Intake operator confirmations:** step 2 above. The Intake owner can change the price, `payTo`, the writer and `callbackGas` at any time. The escrow defends against the price change, and the timeout refund covers a starved callback.
4. **Swarm half not refundable by the escrow:** the Intake forwards 0.5 IMD to `payTo` immediately and has no refund function. A full refund needs the optional reserve, deployed and funded.
5. **Hosting:** a server, a paid RPC with `eth_getLogs`, a keeper key with gas, backups or a pinning account. None was provided.
6. **Live end-to-end verification:** cannot be run without the above. It is the release gate.
