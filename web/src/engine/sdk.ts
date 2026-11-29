/**
 * IMD PICKS payment engine SDK (ImdPicksEscrow). Framework-free: the React checkout, the admin page and the Node
 * indexer (web/server/indexer.ts) all use these functions. Only viem is required.
 *
 * V10 flow (tiered prices, fixed Swarm share): approveExact(priceFor(events), only if the allowance is short) ->
 * pay(..., expectedPrice) (pulls exactly the tier price: 1 IMD for 1-4 events, 1.5 for 5-9, 2 for 10-14; exactly
 * 0.5 IMD buys the Swarm job in the same transaction) -> the Intake calls back onResult/onFailure -> the verifier
 * attests the artifacts -> settle (anyone; of the rest 50% burn + 25% wallet 1 + 25% wallet 2) or, after a failure, a
 * late report or no report by `deliverBy`, refund (price - 0.5 IMD back to the payer). There is no paid re-run: an order is charged its tier price once, and research after a refund is a
 * new order.
 *
 * Every event read goes through `windowed`, which reads bounded block ranges (LOG_WINDOW, halved on a refusal down to
 * 250 blocks) from the escrow's deployment block, so a provider's eth_getLogs range limit never empties a history.
 */
import { decodeEventLog, encodeAbiParameters, getAddress, isAddress, keccak256, parseAbi, stringToHex, toHex, type Address, type Hash, type Hex, type PublicClient, type WalletClient } from "viem";
import { escrowAbi } from "./abi.ts";
import { PRICE_TIERS, priceFor, splitOf } from "./pricing.ts";

export { escrowAbi, priceFor, splitOf, PRICE_TIERS };

/** The facts the escrow must report before any client trusts it. A configured address that disagrees is refused. */
export const EXPECTED = {
  IMD: "0xD34a99Bc0f67aE1bbd63C660e6d0b0dd03E263B7",
  INTAKE: "0xa43e6F75ee006411F79Ac1C84120606C2330DE82",
  BURN: "0x000000000000000000000000000000000000dEaD",
  WALLET_1: "0x83027AD9d0D5374335086c539dADD1db983441B0",
  WALLET_2: "0xA02c46e76283677Ca4cB7cf152474477C0f40A88",
  /** V10.1: the Swarm treasury pinned in the escrow; every payment reverts unless Intake.payTo() is this address. */
  SWARM_TREASURY: "0x4e0fA57Bde726079356537E2F34d671E9F41ADbc",
  PRICE_TIER_1: 10n ** 18n,
  PRICE_TIER_2: 15n * 10n ** 17n,
  PRICE_TIER_3: 2n * 10n ** 18n,
  SWARM_SHARE: 5n * 10n ** 17n,
  MIN_DELIVERY_WINDOW: 600n,
  /** Launch adaptation (deployed): the shortest delivery window pay() accepts, by event count. */
  MIN_DELIVERY_WINDOW_SMALL: 900n,
  MIN_DELIVERY_WINDOW_MEDIUM: 1500n,
  MIN_DELIVERY_WINDOW_LARGE: 2400n,
  /** The immutable verifier passed to the deployed escrow's constructor. */
  VERIFIER: "0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69",
  MAX_DELIVERY_WINDOW: 3n * 24n * 3600n,
  ENGINE_VERSION: 10n,
} as const;
/** Event counts checked against the deployed `priceFor` by verifyEscrow (every tier boundary). */
export const PRICE_BOUNDARIES = [1, 4, 5, 9, 10, 14] as const;
/** Event counts checked against the deployed `minDeliveryWindowFor` (every window boundary). */
export const WINDOW_BOUNDARIES = [1, 3, 4, 7, 8, 14] as const;
/** Mirror of ImdPicksEscrow.minDeliveryWindowFor: 15 min for 1-3 events, 25 for 4-7, 40 for 8-14 (seconds). */
export const minDeliveryWindowFor = (events: number): number => (events >= 8 ? 2400 : events >= 4 ? 1500 : 900);
/** The IdentityMD Intake's deployment block. The escrow calls the Intake, so none of its events can be older. */
export const EARLIEST_BLOCK = 26_164_897n;
/** Blocks per eth_getLogs request. A provider that refuses a window gets it again in halves, down to 250 blocks. */
export const LOG_WINDOW = 5_000n;
export const ACTION = stringToHex("job.open@job-1", { size: 32 });
export const MAX_EVENTS = 14;
export const MAX_BODY_BYTES = 16_384;

export const STATUS = ["None", "Submitted", "Delivered", "Failed", "Settled", "Refunded", "Late"] as const;
export type OrderStatus = (typeof STATUS)[number];
export type EscrowOrder = {
  orderId: Hash; payer: Address; events: number; status: OrderStatus; submittedAt: number; deliverBy: number; reportedAt: number; finalizedAt: number; lateResultHash: Hash;
  escrow: bigint; requestId: Hash; bodyHash: Hash; resultHash: Hash; failStatus: number;
  /** V8.1 artifact gate: when the verifier attested the retrieved artifacts (0 = not yet), and what it attested. */
  verifiedAt: number; artifactsHash: Hash;
  /** V9: the tier price charged for this order, in wei. */
  price: bigint;
};
/** ImdPicksEscrow.VERIFY_WINDOW: an unattested delivery becomes refundable this long after its callback. */
export const VERIFY_WINDOW_S = 6 * 3600;

const erc20 = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function decimals() view returns (uint8)",
]);
const intake = parseAbi([
  "function priceOf(bytes32 action, address asset) view returns (uint256)",
  "function requests(bytes32) view returns (address payer, address callbackTarget, bytes4 callbackSelector, bool completed)",
  "event Completed(bytes32 indexed requestId, uint8 status, bytes32 resultHash, string uri, bool delivered)",
  "event Requested(bytes32 indexed requestId, address indexed payer, bytes32 indexed action, bytes body, address callbackTarget, bytes4 callbackSelector, address asset, uint256 amount)",
  "function payTo() view returns (address)",
]);

/** Reads the escrow's constants and refuses it unless every one matches EXPECTED. Returns the list of mismatches. */
export async function verifyEscrow(pc: PublicClient, escrow: Address): Promise<string[]> {
  const bad: string[] = [];
  const code = await pc.getCode({ address: escrow });
  if (!code || code === "0x") return ["no contract at the configured escrow address"];
  const read = (functionName: keyof typeof EXPECTED) =>
    pc.readContract({ address: escrow, abi: escrowAbi, functionName }) as Promise<string | bigint>;
  for (const k of Object.keys(EXPECTED) as (keyof typeof EXPECTED)[]) {
    try {
      const v = await read(k);
      const want = EXPECTED[k];
      if (typeof want === "bigint" ? v !== want : getAddress(v as string) !== getAddress(want)) bad.push(`${k} is ${String(v)}, expected ${String(want)}`);
    } catch { bad.push(`${k} unreadable`); }
  }
  // V9/V10: the deployed tier function must agree with the client's at every boundary, and split exactly (0.5 Swarm).
  for (const n of PRICE_BOUNDARIES) {
    try {
      const p = (await pc.readContract({ address: escrow, abi: escrowAbi, functionName: "priceFor", args: [BigInt(n)] })) as bigint;
      if (p !== priceFor(n)) bad.push(`priceFor(${n}) is ${p}, expected ${priceFor(n)}`);
    } catch { bad.push(`priceFor(${n}) unreadable`); }
  }
  for (const t of PRICE_TIERS) {
    try {
      const [sw, bu, w1, w2] = (await pc.readContract({ address: escrow, abi: escrowAbi, functionName: "splitOf", args: [t.price] })) as readonly bigint[];
      const s = splitOf(t.price);
      if (sw !== s.swarm || bu !== s.burn || w1 !== s.wallet1 || w2 !== s.wallet2) bad.push(`splitOf(${t.price}) differs`);
    } catch { bad.push(`splitOf(${t.price}) unreadable`); }
  }
  for (const n of WINDOW_BOUNDARIES) {
    try {
      const w = (await pc.readContract({ address: escrow, abi: escrowAbi, functionName: "minDeliveryWindowFor", args: [BigInt(n)] })) as bigint;
      if (w !== BigInt(minDeliveryWindowFor(n))) bad.push(`minDeliveryWindowFor(${n}) is ${w}, expected ${minDeliveryWindowFor(n)}`);
    } catch { bad.push(`minDeliveryWindowFor(${n}) unreadable`); }
  }
  const dec = await pc.readContract({ address: EXPECTED.IMD, abi: erc20, functionName: "decimals" }).catch(() => -1);
  if (dec !== 18) bad.push(`IMD decimals ${dec}, expected 18`);
  // V10.1: the Intake must still forward to the pinned treasury; otherwise every pay reverts, so checkout stays closed.
  const payTo = await pc.readContract({ address: EXPECTED.INTAKE, abi: intake, functionName: "payTo" }).catch(() => null);
  if (!payTo) bad.push("Intake payTo unreadable");
  else if (getAddress(payTo) !== getAddress(EXPECTED.SWARM_TREASURY)) bad.push(`Intake payTo is ${payTo}, expected the pinned Swarm treasury ${EXPECTED.SWARM_TREASURY}`);
  return bad;
}

/** The escrow address from configuration, checksummed, or null when none is configured or it is malformed. */
export const parseEscrow = (v: unknown): Address | null => (typeof v === "string" && isAddress(v, { strict: false }) && !/^0x0{40}$/i.test(v) ? getAddress(v) : null);

/**
 * Client order id: the selection's stable key plus an attempt number. The same selection therefore maps to the same
 * on-chain order, so paying it twice reverts with OrderExists. A new attempt is only opened after a refund.
 */
export const clientOrderId = (selectionKey: string, attempt = 0): Hash => keccak256(stringToHex(`imd-picks:order:v1:${selectionKey}:${attempt}`));
/** Mirrors ImdPicksEscrow.orderIdOf, so a client can find its order without a read. */
export const orderIdOf = (chainId: number, escrow: Address, payer: Address, cid: Hash): Hash =>
  keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "bytes32" }], [BigInt(chainId), escrow, payer, cid]));

export async function getOrder(pc: PublicClient, escrow: Address, orderId: Hash): Promise<EscrowOrder> {
  const o = await pc.readContract({ address: escrow, abi: escrowAbi, functionName: "getOrder", args: [orderId] });
  return { orderId, payer: o.payer, events: Number(o.events), status: STATUS[Number(o.status)] ?? "None", submittedAt: Number(o.submittedAt), deliverBy: Number(o.deliverBy), reportedAt: Number(o.reportedAt), finalizedAt: Number(o.finalizedAt), lateResultHash: o.lateResultHash, escrow: BigInt(o.escrow), requestId: o.requestId, bodyHash: o.bodyHash, resultHash: o.resultHash, failStatus: Number(o.failStatus), price: BigInt((o as { price?: bigint }).price ?? 0n), verifiedAt: Number((o as { verifiedAt?: number }).verifiedAt ?? 0), artifactsHash: ((o as { artifactsHash?: Hash }).artifactsHash ?? `0x${"0".repeat(64)}`) as Hash };
}

/**
 * Finds the payer's order for a selection without local storage: attempt 0, 1, … until an unused id. Returns the latest
 * used attempt (to show or recover) and the next attempt id (payable only when there is no order or it was refunded).
 */
export async function findOrder(pc: PublicClient, escrow: Address, payer: Address, selectionKey: string, maxAttempts = 8) {
  const chainId = await pc.getChainId();
  let latest: EscrowOrder | null = null;
  let attempt = 0;
  for (; attempt < maxAttempts; attempt++) {
    const o = await getOrder(pc, escrow, orderIdOf(chainId, escrow, payer, clientOrderId(selectionKey, attempt)));
    if (o.status === "None") break;
    latest = o;
  }
  const canPay = attempt < maxAttempts && (!latest || latest.status === "Refunded");
  return { latest, nextAttempt: attempt, nextClientOrderId: clientOrderId(selectionKey, attempt), canPay };
}

/** The escrow order a Swarm request belongs to, or null when the request is not the escrow's. */
export async function orderOfRequest(pc: PublicClient, escrow: Address, requestId: Hash): Promise<EscrowOrder | null> {
  const id = (await pc.readContract({ address: escrow, abi: escrowAbi, functionName: "orderOfRequest", args: [requestId] })) as Hash;
  return /^0x0{64}$/.test(id) ? null : getOrder(pc, escrow, id);
}

/** Balance, allowance, Intake price and a gas figure for "<tier price> plus gas" for an order of `events` events. */
export async function quote(pc: PublicClient, escrow: Address, payer: Address, events: number) {
  const price = priceFor(events), share = splitOf(price).swarm;
  const [balance, allowance, intakePrice, gasPrice] = await Promise.all([
    pc.readContract({ address: EXPECTED.IMD, abi: erc20, functionName: "balanceOf", args: [payer] }),
    pc.readContract({ address: EXPECTED.IMD, abi: erc20, functionName: "allowance", args: [payer, escrow] }),
    pc.readContract({ address: EXPECTED.INTAKE, abi: intake, functionName: "priceOf", args: [ACTION, EXPECTED.IMD] }),
    pc.getGasPrice(),
  ]);
  const needsApproval = allowance < price;
  // Measured on a mainnet fork (V8): approve ~50k, pay ~562k (14 events, full body). Rounded up.
  const gasUnits = (needsApproval ? 60_000n : 0n) + 600_000n;
  return { price, swarmShare: share, balance, allowance, needsApproval, intakePrice, priceFits: intakePrice > 0n && intakePrice <= share, enoughImd: balance >= price, shortBy: balance >= price ? 0n : price - balance, gasPrice, gasWei: gasUnits * gasPrice };
}

const chainOf = (w: WalletClient) => { if (!w.account) throw new Error("wallet has no account"); return { account: w.account, chain: w.chain }; };

/**
 * Approves exactly `amount` (the order's tier price) to the escrow, only when the current allowance is short.
 * Never unlimited. An allowance above the price is left alone; the escrow only ever pulls the exact tier price.
 */
export async function approveExact(pc: PublicClient, w: WalletClient, escrow: Address, amount: bigint): Promise<Hash | null> {
  if (amount <= 0n || !PRICE_TIERS.some((t) => t.price === amount)) throw new Error("approval must equal a tier price");
  const { account, chain } = chainOf(w);
  const cur = await pc.readContract({ address: EXPECTED.IMD, abi: erc20, functionName: "allowance", args: [account.address, escrow] });
  if (cur >= amount) return null;
  const hash = await w.writeContract({ address: EXPECTED.IMD, abi: erc20, functionName: "approve", args: [escrow, amount], account, chain });
  const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error("approval reverted");
  return hash;
}

export type Paid = { orderId: Hash; requestId: Hash; txHash: Hash; block: bigint };

/** Pays and submits in one transaction. Simulated first, so an invalid order (duplicate, price change) costs no gas. */
export async function pay(pc: PublicClient, w: WalletClient, escrow: Address, a: { clientOrderId: Hash; events: number; deliverBy: number; body: string; expectedPrice?: bigint }): Promise<Paid> {
  const { account, chain } = chainOf(w);
  const bytes = new TextEncoder().encode(a.body);
  if (a.events < 1 || a.events > MAX_EVENTS) throw new Error(`events must be 1..${MAX_EVENTS}`);
  if (bytes.length === 0 || bytes.length > MAX_BODY_BYTES) throw new Error(`body must be 1..${MAX_BODY_BYTES} bytes`);
  // V9: the price the customer was shown is part of the call; the contract reverts PriceMismatch on any difference.
  const expectedPrice = a.expectedPrice ?? priceFor(a.events);
  if (expectedPrice !== priceFor(a.events)) throw new Error("the price shown does not match this selection's tier; nothing was sent");
  const { request } = await pc.simulateContract({ address: escrow, abi: escrowAbi, functionName: "pay", args: [a.clientOrderId, a.events, a.deliverBy, expectedPrice, toHex(bytes)], account, chain });
  const txHash = await w.writeContract(request);
  return paidFromReceipt(pc, escrow, txHash);
}

/** Recovers the order from a pay transaction hash (after a reload or a dropped connection). */
export async function paidFromReceipt(pc: PublicClient, escrow: Address, txHash: Hash): Promise<Paid> {
  const r = await pc.waitForTransactionReceipt({ hash: txHash });
  if (r.status !== "success") throw new Error("payment reverted; nothing was charged");
  for (const l of r.logs) {
    if (getAddress(l.address) !== getAddress(escrow)) continue;
    try {
      const d = decodeEventLog({ abi: escrowAbi, data: l.data, topics: l.topics });
      if (d.eventName === "OrderPaid") return { orderId: d.args.orderId, requestId: d.args.requestId, txHash, block: r.blockNumber };
    } catch { /* another event */ }
  }
  throw new Error("no OrderPaid event in this transaction");
}

const send = async (pc: PublicClient, w: WalletClient, escrow: Address, functionName: "settle" | "refund" | "verifyDelivery" | "rejectDelivery", orderId: Hash, extra: Hash[] = []) => {
  const { account, chain } = chainOf(w);
  const { request } = await pc.simulateContract({ address: escrow, abi: escrowAbi, functionName, args: [orderId, ...extra] as never, account, chain });
  const hash = await w.writeContract(request);
  const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${functionName} reverted`);
  return hash;
};
export const settle = (pc: PublicClient, w: WalletClient, escrow: Address, orderId: Hash) => send(pc, w, escrow, "settle", orderId);
export const refund = (pc: PublicClient, w: WalletClient, escrow: Address, orderId: Hash) => send(pc, w, escrow, "refund", orderId);
/** V8.1 (verifier key only): attest that every required artifact was retrieved and verified, or reject the delivery. */
export const verifyDelivery = (pc: PublicClient, w: WalletClient, escrow: Address, orderId: Hash, resultHash: Hash, artifactsHash: Hash) => send(pc, w, escrow, "verifyDelivery", orderId, [resultHash, artifactsHash]);
export const rejectDelivery = (pc: PublicClient, w: WalletClient, escrow: Address, orderId: Hash, reason: Hash) => send(pc, w, escrow, "rejectDelivery", orderId, [reason]);
/** The Swarm side of an order: whether the Intake has completed the request and, if so, its outcome and report URI. */
export async function swarmProgress(pc: PublicClient, requestId: Hash, fromBlock: bigint) {
  const [, , , completed] = await pc.readContract({ address: EXPECTED.INTAKE, abi: intake, functionName: "requests", args: [requestId] });
  if (!completed) return { completed: false as const };
  const head = await pc.getBlockNumber();
  const logs = await windowed(fromBlock, head, (f, t) => pc.getLogs({ address: EXPECTED.INTAKE, event: intake[2], args: { requestId }, fromBlock: f, toBlock: t }), { stopAtFirst: true });
  const l = logs[0];
  return { completed: true as const, status: l ? Number(l.args.status) : undefined, resultHash: l?.args.resultHash as Hash | undefined, uri: l?.args.uri, delivered: l?.args.delivered, block: l?.blockNumber };
}

/**
 * V9.1: the job body the escrow submitted to the Intake for this request (the `Requested` log), as hex bytes, so the
 * keeper can compare a delivery with the purchased events. The caller checks keccak256(body) against the order's
 * committed bodyHash. Undefined when the log is not found yet (the caller retries; nothing is decided on it).
 */
export async function requestBody(pc: PublicClient, requestId: Hash, fromBlock: bigint): Promise<Hex | undefined> {
  const head = await pc.getBlockNumber();
  const logs = await windowed(fromBlock, head, (f, t) => pc.getLogs({ address: EXPECTED.INTAKE, event: intake[3], args: { requestId }, fromBlock: f, toBlock: t }), { stopAtFirst: true });
  return (logs[0]?.args as { body?: Hex } | undefined)?.body;
}

/** What the customer sees. The internal allocation never appears in a phase. */
export type Phase = "unpaid" | "researching" | "report-ready" | "complete" | "failed" | "late" | "refund-available" | "refunded";
export function phaseOf(o: EscrowOrder | null, nowSec = Math.floor(Date.now() / 1000)): Phase {
  if (!o || o.status === "None") return "unpaid";
  if (o.status === "Submitted") {
    if (o.escrow > 0n && nowSec > o.deliverBy) return "refund-available"; // V8: the order's own deadline
    return "researching";
  }
  if (o.status === "Delivered") {
    // V8.1: settlement waits for the verified-artifact attestation; without one by the verify window, it refunds.
    if (!o.verifiedAt && o.escrow > 0n && nowSec > o.reportedAt + VERIFY_WINDOW_S) return "refund-available";
    return "report-ready";
  }
  if (o.status === "Settled") return "complete";
  if (o.status === "Late") return "late"; // V8: delivered after the deadline; refundable, never settled
  if (o.status === "Failed") return "failed"; // the Swarm reported a failure: the 0.5 IMD escrow is refundable now
  return "refunded";
}
/**
 * V8.1 verification state of a delivered order: "checking" while the verifier may still attest (inside VERIFY_WINDOW of
 * the callback), "expired" once an unattested delivery became refundable, "verified" after attestation, null otherwise.
 */
export function verificationOf(o: EscrowOrder | null, nowSec = Math.floor(Date.now() / 1000)): "checking" | "expired" | "verified" | null {
  if (!o || o.status !== "Delivered") return null;
  if (o.verifiedAt) return "verified";
  return nowSec > o.reportedAt + VERIFY_WINDOW_S ? "expired" : "checking";
}
/**
 * Whether checkout must keep polling an order: while the Swarm runs, and while a delivered report waits for its
 * verification outcome (attested, rejected or the verify window expiring), so the customer sees the final state.
 */
export const keepPolling = (o: EscrowOrder | null, nowSec = Math.floor(Date.now() / 1000)) =>
  phaseOf(o, nowSec) === "researching" || verificationOf(o, nowSec) === "checking";
/**
 * V10 duplicate-charge gate across both payment engines. A selection that already opened a legacy Intake request from
 * this payer (`legacy`, from orders.findOnchainDuplicate) is never offered a new escrow charge, unless the escrow itself
 * shows the explicit new-order path after a refund. A lookup that has not answered (undefined) or failed ("error")
 * keeps payment closed.
 */
export function escrowPayGate(f: { latest: EscrowOrder | null; canPay: boolean } | null, legacy: { requestId: Hash } | null | "error" | undefined): "ok" | "checking" | "lookup-failed" | "legacy-paid" | "escrow-paid" {
  if (!f || legacy === undefined) return "checking";
  if (legacy === "error") return "lookup-failed";
  if (!f.canPay) return "escrow-paid";
  if (legacy && f.latest?.status !== "Refunded") return "legacy-paid";
  return "ok";
}
/** Seconds until a timeout refund opens for a running order, or 0. */
export const refundOpensIn = (o: EscrowOrder, nowSec = Math.floor(Date.now() / 1000)) => Math.max(0, o.deliverBy - nowSec + 1);

export const ACCOUNTING_FIELDS = ["totalPaid", "totalSwarmFunded", "totalBurned", "totalWallet1", "totalWallet2", "totalRefunded", "totalEscrowed"] as const;
export type AccountingTotals = Record<(typeof ACCOUNTING_FIELDS)[number], bigint>;
/** The exact identity: paid = Swarm + burned + wallet 1 + wallet 2 + refunds + escrowed, and the balance covers the escrow. */
export const reconciles = (t: AccountingTotals, balance: bigint) =>
  t.totalPaid === t.totalSwarmFunded + t.totalBurned + t.totalWallet1 + t.totalWallet2 + t.totalRefunded + t.totalEscrowed && balance >= t.totalEscrowed;
/**
 * Lifetime totals straight from the contract (developer accounting), as ONE snapshot: the block number is read first
 * (or given) and all seven counters and the IMD balance are read at that same block, so a settlement or refund mined
 * between two reads can never produce a false mismatch. Call it again for a fresh snapshot.
 */
export async function accounting(pc: PublicClient, escrow: Address, blockNumber?: bigint) {
  const block = blockNumber ?? (await pc.getBlockNumber());
  const vals = await Promise.all(ACCOUNTING_FIELDS.map((functionName) => pc.readContract({ address: escrow, abi: escrowAbi, functionName, blockNumber: block }) as Promise<bigint>));
  const balance = await pc.readContract({ address: EXPECTED.IMD, abi: erc20, functionName: "balanceOf", args: [escrow], blockNumber: block });
  const t = Object.fromEntries(ACCOUNTING_FIELDS.map((n, i) => [n, vals[i]])) as AccountingTotals;
  return { ...t, balance, block, reconciles: reconciles(t, balance) };
}

/** V10: one escrow settlement, by transaction: which Intake request it closes and exactly what it sent where. */
export type EscrowSettlement = { tx: Hash; orderId: Hash; requestId: Hash; burn: bigint; wallet1: bigint; wallet2: bigint; block: bigint };
/** Joins OrderSettled to its OrderPaid (order id -> request id). A settlement whose payment is not in `events` is left out. */
export function settlementsOf(events: EscrowEvent[]): EscrowSettlement[] {
  const req = new Map<string, Hash>();
  for (const e of events) if (e.name === "OrderPaid" && e.orderId && isBytes32(e.args.requestId)) req.set(e.orderId.toLowerCase(), e.args.requestId);
  return events.flatMap((e) => {
    const requestId = e.name === "OrderSettled" && e.orderId ? req.get(e.orderId.toLowerCase()) : undefined;
    return requestId ? [{ tx: e.tx, orderId: e.orderId!, requestId, burn: BigInt(e.args.burned as bigint), wallet1: BigInt(e.args.wallet1 as bigint), wallet2: BigInt(e.args.wallet2 as bigint), block: e.block }] : [];
  });
}

/** An escrow event. `orderId` is null for CallbackIgnored, the one event that names no order. */
export type EscrowEvent = { name: string; orderId: Hash | null; block: bigint; tx: Hash; logIndex: number; args: Record<string, unknown> };
export const isBytes32 = (v: unknown): v is Hash => typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v);
/** Every escrow event in a block range, decoded, in chain order, read in bounded windows. The indexer and the admin history use it. */
export async function escrowEvents(pc: PublicClient, escrow: Address, fromBlock: bigint, toBlock: bigint): Promise<EscrowEvent[]> {
  const logs = await windowed(fromBlock, toBlock, (f, t) => pc.getLogs({ address: escrow, fromBlock: f, toBlock: t }));
  const out: EscrowEvent[] = [];
  for (const l of logs) {
    try {
      const d = decodeEventLog({ abi: escrowAbi, data: l.data, topics: l.topics });
      const args = d.args as Record<string, unknown>;
      out.push({ name: d.eventName, orderId: isBytes32(args.orderId) ? args.orderId : null, block: l.blockNumber!, tx: l.transactionHash!, logIndex: l.logIndex!, args });
    } catch { /* not ours */ }
  }
  return out;
}

/**
 * Reads logs from `from` to `to` in windows of `step` blocks, four windows at a time, in chain order. A window the
 * provider refuses (a range or result-size limit, a timeout) is read again as two halves, down to `minStep` blocks;
 * only then does the read fail, naming the range. Nothing is ever reported as empty because a range was refused.
 */
export async function windowed<T>(from: bigint, to: bigint, read: (from: bigint, to: bigint) => Promise<T[]>, opts: { step?: bigint; minStep?: bigint; stopAtFirst?: boolean } = {}): Promise<T[]> {
  const step = opts.step ?? LOG_WINDOW, minStep = opts.minStep ?? 250n;
  const one = async (f: bigint, t: bigint): Promise<T[]> => {
    try { return await read(f, t); } catch (e) {
      if (t - f + 1n <= minStep) throw new Error(`Ethereum logs for blocks ${f}-${t} could not be read (${String((e as Error)?.message ?? e).split("\n")[0].slice(0, 100)}). Nothing is shown as empty; try again.`);
      const mid = f + (t - f) / 2n;
      return [...(await one(f, mid)), ...(await one(mid + 1n, t))];
    }
  };
  const ranges: [bigint, bigint][] = [];
  for (let f = from; f <= to; f += step) ranges.push([f, f + step - 1n < to ? f + step - 1n : to]);
  const out: T[] = [];
  for (let i = 0; i < ranges.length; i += 4) {
    for (const got of await Promise.all(ranges.slice(i, i + 4).map(([f, t]) => one(f, t)))) out.push(...got);
    if (opts.stopAtFirst && out.length) break;
  }
  return out;
}

export type CustomerOrder = {
  order: EscrowOrder; clientOrderId: Hash; paidBlock: bigint; paidTx: Hash;
  /** Block of the order's Swarm request (its OrderPaid block): the public report route #/r/<requestId>/<block> needs it. */
  requestBlock: bigint;
  txs: { name: "OrderPaid" | "OrderRefunded"; tx: Hash; block: bigint; amount: bigint }[];
};
type PaidLog = { orderId: Hash; requestId: Hash; clientOrderId: Hash; price: bigint; block: bigint; tx: Hash };
type RefundLog = { orderId: Hash; amount: bigint; block: bigint; tx: Hash };
/** What has been read per escrow and payer: kept across calls, so a retry continues after the last block read. */
const payerScans = new Map<string, { to: bigint; paid: PaidLog[]; refunded: RefundLog[] }>();
/** Forgets what was read for every payer (tests; a switch to another RPC). */
export const resetPayerScans = () => payerScans.clear();

/**
 * Every escrow order a customer paid, from the escrow's own OrderPaid and OrderRefunded events (both index the payer).
 * The Intake's Requested event names the escrow as payer, so this is the only way to find a customer's escrow orders;
 * it needs no browser storage and works for any selection, expired or not.
 *
 * Reads bounded windows from the escrow's deployment block (`fromBlock`, VITE_IMD_ESCROW_BLOCK; never earlier than the
 * Intake's deployment) to the head. Progress is kept after each batch of windows: if a later window cannot be read the
 * call rejects, and the next call starts after the last block read without reading the earlier windows again.
 */
export async function ordersByPayer(pc: PublicClient, escrow: Address, payer: Address, fromBlock = 0n, opts: { step?: bigint } = {}): Promise<CustomerOrder[]> {
  const key = `${pc.chain?.id ?? 0}:${escrow}:${payer}`.toLowerCase();
  const start = fromBlock > EARLIEST_BLOCK ? fromBlock : EARLIEST_BLOCK;
  const step = opts.step ?? LOG_WINDOW;
  const head = await pc.getBlockNumber();
  let sc = payerScans.get(key) ?? { to: start - 1n, paid: [], refunded: [] };
  while (sc.to < head) {
    const f = sc.to + 1n;
    const t = f + step * 4n - 1n < head ? f + step * 4n - 1n : head;
    const [p, r] = await Promise.all([
      windowed(f, t, (a, b) => pc.getContractEvents({ address: escrow, abi: escrowAbi, eventName: "OrderPaid", args: { payer }, fromBlock: a, toBlock: b }), { step }),
      windowed(f, t, (a, b) => pc.getContractEvents({ address: escrow, abi: escrowAbi, eventName: "OrderRefunded", args: { payer }, fromBlock: a, toBlock: b }), { step }),
    ]);
    sc = {
      to: t,
      paid: [...sc.paid, ...p.map((l) => ({ orderId: l.args.orderId as Hash, requestId: l.args.requestId as Hash, clientOrderId: l.args.clientOrderId as Hash, price: (l.args as { price?: bigint }).price ?? priceFor(Number(l.args.events ?? 1)), block: l.blockNumber!, tx: l.transactionHash! }))],
      refunded: [...sc.refunded, ...r.map((l) => ({ orderId: l.args.orderId as Hash, amount: l.args.amount as bigint, block: l.blockNumber!, tx: l.transactionHash! }))],
    };
    payerScans.set(key, sc);
  }
  const paid = [...new Map(sc.paid.map((l) => [l.orderId, l])).values()];
  if (!paid.length) return [];
  const orders = await Promise.all(paid.map((l) => getOrder(pc, escrow, l.orderId)));
  return paid.map((l, i) => {
    const txs: CustomerOrder["txs"] = [{ name: "OrderPaid", tx: l.tx, block: l.block, amount: l.price }];
    for (const r of sc.refunded) if (r.orderId === l.orderId) txs.push({ name: "OrderRefunded", tx: r.tx, block: r.block, amount: r.amount });
    return { order: orders[i], clientOrderId: l.clientOrderId, paidBlock: l.block, paidTx: l.tx, requestBlock: l.block, txs };
  }).sort((a, b) => Number(b.paidBlock - a.paidBlock));
}
/** The block of an order's Swarm request, through the same bounded payer lookup (checkout uses it after a reload). */
export async function requestBlockOf(pc: PublicClient, escrow: Address, o: EscrowOrder, fromBlock = 0n): Promise<bigint | null> {
  if (o.status === "None") return null;
  const hit = (await ordersByPayer(pc, escrow, o.payer, fromBlock)).find((c) => c.order.orderId === o.orderId);
  return hit?.requestBlock ?? null;
}
/** Net IMD a customer's escrow orders cost: each order's tier price minus refunds. */
export const netPaid = (list: CustomerOrder[]) => list.reduce((s, c) => s + c.txs.reduce((x, t) => (t.name === "OrderRefunded" ? x - t.amount : x + t.amount), 0n), 0n);

export type { Address, Hash, Hex };
