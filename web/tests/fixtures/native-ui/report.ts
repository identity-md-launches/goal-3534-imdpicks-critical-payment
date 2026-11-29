import type { Fetched } from "../../../src/swarm";
/** Exact advertised report-reader interface; no fabricated production implementation. */
export async function fetchNativeReport(_input: { requestId: string; jobId: string; body: string; resultHash: string; uri: string; deliveredAtMs: number }, _signal?: AbortSignal): Promise<{ f: Fetched; complete: boolean; issues: string[] }> {
  throw new Error("Offline fixture: inject a report reader");
}
