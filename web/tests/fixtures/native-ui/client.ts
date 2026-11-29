/** Offline contract fixture for a peer module not present in this wave's checkout. No network or payment. */
export type NativeConfirmation = {
  txHash: string; phase: "pending" | "researching" | "verifying" | "failed" | "refused" | "blocked"; paid: boolean;
  retryAfterMs?: number; reason?: string; payer?: string; requestId?: string; body?: string; jobId?: string;
  completion?: { resultHash: string; uri: string; deliveredAtMs: number };
};
export async function readNative(_txHash: string, _signal?: AbortSignal): Promise<NativeConfirmation> {
  throw new Error("Offline fixture: inject a confirmation reader");
}
