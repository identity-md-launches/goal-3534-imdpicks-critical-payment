/** In-memory peer contract, used only by the offline UI tests. */
export type NativeOrder = {
  txHash: string; payer: string; slipId: string; body: string; amount: string; createdAt: number; requestId?: string; jobId?: string;
};
let records: NativeOrder[] = [];
export const seedNativeOrders = (orders: NativeOrder[]) => { records = orders; };
export const nativeOrdersOf = (_payer: string): NativeOrder[] => records;
export function saveNativeJob(txHash: string, requestId: string, jobId: string) {
  records = records.map((o) => o.txHash.toLowerCase() === txHash.toLowerCase() ? { ...o, requestId, jobId } : o);
}
