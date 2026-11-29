import { useEffect, useRef, useState } from "react";
import { formatEther, type Hash } from "viem";
import { CHAIN_ID, PAID_RESEARCH_OPEN, IMD, INTAKE, JOB_ACTION, PRICE, SPLIT_VERSION, SWARM_SHARE, checkSplit, erc20Abi, errText, etherscan, intakeAbi, legsFor, publicClient, short, type LegStep } from "./config";
import { liveSlip, useSlip, clearSlip, removeKey, useSchedule } from "./games";
import { setQuestion, useQuestion } from "./prefs";
import { getFeedback } from "./swarm";
import { anySent, hasOpenHash, okField, txField, discardUnseen, findOnchainDuplicate, needsReconciliation, getOrder, imdMoved, jobBody, nonceOf, reconcileOrder, requestReceiptOk, requestedIn, saveOrder, type Order, type StepId } from "./orders";
import { fmt, useDialog, useWallet } from "./wallet";
import { getLang, tr, useT } from "./i18n";

type Check = { ok: boolean; note: string; vars?: Record<string, string>; price?: bigint };
/** Reads the Intake's live price for job.open in IMD: 0.50 IMD must cover it, or payment stays closed. */
export async function verifySwarmBudget(): Promise<Check> {
  try {
    // Bounded: if Ethereum cannot be read within 25 s, payment stays closed and the dialog says so instead of spinning.
    const [price, dec, sym] = await Promise.race([Promise.all([
      publicClient.readContract({ address: INTAKE, abi: intakeAbi, functionName: "priceOf", args: [JOB_ACTION, IMD] }),
      publicClient.readContract({ address: IMD, abi: erc20Abi, functionName: "decimals" }),
      publicClient.readContract({ address: IMD, abi: erc20Abi, functionName: "symbol" }),
    ]), new Promise<never>((_, no) => setTimeout(() => no(new Error(tr("Ethereum did not answer within 25 seconds. Close and reopen checkout to try again; nothing was charged."))), 25_000))]);
    if (dec !== 18 || sym !== "IMD") return { ok: false, note: "The IMD token did not verify (decimals or symbol changed). Payment is paused." };
    if (price === 0n) return { ok: false, note: "The Intake is not selling Swarm jobs for IMD right now. Payment is paused." };
    if (price > SWARM_SHARE) return { ok: false, price, note: "The Swarm Intake now charges more per job ({p} IMD) than this analysis can fund, so payment is paused and nothing can be charged.", vars: { p: formatEther(price) } };
    return { ok: true, price, note: "Verified on Ethereum just now: the IMD token checks out and the Swarm Intake accepts this job at its current price." };
  } catch (e) { return { ok: false, note: "The Swarm price could not be read: {e}", vars: { e: tr(errText(e)) } }; }
}

const PENDING = "An earlier transaction from this payment is still waiting for its block. Nothing more is sent until it confirms; try again in a minute.";
const UNKNOWN = "Ethereum could not be read to verify an earlier transaction from this payment, so its hash is kept and nothing was sent. Retry the check in a minute.";
const UNSEEN = "Ethereum does not know an earlier transaction from this payment yet, and nothing proves it was dropped, so its hash is kept and nothing was sent. If your wallet still shows it pending, wait. Only if you cancelled or rejected it in your wallet, discard it below.";
type Unverified = { step: StepId; state: "unknown" | "unseen" }[];
const DISCARD: Record<StepId, string> = { swarm: "I cancelled the Swarm request in my wallet: discard its hash", dev: "I cancelled the second payment transfer in my wallet: discard its hash", dev2: "I cancelled the third payment transfer in my wallet: discard its hash", burn: "I cancelled the final payment transfer in my wallet: discard its hash" };
type Step = "approve" | "swarm" | LegStep;
/** Step labels per split version: 4 payments under version 2, 3 under the older version 1. */
const LABELS: Record<number, Record<Step, string>> = {
  2: { approve: "Allow the Swarm Intake to take its part of the payment, nothing more", swarm: "Open the Swarm research job (payment 1 of 4)", dev: "Complete payment (2 of 4)", dev2: "Complete payment (3 of 4)", burn: "Complete payment (4 of 4)" },
  1: { approve: "Allow the Swarm Intake to take its part of the payment, nothing more", swarm: "Open the Swarm research job (payment 1 of 3)", dev: "Complete payment (2 of 3)", dev2: "Complete payment (2 of 3)", burn: "Complete payment (3 of 3)" },
};
const FAILED: Record<number, Record<LegStep, string>> = {
  2: { dev: "Payment 2 of 4 did not verify.", dev2: "Payment 3 of 4 did not verify.", burn: "Payment 4 of 4 did not verify." },
  1: { dev: "Payment 2 of 3 did not verify.", dev2: "Payment 2 of 3 did not verify.", burn: "Payment 3 of 3 did not verify." },
};

export function Checkout({ onClose, onPaid }: { onClose: () => void; onPaid: (slipId: string) => void }) {
  const t = useT();
  const slip = liveSlip(useSlip());
  const { address, chainId, balance, client, openSheet, switchChain, refresh, wallet } = useWallet();
  const [check, setCheck] = useState<Check | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [allowance, setAllowance] = useState<bigint | null>(null);
  const [busy, setBusy] = useState<Step | "dup" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [adult, setAdult] = useState(false);
  const [gas, setGas] = useState<bigint | null>(null);
  const [unseen, setUnseen] = useState<StepId[]>([]);
  /** Same-amount transfers without a request id found after this selection's earlier request: reconcile before sending more. */
  const [legacy, setLegacy] = useState<Hash[]>([]);
  // Eligibility is rechecked against the current ESPN schedule (refreshed on a timer and on focus) before anything is paid.
  const sched = useSchedule();
  const lock = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  useDialog(box);
  const question = useQuestion();
  const job = jobBody(slip, question, getFeedback(), getLang());

  useEffect(() => { verifySwarmBudget().then(setCheck); publicClient.getGasPrice().then(setGas).catch(() => {}); }, []);
  useEffect(() => {
    if (!address) return;
    const saved = getOrder(job.slipId, address, job.legacyId) ?? null;
    setOrder(saved);
    // A saved hash is not a payment: re-read every one from its receipt before showing a step as done.
    if (saved && hasOpenHash(saved)) {
      reconcileOrder(saved).then(({ order: n, pending, unverified }) => { saveOrder(n); setOrder(n); note(pending.length > 0, unverified); }).catch(() => setMsg(UNKNOWN));
    }
    publicClient.readContract({ address: IMD, abi: erc20Abi, functionName: "allowance", args: [address, INTAKE] }).then(setAllowance).catch(() => {});
  }, [address, job.slipId]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && !busy && !document.querySelector(".wallet-sheet") && onClose(); /* the wallet sheet on top closes first */ addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [busy, onClose]);

  const legs = legsFor(order);
  const version = legs.length === 3 ? 2 : 1;
  const LABEL = LABELS[version];
  const paidSoFar = (order?.requestOk ? SWARM_SHARE : 0n) + legs.reduce((s, l) => s + (order?.[okField(l.step)] ? l.amount : 0n), 0n);
  const owed = PRICE - paidSoFar;
  const short_ = balance !== null && balance < owed;
  const steps: Step[] = ["approve", "swarm", ...legs.map((l) => l.step)];
  const pendingOf = (s: Step) => (s === "approve" ? false : s === "swarm" ? !!order?.requestTx && !order.requestOk : !!order?.[txField(s)] && !order[okField(s)]);
  const doneOf = (s: Step) => s === "approve" ? !!order?.requestOk || (allowance ?? 0n) >= SWARM_SHARE : s === "swarm" ? !!order?.requestOk : !!order?.[okField(s)];
  const next = steps.find((s) => !doneOf(s));
  const changed = sched.data ? slip.filter((g) => !sched.data!.failed.includes(g.league.name) && !sched.data!.events.some((e) => e.key === g.key && Date.parse(e.start) === Date.parse(g.start))) : [];
  const blocked = !checkSplit(legs) || !sched.data || changed.length > 0 || legacy.length > 0 || !PAID_RESEARCH_OPEN || !check?.ok || !address || chainId !== CHAIN_ID || short_ || !adult || slip.length === 0;
  // Gas: approve ~46k, Intake.request ~90k + 16 gas per body byte + 2.1k per 32 bytes stored in the log, three transfers ~40k each.
  const gasUnits = (next === "approve" ? 46_000n : 0n) + (order?.requestOk ? 0n : 90_000n + BigInt(job.body.length) * 25n) + legs.reduce((s, l) => s + (order?.[okField(l.step)] ? 0n : 40_000n), 0n);

  /** Says why nothing was sent, and lists the never-seen hashes the visitor may discard. Returns true when sending must stop. */
  function note(pending: boolean, unverified: Unverified) {
    setUnseen(unverified.filter((u) => u.state === "unseen").map((u) => u.step));
    if (pending) { setMsg(PENDING); return true; }
    if (unverified.some((u) => u.state === "unknown")) { setMsg(UNKNOWN); return true; }
    if (unverified.length) { setMsg(UNSEEN); return true; }
    return false;
  }
  function discard(step: StepId) {
    if (!order) return;
    const n = discardUnseen(order, step); saveOrder(n); setOrder(n); setUnseen((u) => u.filter((x) => x !== step)); setMsg(null);
  }
  const ask = (h: Hash) => (client!.request as unknown as (a: { method: string; params: unknown[] }) => Promise<unknown>)({ method: "eth_getTransactionByHash", params: [h] });

  async function run() {
    if (!PAID_RESEARCH_OPEN || lock.current || !client || !address || blocked) return;
    lock.current = true; setMsg(null);
    let o: Order = order ?? { slipId: job.slipId, payer: address, games: job.games, createdAt: Date.now(), split: SPLIT_VERSION };
    const save = (p: Partial<Order>) => { o = { ...o, ...p }; saveOrder(o); setOrder(o); };
    try {
      // 1. Every hash saved before a reload is re-read from Ethereum. Pending stays pending; reverted or dropped is cleared.
      if (hasOpenHash(o)) {
        setBusy("dup");
        // A lookup that fails rejects here: the saved hashes stay as they are and nothing is sent.
        const { order: n, pending, unverified } = await reconcileOrder(o).catch(() => { throw new Error(UNKNOWN); });
        save(n);
        if (note(pending.length > 0, unverified)) return;
      }
      // 2. The same selection already paid from this wallet, in any earlier transaction, is never paid again.
      if (!o.requestOk) {
        setBusy("dup");
        const dup = await findOnchainDuplicate(address, job.slipId, job.legacyId).catch((e) => { throw new Error(tr("Earlier payments could not be checked, so nothing was charged. {e}", { e: tr(errText(e)) })); });
        if (dup) {
          // The split the earlier request was paid under decides which legs it still owes; recovered legs are never sent again.
          const found: Partial<Order> = { split: dup.split ?? o.split ?? SPLIT_VERSION };
          for (const s of ["dev", "dev2", "burn"] as const) { const h = dup[txField(s)]; if (h && !o[okField(s)]) { found[txField(s)] = h; found[okField(s)] = true; } }
          save({ requestTx: dup.tx, requestId: dup.requestId, requestOk: true, ...found });
          setMsg(tr("This selection was already paid from this wallet. It was not charged again."));
          // A same-amount transfer that names no request cannot prove this analysis is paid, and cannot be ruled out either: nothing more is sent.
          const open = needsReconciliation(dup).filter((s) => legsFor(o).some((l) => l.step === s) && !o[okField(s)]);
          if (open.length) { setLegacy(open.flatMap((s) => dup.legacy[s])); return; }
        }
      }
      if (!o.requestOk) {
        const al = await publicClient.readContract({ address: IMD, abi: erc20Abi, functionName: "allowance", args: [address, INTAKE] });
        if (al < SWARM_SHARE) {
          setBusy("approve");
          const h = await client.writeContract({ chain: client.chain, account: address, address: IMD, abi: erc20Abi, functionName: "approve", args: [INTAKE, SWARM_SHARE] });
          save({ approveTx: h });
          const r = await publicClient.waitForTransactionReceipt({ hash: h });
          if (r.status !== "success") throw new Error(tr("The approval reverted."));
          setAllowance(SWARM_SHARE);
        }
        setBusy("swarm");
        const fresh = await verifySwarmBudget();
        if (!fresh.ok) throw new Error(tr(fresh.note, fresh.vars));
        const h = await client.writeContract({ chain: client.chain, account: address, address: INTAKE, abi: intakeAbi, functionName: "request",
          args: [JOB_ACTION, `0x${Array.from(new TextEncoder().encode(job.body), (b) => b.toString(16).padStart(2, "0")).join("")}`, { target: "0x0000000000000000000000000000000000000000", selector: "0x00000000" }, IMD, SWARM_SHARE] });
        save({ requestTx: h, requestOk: false });
        nonceOf(h, ask).then((nc) => nc !== undefined && save({ nonces: { ...o.nonces, swarm: nc } }));
        const r = await publicClient.waitForTransactionReceipt({ hash: h });
        if (r.status !== "success" || !requestedIn(r)) { save({ requestTx: undefined }); throw new Error(tr("The Swarm request reverted. Nothing else was charged.")); }
        if (!(await requestReceiptOk(r, address))) throw new Error(tr("The Swarm payment did not verify on-chain. Nothing else was charged."));
        save({ requestId: requestedIn(r)!.args.requestId as Hash, requestOk: true });
      }
      // 3. Only now, with the Swarm job confirmed, the wallet 1, wallet 2 and burn transfers, each for its fixed amount.
      if (!o.requestOk) throw new Error(tr("The Swarm job is not confirmed, so nothing else was sent."));
      const plan = legsFor(o);
      if (!checkSplit(plan)) throw new Error(tr("The payment split did not verify, so nothing else was sent."));
      for (const { step, to, amount: amt } of plan) {
        const field = txField(step), ok = okField(step);
        if (o[ok]) continue;
        setBusy(step);
        // The request id rides after the transfer arguments, so the transaction itself says which analysis it pays for.
        const h = await client.writeContract({ chain: client.chain, account: address, address: IMD, abi: erc20Abi, functionName: "transfer", args: [to, amt], ...(o.requestId ? { dataSuffix: o.requestId } : {}) });
        save({ [field]: h, [ok]: false });
        nonceOf(h, ask).then((nc) => nc !== undefined && save({ nonces: { ...o.nonces, [step]: nc } }));
        const r = await publicClient.waitForTransactionReceipt({ hash: h });
        if (r.status !== "success" || imdMoved(r, address, to) !== amt) { save({ [field]: undefined }); throw new Error(tr(FAILED[plan.length === 3 ? 2 : 1][step])); }
        save({ [ok]: true });
      }
      refresh(); clearSlip(); setQuestion("");
      onPaid(o.slipId);
    } catch (e) { setMsg(tr(errText(e))); }
    finally { setBusy(null); lock.current = false; }
  }

  return (
    <div className="sheet-bg" onClick={() => !busy && onClose()}>
      <div ref={box} tabIndex={-1} className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="co-h" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2 id="co-h">{!PAID_RESEARCH_OPEN ? t("Checkout preview") : t(slip.length === 1 ? "Pay 1 IMD for 1 event" : "Pay 1 IMD for {n} events", { n: slip.length })}</h2><button className="x" aria-label={t("Close")} onClick={onClose} disabled={!!busy}>×</button></div>
        {!PAID_RESEARCH_OPEN && <p className="note err" role="alert">{t("Paid research is paused while we verify report delivery and recovery.")} {t("Nothing can be charged. Your selection stays saved in this browser.")}</p>}
        <p className={`note${check ? (check.ok ? " ok" : " err") : ""}`} role="status">{check ? t(check.note, check.vars) : t("Verifying the Swarm price on Ethereum…")}</p>
        <dl className="facts">
          <div><dt>{t(slip.length === 1 ? "Complete analysis of 1 event" : "Complete analysis of {n} events", { n: slip.length })}</dt><dd className="num">1 IMD</dd></div>
          {job.question && <div><dt>{t("Follow-up question included")}</dt><dd>{t("no extra cost")}</dd></div>}
          <div><dt>{t("Ethereum gas, estimated, paid to the network")}</dt><dd className="num">{gas ? `${Number(formatEther(gas * gasUnits)).toFixed(5)} ETH` : "…"}</dd></div>
        </dl>
        <ol className="stages">
          {steps.map((s) => {
            const tx = s === "approve" ? order?.approveTx : s === "swarm" ? order?.requestTx : order?.[txField(s)];
            return <li key={s} className={`stage${doneOf(s) ? " done" : busy === s ? " active" : ""}`}><span className="pip" aria-hidden="true" /><span>{t(LABEL[s])}{busy === s ? ` · ${t("confirm in your wallet, then wait for the block")}` : pendingOf(s) && busy !== s ? ` · ${t("sent, not confirmed yet")}` : ""}{tx && <> · <a href={etherscan("tx", tx)} target="_blank" rel="noreferrer">tx</a></>}</span></li>;
          })}
        </ol>
        {!PAID_RESEARCH_OPEN ? <button className="btn primary block" onClick={onClose}>{t("Close preview")}</button>
          : !address ? <button className="btn primary block" onClick={() => openSheet(true)}>{t("Connect a wallet to pay")}</button>
          : chainId !== CHAIN_ID ? <button className="btn primary block" onClick={switchChain}>{t("Switch to Ethereum")}</button>
          : <>
            <p className="fine">{t("Paying from {w} {a}", { w: wallet?.info.name ?? "", a: short(address) })} · {t("balance")} <span className="num">{fmt(balance, 18, 3)} IMD</span></p>
            {short_ && <p className="note err">{t("You need {x} IMD.", { x: formatEther(owed) })} <a className="btn small primary" href="#/swap" onClick={onClose}>{t("Buy IMD")}</a></p>}
            <label className="check"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> {t("I am of legal age where I live and understand the report is analysis, not a guarantee.")}</label>
            <button className="btn primary block" disabled={blocked || !!busy} onClick={run}>
              {t(busy === "dup" ? "Checking earlier payments on Ethereum…" : busy ? "Waiting for your wallet…" : order && anySent(order) ? "Finish the remaining payment" : "Pay 1 IMD and start the Swarm")}
            </button>
          </>}
        {!sched.data && <p className="note" role="status">{t("Checking the current ESPN schedule…")}</p>}
        {changed.length > 0 && <div className="note err" role="alert"><p>{t("These events changed on the ESPN schedule (moved, finished or removed), so they cannot be paid for as selected:")} {changed.map((g) => g.label).join(", ")}</p>
          <div className="row-actions wrap-row">{changed.map((g) => <button key={g.key} className="btn ghost small" onClick={() => removeKey(g.key)}>{t("Remove {x}", { x: g.label })}</button>)}<a className="btn ghost small" href="#/picks" onClick={onClose}>{t("Select events")}</a></div></div>}
        {legacy.length > 0 && <p className="note err" role="alert">{t("An earlier transfer from this wallet does not name the request it pays for, so it cannot be matched to this analysis automatically. Nothing more was sent. Reconcile it with IdentityMD before paying the rest:")} {legacy.map((h) => <a key={h} href={etherscan("tx", h)} target="_blank" rel="noreferrer">{short(h)} </a>)}</p>}
        {msg && <p className="note err" role="alert">{t(msg)}</p>}
        {!busy && unseen.map((s) => <button key={s} className="btn ghost small" onClick={() => discard(s)}>{t(DISCARD[s])}</button>)}
        <p className="fine">{t("Your wallet asks you to confirm each transfer; together they total exactly 1 IMD plus gas. The approval covers only the Swarm job, never an unlimited amount. The rest of the payment is sent only after the Swarm job is open on Ethereum, so if the request fails nothing else is charged. The same selection is never charged twice from one wallet.")} <a href="#/how" onClick={onClose}>{t("Payment terms and disclosures")}</a></p>
      </div>
    </div>
  );
}
