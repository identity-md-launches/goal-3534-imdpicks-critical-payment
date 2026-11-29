/**
 * Pure attribution of IMD transfers to wallet 1, wallet 2 and the burn address (developer dashboard). No network and no
 * site configuration, so the regression tests replay it exactly as #/admin runs it.
 *
 * Two payment engines reach the same recipients:
 *  - legacy four-transfer checkout: the payer sends each leg itself as IMD.transfer(to, amount) with the Intake request id
 *    appended to the calldata, so the leg's own transaction input names the request (`requestIdOf`);
 *  - V10 escrow: `settle(orderId)` sends the burn and both rewards from the escrow; the transaction carries the escrow's
 *    OrderSettled event with the exact amounts, and OrderPaid binds that order to its Intake request.
 * A leg is attributed by exactly one of the two rules (by its sender), at most once per request and recipient, and only
 * to a request that is in the Intake's own Requested history, so Swarm funding is counted once (from Requested) and no
 * transfer is counted twice.
 */
export type LegTag = "developer" | "developer2" | "burn";
export type Leg = { to: LegTag; from: string; value: bigint; tx: string; block: bigint; requestId?: string; why?: string; engine?: "escrow" | "direct" };
export type LegInput = { input: string; to?: string | null; from: string };
export type LegRequest = { requestId: string; payer: string; block: bigint };
export type LegSettlement = { tx: string; requestId: string; burn: bigint; wallet1: bigint; wallet2: bigint };
export type LegRules = {
  imd: string;
  /** The request id a direct leg's input names, or null. */
  requestIdOf: (input: string, to: LegTag) => string | null;
  /** Checkout amounts a direct leg may carry, by recipient. */
  shares: Record<LegTag, readonly bigint[]>;
  /** The configured escrow (V10), when there is one. */
  escrow?: string | null;
  settlements?: readonly LegSettlement[];
};

export function classifyLegs<L extends Leg>(legs: readonly L[], inputs: ReadonlyMap<string, LegInput>, rows: readonly LegRequest[], rules: LegRules) {
  const lc = (x: string) => x.toLowerCase();
  const byId = new Map(rows.map((r) => [lc(r.requestId), r]));
  const settledIn = new Map<string, LegSettlement[]>();
  for (const s of rules.settlements ?? []) settledIn.set(lc(s.tx), [...(settledIn.get(lc(s.tx)) ?? []), s]);
  const escrow = rules.escrow ? lc(rules.escrow) : null;
  const taken = new Set<string>();
  const attributed: L[] = [], unattributed: L[] = [];
  for (const l of legs) {
    if (escrow && lc(l.from) === escrow) {
      // V10: bound by the escrow's own OrderSettled in the same transaction, amount for amount.
      const amount = (s: LegSettlement) => (l.to === "burn" ? s.burn : l.to === "developer" ? s.wallet1 : s.wallet2);
      const cands = settledIn.get(lc(l.tx)) ?? [];
      const s = cands.find((c) => amount(c) === l.value && !taken.has(`${lc(c.requestId)}:${l.to}`));
      const why = !cands.length ? "an escrow transfer with no OrderSettled in its transaction"
        : !s ? (cands.some((c) => amount(c) === l.value) ? "a second leg for the same request" : "not the settled amount")
        : !byId.has(lc(s.requestId)) ? "names no IMD PICKS request" : null;
      if (why) unattributed.push({ ...l, why, engine: "escrow" });
      else { taken.add(`${lc(s!.requestId)}:${l.to}`); attributed.push({ ...l, requestId: byId.get(lc(s!.requestId))!.requestId, engine: "escrow" }); }
      continue;
    }
    const t = inputs.get(l.tx);
    const id = t ? rules.requestIdOf(t.input, l.to) : null;
    const r = id ? byId.get(lc(id)) : undefined;
    const why = !t || !id ? "no request id in the transaction" : !r ? "names no IMD PICKS request" : lc(t.to ?? "") !== lc(rules.imd) ? "not a direct IMD transfer"
      : lc(r.payer) !== lc(l.from) || lc(t.from) !== lc(l.from) ? "not sent by that request's payer"
      : !rules.shares[l.to].includes(l.value) ? "not the checkout amount" : l.block < r.block ? "sent before the request" : taken.has(`${lc(id)}:${l.to}`) ? "a second leg for the same request" : null;
    if (why) unattributed.push({ ...l, why, engine: "direct" });
    else { taken.add(`${lc(id!)}:${l.to}`); attributed.push({ ...l, requestId: r!.requestId, engine: "direct" }); }
  }
  return { attributed, unattributed };
}
