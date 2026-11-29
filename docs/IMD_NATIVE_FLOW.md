# IMDPicks native IMD.fun operating guide

**Release status (2026-11-29)**: the direct IMD.fun checkout is merged as source. The workflow has **not** been fully tested. No payment has been made through it. `VITE_PAID_RESEARCH_OPEN` stays off in every default and public build until the [owner's acceptance run](#owners-acceptance-run) is recorded below. The production source imported for this work is [AgentStewLC/launch-3500-imd-picks-complete at 741da4053db911b89b94b902c37c0df8460dadc2](https://github.com/AgentStewLC/launch-3500-imd-picks-complete/commit/741da4053db911b89b94b902c37c0df8460dadc2).

## Customer flow

Select games → pay in IMD → Swarm research → receive report.

New purchases go through IMD.fun's existing Intake only. There is no site contract, no extra transfer to the developer or burn address, and no backend signing key. The code is in [`web/src/native/`](../web/src/native/), `NativeCheckout` in [`web/src/checkout.tsx`](../web/src/checkout.tsx) and `fetchNativeReport` in [`web/src/swarm.ts`](../web/src/swarm.ts).

1. **Prepare the request.** `nativeJobBody` ([`body.ts`](../web/src/native/body.ts)) builds one `research-report` body for 1–14 selected events. The body asks for predictions, probability estimates with intervals, supporting and opposing research, and at least 5 cited sources. It declares `artifacts/report.md` and `artifacts/report.json` (plus `artifacts/report.en.md` for a translated report). The body asks for no headcount. `validateNativeBody` ([`payment.ts`](../web/src/native/payment.ts)) checks it in the browser: size, JSON shape, a `research-report` objective of at most 8,000 characters, and 1–14 distinct scheduled events. IMD.fun's free check is not available to the page (see [Observed facts](#observed-facts-2026-11-29), fact A). **A body the site accepts can still be refused by IMD after payment.** The body is public on-chain, so it holds no private data. [IMD Intake and job body reference](https://imd.fun/docs/llms.txt)
2. **Pay from the customer's wallet.** On Ethereum mainnet the customer pays Intake v2 in IMD for `job.open@job-1`. The checkout quotes `priceOf(bytes32 action, address asset)` live, reads balance, allowance and ETH for gas, and asks for an approval first when allowance is short. Intake then pulls the payment in the `request` call. The checkout refuses to send anything unless the build has `VITE_PAID_RESEARCH_OPEN=true` ([`policy.ts`](../web/src/native/policy.ts)). Native payment has no automatic refund and no guaranteed delivery time.
3. **Confirm payment and admission.** `readNative` ([`client.ts`](../web/src/native/client.ts)) waits for 3 confirmations. It then matches the transaction, calldata, the single Intake `Requested` log and the payer's IMD `Transfer` to Intake's `payTo`. Next it polls `GET https://api.imd.fun/intake/1/<tx>` for that exact entry and takes the job UUID from `admission.result.jobId`. The on-chain request ID and the job UUID are kept separate. A 404 means the request is still being indexed. A reverted receipt is shown as failed. An Intake refusal is shown as **Research refused**, never as paid research in progress.
4. **Track the job.** The page reads `GET /jobs/<id>` and `GET /jobs/<id>/result`. Pending, researching, verifying, failed, refused and blocked are separate states. A report is never shown as completed unless the job says `completed`, the result says `complete: true`, and there is a confirmed on-chain `Completed` log for the same request. Reload and reconnect resume from the saved transaction hash without a second charge ([`orders.ts`](../web/src/native/orders.ts), [`view.tsx`](../web/src/native/view.tsx)).
5. **Verify before display.** `fetchNativeReport` checks the completion snapshot bytes against the on-chain `resultHash` (Keccak-256). It then checks each declared output against the SHA-256 and length in that snapshot, and validates report structure and coverage of every selected event. Missing or mismatched files stay visible as delivery problems, with a retry that only reads.

The imported configuration ([`web/src/config.ts`](../web/src/config.ts)) pins Intake v2 at `0xa43e6f75ee006411f79ac1c84120606c2330de82`, IMD at `0xd34a99bc0f67ae1bbd63c660e6d0b0dd03e263b7`, chain ID `1` and the action `job.open@job-1` as a right-padded `bytes32`.

## Observed facts (2026-11-29)

Each fact is an observation on that date and holds only within its stated limit. IMD.fun can change any of them.

| | Observed | Limit | What the site does |
| --- | --- | --- | --- |
| A | Free check `POST https://api.imd.fun/requests/check`: `OPTIONS` with `Origin: https://imdpicks.com` answers **404**. A `POST` carrying that Origin answers **403** `origin_not_allowed`. The same `POST` sent from a server (no Origin) answers **200**. | Checked from a command line, not from a browser on the live origin. Holds for this origin only. | The page cannot use the free check. The body is validated in the browser by `validateNativeBody`, and a refusal after payment is a real outcome that the page shows as **refused**. No server proxy was added. |
| B | `GET /intake/1/<tx>`, `/jobs/<id>`, `/jobs/<id>/result` and `/artifacts/<sha256>` on `api.imd.fun` answered with `access-control-allow-origin: *`. | Simple GETs from a command line with the imdpicks.com Origin. Not rechecked in a browser on the published build. Other artifact hosts or gateways a snapshot may name were not checked. | Tracking and report reads go directly from the browser to `api.imd.fun`. |
| C | No site signing key is needed for payment, admission, tracking or report reads. The customer's wallet signs both transactions. | The escrow verifier key (`VERIFIER_PRIVATE_KEY`) is still needed for **historical escrow orders only** (`verifyDelivery` / `rejectDelivery`). | New purchases need no backend and no secret. Never commit a key or put one in a build. |
| D | IMD.fun's job body allows a research panel of **at most 9**. The one past IMDPicks sports order, job [`3be0bfc6-0c5d-429d-b70e-1a4c89fe2c2a`](https://api.imd.fun/jobs/3be0bfc6-0c5d-429d-b70e-1a4c89fe2c2a), shows **one accepted seat** (one `research_report` node, accepted). | One order. IMD.fun decides staffing. | The site promises **no headcount**, and no figure of 1,999 agents. The body asks the Swarm to record only the agents who actually took part. |
| E | That order delivered **only `report.md`** as a named file ([result](https://api.imd.fun/jobs/3be0bfc6-0c5d-429d-b70e-1a4c89fe2c2a/result): one `files` entry, `artifacts/report.md`, 44,037 bytes). | One order, whose body was older than the current one. | The current body also declares `report.json`. If IMD delivers only `report.md` again, the report is shown as readable but incomplete, with `report-json` listed as missing. Nothing is invented. Whether IMD honours both declared outputs is unproven. |
| F | `https://imdpicks.com` serves the production repository's committed `dist/` at commit `741da405`. `https://www.imdpicks.com` answers **525** (Cloudflare: TLS handshake with the origin failed). | Checked by HTTP status and by matching the hashed asset names in the served `index.html` (`index-rp56MwCp.js`, `index-DFFF40-6.css`) with that commit's `dist/index.html`. The hosting account was not inspected. | Who may publish to imdpicks.com, and how `www` should be fixed, is **the owner's decision**. This repository does not publish. |

## Historical orders and signing

Preserve the historical escrow order lookup, settlement, refund and recovery routes, old saved orders, and the legacy on-chain report readers. Escrow `verifyDelivery` and `rejectDelivery` still require the escrow's immutable verifier. An operator who maintains historical settlement needs authorized access to that account through the legacy backend's secret store. The native purchase flow does not depend on the archive, its `/capacity` endpoint or the Worker's `PAYMENTS_OPEN` setting. The escrow checkout additionally needs `VITE_IMD_ARCHIVE_URL` to open. The native checkout needs only `VITE_PAID_RESEARCH_OPEN=true`. [Legacy Worker and Pages guide](CLOUDFLARE.md)

## Owner's acceptance run

Only the owner can do this, because it spends real IMD and publishes the site. Until every row below is filled in, **the workflow is not fully tested and the switch stays off** in every public build.

1. On the merged commit, from `web/`: `npm ci`, then `VITE_PAID_RESEARCH_OPEN=true npm run build`.
2. Publish that build to the origin the owner controls (see fact F), as a test deployment or a release the owner authorizes.
3. In a browser on that origin, connect a wallet that holds IMD for the live quote and ETH for gas. Select at least one open event and pay.
4. Leave the page open until the report renders. Reload once during research to confirm that tracking resumes without a second charge.
5. Fill in the record below. Then return to a build without the switch until the owner decides to release.

| Record | Value |
| --- | --- |
| Commit and origin published | _not recorded_ |
| Selected events and quoted price | _not recorded_ |
| Approval transaction hash (if any) | _not recorded_ |
| Request transaction hash | _not recorded_ |
| On-chain request ID | _not recorded_ |
| Admitted job ID | _not recorded_ |
| Each state seen, in order, with time | _not recorded_ |
| Completion transaction, `resultHash`, artifact hashes | _not recorded_ |
| Rendered report: predictions, probabilities, research, citations (screenshot or saved page) | _not recorded_ |
| Reload resumed without a second charge | _not recorded_ |

If IMD refuses the body after payment, record the refusal as the result. It is a valid outcome to test (fact A), but it does not prove the report path.

## Verification records

At commit 28ff85f, from `web/`, `npm ci`, `npx tsc --noEmit`, `node --test tests/*.test.mjs` (216 tests: 214 pass, 2 todo) and `node scripts/i18n-check.mjs` pass. Those tests are offline and simulated. The rows below were observed on 2026-11-29 on commit 40669c6; each is marked **live** (real IMD.fun or Ethereum data) or **simulated**. They found defects, and **a repair wave follows; its results are not recorded here.** The imported baseline's earlier results are historical. [Imported README and validation history](../README.md)

| | Kind | What was observed |
| --- | --- | --- |
| a | live | Past order `0xe881aee29502a10dd88ec2217e5c8b0fbea9a281f2cf68e485b0f77f6fcfa267` read through the site's tracker and report reader: paid, then verifying; `report.md` verified; 14 of 14 fights carried both probabilities, with 109 source links. `complete` stayed **false**, because that delivery had no `report.json`. |
| b | live | 30 real Intake transactions and 2 controls: 25 read as expected; 6 paid through other contracts stayed **pending** (not shown as paid); 1 unrelated revert read as **failed**. |
| c | simulated | Mainnet fork with real bytecode, 1, 5 and 14 games: an exact 0.5 IMD approval, one `request`, one transfer to the Intake's payee. The gas check came out **12,614 gas units short** for 14 games. |
| d | live | Six bodies (1, 5 and 14 games, English and Japanese) passed IMD's free check when sent from a server. A browser on imdpicks.com gets **403** from it (fact A), so the page validates locally. |
| e | simulated | Headless Chromium: a sale walked to "Report ready", 29 of 37 steps passed, and every confirmation gate held; the report cards lost their probabilities and sources. A failure walk passed 11 of 15 steps. |
| — | — | **Owner's acceptance run: not performed. No payment was made, and `VITE_PAID_RESEARCH_OPEN` stays off.** |

No signing key is needed to pay, be admitted, track or read reports (fact C). 1,999 agents an order is not an option IMD.fun documents (fact D). Merging into production, publishing imdpicks.com and the `www` 525 error are the owner's (fact F).

## Prior jobs

- **#507 repair**: completed and delivered a separate repository with a site payment wrapper, which conflicts with the direct Intake design. The imported trunk is kept, and new orders use Intake directly. [Public job](https://api.imd.fun/jobs/1c21662c-024a-4c4e-afd3-811c371660f1) · [Public result](https://api.imd.fun/jobs/1c21662c-024a-4c4e-afd3-811c371660f1/result)
- **#1113 development review**: completed a content review and delivered no implementation. [Public job](https://api.imd.fun/jobs/084260e9-348f-4c40-b6ac-b4838d9d60d5) · [Public result](https://api.imd.fun/jobs/084260e9-348f-4c40-b6ac-b4838d9d60d5/result)

The goal stays incomplete until the owner's acceptance run is recorded.
