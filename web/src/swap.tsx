import { useEffect, useRef, useState } from "react";
import { formatUnits, getAddress, parseUnits, type Hex } from "viem";
import { CHAIN_ID, KYBER_API, KYBER_ROUTER, TOKENS, erc20Abi, errText, etherscan, publicClient, type SwapToken } from "./config";
import { fmt, useWallet } from "./wallet";
import { tr, useT } from "./i18n";

type Summary = { tokenIn: string; tokenOut: string; amountIn: string; amountOut: string; amountInUsd: string; amountOutUsd: string; gasUsd: string; gas: string; route: { exchange: string }[][]; extraFee?: { feeAmount: string } };
type Quote = { summary: Summary; router: string; at: number };

/** Non-custodial swaps through the KyberSwap aggregator: live routing over real pools, no platform fee added. */
export function Swap() {
  const t = useT();
  const { address, chainId, client, openSheet, switchChain, refresh, ethBalance } = useWallet();
  const [from, setFrom] = useState<SwapToken>(TOKENS[0]);
  const [to, setTo] = useState<SwapToken>(TOKENS[1]);
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(0.5);
  const [q, setQ] = useState<Quote | null>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [bal, setBal] = useState<bigint | null>(null);
  const [allow, setAllow] = useState<bigint | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);
  const seq = useRef(0);

  let amt: bigint | null = null;
  try { amt = amount && Number(amount) > 0 ? parseUnits(amount, from.decimals) : null; } catch { amt = null; }

  useEffect(() => {
    if (!address) { setBal(null); setAllow(null); return; }
    if (from.native) { setBal(ethBalance); setAllow(null); return; }
    Promise.all([
      publicClient.readContract({ address: from.address, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      publicClient.readContract({ address: from.address, abi: erc20Abi, functionName: "allowance", args: [address, KYBER_ROUTER] }),
    ]).then(([b, a]) => { setBal(b); setAllow(a); }).catch(() => {});
  }, [address, from, ethBalance, msg]);

  // Live quote, refreshed on input and every 15 seconds.
  useEffect(() => {
    setQ(null); setQErr(null);
    if (!amt || from.address === to.address) return;
    const id = ++seq.current;
    const get = async () => {
      setLoading(true);
      try {
        const r = await fetch(`${KYBER_API}/routes?tokenIn=${from.address}&tokenOut=${to.address}&amountIn=${amt}&gasInclude=true`, { headers: { "x-client-id": "imd-picks" } });
        const j = await r.json();
        if (id !== seq.current) return;
        if (!r.ok || j.code !== 0) throw new Error(j.message ?? tr("Quote failed ({s})", { s: r.status }));
        const s: Summary = j.data.routeSummary;
        if (getAddress(s.tokenIn) !== getAddress(from.address) || getAddress(s.tokenOut) !== getAddress(to.address)) throw new Error(tr("The route did not match the selected tokens."));
        setQ({ summary: s, router: j.data.routerAddress, at: Date.now() }); setQErr(null);
      } catch (e) { if (id === seq.current) setQErr(errText(e)); }
      finally { if (id === seq.current) setLoading(false); }
    };
    const t = setTimeout(get, 350);
    const iv = setInterval(get, 15_000);
    return () => { clearTimeout(t); clearInterval(iv); };
  }, [amt?.toString(), from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const out = q ? BigInt(q.summary.amountOut) : null;
  const minOut = out !== null ? (out * BigInt(Math.round((100 - slip) * 100))) / 10_000n : null;
  const impact = q && Number(q.summary.amountInUsd) > 0 ? ((Number(q.summary.amountInUsd) - Number(q.summary.amountOutUsd)) / Number(q.summary.amountInUsd)) * 100 : null;
  const needApprove = !from.native && amt !== null && (allow ?? 0n) < amt;
  const tooMuch = amt !== null && bal !== null && amt > bal;
  const flip = () => { setFrom(to); setTo(from); setAmount(""); };
  const pick = (side: "from" | "to", sym: string) => {
    const t = TOKENS.find((x) => x.symbol === sym)!;
    if (side === "from") { if (t.address === to.address) setTo(from); setFrom(t); } else { if (t.address === from.address) setFrom(to); setTo(t); }
  };

  async function approve() {
    if (!client || !address || !amt) return;
    setBusy("approve"); setMsg(null);
    try {
      // USDT requires a zero allowance before a new one. Approvals are always for the exact amount, never unlimited.
      if (from.symbol === "USDT" && (allow ?? 0n) > 0n) {
        const z = await client.writeContract({ chain: client.chain, account: address, address: from.address, abi: erc20Abi, functionName: "approve", args: [KYBER_ROUTER, 0n] });
        await publicClient.waitForTransactionReceipt({ hash: z });
      }
      const h = await client.writeContract({ chain: client.chain, account: address, address: from.address, abi: erc20Abi, functionName: "approve", args: [KYBER_ROUTER, amt] });
      const r = await publicClient.waitForTransactionReceipt({ hash: h });
      setMsg({ ok: r.status === "success", text: r.status === "success" ? tr("Approved exactly {x} {s}.", { x: amount, s: from.symbol }) : tr("Approval reverted."), tx: h });
    } catch (e) { setMsg({ ok: false, text: tr(errText(e)) }); }
    finally { setBusy(null); }
  }

  async function swap() {
    if (!client || !address || !q || !amt) return;
    setBusy("swap"); setMsg(null);
    try {
      const r = await fetch(`${KYBER_API}/route/build`, { method: "POST", headers: { "content-type": "application/json", "x-client-id": "imd-picks" },
        body: JSON.stringify({ routeSummary: q.summary, sender: address, recipient: address, slippageTolerance: Math.round(slip * 100), deadline: Math.floor(Date.now() / 1000) + 1200 }) });
      const j = await r.json();
      if (!r.ok || j.code !== 0) throw new Error(j.message ?? tr("Could not build the swap."));
      const d = j.data as { routerAddress: string; data: Hex; amountIn: string; amountOut: string; transactionValue?: string };
      if (getAddress(d.routerAddress) !== KYBER_ROUTER) throw new Error(tr("Unexpected router address; swap refused."));
      if (BigInt(d.amountIn) !== amt) throw new Error(tr("The built swap does not match your amount; swap refused."));
      const value = from.native ? amt : 0n;
      const h = await client.sendTransaction({ chain: client.chain, account: address, to: KYBER_ROUTER, data: d.data, value });
      setMsg({ ok: true, text: tr("Swap sent. Waiting for the block…"), tx: h });
      const rc = await publicClient.waitForTransactionReceipt({ hash: h });
      setMsg({ ok: rc.status === "success", text: rc.status === "success" ? tr("Swapped {a} {f} for about {b} {t}.", { a: amount, f: from.symbol, b: fmt(BigInt(d.amountOut), to.decimals), t: to.symbol }) : tr("The swap reverted (price moved beyond your slippage). Nothing was exchanged."), tx: h });
      setAmount(""); refresh();
    } catch (e) { setMsg({ ok: false, text: tr(errText(e)) }); }
    finally { setBusy(null); }
  }

  return (
    <section className="card swap" aria-labelledby="swap-h">
      <div className="card-head"><h2 id="swap-h">{t("Swap")}</h2><span className="fine">ETH · IMD · USDC · USDT · WETH</span></div>
      <div className="field">
        <label htmlFor="sw-in">{t("You pay")}</label>
        <div className="sw-row">
          <input id="sw-in" inputMode="decimal" autoComplete="off" placeholder="0.0" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""))} />
          <select aria-label={t("Token to pay")} value={from.symbol} onChange={(e) => pick("from", e.target.value)}>{TOKENS.map((t) => <option key={t.symbol}>{t.symbol}</option>)}</select>
        </div>
        <span className="fine">{t("Balance")} <span className="num">{fmt(bal, from.decimals)}</span> {from.symbol}{bal !== null && !from.native && <> · <button className="linkish" onClick={() => setAmount(formatUnits(bal, from.decimals))}>{t("Max")}</button></>}</span>
      </div>
      <button className="btn ghost small flip" aria-label={t("Swap direction")} onClick={flip}>↓↑</button>
      <div className="field">
        <label htmlFor="sw-out">{t("You receive, estimated")}</label>
        <div className="sw-row">
          <output id="sw-out" className="num">{loading && !q ? t("Quoting…") : out !== null ? fmt(out, to.decimals, 6) : "0.0"}</output>
          <select aria-label={t("Token to receive")} value={to.symbol} onChange={(e) => pick("to", e.target.value)}>{TOKENS.map((t) => <option key={t.symbol}>{t.symbol}</option>)}</select>
        </div>
      </div>
      <div className="field">
        <span id="sl-l">{t("Slippage tolerance")}</span>
        <div className="chips" role="group" aria-labelledby="sl-l">{[0.1, 0.5, 1, 3].map((v) => <button key={v} className="chip" aria-pressed={slip === v} onClick={() => setSlip(v)}>{v}%</button>)}</div>
      </div>
      {q && (
        <dl className="facts">
          <div><dt>{t("Rate")}</dt><dd className="num">1 {from.symbol} = {(Number(formatUnits(BigInt(q.summary.amountOut), to.decimals)) / Number(formatUnits(BigInt(q.summary.amountIn), from.decimals))).toPrecision(6)} {to.symbol}</dd></div>
          <div><dt>{t("Minimum received")}</dt><dd className="num">{fmt(minOut, to.decimals, 6)} {to.symbol}</dd></div>
          <div><dt>{t("Price impact")}</dt><dd className={`num${impact !== null && impact > 3 ? " bad" : ""}`}>{impact === null ? "—" : `${Math.max(impact, 0).toFixed(2)}%`}</dd></div>
          <div><dt>{t("Network fee")}</dt><dd className="num">${Number(q.summary.gasUsd).toFixed(2)}</dd></div>
          <div><dt>{t("Route")}</dt><dd>{t("{x} via KyberSwap", { x: [...new Set(q.summary.route.flat().map((h) => h.exchange))].join(", ") })}</dd></div>
          <div><dt>{t("Platform fee")}</dt><dd className="num">0</dd></div>
        </dl>
      )}
      {qErr && <p className="note err">{t("No route: {e}", { e: t(qErr) })}</p>}
      {impact !== null && impact > 3 && <p className="note err">{t("Price impact is above 3%. Consider a smaller amount.")}</p>}
      {!address ? <button className="btn primary block" onClick={() => openSheet(true)}>{t("Connect a wallet to swap")}</button>
        : chainId !== CHAIN_ID ? <button className="btn primary block" onClick={switchChain}>{t("Switch to Ethereum")}</button>
        : needApprove ? <button className="btn primary block" disabled={!q || tooMuch || !!busy} onClick={approve}>{busy === "approve" ? t("Confirm in wallet…") : t("Approve exactly {x} {s}", { x: amount || 0, s: from.symbol })}</button>
        : <button className="btn primary block" disabled={!q || tooMuch || !!busy} onClick={swap}>{tooMuch ? t("Not enough {s}", { s: from.symbol }) : busy === "swap" ? t("Confirm in wallet…") : q ? t("Swap {f} for {t}", { f: from.symbol, t: to.symbol }) : t("Enter an amount")}</button>}
      {msg && <p className={`note ${msg.ok ? "ok" : "err"}`} role="status">{t(msg.text)}{msg.tx && <> · <a href={etherscan("tx", msg.tx)} target="_blank" rel="noreferrer">{t("View transaction")}</a></>}</p>}
      <p className="fine">{t("Your wallet signs and sends every swap itself. IMD PICKS holds no funds and adds no fee; quotes come live from KyberSwap's aggregator over on-chain pools such as the Uniswap v4 IMD/ETH pool.")}</p>
    </section>
  );
}
