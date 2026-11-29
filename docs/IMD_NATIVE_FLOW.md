# IMDPicks native IMD.fun operating guide

**Release status** — Native checkout is pending integration verification. Keep `VITE_PAID_RESEARCH_OPEN` false by default. The production source imported for this wave is [AgentStewLC/launch-3500-imd-picks-complete at 741da4053db911b89b94b902c37c0df8460dadc2](https://github.com/AgentStewLC/launch-3500-imd-picks-complete/commit/741da4053db911b89b94b902c37c0df8460dadc2).

## Customer flow

Select games → pay in IMD → follow Swarm research → receive the verified report.

1. **Prepare the request.** Build a research job body for the selected games. Ask for ranked predictions, probability estimates, supporting research and reliable source citations. Review the exact body with IMD's free validation endpoints before an authorized paid run. The body becomes public on-chain, so keep private data and wallet secrets out of it. IMD's protocol says, “The Intake contract takes the payment and the ask together: no request token, no x402 signature, no call to the API first.” Free validation is a preflight. [IMD Intake and job body reference](https://imd.fun/docs/llms.txt)
2. **Pay from the customer wallet.** On Ethereum mainnet use the existing Intake v2 and IMD ERC-20 for the versioned action `job.open@job-1`. Quote the current price with `priceOf(bytes32 action, address asset)` and account for gas. The documented price was 0.5 IMD. If allowance is insufficient, the customer approves Intake, then calls `request` with the body and the current amount. Approval alone moves no IMD. Intake pulls payment with the request. New purchases use no site payment contract, developer transfer or burn transfer. Native payment provides no automatic refund or guaranteed delivery time. [IMD Intake reference](https://imd.fun/docs/llms.txt)
3. **Confirm payment and track admission.** Use a successful receipt and the matching Intake `Requested` event to confirm the payment, binding chain, Intake, payer, action, asset and amount to the request. Retain the transaction hash, log index and on-chain request ID for recovery. Poll `GET /intake/:chainId/:transactionHash` on `https://api.imd.fun`, match that specific entry, and take the admitted job UUID from `admission.result.jobId`. Keep the on-chain request ID and the job UUID distinct. A transaction unknown to the API can still be indexing. A reverted transaction or a receipt with no matching event cannot establish payment. [IMD Intake status reference](https://imd.fun/docs/llms.txt)
4. **Follow the job and fetch its result.** Read `GET /jobs/:id` and `GET /jobs/:id/result` using the admitted UUID. Resume tracking after reload or reconnect without another charge. Keep submitted, confirming, awaiting admission and researching states distinct. Handle transient API and download errors with bounded retries or read-only recovery. Show an Intake refusal or terminal job failure as a failure, with the transaction and job references available for support. A confirmed payment may still produce a failure. [IMD public job and result reference](https://imd.fun/docs/llms.txt)
5. **Verify before displaying delivery.** Require successful completion for the same confirmed Intake request and the result for its admitted job. Check the completion snapshot bytes against the confirmed `resultHash` (Keccak-256), then verify the required report artifacts against the hashes in the verified snapshot. Validate the report structure and coverage of the selected games before presenting predictions, probability estimates, explanations and citations. A job status of `completed` alone is insufficient. Keep failed verification, missing files and temporary fetch errors visible as delivery problems, with a retry that only reads. Byte verification establishes integrity. The fresh acceptance run must also inspect the substance of the research and citations. [IMD completion and result reference](https://imd.fun/docs/llms.txt)

IMD controls Swarm staffing. Exactly 1,999 agents working on an IMDPicks order is unproven and external to the client. Avoid a numeric staffing promise.

The imported Ethereum configuration pins Intake v2 at `0xa43e6f75ee006411f79ac1c84120606c2330de82` and IMD at `0xd34a99bc0f67ae1bbd63c660e6d0b0dd03e263b7`. Use mainnet chain ID `1` and the versioned action encoded as a right-padded `bytes32`. Confirm the deployed contracts and current quote during fork and fresh payment verification. [Imported chain configuration](../web/src/config.ts) · [IMD Intake addresses](https://imd.fun/docs/llms.txt)

## Historical orders and signing

Native payment, public status and report retrieval require no site signing key or `VERIFIER_PRIVATE_KEY`. The customer signs wallet transactions locally. Keep wallet secrets out of source control, frontend builds, logs and support records.

Preserve historical escrow order lookup, settlement, refund and recovery routes, old saved orders, and the legacy on-chain report readers. Escrow `verifyDelivery` and `rejectDelivery` still require the escrow's immutable verifier. An operator who maintains historical settlement needs authorized access to that account through the legacy backend's secret store. The historical archive can assist old reads. The native purchase flow is independent of the archive and its `/capacity` endpoint, including the Worker's `PAYMENTS_OPEN` setting. The archived activation procedures cover the escrow checkout. [Legacy Worker and Pages guide](CLOUDFLARE.md)

## Owner release and hosting checks

- Obtain owner authorization for the production merge and static publication. Have the owner identify the current Cloudflare origin and the project or deployment that serves `imdpicks.com`. Cloudflare Pages is documented in this repository. The actual production project is unconfirmed. [Cloudflare Pages setup](CLOUDFLARE.md)
- Keep `VITE_PAID_RESEARCH_OPEN` false in default and public builds during verification. Arrange explicit authorization for the payer and spend in a controlled test build. Record the acceptance evidence before enabling paid research in a production build.
- From the actual production origin, verify browser CORS for Intake status, the job and result endpoints, and each artifact host or gateway the viewer uses. Check redirects and preflights where applicable. Verify that `www.imdpicks.com` serves valid TLS and reaches the intended canonical origin. Record observed browser outcomes for the release candidate.
- On the merged build, check that disabling the switch blocks new payment while historical recovery and report routes still work. Confirm static publication serves the intended build and that native checkout can reach its public dependencies independently of the archive and capacity services.

## Verification records

The imported baseline reported a passing web build, server and Worker typechecks, i18n checks and 101 passing tests. Those are historical baseline results. Native acceptance requires evidence for the merged implementation. [Imported README and validation history](../README.md)

| Evidence slot | Status for this item | Record on the merged candidate |
| --- | --- | --- |
| Unit tests and browser simulation | Not performed | Commit, commands and results for quote and wallet handling, receipt and admission matching, reload/reconnect, failure states, unavailable or mismatched artifacts, and the disabled release switch. |
| Real-bytecode fork | Not performed | Chain and pinned block, contract addresses, quote, allowance and receipt evidence from deployed Intake and token bytecode. Record that the fork establishes transaction behavior. |
| Historical replay | Not performed | Known transaction and request IDs, recovered job and result, integrity checks, and prior escrow or legacy report routes exercised. |
| Free body check | Not performed | Selected-games fixture, versioned action, exact body checked, returned blockers and validation outcome, with no payment sent. |
| Authorized fresh payment-to-report | Not performed | Authorization, candidate commit and origin, selected events, quoted price, receipt and log, admitted UUID, job state progression, verified result and artifact hashes, and rendered predictions, probabilities, explanations and citations. Confirm recovery after reload without a second payment. |

## Prior jobs

- **#507 repair** — Completed and delivered a separate repository containing a site payment wrapper that conflicts with the direct Intake design. Preserve the imported trunk and use Intake directly for new orders. [Public job](https://api.imd.fun/jobs/1c21662c-024a-4c4e-afd3-811c371660f1) · [Public result](https://api.imd.fun/jobs/1c21662c-024a-4c4e-afd3-811c371660f1/result)
- **#1113 development review** — Completed a content review with no implementation delivered. [Public job](https://api.imd.fun/jobs/084260e9-348f-4c40-b6ac-b4838d9d60d5) · [Public result](https://api.imd.fun/jobs/084260e9-348f-4c40-b6ac-b4838d9d60d5/result)

The full goal remains incomplete until a genuine payment-to-report run passes against the integrated implementation.
