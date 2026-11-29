# IMD PICKS on Cloudflare: settlement Worker and site activation

This is the current setup guide. It replaces the always-on VM in `docs/ACTIVATION.md` (`deploy/`) for running the
settlement keeper: one Cloudflare Worker with a D1 database and a one-minute Cron Trigger. The owner does every
step below in their own Cloudflare account. This repository deployed nothing, sent no transaction and holds no
secret. **Payments stay off** until the live checklist in section 6 passes.

## 1. What runs where

| Part | Where | Source |
|---|---|---|
| Static site | Cloudflare Pages (or any static host), the committed `dist/` | `web/` (Vite, React, TypeScript) |
| Settlement Worker | Cloudflare Workers + D1 + Cron `* * * * *` | `web/worker/src/` (bundled as `web/worker/dist/worker.js`) |
| Contracts | Ethereum Mainnet, already deployed, never replaced | escrow `0xa1988b43dafb75f25adfaa6752bdc5d966038e98`, reserve `0xc93f2cbc2e3c9ef3772af8a6160ef36422772584` |
| Research | IMD Swarm through the Intake, `job.open@job-1` (0.5 IMD per job) | opened by `ImdPicksEscrow.pay` in the customer's own transaction |

Every minute, the Worker reads the escrow's logs and tracks each order. It fetches the Swarm's report and checks
it byte for byte against the on-chain `resultHash` and every hash in the manifest. It also checks that there is one
analysed report (at least one market, `no-pick` included) for each purchased event, and that delivery came before the
deadline. Then, as the escrow's immutable VERIFIER `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69`, it calls
`verifyDelivery` and `settle`, and the contract pays the burn and both developer shares. An invalid or incomplete
report is rejected and refunded. Timed-out, failed and late orders are refunded, and the reserve top-up follows when
the reserve is eligible and funded. The report bytes are archived in D1 before anything is attested. Files over
1,000,000 bytes are stored in chunks, up to `ARCHIVE_MAX_BYTES` (20 MB by default). A larger delivery is never
settled: it is refunded when the verification window closes.

## 2. Build the Worker bundle (local, no account needed)

```bash
cd web && npm ci
node --test worker/test/ tests/   # simulated tests (see section 7)
npx tsc --noEmit -p worker        # Worker typecheck
node worker/build.mjs             # writes web/worker/dist/worker.js (one ES module)
```

The committed `web/worker/dist/worker.js` is that build of the current source.

## 3. Dashboard setup (no CLI)

1. **D1 database.** Storage & Databases → D1 → *Create database*, name `imd-picks`. Optionally paste
   `web/worker/schema.sql` in its *Console*. The Worker also creates its tables on first use.
2. **Worker.** Workers & Pages → *Create* → *Worker* → name `imd-picks-settlement` → *Deploy* the placeholder, then
   *Edit code*. Replace everything with the contents of `web/worker/dist/worker.js` and *Deploy*.
3. **Binding.** Worker → Settings → *Bindings* → *Add* → D1 database. Variable name `DB`, database `imd-picks`.
4. **Variables** (Settings → *Variables and Secrets*, type *Text*). These are the same values as `[vars]` in
   `web/worker/wrangler.toml`:

   | Name | Value | Meaning |
   |---|---|---|
   | `PAYMENTS_OPEN` | `false` | **Worker activation switch.** `/capacity` answers `accepting: false` while it is not `true`, and the site then charges nothing. Turning it off needs no rebuild. |
   | `ALLOWED_ORIGINS` | `https://imdpicks.com,https://www.imdpicks.com,https://imd-picks-you-select-the-ga-e617.imd.site` | Exact CORS origins (comma-separated). Add your Pages domain, e.g. `https://imd-picks.pages.dev` or `https://*.imd-picks.pages.dev` for previews. Nothing else gets CORS headers. |
   | `MAX_OPEN_ORDERS` | `8` | New paid orders pause while this many are researching (congestion guard). |
   | `MIN_VERIFIER_WEI` | `2000000000000000` | 0.002 ETH. Below this the verifier cannot pay settlement gas, so new orders pause. |
   | `SUBREQUEST_BUDGET` | `45` (Free) / `500` (Paid) | Network calls per pass. |
   | `RATE_LIMIT_PER_MIN` | `120` | Per-IP, per-isolate limit on the public API. |
   | `STALE_MS` | `600000` | The keeper counts as not running if no pass finished in 10 minutes. |
   | `ARCHIVE_MAX_BYTES` | `20000000` | Largest delivered file archived (and therefore settleable). |

5. **Secrets** (same page, type **Secret**: encrypted and write-only; never in Git, `wrangler.toml` or the site):

   | Name | Value |
   |---|---|
   | `VERIFIER_PRIVATE_KEY` | The 32-byte hex key of `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69`. The Worker refuses any other key and then runs read-only. |
   | `ADMIN_TOKEN` | At least 32 random characters (`openssl rand -hex 32`). Only for `POST /admin/pass`. |
   | `RPC_URL` | A Mainnet JSON-RPC URL that serves `eth_getLogs`. A provider URL embeds an API key, so it is a secret. Default: `https://ethereum-rpc.publicnode.com`. |

   The verifier key is the one credential that can move funds through the escrow's verifier functions. Keep it only
   in this Cloudflare secret (and offline backup). If it was ever stored in a file on a server, run `chmod 600` on it,
   or better delete it there. Fund the verifier with about 0.02 ETH for gas.
6. **Cron.** Worker → Settings → *Trigger Events* → *Add* → Cron `* * * * *`.
7. **Check.** Open `https://<worker>.workers.dev/health`. After a minute it shows `ok: true`, a `cursor` and a
   `lastPassAt`. `/capacity` lists why it is not accepting yet (`payments-switched-off` is expected).

CLI alternative: in `web/worker` set `database_id` in `wrangler.toml` and run `npx wrangler@4 deploy`. Then set each
secret with `npx wrangler@4 secret put NAME`. For local `wrangler dev`, copy `.dev.vars.example` to `.dev.vars`
(Git-ignored) and run `chmod 600 .dev.vars`.

## 4. Site (Cloudflare Pages)

Pages → *Create* → connect the GitHub repository. Leave the root directory empty, and use build command
`cd web && npm ci && npm run build` and output directory `dist`. Alternatively, upload the committed `dist/` directly (*Upload assets*). Set the
custom domain `imdpicks.com` under *Custom domains*.

Build variables (Settings → *Environment variables*, Production):

| Name | Value | Meaning |
|---|---|---|
| `VITE_IMD_ARCHIVE_URL` | `https://imd-picks-settlement.<account>.workers.dev` (https, no trailing slash) | The Worker: capacity gate, recovery, archive fallback. |
| `VITE_PAID_RESEARCH_OPEN` | unset, later `true` | **Site activation switch.** Checkout opens only when this is `true` AND `VITE_IMD_ARCHIVE_URL` is https AND the Worker's `/capacity` says `accepting`. |

The committed `dist/` is built without these variables, so its payment is closed. After you change a variable,
redeploy Pages so the site is rebuilt.

## 5. Security and limits

- The public API is read-only and serves chain data and hash-verified report bytes. Order JSON is an explicit
  allow-list (`publicOrder`). Error text is reduced by `safeError`: an RPC transport failure becomes
  `rpc-unavailable`, and URLs and the configured secrets are removed before anything is stored or served.
- `/admin/pass` needs `Authorization: Bearer <ADMIN_TOKEN>` (constant-time comparison) and sends no CORS headers.
- The keeper simulates every transaction before it sends one. A D1 lease stops two overlapping invocations from
  acting at once. Each escrow log is applied once: its seen marker and the order are written in one D1 transaction,
  and the log cursor only advances after that commit. A sent transaction whose receipt was not seen is resolved
  before anything else is sent.
- The per-isolate rate limit is best effort. For a global limit, add a WAF rate-limiting rule on the Worker route.

**Free tier and costs** (Cloudflare's published limits, not measured here):

| Resource | Free plan | Use at 1 pass/minute |
|---|---|---|
| Worker requests | 100,000 / day | 1,440 cron runs plus site API calls |
| Subrequests | 50 / invocation (higher on Paid) | bounded by `SUBREQUEST_BUDGET`; unfinished work resumes next minute |
| CPU time | 10 ms / invocation (Paid: 30 s default) | signing and hashing a large report can exceed 10 ms |
| D1 | 5 GB storage, 5 M rows read / 100 k rows written per day | a few rows per order; a 1 MB report chunk is one row |

The Free plan works for testing and low volume. For production, use **Workers Paid (USD 5 / month)**: it removes the
10 ms CPU ceiling (hashing a multi-megabyte report and signing transactions can exceed it) and raises the subrequest
limit. Expected D1 use stays inside the included quota. Pages is free. Gas costs are separate: the verifier pays
`verifyDelivery` + `settle` (or `rejectDelivery` + `refund`) per order, in ETH, at Mainnet prices.

## 6. Activation checklist (owner, live)

The steps below are live operations that only the owner can perform. Nothing here has been verified live yet.

1. [ ] Worker deployed, D1 bound, cron on. `/health` shows `ok: true` and `keeperProblem: null`.
2. [ ] `cd web && RPC=<your RPC> node worker/scripts/live-check.ts` (Node 22.18 or later). The escrow and reserve
   show no mismatches, the Intake `priceOf(job.open@job-1, IMD)` is 0.5 IMD, IMD has 18 decimals, and
   `distributionOf(1/5/10)` = 0.5/0.25/0.125/0.125, 0.5/0.5/0.25/0.25 and 0.5/0.75/0.375/0.375.
3. [ ] Verifier funded (≥ 0.02 ETH). Reserve funded if top-ups are wanted.
4. [ ] Build a preview with `VITE_PAID_RESEARCH_OPEN=true`, with the Worker's `PAYMENTS_OPEN=true` set only for the
   test window. Place real 1-, 5- and 14-event orders from an owner wallet.
5. [ ] For each order, the site shows progress and then the full report. Close the browser and reopen it on another
   device or domain: *My Research* recovers the order from the wallet, with no second charge.
6. [ ] The Worker settles each verified order. On Etherscan, the burn and both developer transfers match the tier,
   and the payer receives nothing back.
7. [ ] Failure path: an order that is not delivered by `deliverBy` is refunded automatically, and the top-up follows
   when eligible.
8. [ ] Record the transaction hashes in README.md under "Release gate". Then set `PAYMENTS_OPEN=true` and rebuild
   Pages with `VITE_PAID_RESEARCH_OPEN=true`.

**Kill switch:** set `PAYMENTS_OPEN=false` on the Worker. New charges stop within the `/capacity` cache time
(20 s), and settlement and refunds of open orders continue.

## 7. Reproducible simulated checks

`cd web && node --test worker/test/ tests/` covers these cases:

- the six tier boundaries with the exact split
- incomplete and metadata-only reports (rejected and refunded)
- tampered gateways and request bodies
- an interrupted D1 ingestion write (replayed)
- reports over 1.5 MB (chunked archive) and over the limit (refunded)
- manifests with report.json after other files, and with more than 32 files
- redaction of RPC credentials
- refund races, concurrent invocations and lease behaviour
- receipt-less sends, budget exhaustion
- the HTTP surface: CORS, admin auth, capacity

These tests run on a local model of the escrow, Intake, gateways and D1 (`worker/test/model.mjs`,
`worker/test/d1-shim.mjs`). They are **simulated**, not live Mainnet verification.

## 8. Funding and quality limitation

Each order pays the Intake exactly 0.5 IMD for one `job.open@job-1` job, whatever the number of events. Whether one
0.5 IMD job researches 14 events in full depth has **not** been verified live. The only recorded IMD PICKS job covered
a single event. The keeper refuses any delivery that lacks an analysed report for a purchased event, so a thin
14-event delivery is refunded, not settled. It cannot make the Swarm research more deeply. Verify step 6.4 with a
14-event order before opening payments.
