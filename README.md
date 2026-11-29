# IMD PICKS · Beyond the Odds

**Direct IMD.fun checkout status (2026-11-29)**: new purchases use the customer's wallet and IMD.fun's existing Intake only. There is no site contract, no extra transfer and no backend signing key. At commit 28ff85f the trunk typechecks, and 214 of its 216 offline tests pass (2 are marked todo). **The payment-to-report workflow is not fully tested. No payment has been made through it.** `VITE_PAID_RESEARCH_OPEN` stays off until the owner's acceptance run is recorded in the [native-flow operating guide](docs/IMD_NATIVE_FLOW.md#owners-acceptance-run).

Observed on 2026-11-29 (limits in the [guide](docs/IMD_NATIVE_FLOW.md#observed-facts-2026-11-29)):
- The page cannot use IMD.fun's free body check (`OPTIONS` 404, `POST` with the imdpicks.com Origin 403 `origin_not_allowed`, 200 from a server only). The site validates the body itself. IMD can still refuse a body after payment, and the page then shows the order as refused.
- Intake status, job, result and artifact reads on `api.imd.fun` answered with `access-control-allow-origin: *`.
- No site signing key is needed for payment, admission, tracking or report reads. The escrow verifier key serves historical escrow orders only.
- IMD.fun's job body allows a research panel of at most 9, and the one past sports order (job `3be0bfc6-0c5d-429d-b70e-1a4c89fe2c2a`) shows one accepted seat. The site promises no headcount of 1,999 agents. That order delivered only `report.md` as a named file.
- `imdpicks.com` serves the production repository's committed `dist/` at commit `741da405`, and `www.imdpicks.com` answers 525. Who may publish is the owner's decision.

The tier pricing and Worker activation instructions below describe historical escrow operations.

You select the games. The Swarm does the thinking. Pick 1 to 14 upcoming UFC, NHL, NFL, NBA, MLB, tennis and football events. For **the price IMD.fun's Intake quotes live at checkout, plus Ethereum gas** (the older escrow tiers of 1 / 1.5 / 2 IMD apply to historical escrow orders only), the IMD Swarm forms its own probabilities and tests them against the bookmaker's. Every analysis and result stays public on Ethereum.

This is the existing IMD PICKS site, upgraded in place. Payment, wallet, swap, duplicate-payment, report retrieval and settlement logic from the earlier rounds is kept. Orders saved under `imd-picks:orders` still open, and on-chain bodies in both older formats still parse. The current domain, **imd-picks-you-select-the-ga-e617.imd.site**, is preserved: `canonical`, `og:url` and `og:image` point at it. The `imdpicksai.imd.site` alias is not configured, because hosting and naming are done by the IMD publisher after this job, not from this repository.

## V11 revision (2026-11-29, this round): reviewer findings

Seven findings were reported, plus two advisory ones. Each was reproduced first. The regression tests fail on the
previous source and pass now (the four frontend tests were run against both versions). The Worker findings were
reproduced by reading the code and are covered by the new Worker tests. **Payments stay closed.** Nothing was
deployed, signed or sent. Every result below is **simulated** (local escrow, Intake, gateway and D1 models), not live.

| Finding | Fix | Evidence |
| --- | --- | --- |
| RPC credentials in public order, recovery and health JSON | `safeError` (`web/worker/src/keeper.ts:52`): any viem HTTP/RPC transport error becomes `rpc-unavailable (HTTP n)`. Other messages keep one line, with URLs, host/path strings and the configured secrets removed. `publicOrder` (`web/worker/src/index.ts:35`) is an explicit allow-list and re-sanitizes stored errors. `/health` `lastErrors` are sanitized too | `worker/test/revision.test.mjs`: a real viem `HttpRequestError` with `REVIEW_DUMMY_SECRET`; none of the three endpoints contains it |
| Report with `markets: []` settled | `validate` (`web/src/engine/report.ts:58`) requires at least one market, each with at least two outcomes, a valid verdict (`no-pick` included), confidence and a risks list. The keeper rejects such a report as `report-incomplete` | metadata-only bundle: `rejectDelivery` + `refund`, no burn and no developer transfer |
| Interrupted ingestion lost a paid order | `Store.ingest` (`web/worker/src/store.ts:69`) writes the seen marker and the order in one D1 `batch` (one transaction). The cursor only advances after the range commits. A failing pass records `pass: …` and the next pass replays | an injected D1 failure on the order write leaves 0 seen rows and no cursor; the replay rebuilds the order and refunds it after the deadline |
| Reports over 1.5 MB settled without an archive | `putArtifact` (`store.ts:103`) stores bodies over 1,000,000 bytes as ordered chunks (`artifact_chunks`), and the keeper re-reads the stored bytes before an order counts as retrieved. Files over `ARCHIVE_MAX_BYTES` (20 MB) are never settled: they are retried, then refunded | a 1,500,979-byte report settles and `GET /reports/<id>/result` returns the identical bytes; above the limit, nothing is sent, then a refund |
| Viewer dropped manifest files after the eighth | `fromManifest` (`web/src/swarm.ts:245`) reads `report.json`, then `report.md`, then the rest, up to 32 files (`MANIFEST_MAX_FILES`, the same bound and order in the Worker). Hashed files beyond the bound, and hashed entries without a URL, are listed as missing | `tests/revision-v11.test.mjs`: the reviewer's 8+2 manifest gives 10 artifacts, the structured report and the report.md text; a dropped report.json stays missing until `retryMissing` |
| `docs/CLOUDFLARE.md` missing | written: D1, Worker paste, binding, variables, secrets, cron, Pages build flags, both switches, CORS, free-tier limits and cost, live checklist, simulated checks, the 0.5 IMD funding limit. README now links it as the current guide | [`docs/CLOUDFLARE.md`](docs/CLOUDFLARE.md) |
| First visit used the browser language | `detect` (`web/src/i18n.ts:28`) returns the saved choice, else `en`. The selector still offers all 11 languages and saves the choice | Chromium on `dist/` at 390×844: fr-FR and ja-JP give `lang="en"` and "Beyond the Odds."; a saved `fr` gives "Au-delà des cotes." |
| (advisory) `.dev.vars` not ignored | `.gitignore` ignores `.dev.vars` and `.dev.vars.*` and keeps `.dev.vars.example`. The template says `chmod 600` | `git check-ignore --no-index web/worker/.dev.vars` matches `.gitignore:8` |
| (advisory) outage shown as an empty slate | an unanswered league shows "–" ("Schedule unavailable" for screen readers and as the tooltip, in 10 languages) instead of 0. The "No upcoming events" sentence is hidden while a league in view has failed (`web/src/games.tsx:397`, `:432`) | Chromium with every ESPN request aborted: the alert and Retry show, no empty-slate claim, every chip shows "–" |

Also fixed: `web/server/node-shim.d.ts` typed `listen(port)` with one argument, so `tsc -p server` failed on
`indexer.ts:460`. That was a pre-existing error.

Checks run this round (from `web/`): `npm ci`; `npm run build` (tsc and Vite; the existing >500 kB chunk warning);
`npx tsc --noEmit -p worker` and `-p server` (clean); `node scripts/i18n-check.mjs` (PASS, 643 strings);
`node worker/build.mjs` (`web/worker/dist/worker.js`, 393,983 bytes);
`node --test worker/test/*.test.mjs tests/*.test.mjs server/indexer.test.mjs` (**101 passed, 0 failed**,
`artifacts/unit-results.txt`). The design probe passed 16/16 checks (`artifacts/taste-results.txt`).

## Deployed-contract integration (2026-11-29, previous round)

The escrow and refund reserve deployed by launch job `0be50153-c313-4f1a-a2ad-ae2051dd66d9` are verified on Ethereum
Mainnet and integrated into checkout, refunds, report recovery, accounting, the developer dashboard and the keeper.
**Customer payments stay closed** (`PAID_RESEARCH_OPEN = false`) until the backend runs and a real end-to-end research
delivery is verified. Nothing was deployed, signed, funded or sent, and no private key was requested.

- Escrow `0xa1988b43DaFB75f25aDFaa6752BdC5d966038E98`, reserve `0xC93f2CBc2E3C9EF3772aF8A6160ef36422772584`, verifier
  `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69`, both created at block 26,517,914 in tx `0x663752c3…1221e`.
  Verification, integration and **refund limitations**: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
- `contracts/src`, `contracts/test`, `contracts/script` are the deployed source (launch repository, unchanged).
  `contracts/verify-deployment.sh` rebuilds it and checks bytecode, constructor arguments, recipients, every tier and
  window, deployment block and tx on chain. `contracts/deploy.sh` keeps only a fork rehearsal (no broadcast).
- Self-hosted backend (keeper, indexer, SQLite database, sports ingestion, learning engine, report archive,
  monitoring, HTTPS, backups, automatic restarts) and one-command Ubuntu installer: [`docs/BACKEND.md`](docs/BACKEND.md), `deploy/`.
- Prices and distribution are unchanged (1 / 1.5 / 2 IMD; Swarm 0.5; burn 0.25 / 0.5 / 0.75; each developer
  0.125 / 0.25 / 0.375). Deadlines stay dynamic and never undercut the deployed 15 / 25 / 40-minute floors.

### Commands run in this round, and results

| Check | Command | Result |
|---|---|---|
| On-chain verification | `contracts/verify-deployment.sh` | **all checks passed** (`docs/validation/deployment-verification-mainnet.txt`) |
| Contracts, offline | `contracts/test.sh` (fuzz 1000, invariant 128×60) | **167 passed, 0 failed, 15 skipped** (fork suite) (`docs/validation/contracts-test-results-integration.txt`) |
| Contracts, Mainnet fork | `FORK_URL=https://ethereum-rpc.publicnode.com FORK_BLOCK=26518027 contracts/test.sh --match-path test/ImdPicksEscrow.fork.t.sol` | **15 passed** on the real IMD token and Intake (`docs/validation/contracts-fork-results-integration.txt`) |
| Web, SDK, keeper tests | `cd web && node --test tests/*.test.mjs server/indexer.test.mjs` | **65 passed, 0 failed**, incl. new `tests/deployed.test.mjs` (all tiers, every event count's deadline floor, verifier mismatch refused) (`docs/validation/web-tests-integration.txt`) |
| Typecheck | `npx tsc --noEmit`, `npx tsc --noEmit -p server/tsconfig.json` | clean |
| Translations | `node scripts/i18n-check.mjs` | PASS, every string in 9 languages (new strings `web/src/i18n-ui/v16.ts`, worker translations, not native-reviewed) |
| Production build | `npm run build` | ok (the existing >500 kB chunk warning) |
| Render + export | server-side render of the new components and checks of `dist/` | **11/11 passed** (`docs/validation/render-export-integration.txt`) |
| Backend | services run locally, read-only on Mainnet; installer dry run | passed; **Docker not available here, `compose up` not run** (`docs/validation/backend-check-results.txt`) |
| Design probe | `taste.mjs` | **did not run**: Chromium cannot start on this machine (libnspr4, libnss3, libatk, X11 missing; no root). No screenshot or rendered measurement was made this round |

Details and the Better Interface review: `artifacts/validation.md`.

## Install, preview, rebuild

```bash
cd web
npm ci            # installs from web/package-lock.json
npm run dev       # local dev server
npm run typecheck # tsc --noEmit
npm run build     # tsc --noEmit, then vite build into ../dist
npm run preview   # serves the built export
```

Payment engine (optional, needs Foundry; the contracts are already deployed, see docs/DEPLOYMENT.md):

```bash
cd contracts && ./test.sh                                                # unit, fuzz, invariant tests; refreshes abi/
cd contracts && FORK_URL=https://ethereum-rpc.publicnode.com FORK_BLOCK=26516781 ./test.sh   # plus the mainnet-fork tests (pinned block)
(cd contracts && VERIFIER_ADDRESS="<keeper address>" ./deploy.sh dry)    # deployment simulation on a fork (no key, no broadcast); VERIFIER_ADDRESS is required
cd web && node --test tests/*.test.mjs server/indexer.test.mjs           # engine, pricing, knowledge, revision, indexer/keeper tests
cd web && node scripts/gen-abi.mjs && npx tsc --noEmit -p server         # TS ABI and indexer typecheck
```

Historical escrow setup and activation: [`docs/CLOUDFLARE.md`](docs/CLOUDFLARE.md). It covers the settlement Worker (D1, cron, secrets, CORS), the Pages build, both activation switches (`PAYMENTS_OPEN` on the Worker, `VITE_PAID_RESEARCH_OPEN` at build time), free-tier limits and costs, and the owner's live checklist. `docs/ACTIVATION.md` (the always-on VM in `deploy/`) is the older alternative. Its contract constants still hold, but its keeper setup is superseded by the Worker. The deployment notes in `docs/OPERATIONS.md` and `docs/PAYMENT_ENGINE.md` are superseded.

`dist/` is the committed static export. Vite uses `base: "./"`, so every asset URL is relative. Fonts and photos are bundled locally, and the export works at an IPFS gateway subpath or an ENS name. Nothing was published from here.

## V9.1 revision (2026-11-28, this round): reviewer findings

The previous V9 round changed the source but did not rebuild `dist/`, so the committed export (and the live site) still served the V8 frontend: flat 1 IMD for every count and Next Up stacked below the hero. This round rebuilt `dist/` from the V9 source and fixed the reviewed defects. Paid research stays paused (`PAID_RESEARCH_OPEN` is false) and nothing was deployed or sent on chain.

| Finding | Fix | Evidence |
| --- | --- | --- |
| Share/search descriptions quoted a flat 1 IMD | `web/index.html` description, `og:description` and a new `twitter:description` say "1 IMD for 1–4 events, 1.5 IMD for 5–9, or 2 IMD for 10–14, plus Ethereum gas" and that paid research is paused | `dist/index.html` |
| Export was V8 | `npm run build` regenerated `dist/` (assets `index-Bn0HmdN4.js`, `index-CDJavY--.css`) | browser check below: 1/4/5/9/10/14 events preview at 1/1/1.5/1.5/2/2 IMD; at 1440 the hero copy is at x=56 (640px wide) and Next Up at x=984 (352px) |
| Late report always said "0.5 IMD is refundable" | the report timeline uses the archived order's price (`escrowRefundOf` in `web/src/engine/pricing.ts`: 0.5 / 0.75 / 1 IMD, legacy 0.5) and says "was refunded" for a refunded order | `tests/revision.test.mjs` |
| Checkout stripped non-Latin names | `cleanLabel` (`web/src/engine/labels.ts`) keeps Unicode in full; only control characters, line separators and the job format's `|` are replaced | browser check: checkout shows "Félix Auger-Aliassime vs Даниил Медведев"; the job-body line still parses |
| Final eligibility check accepted removed events and failed refreshes | `recheckAgainstFeed` (`web/src/engine/deadline.ts`) needs a schedule loaded after Pay was pressed in which every selected league answered. A league that did not answer returns "unavailable" (nothing charged, retry). An event missing after a successful load is excluded as removed. Start times and odds come only from the fresh feed, and the tier is recomputed | `tests/revision.test.mjs` (the reviewer's NHL id 7 cases) |
| Focus trap skipped the terms disclosure | `summary` added to the dialog's focusable list (`web/src/wallet.tsx`) | browser check: Close → Tab → terms → Tab → Close, Shift+Tab wraps back; Enter opens the terms |
| Artifact gate accepted a partial bundle | the keeper reads the Intake `Requested` body, checks keccak256 against the order's committed `bodyHash` and takes the purchased ESPN ids from it. `validateBundle(..., { requireComplete })` then requires exactly one report per purchased event, and missing, duplicate or unrelated events are errors. If the body is unreadable or its hash does not match, the keeper waits and decides nothing | `server/indexer.test.mjs` "V9.1 gate" tests |
| Model promotion compared different samples | `evaluateModels` (`web/server/knowledge/track.ts`) scores the candidate, the bookmaker and the prior promoted model on the same frozen, chronological paired rows (same event, market and outcome, priced, and predicted by the prior). It records the paired n and withholds promotion below 50 | `tests/knowledge.test.mjs` (the reviewer's 50/50 case: kept, n=50, Brier 0.49 vs 0.25) |
| Schema-3 report crashed while block time was loading | timing is validated only against a finite on-chain time. Until then the report and downloads render, with a status line, and a failed read shows Retry | `npx tsc --noEmit`. Not rendered in a browser this round (no live report to load) |
| V9.2: completeness gate rejected every checkout-generated body | checkout's `jobBody()` submits `JSON.stringify({ skill, objective })`, so the event lines' newlines are escaped and the old raw-text scan found no events, which got every complete delivery rejected and refunded. `purchasedEventIds` (`web/src/engine/report.ts`) now parses the hash-verified body's JSON `objective` (`objectiveText`) before reading event lines. Legacy plain-text bodies still parse | `tests/revision.test.mjs` bundles the unmodified `src/orders.ts` with esbuild and feeds its real `jobBody()` output in. The `server/indexer.test.mjs` fixture now uses the JSON envelope: complete → `verifyDelivery, settle`; partial → `rejectDelivery, refund`; legacy text → settle. Without the fix, 5 of these tests fail |
| Refund keeper test (advisory) | the assertion matches the current tier message. New 5- and 10-event cases assert the exact half-price top-up, a retry after funding and a single payout | `server/indexer.test.mjs` |
| Fork gas test approved 1 IMD (advisory) | approves `esc.priceFor(14)` = 2 IMD | `docs/validation/contracts-fork-results-v9.1.txt`: 9/9 on mainnet block 26,516,781, gas approve 2 IMD 55,657, pay (14 events) 607,893, verifyDelivery 81,676, settle 200,678, refund 127,385 |
| Next Up said "no events" during an outage (advisory) | Next Up shows "Could not load upcoming events." with **Retry schedules** when the load failed. The empty-slate text appears only after a successful check | probe screenshot at 1440 (ESPN unreachable in the probe) |

### Commands run in this round, and results

- `cd web && npm ci && npm run build`: typecheck clean, Vite build OK (one >500 kB chunk warning, as before).
- `npx tsc --noEmit -p server/tsconfig.json`: clean.
- `node scripts/i18n-check.mjs`: PASS, 643 strings in 9 non-English languages. The new strings are in `web/src/i18n-ui/v13.ts` and were translated by the worker, not by native speakers.
- `node --test tests/*.test.mjs server/indexer.test.mjs`: **50 passed, 0 failed** (`docs/validation/web-tests-v9.1.txt`).
- V9.2 re-run after the body-format fix: `node --test tests/*.test.mjs server/indexer.test.mjs` **52 passed, 0 failed** (`docs/validation/web-tests-v9.2.txt`); `npm run build` (typecheck + Vite) and `npx tsc --noEmit -p server/tsconfig.json` clean. The rebuilt `dist/` was byte-identical: the parser is used only by the keeper and indexer.
- `bash contracts/test.sh` (solc 0.8.28): **87 passed, 0 failed**. With `FORK_URL` (a read-only mainnet archive RPC) and `FORK_BLOCK=26516781`, the fork suite passed **9/9** (`docs/validation/contracts-fork-results-v9.1.txt`).
- Browser interaction check: Playwright drove headless Chromium over the committed `dist/`, with ESPN schedules mocked and every other host refused (`docs/validation/web-interaction-v9.1.json`). It covered tier prices at 1/4/5/9/10/14, the Unicode names in checkout, keyboard focus in the paused checkout, and the desktop Next Up position. No page errors.
- Design probe `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste`: **16/16 checks pass** (`docs/validation/taste-results-v9.1.txt`). The 390 screenshot shows the h1, slogan, one plain line and **Select events** on the first screen.

### Better Interface review of the changed parts

- Accessibility: the checkout dialog's Tab order now includes the native `<summary>` (`web/src/wallet.tsx:143`), confirmed in Chromium. The Next Up outage message is `role="alert"`, and the report's delivery-time line is `role="status"`.
- Writing: the outage text says what happened ("Could not load upcoming events.") and offers one action. The refund line states the amount and whether it is refundable or already refunded.
- Layout and typography: names are no longer cut at 120 characters. Rows already wrap (no `text-overflow` on names), and the probe found no overflow at 320, 390 or 1440.
- Colors and UI: no new tokens. Existing `.load-fail`, `.note.err`, `.fine` and `.btn.ghost.small` are reused.
- Limitations: the ReportView pending/failed block-time states were checked by typecheck only, not in a browser. The new translations are not native-reviewed.

### Still open (needs the requester or IMD)

- Renaming the domain to `imdpicksai.imd.site` and checking that the live asset hashes match this export happen in the IMD publisher after this job. This repository can only commit `dist/`.
- Contract deployment, opening payments and the end-to-end paid delivery need the requester's authorization. This round sent no transactions.

## V8 (2026-11-28, this round): payment security, dynamic deadlines, knowledge engine

Full report, requirement status (completed / partial / blocked) and activation checklist: [`docs/V8_REPORT.md`](docs/V8_REPORT.md).
Knowledge engine: [`docs/KNOWLEDGE_ENGINE.md`](docs/KNOWLEDGE_ENGINE.md). No contract was deployed, no transaction was sent,
and payments stay paused.

**Commands run in this round, with actual results:**

| Command | Result |
|---|---|
| `FORK_URL=<chain-1 RPC> bash contracts/test.sh` | 69 passed, 0 failed (unit, fuzz 1,000 runs, invariant, 8 mainnet-fork tests); `docs/validation/contracts-test-results-v8.txt` |
| `cd web && node --test server/indexer.test.mjs` | 12/12 passed; `docs/validation/indexer-test-results-v8.txt` |
| `cd web && node --test tests/engine.test.mjs` | 10/10 passed (deadlines for 1/5/14 events, report v3 validation, no-vig/EV, combined probability, scoring, leakage guard, knowledge store dedupe/conflicts/immutability/retry/outage); `docs/validation/engine-tests-v8.txt` |
| `cd web && node scripts/i18n-check.mjs` | PASS: 613 strings × 9 non-English languages, placeholders kept |
| `cd web && npm run build` (runs `tsc --noEmit`, then `vite build` to `../dist`) | Typecheck clean; built. The main JS chunk is 1.03 MB (360 kB gzip): same size warning as before. |
| `node server/knowledge/ingest.ts --once` × 2 (live) | 18/18 runs OK, 61 events across 6 sports with fixtures, 0 duplicates on pass 2; `docs/validation/knowledge-ingest-results.txt` |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs` | **Did not run.** Playwright was installed, but Chromium cannot start here (`libnspr4.so` missing, and system packages cannot be installed). No screenshots or rendered measurements exist for this round. |

**Limitations:**
- Nothing was checked in a browser this round: no viewport, console or contrast check.
- The deadline targets are not validated yet, because no V8 escrow is live to measure Swarm latency.
- No new Swarm sample reports were made (that needs a live paid job).

## Payment engine final audit (2026-11-28, this round)

The V6 payment engine was audited and finalized as source. **Nothing was deployed, signed or sent. The website is unchanged:** `npm run build` reproduces the committed `dist/` byte for byte, and paid research stays paused (`PAID_RESEARCH_OPEN = false`, `ESCROW = null`).

- **Contract fix V-1** (`contracts/src/ImdPicksEscrow.sol`). The real Intake forwards status-0 callback args unchecked. `onResult`/`onFailure` now act only for a request the Intake records as opened by this escrow and already completed (`_completedByIntake`). The ABI is unchanged.
- **Keeper fix V-2** (`web/server/indexer.ts`). Orders the Swarm reports Failed are now refunded automatically, not only timed-out ones.
- **Full-refund option** (`contracts/src/ImdPicksRefundReserve.sol`, `web/src/engine/reserve.ts`). An optional, separately funded reserve with no owner and no withdraw. It tops refunded failed or timed-out orders up to the full 1 IMD, once, paid only to the payer. It never uses escrow, burn or developer funds.
- **Monitoring:** `/health` answers 503 when stale and reports the backlog counts a monitor alerts on.
- **Deployment:** `contracts/deploy.sh dry|broadcast`. `Deploy.s.sol` pre-checks the chain, decimals, Intake price and stipend, deploys, then reads every constant back.
- **Documents:**
  - final security report: `docs/SECURITY_AUDIT.md`, round V (copy: `artifacts/final-security-report.md`)
  - deployment, environment variables, hosting, archive, monitoring, recovery and the **production activation checklist**: `docs/OPERATIONS.md` (copy: `artifacts/production-activation-checklist.md`)

### Commands run in this round, and results

| Check | Command | Result |
|---|---|---|
| Foundry, all suites | `FORK_URL=<mainnet rpc> contracts/test.sh` (forge 1.9.0, solc 0.8.28 official binary via `FOUNDRY_SOLC`) | **61/61 pass**: 41 escrow unit and fuzz tests (1000 runs), 11 reserve tests, 5 invariants (128×60, 7,680 calls, 0 reverts), 8 mainnet-fork tests on the real IMD and Intake (`docs/validation/contracts-test-results.txt`) |
| Deployment dry run | `DEPLOY_REFUND_RESERVE=1 contracts/deploy.sh dry` (fork, no key) | pre-checks pass, constants read back, 3,113,735 gas estimated (`docs/validation/deploy-dry-run.txt`) |
| Indexer and keeper | `cd web && node --test server/indexer.test.mjs` | **11/11 pass**, including 3 new: V-2 auto-refund, reserve top-up once (refusals never, empty reserve retried), stale health (`docs/validation/indexer-test-results.txt`) |
| Typecheck | `cd web && npx tsc --noEmit && npx tsc --noEmit -p server` | clean |
| Production build | `cd web && npm run build` | pass (the existing chunk-size warning only). The output is identical to the committed `dist/` |
| Translations | `node web/scripts/i18n-check.mjs` | 607 strings × 9 languages pass |
| Design probe | `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | **Did not run on this machine.** Playwright installed in `$TMPDIR`, but the Chromium headless shell cannot start: the system lacks libnss3, libnspr4, libatk and the X11 libraries, and there is no root to install them. The export is byte-identical to the one the previous round probed at **16/16** (`docs/validation/taste-results.txt`), but this round made no rendered observation or new screenshot. |

**Limitations:**
- No browser session and no screenshot was made this round.
- No wallet, live payment or deployed escrow exists, so the live end-to-end path (payment → Swarm → report → settle) is not verified. It is the release gate in `docs/OPERATIONS.md` §9.
- The audit is the worker's own, not an external one.

## Payment engine source & security (2026-11-28, previous round)

Source for a conditional-escrow payment engine. **Nothing was deployed, signed or sent.** The live site is unchanged for customers: `ESCROW` is `null` in this export, so the existing checkout stays in place, and paid research stays paused (`PAID_RESEARCH_OPEN = false`).

- **Contract** `contracts/src/ImdPicksEscrow.sol`. It has no owner, no admin and only constants.
  - In one transaction, `pay` takes exactly 1 IMD and opens the real Swarm job (`Intake.requestWithFailure`, 0.5 IMD).
  - The other 0.5 IMD is escrowed until the Swarm reports.
  - When the Swarm delivers, `settle` sends 0.25 IMD to the burn address and 0.125 IMD to each developer wallet.
  - If the Swarm fails, or sends no report within 3 days, the customer gets 0.5 IMD back. There is no paid or free re-run: every order costs exactly 1 IMD once, and new research is a new order.
- **SDK** `web/src/engine/sdk.ts` (viem). **ABI**: `contracts/abi/ImdPicksEscrow.json` and `web/src/engine/abi.ts`.
- **React**: `web/src/escrow.tsx` (escrow checkout, status view, admin ledger).
- **Backend**: `web/server/indexer.ts`, a durable idempotent indexer that also retrieves and verifies reports and can run as a keeper.
- **Deployment script for future authorized use**: `contracts/script/Deploy.s.sol`.
- **Integration guide, verified facts and exact missing pieces**: [`docs/PAYMENT_ENGINE.md`](docs/PAYMENT_ENGINE.md). **Security review**: [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md) (also `artifacts/audit-report.md`); raw test outputs in `docs/validation/`.

### Validation this round (actual results)

| Check | Command | Result |
|---|---|---|
| Contracts: unit, fuzz, invariant | `cd contracts && ./test.sh` | 36 unit/fuzz tests (fuzz 1000 runs each) + 4 invariants (128 runs × 60 calls, 7,680 calls, 0 reverts): **all pass** |
| Contracts: mainnet fork | `FORK_URL=<mainnet RPC> ./test.sh` | **4/4 pass** against the real IMD and Intake: settle, failure refund, refused order refund only with no second charge, token facts. 42 tests in total in that run (`docs/validation/contracts-test-results.txt`). |
| SDK + indexer end to end | anvil mainnet fork, local deploy, `test/scratch/e2e-engine.ts` | **25/25 pass** (`artifacts/engine-e2e-results.txt`), including the real IPFS report downloaded and verified against its on-chain hash, keeper settle with exact 0.125/0.125/0.25, failure, free retry, timeout refund, and duplicate refusal | Superseded for the re-run rows: the re-run no longer exists. Current SDK/indexer evidence: `node --test web/server/indexer.test.mjs` (8/8, see the revision section below).
| Escrow UI render tests | esbuild + `react-dom/server`, `test/scratch/render-escrow.tsx` | **20/20 pass** (`artifacts/render-escrow-results.txt`): every phase, 6 languages, no internal split in customer UI, `index.html` metadata and relative URLs |
| Typecheck + build | `cd web && npm run build`; `npx tsc --noEmit -p server` | **pass** (only the existing viem chunk-size warning) |
| Escrow-enabled build | `VITE_IMD_ESCROW=0x… npx vite build --outDir <scratch>` | **pass**: the address is compiled in; the committed `dist/` has none |
| Translations | `node web/scripts/i18n-check.mjs` | **pass**: 598 strings × 9 languages (24 new strings) |
| Design probe | `taste.mjs` with Playwright and locally supplied Chromium libraries (outside the repo) | **16/16 pass** after one fix (`artifacts/taste-results.txt`). The 390 screenshot was opened: the headline and "Select events" are on the first screen |

Not performed:
- No real payment from a funded wallet.
- No MetaMask or Rabby prompt flow: there is no extension on this machine.
- No click-through of the escrow checkout in a browser. It needs a deployed escrow, so it was covered by the fork end-to-end run and the render tests instead.
- In the probe's browser, ESPN could not be reached, so the home page showed its schedule error state.

## Global Intelligence V5 (2026-11-28, previous round)

The same site, upgraded in place: same domain, design, routes, saved orders, on-chain history and the recovered report. Nothing was deployed, sent or signed.

| Area | Change | Where |
|---|---|---|
| **Payment split** | 1 IMD per analysis of 1–14 events, plus gas: 0.50 IMD Swarm research (`Intake.request`), 0.25 IMD burned (dead address), **0.125 IMD to wallet 1** `0x83027AD9d0D5374335086c539dADD1db983441B0` and **0.125 IMD to wallet 2** `0xA02c46e76283677Ca4cB7cf152474477C0f40A88`. Recipients and amounts are frozen compile-time constants; `checkSplit` proves in integer wei that the parts sum to exactly 1 IMD, that the two wallets get equal amounts, and that the recipients are distinct. If the check fails, the site refuses to load and checkout stays closed. Each leg carries the request id in its calldata. Orders saved before this round that had already sent the old 0.25 IMD leg keep split v1, so they are never charged twice. | `web/src/config.ts:56`, `web/src/config.ts:70`, `web/src/checkout.tsx:161`, `web/src/orders.ts` |
| **Checkout** | Four payments (Swarm, wallet 1, wallet 2, burn), each verified from its receipt before the next is sent. The reconciliation, duplicate refusal, pending, unseen and dropped handling is unchanged and now covers the wallet-2 leg. Customers see 1 IMD plus gas; the internal split appears only on `#/admin`. | `web/src/checkout.tsx` |
| **Developer accounting** | `#/admin` opens for either wallet after a signed one-time message. It shows totals for wallet 1, wallet 2, the burn and Swarm research, each bound on chain to an IMD PICKS request; unattributed transfers are listed separately. | `web/src/pages.tsx:711`, `web/src/swarm.ts` (`scanLegs`) |
| **Structured output, schema 2** | `imd-picks.prediction/2.0.0`: event and participant ids, every market outcome, probability with interval, odds (decimal and American, sportsbook, timestamp), break-even, no-vig, EV, edge with its basis, overround, completeness, highest-probability, best-value and recommended labels, settlement rule, verdict, confidence, evidence quality, arguments for and against, risks, sources, brief, model and converter versions, stated agent participation, and the original prediction verbatim. | `web/src/predict.ts` |
| **Label fix (recovered UFC report)** | The recovered table gave each bout only the side with the higher EV, so that side, often the underdog, was tagged "Highest probability". Both fighters now keep their own win estimates; only the priced side carries odds and EV. The label goes to the higher probability, and only when the market is complete. "Strongest/weakest selection", which ranked value picks by their probability, is replaced by "Highest-probability call", "Least certain call" and "Best estimated value". | `web/src/swarm.ts:118`, `web/src/predict.ts:167`, `web/src/pages.tsx:299` |
| **Validation and settlement** | Each report runs calculation checks: probability and odds ranges, interval, sum to 100%, stated vs recomputed EV, recommended without value, and most probable winner vs probabilities. Settlement rules: moneyline (a draw or no contest voids it), 1X2, spread and total with push, BTTS. Method, round, distance and props stay manual, never guessed. | `web/src/predict.ts:284`, `web/src/predict.ts:125` |
| **Research brief v5** | Lists every market per sport from the request, asks for schema 2 with every outcome so each market sums to 1, at most one positive-EV recommendation, and the agents that actually ran. Bodies are 5.1, 5.7 and 7.1 KB for 1, 5 and 14 events. The duplicate key is unchanged. | `web/src/orders.ts:82` |
| **Learning** | The chronological holdout adds a bookmaker baseline (Brier on the same picks), holdout log loss, and a promotion gate: the recalibrated version is adopted only if it lowers both Brier and log loss out of sample. Each evaluation is appended to an auditable history (`imd-picks:learning:v1`) that is never edited. | `web/src/backtest.ts:114` |
| **Report UI** | Per-event market comparison table, a "Download structured report (schema 2)" button, a collapsible calculation-checks list, and "Agent participation is not stated in this report." when the report doesn't state it. 53 new strings are translated into all 9 non-English languages. | `web/src/pages.tsx:399`, `web/src/i18n-ui/v5.ts` |

### Validation this round (actual results)

- `cd web && npm run build` (runs `tsc --noEmit`, then `vite build`): **pass**. Only the existing chunk-size warning (viem).
- `node web/scripts/i18n-check.mjs`: **pass**. 564 strings in 9 non-English languages, placeholders kept.
- Unit tests (`test/scratch/unit.ts`, esbuild, then node): **49 passed, 0 failed** (`artifacts/unit-results.txt`). They cover:
  - split arithmetic in wei, refusing a changed recipient or an unequal split, v1/v2 order compatibility, and the wallet-2 calldata binding
  - odds conversion, no-vig, EV, break-even
  - the recovered-table labels
  - validation errors, incomplete-market label withholding, all settlement rules including pushes
  - the schema-2 round trip
  - the chronological freeze and leakage guard, bookmaker baseline, promotion gate, history append
  - 1/5/14-event brief sizes and the duplicate key
  - **live**: the one paid IMD PICKS analysis was read from Ethereum, its report hash verified, and it converted to 14 schema-2 events with 0 errors and 0 mislabeled highest-probability tags, 3 picks and 11 no-picks preserved. That output is the verified sample `artifacts/samples/recovered-ufc-report.v2.json`.
- Render tests (`test/scratch/render.tsx`, the real `ReportView` server-rendered from that live sample): **14 passed, 0 failed** (`artifacts/render-results.txt`). They cover:
  - 14 market tables with exactly one Highest-probability tag each
  - the new columns and labels, and the schema-2 download
  - Japanese, French, Pidgin and Thai strings
  - the export carrying the 4-payment checkout and wallet 2
  - `index.html` metadata and relative asset URLs
- **Not run this round**: the design probe and the Playwright browser tests. Chromium could not start on this machine (`libatk-1.0.so.0` missing; no root to install it). Nothing was checked in a browser this round: no 390/1440 screenshots, real-browser overflow or contrast measurements, or click-through of checkout on mobile or desktop. The previous round's 16/16 probe and 35 browser checks covered the pages before this change. The new table scrolls inside the existing `.mkt-wrap`, and no new type sizes were added.

### Blockers and what is still needed (precise)

- **Paid research stays paused** (`PAID_RESEARCH_OPEN = false`). The brief allows payments only after successful end-to-end verification. That needs real 1-, 5- and 14-event payments from a funded wallet in a MetaMask or Rabby browser session, and neither exists here. No transaction was sent, so there is **no payment evidence for the new split**. The first live payment should be checked on `#/admin` and Etherscan: 0.5, 0.25, 0.125 and 0.125 IMD, all bound to one request id.
- **Atomic payment** needs a router contract that pulls 1 IMD once and pays the Intake, burn and both wallets in one transaction. This job may not deploy contracts, so the payment stays sequential with idempotent, request-bound recovery.
- **Refunds** cannot be automatic or secure without an escrow contract, which the requester would have to deploy; the burn is irreversible. **Server-side scheduled updates and push notifications** need backend infrastructure, which a static IPFS export cannot hold. Updates run in the open tab: the schedule refreshes on a timer, and settlement and backtests run on view.
- **Licensed data**: there is no odds, injury, lineup or player-stat feed and no key. ESPN's public API is the only source, so prop markets settle manually.
- Agent counts and roles are shown only when the Swarm's own report states them. The one delivered report does not.
- The translations are the worker's own and were not reviewed by native speakers.

## Global Intelligence & Production upgrade (2026-11-28, previous round)

What this round changed (source in `web/src`):

| Area | Change | Files |
|---|---|---|
| **Languages** | An 11-language select replaces the EN/FR toggle: English, French, Spanish, Russian, Japanese, Chinese, Portuguese, Italian, Thai, Nigerian English, Nigerian Pidgin. The choice is stored under `imd-picks:lang`, defaults from the browser language (`pcm*` gives Pidgin, `en-NG` gives Nigerian English), sets `<html lang>` and picks the date locale. | `i18n.ts`, `i18n-langs.ts`, `i18n-pay.ts`, `i18n-ui/`, `main.tsx`, `games.tsx` |
| **Report retrieval (production fix)** | On 2026-11-28, ipfs.io and dweb.link answered HTTP 429 with a "switching to a service worker gateway" notice. The gateway order is now filebase, pinata, dweb, ipfs.io. `download()` skips any gateway whose bytes do not match the expected on-chain or manifest hash. | `swarm.ts` |
| **Recovering previous reports** | The one paid IMD PICKS analysis on chain (request `0x8d80…ba2c`, block 26,510,890, delivered at block 26,510,925) has a hash-verified `report.md` but no `report.json`. Its "Combined slip" table is now parsed into 14 structured predictions: 3 Bet, 11 No bet, plus the most probable winner and its probability for each bout. They enter the Track Record as recorded before the start (Dec 5). | `swarm.ts` (`fromSummaryTable`, `attachEvents`) |
| **Multiple markets** | The brief asks the Swarm to evaluate every available market (moneyline/1X2, spreads, handicaps, puck and run lines, totals, team totals, scorers, touchdowns, player stats, UFC method and round, tennis sets and games). It must give its own probability, the bookmaker's, and the EV for each, and name the highest-probability and best-value selections separately. Each report card shows a market table with **Highest probability**, **Best value** and **Recommended** tags. | `orders.ts`, `pages.tsx` (`Markets`) |
| **Sport-specific reasoning** | The brief now covers NHL goalies and special teams; NFL quarterback health, line matchups and weather; NBA rest and rotation; MLB starters, bullpen and park; tennis surface, serve/return and fatigue; and football lineups, xG and congestion. The UFC and no-automatic-favourite rules are unchanged. Event lines now carry ESPN's line and total. | `orders.ts` |
| **Learning mechanism (real, limited)** | Once the Track Record has loaded in the session, the next brief carries one line with the verified record settled before the request: value-pick results, mean stated probability vs hit rate, most-probable-winner record, and Brier score. The Swarm is told to correct bias with it, never to copy it. No model weights are trained, and the site makes no claim that they are. Only results settled before the request are used, so there is no look-ahead. | `pages.tsx` (`feedbackLine`), `swarm.ts`, `checkout.tsx` |
| **Settlement** | Team-sport totals (over/under) and spreads, handicaps, puck lines and run lines now settle automatically from ESPN finals. A push is void. UFC method/round, props and anything unreadable stay "manual", never guessed. The most probable winner is settled separately from the value pick. | `swarm.ts` (`lineSettle`), `pages.tsx` |
| **Track Record** | Adds accuracy by market, most-probable-winner accuracy, and Brier scores for value picks and for most-probable winners. Wins, losses, voids, by-sport accuracy, calibration, ROI, parlays and ineligible picks stay as before. | `pages.tsx` |
| **Matchup Center** | Compare now loads ESPN's game summary: last-five form pips with a momentum share, the injury report per team, and the head-to-head or season series. Individual sports state that ESPN publishes no summary. Expected lineups are stated as not in the public feed. | `insight.ts`, `games.tsx` |
| **Market labels and names** | ESPN's `details` was always labelled "Spread". It is now Point spread (NBA/NFL), Puck line (NHL), Run line (MLB) or Handicap, and **Favourite's price** when it is a moneyline (football, UFC, tennis). Totals read Total points, goals, runs, games or rounds. Team and matchup names wrap instead of being cut off with an ellipsis. | `insight.ts` (`lineLabels`), `games.tsx`, `styles.css` |

### On-chain verification this round (read-only, block 26,514,533)

- IMD `0xD34a…63B7`: `decimals()` 18, `symbol()` IMD, `name()` Identity.md, `totalSupply()` 4,214,952.958533 IMD. The dead address holds 875.58 IMD, the public burn ledger.
- Intake `0xa43e…de82`: `priceOf(job.open@job-1, IMD)` = 0.5 IMD, so the 0.50 IMD Swarm share exactly covers one job. `payTo()` is `0x4e0f…ADbc`.
- Intake logs since the deployment block: 1,102 `Requested`, 1,076 `Completed`. One is an IMD PICKS analysis, paid by the developer wallet for 0.5 IMD: tx `0xe881…a267`. It completed with status 0, and its manifest and `report.md` hashes both verify.
- Nothing was sent, signed or deployed.

### Validation this round

- `cd web && npm run build` (runs `tsc --noEmit`, then `vite build`): **pass**. Only the existing chunk-size warning (viem).
- **Unit tests** (`test/scratch/unit.ts`, bundled with esbuild, run in Node): **43 passed, 0 failed** (`artifacts/unit-results.txt`). They cover:
  - the real report table: 14 events, 3 Bets, probability kept apart from value
  - for 1, 5 and 14 events: body sizes (4.2 to 6.2 KB with a 280-character question and feedback, under 16 KiB), the duplicate key unchanged by feedback, events parsing back, and the brief's content
  - totals and spread settlement, including a push
  - market labels
  - highest-probability vs best-value
  - all 8 dictionaries aligned at 84 strings
  - language detection
  - a live ESPN NFL summary parse
  - **live retrieval of the on-chain report with both hashes verified and 14 structured predictions**
- **Browser interaction tests** (`test/scratch/e2e.mjs`): Playwright Chromium headless against the built `dist/`. All network goes through Node to the live ESPN, public Ethereum RPCs and IPFS. Result: **35 passed, 0 failed** (`artifacts/e2e-results.txt`). They cover:
  - the 390 first screen: h1, plus Select events, whose bottom edge is at 462px
  - 11 languages in the select. Each of the 9 non-English languages shows its translated main action, sets `html lang` and has no overflow at 390. Japanese survives a reload.
  - 156 live events
  - the Matchup Center with form, H2H and injuries on a football card. Its price is labelled Favourite's price, not Spread. The UFC note.
  - **1, 5 and 14 selections**: My Picks and the mobile checkout at 390 show 1 IMD, Connect and no internal split, with no overflow
  - the 15th selection refused
  - no overflow on Track Record, My Research, How, Swap and Research at 390
  - the **Track Record loaded from Ethereum, with 14 prediction rows**
  - the **recovered report** renders 14 pick cards with the market table and most probable winner, and Download report works
  - no page errors

  The first run found a test-timing defect: the check ran while "Loading…" was still showing. The wait was fixed and the run repeated.
- **Design probe** (`taste.mjs`, Playwright outside the repository): **16/16 pass** on the final export (`artifacts/taste-results.txt`).
  - The first run failed layout at 320: the header was 324px, because the language select was wider than the old toggle. Fixed with `.lang-sel` max-widths under 480 and 360px, rebuilt and re-probed.
  - The 390 screenshot was produced but not opened this round. The first screen was confirmed by the measured positions above.

### Release gate and integration blockers (unchanged facts, stated precisely)

- **Paid research stays paused** (`PAID_RESEARCH_OPEN = false`). The brief says to enable it only after end-to-end verification. That needs real 1-, 5- and 14-event payments from a funded wallet in a real browser extension, and neither exists on this machine.
  - What *is* verified end to end: Swarm submission and delivery for one real paid job (recorded above), task id, completion status, report retrieval with hash checks, permanent storage on IPFS plus the on-chain hash, and recovery from chain logs without a second charge.
  - Not verified here: new payments, wallet-prompt flows and on-chain duplicate refusal.
- **Refunds** cannot be automatic without an escrow contract the requester deploys. The burn is irreversible. Nothing was deployed.
- **Atomic payment**: the Intake takes one asset amount per request, so the developer and burn legs are separate transfers sent only after the Swarm request confirms. Each carries the request id, and reconciliation recovers them after an interruption. A single atomic 1 IMD split would need a requester-deployed router contract.
- **Data providers**: ESPN's public API only, with no licensed odds, injury or lineup feed and no key provided. Expected lineups and push notifications without an open tab are not available in a static export.
- **Translations**: every string the interface passes to `t()`/`tr()` (515 English source strings, including label tables such as tutorial steps, market labels and payment-verification notes) has an entry in all 9 non-English languages. Catalogues: `i18n.ts`/`i18n-flow.ts` (French), `i18n-langs.ts` (core), `i18n-pay.ts` (checkout, wallet, tutorial) and `i18n-ui/` (everything else, revision round 5). `node web/scripts/i18n-check.mjs` enforces it. Nigerian English uses the English copy with `en-NG` dates. None was reviewed by a native speaker. Reports themselves cannot be translated client-side: they are the Swarm's own text, though every label around them is translated.
- **Not verified**: screen-reader sessions, forced colours, physical devices, WalletConnect.

## Pages (hash routing)

| Page | Route |
|---|---|
| Home | `#/` |
| Sports | `#/sports` |
| My Picks | `#/picks` |
| My Research (dashboard) | `#/mine` (old `#/dashboard` and `#/history` redirect) |
| Track Record | `#/record` |
| Swap | `#/swap` |
| How It Works (tutorial, payment terms, responsible gambling) | `#/how` |
| All public analyses | `#/research` (linked from My Research and Home) |
| One analysis, shareable | `#/r/<requestId>/<block>` and `#/research/<selectionId>` |
| Restricted internal accounting | `#/admin`, rendered only for the developer wallet |

The public Token Economy page is removed. `#/economy` now lands on Home.

## What this upgrade added

- **Design.**
  - Desktop width goes from 1200 to 1360px.
  - The full header nav now starts at 1280px.
  - Cards are larger: a 320px minimum and a lift on hover.
  - The desktop hero gains a live "Next up" column.
  - Closed events read "Closed".
  - See `DESIGN.md`.
- **Navigation.** The seven requested pages, plus an **EN/FR** toggle (`i18n.ts`). The choice persists, sets `<html lang>`, and defaults from the browser language.
  - French covers navigation, Home, Sports, the selection panel, checkout (titles, steps, every error, the age confirmation and the payment terms), the wallet sheet and account menu, Swap, the research and report pages, Track Record, My Research, How It Works with the tutorial and disclosures, landmark names and the footer (`i18n.ts`, `i18n-flow.ts`).
  - Still English: messages the wallet or an RPC returns verbatim (for example viem's "HTTP request failed."), league names, and the operator-only accounting on `#/admin`.
- **Sports.**
  - Compare opens a matchup panel under each card: logos, records, a bookmaker no-vig bar, spread, total, margin, venue, local time and the research deadline.
  - Favourite teams and athletes (star) feed a Favorites filter.
  - A League select appears for multi-league sports.
  - A plain statement of the 3-hour research deadline.
  - The selection saves automatically, and Clear all empties it.
- **Payments shown to customers.**
  - The selection panel, checkout, receipts, dashboard and footer show **1 IMD plus gas**, with steps labelled as approval and payment 1–3 of 3.
  - The revenue split appears only on the restricted `#/admin`.
  - The required disclosure (three public transfers, part of each payment burned, refund limits) is under How It Works › Payment terms and disclosures.
  - The on-chain mechanics are unchanged: 0.50 IMD to the Swarm through the Intake, 0.25 IMD to the developer, 0.25 IMD burned, each bound to its request id.
- **Swarm brief** (`orders.ts`).
  - The brief now asks for independent specialists, a statistical model, both sides argued, a critical reviewer and a **mandatory final consensus**, with depth scaled to the budget.
  - It lists the full set of contextual factors and the UFC evaluation dimensions, with no automatic favouring of veterans or prospects, plus calibration without hindsight.
  - It asks for the most probable winner separately from value, and an `insufficient-evidence` verdict.
  - New `report.json` fields: `likelyWinner`, `strongest`, `weakest`, `followUp`.
  - The duplicate key is unchanged for analyses without a question.
- **Follow-up questions.** These are not free.
  - A question typed in the selection panel goes into that analysis's brief at no extra cost.
  - From a finished report, "Ask a follow-up" reloads the events that are still open, together with your question. That is a **new 1 IMD analysis**, and the cost is stated before checkout.
  - A question becomes part of the duplicate key, so a follow-up on an already-researched selection is not mistaken for a duplicate.
- **Report delivery.**
  - My Research recovers every analysis the connected wallet paid for from Intake logs. This works after a cleared browser, on another device and after a wallet reconnect, and re-checks every 2 minutes.
  - The research page shows elapsed time, a longer-than-usual note after 6 hours and an overdue note after 48 hours.
  - A failed report download offers Retry without a new payment.
  - The checkout's Ethereum price check is bounded at 25 seconds.
  - Browser notifications fire when a watched or paid report finishes; the user opts in.
- **Report view.**
  - Download the report (.md), the predictions (.json), or a 1200×630 PNG share card.
  - Strongest and weakest selection.
  - The most probable winner per event, and an "Insufficient evidence" badge.
  - Parlay legs can be removed and both parlay probabilities recalculate.
- **How It Works.** An **interactive tutorial** that reads the wallet, network, ETH and IMD balances and the selection live, then shows the next action: install, connect, switch, add ETH, swap for IMD, select, request.

## Source map (`web/src`)

| File | What it does |
|---|---|
| `main.tsx` | Shell, navigation, language toggle, Home (hero with Next up), My Picks, routing, dock, footer. |
| `i18n.ts` | Language state, `tr()`/`hasEntry()`, and the first French table. Strings are keyed by the English text. |
| `i18n-flow.ts`, `i18n-langs.ts`, `i18n-pay.ts`, `i18n-ui/` | The other catalogues (French flow; core, payment and remaining strings for es, pt, it, ru, ja, zh, th, pcm as arrays aligned with their key lists). |
| `prefs.ts` | Favourites, the follow-up question, and report-ready notifications, all in localStorage. |
| `games.tsx` | ESPN schedules for 11 leagues in 7 sports, odds parsing, no-vig, the 14-event selection, filters, event card, matchup, selection panel. |
| `orders.ts` | Job body (the Swarm brief), duplicate key (with optional question), receipt verification, reconciliation. |
| `checkout.tsx` | Payment: bounded live Intake price check, duplicate guard, exact approval, `Intake.request`, then the two remaining transfers, each verified from its receipt. |
| `swarm.ts` | On-chain scans, report download and hash verification over several IPFS gateways, parlay correlation model, ESPN settlement. |
| `pages.tsx` | Research list and view, Waiting, FollowUp, downloads and share card, Track Record, restricted Admin, My Research, Notifications, How It Works with Tutorial, responsible gambling. |
| `charts.tsx`, `markdown.tsx`, `wallet.tsx`, `swap.tsx` | Charts, the Markdown reader, EIP-6963 MetaMask/Rabby on Ethereum Mainnet, KyberSwap swaps (ETH, IMD, USDC, USDT). |

## Validation of this upgrade (2026-11-28)

Commands, from the repository root. The full record is in `artifacts/validation.md`.

- `cd web && npm run typecheck`: **pass**.
- `npm run build`: **pass**. Vite warns that the main chunk is 596 kB (190 kB gzip), mostly viem.
- **Unit tests** (`test/scratch/unit.ts`, bundled with esbuild, run in Node): **26 passed, 0 failed.** For 1, 5 and 14 events:
  - the duplicate key recomputed from the on-chain body equals checkout's key
  - the key is order-independent, and a moved line is the same analysis
  - bodies stay under 16 KiB, with or without a 280-character question
  - a question changes the key and parses back from the body
  - the older body format still parses, and the brief carries the consensus, UFC and insufficient-evidence instructions

  The tests found a real defect: a question cut at 280 characters could end in a space, so the key recomputed from the chain would differ. Fixed in `prefs.ts` (`cleanQuestion` trims after slicing) and retested.
- **Browser interaction tests** (`test/scratch/e2e.mjs`: Playwright Chromium against the built `dist/`; live ESPN passed through Node, Ethereum RPC forced to HTTP 503): **54 passed, 0 failed.**
  - Home h1, and Select events within the 390 first screen.
  - Navigation is exactly the seven pages, and `#/economy` lands on Home.
  - FR toggle: the h1, `lang=fr`, French nav, and the choice survives reload.
  - 156 researchable live events.
  - Select, the dock, Compare, local time and deadline, and the favourite star feeding the Favorites filter.
  - 14 selected, the 15th refused with a message, and the selection persists through reload.
  - For **1 and 5 events at 390 and 14 events at 1440**:
    - the panel shows 1 IMD plus gas and no split
    - the follow-up question persists through reload
    - checkout is titled for n and lists the question at no extra cost, with no split
    - without a wallet, the only action is Connect, and Escape closes checkout
  - No horizontal overflow on Sports, My Picks, How, My Research, Track Record, Swap, Admin and Research at 390.
  - `#/admin` is restricted without the developer wallet.
  - The tutorial has 7 steps with one current, and the disclosures and age rule are present.
  - No page errors.

  The run found that Swap overflowed at 390 (page 479px wide). Fixed by `main.wrap{grid-template-columns:minmax(0,1fr)}` and `min-width:0` on the swap card's children, then remeasured at 390px.
- **Design probe** (`node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste`, Playwright 1.64 outside the repository): **16/16 pass** on the final export.
  - 5 type sizes per width.
  - Contrast passes for all measured text (22 boxes over images were not measured).
  - 58 prose words on the 390 first screen.
  - 390, 1440 and live-data Sports screenshots were viewed.

### Not performed, and integration blockers

- **No real-money transaction was sent.** There was no funded wallet or browser extension on this machine.
  - The end-to-end tests stop at checkout without a wallet.
  - Not exercised in a live browser this round: payment confirmation, duplicate-payment prevention on chain, wallet reconnection with a paid order, and refunds.
  - What covers them: the earlier rounds' mocked-RPC replays (recorded below), the unit tests above for the duplicate key, and source that is unchanged except for labels.
- **Refunds** cannot be automatic. Once a job is open, the Intake has forwarded its share and the burn is irreversible. Automatic refunds would need an escrow contract the requester deploys. None exists, and nothing was deployed.
- **Result settlement** is automatic for winner and moneyline markets only. The only delivered live report has no structured predictions, so the Track Record has no verified results yet, and it says so.
- **Licensed sports data, injury and lineup feeds.** Schedules, logos, records and odds come from ESPN's public site API, usually one DraftKings line. No licensed feed or key was provided, so injury and lineup notifications are not offered. Athlete photos appear only where ESPN supplies them.
- **Notifications** work only while a tab is open. There is no push server in a static export.
- **Private admin.** A static site cannot hold secrets. `#/admin` opens only after the developer key signs a one-time message that verifies against `0x8302…41B0`. The figures it shows are public chain data, and anyone who reads the bundle can reproduce them.
- **Not verified:**
  - French copy reviewed by a native speaker (the translations are this worker's own)
  - screen-reader session, forced colours, and native 200% zoom
  - physical-device tests (mobile checkout was emulated at 390px)
  - WalletConnect and Coinbase Smart Wallet (not wired)
- **Alias** `imdpicksai.imd.site` was not configured, because naming is the publisher's step.

## Release gate for paid research

Paid checkout opens only when `PAID_RESEARCH_OPEN` in `web/src/config.ts` is set to `true` and the site is rebuilt. Before that, record here, for real runs with **1, 5 and 14** events on Ethereum Mainnet:

1. the approval, `Intake.request`, developer and burn transactions confirmed, and the request id;
2. the Swarm job delivered, the report fetched, its hash verified and the predictions parsed;
3. the report reopened after a reload and after disconnecting and reconnecting the wallet, without a second charge;
4. a duplicate attempt of the same selection refused on chain;
5. the failure paths: a rejected or reverted Swarm request (nothing else sent), a job that ends without a report (shown as ended, never pending forever), and the refund route the requester chooses for paid jobs that fail. The burn is irreversible, so any refund of it must come from the developer's share or a requester-funded escrow.

None of these were recorded in this run (no funded wallet or browser extension on this machine), so the gate stays closed. The token check (18 decimals, symbol IMD) and the live Intake price check still run and are shown, as separate prerequisites.

## Revision round 5 (2026-11-28): the whole interface translated in every language

Finding `ad1e1b4f…` (high): outside checkout and the tutorial, Spanish, Japanese and Pidgin showed English for most of the interface. **Reproduced.** I wrote an extractor (TypeScript compiler API) for every literal passed to `t()`/`tr()` in `web/src`, plus the tables passed indirectly (`NAV`, `DAYS`, `LABEL`, `DISCARD`, `STATUS`, `RESULT`, `SPORTS`, `verifyNote`, `lineLabels`, `errText`, tutorial `k`/`body`/`act`, backtest `reason`, the swarm `why`). Of 515 strings, 376 had no entry in es, pt, it, ru, ja, zh, th and pcm, and 29 had none in French. The extractor counts more than the reviewer's 391 because it includes the indirect tables.

What changed:
- `web/src/i18n-ui/` is a third aligned catalogue. `keys.ts` holds 371 English keys, and `es.ts`, `pt.ts`, `it.ts`, `ru.ts`, `ja.ts`, `zh.ts`, `th.ts` and `pcm.ts` hold one row each. `fr.ts` adds the 29 French gaps. The five league codes (UFC, NHL, NFL, NBA, MLB) map to themselves. The checkout and payment errors come first in source order (keys 0–13).
- `i18n.ts`: `tr()` also looks in `i18n-ui`, and the new `hasEntry(lang, key)` reports whether a language has its own entry.
- `web/scripts/i18n-check.mjs` is a persistent test, unlike the earlier one in `test/scratch/`. It extracts the keys as above, bundles `i18n.ts` with esbuild, and fails when any of the following holds:
  - a key has no entry in a non-English language;
  - an entry drops a `{placeholder}`;
  - a row of `i18n-langs`, `i18n-pay` or `i18n-ui` has the wrong length;
  - an `i18n-ui` row's `// N` index marker is out of place.
- Pidgin: I rewrote about 60 headings and sentences that I had first left identical to English (e.g. "No pick don settle yet.", "Our Track Record"). Technical nouns that Pidgin borrows (Balance, Network fee, Moneyline) stay as they are.
- `main.tsx`: the bookmaker-percentages note on Home now shows only when event cards are listed. With ESPN unreachable it was explaining percentages that weren't on screen, and it pushed the 390 first screen over the probe's 60-word copy budget (62).

### Validation this round
- `cd web && npx tsc --noEmit`: pass. `npm run build`: pass (chunk-size warning only).
- `node web/scripts/i18n-check.mjs` (run from `web/`): **PASS**, 515 strings × 9 languages, placeholders kept. Mutation check: deleting the last Spanish row made it fail with `FAIL es: 1 missing` and `FAIL i18n-ui es: 370 entries for 371 keys`. Restored afterwards.
- The reviewer's spot checks via `tr()` with `setLang('es')`:
  - "Search teams, fighters, players" → "Buscar equipos, luchadores, jugadores"
  - "Remove {x}" → "Quitar {x}"
  - "These selections cannot both win. Remove one to recalculate." → "Estas selecciones no pueden ganar ambas. Quita una para recalcular."
  - "Earlier payments could not be checked, so nothing was charged. {e}" → "No se pudieron comprobar los pagos anteriores, así que no se cobró nada. {e}"
  - Japanese and Pidgin give their own strings for the same keys.
- Browser test (`test/scratch/es-ui.mjs`, Playwright Chromium headless, built `dist/` on a local server, all non-local requests aborted, 390×844). It ran for each of the 9 non-English languages on the Sports, Track Record, My Research, Swap, How It Works, My Picks and Home pages. Checks:
  - the Sports search placeholder is translated;
  - `<html lang>` matches the language;
  - no catalogue string longer than 12 characters appears in English in the page text;
  - no horizontal overflow at 390;
  - no page errors.
  - Result: **145 passed, 0 failed**. The first run, on es/ja/pcm only, found 4 Pidgin pages showing English-identical entries. Fixed as described above.
- Design probe: see `artifacts/taste-results.txt`. Before the Home note fix it was 15/16 (copy budget at 390 was 62 words against a bar of 60, because ESPN is unreachable from this sandbox's browser).
- Limitations:
  - ESPN data was not loaded in these browser runs, so the matchup panel, report view and parlay calculator were checked through `tr()` and the coverage test, not rendered with data.
  - Translations are the worker's own, not reviewed by native speakers.

### Better Interface review of the changed parts
- **Writing:** every visible label, error and disclosure now reads in the chosen language. Payment errors still say what was and wasn't charged.
- **Accessibility:** `aria-label`s go through the same catalogues (e.g. "Filter by sport", "Selection panel", "Swap direction"), so screen-reader names are translated too.
- **Layout:** no overflow at 390 in any of the 9 languages on 7 pages (measured).
- **Typography, colors, UI:** unchanged (no new sizes, tokens or components).

## Revision round 4 (2026-11-28): release gate, share card, Home eligibility, header switch, schedule retry, French dates

Each finding was reproduced (from source or in Chromium) before it was changed. Answers are in `.imd-responses.json`.

| Finding | Reproduced | Fix |
|---|---|---|
| [high] Share card says "Verified on Ethereum" for an unverified report | Yes, from source: the button rendered whenever `games.length > 0`, regardless of `f.jsonOk` (`pages.tsx`) | **Download share card** renders only when `f.jsonOk` and at least one prediction row exists. The on-page verification warning is unchanged. |
| [high] French network switch widens the 320 page | Yes: the header button carried the full "Passer sur Ethereum" | Under 640px the visible label is "Ethereum", the accessible name stays "Passer sur Ethereum" / "Switch to Ethereum" (`wallet.tsx`, `.acct-short`/`.acct-long`). Under 360px the header gap is 8px. Checkout and Swap keep the full label. Measured: scrollWidth 320 at 320 (right edge 304), 390 at 390 (right edge 374). |
| [high] Home promotes closed events | Yes: Home ranked by odds without the 3-hour rule | Home filters to events open for research first, odds first, then eligible events without odds; "No events open for research right now" when none (`main.tsx`). |
| [high] Payment opens on a price check alone | Yes: `blocked` had no workflow condition | Release gate `PAID_RESEARCH_OPEN = false` (`config.ts`), checked in `blocked` and in `run()`; checkout shows the paused alert. The price note no longer says "payment is open". |
| [medium] Failed schedule stays cached | Yes: a resolved load with failed leagues was kept for the session | `useSchedule()` returns `retry`; `retrySchedule()` drops the shared load and every view reloads. **Retry schedules** on Home and Sports (EN/FR). A view mounted over a failed load older than 60s reloads by itself. |
| [medium] Nested Ethereum alerts on Home | Yes: `ReadFailed` used a filled `.note.err` with the raw error inside Home cards | `ReadFailed inline` on Home: plain "Could not load from Ethereum. Totals are unavailable." with Retry below, no surface, no request details. Other pages keep the full note. |
| [medium] French dates in English | Yes: `toLocale*String(undefined, …)` | All event, deadline and timestamp formatting uses the selected language's locale in the browser's time zone (`locale()`, `timeFmt`, `dayFmt`, `stampFmt`, `dateFmt` in `games.tsx`). |

### Validation this round

- `npm run build` (runs `tsc --noEmit`, then `vite build`): passes. Only the existing >500 kB chunk warning.
- **Interaction test** (Playwright 1.64 Chromium headless outside the repository, built `dist/` on a local server; ESPN, Ethereum RPC and an EIP-6963 wallet mocked; clock fixed at 2026-11-28T14:27Z, UTC, en-US): **22/22 pass**.
  - Home at 390, 4 NBA events with odds at +90/105/120/135 min and one without odds at +8 h: Upcoming and Next up show only the eligible fifth event. With only closed events: "No events open for research", zero cards.
  - All ESPN calls 503 (11 requests), then restored: Home shows "ESPN schedules could not be loaded." and Retry; in FR on Sports, **Recharger les calendriers** made 11 new requests and showed 16 cards, route unchanged. Home's Retry shows the recovered events.
  - FR at 390: day group "samedi 28 novembre", Heure locale "sam. 28 nov., 22:27", Fin des analyses "sam. 28 nov., 19:27"; back in EN "Saturday, November 28".
  - FR, wallet on chain 137: header switch named "Passer sur Ethereum", scrollWidth 320 at 320 (right 304) and 390 at 390 (right 374).
  - Wallet on chain 1 with 2 IMD, token IMD/18, Intake price 0.5 IMD, age box checked: for 1, 5 and 14 events the title matches the count, the paused alert shows, and **Pay 1 IMD and start the Swarm** is disabled. No page errors.
  - Ethereum RPC failing at 1440: both Home cards show the inline error with Retry, zero nested `.note`/`.card` surfaces, and no request body or library version.
- **Design probe** (`taste.mjs`): **16/16 pass** on the final export (51 prose words on the 390 first screen, cards inside cards 0). The 390 screenshot was viewed: logo, FR, Connect, hero with Select events, then Upcoming events.
- **Not performed:** a browser reproduction of the share-card finding. It needs an on-chain request with a failing report hash, and that was not mocked. The fix was checked in source and by typecheck. No real transaction was sent, and paid research stays closed (see Release gate).

### Better Interface review of the changed parts

- **Accessibility:** the narrow switch keeps a full accessible name that contains its visible word. Load failures use `role="alert"` with a real button. The paused checkout notice is `role="alert"`.
- **Layout:** the header fits inside its padding at 320. No new surface nests inside a card.
- **Writing:** errors state the cause, the status of the totals and the action ("Could not load from Ethereum. Totals are unavailable." · Retry). Raw RPC dumps are gone from Home.
- **Typography:** no new sizes (the probe counts 5 per width). Dates follow the chosen language.
- **Colors:** the error text uses the existing `--bad` on navy. The probe's contrast check passes.
- **UI:** a disabled pay button sits under a stated reason. The share card is offered only when its "Verified" claim is true.
- **Not checked:** screen-reader session and forced colours.

## Revision round 3 (2026-11-28): French through the paid flow, admin signature, home grid

Each finding was reproduced before it was changed. Answers are in `.imd-responses.json`.

| Finding | Reproduced | Fix |
|---|---|---|
| [high] French stops at checkout, wallet sheet, swap and report pages | Yes. `checkout.tsx`, `wallet.tsx` and `swap.tsx` had no `useT`, and `pages.tsx` research, report and How text was raw English | Every visible string in those files and in `pages.tsx` (research index, receipts, research view, waiting and overdue notes, follow-up, report, pick cards, parlay, Track Record, My Research, notifications, How It Works, tutorial, responsible gambling, admin gate) now goes through `t()`. Thrown and status messages use `tr()`. The French entries are in the new `web/src/i18n-flow.ts`, merged by `tr()` after `i18n.ts`. |
| [medium] Home rows leave empty columns at 1440 | Yes: `auto-fill` kept empty tracks | `.steps` and `.chart-grid` use `auto-fit` (`styles.css`). Measured at 1440: both rows span 56–1384. |
| [medium] Admin gated only by the reported address | Yes: `Admin()` compared addresses only | A `personal_sign` of a one-time message (address, origin, time, nonce) must verify against `DEVELOPER` (viem `verifyMessage`, then `publicClient.verifyMessage` for ERC-1271). Until then the card stays "Restricted". |
| [low] Landmark names English under FR | Yes | `aria-label={t(...)}` for "How it works", "Selection", "Selection panel", and also "Main", "Sections", the brand link, the sport filter, the swap selects and the close buttons. |

Commands, from the repository root:

- `cd web && npm run typecheck`: **pass**. `npm run build`: **pass**, with the same chunk-size warning (638 kB, 205 kB gzip, mostly viem).
- **Browser checks** (`test/scratch/fr.mjs`: Playwright Chromium against the built `dist/`, Ethereum RPCs forced to HTTP 503, live ESPN passed through Node): **45 passed, 0 failed.**
  - FR, 390 wide, no wallet: the home region is named "Fonctionnement". One of 155 live events added: dock "Sélection", aside "Panneau de sélection". The checkout heading reads "Payer 1 IMD pour 1 événement". The price-check failure is in French ("Le prix du Swarm n'a pas pu être lu : …"). The four steps, gas row, Connect button and terms link are French, with none of the old English left. The wallet sheet and its no-extension note are French.
  - FR with a stub EIP-6963 wallet connected: "J'ai l'âge légal là où je vis…", "Paiement depuis Stub Wallet 0x1111…1111", "Payer 1 IMD et lancer le Swarm".
  - FR: the Swap lede, labels, connect button and disclosure; a research page whose RPC read fails ("Demande 0xabab…abab : lecture impossible sur Ethereum…", "Réessayer"); How It Works (Swarm text, payment terms, refunds, tutorial, responsible gambling) with no English disclosure left; Track Record. Switching back to EN restores English.
  - Admin, 1440: a stub wallet reporting the developer address shows "Restricted" and **Sign in to open accounting**, not the accounting. `personal_sign` is requested once, for a message naming the operator, origin, time and a 32-hex nonce. A signature from another key leaves the page closed with "The signature did not come from the operator key". The accounting was not opened with the real key: no developer key is on this machine.
  - Home, 1440: the steps and the research/performance rows each span 56–1384px.
  - No page errors.
- **Design probe** (`taste.mjs --out test/scratch/taste`, Playwright 1.64 outside the repository): **16/16 pass**. The 390 screenshot shows the logo, FR, Connect, the section nav, "Beyond the Odds.", the slogan, one line and **Select events**. The 1440 full-page shot shows both home rows full width.

Better Interface review of this round's changes:

- **Accessibility:** landmark names follow the language (WCAG 3.1.2); `<html lang>` already switches. The admin sign-in error uses `role="alert"`.
- **Writing:** French copy keeps the English structure: what happened, that nothing was charged, what to do next. Placeholders replace string concatenation, so word order can change.
- **Layout:** `auto-fit` removes the empty tracks; no new overflow (the probe's layout check passes at 320, 390 and 1440).
- **Typography and colours:** no new sizes or colours. **UI:** the new admin button reuses `.btn.primary` with its disabled state.
- Not performed: a screen-reader session in French, native-speaker review, and French text length at 320 inside checkout (390 was checked).

---

## Earlier rounds (historical record)

The sections below describe the previous rounds as they were delivered. References there to the Token Economy page and the visible split describe the earlier interface, which this upgrade replaced.

## Verified contracts (Ethereum Mainnet, chain id 1)

Verified by the previous job with on-chain reads. The checkout re-verifies decimals, symbol and Intake price live before every payment.

| | Address | Notes |
|---|---|---|
| IMD token | `0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7` | `decimals()` 18, `symbol()` IMD |
| IdentityMD Intake v2 | `0xa43e6f75ee006411f79ac1c84120606c2330de82` | Sourcify-verified. `priceOf("job.open@job-1", IMD)` = 0.5 IMD |
| Developer wallet | `0x83027AD9d0D5374335086c539dADD1db983441B0` | receives 0.25 IMD |
| Burn address | `0x000000000000000000000000000000000000dEaD` | receives 0.25 IMD. The token has no `burn()`, and `transfer(address(0))` reverts, so this is the only permanent burn open to a holder |
| KyberSwap router | `0x6131B5fae19EA4f9D964eAc0408E4408b66337b5` | a swap route is refused unless it targets this router |

Nothing was deployed on chain by this job.

## How payment works (internal; customers see 1 IMD plus gas)

1 IMD per analysis of up to 14 events, split three ways:

- 0.50 IMD funds Swarm research through `Intake.request`.
- 0.25 IMD goes to the developer.
- 0.25 IMD is burned.

Safeguards:

- **Release gate: paid research is closed in this export.** `PAID_RESEARCH_OPEN` in `web/src/config.ts` is `false`, so checkout shows "Paid research is paused while we verify report delivery and recovery." and the pay button stays disabled for every selection size, and `run()` refuses to send anything. See "Release gate" below for what must be recorded before it is set to `true`.
- The Intake price is read live, and payment stays closed unless 0.50 IMD covers it. This is a separate prerequisite: passing it does not open payment.
- The approval is for exactly 0.50 IMD, never unlimited.
- **Duplicate key.** A selection is identified by payer plus its sorted event identities (league path, ESPN id, start time). Bookmaker odds and brief wording are not part of the key, so a moved line is still the same analysis (`selectionId` in `orders.ts`).
- **Duplicate check.** It runs locally and against every `Requested` log this payer sent since the Intake's deployment block (26,164,897). On-chain bodies are compared by their parsed events. If any log range cannot be read, checkout refuses to pay rather than risk a second charge. When an on-chain duplicate is found, the developer and burn legs already sent for it are recovered from IMD `Transfer` logs, so they are not sent again.
- **Hashes are not payments.** A saved transaction hash is never treated as proof. Before anything else is sent, `reconcileOrder` re-reads every saved hash (`txState` in `orders.ts`):
  - Confirmed with the expected `Requested` event or IMD `Transfer`: the step is marked paid.
  - Still pending: payment stops until it confirms. Its nonce is saved.
  - Ethereum cannot be read (RPC error, HTTP 5xx, timeout): the hash is kept and payment stops. "Finish the remaining payment" retries the check.
  - Unknown to the chain: the hash is kept and payment stops, unless the nonce it used has already been taken by another confirmed transaction. That is a proven drop or replacement, and only then is the hash cleared. A visitor who cancelled the transaction in their wallet can discard a never-seen hash with an explicit button.
  - Reverted (a mined receipt with status failed, or without the expected effect): the step is cleared, so it can be retried.
- **Each leg names its request.** The developer and burn transfers are `IMD.transfer(to, 0.25 IMD)` with the 32-byte request id appended to the calldata. The token ignores trailing bytes; an `eth_call` of a transfer with the suffix returned `true` on 2026-11-28. Token Economy counts a developer or burn transfer only when its transaction input carries a request id from the same payer, at the checkout amount, after that request. Any other transfer is listed as unattributed and left out of the totals.
- The developer and burn transfers are sent only after the Swarm request is confirmed from its receipt. A failed request therefore costs nothing more.

## Revision round 2 (2026-11-28): six reviewer findings

Each finding was reproduced in source before it was changed. Answers are in `.imd-responses.json`.

| Finding | Cause found | Fix |
|---|---|---|
| Receipt outage cleared the payment hash | `txState` turned RPC errors into "not found" (`.catch(() => null)`), and "not found" cleared the hash | Errors are kept apart from viem's `TransactionReceiptNotFoundError`/`TransactionNotFoundError`. Unreadable and never-seen hashes are kept and block sends. A hash is cleared only on a mined revert, a nonce proven taken by another transaction, or the visitor's explicit discard. |
| Finished WTA matches and UFC fights stayed unsettled | ESPN's `summary` route returns 400/404 for a competition inside a tournament or card | `competitionOf` reads the scoreboard of the scheduled day (and one day either side) and picks the competition by its id. Unreadable stays pending. |
| A selection paid with the first build's body was not recognised | The parser ignored the `(ESPN id L:E:C)` suffix | It now maps league id to path and takes the competition id, giving the same canonical id as the current body. |
| Token Economy counted unrelated transfers | Every payer transfer to the developer or burn address was summed | Only legs whose calldata names a request count. Others are listed under "Unattributed transfers". |
| The share page showed the delivery manifest | `fetchReport` did not follow the manifest's `files` | Once the manifest matches the on-chain hash, each listed file is downloaded and checked against its declared SHA-256; verified Markdown is rendered. IPFS gateways fall back from ipfs.io to Filebase, Pinata and dweb.link. |
| Home's performance panel showed activity counts | Counts were labelled as performance | Activity counts moved to Recent research. Verified performance shows the Track Record's eligible wins, losses and single-pick accuracy, or "No verified results yet". |

Commands, from the repository root:

- `cd web && npm run typecheck`: **pass**. `npm run build` (`tsc --noEmit && vite build`): **pass**. Vite warns the main chunk is 567 kB (180 kB gzip), mostly viem.
- **Source replay** (`test/scratch/replay.ts`, bundled with esbuild, run in Node). The JSON-RPC is mocked with ABI-encoded logs. ESPN, IPFS gateways and api.imd.fun are live, and ipfs.io is forced to 429. **21 passed, 0 failed.**
  - Pending request hash: kept, nonce 7 saved.
  - JSON-RPC errors on both lookups: kept, reported as unverified.
  - HTTP 503 from every RPC: request, developer and burn hashes all kept.
  - Not found with the nonce unused: kept. Not found with the nonce taken: cleared. Not found with no saved nonce: kept.
  - WTA 186822: Won ("Martina Trevisan def. Ayana Akli 6-1, 6-2"). UFC 401935762: John Mitchell Won, Shoaib Yousaf Lost. An unknown fight id stays pending.
  - The legacy body `… — starts 2026-12-05T18:00:00.000Z (ESPN id 2:401:401)` parses to `football/nfl` / `401`. Its selection id equals the current one (`0xa1984e83…`), and `findOnchainDuplicate` returns the earlier request.
  - Separate 10 IMD and 7 IMD transfers: 0 attributed. A request-bound 0.25 + 0.25: counted. An exact 0.25 without the id: unattributed.
  - The live manifest `bafybeiaaw2f…/result.json` came through Filebase after the ipfs.io 429 and matches `0x3369…da11`. `artifacts/report.md` (44,037 bytes) matches SHA-256 `c46e9a75…2380` and is the report text. A wrong on-chain hash stops the manifest from being followed.
  - The Home summary counts an on-time loss (W 0, L 1, 0%) and excludes a late win.
- **Browser replay** (`test/scratch/browser.mjs`: Playwright 1.64 Chromium headless shell against the built `dist/`, RPC mocked, ipfs.io 429). **10 passed, 0 failed.**
  - The share page `#/r/0x8d80…2c/26510890` renders the report (heading "IMD PICKS · UFC Fight Night Riyadh", the "Combined slip" table), not the manifest JSON, with "artifacts/report.md · hash verified · 44,037 bytes". No page errors. No overflow at 1440 or 390; the wide table scrolls inside its own box.
  - Home at 390: Recent research shows "Analyses paid on Ethereum 1 · Reports delivered 1". Verified performance shows "No verified results yet": the only delivered report is Markdown with no structured predictions.
  - Token Economy at 1440: Swarm 0.5, developer 0, burned 0. The 10 and 7 IMD transfers are listed as unattributed.
- **Design probe** (`taste.mjs` on the final export, Playwright 1.64 installed outside the repository): **16/16 checks pass**. The 390 screenshot was inspected: logo, Connect, section nav, "Beyond the Odds.", the slogan, one line and **Select events**.

Better Interface review of this round's changes (`markdown.tsx`, the report card, `HomePerformance`, Unattributed transfers, the checkout messages and discard button):

- **Accessibility:** report tables sit in a focusable, labelled scroll region; headings keep one `h1` per page; checkout outage messages use `role="alert"`; the discard button names the step it discards.
- **Layout:** wide tables scroll inside `.md-table`, and the page does not scroll sideways at 390 or 1440 (measured in the browser replay).
- **Writing:** each blocked state says what happened, that nothing was sent, and what to do next ("Retry the check in a minute").
- **Typography:** only existing scale tokens (`--t-xs`, `--t-m`, `--t-l`); the probe still counts at most six sizes.
- **Colors:** only existing role tokens.
- **UI:** new buttons reuse `.btn.ghost.small` with its hover, focus and disabled states.
- No finding was open after the final build. Not performed: screen reader session, forced colours, measured contrast on the new report card (it uses the same text/card pair the probe measured elsewhere).

Limitations of this round:

- The checkout's click path for the outage case was not replayed in a browser this round. `run()` calls the same `reconcileOrder` and returns before any send when it reports pending or unverified steps. That function is what the replay tests. The earlier round's browser checkout tests are not in this tree.
- **Request-bound legs.** Developer and burn legs paid before this round carry no request id, so Token Economy lists them as unattributed. They are not counted.
- **The one delivered report has no structured predictions.** The live report.md has tables but no JSON block, so the Track Record lists it under "Delivered but not verified" ("no structured predictions"), and Home shows "No verified results yet". Reading probabilities out of free-form Markdown tables would be a guess.

## Revision round 1 (2026-11-28): reviewer findings

Each of the nine high findings and three advisories was reproduced before it was fixed. Answers are in `.imd-responses.json`. Commands run, from the repository root:

- `cd web && npm run typecheck` and `npm run build`: **pass**. Same chunk-size warning as before.
- **Source tests** (`test/scratch/unit/t.ts`, bundled with esbuild, chain and fetch mocked, no funds): **24 passed, 0 failed.**
  - The same NFL event priced at +110/-130 and at +120/-140 gives one selection id. A body already on-chain with the old line is found as a duplicate.
  - The JSON envelope body parses to 1 event, and the old plain-text body still parses.
  - When `getLogs` fails, `scanAnalyses`, `analysisById` and the duplicate check all reject instead of returning `[]`.
  - The scan starts at block 26,164,897 and covers block 26,874,000 and the head with no gaps.
  - A report.md that verifies does not verify a sibling report.json. A hashed report.json verifies, a mismatching hash does not, and a JSON block inside the hashed report.md does.
  - A `match handicap -20.5` pick goes to manual settlement; moneyline and match-winner picks settle.
  - A saved request hash with no receipt stays pending. A dropped one is cleared. A reverted request or developer transfer is cleared.
- **Browser tests** (`test/scratch/e2e/run.mjs`, Playwright Chromium against the built `dist/`): **35 passed, 0 failed.** Schedules are live ESPN bytes passed through a Node-side route, because ESPN's edge returns 403 to this headless browser's fingerprint. The JSON-RPC is mocked with ABI-encoded `Requested`/`Completed` logs and SHA-256-hashed reports; the wallet is an EIP-6963 test provider.
  - **320, 390, 768 and 1099 px:**
    - The dock appears on Sports and opens checkout.
    - My Picks shows the selection panel with "Research 1 event for 1 IMD" and Save, and saving "Weekend" works.
    - There is no horizontal overflow.
  - **Header:** no overflow at 1100, 1200, 1280, 1366, 1439 and 1440 px with Connect. Connected, there is no overflow at 1200, 1440 and 1600 px; at 1440 px the account control ends at x=1416.
  - **Share page at 320, 390 and 1440 px:** the page width equals the viewport. The badge shows the full "Guiomar Maristany Zuleta De Reales · match winner". The heading reads "Analysis of 1 event" and lists 1 event.
  - **Track Record**, with three cases:
    - A correctly hashed but late WTA pick (recorded 03:00, start 01:00) is listed as "recorded after start, not counted".
    - An on-time losing NFL pick is counted. Result: Wins 0, Losses 1, accuracy 0.0%, ROI -1.00 u, Ineligible 1.
    - A forged sibling report.json is listed under "Delivered but not verified" and left out of every number.
  - **Failing `eth_getLogs`:** Home, Swarm Research, Track Record and Token Economy show "could not be read… unknown, not zero" with Retry, and no zero totals.
  - **Focus:** checkout moves focus into its dialog. The wallet sheet traps Tab and Shift+Tab over 11 presses. Escape closes only the top sheet and returns focus to "Connect a wallet to pay".
  - **Checkout resume:** `Intake.request` returns a hash with every receipt null. After a reload, "Finish the remaining payment" sends **no** transaction, the Swarm stage is not marked done, and the pending message is shown.
- **Design probe** (`taste.mjs`, rerun on the final export): **16/16 checks pass**. The 390 first screen was inspected. It shows the logo, Connect, section nav, "Beyond the Odds.", the slogan, one line and **Select events**.

## Validation from the previous round (worker side, 2026-11-28)

Commands, from the repository root unless noted:

- `cd web && npm run build` (`tsc --noEmit && vite build`): **passes**, no type errors. Vite warns the main JS chunk is 545 kB (173 kB gzip), mostly viem.
- **Unit tests**: `test/scratch/unit.ts`, bundled with esbuild and run in Node against live ESPN. **15 passed, 0 failed.**
  - American odds to implied probability.
  - Two-way and three-way no-vig probabilities each sum to 1, and an incomplete line gives none.
  - Independent parlay legs multiply.
  - A same-event correlation raises the joint probability (0.60 × 0.70 legs give 0.5115 instead of 0.42), and the result is deterministic.
  - ESPN parsing gave UFC 22 events, NHL 21 (13 with moneylines), NFL 11 (11), NBA 22 (4) and Premier League 9 (9).
  - Records are parsed.
  - A 14-event job body is 2,559 bytes, under the 16 KiB Intake limit, and is order-independent.
  - Events parse back from the body with ESPN ids, and the previous job's body format still parses.
- **Design probe**: `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` passes **16/16 checks**: render, layout (no horizontal scroll at 320, 390 or 1440), targets, contrast, casing, tracking, eyebrows, type-sizes, type-faces, glyphs, slogans, repetition, copy-budget, chrome, motion and share.
  - 390: four sizes in use plus one one-off.
  - 2 families and 2 weights.
  - 45 words of prose on the 390 first screen.
  - I looked at the 390 screenshot: header with logo and Connect, section nav, then "Beyond the Odds.", the secondary slogan, one plain line and the **Select events** button, all on the first screen.
- **Browser checks** (Playwright Chromium headless shell, `test/scratch/dbg.mjs`): the Sports page at 390 renders the sport chips, date filter, search, hint and footer. Screenshot inspected.

### Not performed / limitations

- **Browser network (previous round; superseded by the revision tests above).** The headless Chromium's own outbound HTTPS failed ("Failed to fetch") even though curl and Node reach ESPN, which serves `access-control-allow-origin: *`. Routing through Playwright did not fix it. So the scripted browser walk-through could not get past the schedule load:
  - Not exercised in a browser: adding events, the 14 cap, search/date filtering, My Picks, checkout opening from the dock, Escape to close, and the connect sheet.
  - Covered instead: the same logic in the Node unit tests, plus source review.
  - The probe's screenshots therefore show the "schedules could not be loaded" state, not live event cards.
- **Fonts in the test browser.** The machine has no system fonts. The first probe run painted no text and crashed on the Sports page. Adding DejaVu under `/tmp` for testing fixed both; this is not a site defect (the site bundles Inter and Space Grotesk).
- **No real-money transactions** were sent: there was no funded wallet and no browser extension. Payments, burns, swaps and Swarm execution rely on the previous job's `eth_call` simulations and the unchanged checkout code.
- **Delivered analyses (updated in revision round 2).** The Swarm has since delivered at least one report, a manifest pointing to report.md (see above). The previous round tested the report view only on synthetic inputs.
- **Agent count** is set by the Swarm and its budget, not by this site. It is shown only when the report states it. "200+ agents" cannot be promised by a 0.50 IMD job and is not claimed.
- **Refunds.** A Swarm request that reverts charges nothing more. Once a job is open the Intake has already forwarded 0.50 IMD, and burned IMD cannot return. Automatic refunds would need an escrow contract the requester deploys; none exists.
- **Bookmaker odds** are what ESPN publishes, usually one DraftKings line. **Settlement** is automatic for winner/moneyline picks only; other markets are marked for manual settlement.
- **Wallets.** WalletConnect and Coinbase Smart Wallet are not wired, as in the previous build. Phones use "Open in MetaMask / Coinbase Wallet".
- **Archive scans** start at the Intake's deployment block, 26,164,897. It was found by bisecting `eth_getCode` on an archive RPC: there is no code at 26,164,896. Scans read about 39 ranges of 9,000 blocks. publicnode refuses ranges older than about 50,000 blocks, so the RPC list falls back to tenderly's and mevblocker's public endpoints, which serve older logs with CORS (checked 2026-11-28). If every endpoint fails a range, the page says so and offers Retry.
- **Reports with a separate report.json.** The on-chain hash covers one file. Predictions count as verified only when they are that file, or a fenced JSON block inside it. A report.json beside a hashed report.md is shown as unverified and is left out of the Track Record.
- **UFC photo.** No mixed-martial-arts photo was available among the sourced images, so the UFC tile uses a combat-conditioning training photo.

### Better Interface review (six domains)

Scope: all nine pages, the selection panel, checkout, the connect sheet and swap, in `web/src`. Rendered evidence comes from the probe at 320/390/1440 for Home, and a 390 screenshot of Sports.

- **Accessibility, checked.**
  - Covered: skip link; `main` gets focus on route change (`main.tsx` useHash); one `h1` per page; `aria-pressed` on event cards and chips; `role="status"` on the selection hint and loading lines; `role="alert"` on payment errors; dialogs with `aria-modal`, Escape and a labelled heading; native `select`/`input` with labels.
  - Reduced motion stops the hero drift, shimmer and pulse (`styles.css` media query); the probe confirms none keep running.
  - Not performed: screen reader session, forced colors.
- **Layout, checked.** Mobile first; the selection panel becomes a sticky sidebar from 1100px. On smaller screens a fixed dock ("n selected · Research for 1 IMD") keeps the main action reachable, with footer padding so it never covers text (probe: no floating control over text).
- **Writing, checked.**
  - Verb-first buttons: "Select events", "Research 3 events for 1 IMD", "Copy share link", "Connect wallet".
  - Errors say what failed and what happens next.
  - Finding (MEDIUM, `web/src/main.tsx` Home section): an empty schedule showed "All 0 events" with no explanation. Fixed: a status note and a "Browse sports" link. Rebuilt.
- **Typography, checked.**
  - Six-step scale, 13/15/17/22/28/40, with 40 becoming 56 from 900px. The probe found at most 5 per width.
  - Space Grotesk 600 for display, Inter 400/600 for text, tabular figures for numbers, `text-wrap: balance` on headings and `pretty` on paragraphs.
- **Colors, checked.**
  - Brief palette as role tokens (`--bg`, `--card`, `--mint`, `--text`, `--muted`).
  - The probe measured every solid text pair at 4.5:1 or more.
  - Not measured: 22 text boxes over the photos and gradients. The hero and tiles use a dark scrim under the text.
- **UI, checked.**
  - Buttons have rest, hover (gated by `hover: hover`), active, focus-visible and disabled states.
  - No `transition: all`; no border plus shadow on one surface; no cards in cards (probe).
  - Charts use the stated empty states.

Completion: complete for the stated scope, except for the browser interaction walk-through listed above.

Photos: Unsplash, under the Unsplash License. Schedules, records, logos and odds: ESPN's public site API, which remains its owners' property.


## Revision (2026-11-28): reviewer findings on the payment engine

What changed:
- `contracts/src/ImdPicksEscrow.sol`: `retry` removed. One order is one Swarm job and one charge of exactly 1 IMD. Failure or timeout refunds 0.5 IMD.
- `web/src/engine/sdk.ts`: `windowed` bounded log reads; `ordersByPayer` keeps progress per payer; `requestBlockOf` is used by checkout; `orderOfRequest`.
- `web/server/indexer.ts`: digest normalisation (bare SHA-256), `index.json` per archived request, `/reports/<requestId>[/<artifact>]`, `/accounting` 403, `--accounting` CLI.
- `web/src/swarm.ts`, `web/src/pages.tsx`, `web/src/escrow.tsx`: archive fallback (`VITE_IMD_ARCHIVE_URL`) with hash checks, an automatic download retry each minute, failure page from the linked order, rerun UI removed. New strings are translated in `web/src/i18n-ui/v9.ts`.

Build variables after an authorized deployment: `VITE_IMD_ESCROW=<address> VITE_IMD_ESCROW_BLOCK=<deployment block> [VITE_IMD_ARCHIVE_URL=https://<indexer host>] npm run build` (from `web/`). None is set in this export, which keeps the existing checkout.

Commands run on the final source and their results:
- `cd contracts && FORK_URL=<mainnet RPC> ./test.sh` (solc 0.8.28): **42/42 pass** (37 unit and fuzz at 1,000 runs, 1 invariant suite with 4 invariants, 4 fork). Output: `docs/validation/contracts-test-results.txt`.
- The reviewer's proof `Proof_10ae7931f627.t.sol`, copied to test/scratch with forge-std remapped: FAIL on the previous tree (`1500000000000000000 != 1000000000000000000`), PASS now.
- `cd web && node --test server/indexer.test.mjs`: **8/8 pass**.
- `npx tsc --noEmit` and `npx tsc --noEmit -p server/tsconfig.json`: no errors. `node scripts/i18n-check.mjs`: PASS, 607 strings in 9 languages.
- `npm run build`: OK. `dist/` was rebuilt after the last source change.
- Not run this round: the taste probe and browser rendering. Playwright installed, but Chromium could not start on this machine (`libglib-2.0.so.0` missing), so no screenshot or rendered observation is claimed. Layout and CSS are unchanged from the accepted round; only status text and buttons in the escrow views changed.
