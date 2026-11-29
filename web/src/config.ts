import { createPublicClient, fallback, getAddress, http, parseAbi, stringToHex, type Address } from "viem";
import { mainnet } from "viem/chains";
import { parseEscrow } from "./engine/sdk";

/** Site metadata, the same values index.html carries. */
export const SITE_NAME = "IMD PICKS";

/** The one IMD token. Every payment, balance, approval, burn and swap uses this address and no other. */
export const IMD: Address = "0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7";
export const IMD_DECIMALS = 18; // verified on-chain: decimals() = 18, symbol() = "IMD", name() = "Identity.md"
export const CHAIN = mainnet; // Ethereum Mainnet, chain id 1
export const CHAIN_ID = 1;

/** Developer wallet 1: V10 escrow pays it 0.125 / 0.25 / 0.375 IMD per 1 / 1.5 / 2 IMD analysis. Also an operator key that signs into #/admin. */
export const DEVELOPER: Address = "0x83027AD9d0D5374335086c539dADD1db983441B0";
export const WALLET_1 = DEVELOPER;
/** Developer wallet 2: the same amount as wallet 1 for every tier. The two developer rewards are split exactly 50/50. */
export const WALLET_2: Address = "0xA02c46e76283677Ca4cB7cf152474477C0f40A88";
/** The wallets whose signature opens the internal accounting page. */
export const OPERATORS: readonly Address[] = [WALLET_1, WALLET_2];

/**
 * Burn sink. The IMD token (OpenZeppelin v5 ERC-20 / LayerZero OFT) has no burn() or burnFrom(),
 * and transfer(address(0)) reverts with ERC20InvalidReceiver, so the only permanent burn available
 * to a holder is a transfer to the dead address, which no key controls. The site shows its live
 * balance as the public burn ledger.
 */
export const BURN: Address = "0x000000000000000000000000000000000000dEaD";

/**
 * IdentityMD Intake v2 on Ethereum (verified on Sourcify). `request()` buys one Swarm job in one
 * transaction: it pulls the price in IMD, forwards it whole to the Swarm treasury, and emits the job
 * body in `Requested`. The Swarm's writer later calls `complete()`, emitting `Completed`.
 */
export const INTAKE: Address = "0xa43e6f75ee006411f79ac1c84120606c2330de82";
/** The Intake's deployment block, found by bisecting eth_getCode on an archive node (no code at 26,164,896). No Requested log can be older. */
export const INTAKE_DEPLOY_BLOCK = 26_164_897n;
/** action + "@" + version, right-padded to bytes32, as Intake.request expects. */
export const JOB_ACTION = stringToHex("job.open@job-1", { size: 32 });

export const UNIT = 10n ** 18n;
export const PRICE = UNIT; // legacy four-transfer checkout: 1 IMD per slip (the V10 tier-1 distribution, below)
export const SWARM_SHARE = UNIT / 2n; // 0.50 IMD
export const BURN_SHARE = UNIT / 4n; // 0.25 IMD, permanent burn
export const W1_SHARE = UNIT / 8n; // 0.125 IMD to wallet 1
export const W2_SHARE = UNIT / 8n; // 0.125 IMD to wallet 2
/** Split version 1 (orders saved before this upgrade): 0.25 IMD to wallet 1 and 0.25 burned. Kept so older orders still verify. */
export const DEV_SHARE_V1 = UNIT / 4n;

export type LegStep = "dev" | "dev2" | "burn";
export type LegTag = "developer" | "developer2" | "burn";
export type PayLeg = { step: LegStep; tag: LegTag; to: Address; amount: bigint };
/**
 * The legs sent after the Swarm request confirms, in order. Recipients and amounts are compile-time constants: nothing
 * at run time (URL, storage, wallet, report) can change them, and `checkSplit` proves the integer accounting at load.
 */
export const LEGS_V2: readonly PayLeg[] = Object.freeze([
  { step: "dev", tag: "developer", to: WALLET_1, amount: W1_SHARE },
  { step: "dev2", tag: "developer2", to: WALLET_2, amount: W2_SHARE },
  { step: "burn", tag: "burn", to: BURN, amount: BURN_SHARE },
] as PayLeg[]);
export const LEGS_V1: readonly PayLeg[] = Object.freeze([
  { step: "dev", tag: "developer", to: WALLET_1, amount: DEV_SHARE_V1 },
  { step: "burn", tag: "burn", to: BURN, amount: BURN_SHARE },
] as PayLeg[]);
export const SPLIT_VERSION = 2;
/**
 * The legs an order pays. An explicit split version wins (1 = recovered or saved under the 0.25 IMD wallet-1 split,
 * 2 = current). Only an unversioned order is inferred: version 1 when it was saved before this upgrade and had
 * already sent its developer leg, otherwise version 2. The total is exactly 1 IMD either way (checkSplit).
 */
export const legsFor = (o?: { split?: number; devTx?: string; devOk?: boolean } | null): readonly PayLeg[] =>
  o?.split === 1 ? LEGS_V1 : o?.split === 2 ? LEGS_V2 : o && o.split === undefined && (o.devTx || o.devOk) ? LEGS_V1 : LEGS_V2;
/** IMD confirmed on chain for an order, in wei: the Swarm share once its request verified plus every verified leg. */
export const confirmedWei = (o: { split?: number; devTx?: string; requestOk?: boolean; devOk?: boolean; dev2Ok?: boolean; burnOk?: boolean }): bigint =>
  (o.requestOk ? SWARM_SHARE : 0n) + legsFor(o).reduce((s, l) => s + ((l.step === "dev" ? o.devOk : l.step === "dev2" ? o.dev2Ok : o.burnOk) ? l.amount : 0n), 0n);
/** Integer accounting: the Swarm share plus every leg is exactly 1 IMD, wallets are equal, recipients are fixed and distinct. */
export function checkSplit(legs: readonly PayLeg[] = LEGS_V2) {
  const sum = legs.reduce((s, l) => s + l.amount, SWARM_SHARE);
  const w1 = legs.find((l) => l.step === "dev"), w2 = legs.find((l) => l.step === "dev2");
  const distinct = new Set([INTAKE, ...legs.map((l) => l.to)].map((a) => a.toLowerCase())).size === legs.length + 1;
  return sum === PRICE && distinct && legs.every((l) => l.amount > 0n) && w1?.to === WALLET_1
    && (!w2 || (w1.amount === w2.amount && w2.to === WALLET_2 && w1.amount + w2.amount === PRICE / 4n));
}
export const MAX_GAMES = 14;
if (!checkSplit(LEGS_V2) || !checkSplit(LEGS_V1)) throw new Error("IMD PICKS payment split does not add up to exactly 1 IMD");
/**
 * Release gate for paid research. It stays false until 1-, 5- and 14-event runs are recorded in README.md
 * ("Release gate") through confirmed payment, Swarm delivery, report retrieval, recovery after a wallet reconnect,
 * and the defined failure and refund paths. The live token and Intake price checks are separate prerequisites:
 * passing them alone never opens payment.
 */
const BUILD_ENV: Record<string, string | undefined> = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
/**
 * ACTIVATION SWITCH (owner). Paid research opens only when the site is built with VITE_PAID_RESEARCH_OPEN=true AND a
 * settlement Worker URL (VITE_IMD_ARCHIVE_URL, https). Even then every charge also needs a fresh `accepting: true`
 * from that Worker's /capacity (src/capacity.ts), which its own PAYMENTS_OPEN variable controls: the Worker is the
 * kill switch that needs no rebuild. This committed export is built without the flag, so payment is closed.
 */
export const PAID_RESEARCH_OPEN: boolean = BUILD_ENV.VITE_PAID_RESEARCH_OPEN === "true" && /^https:\/\/[^\s]+$/.test(BUILD_ENV.VITE_IMD_ARCHIVE_URL ?? "");

/**
 * The deployed IMD PICKS contracts on Ethereum Mainnet (launch job 0be50153-c313-4f1a-a2ad-ae2051dd66d9). Source:
 * github.com/identity-md-launches/launch-3528-imd-picks, copied unchanged into contracts/src. Verified read-only by
 * contracts/verify-deployment.sh (docs/validation/deployment-verification-mainnet.txt): runtime bytecode equals the
 * build outside immutables, constructor arguments, token, treasury and recipients match. Both were created by the
 * project factory in one transaction. These are compile-time constants: no URL, storage or build variable can replace
 * them, and the checkout still re-reads every constant on chain (verifyEscrow / verifyReserve) and refuses on a mismatch.
 */
export const DEPLOYMENT = Object.freeze({
  chainId: 1,
  escrow: getAddress("0xa1988b43dafb75f25adfaa6752bdc5d966038e98"),
  reserve: getAddress("0xc93f2cbc2e3c9ef3772af8a6160ef36422772584"),
  verifier: getAddress("0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69"),
  block: 26_517_914n,
  tx: "0x663752c3a7787961cb82bab2344039843db626df6673496ca5c4b9bad591221e" as const,
  factory: getAddress("0xff03410d0fe5fa8f7f59f743de35e333d9857120"),
  job: "0be50153-c313-4f1a-a2ad-ae2051dd66d9",
  source: "https://github.com/identity-md-launches/launch-3528-imd-picks",
});
/** ImdPicksEscrow: checkout, refunds, report recovery and accounting read and pay this contract only. */
export const ESCROW: Address | null = parseEscrow(DEPLOYMENT.escrow);
/** The escrow's deployment block: every event read starts here. */
export const ESCROW_FROM_BLOCK: bigint = DEPLOYMENT.block;
/** ImdPicksRefundReserve: separately funded; can return the 0.5 IMD Swarm share for no-report outcomes, never anything else. */
export const RESERVE: Address = DEPLOYMENT.reserve;

/**
 * The verified report archive (VITE_IMD_ARCHIVE_URL): the base URL of the indexer's read-only HTTP API
 * (web/server/indexer.ts, GET /reports/<requestId>/<artifact>). Optional. When set, a report download that fails at
 * its original gateway or artifact host is tried there next, and its bytes must still match the on-chain hash and the
 * manifest's declared hashes before anything is shown. Null in this export (no archive is operated yet).
 */
export const ARCHIVE_URL: string | null = (() => { const v = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_IMD_ARCHIVE_URL; return v && /^https:\/\/[^\s]+$/.test(v) ? v.replace(/\/+$/, "") : null; })();

/** Public, keyless, CORS-open RPCs. publicnode serves recent logs only; tenderly and mevblocker serve older ranges (checked 2026-11-28). */
export const RPCS = ["https://ethereum-rpc.publicnode.com", "https://gateway.tenderly.co/public/mainnet", "https://rpc.mevblocker.io", "https://eth.llamarpc.com", "https://cloudflare-eth.com"];
export const publicClient = createPublicClient({ chain: CHAIN, transport: fallback(RPCS.map((u) => http(u))) });

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export const intakeAbi = parseAbi([
  "function priceOf(bytes32 action, address asset) view returns (uint256)",
  "function payTo() view returns (address)",
  "function requests(bytes32 requestId) view returns (address payer, address callbackTarget, bytes4 callbackSelector, bool completed)",
  "function request(bytes32 action, bytes body, (address target, bytes4 selector) callback, address asset, uint256 amount) payable returns (bytes32 requestId)",
  "event Requested(bytes32 indexed requestId, address indexed payer, bytes32 indexed action, bytes body, address callbackTarget, bytes4 callbackSelector, address asset, uint256 amount)",
  "event Completed(bytes32 indexed requestId, uint8 status, bytes32 resultHash, string uri, bool delivered)",
]);

/** Swap tokens. ETH is the aggregator's native placeholder; IMD is the exact address above. */
export type SwapToken = { symbol: string; address: Address; decimals: number; native?: boolean };
export const NATIVE: Address = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
export const TOKENS: SwapToken[] = [
  { symbol: "ETH", address: NATIVE, decimals: 18, native: true },
  { symbol: "IMD", address: IMD, decimals: 18 },
  { symbol: "USDC", address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
  { symbol: "USDT", address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6 },
  { symbol: "WETH", address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", decimals: 18 },
];
/** KyberSwap Aggregator: keyless, browser-callable, routes IMD through its Uniswap v4 pools. No fee is set. */
export const KYBER_API = "https://aggregator-api.kyberswap.com/ethereum/api/v1";
export const KYBER_ROUTER: Address = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const etherscan = (kind: "tx" | "address" | "token", v: string) => `https://etherscan.io/${kind}/${v}`;
export const errText = (e: unknown) => {
  const m = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
  return /reject|denied|4001/i.test(m) ? "Request declined in the wallet." : m.split("\n")[0].slice(0, 180);
};
