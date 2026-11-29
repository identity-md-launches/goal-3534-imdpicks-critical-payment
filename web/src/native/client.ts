import { decodeFunctionData, hexToBytes, parseEventLogs, type Hash, type Log, type TransactionReceipt } from "viem";
import { CHAIN_ID, IMD, INTAKE, JOB_ACTION, erc20Abi, intakeAbi, publicClient } from "../config";

export type NativeSnapshot = {
  txHash: string;
  phase: "pending" | "researching" | "verifying" | "failed" | "refused" | "blocked";
  paid: boolean;
  retryAfterMs?: number;
  reason?: string;
  payer?: string;
  requestId?: string;
  body?: string;
  jobId?: string;
  completion?: { resultHash: string; uri: string; deliveredAtMs: number };
};

const API = "https://api.imd.fun";
const READ_TIMEOUT_MS = 15_000;
const RETRY_MS = 5_000;
const DEPTH = 3n;
const [ACTION, VERSION] = new TextDecoder().decode(hexToBytes(JOB_ACTION)).replace(/\0+$/, "").split("@");
const ACTIVE_JOB_STATES = new Set(["queued", "pending", "planning", "running", "executing", "reviewing"]);
const INTAKE_STATES = new Set(["received", "paid", "admitted", "completing", "completed", "refused", "failed", "blocked"]);

type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : undefined;
const sameHex = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();
const isHash = (value: unknown): value is Hash => typeof value === "string" && /^0x[0-9a-f]{64}$/i.test(value);
const integerEquals = (value: unknown, expected: bigint) =>
  ((typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
    || (typeof value === "string" && /^\d{1,78}$/.test(value))) && BigInt(value) === expected;

class PendingRead extends Error {
  constructor(reason: string, readonly retryAfterMs = RETRY_MS) {
    super(reason);
  }
}

/** True when the RPC says the transaction has no receipt yet, at any depth of the error's causes. */
function receiptNotFound(error: unknown) {
  for (let e = error, depth = 0; e && typeof e === "object" && depth < 8; e = (e as { cause?: unknown }).cause, depth++) {
    if ((e as { name?: unknown }).name === "TransactionReceiptNotFoundError") return true;
  }
  return false;
}

function retryDelay(header: string | null) {
  if (!header) return 15_000;
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(delay) ? Math.max(RETRY_MS, Math.min(delay, 300_000)) : 15_000;
}

async function readJson(path: string, signal: AbortSignal) {
  const response = await fetch(API + path, { signal, cache: "no-store", redirect: "error" });
  if (response.status === 404) throw new PendingRead("awaiting-index");
  if (response.status === 429) throw new PendingRead("rate-limited", retryDelay(response.headers.get("Retry-After")));
  if (!response.ok) throw new PendingRead("api-unavailable");
  const json = object(await response.json());
  if (!json) throw new PendingRead("invalid-api-response");
  return json;
}

function receiptLogs(receipt: TransactionReceipt, address: string): Log[] {
  return receipt.logs.filter((log) => sameHex(log.address, address)
    && !log.removed && log.logIndex !== null
    && log.blockNumber === receipt.blockNumber && sameHex(log.blockHash, receipt.blockHash)
    && sameHex(log.transactionHash, receipt.transactionHash));
}

async function canonicalReceipt(hash: Hash, signal: AbortSignal) {
  signal.throwIfAborted();
  let mined: TransactionReceipt | null | undefined;
  try {
    mined = await publicClient.getTransactionReceipt({ hash });
  } catch (error) {
    if (receiptNotFound(error)) throw new PendingRead("awaiting-receipt");
    throw error;
  }
  signal.throwIfAborted();
  // No receipt yet is not a failed read: the transaction may still be in the mempool.
  if (!mined) throw new PendingRead("awaiting-receipt");
  if (!sameHex(mined.transactionHash, hash)) throw new PendingRead("receipt-mismatch");
  const [head, block] = await Promise.all([
    publicClient.getBlockNumber({ cacheTime: 0 }),
    publicClient.getBlock({ blockNumber: mined.blockNumber }),
  ]);
  signal.throwIfAborted();
  if (block.number !== mined.blockNumber || !sameHex(block.hash, mined.blockHash)) throw new PendingRead("block-mismatch");
  if (head < mined.blockNumber + DEPTH) throw new PendingRead("awaiting-confirmations");
  return { receipt: mined, block };
}

function terminalPhase(state: unknown): "refused" | "failed" | "blocked" | undefined {
  switch (state) {
    case "refused": return "refused";
    case "failed":
    case "cancelled": return "failed";
    case "blocked": return "blocked";
    default: return undefined;
  }
}

type IntakeCall = ReturnType<typeof decodeFunctionData<typeof intakeAbi>>;

/** Bind the transaction to its receipt, then require that it was sent to the Intake itself. */
async function readTransaction(hash: Hash, receipt: TransactionReceipt, signal: AbortSignal) {
  const tx = await publicClient.getTransaction({ hash });
  signal.throwIfAborted();
  if ((tx.chainId != null && tx.chainId !== CHAIN_ID)
    || !sameHex(tx.hash, hash) || !sameHex(tx.blockHash, receipt.blockHash)
    || tx.blockNumber !== receipt.blockNumber || !sameHex(tx.from, receipt.from)
    || (tx.to ?? null)?.toLowerCase() !== (receipt.to ?? null)?.toLowerCase()) {
    throw new PendingRead("request-transaction-mismatch");
  }
  if (!sameHex(tx.to, INTAKE)) {
    // A request made through another contract is real but cannot be bound to this payer's
    // order here. A transaction that never touched the Intake is not an order at all.
    const touchedIntake = receipt.status === "success" && receipt.logs.some((log) => sameHex(log.address, INTAKE));
    throw new PendingRead(touchedIntake ? "unsupported-transaction" : "not-an-intake-request");
  }
  if (tx.value !== 0n) throw new PendingRead("request-transaction-mismatch");
  let calldata: IntakeCall | undefined;
  try {
    calldata = decodeFunctionData({ abi: intakeAbi, data: tx.input });
  } catch {
    calldata = undefined;
  }
  return { tx, calldata };
}

async function readPayment(
  receipt: TransactionReceipt, tx: Awaited<ReturnType<typeof readTransaction>>["tx"], calldata: IntakeCall | undefined,
  signal: AbortSignal,
) {
  if (receipt.status !== "success") throw new PendingRead("unknown-receipt-status");
  if (!calldata) throw new PendingRead("invalid-request-calldata");
  if (calldata.functionName !== "request") throw new PendingRead("unexpected-intake-function");
  const [action, bytes, callback, asset, amount] = calldata.args;
  if (!sameHex(action, JOB_ACTION) || !sameHex(asset, IMD) || amount <= 0n) {
    throw new PendingRead("request-calldata-mismatch");
  }

  const requested = parseEventLogs({ abi: intakeAbi, eventName: "Requested", logs: receiptLogs(receipt, INTAKE) });
  const [event] = requested;
  if (requested.length !== 1 || event.logIndex === null || !sameHex(event.args.payer, tx.from)
    || !sameHex(event.args.action, action) || !sameHex(event.args.asset, asset)
    || event.args.amount !== amount || !sameHex(event.args.body, bytes)
    || !sameHex(event.args.callbackTarget, callback.target)
    || !sameHex(event.args.callbackSelector, callback.selector)) {
    throw new PendingRead("requested-log-mismatch");
  }
  const body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(hexToBytes(bytes));
  const { payer, requestId } = event.args;
  const payTo = await publicClient.readContract({
    address: INTAKE, abi: intakeAbi, functionName: "payTo", blockNumber: receipt.blockNumber,
  });
  signal.throwIfAborted();
  const transfers = parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: receiptLogs(receipt, IMD) })
    .filter(({ args }) => sameHex(args.from, payer));
  if (transfers.length !== 1 || transfers[0].logIndex === null || transfers[0].logIndex >= event.logIndex
    || !sameHex(transfers[0].args.to, payTo) || transfers[0].args.value !== amount) {
    throw new PendingRead("payment-transfer-mismatch");
  }
  return { payer, requestId, body, asset, amount, logIndex: event.logIndex, blockNumber: receipt.blockNumber };
}

type Payment = Awaited<ReturnType<typeof readPayment>>;

function matchEntry(intake: JsonObject, hash: Hash, payment: Payment) {
  const { payer, requestId, asset, amount, logIndex, blockNumber } = payment;
  const entries: unknown[] = Array.isArray(intake.entries) ? intake.entries : [];
  const matches = entries.map(object).filter((entry) => entry && sameHex(entry.requestId, requestId)
    && integerEquals(entry.logIndex, BigInt(logIndex)));
  const [entry] = matches;
  if (matches.length !== 1 || !entry || !integerEquals(intake.chainId, BigInt(CHAIN_ID))
    || !sameHex(intake.transactionHash, hash) || !sameHex(entry.intake, INTAKE)
    || !integerEquals(entry.blockNumber, blockNumber) || entry.kind !== "request"
    || (entry.payer != null && !sameHex(entry.payer, payer))
    || entry.action !== ACTION || entry.actionVersion !== VERSION
    || !sameHex(entry.asset, asset) || !integerEquals(entry.amount, amount)) {
    throw new PendingRead("intake-entry-mismatch");
  }
  return entry;
}

async function readCompletion(completion: JsonObject, payment: Payment, signal: AbortSignal) {
  if (!isHash(completion.txHash)) throw new PendingRead("invalid-completion-transaction");

  const { receipt, block } = await canonicalReceipt(completion.txHash, signal);
  const logs = parseEventLogs({ abi: intakeAbi, eventName: "Completed", logs: receiptLogs(receipt, INTAKE) })
    .filter(({ args }) => sameHex(args.requestId, payment.requestId));
  const [log] = logs;
  if (receipt.status !== "success" || logs.length !== 1 || receipt.blockNumber < payment.blockNumber
    || (receipt.blockNumber === payment.blockNumber && (log.logIndex === null || log.logIndex <= payment.logIndex))
    || completion.status !== log.args.status || !sameHex(completion.resultHash, log.args.resultHash)
    || completion.uri !== log.args.uri || completion.delivered !== log.args.delivered) {
    throw new PendingRead("completion-log-mismatch");
  }

  const { status, resultHash, uri } = log.args;
  if (status !== 0) return { failure: status === 1 ? "refused" as const : "failed" as const };

  const deliveredAtMs = Number(block.timestamp) * 1000;
  if (!uri || /^0x0{64}$/.test(resultHash) || !Number.isSafeInteger(deliveredAtMs) || deliveredAtMs <= 0) {
    throw new PendingRead("invalid-completion-result");
  }
  return { confirmed: { resultHash, uri, deliveredAtMs } };
}

async function track(hash: Hash, snapshot: NativeSnapshot, signal: AbortSignal): Promise<NativeSnapshot> {
  const terminal = (phase: "refused" | "failed" | "blocked", reason: string): NativeSnapshot =>
    ({ ...snapshot, phase, reason });
  const [{ receipt }, chainId] = await Promise.all([canonicalReceipt(hash, signal), publicClient.getChainId()]);
  signal.throwIfAborted();
  if (chainId !== CHAIN_ID) throw new PendingRead("chain-mismatch");
  if (receipt.status !== "success" && receipt.status !== "reverted") throw new PendingRead("unknown-receipt-status");
  const { tx, calldata } = await readTransaction(hash, receipt, signal);
  if (receipt.status === "reverted") {
    // Only a reverted call of the Intake's request for this action and token is a failed order.
    const order = calldata?.functionName === "request"
      && sameHex(calldata.args[0], JOB_ACTION) && sameHex(calldata.args[3], IMD);
    if (order) return terminal("failed", "request-reverted");
    throw new PendingRead("not-an-intake-request");
  }

  const payment = await readPayment(receipt, tx, calldata, signal);
  const { payer, requestId, body } = payment;
  Object.assign(snapshot, { payer, requestId, body });

  const intake = await readJson(`/intake/${CHAIN_ID}/${hash}`, signal);
  signal.throwIfAborted();
  const entry = matchEntry(intake, hash, payment);
  const order = object(entry.order);
  if (order?.action !== undefined && order.action !== ACTION) throw new PendingRead("order-action-mismatch");
  snapshot.paid = order?.status === "paid";
  if (typeof entry.state !== "string" || !INTAKE_STATES.has(entry.state)) throw new PendingRead("unknown-intake-state");

  const entryTerminal = terminalPhase(entry.state);
  const admission = object(entry.admission);
  const admitted = object(admission?.result);
  if (admission?.action !== undefined && admission.action !== ACTION) throw new PendingRead("admission-action-mismatch");
  const admittedJobId = admitted?.kind === "job" && typeof admitted.jobId === "string"
    && /^[a-zA-Z0-9_-]{1,128}$/.test(admitted.jobId) ? admitted.jobId : undefined;
  // A paid order whose admission names a job keeps that job id while anything later is pending,
  // so the page can follow it. A job read that disagrees removes it again below.
  if (snapshot.paid && admittedJobId) snapshot.jobId = admittedJobId;

  const completion = object(entry.completion);
  // The index supplies the transaction hash. The canonical log supplies the outcome.
  const { confirmed, failure } = completion?.state === "confirmed" ? await readCompletion(completion, payment, signal) : {};
  if ((confirmed && entryTerminal) || (failure && entry.state === "completed")) {
    throw new PendingRead("intake-completion-disagreement");
  }

  const refusal = entryTerminal === "refused" || failure === "refused" || admitted?.kind === "refused";
  if (refusal) {
    if (confirmed || entry.state === "completed"
      || (entryTerminal && entryTerminal !== "refused") || failure === "failed") {
      throw new PendingRead("admission-refusal-disagreement");
    }
    if (admitted?.kind !== "job") return terminal("refused", "request-refused");
    // Refused after admission: only the entry, the canonical Completed log and the job together
    // say refused. Anything less stays pending.
    if (entryTerminal !== "refused" || failure !== "refused" || !admittedJobId) {
      throw new PendingRead("admission-refusal-disagreement");
    }
  }

  const jobId = admittedJobId;
  if (!jobId) {
    const outcome = entryTerminal ?? failure;
    if (outcome) return terminal(outcome, "request-" + outcome);
    throw new PendingRead("awaiting-admission");
  }
  if (!snapshot.paid) throw new PendingRead("awaiting-paid-order");
  const path = `/jobs/${jobId}`;
  const [job, result] = await Promise.all([readJson(path, signal), readJson(path + "/result", signal)]);
  signal.throwIfAborted();
  if (job.id !== jobId || result.jobId !== jobId || !sameHex(job.paidBy, payer)) {
    delete snapshot.jobId;
    throw new PendingRead("job-identity-mismatch");
  }
  if ((result.state !== undefined && result.state !== job.state)
    || (result.complete === true && job.state !== "completed")) {
    throw new PendingRead("job-result-disagreement");
  }
  const jobTerminal = terminalPhase(job.state);
  if (refusal) {
    if (job.state !== "refused" || result.state !== "refused" || result.complete === true) {
      throw new PendingRead("admission-refusal-disagreement");
    }
    return terminal("refused", "request-refused");
  }
  if (jobTerminal || entryTerminal || failure) {
    if (!jobTerminal || confirmed || entry.state === "completed"
      || (entryTerminal === "blocked" && jobTerminal !== "blocked")
      || (jobTerminal === "refused" && (entryTerminal || failure))) {
      throw new PendingRead("job-completion-disagreement");
    }
    return terminal(jobTerminal, "job-" + job.state);
  }
  if (job.state === "completed") {
    if (result.complete !== true || !confirmed) throw new PendingRead("awaiting-confirmed-result");
    return { ...snapshot, phase: "verifying", completion: confirmed };
  }
  if (typeof job.state === "string" && ACTIVE_JOB_STATES.has(job.state) && !confirmed && entry.state !== "completed") {
    return { ...snapshot, phase: "researching", retryAfterMs: RETRY_MS };
  }
  throw new PendingRead("unresolved-job-state");
}

/** Read one fresh snapshot. The caller schedules retries and verifies the result bytes. */
export async function readNative(txHash: string, signal?: AbortSignal): Promise<NativeSnapshot> {
  signal?.throwIfAborted();
  const snapshot: NativeSnapshot = { txHash, phase: "pending", paid: false };
  if (!isHash(txHash)) return { ...snapshot, phase: "failed", reason: "invalid-transaction-hash" };

  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  // Viem actions do not take an AbortSignal. Bound the caller's wait and stop issuing
  // further RPC calls after the in-flight actions settle.
  const stop = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
  });
  const timeout = setTimeout(() => controller.abort(new PendingRead("read-timeout")), READ_TIMEOUT_MS);
  try {
    return await Promise.race([stop, track(txHash.toLowerCase() as Hash, snapshot, controller.signal)]);
  } catch (error) {
    signal?.throwIfAborted();
    const pending = error instanceof PendingRead ? error : new PendingRead("read-unavailable");
    return { ...snapshot, reason: pending.message, retryAfterMs: pending.retryAfterMs };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
    controller.abort();
  }
}
