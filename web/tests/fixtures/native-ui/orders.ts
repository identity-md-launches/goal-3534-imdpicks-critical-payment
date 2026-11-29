/**
 * Offline seeder for the REAL src/native/orders.ts. It writes checkout attempts and job mappings into the
 * in-memory localStorage installed by native-ui.test.mjs, in the exact key/record format orders.ts reads.
 * Seeded records are local recovery hints only; no payment, RPC or network is involved.
 */
type Seed = { txHash: string; payer: string; slipId: string; body: string; amount: string; createdAt: number; requestId?: string; jobId?: string };
const ATTEMPTS = "imd-picks:native-attempt:v1:";
const JOBS = "imd-picks:native-job:v1:";
export function seedNativeOrders(orders: Seed[]) {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && (key.startsWith(ATTEMPTS) || key.startsWith(JOBS))) localStorage.removeItem(key);
  }
  orders.forEach((o, i) => {
    const key = `${ATTEMPTS}${o.payer.toLowerCase()}:00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    localStorage.setItem(key, JSON.stringify({ key, txHash: o.txHash, payer: o.payer, slipId: o.slipId, body: o.body, amount: o.amount, createdAt: o.createdAt, fromBlock: "0" }));
    if (o.requestId && o.jobId) localStorage.setItem(JOBS + o.txHash.toLowerCase(), JSON.stringify({ requestId: o.requestId, jobId: o.jobId }));
  });
}
