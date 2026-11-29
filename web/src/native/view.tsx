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
      onAdmission: (id) => { if (!jobId) location.hash = nativeJobHash(id, txHash); } });
    setRetry(() => tracker.retry);
    const visibility = () => tracker.setVisible(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => { tracker.stop(); document.removeEventListener("visibilitychange", visibility); };
  }, [txHash, jobId, address]);
  if (route.kind === "invalid") return <div className="card"><h1>{t("Invalid research link")}</h1><NativeRecovery /></div>;
  if (!txHash) return <div className="card"><h1>{t("Recover research")}</h1><p>{t("A job ID alone does not confirm payment. Enter the Intake transaction hash.")}</p><NativeRecovery jobId={jobId} /></div>;
  return <NativeStatus state={state} txHash={txHash} jobId={jobId} payer={address} onRetry={retry} />;
}

export function NativeStatus({ state, txHash, jobId, payer, onRetry }: { state: NativeViewState; txHash: string; jobId?: string; payer?: string | null; onRetry?: () => void }) {
  const t = useT();
  const s = state.confirmation;
  const matching = !!s && same(s.txHash, txHash) && (!jobId || same(s.jobId, jobId)) && !state.mismatch;
  const paid = matching && s.paid === true;
  const failed = matching && terminal(s);
  const input = paid && s ? reportInput(s) : null;
  const report = input ? state.report : undefined;
  // Native partial deliveries may include unverified files. Keep only verified content readable here;
  // the historical reader still retains its existing diagnostic handling for older receipts.
  const verified = report ? { ...report.f,
    json: report.f.jsonOk ? report.f.json : undefined,
    text: report.f.textOk || (!report.f.artifacts && report.f.hashOk === true) ? report.f.text : undefined,
  } : undefined;
  const ready = paid && !!report && report.complete === true && state.ready && !state.loading && !state.error;
  const label = state.mismatch ? t("Transaction and job do not match") : ready ? t("Report ready") : state.error ? t("Confirmation unavailable") : matching && s?.phase === "failed" ? t("Research failed") : matching && s?.phase === "refused" ? t("Research refused") : matching && s?.phase === "blocked" ? t("Research blocked") : !paid || s?.phase === "pending" || !s?.jobId ? t("Awaiting IMD confirmation") : s?.phase === "verifying" ? t("Verifying report") : t("Swarm research");
  return <div className="stack">
    <h1 className="page-h">{t("Research")}</h1>
    <div className="card stack">
      <p role="status" aria-live="polite"><strong>{label}</strong>{paid && <> · <span className="badge s1">{t("Payment confirmed by IMD")}</span></>}</p>
      <p className="fine">{t("SELECT GAMES → PAY IN IMD → SWARM RESEARCH → RECEIVE REPORT")}</p>
      <a href={etherscan("tx", txHash)} target="_blank" rel="noreferrer">{t("Transaction")} · {short(txHash)}</a>
      {s?.jobId && matching && <p className="fine">{t("Job ID")}: {s.jobId}</p>}
      {paid && s?.payer && <p>{t(payerMatches(s.payer, payer) ? "Your confirmed order" : "Payer")}: {s.payer}</p>}
      {(!paid || state.error || s?.phase === "pending") && !failed && !state.mismatch && <p>{t("Confirmation may take time. Keep this link; do not pay again while it is pending.")}</p>}
      {state.mismatch && <p role="alert">{t("This transaction belongs to a different job. Recover with the correct transaction hash.")}</p>}
      {state.error && <p role="alert">{t(state.error)}</p>}
      {matching && s?.reason && <p>{s.reason}</p>}
      {onRetry && <button className="btn ghost" onClick={onRetry}>{t("Retry confirmation")}</button>}
      {state.mismatch && <NativeRecovery jobId={jobId} />}
      {report && !ready && (verified?.text || verified?.json) && <p className="note">{t("Verified partial report. Completion is not confirmed yet.")}</p>}
      {!!report?.issues.length && <ul className="dots">{report.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>}
    </div>
    {report && verified && s && input && <ReportView f={verified} events={eventsOf(s.body!)} title={t("Swarm report")} requestId={input.requestId} onchain={s.completion} reportLang={reportLangOf(s.body!)} deliveredAtMs={input.deliveredAtMs} />}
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
