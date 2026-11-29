// Deployed-contract integration (launch job 0be50153): the site and the keeper are bound to the verified Mainnet
// addresses, the deadline respects the deployed per-size floors for every event count, every pricing tier splits as
// the deployed distributionOf, and the reserve answers map to customer copy. Offline: no RPC is contacted.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { build } from "esbuild";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "imd-deployed-"));
const bundle = async (entry) => {
  const out = path.join(tmp, path.basename(entry).replace(/\.tsx?$/, ".mjs"));
  await build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "silent", define: { "import.meta.env": "{}" } });
  return import(pathToFileURL(out).href);
};
const cfg = await bundle("src/config.ts");
const sdk = await bundle("src/engine/sdk.ts");
const dl = await bundle("src/engine/deadline.ts");
const pricing = await bundle("src/engine/pricing.ts");
const reserve = await bundle("src/engine/reserve.ts");
const E = 10n ** 18n;
const integration = JSON.parse(fs.readFileSync("../contracts/integration.mainnet.json", "utf8"));

test("site config is bound to the verified deployment", () => {
  assert.equal(cfg.ESCROW, "0xa1988b43DaFB75f25aDFaa6752BdC5d966038E98");
  assert.equal(cfg.RESERVE.toLowerCase(), "0xc93f2cbc2e3c9ef3772af8a6160ef36422772584");
  assert.equal(cfg.DEPLOYMENT.verifier.toLowerCase(), "0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69");
  assert.equal(cfg.ESCROW_FROM_BLOCK, 26_517_914n);
  assert.equal(cfg.PAID_RESEARCH_OPEN, false, "customer payments must stay closed");
  assert.equal(integration.contracts.ImdPicksEscrow.address.toLowerCase(), cfg.ESCROW.toLowerCase());
  assert.equal(integration.contracts.ImdPicksRefundReserve.address.toLowerCase(), cfg.RESERVE.toLowerCase());
  assert.equal(BigInt(integration.contracts.ImdPicksEscrow.deploymentBlock), cfg.ESCROW_FROM_BLOCK);
});

test("every pricing tier: price and split equal the deployed distributionOf", () => {
  const want = { 1: [E, E / 2n, E / 4n, E / 8n], 5: [3n * E / 2n, E / 2n, E / 2n, E / 4n], 10: [2n * E, E / 2n, 3n * E / 4n, 3n * E / 8n] };
  for (let n = 1; n <= 14; n++) {
    const [p, sw, b, w] = want[n >= 10 ? 10 : n >= 5 ? 5 : 1];
    const s = pricing.splitOf(pricing.priceFor(n));
    assert.equal(pricing.priceFor(n), p, `price ${n}`);
    assert.deepEqual([s.swarm, s.burn, s.wallet1, s.wallet2], [sw, b, w, w], `split ${n}`);
    assert.equal(s.swarm + s.burn + s.wallet1 + s.wallet2, p);
  }
});

test("deliverBy never undercuts the deployed minimum window (15/25/40 min) plus inclusion slack, for every count", () => {
  const now = Date.UTC(2026, 11, 1, 12);
  for (let n = 1; n <= 14; n++) {
    const floor = n >= 8 ? 2400 : n >= 4 ? 1500 : 900;
    assert.equal(sdk.minDeliveryWindowFor(n), floor);
    assert.equal(dl.minWindowS(n), floor);
    for (let leadS = 0; leadS <= 4000; leadS += 30) {
      const start = new Date(now + (leadS + 120) * 1000).toISOString(); // deliverBy = start - 2 min = now + leadS
      const by = dl.deliverByFor(Array.from({ length: n }, () => ({ start })), now);
      if (by === null) continue;
      assert.ok(by - now / 1000 >= floor + dl.INCLUSION_SLACK_S, `n=${n} lead=${leadS}: ${by - now / 1000}s`);
    }
    const ok = new Date(now + (floor + dl.INCLUSION_SLACK_S + 120 + 60) * 1000).toISOString();
    assert.notEqual(dl.deliverByFor(Array.from({ length: n }, () => ({ start: ok })), now), null, `n=${n} payable above floor`);
  }
});

test("deadline stays dynamic: earliest start minus 2 minutes, capped below the 3-day maximum", () => {
  const now = Date.UTC(2026, 11, 1, 12);
  const a = new Date(now + 5 * 3600e3).toISOString(), b = new Date(now + 9 * 3600e3).toISOString();
  assert.equal(dl.deliverByFor([{ start: b }, { start: a }], now), Math.floor((now + 5 * 3600e3 - 120e3) / 1000));
  const far = new Date(now + 10 * 864e5).toISOString();
  assert.equal(dl.deliverByFor([{ start: far }], now), Math.floor(now / 1000) + 3 * 86400 - 600);
});

test("verifyEscrow and verifyReserve accept the deployed values and refuse a different verifier", async () => {
  const consts = { ...sdk.EXPECTED };
  const pc = (over = {}) => ({
    getCode: async () => "0x60",
    readContract: async ({ functionName, args }) => {
      const c = { ...consts, ...over };
      if (functionName === "payTo") return c.SWARM_TREASURY;
      if (functionName === "decimals") return 18;
      if (functionName === "priceFor") return pricing.priceFor(Number(args[0]));
      if (functionName === "splitOf") { const s = pricing.splitOf(args[0]); return [s.swarm, s.burn, s.wallet1, s.wallet2]; }
      if (functionName === "minDeliveryWindowFor") return BigInt(sdk.minDeliveryWindowFor(Number(args[0])));
      if (functionName === "ESCROW") return cfg.ESCROW;
      if (functionName === "TOP_UP") return E / 2n;
      if (functionName === "TOPUP_GRACE") return 86_400n;
      if (functionName === "checkEscrow") return undefined;
      return c[functionName];
    },
  });
  assert.deepEqual(await sdk.verifyEscrow(pc(), cfg.ESCROW), []);
  assert.deepEqual(await reserve.verifyReserve(pc(), cfg.RESERVE, cfg.ESCROW), []);
  const other = "0x0000000000000000000000000000000000000001";
  assert.ok((await sdk.verifyEscrow(pc({ VERIFIER: other }), cfg.ESCROW)).some((m) => m.startsWith("VERIFIER")));
  assert.ok((await reserve.verifyReserve(pc({ VERIFIER: other }), cfg.RESERVE, cfg.ESCROW)).some((m) => m.includes("VERIFIER")));
});

test("reserve answers cover every on-chain Ineligible value, including report-delivered (7)", () => {
  assert.deepEqual(reserve.INELIGIBLE, integration.reserveEligibility);
  assert.equal(reserve.INELIGIBLE[7], "report-delivered");
});
