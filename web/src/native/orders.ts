import type { Address, Hash } from "viem";

const ATTEMPTS = "imd-picks:native-attempt:v1:";
const JOBS = "imd-picks:native-job:v1:";
const isHash = (value: unknown): value is Hash => typeof value === "string" && /^0x[0-9a-f]{64}$/i.test(value);

export type NativeOrder = {
  txHash: Hash;
  payer: Address;
  slipId: Hash;
  body: string;
  amount: string;
  createdAt: number;
  requestId?: string;
  jobId?: string;
};

type Details = Omit<NativeOrder, "txHash" | "requestId" | "jobId">;
export type NativeAttempt = Details & {
  key: string;
  fromBlock: string;
  txHash?: Hash;
  nonce?: number;
  replacementHash?: Hash;
  observedReplacementHash?: Hash;
};

function attemptsOf(payer: string): NativeAttempt[] {
  const prefix = ATTEMPTS + payer.toLowerCase() + ":";
  const attempts: NativeAttempt[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix)) continue;
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as NativeAttempt | null;
    if (!saved) continue;
    if (saved.key !== key || saved.payer?.toLowerCase() !== payer.toLowerCase() ||
        !isHash(saved.slipId) || typeof saved.body !== "string" || !/^\d+$/.test(saved.amount) ||
        !Number.isFinite(saved.createdAt) || !/^\d+$/.test(saved.fromBlock) ||
        (saved.txHash !== undefined && !isHash(saved.txHash)) ||
        (saved.replacementHash !== undefined && !isHash(saved.replacementHash)) ||
        (saved.nonce !== undefined && (!Number.isSafeInteger(saved.nonce) || saved.nonce < 0))) {
      throw new Error("An earlier checkout could not be read from this browser.");
    }
    attempts.push(saved);
  }
  return attempts.sort((a, b) => b.createdAt - a.createdAt);
}

export function nativeAttemptsOf(payer: string, slipId: Hash) {
  return attemptsOf(payer).filter((attempt) => attempt.slipId === slipId);
}

export function startNativeAttempt(details: Details, fromBlock: bigint): NativeAttempt {
  const key = ATTEMPTS + details.payer.toLowerCase() + ":" + crypto.randomUUID();
  const attempt = { ...details, key, fromBlock: fromBlock.toString() };
  localStorage.setItem(key, JSON.stringify(attempt));
  return attempt;
}

export function updateNativeAttempt(attempt: NativeAttempt, patch: Partial<Pick<NativeAttempt, "txHash" | "nonce" | "replacementHash" | "observedReplacementHash">>) {
  const current = localStorage.getItem(attempt.key);
  localStorage.setItem(attempt.key, JSON.stringify({ ...(current ? JSON.parse(current) as NativeAttempt : attempt), ...patch }));
}

export function cancelNativeAttempt(attempt: NativeAttempt) {
  localStorage.removeItem(attempt.key);
}

export function nativeOrdersOf(payer: string): NativeOrder[] {
  return attemptsOf(payer).flatMap(({ txHash: original, replacementHash, payer, slipId, body, amount, createdAt }) => {
    const txHash = replacementHash ?? original;
    if (!txHash) return [];
    const mapping = localStorage.getItem(JOBS + txHash.toLowerCase()) ??
      (original ? localStorage.getItem(JOBS + original.toLowerCase()) : null);
    let ids: { requestId?: string; jobId?: string } = {};
    try {
      const saved = JSON.parse(mapping ?? "null");
      if (isHash(saved?.requestId) && typeof saved?.jobId === "string" && saved.jobId) {
        ids = { requestId: saved.requestId, jobId: saved.jobId };
      }
    } catch { /* A mapping is an optional tracking hint. */ }
    return [{ txHash, payer, slipId, body, amount, createdAt, ...ids }];
  });
}

/** Tracking hints only. The caller must independently verify payment and delivery. */
export function saveNativeJob(txHash: string, requestId: string, jobId: string): void {
  if (!isHash(txHash) || !isHash(requestId) || !jobId.trim()) throw new Error("Invalid native job mapping.");
  localStorage.setItem(JOBS + txHash.toLowerCase(), JSON.stringify({ requestId, jobId }));
}
