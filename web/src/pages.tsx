import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { backtestLine, runBacktest, type Backtest, type Snapshot } from "./backtest";
import { formatUnits, verifyMessage, type Address, type Hash, type Hex } from "viem";
import { BURN, DEPLOYMENT, DEVELOPER, ESCROW, ESCROW_FROM_BLOCK, IMD, INTAKE, OPERATORS, PAID_RESEARCH_OPEN, TOKENS, WALLET_2, confirmedWei, legsFor, erc20Abi, errText, etherscan, publicClient, short } from "./config";
import { dateFmt, deleteSaved, loadSaved, pct, stampFmt, useSaved, useSlip, timeFmt } from "./games";
import { anySent, fullyPaid, hasOpenHash, okField, ordersOf, reconcileOrder, saveOrder, txField, type Order } from "./orders";
import { Bars, Calibration, Compare, Line } from "./charts";
import { Markdown } from "./markdown";
import { toV2, type Event as EventV2, type Market as MarketV2 } from "./predict";
import { STATUS, rescan, analysisById, attachEvents, bestOf, blockTime, evOf, eventsOf, fetchReport, normGame, parlay, retryMissing, scanAnalyses, scanLegs, setFeedback, settle, winnerMarket, type NormMarket, type Analysis, type Fetched, type LegTx, type ReportGame, type Settlement } from "./swarm";
import { fmt, useAnnounced, useWallet } from "./wallet";
import { tr, useLang, useT } from "./i18n";
import { enableNotifications, markSeen, notifyOnce, notifyState } from "./prefs";
import { useSchedule, tooSoon } from "./games";
import { useRef } from "react";
import { setQuestion } from "./prefs";
import { DeploymentCard, EscrowAttemptStatus, EscrowLedger, EscrowOrders, useEscrowOrders } from "./escrow";
import { netPaid } from "./engine/sdk";
import * as sdk from "./engine/sdk";
import { validateBundle } from "./engine/report";
import { PRICE_TIERS, escrowRefundOf, imd as imdText, splitOf } from "./engine/pricing";
/** V10 admin chart: each tier's exact distribution, from the same integer split the contract uses. */
const DISTRIBUTION = PRICE_TIERS.map((t) => { const s = splitOf(t.price), n = (x: bigint) => Number(imdText(x)); return { label: `${t.min}–${t.max} events · ${imdText(t.price)} IMD`, swarm: n(s.swarm), burn: n(s.burn), w: n(s.wallet1) }; });
import { TierTable } from "./tiers";
/** V8.1: the escrow order behind a public report (by request id), so its on-chain deadline and Late outcome are shown. */
function useEscrowOrderOf(requestId: string) {
  const [data, setData] = useState<sdk.EscrowOrder | null>(null);
  useEffect(() => { if (ESCROW && /^0x[0-9a-fA-F]{64}$/.test(requestId)) sdk.orderOfRequest(publicClient, ESCROW, requestId as Hash).then(setData, () => setData(null)); }, [requestId]);
  return { data };
}

const useAsync = <T,>(fn: () => Promise<T>, deps: unknown[]) => {
  const [v, setV] = useState<{ data?: T; err?: string; loading: boolean }>({ loading: true });
  const [n, setN] = useState(0);
  useEffect(() => { let live = true; setV((p) => ({ data: p.data, loading: true })); fn().then((data) => live && setV({ data, loading: false })).catch((e) => live && setV({ err: String(e?.shortMessage ?? e?.message ?? e), loading: false })); return () => { live = false; }; }, [...deps, n]); // eslint-disable-line
  return { ...v, retry: () => setN((x) => x + 1) };
};
/** A chain read that failed: says so, offers Retry, and never stands in a zero. */
export const ReadFailed = ({ what, err, retry, inline }: { what: string; err: string; retry: () => void; inline?: boolean }) => {
  const t = useT();
  const again = () => { rescan(); resetRecord(); retry(); };
  // Inside an existing card (Home) the error is plain text, not a second filled surface, and no raw request details.
  if (inline) return <div className="load-fail" role="alert"><p className="err-text">{t("{x} is unavailable.", { x: what })}</p><button className="btn small ghost" onClick={again} aria-label={t("Retry {x}", { x: what })}>{t("Retry")}</button></div>;
  return <div className="note err" role="alert"><p>{t("{x} could not be read from Ethereum, so totals are shown as unknown, not zero.", { x: what })} {err}</p><button className="btn small ghost retry" onClick={again}>{t("Retry")}</button></div>;
};
const imd = (v: bigint) => Number(formatUnits(v, 18)).toLocaleString(undefined, { maximumFractionDigits: 2 });
const Tx = ({ h, label }: { h?: string; label?: string }) => { const t = useT(); return h ? <a href={etherscan("tx", h)} target="_blank" rel="noreferrer">{label ?? short(h)}</a> : <span className="muted">{t("not sent")}</span>; };
export const shareHash = (a: { requestId: string; block: bigint }) => `#/r/${a.requestId}/${a.block}`;

/* ================= Swarm Research ================= */
export function ResearchIndex() {
  const { address } = useWallet();
  const mine = address ? ordersOf(address) : [];
  const t = useT();
  const all = useAsync(scanAnalyses, []);
  return (
    <>
      <h1 className="page-h">{t("Swarm Research")}</h1>
      <p className="muted lede-s">{t("Every analysis paid through the IdentityMD Intake since it was deployed, read from public Ethereum logs. Open one to follow its progress and results.")}</p>
      {mine.length > 0 && <section className="stack"><h2>{t("Yours in this browser")}</h2><OrderList list={mine} /></section>}
      <section className="stack">
        <h2>{t("All IMD PICKS analyses")}</h2>
        {all.loading && <p className="muted" role="status">{t("Reading the Intake's logs on Ethereum…")}</p>}
        {all.err && <ReadFailed what={t("The analysis archive")} err={all.err} retry={all.retry} />}
        {all.data && !all.err && all.data.length === 0 && <div className="card empty"><p>{t("No paid analyses yet. The first one will appear here as soon as its payment confirms.")}</p><a className="btn primary" href="#/sports">{t("Select events")}</a></div>}
        <ul className="history">{all.data?.map((a) => <AnalysisRow key={a.requestId} a={a} />)}</ul>
      </section>
    </>
  );
}
function AnalysisRow({ a }: { a: Analysis }) {
  const t = useT();
  const st = a.outcome ? (a.outcome.status === 0 ? ["s1", "Report delivered"] : ["s3", STATUS[a.outcome.status] ?? "Ended"]) : ["s2", "Researching"];
  return (
    <li className="hist-row card">
      <a className="hist-main" href={shareHash(a)}><span>{t(a.games === 1 ? "1 event · block {b}" : "{n} events · block {b}", { n: a.games, b: a.block.toString() })}</span><span className="fine">{t("Paid by {x}", { x: short(a.payer) })} · {eventsOf(a.body).slice(0, 3).map((e) => e.label).join(" · ")}</span></a>
      <span className={`badge ${st[0]}`}>{t(st[1])}</span>
    </li>
  );
}
function OrderList({ list }: { list: Order[] }) {
  const t = useT();
  return (
    <ul className="history">{list.map((o) => (
      <li key={o.slipId} className="hist-row card">
        <a className="hist-main" href={`#/research/${o.slipId}`}><span>{t(o.games.length === 1 ? "1 event" : "{n} events", { n: o.games.length })} · {stampFmt(o.createdAt)}</span><span className="fine">{o.games.map((g) => g.label).join(" · ")}</span></a>
        <span className={`badge ${fullyPaid(o) ? "s1" : "s4"}`}>{t(fullyPaid(o) ? "Paid 1 IMD" : anySent(o) ? "Payment unfinished" : "Not paid")}</span>
      </li>))}
    </ul>
  );
}

/** A paid selection from this browser: resolves to the public on-chain view once the Swarm request exists. */
export function MyResearch({ slipId }: { slipId: string }) {
  const t = useT();
  const { address, openSheet } = useWallet();
  const o = address ? ordersOf(address).find((x) => x.slipId === slipId) : undefined;
  const block = useAsync(async () => (o?.requestTx ? (await publicClient.getTransactionReceipt({ hash: o.requestTx })).blockNumber : null), [o?.requestTx]);
  if (!address) return <div className="card empty"><p>{t("Connect the wallet that paid for this analysis to open it.")}</p><button className="btn primary" onClick={() => openSheet(true)}>{t("Connect wallet")}</button></div>;
  if (!o) return <p className="muted pad">{t("This analysis is not saved in this browser for {a}. Find it under Swarm Research.", { a: short(address) })}</p>;
  if (o.requestId && o.requestOk !== false && block.data) return <ResearchView requestId={o.requestId} block={block.data} order={o} />;
  return (
    <section className="stack">
      <h1 className="page-h">{t("Your analysis")}</h1>
      <Receipt o={o} />
      {block.loading && o.requestTx && <p className="muted" role="status">{t("Reading the Swarm request on Ethereum…")}</p>}
    </section>
  );
}

/**
 * The transactions of one order with customer-facing labels and each one's own confirmation flag, from the order's
 * versioned legs: four payments under split version 2, three under version 1. The approval has no confirmation flag.
 */
export function paymentRows(o: Order, brief = false): [string, string | undefined, boolean | null][] {
  const legs = legsFor(o), n = legs.length + 1;
  const rows: [string, string | undefined, boolean | null][] = [[brief ? "Approval" : "Approval for the Swarm job", o.approveTx, null], [n === 4 ? (brief ? "Payment 1 of 4" : "Payment 1 of 4, opens the Swarm job") : (brief ? "Payment 1 of 3" : "Payment 1 of 3, opens the Swarm job"), o.requestTx, !!o.requestOk]];
  const names = n === 4 ? ["Payment 2 of 4", "Payment 3 of 4", "Payment 4 of 4"] : ["Payment 2 of 3", "Payment 3 of 3"];
  legs.forEach((l, i) => rows.push([names[i], o[txField(l.step)], !!o[okField(l.step)]]));
  return rows;
}
function Receipt({ o }: { o: Order }) {
  const t = useT();
  const legs = paymentRows(o);
  return (
    <div className="card">
      <h2>{t("Payment receipt")}</h2>
      <ul className="ledger">{legs.map(([l, tx, ok]) => <li key={l}><span>{t(l)}</span><span>{tx && ok === false && <span className="fine">{t("unconfirmed")} · </span>}<Tx h={tx} /></span></li>)}</ul>
      <p className="fine">{t("Total 1 IMD plus gas. Started {d} from {a}. Selection id {s}: the same selection is never charged twice from this wallet. Keep this page's link as your receipt; every transfer is public on Etherscan.", { d: stampFmt(o.createdAt), a: short(o.payer), s: short(o.slipId) })}</p>
    </div>
  );
}

/** The public research page for one analysis, shareable by link. */
export function ResearchView({ requestId, block, order }: { requestId: Hash; block: bigint; order?: Order }) {
  const t = useT();
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 60_000); return () => clearInterval(t); }, []);
  const a = useAsync(() => analysisById(requestId, block), [requestId, block, tick]);
  const paidAt = useAsync(() => blockTime(block), [block]);
  const doneAt = useAsync(async () => (a.data?.outcome ? blockTime(a.data.outcome.block) : null), [a.data?.outcome?.block]);
  const escrowOrder = useEscrowOrderOf(requestId);
  const rep0 = useAsync(async () => (a.data?.outcome?.status === 0 && a.data.outcome.uri ? fetchReport(a.data.outcome.uri, a.data.outcome.resultHash, requestId) : null), [a.data?.outcome?.uri]);
  // Files a verified manifest lists that did not download: retried on their own (button, and each minute's poll), reusing
  // the verified manifest and every file already verified. A retry is a download, never a new payment.
  const [fixed, setFixed] = useState<Fetched | null>(null);
  const [retrying, setRetrying] = useState(false);
  const repData = fixed ?? rep0.data;
  const rep = { ...rep0, data: repData };
  const retryFiles = () => {
    if (!repData?.missing?.length || retrying) return;
    setRetrying(true);
    retryMissing(repData).then(setFixed).finally(() => setRetrying(false));
  };
  useEffect(() => { if (tick > 0 && repData?.missing?.length) retryFiles(); }, [tick]); // eslint-disable-line
  // A report that could not be downloaded at all is tried again each minute too (original sources, then the archive).
  useEffect(() => { if (tick > 0 && rep0.err && !rep0.loading) rep0.retry(); }, [tick]); // eslint-disable-line
  const [copied, setCopied] = useState(false);
  const sawPending = useRef(false);
  useEffect(() => {
    if (!a.data) return;
    if (!a.data.outcome) sawPending.current = true;
    else if (sawPending.current) notifyOnce(requestId, tr("IMD PICKS report ready"), tr(a.data.outcome.status === 0 ? "Your Swarm report was delivered." : STATUS[a.data.outcome.status]));
    else markSeen(requestId);
  }, [a.data, requestId]);
  if (a.loading && !a.data) return <p className="muted pad" role="status">{t("Reading this analysis from Ethereum…")}</p>;
  if (a.err) return <ReadFailed what={t("Request {x}", { x: short(requestId) })} err={a.err} retry={a.retry} />;
  if (!a.data) return <p className="note err">{t("Request {x} is not in block {b}.", { x: short(requestId), b: block.toString() })}</p>;
  const x = a.data;
  const events = eventsOf(x.body);
  const eo = escrowOrder.data;
  const late = !!eo && (eo.status === "Late" || !/^0x0{64}$/.test(eo.lateResultHash));
  // V9.1: the late refund is the archived order's escrowed half (0.5 / 0.75 / 1 IMD by tier); a legacy flat-price order
  // (no stored price) escrowed 0.5 IMD. A refunded order says it WAS refunded, matching the order ledger.
  const lateRefund = imdText(escrowRefundOf(eo?.price ?? 0n));
  const lateLabel = eo?.status === "Refunded" ? "Report delivered after the deadline: marked late, not a pre-event prediction. {r} IMD was refunded." : "Report delivered after the deadline: marked late, not a pre-event prediction. {r} IMD is refundable.";
  const steps: { label: string; vars?: Record<string, string>; done: boolean; at?: number; tx?: Hash }[] = [
    { label: "Paid on Ethereum", done: true, at: paidAt.data, tx: x.tx },
    { label: "Swarm researching", done: !!x.outcome, at: undefined, tx: undefined },
    { label: x.outcome && x.outcome.status !== 0 ? STATUS[x.outcome.status] : late ? lateLabel : "Report delivered", vars: late && !(x.outcome && x.outcome.status !== 0) ? { r: lateRefund } : undefined, done: !!x.outcome, at: doneAt.data ?? undefined, tx: x.outcome?.tx },
    ...(rep.data?.manifest ? [
      { label: "Delivery manifest verified", done: rep.data.hashOk === true, at: undefined, tx: undefined },
      { label: "Report files verified", done: !rep.data.missing?.length, at: undefined, tx: undefined },
    ] : [{ label: "Report matches its on-chain hash", done: rep.data?.jsonOk === true || (rep.data?.hashOk === true && !rep.data.json), at: undefined, tx: undefined }]),
  ];
  const share = () => { navigator.clipboard?.writeText(location.href.replace(/#.*$/, "") + shareHash(x)).then(() => setCopied(true)).catch(() => setCopied(false)); };
  return (
    <section className="research stack" aria-labelledby="rs-h">
      <div className="rc-head"><h1 id="rs-h" className="page-h">{t((x.games || events.length) === 1 ? "Analysis of 1 event" : "Analysis of {n} events", { n: x.games || events.length })}</h1>
        <button className="btn ghost small" onClick={share}>{t(copied ? "Link copied" : "Copy share link")}</button></div>
      <ol className="stages progress">{steps.map((s) => (
        <li key={s.label} className={`stage${s.done ? " done" : ""}`}><span className="pip" aria-hidden="true" /><span>{t(s.label, s.vars)}{s.done ? "" : ` (${t("waiting")})`}{s.at ? ` · ${stampFmt(s.at)}` : ""}{s.tx && <> · <Tx h={s.tx} label="tx" /></>}</span></li>
      ))}</ol>
      {!x.outcome && <Waiting paidAt={paidAt.data} />}
      {x.outcome && x.outcome.status !== 0 && (ESCROW && x.payer.toLowerCase() === ESCROW.toLowerCase() ? (
        <div className="card callout"><h2>{t("The Swarm did not deliver")}</h2>
          <p>{t(STATUS[x.outcome.status])}. <EscrowAttemptStatus requestId={requestId} /> <a href="#/mine">{t("My Research")}</a></p></div>
      ) : (
        <div className="card callout"><h2>{t("The Swarm did not deliver")}</h2>
          <p>{t(STATUS[x.outcome.status])}. {t("The rest of the payment is only sent after the Swarm request succeeds, so a request that reverts costs nothing more. Once a job is open, its share has already gone to the Swarm and burned IMD cannot return, so this site cannot refund automatically. The receipts on this page prove what was paid; keep the link and see Payment terms under How It Works.")}</p></div>
      ))}
      {order && <Receipt o={order} />}
      {rep.loading && x.outcome?.status === 0 && <p className="muted" role="status">{t("Downloading the Swarm report…")}</p>}
      {rep.err && <p className="note err">{t("The report at {u} could not be downloaded: {e}", { u: x.outcome?.uri ?? "", e: rep.err })}</p>}
      {rep.err && <button className="btn ghost small" onClick={rep.retry}>{t("Retry the download (no new payment)")}</button>}
      {!!rep.data?.missing?.length && <div className="note err" role="alert">
        <p>{t("The delivery manifest verified, but these report files are not downloaded yet: {x}. Files that verified are shown below.", { x: rep.data.missing.join(", ") })}</p>
        <button className="btn ghost small" onClick={retryFiles} disabled={retrying}>{t(retrying ? "Downloading the Swarm report…" : "Retry the download (no new payment)")}</button></div>}
      {rep.data && <ReportView f={rep.data} events={events} title={t((x.games || events.length) === 1 ? "Analysis of 1 event" : "Analysis of {n} events", { n: x.games || events.length })} requestId={requestId} onchain={x.outcome} reportLang={reportLangOf(x.body)} deliveredAtMs={typeof doneAt.data === "number" ? doneAt.data : undefined} timeErr={!!doneAt.err} retryTime={doneAt.retry} />}
      <FollowUp events={events} />
      <details className="card"><summary>{t("Events sent to the Swarm")}</summary>
        <ul className="slip-list">{events.map((e) => <li key={e.label + e.start} className="slip-game"><span><span className="league">{e.league}</span><span className="block">{e.label}</span><span className="fine">{timeFmt(e.start)}</span></span></li>)}</ul>
      </details>
      <p className="fine">{t("Research, not advice. No result is guaranteed. 18+ only.")}</p>
    </section>
  );
}

/** Honest progress while the Swarm works: elapsed time from the payment block, and what to do if it runs long. */
function Waiting({ paidAt }: { paidAt?: number }) {
  const t = useT();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(i); }, []);
  const h = paidAt ? (now - paidAt) / 3600_000 : 0;
  const el = paidAt ? (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${h.toFixed(1)} h`) : "…";
  return (
    <div className={`note${h > 48 ? " err" : ""}`} role="status">
      <p>{t("Researching for {x}. The Swarm writes its answer on Ethereum when the work ends; this page checks every minute, and you can close it and come back with the share link or from My Research.", { x: el })}</p>
      {h > 6 && h <= 48 && <p>{t("This is taking longer than usual. Nothing is lost: the payment and the job are on Ethereum and the report will appear here when it is written.")}</p>}
      {h > 48 && <p>{t("The Swarm has not answered in 48 hours, which is overdue. Your receipts are on this page. The job stays open on the IdentityMD Intake and can still complete; if it ends without a result this page will say so. Contact IdentityMD with the request id above; a refund cannot be automatic because part of the payment is burned.")}</p>}
    </div>
  );
}

/** A follow-up is a new analysis: the same events (if still open) with the customer's question in the brief. */
function FollowUp({ events }: { events: ReturnType<typeof eventsOf> }) {
  const t = useT();
  const { data } = useSchedule();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const live = (data?.events ?? []).filter((g) => events.some((e) => e.espnId && e.espnId === g.espnId) && !tooSoon(g));
  return (
    <div className="card stack">
      <div className="sec-head"><h2>{t("Ask the Swarm a follow-up")}</h2><button className="btn ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? "Close" : "Ask a question")}</button></div>
      {open && <>
        <p className="muted">{t("A follow-up is a new analysis of these events with your question in the brief:")} <strong>{t("1 IMD for 1–4 events, 1.5 IMD for 5–9, 2 IMD for 10–14, plus gas.")}</strong>{t(", charged only when you confirm checkout. Events past their research deadline are removed before you pay.")}</p>
        <label className="q-field"><span className="fine strong">{t("Your question")}</span><textarea rows={3} maxLength={280} value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <p className="fine">{data ? t(events.length === 1 ? "{l} of 1 event still open for research." : "{l} of {n} events still open for research.", { l: live.length, n: events.length }) : t("Loading schedules…")}</p>
        <button className="btn primary" disabled={!q.trim() || live.length === 0} onClick={() => { loadSaved({ id: "follow-up", name: "Follow-up", savedAt: Date.now(), games: live }); setQuestion(q); location.hash = "#/picks"; }}>{t("Load events with my question")}</button>
      </>}
    </div>
  );
}

const download = (name: string, data: BlobPart, type: string) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
/** A 1200×630 PNG prediction card drawn from the verified report, for sharing. */
async function shareCard(title: string, rows: { label: string; pick: string }[], requestId: string) {
  await document.fonts?.ready;
  const c = document.createElement("canvas"); c.width = 1200; c.height = 630;
  const x = c.getContext("2d")!;
  x.fillStyle = "#080E19"; x.fillRect(0, 0, 1200, 630);
  x.fillStyle = "#111C2C"; x.beginPath(); x.roundRect(48, 120, 1104, 400, 24); x.fill();
  x.fillStyle = "#FFFFFF"; x.font = "600 40px 'Space Grotesk', sans-serif"; x.fillText("IMD", 64, 84);
  x.fillStyle = "#40E5AC"; x.fillText("PICKS", 64 + x.measureText("IMD ").width, 84);
  x.fillStyle = "#A9B6CA"; x.font = "400 26px Inter, sans-serif"; x.fillText(title, 1136 - x.measureText(title).width, 80);
  rows.slice(0, 6).forEach((r, i) => {
    const y = 180 + i * 58;
    x.fillStyle = "#FFFFFF"; x.font = "600 26px Inter, sans-serif";
    const l = r.label.length > 44 ? r.label.slice(0, 43) + "…" : r.label; x.fillText(l, 80, y);
    x.fillStyle = "#40E5AC"; x.font = "600 26px Inter, sans-serif"; x.fillText(r.pick, 1120 - x.measureText(r.pick).width, y);
  });
  if (rows.length > 6) { x.fillStyle = "#A9B6CA"; x.font = "400 22px Inter, sans-serif"; x.fillText(tr("+{n} more in the report", { n: rows.length - 6 }), 80, 500); }
  x.fillStyle = "#A9B6CA"; x.font = "400 22px Inter, sans-serif";
  x.fillText(tr("Beyond the Odds. Verified on Ethereum · request {x}…", { x: requestId.slice(0, 10) }), 48, 580);
  x.fillText(tr("Research, not betting advice. 18+."), 48, 610);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  if (blob) download(`imd-picks-${requestId.slice(2, 10)}.png`, blob, "image/png");
}

const verifyNote = (f: Fetched) => {
  if (f.hashOk === false) return "Warning: the report does not match its on-chain hash. Its predictions are not verified and are left out of the Track Record.";
  if (f.hashOk === null) return "The Swarm wrote no hash for this report, so it could not be verified. Its predictions are left out of the Track Record.";
  if (f.artifacts) {
    if (f.jsonOk) return "Verified: the delivery manifest matches the hash the Swarm wrote on Ethereum, and the predictions below match the hash that manifest declares for their file.";
    if (f.textOk) return "Verified: the delivery manifest matches the hash the Swarm wrote on Ethereum, and the report below matches the SHA-256 that manifest declares for it.";
    return "The delivery manifest matches its on-chain hash, but none of the files it lists could be downloaded and verified. Nothing unverified is shown as the report.";
  }
  if (f.jsonOk) return f.jsonSource === "embedded" ? "Verified: the predictions below are inside the report whose bytes match the hash the Swarm wrote on Ethereum." : "Verified: the predictions below are the exact bytes that match the hash the Swarm wrote on Ethereum.";
  if (f.jsonSource === "sibling") return "The report text matches its on-chain hash, but the predictions below come from a separate report.json that the hash does not cover. They are unverified and left out of the Track Record.";
  return "Verified: the report's bytes match the hash the Swarm wrote on Ethereum.";
};

/** The language a paid brief asked the report in ("Report language: Japanese (ja)"); English for every earlier brief. */
export const reportLangOf = (body: string) => /Report language: [^(\n]+\(([a-zA-Z-]+)\)/.exec(body)?.[1] ?? "en";
export function ReportView({ f, events, title, requestId, onchain, reportLang = "en", deliveredAtMs, timeErr, retryTime }: { f: Fetched; events: ReturnType<typeof eventsOf>; title: string; requestId: string; onchain?: { resultHash: string; uri: string }; reportLang?: string; deliveredAtMs?: number; timeErr?: boolean; retryTime?: () => void }) {
  const t = useT();
  const lang = useLang();
  // The report prose is shown as delivered. When it is not in the reader's language, say so and mark its language.
  const foreign = reportLang !== lang && !(reportLang === "en" && lang === "en-NG");
  const games = attachEvents((f.json?.games ?? []).map(normGame), events);
  const all = games.map((g, i) => ({ i, g })).filter(({ g }) => g.verdict !== "no-pick" && g.verdict !== "insufficient-evidence" && g.pick && g.probability !== undefined).map(({ i, g }) => ({
    i, p: g.probability!, event: g.espnId ?? g.label ?? "", league: g.league ?? "", day: (g.start ?? "").slice(0, 10), market: g.pick?.market, selection: g.pick?.selection, side: g.pick?.side, g,
  }));
  const [off, setOff] = useState<number[]>([]);
  const legs = all.filter((l) => !off.includes(l.i));
  const pr = legs.length > 1 ? parlay(legs) : null;
  const weak = legs.filter((l) => l.p < 0.55 || (l.g.edge !== undefined && l.g.edge < 0)).map((l) => l.g.label);
  // Schema 2: every outcome of every market, recomputed and checked. The original predictions are kept inside it verbatim.
  const v2 = useMemo(() => toV2(f.json?.v2 ?? f.json ?? { games: [] }, { origin: f.json?.v2 ? "swarm-v2" : f.json?.recoveredFrom ? "recovered-summary-table" : "swarm-json", requestId, resultHash: onchain?.resultHash, uri: onchain?.uri ?? f.url, url: f.url, verified: f.jsonOk, events, originalText: f.json?.recoveredFrom && f.text ? f.text : undefined }), [f, events, requestId, onchain]);
  const errs = v2.validation.filter((x) => x.level === "error"), warns = v2.validation.filter((x) => x.level === "warning");
  const sm = v2.summary;
  // V8.1: v3 bundles are validated against the confirmed (on-chain) delivery time when it is known.
  // V9.1: timing is validated only against a finite confirmed (on-chain) delivery time. While the block time is loading
  // (or its read failed) the report, recovery and downloads stay rendered and the v3 reports are shown unvalidated.
  const confirmedMs = typeof deliveredAtMs === "number" && Number.isFinite(deliveredAtMs) ? deliveredAtMs : undefined;
  const v3 = useMemo((): { errors: string[]; reports: unknown[]; pending?: boolean } => {
    if (!f.json?.v3) return { errors: [], reports: [] };
    if (confirmedMs === undefined) return { errors: [], reports: f.json.v3.reports ?? [], pending: true };
    try { return validateBundle(f.json.v3, confirmedMs); } catch (e) { return { errors: [String((e as Error).message ?? e)], reports: f.json.v3.reports ?? [] }; }
  }, [f, confirmedMs]);
  // V8.1 localized report view: built from the verified structured predictions in the reader's language. Names,
  // prices, probabilities, source links and source times are copied unchanged; only labels, dates and verdicts localize.
  const localRows = games.map((g, i) => ({ label: g.label ?? "", start: g.start ? timeFmt(g.start) : "—", winner: (g as { likelyWinner?: string }).likelyWinner ?? "—",
    p: g.probability !== undefined ? pct(g.probability) : "—", verdict: g.verdict === "insufficient-evidence" ? t("Insufficient evidence") : g.pick && g.verdict !== "no-pick" ? `${t("Pick")}: ${g.pick.market ?? ""} · ${g.pick.selection ?? ""}` : t("No pick"),
    odds: v2.events[i]?.markets?.flatMap((m) => m.outcomes.filter((o) => o.odds?.decimal).map((o) => `${o.label} ${o.odds!.decimal}${o.odds!.sportsbook ? ` (${o.odds!.sportsbook}${o.odds!.observedAt ? `, ${o.odds!.observedAt}` : ""})` : ""}`)).join("; ") || "—",
    sources: (v2.events[i]?.sources ?? []).map((x) => `${x.url}${x.accessedAt ? ` (${x.accessedAt})` : ""}`) }));
  const localMd = [`# ${title}`, "", t("Generated from the verified structured predictions in your language. Names, prices, probabilities, source links and times are unchanged; the original report below is the verified text."), "",
    ...localRows.flatMap((r) => [`## ${r.label}`, `- ${t("Starts")}: ${r.start}`, `- ${t("Likely winner")}: ${r.winner} (${r.p})`, `- ${t("Verdict")}: ${r.verdict}`, `- ${t("Odds")}: ${r.odds}`, ...(r.sources.length ? [`- ${t("Sources")}: ${r.sources.join(", ")}`] : []), ""])].join("\n");
  const cardRows = games.map((g) => ({ label: g.label ?? "", pick: g.verdict === "insufficient-evidence" ? t("Insufficient evidence") : g.pick && g.verdict !== "no-pick" ? `${g.pick.selection ?? ""} ${pct(g.probability)}` : t("No pick") }));
  return (
    <>
      <div className="card">
        <h2>{t("Swarm report")}</h2>
        <p className={f.json && !f.jsonOk ? "note err" : "fine"}>{t(verifyNote(f))} <a href={f.url} target="_blank" rel="noreferrer">{t("Open the original")}</a>{f.siblingUrl && <> · <a href={f.siblingUrl} target="_blank" rel="noreferrer">report.json</a></>}</p>
        {f.json && !v2.agents.reported && <p className="fine">{t("Agent participation is not stated in this report.")}</p>}
        {f.json?.agents?.count !== undefined && <p>{t("The Swarm reports {n} agents took part", { n: f.json.agents.count })}{f.json.agents.roles?.length ? `: ${f.json.agents.roles.join(", ")}` : ""}.</p>}
        {f.json?.generatedAt && <p className="fine">{t("Generated {d}", { d: stampFmt(f.json.generatedAt) })}</p>}
        <div className="row-actions wrap-row">
          {f.text && (f.hashOk === true || f.textOk) && <button className="btn ghost small" onClick={() => download(`imd-picks-${requestId.slice(2, 10)}.md`, f.text!, "text/markdown")}>{t("Download report")}</button>}
          {f.json && <button className="btn ghost small" onClick={() => download(`imd-picks-${requestId.slice(2, 10)}.json`, JSON.stringify(f.json, null, 2), "application/json")}>{t("Download predictions (JSON)")}</button>}
          {f.json?.v3 ? <button className="btn ghost small" onClick={() => download(`imd-picks-${requestId.slice(2, 10)}.v3.json`, JSON.stringify({ ...f.json!.v3, reports: v3.reports, validation: v3.pending ? "pending: delivery time on Ethereum not read yet" : v3.errors }, null, 2), "application/json")}>{t("Download structured report (schema 3)")}</button>
            : f.json && <button className="btn ghost small" onClick={() => download(`imd-picks-${requestId.slice(2, 10)}.v2.json`, JSON.stringify(v2, null, 2), "application/json")}>{t("Download structured report (schema 2)")}</button>}
          {foreign && games.length > 0 && <button className="btn ghost small" onClick={() => download(`imd-picks-${requestId.slice(2, 10)}.${lang}.md`, localMd, "text/markdown")}>{t("Download localized summary")}</button>}
          {f.jsonOk && games.length > 0 && <button className="btn ghost small" onClick={() => shareCard(title, cardRows, requestId)}>{t("Download share card")}</button>}
        </div>
        {v3.pending && (timeErr
          ? <p className="note err" role="alert">{t("Could not read the delivery time from Ethereum, so pre-event timing is not checked yet.")} {retryTime && <button className="btn ghost small" onClick={retryTime}>{t("Retry")}</button>}</p>
          : <p className="fine" role="status">{t("Reading the delivery time from Ethereum. Pre-event timing is checked once it is confirmed.")}</p>)}
        {f.json?.followUp && <div className="note"><p className="strong">{t("Answer to the follow-up question")}</p><p>{f.json.followUp}</p></div>}
        {(sm.highestProbability || sm.bestValue) && <dl className="facts">
          {sm.highestProbability && <div><dt>{t("Highest-probability call")}</dt><dd>{sm.highestProbability.label} · <span className="strong">{sm.highestProbability.selection}</span> · <span className="num">{pct(sm.highestProbability.probability)}</span></dd></div>}
          {sm.leastCertain && <div><dt>{t("Least certain call")}</dt><dd>{sm.leastCertain.label} · {sm.leastCertain.selection} · <span className="num">{pct(sm.leastCertain.probability)}</span></dd></div>}
          {sm.bestValue && <div><dt>{t("Best estimated value")}</dt><dd>{sm.bestValue.label} · {sm.bestValue.selection} · <span className="num">{sm.bestValue.ev >= 0 ? "+" : ""}{(sm.bestValue.ev * 100).toFixed(1)}%</span></dd></div>}
        </dl>}
        {f.json && <details className="checks"><summary>{t("Calculation checks: {e} errors, {w} warnings", { e: errs.length, w: warns.length })}</summary>
          <ul className="dots">{v2.validation.map((x, i) => <li key={i} className={x.level === "error" ? "bad-t" : ""}>{t(CHECKS[x.code] ?? x.code)} · <span className="fine">{x.where}</span></li>)}</ul></details>}
        {!!f.artifacts?.length && <ul className="ledger">{f.artifacts.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.name}</a><span className="fine">{x.ok === true ? t("hash verified") : x.ok === false ? t("hash does not match, not shown") : x.err ? t("not downloaded: {e}", { e: x.err }) : t("not checked")}{x.bytes ? ` · ${t("{n} bytes", { n: x.bytes.toLocaleString() })}` : ""}</span></li>)}</ul>}
      </div>
      {games.length > 0 && <ul className="pick-list">{games.map((g, i) => <PickCard key={i} g={g} e={v2.events[i]} sent={events.find((e) => e.espnId === g.espnId)} />)}</ul>}
      {all.length > 1 && (
        <div className="card">
          <h2>{t("Parlay of {n} picks", { n: legs.length })}</h2>
          <fieldset className="legs"><legend className="fine">{t("Remove a leg to recalculate")}</legend>{all.map((l) => (
            <label key={l.i} className="check"><input type="checkbox" checked={!off.includes(l.i)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== l.i) : [...off, l.i])} /> {l.g.label} · {l.g.pick?.selection} · {pct(l.p)}</label>
          ))}</fieldset>
          <dl className="facts">
            <div><dt>{t("If the legs were independent")}</dt><dd className="num">{!pr ? t("needs 2 legs") : pr.conflict ? t("not possible") : pct(pr.independent, 2)}</dd></div>
            <div><dt>{t("Correlation-adjusted")}</dt><dd className="num">{!pr ? t("needs 2 legs") : pr.conflict ? "0%" : pr.adjusted === null ? t("unavailable") : pct(pr.adjusted, 2)}</dd></div>
            {off.length === 0 && !pr?.conflict && f.json?.parlay?.probability !== undefined && <div><dt>{t("The Swarm's own estimate")}</dt><dd className="num">{pct(normGame({ probability: f.json.parlay.probability }).probability, 2)}</dd></div>}
          </dl>
          {f.json?.parlay?.correlationNote && <p className="fine">{t("The Swarm's correlation note")}: {f.json.parlay.correlationNote}</p>}
          {pr?.conflict && <p className="note err" role="alert">{t("These selections cannot both win. Remove one to recalculate.")}</p>}
          {pr?.unmodelled && <p className="note" role="status">{t("Two legs are on the same event and no verified joint model covers that combination, so the adjusted chance is unavailable. Remove one to recalculate.")}</p>}
          {weak.length > 0 && <p className="note err">{t("Weak selections (under 55% or negative edge): {x}. Consider leaving them out.", { x: weak.join(", ") })}</p>}
          <p className="fine">{t("Model: Gaussian copula, 40,000 fixed-seed draws, for picks on different events. Assumed correlation 0.1 within one league on the same day, 0 otherwise. Opposing winner picks on one event cannot both win; other same-event combinations are not priced.")}</p>
        </div>
      )}
      {foreign && games.length > 0 && <div className="card report-alt" lang={lang}><h2>{t("Localized summary")}</h2>
        <p className="fine">{t("Generated from the verified structured predictions in your language. Names, prices, probabilities, source links and times are unchanged; the original report below is the verified text.")}</p>
        <div className="table-scroll"><table><thead><tr><th scope="col">{t("Event")}</th><th scope="col">{t("Starts")}</th><th scope="col">{t("Likely winner")}</th><th scope="col">{t("Verdict")}</th><th scope="col">{t("Odds")}</th></tr></thead>
          <tbody>{localRows.map((r, i) => <tr key={i}><td>{r.label}</td><td className="num">{r.start}</td><td>{r.winner} <span className="num">{r.p}</span></td><td>{r.verdict}</td><td className="num">{r.odds}</td></tr>)}</tbody></table></div>
        {localRows.some((r) => r.sources.length) && <details><summary>{t("Sources")}</summary><ul className="dots">{[...new Set(localRows.flatMap((r) => r.sources))].map((u) => <li key={u} lang="en"><span className="fine">{u}</span></li>)}</ul></details>}
      </div>}
      {f.artifacts ? (f.textOk && f.text && <div className="card report-text"><h2>{t("Report")}</h2>{foreign && <OriginalNote l={reportLang} />}<div lang={reportLang}><Markdown text={f.text.slice(0, 200_000)} /></div></div>)
        : f.text && (!f.json || !f.jsonOk) && <div className="card report-text"><h2>{t("Report text")}</h2>{foreign && <OriginalNote l={reportLang} />}<div lang={reportLang}>{f.hashOk === true ? <Markdown text={f.text.slice(0, 200_000)} /> : <div className="pre">{f.text.slice(0, 60_000)}</div>}</div></div>}
    </>
  );
}

/** Labels a verified report shown in its delivered language, with the localized event cards above as the translation. */
function OriginalNote({ l }: { l: string }) {
  const t = useT();
  return <p className="note" role="note">{t(l === "en" ? "Original report in English, shown unchanged as verified on Ethereum. No translation was delivered with it; the event cards, probabilities, prices and verdicts above are shown in your language." : "Original report, shown unchanged in the language it was delivered in. The event cards, probabilities, prices and verdicts above are shown in your language.")}</p>;
}

function PickCard({ g, e, sent }: { g: ReturnType<typeof normGame>; e?: EventV2; sent?: { path?: string; start: string } }) {
  const t = useT();
  const s = useAsync(() => settle(g, sent?.path, sent?.start), [g.espnId]);
  const insufficient = g.verdict === "insufficient-evidence";
  const nopick = insufficient || g.verdict === "no-pick" || !g.pick;
  return (
    <li className="card pick">
      <div className="pick-head"><span><span className="league">{g.league}</span><span className="block strong">{g.label}</span></span>
        <span className={`badge ${nopick ? "s4" : "s1"}`}>{insufficient ? t("Insufficient evidence") : nopick ? t("No pick") : `${g.pick?.selection ?? ""}${g.pick?.market ? ` · ${g.pick.market}` : ""}`}</span></div>
      {!nopick && <Compare swarm={g.probability} book={g.bookmakerProbability} />}
      {e && e.markets.length > 0 ? <MarketTable e={e} /> : !!g.markets?.length && <Markets list={g.markets} />}
      <dl className="facts">
        {g.likelyWinner && <div><dt>{t("Most probable winner")}</dt><dd className="strong">{g.likelyWinner}{g.winnerProbability !== undefined ? ` · ${pct(g.winnerProbability)}` : ""}</dd></div>}
        {g.dataQuality !== undefined && <div><dt>{t("Data quality")}</dt><dd>{t(String(g.dataQuality))}</dd></div>}
        <div><dt>{t("Potential edge")}</dt><dd className="num">{g.edge !== undefined ? t("{x} pts", { x: (g.edge * 100).toFixed(1) }) : t("n/a")}</dd></div>
        <div><dt>{t("Confidence")}</dt><dd>{t(String(g.confidence ?? "n/a"))}</dd></div>
        <div><dt>{t("Uncertainty")}</dt><dd>{t(String(g.uncertainty ?? "n/a"))}</dd></div>
        <div><dt>{t("Upset risk")}</dt><dd>{t(String(g.upsetRisk ?? "n/a"))}</dd></div>
        <div><dt>{t("Result")}</dt><dd>{s.loading ? t("checking…") : t(RESULT[s.data?.result ?? "pending"])}{s.data?.final ? ` · ${s.data.final}` : ""}</dd></div>
      </dl>
      <div className="two">
        {!!g.supporting?.length && <div><h3>{t("For")}</h3><ul className="dots">{g.supporting.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
        {!!g.opposing?.length && <div><h3>{t("Against")}</h3><ul className="dots">{g.opposing.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      </div>
      {!!g.sources?.length && <details><summary>{t("{n} sources", { n: g.sources.length })}</summary><ul className="dots">{g.sources.map((src, i) => {
        const o = typeof src === "string" ? { url: src } : src;
        return <li key={i}>{o.url ? <a href={o.url} target="_blank" rel="noreferrer">{o.title ?? o.url}</a> : o.title}{o.accessedAt ? <span className="fine"> · {o.accessedAt}</span> : null}</li>;
      })}</ul></details>}
    </li>
  );
}
/** Every market the Swarm evaluated for one event: its probability against the bookmaker's, the value, and which is the most probable and which the best value. */
function Markets({ list }: { list: NormMarket[] }) {
  const t = useT();
  const { byP, byV } = bestOf(list);
  return (
    <div className="mkt-wrap" role="region" aria-label={t("Markets the Swarm evaluated")} tabIndex={0}>
      <table className="mkt">
        <caption className="sr">{t("Markets the Swarm evaluated")}</caption>
        <thead><tr><th scope="col">{t("Market")}</th><th scope="col">{t("Selection")}</th><th scope="col" className="num">{t("Swarm probability")}</th><th scope="col" className="num">{t("Bookmaker probability")}</th><th scope="col" className="num">{t("Value")}</th><th scope="col">{t("Confidence")}</th></tr></thead>
        <tbody>{list.map((m, i) => {
          const ev = evOf(m);
          return (
            <tr key={i} className={`${m === byP ? "best-p" : ""}${m === byV ? " best-v" : ""}`}>
              <td>{m.market ?? t("n/a")}{m.line !== undefined ? ` ${m.line}` : ""}</td>
              <td>{m.selection ?? t("n/a")}{m === byP && <span className="tag">{t("Highest probability")}</span>}{m === byV && ev !== undefined && ev > 0 && <span className="tag">{t("Best value")}</span>}{m.recommended && <span className="tag">{t("Recommended")}</span>}</td>
              <td className="num">{pct(m.probability, 1)}</td>
              <td className="num">{pct(m.bookmakerProbability, 1)}{m.odds !== undefined ? <span className="fine"> @ {m.odds}</span> : null}</td>
              <td className="num">{ev === undefined ? t("n/a") : `${ev >= 0 ? "+" : ""}${(ev * 100).toFixed(1)}%`}</td>
              <td>{t(String(m.confidence ?? "n/a"))}{m.uncertainty !== undefined ? <span className="fine"> · {t(String(m.uncertainty))}</span> : null}{m.dataQuality !== undefined ? <span className="fine"> · {t("Data quality")} {String(m.dataQuality)}</span> : null}</td>
            </tr>
          );
        })}</tbody>
      </table>
      <p className="fine">{t("Value is the expected return per unit at the recorded price. The highest probability and the best value are often different selections.")}</p>
    </div>
  );
}
/** Labels of the schema-2 calculation checks (predict.ts validate). */
const CHECKS: Record<string, string> = {
  "probability-range": "Probability outside 0–100%", "odds-range": "Price not above 1.00", interval: "Probability outside its own interval",
  "ev-mismatch": "Stated EV differs from the recomputed EV", "recommended-without-value": "Recommended without positive EV",
  "probability-sum": "Outcomes do not sum to 100%", "incomplete-market": "Incomplete market: no highest-probability label",
  "pick-without-market": "Pick not among the listed outcomes", "likely-winner": "Most probable winner contradicts the probabilities",
};
const evText = (x: number | null) => (x === null ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`);
/** Schema 2 market comparison: every outcome with its probability, price, break-even, no-vig, EV and edge, grouped by market. */
function MarketTable({ e }: { e: EventV2 }) {
  const t = useT();
  const incomplete = e.markets.some((m) => !m.complete);
  return (
    <div className="mkt-wrap" role="region" aria-label={t("Markets the Swarm evaluated")} tabIndex={0}>
      <table className="mkt">
        <caption className="sr">{t("Markets the Swarm evaluated")}</caption>
        <thead><tr><th scope="col">{t("Market")}</th><th scope="col">{t("Selection")}</th><th scope="col" className="num">{t("Swarm probability")}</th><th scope="col" className="num">{t("Price")}</th><th scope="col" className="num">{t("Break-even")}</th><th scope="col" className="num">{t("No-vig")}</th><th scope="col" className="num">{t("Value")}</th><th scope="col" className="num">{t("Edge")}</th></tr></thead>
        {e.markets.map((m: MarketV2) => (
          <tbody key={m.id}>{m.outcomes.map((o, i) => (
            <tr key={o.id} className={`${o.id === m.highestProbability ? "best-p" : ""}${o.id === m.bestValue ? " best-v" : ""}`}>
              {i === 0 && <th scope="rowgroup" rowSpan={m.outcomes.length} className="mkt-name">{m.label}{m.line !== null ? ` ${m.line}` : ""}<span className="fine block">{t(m.settlement.automatic ? "settles automatically" : "settled manually")}</span></th>}
              <td>{o.label}{o.line !== null && m.line === null ? ` ${o.line > 0 ? "+" : ""}${o.line}` : ""}
                {o.id === m.highestProbability && <span className="tag">{t("Highest probability")}</span>}
                {o.id === m.bestValue && <span className="tag">{t("Best value")}</span>}
                {o.recommended && <span className="tag">{t("Recommended")}</span>}</td>
              <td className="num">{o.probability === null ? "–" : pct(o.probability, 1)}{o.interval ? <span className="fine block">{pct(o.interval[0])}–{pct(o.interval[1])}</span> : null}</td>
              <td className="num">{o.odds.decimal === null ? "–" : o.odds.decimal.toFixed(2)}{o.odds.sportsbook ? <span className="fine block">{o.odds.sportsbook}</span> : null}</td>
              <td className="num">{o.breakEven === null ? "–" : pct(o.breakEven, 1)}</td>
              <td className="num">{o.noVig === null ? "–" : pct(o.noVig, 1)}</td>
              <td className="num">{evText(o.ev ?? o.statedEv)}</td>
              <td className="num">{o.edge === null ? "–" : t("{x} pts", { x: (o.edge * 100).toFixed(1) })}</td>
            </tr>
          ))}</tbody>
        ))}
      </table>
      {incomplete && <p className="fine">{t("Not every outcome of this market has a probability, so no highest-probability label is given.")}</p>}
      <p className="fine">{t("Value is the expected return per unit at the recorded price. Break-even is 1 ÷ price. No-vig removes the bookmaker margin and needs a price for every outcome. Edge is the Swarm probability minus no-vig, or minus break-even when not every outcome is priced. A dash means the report does not give it.")}</p>
    </div>
  );
}
const RESULT: Record<Settlement, string> = { won: "Won", lost: "Lost", void: "Void", pending: "Not settled yet", manual: "Needs manual settlement" };

/* ================= Track Record ================= */
type Settled = { g: ReportGame & { probability?: number; bookmakerProbability?: number; winnerProbability?: number; markets?: NormMarket[] }; result: Settlement; winner: Settlement | null; market: string; sport: string; before: boolean | null; requestId: Hash; block: bigint; at: number; start?: number; odds?: number };
type Unverified = { a: Analysis; why: string };
/**
 * Delivered reports, settled against ESPN. Only predictions whose structured bytes match the on-chain hash enter
 * the record. A prediction counts toward performance only when its report was recorded on Ethereum before the
 * start of the event as it was sent in the paid job body; later or unknown timing stays listed as ineligible.
 */
async function loadRecord() {
  const rows = (await scanAnalyses()).filter((a) => a.outcome?.status === 0 && a.outcome.uri);
  const out: Settled[] = [];
  const unverified: Unverified[] = [];
  const parlays: { requestId: Hash; legs: Settlement[]; eligible: boolean }[] = [];
  for (const a of rows) {
    const f = await fetchReport(a.outcome!.uri, a.outcome!.resultHash, a.requestId).catch((e) => ({ err: String((e as Error)?.message ?? e) }));
    if ("err" in f || !f.jsonOk) {
      unverified.push({ a, why: "err" in f ? `report could not be downloaded (${f.err})` : f.hashOk === false ? "report does not match its on-chain hash" : f.hashOk === null ? "no hash was written on-chain" : f.jsonSource === "sibling" ? "predictions are in a report.json the hash does not cover" : "no structured predictions in the hashed report" });
      continue;
    }
    const games = attachEvents((f.json?.games ?? []).map(normGame), eventsOf(a.body));
    const recordedAt = await blockTime(a.outcome!.block).catch(() => 0);
    const ev = eventsOf(a.body);
    const sent = (g: ReportGame) => ev.find((e) => (g.espnId && e.espnId === g.espnId) || (!e.espnId && e.label === g.label));
    const res = await Promise.all(games.map((g) => settle(g, sent(g)?.path, sent(g)?.start).catch(() => ({ result: "pending" as Settlement }))));
    // The most probable winner is scored on its own, apart from the value pick, so probability and value can be judged separately.
    const win = await Promise.all(games.map((g) => g.likelyWinner ? settle({ ...g, verdict: "pick", pick: { market: "moneyline", selection: g.likelyWinner, side: null } }, sent(g)?.path, sent(g)?.start).then((x) => x.result, () => "pending" as Settlement) : Promise.resolve(null)));
    // V8.1: an escrow order is pre-event only when the escrow did not mark it Late and its report landed by its own
    // on-chain deadline AND before the start; earlier orders (no escrow deadline) keep the start-time rule.
    const eo = ESCROW ? await sdk.orderOfRequest(publicClient, ESCROW, a.requestId).catch(() => null) : null;
    const escrowLate = !!eo && (eo.status === "Late" || !/^0x0{64}$/.test(eo.lateResultHash) || (eo.reportedAt > 0 && eo.reportedAt > eo.deliverBy));
    games.forEach((g, i) => {
      const start = Date.parse(sent(g)?.start ?? "");
      out.push({ g, result: res[i].result, winner: win[i], market: marketName(g.pick?.market), sport: g.league ?? "Other", before: escrowLate ? false : Number.isFinite(start) && recordedAt ? recordedAt < start : null, requestId: a.requestId, block: a.block, at: recordedAt, start: Number.isFinite(start) ? start : undefined, odds: priceOf(g) });
    });
    const idx = games.map((g, i) => i).filter((i) => games[i].pick && games[i].verdict !== "no-pick");
    if (idx.length > 1) parlays.push({ requestId: a.requestId, legs: idx.map((i) => res[i].result), eligible: idx.every((i) => out[out.length - games.length + i].before === true) });
  }
  return { analyses: rows.length, preds: out.sort((a, b) => a.at - b.at), parlays, unverified };
}

type Rec = Awaited<ReturnType<typeof loadRecord>> & { backtest: Backtest };
/** How long one Track Record read is shown before it is refreshed in the background. */
export const RECORD_TTL = 120_000;
let rec: { data?: Rec; err?: string; at: number; loading: boolean } = { at: 0, loading: false };
let recP: Promise<void> | null = null;
const recSubs = new Set<() => void>();
const recEmit = (v: typeof rec) => { rec = v; recSubs.forEach((f) => f()); };
/** The pre-start, settled value picks with a stated probability, as immutable snapshots for the backtest. */
export const snapshotsOf = (preds: Settled[]): Snapshot[] => preds.filter((p) => p.before === true && p.g.pick && p.g.verdict !== "no-pick" && p.g.probability !== undefined && p.start !== undefined).map((p) => ({
  id: `${p.requestId}:${p.g.espnId ?? p.g.label ?? ""}:${p.g.pick?.market ?? ""}:${p.g.pick?.selection ?? ""}`, recordedAt: p.at, start: p.start!, sport: p.sport, market: p.market,
  p: p.g.probability!, book: p.g.bookmakerProbability, odds: p.odds, confidence: p.g.confidence, dataQuality: p.g.dataQuality,
  result: p.result === "won" || p.result === "lost" ? p.result : undefined,
}));
/** Reads the Track Record again when it is older than RECORD_TTL (or always, when forced). The last values stay on screen meanwhile. */
export function refreshRecord(force = false) {
  if (recP || (!force && rec.data && Date.now() - rec.at < RECORD_TTL)) return;
  recEmit({ ...rec, loading: true, err: rec.data ? rec.err : undefined });
  recP = loadRecord().then((r) => {
    const backtest = runBacktest(snapshotsOf(r.preds));
    setFeedback([feedbackLine(r.preds), backtestLine(backtest)].filter(Boolean).join(" "));
    recEmit({ data: { ...r, backtest }, at: Date.now(), loading: false });
  }, (e) => recEmit({ data: rec.data, err: rec.data ? undefined : String(e?.shortMessage ?? e?.message ?? e), at: rec.data ? Date.now() : 0, loading: false }))
    .finally(() => { recP = null; });
}
/** Marks the shared read stale, so the next view or Retry reads Ethereum and ESPN again. */
export const resetRecord = () => { rec = { ...rec, at: 0 }; };
/** The Track Record shared by Home and the Track Record page, refreshed on a timer and when the tab regains focus. */
export function useRecord() {
  const v = useSyncExternalStore((f) => (recSubs.add(f), () => recSubs.delete(f)), () => rec);
  useEffect(() => {
    refreshRecord();
    const check = () => { if (document.visibilityState !== "hidden") refreshRecord(); };
    const i = setInterval(check, 30_000);
    addEventListener("focus", check); document.addEventListener("visibilitychange", check);
    return () => { clearInterval(i); removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, []);
  return { data: v.data, err: v.err, loading: v.loading, retry: () => refreshRecord(true) };
}
/** Decimal odds from a recorded price: decimal (2.10) or American (+150 / -120). Anything else is not a usable price. */
export const decimalOdds = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  if (!Number.isFinite(n)) return undefined;
  if (Math.abs(n) >= 100) return n > 0 ? 1 + n / 100 : 1 + 100 / -n;
  return n > 1 && n < 100 ? n : undefined;
};
/** The price recorded with a pick: on the pick itself, else on the evaluated market with the same selection. */
export function priceOf(g: Settled["g"]) {
  const own = decimalOdds((g.pick as { odds?: unknown } | null | undefined)?.odds);
  if (own) return own;
  const sel = (g.pick?.selection ?? "").trim().toLowerCase();
  const m = g.markets?.find((x) => (x.selection ?? "").trim().toLowerCase() === sel && (!g.pick?.market || marketName(x.market) === marketName(g.pick.market)));
  return decimalOdds(m?.odds);
}
/** Hypothetical return at 1 unit per price-verified settled pick: net profit, stake, ROI and the cumulative series. */
export function roiOf(settled: Settled[]) {
  const priced = settled.filter((p) => p.odds !== undefined);
  let s = 0;
  const series = priced.map((p) => (s += p.result === "won" ? p.odds! - 1 : -1));
  const stake = priced.length;
  return { priced: stake, settled: settled.length, net: s, stake, roi: stake ? s / stake : null, series };
}
/** One label per market family, so accuracy by market groups "ML", "moneyline" and "Match winner" together. */
export const marketName = (m?: string) => {
  const x = (m ?? "").toLowerCase();
  if (!x || winnerMarket(x)) return "Winner / moneyline";
  if (/total|over|under/.test(x)) return "Totals";
  if (/spread|handicap|puck line|run line/.test(x)) return "Spread / handicap";
  if (/method|round|ko|submission|decision/.test(x)) return "UFC method / round";
  if (/set|game/.test(x)) return "Tennis sets / games";
  if (/scorer|touchdown|player|prop/.test(x)) return "Player markets";
  return "Other";
};
/** Brier score (mean squared error of probability against the 0/1 result); lower is better, 0.25 is a coin flip at 50%. */
export const brier = (xs: { p: number; hit: boolean }[]) => (xs.length ? xs.reduce((s, x) => s + (x.p - (x.hit ? 1 : 0)) ** 2, 0) / xs.length : null);
/** Most-probable-winner calls recorded before the start and settled won or lost, with the Swarm's probability when given. */
export function winnerCalls(preds: Settled[]) {
  return preds.filter((p) => p.before === true && (p.winner === "won" || p.winner === "lost")).map((p) => ({ p: p.g.winnerProbability, hit: p.winner === "won", sport: p.sport }));
}
/** The line the next brief carries: only results recorded before their events and already settled. */
export function feedbackLine(preds: Settled[]) {
  const s = summarize(preds);
  const w = winnerCalls(preds);
  const b = brier(w.filter((x) => x.p !== undefined).map((x) => ({ p: x.p!, hit: x.hit })));
  if (!s.settled.length && !w.length) return "";
  const meanP = s.settled.filter((p) => p.g.probability !== undefined);
  return [`value picks ${s.won} won, ${s.lost} lost, ${s.voids} void or no pick`, meanP.length ? `mean stated probability ${pct(meanP.reduce((a, p) => a + p.g.probability!, 0) / meanP.length, 1)} vs hit rate ${pct(s.won / Math.max(1, s.settled.length), 1)}` : "",
    w.length ? `most-probable-winner calls ${w.filter((x) => x.hit).length}/${w.length}` : "", b !== null ? `Brier ${b.toFixed(3)}` : ""].filter(Boolean).join("; ") + ".";
}
/** The performance figures: only picks recorded on Ethereum before their event started, settled won or lost. */
export function summarize(preds: Settled[]) {
  const picks = preds.filter((p) => p.g.pick && p.g.verdict !== "no-pick");
  const eligible = picks.filter((p) => p.before === true);
  const late = picks.filter((p) => p.before !== true).length;
  const settled = eligible.filter((p) => p.result === "won" || p.result === "lost");
  const won = settled.filter((p) => p.result === "won").length;
  const voids = eligible.filter((p) => p.result === "void").length + preds.filter((p) => !p.g.pick || p.g.verdict === "no-pick").length;
  return { picks, eligible, late, settled, won, lost: settled.length - won, voids, accuracy: settled.length ? won / settled.length : null };
}

/** Home's Verified performance: the same eligible wins, losses and accuracy as the Track Record. */
export function HomePerformance() {
  const t = useT();
  const r = useRecord();
  const s = summarize(r.data?.preds ?? []);
  return (
    <div className="card">
      <div className="sec-head"><h2>{t("Verified performance")}</h2><a href="#/record">{t("Track Record")}</a></div>
      {r.loading && !r.data && <p className="muted" role="status">{t("Settling delivered reports against ESPN…")}</p>}
      {r.err && <ReadFailed inline what={t("Verified performance")} err={r.err} retry={r.retry} />}
      {r.data && (s.settled.length === 0 ? <p className="muted">{t("No verified results yet. A pick counts once its report is verified on Ethereum before the event starts and ESPN posts the final.")}</p> : (
        <dl className="facts">
          <div><dt>{t("Wins")}</dt><dd className="num">{s.won}</dd></div>
          <div><dt>{t("Losses")}</dt><dd className="num">{s.lost}</dd></div>
          <div><dt>{t("Single-pick accuracy")}</dt><dd className="num">{pct(s.accuracy!, 1)}</dd></div>
        </dl>
      ))}
      <p className="fine">{t("Losses are never hidden. Picks recorded after the start, or with unknown timing, are listed on the Track Record and left out.")}</p>
    </div>
  );
}

export function Record() {
  const t = useT();
  const r = useRecord();
  const preds = r.data?.preds ?? [];
  const { late, settled, won, voids } = summarize(preds);
  const bySport = useMemo(() => {
    const m = new Map<string, { w: number; n: number }>();
    settled.forEach((p) => { const v = m.get(p.sport) ?? { w: 0, n: 0 }; v.n++; if (p.result === "won") v.w++; m.set(p.sport, v); });
    return [...m].map(([label, v]) => ({ label, value: v.w / v.n, note: `${v.w}/${v.n} · ${pct(v.w / v.n)}` }));
  }, [settled]);
  const byMarket = useMemo(() => {
    const m = new Map<string, { w: number; n: number }>();
    settled.forEach((p) => { const v = m.get(p.market) ?? { w: 0, n: 0 }; v.n++; if (p.result === "won") v.w++; m.set(p.market, v); });
    return [...m].map(([label, v]) => ({ label: t(label), value: v.w / v.n, note: `${v.w}/${v.n} · ${pct(v.w / v.n)}` }));
  }, [settled, t]);
  const wc = winnerCalls(preds);
  const wcB = brier(wc.filter((x) => x.p !== undefined).map((x) => ({ p: x.p!, hit: x.hit })));
  const pickB = brier(settled.filter((p) => p.g.probability !== undefined).map((p) => ({ p: p.g.probability!, hit: p.result === "won" })));
  const roi = useMemo(() => roiOf(settled), [settled]);
  const calib = useMemo(() => {
    const b = new Map<number, { s: number; w: number; n: number }>();
    settled.filter((p) => p.g.probability !== undefined).forEach((p) => { const k = Math.min(9, Math.floor(p.g.probability! * 10)); const v = b.get(k) ?? { s: 0, w: 0, n: 0 }; v.s += p.g.probability!; v.n++; if (p.result === "won") v.w++; b.set(k, v); });
    return [...b.values()].map((v) => ({ p: v.s / v.n, hit: v.w / v.n, n: v.n }));
  }, [settled]);
  const par = (r.data?.parlays ?? []).filter((p) => p.eligible);
  const parSettled = par.filter((p) => p.legs.every((l) => l === "won" || l === "lost" || l === "void"));
  const parWon = parSettled.filter((p) => p.legs.every((l) => l !== "lost")).length;
  const v = (x: string) => (r.data ? x : r.err ? t("Unknown") : "…");
  return (
    <>
      <h1 className="page-h">{t("Track Record")}</h1>
      <p className="muted lede-s">{t("Every verified prediction the Swarm delivered for IMD PICKS since the Intake was deployed, settled automatically against ESPN final scores. Losses stay listed. Only picks recorded on Ethereum before their event started count toward performance; later ones are listed as ineligible.")}</p>
      {r.loading && !r.data && <p className="muted" role="status">{t("Reading reports from Ethereum and settling them against ESPN…")}</p>}
      {r.err && <ReadFailed what={t("The Track Record")} err={r.err} retry={r.retry} />}
      <div className="stats">
        <Stat k={t("Analyses delivered")} v={v(String(r.data?.analyses))} />
        <Stat k={t("Wins")} v={v(String(won))} />
        <Stat k={t("Losses")} v={v(String(settled.length - won))} />
        <Stat k={t("Voids and no-picks")} v={v(String(voids))} />
        <Stat k={t("Single-pick accuracy")} v={r.data ? (settled.length ? pct(won / settled.length, 1) : t("n/a")) : v("")} />
        <Stat k={t("Parlays won")} v={r.data ? (parSettled.length ? `${parWon}/${parSettled.length}` : t("n/a")) : v("")} />
        <Stat k={t("Hypothetical ROI, 1 unit per price-verified pick ({n} of {m} settled have a recorded price)", { n: roi.priced, m: roi.settled })} v={r.data ? (roi.roi !== null ? `${roi.roi >= 0 ? "+" : ""}${(roi.roi * 100).toFixed(1)}%` : t("n/a")) : v("")} />
        <Stat k={t("Hypothetical net profit, units")} v={r.data ? (roi.priced ? `${roi.net >= 0 ? "+" : ""}${roi.net.toFixed(2)} u / ${roi.stake} u` : t("n/a")) : v("")} />
        <Stat k={t("Ineligible: recorded after start or timing unknown")} v={v(String(late))} />
        <Stat k={t("Most-probable-winner accuracy")} v={r.data ? (wc.length ? `${wc.filter((x) => x.hit).length}/${wc.length} · ${pct(wc.filter((x) => x.hit).length / wc.length, 1)}` : t("n/a")) : v("")} />
        <Stat k={t("Brier score, value picks (lower is better)")} v={r.data ? (pickB !== null ? pickB.toFixed(3) : t("n/a")) : v("")} />
        <Stat k={t("Brier score, most-probable winners")} v={r.data ? (wcB !== null ? wcB.toFixed(3) : t("n/a")) : v("")} />
      </div>
      <div className="chart-grid">
        <div className="card"><h2>{t("Accuracy by sport")}</h2><Bars data={bySport} max={1} empty={t("No settled picks yet.")} label={t("Accuracy by sport")} /></div>
        <div className="card"><h2>{t("Accuracy by market")}</h2><Bars data={byMarket} max={1} empty={t("No settled picks yet.")} label={t("Accuracy by market")} /></div>
        <div className="card"><h2>{t("Probability calibration")}</h2><Calibration points={calib} empty={t("Calibration appears after the first settled picks.")} /></div>
        <div className="card"><h2>{t("Hypothetical net profit over time")}</h2><Line values={roi.series} empty={t("Needs at least two settled picks with a recorded price.")} label={t("Cumulative net profit, units")} />
          <p className="fine">{t("{n} of {m} settled picks have a usable recorded price.", { n: roi.priced, m: roi.settled })}</p></div>
      </div>
      {r.data && <BacktestCard b={r.data.backtest} />}
      <section className="stack">
        <h2>{t("Every prediction")}</h2>
        {r.data && preds.length === 0 && <p className="muted">{t("No verified reports delivered yet. Nothing is shown until the Swarm has actually delivered.")}</p>}
        <ul className="history">{preds.map((p, i) => (
          <li key={i} className="hist-row card">
            <a className="hist-main" href={shareHash(p)}><span>{p.g.label} · {p.g.pick?.selection ?? t("No pick")}</span><span className="fine">{p.sport} · {t(p.market)} · Swarm {pct(p.g.probability)} · {t("book")} {pct(p.g.bookmakerProbability)} · {t(p.before === null ? "timing unknown, not counted" : p.before ? "recorded before start" : "recorded after start, not counted")}</span></a>
            <span className={`badge ${p.result === "won" ? "s1" : p.result === "lost" ? "s3" : "s4"}`}>{t(RESULT[p.result])}</span>
          </li>))}
        </ul>
      </section>
      {!!r.data?.unverified.length && (
        <section className="stack">
          <h2>{t("Delivered but not verified")}</h2>
          <p className="muted">{t("These reports are listed with their receipts and left out of every number above.")}</p>
          <ul className="history">{r.data.unverified.map(({ a, why }) => (
            <li key={a.requestId} className="hist-row card">
              <a className="hist-main" href={shareHash(a)}><span>{t(a.games === 1 ? "1 event · block {b}" : "{n} events · block {b}", { n: a.games, b: a.block.toString() })}</span><span className="fine">{t(why)}</span></a>
              <Tx h={a.outcome?.tx} label={t("receipt")} />
            </li>))}
          </ul>
        </section>
      )}
    </>
  );
}
/** The frozen chronological evaluation: training period, holdout period, coverage and calibration by sport. */
function BacktestCard({ b }: { b: Backtest }) {
  const t = useT();
  const d = (x: number) => dateFmt(new Date(x).toISOString());
  return (
    <section className="card stack" aria-labelledby="bt-h">
      <h2 id="bt-h">{t("Out-of-sample backtest")}</h2>
      {!b.ok ? <p className="muted">{t(b.reason)}. {t("{s} settled snapshots stored in this browser; the first evaluation needs {a} earlier picks to fit on and {h} later picks to score.", { s: b.settled, a: b.need.train, h: b.need.holdout })}</p> : <>
        <dl className="facts">
          <div><dt>{t("Evaluation period (fit)")}</dt><dd>{d(b.frozen.trainFrom)} – {d(b.frozen.trainTo)} · {t("{n} picks", { n: b.frozen.trainN })}</dd></div>
          <div><dt>{t("Holdout period (scored)")}</dt><dd>{d(b.holdout.from)} – {d(b.holdout.to)} · {t("{n} picks", { n: b.holdout.n })}</dd></div>
          <div><dt>{t("Frozen cutoff")}</dt><dd>{stampFmt(b.frozen.cutoff)}</dd></div>
          <div><dt>{t("Coverage")}</dt><dd>{t("{u} of {s} settled snapshots used, {p} awaiting results", { u: b.coverage.used, s: b.coverage.settled, p: b.coverage.pending })}</dd></div>
          <div><dt>{t("Holdout Brier, as stated / recalibrated")}</dt><dd className="num">{b.brierRaw.toFixed(3)} / {b.brierCal.toFixed(3)}</dd></div>
          <div><dt>{t("Holdout accuracy")}</dt><dd className="num">{pct(b.accuracy, 1)}</dd></div>
          <div><dt>{t("Holdout log loss, as stated / recalibrated")}</dt><dd className="num">{b.logLossRaw.toFixed(3)} / {b.logLossCal.toFixed(3)}</dd></div>
          <div><dt>{t("Bookmaker baseline Brier, same picks")}</dt><dd className="num">{b.book ? `${b.book.brierSwarm.toFixed(3)} / ${b.book.brierBook.toFixed(3)}` : t("unavailable")}</dd></div>
          <div><dt>{t("Promotion gate, same priced holdout picks (Brier / log loss)")}</dt><dd className="num">{b.promotion.gate ? <>{t("{n} picks", { n: b.promotion.gate.n })} · {t("Candidate")} {b.promotion.gate.candidate.brier.toFixed(3)} / {b.promotion.gate.candidate.logLoss.toFixed(3)} · {t("Active version")} {b.promotion.gate.incumbent.brier.toFixed(3)} / {b.promotion.gate.incumbent.logLoss.toFixed(3)} · {t("Bookmaker")} {b.promotion.gate.book.brier.toFixed(3)} / {b.promotion.gate.book.logLoss.toFixed(3)}</> : t("unavailable")}</dd></div>
          <div><dt>{t("Candidate result")}</dt><dd>{t(b.promotion.promote ? "Passes the promotion gate" : "Does not pass the promotion gate")} · <span className="fine">{t(b.promotion.reason)}</span></dd></div>
          <div><dt>{t("Active version")}</dt><dd>{b.active ? t("{v}, selected {d}: {r}", { v: b.active.version, d: stampFmt(b.active.at), r: t(b.active.reason) }) : t("Stated probabilities: no candidate has passed the gate")}</dd></div>
        </dl>
        <div className="mkt-wrap"><table className="mkt"><caption className="fine">{t("Calibration by sport, holdout only")}</caption>
          <thead><tr><th scope="col">{t("Sport")}</th><th scope="col">{t("Picks")}</th><th scope="col">{t("Mean stated probability")}</th><th scope="col">{t("Hit rate")}</th><th scope="col">Brier</th></tr></thead>
          <tbody>{b.bySport.map((x) => <tr key={x.sport}><th scope="row">{x.sport}</th><td className="num">{x.n}</td><td className="num">{pct(x.meanP, 1)}</td><td className="num">{pct(x.hitRate, 1)}</td><td className="num">{x.brierRaw.toFixed(3)} / {x.brierCal.toFixed(3)}</td></tr>)}</tbody>
        </table></div>
      </>}
      <p className="fine">{t("Each pre-start prediction is stored once with the features it was made with and never rewritten. The cutoff and the recalibration fitted before it are frozen the first time enough data exists; only picks recorded after the cutoff are scored, and no result that was unknown at the cutoff is used to fit. The fitted correction is sent to the Swarm as feedback; it does not change any stated probability.")}</p>
    </section>
  );
}
const Stat = ({ k, v }: { k: string; v: string }) => <div className="stat card"><span className="stat-v num">{v}</span><span className="fine">{k}</span></div>;

/* ================= Admin (restricted) ================= */
/** Internal accounting, shown only to the developer wallet. The figures are public chain data; the page is simply not part of the customer interface. */
/** One-time sign-in text: names the operator address, this site's origin, the time and a random nonce. */
export const adminMessage = (origin: string, issued: string, nonce: string, operator: string = DEVELOPER) =>
  `IMD PICKS admin sign-in\nAddress: ${operator}\nOrigin: ${origin}\nIssued: ${issued}\nNonce: ${nonce}\n\nSigning proves you control the operator key. It sends no transaction and costs nothing.`;
/** True only when `signature` over `message` was made by the developer key (EOA by ecrecover, or a contract wallet by ERC-1271). */
export async function adminSignatureOk(message: string, signature: Hex, operator: Address = DEVELOPER) {
  if (!OPERATORS.some((a) => a.toLowerCase() === operator.toLowerCase())) return false;
  try { if (await verifyMessage({ address: operator, message, signature })) return true; } catch { /* not a plain ECDSA signature */ }
  try { return await publicClient.verifyMessage({ address: operator, message, signature }); } catch { return false; }
}
const operatorOf = (a: string) => OPERATORS.find((x) => x.toLowerCase() === a.toLowerCase());

/**
 * Internal accounting, shown only after the developer key signs a one-time message in this session. The address a
 * wallet reports proves nothing, so the page waits for a signature that verifies against DEVELOPER. The figures are
 * public chain data; the page is simply not part of the customer interface.
 */
export function Admin() {
  const t = useT();
  const { address, openSheet, client } = useWallet();
  const [proven, setProven] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setErr(null); if (proven && proven !== address) setProven(null); }, [address]); // eslint-disable-line
  if (!address) return <div className="card empty"><h1 className="page-h">{t("Restricted")}</h1><p>{t("Connect the operator wallet to open internal accounting.")}</p><button className="btn primary" onClick={() => openSheet(true)}>{t("Connect wallet")}</button></div>;
  const op = operatorOf(address);
  if (!op) return <div className="card empty"><h1 className="page-h">{t("Restricted")}</h1><p>{t("This page is for the IMD PICKS operator wallet only.")}</p><a className="btn primary" href="#/">{t("Home")}</a></div>;
  if (proven !== address) {
    const signIn = async () => {
      if (!client) return;
      setBusy(true); setErr(null);
      try {
        const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
        const message = adminMessage(location.origin, new Date().toISOString(), nonce, op);
        const signature = await client.signMessage({ account: address, message });
        if (await adminSignatureOk(message, signature, op)) setProven(address);
        else setErr(t("The signature did not come from the operator key. Access stays closed."));
      } catch (e) { setErr(t(errText(e))); }
      finally { setBusy(false); }
    };
    return <div className="card empty"><h1 className="page-h">{t("Restricted")}</h1><p>{t("Sign a one-time message with the operator wallet to prove you hold its key. Signing sends no transaction and costs nothing.")}</p>
      <button className="btn primary" disabled={busy || !client} onClick={signIn}>{t(busy ? "Confirm in your wallet…" : "Sign in to open accounting")}</button>
      {err && <p className="note err" role="alert">{err}</p>}</div>;
  }
  return <><DeploymentCard /><Economy /><EscrowLedger /></>;
}
function Economy() {
  const d = useAsync(async () => {
    const rows = await scanAnalyses();
    // V10: escrow settlements are bound to their request by the escrow's own OrderSettled + OrderPaid events.
    const settlements = ESCROW ? sdk.settlementsOf(await sdk.escrowEvents(publicClient, ESCROW, ESCROW_FROM_BLOCK, await publicClient.getBlockNumber())) : [];
    const legs = await scanLegs(rows, { escrow: ESCROW, settlements });
    const dead = await publicClient.readContract({ address: IMD, abi: erc20Abi, functionName: "balanceOf", args: [BURN] });
    return { rows, legs, dead };
  }, []);
  const v = (x: string) => (d.data ? x : d.err ? "Unknown" : "…");
  const rows = d.data?.rows ?? [];
  const legs: LegTx[] = d.data?.legs.attributed ?? [];
  const loose: LegTx[] = d.data?.legs.unattributed ?? [];
  const swarm = rows.reduce((s, r) => s + r.amount, 0n);
  const dev = legs.filter((l) => l.to === "developer").reduce((s, l) => s + l.value, 0n);
  const dev2 = legs.filter((l) => l.to === "developer2").reduce((s, l) => s + l.value, 0n);
  const LEGNAME: Record<string, string> = { developer: "Wallet 1", developer2: "Wallet 2", burn: "Burned" };
  const burn = legs.filter((l) => l.to === "burn").reduce((s, l) => s + l.value, 0n);
  // Per payment engine: the escrow is the Intake payer of every V10 order, so its Swarm funding is the escrow's own Requested rows.
  const viaEscrow = (x: bigint, f: (l: LegTx) => boolean) => imd(legs.filter((l) => l.engine === "escrow" && f(l)).reduce((s, l) => s + l.value, 0n) + x);
  const escSwarm = ESCROW ? rows.filter((r) => r.payer.toLowerCase() === ESCROW!.toLowerCase()).reduce((s, r) => s + r.amount, 0n) : 0n;
  return (
    <>
      <h1 className="page-h">Admin · internal accounting</h1>
      <p className="muted lede-s">V10 distribution, prices unchanged: 1 IMD for 1–4 events, 1.5 IMD for 5–9, 2 IMD for 10–14. Every order sends exactly 0.5 IMD to Swarm research; the rest is split by the contract itself, with no withdrawal step, 50% burned and 25% to each developer wallet (1 IMD: 0.5 / 0.25 / 0.125 / 0.125; 1.5 IMD: 0.5 / 0.5 / 0.25 / 0.25; 2 IMD: 0.5 / 0.75 / 0.375 / 0.375). Earlier four-transfer orders kept their 1 IMD split: Analyses paid before wallet 2 was added sent 0.25 to wallet 1. These totals are read from Ethereum, for every IMD PICKS payment since the Intake was deployed.</p>
      {d.loading && <p className="muted" role="status">Reading IMD transfers on Ethereum…</p>}
      {d.err && <ReadFailed what="The IMD PICKS payment ledger" err={d.err} retry={d.retry} />}
      <div className="stats">
        <Stat k="Analyses paid" v={v(String(rows.length))} />
        <Stat k="Completed by the Swarm" v={v(String(rows.filter((r) => r.outcome?.status === 0).length))} />
        <Stat k="IMD to Swarm research" v={v(imd(swarm))} />
        <Stat k="IMD to wallet 1, bound to a request" v={v(imd(dev))} />
        <Stat k="IMD to wallet 2, bound to a request" v={v(imd(dev2))} />
        <Stat k="IMD burned by IMD PICKS, bound to a request" v={v(imd(burn))} />
        <Stat k="All IMD ever at the burn address" v={d.data ? imd(d.data.dead) : v("")} />
      </div>
      {ESCROW && d.data && <p className="fine">Of these totals, through the payment contract (V10 escrow): Swarm {viaEscrow(escSwarm, () => false)} IMD, burned {viaEscrow(0n, (l) => l.to === "burn")} IMD, wallet 1 {viaEscrow(0n, (l) => l.to === "developer")} IMD, wallet 2 {viaEscrow(0n, (l) => l.to === "developer2")} IMD. The rest came from direct four-transfer checkouts. Each transfer is counted once, by the rule of the engine that sent it.</p>}
      <div className="card"><h2>Where each payment goes, by tier</h2>{DISTRIBUTION.map((d) => <Bars key={d.label} data={[{ label: "Swarm research", value: d.swarm, note: `${d.swarm} IMD` }, { label: "Burned", value: d.burn, note: `${d.burn} IMD` }, { label: "Wallet 1", value: d.w, note: `${d.w} IMD` }, { label: "Wallet 2", value: d.w, note: `${d.w} IMD` }]} max={0.75} empty="" label={d.label} caption aligned />)}</div>
      <section className="stack">
        <h2>Transfers</h2>
        {d.data && rows.length === 0 && <p className="muted">No IMD PICKS payments yet.</p>}
        <ul className="history">
          {rows.map((r) => <li key={r.tx} className="hist-row card"><span className="hist-main"><span>Swarm research · {imd(r.amount)} IMD</span><span className="fine">block {r.block.toString()} · from {short(r.payer)}</span></span><Tx h={r.tx} /></li>)}
          {legs.map((l) => <li key={l.tx + l.to} className="hist-row card"><span className="hist-main"><span>{LEGNAME[l.to]} · {imd(l.value)} IMD</span><span className="fine">block {l.block.toString()} · {l.engine === "escrow" ? "settled by the payment contract" : `from ${short(l.from)}`} · for request {short(l.requestId!)}</span></span><Tx h={l.tx} /></li>)}
        </ul>
        <p className="fine">Swarm payments are the Intake's own Requested events. A wallet 1, wallet 2 or burn transfer is counted only when it is bound to the request it pays for: a direct checkout appends the request id to the transfer's calldata, and a payment-contract settlement emits OrderSettled with the exact amounts for an order whose OrderPaid names the request.</p>
      </section>
      {loose.length > 0 && (
        <section className="stack">
          <h2>Unattributed transfers</h2>
          <p className="muted">IMD sent by IMD PICKS payers to wallet 1, wallet 2 or the burn address that the chain does not bind to an IMD PICKS request, including legs paid before checkout added the request id. They are left out of every total above.</p>
          <ul className="history">{loose.map((l) => <li key={l.tx + l.to} className="hist-row card"><span className="hist-main"><span>{l.to === "burn" ? "To the burn address" : `To ${LEGNAME[l.to].toLowerCase()}`} · {imd(l.value)} IMD</span><span className="fine">block {l.block.toString()} · from {short(l.from)} · {l.why}</span></span><Tx h={l.tx} /></li>)}</ul>
        </section>
      )}
      <div className="card">
        <h2>Contracts and addresses</h2>
        <dl className="facts">
          <div><dt>IMD token, 18 decimals</dt><dd><a href={etherscan("token", IMD)} target="_blank" rel="noreferrer">{IMD}</a></dd></div>
          <div><dt>IdentityMD Intake v2</dt><dd><a href={etherscan("address", INTAKE)} target="_blank" rel="noreferrer">{INTAKE}</a></dd></div>
          <div><dt>Wallet 1 (0.125 / 0.25 / 0.375 IMD by tier)</dt><dd><a href={etherscan("address", DEVELOPER)} target="_blank" rel="noreferrer">{DEVELOPER}</a></dd></div>
          <div><dt>Wallet 2 (0.125 / 0.25 / 0.375 IMD by tier)</dt><dd><a href={etherscan("address", WALLET_2)} target="_blank" rel="noreferrer">{WALLET_2}</a></dd></div>
          <div><dt>Burn address</dt><dd><a href={etherscan("address", BURN)} target="_blank" rel="noreferrer">{BURN}</a></dd></div>
        </dl>
        <p className="fine">The IMD token has no burn function, and a transfer to the zero address reverts. Sending to the dead address, which no key controls, is the only permanent burn open to a holder.</p>
      </div>
    </>
  );
}

/* ================= My Dashboard ================= */
export function Dashboard() {
  const t = useT();
  const { address, openSheet, ethBalance, balance } = useWallet();
  // Escrow orders name the escrow as the Intake payer; the customer is only in the escrow's OrderPaid events, so their
  // request ids are matched here alongside the requests this wallet paid directly.
  const esc = useEscrowOrders(address as Address | undefined);
  const all = useAsync(async () => (address ? scanAnalyses() : []), [address]);
  const mineIds = new Set((esc.data ?? []).map((c) => c.order.requestId.toLowerCase()));
  const chain = { ...all, data: all.data?.filter((a) => (address && a.payer.toLowerCase() === address.toLowerCase()) || mineIds.has(a.requestId.toLowerCase())) };
  const [tick, setTick] = useState(0);
  // Each read continues from the last block read, so a job completed since then appears without rereading the archive.
  useEffect(() => { const i = setInterval(() => setTick((x) => x + 1), 120_000); return () => clearInterval(i); }, []);
  useEffect(() => { if (tick) { chain.retry(); esc.reload(); } }, [tick]); // eslint-disable-line
  useEffect(() => { chain.data?.forEach((a) => a.outcome && notifyOnce(a.requestId, tr("IMD PICKS report ready"), `${tr(a.games === 1 ? "1 event" : "{n} events", { n: a.games })}: ${tr(a.outcome.status === 0 ? "Report delivered" : STATUS[a.outcome.status])}`)); }, [all.data, esc.data]); // eslint-disable-line
  const saved = useSaved();
  const slip = useSlip();
  const bals = useAsync(async () => (address ? Promise.all(TOKENS.filter((t) => t.symbol === "USDC" || t.symbol === "USDT").map(async (t) => ({ t, v: await publicClient.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [address as Address] }) }))) : []), [address]);
  const [ver, setVer] = useState(0);
  useEffect(() => {
    if (!address) return;
    const open = ordersOf(address).filter(hasOpenHash);
    Promise.all(open.map((o) => reconcileOrder(o).then(({ order }) => saveOrder(order)).catch(() => {}))).then(() => open.length && setVer((x) => x + 1));
  }, [address]);
  const orders = address ? ordersOf(address) : [];
  void ver;
  // Integer wei from each order's own versioned legs and their confirmation flags, shown to 3 decimals (0.125 steps).
  // Escrow orders add their tier price each (V9), minus refunds, straight from the escrow's events.
  const spent = orders.reduce((s, o) => s + confirmedWei(o), 0n) + netPaid(esc.data ?? []);
  const txs = [
    ...(esc.data ?? []).flatMap((c) => c.txs.map((x) => ({ l: x.name === "OrderPaid" ? t("Payment of {p} IMD", { p: imdText(x.amount) }) : t("Refund of {p} IMD", { p: imdText(x.amount) }), h: x.tx, at: undefined as number | undefined }))),
    ...orders.flatMap((o) => paymentRows(o, true).filter(([, h]) => h).map(([l, h]) => ({ l, h: h!, at: o.createdAt as number | undefined }))),
  ];
  return (
    <>
      <h1 className="page-h">{t("My Research")}</h1>
      {!address ? <div className="card empty"><p>{t("Connect MetaMask or Rabby to see balances, research and transactions. Saved selections below work without a wallet.")}</p><button className="btn primary" onClick={() => openSheet(true)}>{t("Connect wallet")}</button></div> : (
        <div className="stats">
          <Stat k="ETH" v={fmt(ethBalance, 18, 4)} />
          <Stat k="IMD" v={fmt(balance, 18, 3)} />
          {bals.data?.map(({ t, v }) => <Stat key={t.symbol} k={t.symbol} v={fmt(v, t.decimals, 2)} />)}
          <Stat k={t("Total IMD spent here, confirmed")} v={fmt(spent, 18, 3)} />
        </div>
      )}
      <section className="stack">
        <h2>{t("Saved selections")}</h2>
        {saved.length === 0 && <p className="muted">{t("Nothing saved yet. Save a selection from the panel on Sports or My Picks.")} {slip.length ? t("You have {n} selected now.", { n: slip.length }) : ""}</p>}
        <ul className="history">{saved.map((s) => (
          <li key={s.id} className="hist-row card">
            <span className="hist-main"><span>{s.name}</span><span className="fine">{t(s.games.length === 1 ? "1 event" : "{n} events", { n: s.games.length })} · {t("saved {d}", { d: dateFmt(s.savedAt) })}</span></span>
            <span className="row-actions"><button className="btn ghost small" onClick={() => { loadSaved(s); location.hash = "#/picks"; }}>{t("Load")}</button><button className="btn ghost small" onClick={() => deleteSaved(s.id)} aria-label={`${t("Delete")} ${s.name}`}>{t("Delete")}</button></span>
          </li>))}
        </ul>
      </section>
      {address && (
        <>
          <EscrowOrders {...esc} />
          <section className="stack"><h2>{t("Research")}</h2>{orders.length ? <OrderList list={orders} /> : <p className="muted">{t("No analyses paid from {a} in this browser.", { a: short(address) })}</p>}</section>
          <section className="stack"><h2>{t("Recovered from Ethereum")}</h2>
            <p className="muted">{t("Every analysis this wallet paid for, read from public Intake logs, so reports survive a cleared browser, another device or a reconnected wallet. Checked again every two minutes.")}</p>
            {chain.loading && !chain.data && <p className="muted" role="status">{t("Reading the Intake's logs on Ethereum…")}</p>}
            {chain.err && <ReadFailed what={t("Your analyses")} err={chain.err} retry={chain.retry} />}
            {chain.data && chain.data.length === 0 && <p className="muted">{t("No analyses from {a} on Ethereum yet.", { a: short(address) })}</p>}
            <ul className="history">{chain.data?.map((a) => <AnalysisRow key={a.requestId} a={a} />)}</ul>
          </section>
          <section className="stack"><h2>{t("Transactions")}</h2>
            {txs.length === 0 ? <p className="muted">{t("No IMD PICKS transactions from this browser yet.")}</p> :
              <ul className="ledger card">{txs.map((x) => <li key={x.h + x.l}><span>{t(x.l)}{x.at !== undefined ? ` · ${dateFmt(x.at)}` : ""}</span><Tx h={x.h} /></li>)}</ul>}
            <p className="fine">{t("Swaps are listed on")} <a href={etherscan("address", address)} target="_blank" rel="noreferrer">{t("Etherscan for {a}", { a: short(address) })}</a>.</p>
          </section>
        </>
      )}
      <Notify />
      <p><a href="#/research">{t("All public analyses")}</a></p>
    </>
  );
}

function Notify() {
  const t = useT();
  const [st, setSt] = useState(notifyState());
  return (
    <section className="card stack" aria-labelledby="nt-h"><h2 id="nt-h">{t("Notifications")}</h2>
      {st === "granted" ? <p>{t("Notifications are on for this browser.")}</p> : st === "denied" ? <p className="muted">{t("Notifications are blocked in this browser's settings.")}</p> : st === "unsupported" ? <p className="muted">{t("This browser does not support notifications.")}</p>
        : <button className="btn ghost" onClick={() => enableNotifications().then(setSt)}>{t("Notify me when a report is ready")}</button>}
      <p className="fine">{t("A notification appears while IMD PICKS is open in a tab and a report you paid for, or one you are watching, is delivered or ends. Injury and lineup alerts are not offered: no licensed injury feed is connected, and ESPN's public schedule does not carry them reliably.")}</p>
    </section>
  );
}

/* ================= How It Works ================= */
export function How() {
  const t = useT();
  return (
    <>
      <h1 className="page-h">{t("How It Works")}</h1>
      <Tutorial />
      <div className="card"><h2>{t("What the Swarm does")}</h2><p>{t("The IMD Swarm is a network of AI agents run by IdentityMD. Each analysis buys one job through the IdentityMD Intake contract. The brief gives the Swarm freedom to investigate and asks for independent sport specialists, a statistical model, an advocate for each side, a critical reviewer and a mandatory final consensus. It covers styles, momentum, injuries and health, opponent quality, competition level, experience, tactics, fatigue and recovery, coaching, motivation, travel, weather and news, and for UFC striking, wrestling, grappling, cardio, durability, fight IQ and paths to victory, without automatically favouring veterans or unbeaten prospects. It may answer \"insufficient evidence\" instead of inventing certainty. How many agents take part is decided by the Swarm and the budget; the page shows the count only when the report states it.")}</p></div>
      <div className="card" id="terms"><h2>{t("Payment terms and disclosures")}</h2><TierTable n={0} /><ul className="dots">
        <li>{t("The price depends on the number of events: 1–4 events 1 IMD, 5–9 events 1.5 IMD, 10–14 events 2 IMD, plus Ethereum gas paid to the network. A follow-up question is a new analysis priced the same way, disclosed before checkout.")}</li>
        <li>{t("Approve exactly the tier price if needed, then confirm one payment to the IMD PICKS payment contract ({c}). 0.5 IMD pays the Swarm job, whatever the number of events. The rest of the price is refundable if the job fails, if the report is not delivered by the deadline shown at checkout (before your earliest event starts), or if its files cannot be verified within 6 hours. Every transfer is public on Etherscan, and the token is {k} (18 decimals).", { c: ESCROW ? short(ESCROW) : t("not deployed yet"), k: short(IMD) })}</li>
        <li>{t("The refund reserve is funded separately and is not part of your payment. While it holds at least {s} IMD it can return the other {s} IMD after a Swarm failure, an empty result or no report by the deadline, starting one day after the order's last possible delivery time. It does not return it after a report that was delivered and then rejected or left unverified, after a refusal, or after a late report. Its balance is public and may be zero.", { s: "0.5" })}</li>
        <li>{t("The payment contract {c} and the refund reserve {r} are live on Ethereum Mainnet. Customer payments stay closed until the backend and a full research delivery are verified.", { c: short(DEPLOYMENT.escrow), r: short(DEPLOYMENT.reserve) })}</li>
        <li>{t("The same selection from the same wallet is never charged twice: earlier payments are checked on Ethereum before anything is sent, and an unfinished payment resumes instead of starting again.")}</li>
        <li>{t("There is no paid re-run: each order is charged its tier price once. After a refund, a new analysis is a new order. Orders paid before the payment contract keep the earlier four-payment terms.")}</li>
        <li>{t("Reports are AI research, not financial or betting advice, and can be wrong.")}</li>
      </ul></div>
      <div className="card"><h2>{t("Not available")}</h2><ul className="dots">
        {!ESCROW && <li>{t("Automatic refunds once a Swarm job is open. No escrow contract is deployed, so a failed job is flagged with its receipts instead.")}</li>}
        <li>{t("Injury and lineup notifications. No licensed injury or lineup feed is connected; the Swarm researches injuries inside each analysis.")}</li>
        <li>{t("Athlete photos for every fighter and player. ESPN's public schedule supplies team logos and some athlete images; others show an initial.")}</li>
        <li>{t("WalletConnect and Coinbase Smart Wallet. MetaMask and Rabby connect directly; on a phone, open the site in the MetaMask or Coinbase Wallet browser.")}</li>
        <li>{t("Bookmaker odds beyond what ESPN publishes, usually one DraftKings line. Events without a line show none.")}</li>
        <li>{t("Settlement of markets other than winner picks (moneyline, match winner, match result). Handicaps, spreads, totals and props are marked for manual settlement, never guessed.")}</li>
        <li>{t("Lifetime history beyond what public RPCs serve. The archive is read from the Intake's deployment block; if a range cannot be read, the page says so and offers Retry instead of showing zero.")}</li>
      </ul></div>
      <Safe />
    </>
  );
}

/** A live checklist: each step reads the wallet, balances and selection, so it shows what is actually done. */
function Tutorial() {
  const t = useT();
  const announced = useAnnounced();
  const { address, chainId, ethBalance, balance, openSheet, switchChain } = useWallet();
  const slip = useSlip();
  const paid = address ? ordersOf(address).some((o) => o.requestOk) : false;
  const steps: { k: string; done: boolean; body: string; act?: [string, () => void] | [string, string] }[] = [
    { k: "Get a wallet", done: announced.length > 0, body: "Install MetaMask or Rabby as a browser extension, or open this site inside the MetaMask app on a phone. Write the recovery phrase on paper; nobody from IMD PICKS will ever ask for it.", act: ["Get MetaMask", "https://metamask.io/download/"] },
    { k: "Connect it", done: !!address, body: "Press Connect and choose your wallet. Connecting shares only your public address.", act: ["Connect wallet", () => openSheet(true)] },
    { k: "Switch to Ethereum", done: !!address && chainId === 1, body: "IMD PICKS runs on Ethereum Mainnet (chain id 1).", act: ["Switch to Ethereum", () => void switchChain()] },
    { k: "Add some ETH", done: (ethBalance ?? 0n) > 0n, body: "Buy ETH on an exchange and send it to your address on Ethereum Mainnet. ETH pays network gas, usually a few dollars per transaction." },
    { k: "Get IMD", done: (balance ?? 0n) >= 10n ** 18n, body: "Open Swap, choose ETH to IMD, check the minimum received and confirm. 1 IMD buys an analysis of up to 4 events, 1.5 IMD up to 9, 2 IMD up to 14.", act: ["Open Swap", "#/swap"] },
    { k: "Select events", done: slip.length > 0, body: "On Sports, add 1 to 14 events from any sports. Each event shows when its research closes.", act: ["Browse sports", "#/sports"] },
    PAID_RESEARCH_OPEN ? { k: "Request research", done: paid, body: "Open your selection, press Research and confirm each wallet prompt. Your report appears under My Research.", act: ["My Picks", "#/picks"] }
      : { k: "Request research", done: paid, body: "Paid research is paused. You can browse events and save selections.", act: ["My Picks", "#/picks"] },
  ];
  const cur = steps.findIndex((s) => !s.done);
  return (
    <section className="card stack" aria-labelledby="tut-h">
      <div className="sec-head"><h2 id="tut-h">{t("Interactive tutorial")}</h2><span className="fine num">{steps.filter((s) => s.done).length} / {steps.length}</span></div>
      <ol className="tut">{steps.map((s, i) => (
        <li key={s.k} className={`tut-step${s.done ? " done" : ""}${i === cur ? " now" : ""}`} aria-current={i === cur ? "step" : undefined}>
          <span className="pip" aria-hidden="true" />
          <div className="stack tight"><h3>{t(s.k)} <span className="fine">· {t(s.done ? "Done" : "To do")}</span></h3>
            {(i === cur || !s.done) && <p className="muted">{t(s.body)}</p>}
            {i === cur && s.act && (typeof s.act[1] === "string"
              ? <a className="btn primary small" href={s.act[1]} {...(s.act[1].startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>{t(s.act[0])}</a>
              : <button className="btn primary small" onClick={s.act[1]}>{t(s.act[0])}</button>)}
          </div>
        </li>))}
      </ol>
      <p className="fine">{t("Steps update from your wallet and selection as you go. Nothing here sends a transaction.")}</p>
    </section>
  );
}

export function Safe() {
  const t = useT();
  return (
    <section className="stack" aria-labelledby="safe-h">
      <h2 id="safe-h">{t("Play responsibly")}</h2>
      <div className="card"><p>{t("IMD PICKS is research, not betting advice, and it takes no bets. Probabilities are estimates and upsets happen. There is no guarantee of profit, and past results do not predict future ones. You must be 18 or older, or the legal age for sports betting where you live, and follow your local laws. Never stake money you need.")}</p>
        <p>{t("Need help? Call or text 1-800-GAMBLER (US), or visit")} <a href="https://www.ncpgambling.org/help-treatment/" target="_blank" rel="noreferrer">NCPG</a>, <a href="https://www.begambleaware.org/" target="_blank" rel="noreferrer">BeGambleAware</a> {t("or")} <a href="https://www.gamblingtherapy.org/" target="_blank" rel="noreferrer">Gambling Therapy</a>.</p></div>
      <div className="card"><p>{t("Your wallet stays yours. The site never asks for a recovery phrase or private key. Approvals are for the exact amount of one payment or one swap. Revoke any approval at")} <a href="https://revoke.cash" target="_blank" rel="noreferrer">revoke.cash</a>.</p>
        <p className="fine">{t("Schedules, records, logos and odds come from ESPN's public site API and stay the property of their owners. Photos from Unsplash under the Unsplash License.")}</p></div>
    </section>
  );
}
