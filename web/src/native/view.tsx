import { useEffect, useState } from "react";
import { readNative } from "./client";
import { nativeOrdersOf, saveNativeJob } from "./orders";
import { eventsOf, fetchNativeReport } from "../swarm";
import { ReportView, reportLangOf } from "../pages";
import { useWallet } from "../wallet";
import { useT } from "../i18n";
import { etherscan, short } from "../config";
import { stampFmt } from "../games";

const HASH = /^0x[0-9a-fA-F]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type NativeRoute = { kind: "tx"; txHash: string } | { kind: "job"; jobId: string; txHash?: string } | { kind: "invalid" };
/** Native links never fall through to the home page, even if malformed. */
export function parseNativeRoute(hash: string): NativeRoute | null {
  if (!/^#\/(?:tx|job)(?:\/|\?|$)/.test(hash)) return null;
  const separator = hash.indexOf("?");
  const path = separator < 0 ? hash : hash.slice(0, separator);
  const query = separator < 0 ? "" : hash.slice(separator + 1);
  const parts = path.split("/");
  if (parts.length !== 3) return { kind: "invalid" };
  if (parts[1] === "tx") return HASH.test(parts[2]) && !query ? { kind: "tx", txHash: parts[2] } : { kind: "invalid" };
  const params = new URLSearchParams(query);
  const tx = params.getAll("tx");
  if (!UUID.test(parts[2]) || tx.length > 1 || (tx.length && !HASH.test(tx[0]))) return { kind: "invalid" };
  return { kind: "job", jobId: parts[2], ...(tx.length ? { txHash: tx[0] } : {}) };
}
export const nativeJobHash = (jobId: string, txHash: string) => `#/job/${jobId}?tx=${txHash}`;
export const payerMatches = (payer?: string, account?: string | null) => !!payer && !!account && payer.toLowerCase() === account.toLowerCase();

type Confirmation = Awaited<ReturnType<typeof readNative>>;
type NativeReport = Awaited<ReturnType<typeof fetchNativeReport>>;
export type NativeViewState = { confirmation?: Confirmation; report?: NativeReport; loading: boolean; ready: boolean; error?: string; mismatch?: boolean };
const initialState = (): NativeViewState => ({ loading: true, ready: false });
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const terminal = (s: Confirmation) => ["failed", "refused", "blocked"].includes(s.phase);
function reportInput(s: Confirmation) {
  const c = s.completion;
  if (s.paid !== true || s.phase !== "verifying" || !s.requestId || !s.jobId || !s.body || !c || !Number.isFinite(c.deliveredAtMs) || c.deliveredAtMs <= 0) return null;
  return { requestId: s.requestId, jobId: s.jobId, body: s.body, ...c };
}
const confirmationKey = (s: Confirmation) => JSON.stringify([s.txHash.toLowerCase(), s.paid, s.phase, s.payer?.toLowerCase(), s.requestId, s.jobId?.toLowerCase(), s.body, s.completion]);
/** Pure scheduling policy: server Retry-After is a lower bound, including on transport errors. */
export function nativeRetryDelay(attempt: number, retryAfterMs?: number, random = Math.random()) {
  const base = Math.min(300_000, 30_000 * 2 ** Math.min(Math.max(attempt, 0), 4));
  return Math.max(base * (0.85 + Math.max(0, Math.min(1, random)) * 0.3), Number.isFinite(retryAfterMs) ? Math.max(0, retryAfterMs!) : 0);
}
type TrackerOptions = {
  txHash: string; jobId?: string; onChange: (state: NativeViewState) => void; onAdmission?: (jobId: string) => void;
  read?: typeof readNative; fetchReport?: typeof fetchNativeReport; saveJob?: typeof saveNativeJob;
  schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancel?: (timer: ReturnType<typeof setTimeout>) => void; random?: () => number; visible?: boolean;
};
/** One sequential read/verify/reconfirm loop. Cancellation also fences readers that ignore AbortSignal. */
export function trackNative(options: TrackerOptions) {
  const read = options.read ?? readNative, fetchReport = options.fetchReport ?? fetchNativeReport, saveJob = options.saveJob ?? saveNativeJob;
  const schedule = options.schedule ?? setTimeout, cancel = options.cancel ?? clearTimeout;
  let state = initialState(), stopped = false, visible = options.visible !== false, inFlight = false, queued = false, ended = false, attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined, controller: AbortController | undefined;
  const emit = (next: NativeViewState) => { state = next; if (!stopped) options.onChange(state); };
  const clear = () => { if (timer !== undefined) cancel(timer); timer = undefined; };
  const matches = (s: Confirmation) => same(s.txHash, options.txHash) && (!options.jobId || same(s.jobId, options.jobId));
  async function poll() {
    clear();
    if (stopped || !visible || ended) return;
    if (inFlight) { queued = true; return; }
    inFlight = true; queued = false;
    const active = controller = new AbortController();
    const current = () => !stopped && !active.signal.aborted;
    let retryAfterMs: number | undefined;
    emit({ ...state, loading: true, ready: false, error: undefined });
    try {
      const s = await read(options.txHash, active.signal);
      if (!current()) return;
      retryAfterMs = s.retryAfterMs;
      // A UUID alone never proves payment. Missing admission stays pending; a different UUID is an explicit mismatch.
      if (!same(s.txHash, options.txHash) || (options.jobId && s.jobId && !same(options.jobId, s.jobId))) {
        emit({ loading: false, ready: false, mismatch: true }); ended = true; return;
      }
      const prior = state.confirmation;
      const retained = prior && confirmationKey(prior) === confirmationKey(s) ? state.report : undefined;
      emit({ confirmation: s, report: retained, loading: false, ready: false });
      if (s.paid === true && s.requestId && s.jobId && UUID.test(s.jobId) && matches(s)) {
        // Persistence is convenient, never evidence of payment. A blocked browser store must not hide a report.
        try { saveJob(options.txHash, s.requestId, s.jobId); } catch { /* URL retains recovery data */ }
        options.onAdmission?.(s.jobId);
      }
      if (terminal(s)) { ended = true; return; }
      const input = matches(s) ? reportInput(s) : null;
      if (input) {
        const report = await fetchReport(input, active.signal);
        if (!current()) return;
        // Confirm again after downloading: an old response, reorg or changed completion cannot publish success.
        const confirmed = await read(options.txHash, active.signal);
        if (!current()) return;
        retryAfterMs = Math.max(retryAfterMs ?? 0, confirmed.retryAfterMs ?? 0);
        if (!same(confirmed.txHash, options.txHash) || (options.jobId && confirmed.jobId && !same(options.jobId, confirmed.jobId))) {
          emit({ loading: false, ready: false, mismatch: true }); ended = true; return;
        }
        if (confirmationKey(confirmed) !== confirmationKey(s)) {
          emit({ confirmation: confirmed, loading: false, ready: false });
          ended = terminal(confirmed);
        } else {
          emit({ confirmation: confirmed, report, loading: false, ready: report.complete === true });
          ended = report.complete === true;
        }
      }
      attempt = 0;
    } catch (error) {
      if (!current()) return;
      const hint = error as { retryAfterMs?: number };
      retryAfterMs = Math.max(retryAfterMs ?? 0, hint?.retryAfterMs ?? 0);
      attempt = Math.min(attempt + 1, 4);
      emit({ ...state, loading: false, ready: false, error: "Could not refresh IMD confirmation. Retry without paying again." });
    } finally {
      inFlight = false;
      if (!stopped && visible) {
        if (queued) { queued = false; void poll(); }
        else if (!ended) timer = schedule(() => void poll(), nativeRetryDelay(attempt, retryAfterMs, options.random?.()));
      }
    }
  }
  const retry = () => { if (stopped) return; ended = false; attempt = 0; clear(); if (inFlight) { queued = true; controller?.abort(); } else void poll(); };
  const setVisible = (value: boolean) => {
    visible = value; clear();
    if (!visible) { controller?.abort(); return; }
    if (!ended) { if (inFlight) queued = true; else void poll(); }
  };
  void poll();
  return { retry, setVisible, stop: () => { stopped = true; clear(); controller?.abort(); } };
}

export function NativeResearch({ route }: { route: NativeRoute }) {
  const { address } = useWallet();
  // A new account or route gets a fresh state before paint as well as a cancelled old reader.
  const key = `${address ?? ""}:${JSON.stringify(route)}`;
  return <NativeResearchSession key={key} route={route} />;
}
function NativeResearchSession({ route }: { route: NativeRoute }) {
  const t = useT();
  const { address } = useWallet();
  const [state, setState] = useState<NativeViewState>(initialState);
  const [retry, setRetry] = useState<(() => void) | undefined>();
  const txHash = route.kind === "invalid" ? undefined : route.txHash;
  const jobId = route.kind === "job" ? route.jobId : undefined;
  useEffect(() => {
    if (!txHash) return;
    const tracker = trackNative({ txHash, jobId, onChange: setState, visible: !document.hidden,
      // A fragment replacement still notifies the hash router, without leaving a tx page behind on Back.
      onAdmission: (id) => { if (!jobId) location.replace(nativeJobHash(id, txHash)); } });
    setRetry(() => tracker.retry);
    const visibility = () => tracker.setVisible(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => { tracker.stop(); document.removeEventListener("visibilitychange", visibility); };
  }, [txHash, jobId, address]);
  if (route.kind === "invalid") return <div className="card"><h1>{t("Invalid research link")}</h1><NativeRecovery /></div>;
  if (!txHash) return <div className="card"><h1>{t("Recover research")}</h1><p>{t("A job ID alone does not confirm payment. Enter the Intake transaction hash.")}</p><NativeRecovery jobId={jobId} /></div>;
  return <NativeStatus state={state} txHash={txHash} jobId={jobId} payer={address} onRetry={retry} />;
}

function nativeReason(reason: string, t: ReturnType<typeof useT>) {
  switch (reason) {
    case "awaiting-receipt": return t("This transaction has not been mined yet.");
    case "awaiting-index": return t("IMD has not indexed this transaction or job yet.");
    case "rate-limited": return t("IMD is limiting status checks, so this page will try again shortly.");
    case "api-unavailable": return t("IMD's status service is unavailable, so confirmation cannot be refreshed yet.");
    case "invalid-api-response": return t("IMD returned an unreadable status response, so confirmation cannot be refreshed yet.");
    case "receipt-mismatch": return t("The transaction receipt does not match this transaction, so it cannot confirm the order.");
    case "block-mismatch": return t("The transaction's block does not match Ethereum's current records, so confirmation must be checked again.");
    case "awaiting-confirmations": return t("The transaction needs more Ethereum confirmations before this page can use it.");
    case "unknown-receipt-status": return t("The transaction receipt has an unrecognized outcome, so it cannot confirm the order.");
    case "request-transaction-mismatch": return t("The transaction details do not match the expected IMD Intake request.");
    case "invalid-request-calldata": return t("This page could not read the order details in the transaction.");
    case "unexpected-intake-function": return t("This transaction did not call IMD Intake's order request function.");
    case "request-calldata-mismatch": return t("The order details in this transaction do not match the required IMD request.");
    case "requested-log-mismatch": return t("IMD Intake's recorded request does not match the transaction details.");
    case "payment-transfer-mismatch": return t("The recorded token transfer does not match this order's IMD payment.");
    case "intake-entry-mismatch": return t("IMD's order record does not match the confirmed transaction details.");
    case "invalid-completion-transaction": return t("IMD has not supplied a valid transaction for the report's completion.");
    case "completion-log-mismatch": return t("IMD's completion record does not match the completion recorded on Ethereum.");
    case "invalid-completion-result": return t("The confirmed completion is missing valid report details.");
    case "chain-mismatch": return t("The connection returned a different network, so Ethereum confirmation is unavailable.");
    case "request-reverted": return t("The order transaction failed on Ethereum, so it did not create an IMD order.");
    case "order-action-mismatch": return t("IMD's payment record is for a different kind of request.");
    case "unknown-intake-state": return t("IMD returned an unrecognized order status, so confirmation remains unresolved.");
    case "intake-completion-disagreement": return t("IMD's order and completion records disagree, so completion cannot be confirmed.");
    case "admission-action-mismatch": return t("IMD's job admission record is for a different kind of request.");
    case "admission-refusal-disagreement": return t("IMD's admission and refusal records disagree, so the order's outcome cannot be confirmed.");
    case "request-refused": return t("IMD refused this research request.");
    case "request-failed": return t("IMD could not complete this research request.");
    case "request-blocked": return t("IMD reports that this research request is blocked.");
    case "awaiting-admission": return t("IMD has not confirmed a research job for this request yet.");
    case "awaiting-paid-order": return t("IMD has not confirmed this order as paid yet.");
    case "job-identity-mismatch": return t("IMD's job records do not match this order and payer.");
    case "job-result-disagreement": return t("IMD's job and result records disagree, so the report cannot be confirmed.");
    case "job-completion-disagreement": return t("IMD's job and completion records disagree, so completion cannot be confirmed.");
    case "job-failed": return t("The Swarm research job failed.");
    case "job-cancelled": return t("The Swarm research job was cancelled.");
    case "job-refused": return t("The Swarm research job was refused.");
    case "job-blocked": return t("The Swarm research job is blocked.");
    case "awaiting-confirmed-result": return t("IMD has not confirmed the completed report yet.");
    case "unresolved-job-state": return t("IMD's job status cannot yet be reconciled with its completion record.");
    case "invalid-transaction-hash": return t("This transaction hash is invalid, so this page cannot find the order.");
    case "read-timeout": return t("The confirmation check took too long, so this page will try again.");
    case "read-unavailable": return t("Confirmation is temporarily unavailable, so this page will try again.");
    case "unsupported-transaction": return t("This transaction did not call IMD's Intake directly from the paying wallet, so this page cannot follow it.");
    case "not-an-intake-request": return t("This transaction is not an IMDPicks order.");
    default: return t("IMD confirmation is unresolved; keep this link and try again.");
  }
}

export function NativeStatus({ state, txHash, jobId, payer, onRetry }: { state: NativeViewState; txHash: string; jobId?: string; payer?: string | null; onRetry?: () => void }) {
  const t = useT();
  const s = state.confirmation;
  const matching = !!s && same(s.txHash, txHash) && (!jobId || !s.jobId || same(s.jobId, jobId)) && !state.mismatch;
  const shownJobId = s?.jobId || jobId;
  const paid = matching && s.paid === true;
  const failed = matching && terminal(s);
  const disagreement = matching && ["intake-completion-disagreement", "admission-refusal-disagreement", "job-result-disagreement", "job-completion-disagreement"].includes(s.reason ?? "");
  const input = paid && s ? reportInput(s) : null;
  const report = input ? state.report : undefined;
  // Native partial deliveries may include unverified files. Keep only verified content readable here;
  // the historical reader still retains its existing diagnostic handling for older receipts.
  const verified = report ? { ...report.f,
    json: report.f.jsonOk ? report.f.json : undefined,
    text: report.f.textOk || (!report.f.artifacts && report.f.hashOk === true) ? report.f.text : undefined,
  } : undefined;
  const hasVerifiedContent = !!(verified?.text?.trim() || verified?.json?.games?.length);
  const ready = paid && !!report && report.complete === true && state.ready && !state.loading && !state.error;
  const label = state.mismatch ? t("Transaction and job do not match") : disagreement ? t("IMD records disagree") : ready ? t("Report ready") : state.error ? t("Confirmation unavailable") : matching && s?.phase === "failed" ? t("Research failed") : matching && s?.phase === "refused" ? t("Research refused") : matching && s?.phase === "blocked" ? t("Research blocked") : !paid || s?.phase === "pending" || !s?.jobId ? t("Awaiting IMD confirmation") : s?.phase === "verifying" ? t("Verifying report") : t("Swarm research");
  return <div className="stack">
    <h1 className="page-h">{t("Research")}</h1>
    <div className="card stack">
      <p role="status" aria-live="polite"><strong>{label}</strong>{paid && <> · <span className="badge s1">{t("Payment confirmed by IMD")}</span></>}</p>
      <p className="fine">{t("SELECT GAMES → PAY IN IMD → SWARM RESEARCH → RECEIVE REPORT")}</p>
      <a href={etherscan("tx", txHash)} target="_blank" rel="noreferrer">{t("Transaction")} · {short(txHash)}</a>
      {shownJobId && matching && <p className="fine">{t("Job ID")}: {shownJobId}</p>}
      {paid && s?.payer && <p>{t(payerMatches(s.payer, payer) ? "Your confirmed order" : "Payer")}: {s.payer}</p>}
      {(!paid || state.error || s?.phase === "pending") && !failed && !state.mismatch && !disagreement && <p>{t("Confirmation may take time. Keep this link; do not pay again while it is pending.")}</p>}
      {state.mismatch && <p role="alert">{t("This transaction belongs to a different job. Recover with the correct transaction hash.")}</p>}
      {state.error && <p role="alert">{t(state.error)}</p>}
      {matching && s?.reason && <p>{nativeReason(s.reason, t)} <small className="fine">{s.reason}</small></p>}
      {onRetry && <button className="btn ghost" onClick={onRetry}>{t("Retry confirmation")}</button>}
      {state.mismatch && <NativeRecovery jobId={jobId} />}
      {report && !ready && hasVerifiedContent && <p className="note">{t("Verified partial report. Completion is not confirmed yet.")}</p>}
      {!!report?.issues.length && <ul className="dots">{report.issues.map((issue, i) => <li key={i}>{t(issue)}</li>)}</ul>}
    </div>
    {hasVerifiedContent && verified && s && input && <ReportView f={verified} events={eventsOf(s.body!)} title={t("Swarm report")} requestId={input.requestId} onchain={s.completion} reportLang={reportLangOf(s.body!)} deliveredAtMs={input.deliveredAtMs} />}
  </div>;
}
export function NativeRecovery({ jobId }: { jobId?: string }) {
  const t = useT();
  const [hash, setHash] = useState("");
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); if (HASH.test(hash.trim())) location.hash = jobId ? nativeJobHash(jobId, hash.trim()) : `#/tx/${hash.trim()}`; }}>
    <label>{t("Intake transaction hash")}<input value={hash} onChange={(e) => setHash(e.target.value.trim())} placeholder="0x…" spellCheck={false} autoComplete="off" required pattern="0x[0-9a-fA-F]{64}" /></label>
    <button className="btn ghost" disabled={!HASH.test(hash.trim())}>{t("Recover research")}</button>
  </form>;
}
/** Local records are recovery links only: they never supply paid or completed badges. */
export function NativeOrders({ payer }: { payer: string }) {
  const t = useT();
  const [orders, setOrders] = useState(() => nativeOrdersOf(payer));
  useEffect(() => {
    const refresh = () => setOrders(nativeOrdersOf(payer));
    refresh(); window.addEventListener("storage", refresh); window.addEventListener("focus", refresh);
    return () => { window.removeEventListener("storage", refresh); window.removeEventListener("focus", refresh); };
  }, [payer]);
  return <section className="stack"><h2>{t("IMD research orders")}</h2>
    <p className="fine">{t("Open an order to check its current IMD confirmation and report.")}</p>
    <ul className="history">{orders.filter((o) => payerMatches(o.payer, payer)).map((o) => <li className="hist-row card" key={o.txHash}>
      <a className="hist-main" href={o.jobId ? nativeJobHash(o.jobId, o.txHash) : `#/tx/${o.txHash}`}><span>{eventsOf(o.body).map((e) => e.label).join(", ") || short(o.slipId)}</span><span className="fine">{stampFmt(o.createdAt)} · {short(o.txHash)}</span></a>
      <span className="fine">{t("Check confirmation")}</span>
    </li>)}</ul>
    <NativeRecovery />
  </section>;
}
