import { useEffect, useMemo, useRef, useState } from "react";
import { formatEther } from "viem";
import { CHAIN_ID, errText, publicClient, short } from "./config";
import { liveSlip, recheckForPayment, SCHEDULE_TTL, useSlip } from "./games";
import { getLang, useT } from "./i18n";
import { NativeBodyLimitError, nativeJobBody } from "./native/body";
import { nativeOrdersOf, type NativeOrder } from "./native/orders";
import { quoteNativePayment, reopenNativePayment, submitNativePayment, validateNativeBody } from "./native/payment";
import { NATIVE_RESEARCH_OPEN } from "./native/policy";
import { jobBody, selectionIdOfBody } from "./orders";
import { cleanQuestion, useQuestion } from "./prefs";
import { getFeedback } from "./swarm";
import { useDialog, useWallet } from "./wallet";

type Props = { onClose: () => void; onSubmitted: (txHash: string) => void };
type Quote = Awaited<ReturnType<typeof quoteNativePayment>>;
/** A customer error: a catalogue key and the values its placeholders take. */
type Problem = { key: string; values?: Record<string, number> };
const problemOf = (error: unknown): Problem =>
  error instanceof NativeBodyLimitError ? { key: error.template, values: error.values } : { key: errText(error) };

export function NativeCheckout({ onClose, onSubmitted }: Props) {
  const t = useT();
  const games = useSlip();
  const question = cleanQuestion(useQuestion());
  const lang = getLang();
  const { address, balance, ethBalance, chainId, client, openSheet, switchChain, refresh } = useWallet();
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [historical, setHistorical] = useState("");
  const [quoted, setQuote] = useState<{ payer: string; body: string; version: number; value: Quote } | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoteVersion, reloadQuote] = useState(0);
  const [saved, setSaved] = useState<NativeOrder[]>([]);
  const [storageError, setStorageError] = useState("");
  // Saved orders for this selection whose request transaction is known to have reverted (the payment code retries those).
  const [reverted, setReverted] = useState<ReadonlySet<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const mounted = useRef(false);
  useDialog(box);

  const selection = useMemo(() => {
    if (games.length < 1 || games.length > 14 || new Set(games.map((g) => g.key)).size !== games.length ||
        games.some((g) => !Number.isFinite(Date.parse(g.start)))) return null;
    try {
      const feedback = getFeedback();
      const legacy = jobBody(games, question, feedback, lang);
      const body = nativeJobBody(games, question, feedback, lang);
      validateNativeBody(body);
      if (selectionIdOfBody(body) !== legacy.slipId) {
        throw new Error("The research request does not match the selected events and question.");
      }
      return { body, slipId: legacy.slipId, legacyId: legacy.legacyId, feedback, error: null as Problem | null };
    } catch (error) {
      return { body: "", slipId: null, legacyId: null, feedback: "", error: problemOf(error) };
    }
  }, [games, question, lang]);

  const current = useRef({ address, client, chainId, adult, games, question, lang, selection });
  current.current = { address, client, chainId, adult, games, question, lang, selection };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const body = selection?.body ?? "";
  const quote = quoted && quoted.payer === address && quoted.body === body && quoted.version === quoteVersion ? quoted.value : null;
  useEffect(() => {
    let active = true;
    setQuote(null);
    setQuoteError("");
    if (NATIVE_RESEARCH_OPEN && address && body) {
      quoteNativePayment(address, body).then(
        (value) => { if (active) setQuote({ payer: address, body, version: quoteVersion, value }); },
        (error) => { if (active) setQuoteError(errText(error)); },
      );
    }
    return () => { active = false; };
  }, [address, body, quoteVersion]);

  useEffect(() => {
    setHistorical("");
    setMessage("");
    function readSaved() {
      try { setSaved(address ? nativeOrdersOf(address) : []); setStorageError(""); }
      catch (error) { setSaved([]); setStorageError(errText(error)); }
    }
    readSaved();
    addEventListener("storage", readSaved);
    return () => removeEventListener("storage", readSaved);
  }, [address, body]);

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !sending.current && !document.querySelector(".wallet-sheet")) onClose();
    }
    addEventListener("keydown", escape);
    return () => removeEventListener("keydown", escape);
  }, [onClose]);

  // An earlier order for this exact selection is still open unless its request is known to have reverted.
  const sameSelection = saved.filter((order) => !!selection?.slipId && order.slipId === selection.slipId);
  const sameKey = sameSelection.map((order) => order.txHash).join(",");
  useEffect(() => {
    let active = true;
    setReverted(new Set());
    const hashes = sameKey ? sameKey.split(",") as `0x${string}`[] : [];
    Promise.all(hashes.map((hash) => publicClient.getTransactionReceipt({ hash }).then(
      (receipt) => receipt.status === "reverted" && receipt.from.toLowerCase() === address?.toLowerCase() ? hash : null,
      () => null,
    ))).then((found) => {
      if (active) setReverted(new Set(found.filter((hash): hash is `0x${string}` => !!hash)));
    });
    return () => { active = false; };
  }, [sameKey, address]);
  const unresolved = sameSelection.find((order) => !reverted.has(order.txHash));

  const eligible = !!selection?.slipId && liveSlip(games).length === games.length;
  const shortImd = !!quote && (balance ?? quote.balance) < quote.amount;
  const shortGas = !!quote && (ethBalance ?? quote.eth) < quote.gas;
  const canPay = NATIVE_RESEARCH_OPEN && !!address && !!client && chainId === CHAIN_ID && adult &&
    eligible && !!quote && quote.amount > 0n && !shortImd && !shortGas && !storageError && !historical && !unresolved;

  async function openEarlier(order: NativeOrder) {
    if (sending.current || order.payer.toLowerCase() !== address?.toLowerCase()) return;
    sending.current = true;
    setBusy(true);
    try {
      const hash = await reopenNativePayment(order.payer, order.slipId, order.txHash).catch(() => order.txHash);
      if (mounted.current && current.current.address === address) onSubmitted(hash);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function pay() {
    if (!canPay || sending.current || !address || !client || !quote || !selection?.slipId || !selection.legacyId) return;
    sending.current = true;
    setBusy(true);
    setMessage("");
    let checkedAt = 0;
    const selected = JSON.stringify(games);

    function assertCurrent() {
      const latest = current.current;
      if (!mounted.current || latest.address !== address || latest.client !== client || latest.chainId !== CHAIN_ID ||
          !latest.adult || JSON.stringify(latest.games) !== selected || latest.question !== question ||
          latest.lang !== lang || latest.selection?.body !== body) {
        throw new Error("The wallet or selection changed. Review checkout again.");
      }
      if (liveSlip(games).length !== games.length) {
        throw new Error("The event selection needs a fresh schedule check. Review it again.");
      }
    }

    try {
      const result = await submitNativePayment({
        payer: address, slipId: selection.slipId, legacyId: selection.legacyId,
        body, amount: quote.amount, wallet: client, assertCurrent,
        assertFresh() {
          if (!checkedAt || Date.now() - checkedAt >= SCHEDULE_TTL) {
            throw new Error("The event selection needs a fresh schedule check. Review it again.");
          }
        },
        async checkSchedule() {
          const checked = await recheckForPayment(games);
          if (checked.status === "unavailable") throw new Error("The schedule could not be verified. Try again.");
          if (checked.changed || nativeJobBody(checked.eligible, question, selection.feedback, lang) !== body) {
            throw new Error("The schedule or odds changed. Review the selection before paying.");
          }
          checkedAt = Date.now();
          assertCurrent();
        },
      });
      if (result.kind === "price") {
        setQuote(null);
        reloadQuote((v) => v + 1);
        setMessage("The Intake price changed. Review the new quote and choose Pay again.");
      } else if (result.kind === "historical") {
        setHistorical(result.href);
      } else {
        setMessage("Confirmation pending on Ethereum.");
        onSubmitted(result.txHash);
      }
    } catch (error) {
      setMessage(errText(error));
    } finally {
      sending.current = false;
      setBusy(false);
      refresh();
      // A wallet error or an approval changes what the quote said (for example the allowance); read it again.
      if (mounted.current) reloadQuote((v) => v + 1);
      try { setSaved(nativeOrdersOf(current.current.address ?? "")); }
      catch (error) { setStorageError(errText(error)); }
    }
  }

  return (
    <div className="sheet-bg" onClick={() => !sending.current && onClose()}>
      <div ref={box} tabIndex={-1} className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="native-checkout-heading" onClick={(event) => event.stopPropagation()}>
        <div className="sheet-head">
          <h2 id="native-checkout-heading">{t("Research checkout")}</h2>
          <button className="x" aria-label={t("Close")} onClick={onClose} disabled={busy}>×</button>
        </div>
        {games.length > 0 && <ul className="sel-list">{games.map((game) => <li key={game.key}>{game.label}</li>)}</ul>}
        {quote && <dl className="facts">
          <div><dt>{t("Swarm research fee")}</dt><dd className="num">{quote.amount > 0n ? `${formatEther(quote.amount)} IMD` : t("Unavailable")}</dd></div>
          <div><dt>{t("Ethereum gas, estimated, paid to the network")}</dt><dd className="num">{formatEther(quote.gas)} ETH</dd></div>
        </dl>}
        {saved.length > 0 && <section aria-labelledby="native-orders-heading">
          <h3 id="native-orders-heading">{t("Earlier requests from this wallet")}</h3>
          <ul className="sel-list">{saved.map((order) => <li key={order.txHash}>
            <button className="btn ghost small" disabled={busy} onClick={() => openEarlier(order)}>
              {t("Open request {x}", { x: short(order.txHash) })}
            </button>
          </li>)}</ul>
        </section>}
        {historical && <p role="status">
          {t("An earlier order exists for this selection.")} <a href={historical} onClick={onClose}>{t("Open earlier order")}</a>
        </p>}
        {message && <p className="note" role="status">{t(message)}</p>}
        {storageError ? <p className="note err" role="alert">{t(storageError)}</p>
          : selection?.error && <p className="note err" role="alert">{t(selection.error.key, selection.error.values)}</p>}
        {!NATIVE_RESEARCH_OPEN ? <p className="note" role="status">{t("New research purchases are paused.")}</p>
          : !address ? <button className="btn primary block" onClick={() => openSheet(true)}>{t("Connect a wallet to pay")}</button>
          : chainId !== CHAIN_ID ? <button className="btn primary block" onClick={switchChain}>{t("Switch to Ethereum")}</button>
          : <>
            {!eligible && <p className="note">{t("Select 1 to 14 events that are still open for research.")}</p>}
            {!quote && body && !quoteError && <p role="status">{t("Verifying the Swarm price on Ethereum…")}</p>}
            {(quoteError || quote?.amount === 0n) && <p className="note err" role="alert">
              {t(quoteError || "The Intake has no IMD quote for this request.")}
              {" "}<button className="btn ghost small" onClick={() => reloadQuote((v) => v + 1)}>{t("Retry")}</button>
            </p>}
            {shortImd && <p className="note err">{t("Your wallet has insufficient IMD.")} <a href="#/swap" onClick={onClose}>{t("Buy IMD")}</a></p>}
            {shortGas && <p className="note err">{t("Your wallet has insufficient ETH for estimated gas.")}</p>}
            {eligible && !historical && unresolved && <p role="status">
              {t("An earlier order exists for this selection.")}
              {" "}<button className="btn primary small" disabled={busy} onClick={() => openEarlier(unresolved)}>
                {t("Open request {x}", { x: short(unresolved.txHash) })}
              </button>
            </p>}
            {eligible && !historical && <>
              <label className="check">
                <input type="checkbox" checked={adult} disabled={busy} onChange={(event) => setAdult(event.target.checked)} />
                {" "}{t("I am of legal age where I live and understand the report is analysis, not a guarantee.")}
              </label>
              {!unresolved && quote && quote.amount > 0n && quote.allowance < quote.amount && <p className="fine">{t("Your wallet will first ask you to approve the quoted IMD amount.")}</p>}
              <button className="btn primary block" disabled={!canPay || busy} onClick={pay}>
                {busy ? t("Checking Ethereum and waiting for your wallet…")
                  : quote && quote.amount > 0n ? t("Pay {p} IMD and start research", { p: formatEther(quote.amount) }) : t("Pay in IMD")}
              </button>
            </>}
          </>}
      </div>
    </div>
  );
}
