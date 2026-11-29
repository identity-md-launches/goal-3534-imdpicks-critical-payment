# IMDPicks production source import

Source is [AgentStewLC/launch-3500-imd-picks-complete at commit `741da4053db911b89b94b902c37c0df8460dadc2`](https://github.com/AgentStewLC/launch-3500-imd-picks-complete/tree/741da4053db911b89b94b902c37c0df8460dadc2).

Copied 159 files across `web/`, `docs/`, `README.md`, `DESIGN.md`, `.gitignore`, `contracts/abi/`, `contracts/integration.mainnet.json`, and `artifacts/samples/`. Each imported file's bytes and executable mode match the pinned Git tree. The verified configurations include `web/package.json`, `web/package-lock.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/server/tsconfig.json`, and `web/worker/tsconfig.json`.

Excluded `web/worker/.dev.vars.example` because the previous submission was rejected for writing that exact path. The import also excludes dependencies, caches, new build output, root `dist/`, `deploy/`, `src/`, `script/`, `test/`, `foundry.toml`, and upstream files outside the selected paths under `contracts/` and `artifacts/`. The existing `web/worker/dist/worker.js` is the tracked file from the pinned commit. The requested build writes to root `dist/`.

## Checks

Checks ran from `web/` in an isolated copy of the import, with dependencies and generated output kept in scratch space.

| Command | Result |
| --- | --- |
| `npm ci` | Pass (0). Installed 80 packages. npm reported two audit findings (one moderate and one high) and blocked the esbuild postinstall script. |
| `npm run build` | Pass (0). Vite transformed 1,358 modules and warned about chunks larger than 500 kB after minification. |
| `npx tsc --noEmit -p worker` | Pass (0). |
| `npx tsc --noEmit -p server` | Pass (0). |
| `node scripts/i18n-check.mjs` | Pass (0). Checked 643 strings across nine non-English languages. |
| `node --test worker/test/*.test.mjs tests/*.test.mjs server/indexer.test.mjs` | Pass (0). 101 passed, 0 failed, 0 skipped. |

There were no failing tests and no missing paths required by the build or tests. The production payment-to-report workflow remains unverified. This import used local checks and made no payment or deployment.
