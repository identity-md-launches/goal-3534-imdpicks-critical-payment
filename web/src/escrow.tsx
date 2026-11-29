/**
 * Escrow checkout (ImdPicksEscrow). Used instead of the four-transfer checkout once an authorized deployment sets
 * VITE_IMD_ESCROW at build time; until then ESCROW is null and the existing checkout stays in place unchanged.
 * Customers see: selected events, wallet balance, the tier price (1 / 1.5 / 2 IMD, unchanged since V9) plus gas, payment status, Swarm
 * progress, the report, and the refund state (a failed, late or undelivered order refunds everything except the 0.5 IMD Swarm share;
 * there is no paid re-run, so no order costs more than its tier price). The internal allocation is shown only on #/admin (EscrowLedger). EscrowOrders lists a
 * wallet's escrow orders on My Research from the escrow's OrderPaid events, so recovery never depends on a live selection.
 */
import { useEffect, useRef, useState } from "react";
import { formatEther, type Address, type Hash } from "viem";
import { CHAIN_ID, DEPLOYMENT, ESCROW, ESCROW_FROM_BLOCK, PAID_RESEARCH_OPEN, RESERVE, errText, etherscan, publicClient, short } from "./config";
import { reserveStatus, reserveTotals, topUp, verifyReserve } from "./engine/reserve";
import * as sdk from "./engine/sdk";
import { getLatency, liveSlip, recheckForPayment, useSlip, timeFmt } from "./games";
import { deliverByFor, leadFor } from "./engine/deadline";
import { useQuestion } from "./prefs";
import { capacityOpen, refreshCapacity, useCapacity } from "./capacity";
import { getFeedback } from "./swarm";
import { findOnchainDuplicate, jobBody, type Duplicate } from "./orders";
import { fmt, useDialog, useWallet } from "./wallet";
import { getLang, useT } from "./i18n";
import { imd, priceFor, splitOf } from "./engine/pricing";
import { PayTerms, TierTable, priceText } from "./tiers";

/** V10: an order's own price (older V8 orders without a recorded price were 1 IMD), its refundable escrow (price - 0.5) and the 0.5 IMD Swarm share. */
export function orderAmounts(o: sdk.EscrowOrder | null) {
  // V8 orders carry no price field (0): they were charged the flat 1 IMD. V9 orders record their tier price.
  const p = o && o.price > 0n ? o.price : 10n ** 18n;
  const s = splitOf(p);
  return { price: imd(p), r: imd(s.escrow), sw: imd(s.swarm) };
}

export type View = {
  phase: sdk.Phase; order: sdk.EscrowOrder | null; reportHref?: string; refundInHours?: number; paidBefore?: boolean;
  /** The clock the phase was computed with (unix seconds); defaults to now. */
  now?: number;
};
/** The public report route (#/r/<requestId>/<block>, the same one shareHash builds), for the order's current request. */
export const reportHrefOf = (requestId: Hash, block: bigint) => `#/r/${requestId}/${block}`;

/** What each phase says. Pure, so render tests can cover every state without a chain. */
export function EscrowStatus({ v, busy, onRefund, onOpen }: { v: View; busy: boolean; onRefund: () => void; onOpen?: () => void }) {
  const t = useT();
  const o = v.order;
  const { price: paidPrice, r, sw } = orderAmounts(o);
  const stage = (done: boolean, active: boolean, label: string) => <li className={`stage${done ? " done" : active ? " active" : ""}`}><span className="pip" aria-hidden="true" /><span>{t(label)}</span></li>;
  const paid = !!o && o.status !== "None";
  const ready = v.phase === "report-ready" || v.phase === "complete";
  // V8.1: a delivered report waits for its file verification; it gets its own wording, never the missing-report one.
  const ver = sdk.verificationOf(o, v.now);
  return (
    <section aria-labelledby="esc-st" className="stack">
      <h3 id="esc-st">{t("Payment status")}</h3>
      {v.paidBefore && <p className="note" role="status">{t("This selection is already paid. Its status is shown below; it cannot be charged twice.")}</p>}
      <ol className="stages">
        <li className={`stage${paid ? " done" : ""}`}><span className="pip" aria-hidden="true" /><span>{t("Payment of {p} IMD", { p: paidPrice })}</span></li>
        {stage(ready || v.phase === "failed" || v.phase === "late" || v.phase === "refund-available" || v.phase === "refunded", paid && v.phase === "researching", "Swarm research running")}
        {stage(ready, false, "Report ready")}
      </ol>
      {(v.phase === "researching") && <p className="note ok" role="status">{t("Payment received. The Swarm is researching your events. You can close this window; the order is saved on Ethereum.")}{v.refundInHours ? ` ${t("A refund opens in {h} hours if no report arrives.", { h: v.refundInHours })}` : ""}</p>}
      {ready && <p className="note ok" role="status">{t(ver === "checking" ? "Report received. We're checking its files." : "The report is ready.")} {v.reportHref && <a className="btn small primary" href={v.reportHref} onClick={onOpen}>{t("Open the report")}</a>}</p>}
      {v.phase === "failed" && <div className="note err" role="alert"><p>{t("The Swarm could not complete this research. Get {r} IMD back now; the other {s} IMD paid for the Swarm job. To try again, start a new analysis.", { r, s: sw })}</p>
        <button className="btn small primary" disabled={busy} onClick={onRefund}>{t("Get {r} IMD back", { r })}</button></div>}
      {v.phase === "late" && <div className="note err" role="alert"><p>{t("Report delivered after the deadline: marked late, not a pre-event prediction. {r} IMD is refundable.", { r })}</p>
        <button className="btn small primary" disabled={busy} onClick={onRefund}>{t("Get {r} IMD back", { r })}</button></div>}
      {v.phase === "refund-available" && <div className="note err" role="alert"><p>{ver === "expired" ? t("We couldn't verify the report within 6 hours. You can get {r} IMD back now.", { r }) : t("No report by the deadline. You can get {r} IMD back now.", { r })}</p><button className="btn small primary" disabled={busy} onClick={onRefund}>{t("Get {r} IMD back", { r })}</button></div>}
      {v.phase === "refunded" && <p className="note" role="status">{t("Refunded: {r} IMD returned to your wallet.", { r })}</p>}
      {o && paid && <p className="fine">{t("Order {id}", { id: short(o.orderId) })} · {t("Swarm task {id}", { id: short(o.requestId) })}</p>}
    </section>
  );
}

export function EscrowCheckout({ onClose }: { onClose: () => void }) {
  const t = useT();
  const escrow = ESCROW as Address;
  const rawSlip = useSlip();
  const slip = liveSlip(rawSlip);
  const [revised, setRevised] = useState<number | null>(null);
  const { address, chainId, balance, client, openSheet, switchChain, refresh } = useWallet();
  const question = useQuestion();
  const job = jobBody(slip, question, getFeedback(), getLang());
  const [bad, setBad] = useState<string[] | null>(null);
  const [q, setQ] = useState<Awaited<ReturnType<typeof sdk.quote>> | null>(null);
  const [found, setFound] = useState<Awaited<ReturnType<typeof sdk.findOrder>> | null>(null);
  // V10: the legacy (four-transfer) Intake requests of this payer for the same selection. undefined = not answered yet.
  const [legacy, setLegacy] = useState<Duplicate | null | "error" | undefined>(undefined);
  const [legacyErr, setLegacyErr] = useState<string | null>(null);
  // Block of the order's Swarm request: the public report route needs it. Found through the same bounded payer lookup as My Research.
  const [reqAt, setReqAt] = useState<{ requestId: Hash; block: bigint } | null>(null);
  const [busy, setBusy] = useState<"approve" | "pay" | "refund" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [adult, setAdult] = useState(false);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const box = useRef<HTMLDivElement>(null);
  useDialog(box);

  useEffect(() => { sdk.verifyEscrow(publicClient, escrow).then(setBad).catch((e) => setBad([errText(e)])); }, [escrow]);
  const load = async () => {
    if (!address) return;
    const legacyRead = findOnchainDuplicate(address, job.slipId, job.legacyId).then((d) => { setLegacy(d); setLegacyErr(null); return d; }, (e) => { setLegacy("error"); setLegacyErr(errText(e)); return "error" as const; });
    const [qq, f] = await Promise.all([sdk.quote(publicClient, escrow, address, Math.min(Math.max(slip.length, 1), sdk.MAX_EVENTS)), sdk.findOrder(publicClient, escrow, address, job.slipId), legacyRead]);
    setQ(qq); setFound(f); setNow(Math.floor(Date.now() / 1000));
    const l = f.latest;
    if (l && l.status !== "None" && reqAt?.requestId !== l.requestId) {
      const b = await sdk.requestBlockOf(publicClient, escrow, l, ESCROW_FROM_BLOCK).catch(() => null);
      if (b !== null) setReqAt({ requestId: l.requestId, block: b });
    }
  };
  useEffect(() => { setLegacy(undefined); load().catch((e) => setMsg(errText(e))); }, [address, job.slipId, slip.length]); // eslint-disable-line
  // Poll while the Swarm is working and while a delivered report awaits its verification outcome, so progress, the
  // report and the final state appear without a reload.
  const ph = sdk.phaseOf(found?.latest ?? null, now);
  const poll = sdk.keepPolling(found?.latest ?? null, now);
  useEffect(() => {
    if (!poll) return;
    const id = setInterval(() => load().catch(() => {}), 20_000);
    return () => clearInterval(id);
  }, [poll]); // eslint-disable-line
  // V10: rechecked at the charge boundary (approval and payment), never only from the last render.
  const legacyGuard = async () => {
    if (!address) throw new Error(t("Connect a wallet to pay"));
    const d = await findOnchainDuplicate(address, job.slipId, job.legacyId).catch((e) => { setLegacy("error"); throw new Error(t("Earlier payments could not be checked, so nothing was charged. {e}", { e: t(errText(e)) })); });
    setLegacy(d);
    const f = await sdk.findOrder(publicClient, escrow, address, job.slipId);
    setFound(f);
    if (sdk.escrowPayGate(f, d) !== "ok") throw new Error(t("This selection was already paid from this wallet. It was not charged again."));
    return f;
  };
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [busy, onClose]);

  const act = async (kind: NonNullable<typeof busy>, fn: () => Promise<unknown>) => {
    setBusy(kind); setMsg(null);
    try { await fn(); } catch (e) { setMsg(errText(e)); } finally { setBusy(null); refresh(); await load().catch(() => {}); }
  };
  const o = found?.latest ?? null;
  const verified = bad !== null && bad.length === 0;
  const gate = sdk.escrowPayGate(found, legacy === "error" ? "error" : legacy);
  const legacyDup = legacy && legacy !== "error" && gate === "legacy-paid" ? legacy : null;
  const cap = useCapacity();
  const swarmOpen = capacityOpen(cap);
  const canPay = PAID_RESEARCH_OPEN && swarmOpen && verified && gate === "ok" && !!q?.priceFits && !!q?.enoughImd && adult && slip.length > 0 && slip.length <= sdk.MAX_EVENTS;
  const view: View = {
    phase: ph, order: o, now, paidBefore: !!o && o.status !== "None" && o.status !== "Refunded" && busy !== "pay",
    reportHref: o && reqAt?.requestId === o.requestId ? reportHrefOf(o.requestId, reqAt.block) : undefined,
    refundInHours: o && ph === "researching" ? Math.ceil(sdk.refundOpensIn(o, now) / 3600) : undefined,
  };
  return (
    <div className="sheet-bg" onClick={() => !busy && onClose()}>
      <div ref={box} tabIndex={-1} className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="esc-h" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2 id="esc-h">{!PAID_RESEARCH_OPEN ? t("Checkout preview") : t(slip.length === 1 ? "Pay {p} IMD for 1 event" : "Pay {p} IMD for {n} events", { n: slip.length, p: priceText(slip.length) })}</h2><button className="x" aria-label={t("Close")} onClick={onClose} disabled={!!busy}>×</button></div>
        {!PAID_RESEARCH_OPEN && <p className="note err" role="alert">{t("Paid research is paused while we verify report delivery and recovery.")} {t("Nothing can be charged. Your selection stays saved in this browser.")}</p>}
        {PAID_RESEARCH_OPEN && !swarmOpen && <p className="note err" role="status">{cap ? t("The Swarm queue is full or the delivery service is not ready, so new paid orders are paused. Nothing was charged. Try again in a few minutes.") : t("Checking Swarm capacity…")}</p>}
        {bad && bad.length > 0 && <p className="note err" role="alert">{t("The payment contract did not verify, so payment is closed: {e}", { e: bad.join("; ") })}</p>}
        <section aria-labelledby="esc-sel"><h3 id="esc-sel">{t("Selected events")}</h3>
          <ul className="sel-list">{slip.map((g) => <li key={g.key}>{g.label}</li>)}</ul></section>
        <dl className="facts">
          <div><dt>{t(slip.length === 1 ? "Complete analysis of 1 event" : "Complete analysis of {n} events", { n: slip.length })}</dt><dd className="num">{priceText(slip.length)} IMD</dd></div>
          <div><dt>{t("Ethereum gas, estimated, paid to the network")}</dt><dd className="num">{q ? `${Number(formatEther(q.gasWei)).toFixed(5)} ETH` : "…"}</dd></div>
          {address && <div><dt>{t("Your IMD balance")}</dt><dd className="num">{fmt(q?.balance ?? balance, 18, 3)} IMD</dd></div>}
        </dl>
        <TierTable n={slip.length} compact />
        {address && !found && <p className="note" role="status">{t("Checking your order on Ethereum…")}</p>}
        {o && o.status !== "None" && o.status !== "Refunded" ? <EscrowStatus v={view} busy={!!busy} onOpen={onClose}
          onRefund={() => client && act("refund", () => sdk.refund(publicClient, client, escrow, o.orderId))} />
          : !address ? <button className="btn primary block" onClick={() => openSheet(true)}>{t("Connect a wallet to pay")}</button>
          : chainId !== CHAIN_ID ? <button className="btn primary block" onClick={switchChain}>{t("Switch to Ethereum")}</button>
          : <>
            {o?.status === "Refunded" && <EscrowStatus v={{ ...view, paidBefore: false }} busy={!!busy} onRefund={() => {}} />}
            {gate === "checking" && <p className="note" role="status">{t("Checking your order on Ethereum…")}</p>}
            {gate === "lookup-failed" && <p className="note err" role="alert">{t("Earlier payments could not be checked, so nothing was charged. {e}", { e: t(legacyErr ?? "") })} <button className="btn small ghost" onClick={() => { setLegacy(undefined); load().catch((e) => setMsg(errText(e))); }}>{t("Retry")}</button></p>}
            {legacyDup && <p className="note" role="status">{t("This selection was already paid from this wallet. It was not charged again.")} {legacyDup.block !== undefined && <a className="btn small primary" href={reportHrefOf(legacyDup.requestId, legacyDup.block)} onClick={onClose}>{t("Open the report")}</a>} <a href="#/mine" onClick={onClose}>{t("My Research")}</a></p>}
            {q && !q.enoughImd && <p className="note err">{t("You need {x} IMD.", { x: formatEther(q.shortBy) })} <a className="btn small primary" href="#/swap" onClick={onClose}>{t("Buy IMD")}</a></p>}
            <label className="check"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> {t("I am of legal age where I live and understand the report is analysis, not a guarantee.")}</label>
            {q?.needsApproval
              ? <button className="btn primary block" disabled={!canPay || !!busy} onClick={() => client && act("approve", async () => { await legacyGuard(); await sdk.approveExact(publicClient, client, escrow, q.price); })}>{t(busy === "approve" ? "Waiting for your wallet…" : "Allow exactly {p} IMD for this payment", { p: imd(q.price) })}</button>
              : <button className="btn primary block" disabled={!canPay || !!busy} onClick={() => client && found && act("pay", async () => {
                // V10: no second charge for a selection already paid through either payment engine (fresh lookups).
                const fresh = await legacyGuard();
                // V8.1: eligibility, schedule and odds are rechecked HERE, at the charge boundary, not from the last render.
                // Swarm capacity is rechecked at the charge boundary too: a busy or unready Swarm charges nothing.
                if (!capacityOpen(await refreshCapacity())) throw new Error(t("The Swarm queue is full or the delivery service is not ready, so new paid orders are paused. Nothing was charged. Try again in a few minutes."));
                const chk = await recheckForPayment(rawSlip);
                if (chk.status === "unavailable") throw new Error(t("Could not confirm the schedule for {x}. Nothing was charged. Review your selection and try again.", { x: chk.unavailable.join(", ") || "ESPN" }));
                if (chk.changed || !chk.eligible.length) { setRevised(chk.excluded.length + chk.moved.length); return; }
                const deliverBy = deliverByFor(chk.eligible);
                if (!deliverBy) throw new Error(t("This event is past its research deadline for a selection of this size."));
                // V9: the tier is recomputed for the rechecked selection; a size change that moves the tier stops here
                // so the customer confirms the new price (and approval) before anything is charged.
                if (priceFor(chk.eligible.length) !== q?.price) { setRevised(chk.eligible.length); return; }
                const body = jobBody(chk.eligible, question, getFeedback(), getLang());
                const p = await sdk.pay(publicClient, client, escrow, { clientOrderId: fresh.nextClientOrderId, events: chk.eligible.length, deliverBy, body: body.body, expectedPrice: q.price });
                setReqAt({ requestId: p.requestId, block: p.block }); })}>{t(busy === "pay" ? "Waiting for your wallet…" : "Pay {p} IMD and start the Swarm", { p: priceText(slip.length) })}</button>}
          </>}
        {revised !== null && <p className="note err" role="alert">{t("Your selection changed while checkout was open (start times, prices or research deadlines). Review the revised selection above, then confirm again.")}</p>}
        {msg && <p className="note err" role="alert">{t(msg)}</p>}
        <PayTerms n={slip.length} due={(() => { const d = deliverByFor(slip); return d ? timeFmt(new Date(d * 1000).toISOString()) : "—"; })()} />
        <p className="fine">{slip.length > 0 && t("Estimated delivery about {m} min after payment", { m: leadFor(slip.length, getLatency()).estimatedDeliveryMin })} <a href={etherscan("address", escrow ?? "")} target="_blank" rel="noreferrer">{short(escrow ?? "0x0000000000")}</a></p>
      </div>
    </div>
  );
}

const badgeClass = (ph: sdk.Phase) => (ph === "report-ready" || ph === "complete" ? "s1" : ph === "researching" ? "s2" : ph === "failed" || ph === "late" || ph === "refund-available" ? "s3" : "s4");

/**
 * The deployed refund reserve's answer for one refunded order, read live: whether the 0.5 IMD Swarm share can be
 * returned, when, or why not. `topUp` is permissionless and pays only the order's payer; it is simulated first.
 */
export function ReserveLine({ orderId }: { orderId: Hash }) {
  const t = useT();
  const { client, refresh } = useWallet();
  const [st, setSt] = useState<Awaited<ReturnType<typeof reserveStatus>> | "error" | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => { let live = true; reserveStatus(publicClient, RESERVE, orderId).then((x) => live && setSt(x), () => live && setSt("error")); return () => { live = false; }; }, [orderId, n]);
  if (!st) return <p className="fine reserve-line" role="status">{t("Checking your order on Ethereum…")}</p>;
  if (st === "error") return <p className="fine reserve-line">{t("{x} is unavailable.", { x: t("Refund reserve") })} <button className="btn small ghost" onClick={() => setN((x) => x + 1)}>{t("Retry")}</button></p>;
  const text = st.why === "eligible" ? (st.covered ? "Refund reserve: the 0.5 IMD Swarm share can be returned to the paying wallet now." : "Refund reserve: eligible, but the reserve holds less than 0.5 IMD right now. Try again after it is funded.")
    : st.why === "already-topped-up" ? "Refund reserve: the 0.5 IMD Swarm share was returned."
    : st.why === "grace-pending" ? "Refund reserve: the 0.5 IMD Swarm share can be returned one day after this order's last possible delivery time."
    : "Refund reserve: the 0.5 IMD Swarm share is not returned for this outcome.";
  const go = async () => {
    if (!client) return;
    setBusy(true); setMsg(null);
    try { await topUp(publicClient, client, RESERVE, orderId); } catch (e) { setMsg(errText(e)); } finally { setBusy(false); refresh(); setN((x) => x + 1); }
  };
  return (
    <div className="reserve-line">
      <p className="fine" role="status">{t(text)}</p>
      {st.why === "eligible" && st.covered && <button className="btn small ghost" disabled={busy || !client} onClick={go}>{t("Return the 0.5 IMD Swarm share")}</button>}
      {msg && <p className="note err" role="alert">{t(msg)}</p>}
    </div>
  );
}

/** One escrow order on My Research: status, the report link for its request, and the refund control. */
export function EscrowOrderRow({ c, now, busy, onRefund }: { c: sdk.CustomerOrder; now: number; busy: boolean; onRefund: () => void }) {
  const t = useT();
  const o = c.order;
  const { r } = orderAmounts(o);
  const ph = sdk.phaseOf(o, now);
  const label = t(ph === "report-ready" || ph === "complete" ? "Report delivered" : ph === "researching" ? "Researching" : ph === "failed" || ph === "late" || ph === "refund-available" ? "Refund available" : ph === "refunded" ? "Refunded" : "Not paid");
  const canRefund = ph === "failed" || ph === "late" || ph === "refund-available";
  return (
    <li className="hist-row card wrap-row">
      <a className="hist-main" href={reportHrefOf(o.requestId, c.requestBlock)}><span>{t(o.events === 1 ? "1 event" : "{n} events", { n: o.events })} · {t("Order {id}", { id: short(o.orderId) })}</span><span className="fine">{t("Swarm task {id}", { id: short(o.requestId) })}</span></a>
      <span className="row-actions">
        <span className={`badge ${badgeClass(ph)}`}>{label}</span>
        {canRefund && <button className="btn small primary" disabled={busy} onClick={onRefund}>{t("Get {r} IMD back", { r })}</button>}
      </span>
      {ph === "refunded" && <ReserveLine orderId={o.orderId} />}
    </li>
  );
}

/**
 * The wallet's escrow orders, read from the escrow's events in bounded windows: shown and refunded without the original
 * selection. A failed read keeps the orders already shown; Retry continues after the last block read.
 */
export function useEscrowOrders(address?: Address | null) {
  const [st, setSt] = useState<{ data?: sdk.CustomerOrder[]; err?: string; loading: boolean }>({ loading: false });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!ESCROW || !address) { setSt({ loading: false, data: [] }); return; }
    let live = true;
    setSt((s) => ({ ...s, loading: true }));
    sdk.ordersByPayer(publicClient, ESCROW, address, ESCROW_FROM_BLOCK).then((data) => live && setSt({ data, loading: false })).catch((e) => live && setSt((s) => ({ data: s.data && s.data.length ? s.data : undefined, err: errText(e), loading: false })));
    return () => { live = false; };
  }, [address, n]);
  return { ...st, reload: () => setN((x) => x + 1) };
}

export function EscrowOrders({ data: list, err, loading, reload }: ReturnType<typeof useEscrowOrders>) {
  const t = useT();
  const { client, refresh } = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const now = Math.floor(Date.now() / 1000);
  if (!ESCROW) return null;
  const act = async (id: Hash, fn: () => Promise<unknown>) => {
    setBusy(id); setMsg(null);
    try { await fn(); } catch (e) { setMsg(errText(e)); } finally { setBusy(null); refresh(); reload(); }
  };
  const escrow = ESCROW;
  return (
    <section className="stack" aria-labelledby="eo-h"><h2 id="eo-h">{t("Payment contract orders")}</h2>
      <p className="muted">{t("Orders this wallet paid through the IMD PICKS payment contract, read from its events on Ethereum. Refunds and reports stay available here after a selection expires or this browser is cleared.")}</p>
      {loading && !list && <p className="muted" role="status">{t("Checking your order on Ethereum…")}</p>}
      {err && <p className="note err" role="alert">{t("{x} is unavailable.", { x: t("Payment contract orders") })} {err} <button className="btn small ghost" onClick={reload}>{t("Retry")}</button></p>}
      {list && list.length === 0 && <p className="muted">{t("No payment contract orders from this wallet yet.")}</p>}
      <ul className="history">{list?.map((c) => <EscrowOrderRow key={c.order.orderId} c={c} now={now} busy={busy === c.order.orderId}
        onRefund={() => client && act(c.order.orderId, () => sdk.refund(publicClient, client, escrow, c.order.orderId))} />)}</ul>
      {msg && <p className="note err" role="alert">{t(msg)}</p>}
    </section>
  );
}

/**
 * What a customer can still do about one failed Swarm request of an escrow order, read from the order itself, so the
 * public report page and My Research always agree: the refund while the escrow holds it, the refund already made, or,
 * for any other state (a request that is not the order's current one), a pointer to My Research.
 */
export function EscrowAttemptStatus({ requestId }: { requestId: Hash }) {
  const t = useT();
  const [st, setSt] = useState<{ o: sdk.EscrowOrder | null } | { err: true } | null>(null);
  useEffect(() => {
    if (!ESCROW) return;
    let live = true;
    sdk.orderOfRequest(publicClient, ESCROW, requestId).then((o) => live && setSt({ o })).catch(() => live && setSt({ err: true }));
    return () => { live = false; };
  }, [requestId]);
  if (!st) return <span role="status">{t("Checking your order on Ethereum…")}</span>;
  const o = "o" in st ? st.o : null;
  const current = !!o && o.requestId.toLowerCase() === requestId.toLowerCase();
  const ph = o ? sdk.phaseOf(o) : null;
  return <span>{t(current && (ph === "failed" || ph === "late" || ph === "refund-available") ? "This order was paid through the IMD PICKS payment contract. Everything except the 0.5 IMD Swarm share is refundable to the paying wallet. Open My Research with that wallet to claim it."
    : current && ph === "refunded" ? "This order was refunded: everything except the 0.5 IMD Swarm share went back to the paying wallet." : "This attempt ended. Open My Research for the current order status.")}</span>;
}

/** The deployed contracts and their on-chain verification (developer dashboard, English, internal). */
export function DeploymentCard() {
  const [chk, setChk] = useState<{ escrow: string[]; reserve: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    setChk(null); setErr(null);
    Promise.all([sdk.verifyEscrow(publicClient, DEPLOYMENT.escrow), verifyReserve(publicClient, DEPLOYMENT.reserve, DEPLOYMENT.escrow)])
      .then(([escrow, reserve]) => setChk({ escrow, reserve }), (e) => setErr(errText(e)));
  }, [n]);
  const line = (bad?: string[]) => (!bad ? "checking…" : bad.length ? `REFUSED: ${bad.join("; ")}` : "every constant matches");
  return (
    <section className="card stack" aria-labelledby="dep-h">
      <h2 id="dep-h">Deployed contracts · Ethereum Mainnet</h2>
      <dl className="facts">
        <div><dt>ImdPicksEscrow</dt><dd><a href={etherscan("address", DEPLOYMENT.escrow)} target="_blank" rel="noreferrer">{short(DEPLOYMENT.escrow)}</a></dd></div>
        <div><dt>ImdPicksRefundReserve</dt><dd><a href={etherscan("address", DEPLOYMENT.reserve)} target="_blank" rel="noreferrer">{short(DEPLOYMENT.reserve)}</a></dd></div>
        <div><dt>Verifier (immutable constructor argument)</dt><dd><a href={etherscan("address", DEPLOYMENT.verifier)} target="_blank" rel="noreferrer">{short(DEPLOYMENT.verifier)}</a></dd></div>
        <div><dt>Deployment block</dt><dd className="num">{DEPLOYMENT.block.toString()}</dd></div>
        <div><dt>Deployment transaction (project factory, both contracts)</dt><dd><a href={etherscan("tx", DEPLOYMENT.tx)} target="_blank" rel="noreferrer">{short(DEPLOYMENT.tx)}</a></dd></div>
        <div><dt>Escrow check (live)</dt><dd>{err ?? line(chk?.escrow)}</dd></div>
        <div><dt>Reserve check (live)</dt><dd>{err ?? line(chk?.reserve)}</dd></div>
        <div><dt>Customer payments</dt><dd>{PAID_RESEARCH_OPEN ? "open" : "closed (PAID_RESEARCH_OPEN = false)"}</dd></div>
      </dl>
      <p className="fine">Bytecode, constructor arguments and deployment block were checked against the source in contracts/src by contracts/verify-deployment.sh. <button className="btn small ghost" onClick={() => setN((x) => x + 1)}>Check again</button></p>
    </section>
  );
}

/** Internal developer accounting for the escrow and the reserve (shown on #/admin after the operator signature). English, internal. */
export function EscrowLedger() {
  const [d, setD] = useState<{ acc: Awaited<ReturnType<typeof sdk.accounting>>; res: Awaited<ReturnType<typeof reserveTotals>>; events: sdk.EscrowEvent[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!ESCROW) return;
    const e = ESCROW;
    setErr(null);
    (async () => {
      // One snapshot: every counter and the balance are read at the same block, which the result shows.
      const head = await publicClient.getBlockNumber();
      const [acc, res, events] = await Promise.all([sdk.accounting(publicClient, e, head), reserveTotals(publicClient, RESERVE, head), sdk.escrowEvents(publicClient, e, ESCROW_FROM_BLOCK, head)]);
      setD({ acc, res, events });
    })().catch((x) => setErr(errText(x)));
  }, [n]);
  const imd = (v: bigint) => Number(formatEther(v)).toLocaleString(undefined, { maximumFractionDigits: 3 });
  if (!ESCROW) return null;
  return (
    <section className="card stack">
      <h2>Payment engine (escrow) · {short(ESCROW)}</h2>
      {err && <p className="note err" role="alert">Could not read the escrow: {err} <button className="btn small ghost" onClick={() => setN((x) => x + 1)}>Retry</button></p>}
      {!d && !err && <p className="muted" role="status">Reading the escrow on Ethereum…</p>}
      {d && <>
        <p className={`note ${d.acc.reconciles ? "ok" : "err"}`}>{d.acc.reconciles ? "Reconciles exactly: paid = Swarm + burned + wallet 1 + wallet 2 + refunds + escrowed, and the balance covers the escrow." : "Does not reconcile. Investigate before anything else."} Snapshot at block {d.acc.block.toString()}. <button className="btn small ghost" onClick={() => setN((x) => x + 1)}>Read a fresh snapshot</button></p>
        <dl className="facts">
          {([["Paid by customers", d.acc.totalPaid], ["Swarm research funded", d.acc.totalSwarmFunded], ["Burned", d.acc.totalBurned], ["Wallet 1 rewards", d.acc.totalWallet1], ["Wallet 2 rewards", d.acc.totalWallet2], ["Refunded to customers", d.acc.totalRefunded], ["Held in escrow now", d.acc.totalEscrowed], ["Contract IMD balance", d.acc.balance]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{imd(v)} IMD</dd></div>)}
        </dl>
        <h3>Refund reserve · {short(RESERVE)}</h3>
        <dl className="facts">
          {([["Funded (lifetime)", d.res.funded], ["Returned as Swarm-share top-ups", d.res.toppedUp], ["Available now", d.res.available]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{imd(v)} IMD</dd></div>)}
          <div><dt>Orders topped up</dt><dd className="num">{d.res.orders.toString()}</dd></div>
          <div><dt>Top-ups the balance covers</dt><dd className="num">{d.res.coverage.toString()}</dd></div>
        </dl>
        {d.res.available === 0n && <p className="note err">The reserve is unfunded: refunds return the escrowed part only (price minus 0.5 IMD) until someone funds it.</p>}
        <h3>Transaction history (since deployment block {ESCROW_FROM_BLOCK.toString()})</h3>
        {d.events.length === 0 && <p className="muted">No escrow events yet.</p>}
        <ul className="history">{d.events.slice().reverse().map((e) => <li key={`${e.tx}:${e.logIndex}`} className="hist-row card"><span className="hist-main"><span>{e.name.replace(/^Order/, "")} · {e.orderId ? short(e.orderId) : `request ${short(String(e.args.requestId) as Hash)}`}</span><span className="fine">block {e.block.toString()}</span></span><a href={etherscan("tx", e.tx)} target="_blank" rel="noreferrer">Etherscan</a></li>)}</ul>
      </>}
    </section>
  );
}

/**
 * V8.1/V9 paused preview of the escrow checkout, shown while no payment contract is deployed: the same single tier-priced payment,
 * deadline, escrow refund and reserve disclosures a customer will see, with nothing payable.
 */
export function EscrowPreview({ onClose }: { onClose: () => void }) {
  const t = useT();
  const slip = liveSlip(useSlip());
  const box = useRef<HTMLDivElement>(null);
  useDialog(box);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const by = deliverByFor(slip);
  const due = by ? timeFmt(new Date(by * 1000).toISOString()) : "—";
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div ref={box} tabIndex={-1} className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="esc-pv" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2 id="esc-pv">{t("Checkout preview")}</h2><button className="x" aria-label={t("Close")} onClick={onClose}>×</button></div>
        <p className="note err" role="alert">{t("Paid research is paused while we verify report delivery and recovery.")} {t("Nothing can be charged. Your selection stays saved in this browser.")}</p>
        <section aria-labelledby="esc-pv-sel"><h3 id="esc-pv-sel">{t("Selected events")}</h3>
          <ul className="sel-list">{slip.map((g) => <li key={g.key}>{g.label} · <span className="fine">{timeFmt(g.start)}</span></li>)}</ul></section>
        <dl className="facts">
          <div><dt>{t(slip.length === 1 ? "Complete analysis of 1 event" : "Complete analysis of {n} events", { n: slip.length })}</dt><dd className="num">{priceText(slip.length)} IMD</dd></div>
          <div><dt>{t("Ethereum gas, estimated, paid to the network")}</dt><dd>{t("shown by your wallet")}</dd></div>
          <div><dt>{t("Report due by")}</dt><dd className="num">{due}</dd></div>
          {slip.length > 0 && <div><dt>{t("Estimated delivery about {m} min after payment", { m: leadFor(slip.length, getLatency()).estimatedDeliveryMin })}</dt><dd /></div>}
        </dl>
        <TierTable n={slip.length} compact />
        <p>{t("One payment of {p} IMD plus Ethereum gas, to the IMD PICKS payment contract, after an exact {p} IMD approval if needed.", { p: priceText(slip.length) })}</p>
        <PayTerms n={slip.length} due={due} />
        <button className="btn primary block" disabled>{t("Pay {p} IMD and start the Swarm", { p: priceText(slip.length) })}</button>
      </div>
    </div>
  );
}
