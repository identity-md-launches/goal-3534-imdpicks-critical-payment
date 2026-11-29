/**
 * Swarm capacity gate. The settlement Worker (VITE_IMD_ARCHIVE_URL, web/worker) answers /capacity with `accepting`:
 * true only when its PAYMENTS_OPEN switch is on, the verifier key is configured, the keeper ran recently, the verifier
 * has gas and the research queue has room. Checkout charges nothing unless a fresh answer says `accepting`, so no
 * customer pays for an order the Swarm is unlikely to complete in time. Unreachable or unreadable = closed.
 */
import { useSyncExternalStore } from "react";
import { ARCHIVE_URL } from "./config";

export type Capacity = { accepting: boolean; reasons: string[]; queue: number; maxOpen: number; at: number };
let cap: Capacity | null = null;
const subs = new Set<() => void>();
const closed = (why: string): Capacity => ({ accepting: false, reasons: [why], queue: 0, maxOpen: 0, at: Date.now() });

export async function refreshCapacity(): Promise<Capacity | null> {
  if (!ARCHIVE_URL || typeof fetch === "undefined") return null;
  try {
    const r = await fetch(`${ARCHIVE_URL}/capacity`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const j = r.ok ? ((await r.json()) as Partial<Capacity> | null) : null;
    cap = j && typeof j.accepting === "boolean"
      ? { accepting: j.accepting === true, reasons: Array.isArray(j.reasons) ? j.reasons.map(String) : [], queue: Number(j.queue) || 0, maxOpen: Number(j.maxOpen) || 0, at: Date.now() }
      : closed(r.ok ? "unreadable" : `http-${r.status}`);
  } catch { cap = closed("unreachable"); }
  subs.forEach((f) => f());
  return cap;
}
/** Open only on an `accepting` answer younger than two minutes. */
export const capacityOpen = (c: Capacity | null, now = Date.now()) => !!c && c.accepting && now - c.at < 120_000;
if (ARCHIVE_URL && typeof window !== "undefined") { void refreshCapacity(); setInterval(() => void refreshCapacity(), 60_000); }
export const useCapacity = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => cap);
