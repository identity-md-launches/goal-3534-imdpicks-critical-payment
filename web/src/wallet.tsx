import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createWalletClient, custom, formatUnits, getAddress, numberToHex, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { CHAIN, CHAIN_ID, IMD, erc20Abi, publicClient, short, errText } from "./config";
import { tr, useT } from "./i18n";

/** EIP-6963: every installed extension announces itself, so MetaMask and Rabby are listed side by side. */
export type Announced = { info: { uuid: string; name: string; icon: string; rdns: string }; provider: EIP1193Provider };
let found: Announced[] = [];
const subs = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (e: Event) => {
    const d = (e as CustomEvent<Announced>).detail;
    if (!d?.info?.uuid || !d.provider || found.some((p) => p.info.uuid === d.info.uuid)) return;
    found = [...found, d];
    subs.forEach((f) => f());
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}
/** Current EIP-6963 list, outside React (used by the interaction tests). */
export const __announced = () => found;
export const useAnnounced = () =>
  useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => found, () => found);

/** The pre-6963 injected provider, offered as "Browser wallet" only when nothing announced itself. */
const legacy = (): Announced | null => {
  const eth = (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
  return eth ? { info: { uuid: "injected", name: "Browser wallet", icon: "", rdns: "injected" }, provider: eth } : null;
};

const KEY = "imd-picks:wallet";
type Ctx = {
  wallet: Announced | null; address: Address | null; chainId: number | null; balance: bigint | null; ethBalance: bigint | null;
  client: WalletClient | null; connecting: string | null; error: string | null;
  connect: (w: Announced) => Promise<void>; disconnect: () => Promise<void>; switchChain: () => Promise<void>; refresh: () => void;
  sheet: boolean; openSheet: (v: boolean) => void;
};
const WalletCtx = createContext<Ctx | null>(null);
export const useWallet = () => useContext(WalletCtx)!;

export function WalletProvider({ children }: { children: ReactNode }) {
  const announced = useAnnounced();
  const [wallet, setWallet] = useState<Announced | null>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [ethBalance, setEth] = useState<bigint | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, openSheet] = useState(false);
  const [tick, setTick] = useState(0);

  // Reconnect silently on reload to the wallet chosen last time (eth_accounts never prompts).
  useEffect(() => {
    if (wallet) return;
    const saved = localStorage.getItem(KEY);
    if (!saved) return;
    const w = announced.find((a) => a.info.rdns === saved) ?? (saved === "injected" && announced.length === 0 ? legacy() : null);
    if (!w) return;
    w.provider.request({ method: "eth_accounts" }).then(async (acc) => {
      const a = (acc as string[])[0];
      if (!a) return;
      setWallet(w); setAddress(getAddress(a));
      setChainId(Number(await w.provider.request({ method: "eth_chainId" })));
    }).catch(() => {});
  }, [announced, wallet]);

  // Follow the chosen wallet's account and network.
  useEffect(() => {
    if (!wallet) return;
    const p = wallet.provider as EIP1193Provider & { removeListener?: (e: string, f: (...a: never[]) => void) => void };
    const onAcc = (acc: string[]) => (acc[0] ? setAddress(getAddress(acc[0])) : (setAddress(null), setWallet(null)));
    const onChain = (c: string) => setChainId(Number(c));
    p.on?.("accountsChanged", onAcc as never);
    p.on?.("chainChanged", onChain as never);
    return () => { p.removeListener?.("accountsChanged", onAcc as never); p.removeListener?.("chainChanged", onChain as never); };
  }, [wallet]);

  // Balances are read from Ethereum mainnet RPCs, not from the wallet, so they are right on any network.
  useEffect(() => {
    if (!address) { setBalance(null); setEth(null); return; }
    let live = true;
    const read = () => Promise.all([
      publicClient.readContract({ address: IMD, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      publicClient.getBalance({ address }),
    ]).then(([b, e]) => { if (live) { setBalance(b); setEth(e); } }).catch(() => {});
    read();
    const t = setInterval(read, 20_000);
    return () => { live = false; clearInterval(t); };
  }, [address, tick]);

  const client = useMemo(
    () => (wallet && address ? createWalletClient({ chain: CHAIN, transport: custom(wallet.provider), account: address }) : null),
    [wallet, address],
  );

  const connect = useCallback(async (w: Announced) => {
    setConnecting(w.info.uuid); setError(null);
    try {
      const acc = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
      if (!acc[0]) throw new Error(tr("The wallet returned no account."));
      setWallet(w); setAddress(getAddress(acc[0]));
      setChainId(Number(await w.provider.request({ method: "eth_chainId" })));
      localStorage.setItem(KEY, w.info.rdns);
      openSheet(false);
    } catch (e) { setError(`${w.info.name}: ${tr(errText(e))}`); }
    finally { setConnecting(null); }
  }, []);

  const disconnect = useCallback(async () => {
    try { await wallet?.provider.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] } as never); } catch { /* not every wallet supports revoking */ }
    localStorage.removeItem(KEY);
    setWallet(null); setAddress(null); setChainId(null);
  }, [wallet]);

  const switchChain = useCallback(async () => {
    if (!wallet) return;
    setError(null);
    try {
      await wallet.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: numberToHex(CHAIN_ID) }] });
    } catch (e) {
      if ((e as { code?: number }).code === 4902) {
        try {
          await wallet.provider.request({ method: "wallet_addEthereumChain", params: [{ chainId: numberToHex(CHAIN_ID), chainName: CHAIN.name, nativeCurrency: CHAIN.nativeCurrency, rpcUrls: ["https://ethereum-rpc.publicnode.com"], blockExplorerUrls: ["https://etherscan.io"] }] });
        } catch (e2) { setError(tr(errText(e2))); }
      } else setError(tr(errText(e)));
    }
  }, [wallet]);

  const value: Ctx = { wallet, address, chainId, balance, ethBalance, client, connecting, error, connect, disconnect, switchChain, refresh: () => setTick((t) => t + 1), sheet, openSheet };
  return <WalletCtx.Provider value={value}>{children}<ConnectSheet /></WalletCtx.Provider>;
}

export const fmt = (v: bigint | null, dec = 18, max = 4) => (v === null ? "…" : Number(formatUnits(v, dec)).toLocaleString(undefined, { maximumFractionDigits: max }));

/** Phones have no extensions: open this page inside the wallet's own browser (vendor-documented links). */
const OPEN_IN = [
  { id: "metamask", name: "MetaMask", href: (u: string) => `https://link.metamask.io/dapp/${u.replace(/^https?:\/\//, "")}` },
  { id: "coinbase", name: "Coinbase Wallet", href: (u: string) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(u)}` },
];
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && !(window as unknown as { ethereum?: unknown }).ethereum;

// V9.1: native <summary> controls (the expandable payment terms) are focusable and must be part of the wrap.
const FOCUSABLE = 'a[href],summary,button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
/**
 * Modal behaviour for a sheet: focus moves into it, Tab and Shift+Tab wrap inside it, everything else on the
 * page is made inert while it is open, and focus returns to the trigger when it closes.
 */
// The element focused before the current one: autoFocus inside a sheet moves focus before its effect runs.
let focusPrev: HTMLElement | null = null, focusCur: HTMLElement | null = null;
if (typeof document !== "undefined") document.addEventListener("focusin", (e) => { if (e.target !== focusCur) { focusPrev = focusCur; focusCur = e.target as HTMLElement; } }, true);
export function useDialog(ref: RefObject<HTMLElement>, open = true) {
  useEffect(() => {
    const box = ref.current;
    if (!open || !box) return;
    // The trigger is remembered on the dialog node, so a re-run of this effect cannot replace it with a control inside the sheet.
    const mem = box as HTMLElement & { _back?: HTMLElement | null };
    if (!mem._back?.isConnected) mem._back = box.contains(document.activeElement) ? (focusPrev && !box.contains(focusPrev) ? focusPrev : null) : (document.activeElement as HTMLElement | null);
    const back = mem._back;
    const layer = box.closest(".sheet-bg") ?? box;
    const root = document.getElementById("root");
    const made: Element[] = [];
    for (const el of [...(root?.children ?? []), ...document.body.children]) {
      if (el === root || el.contains(layer) || el.hasAttribute("inert")) continue;
      el.setAttribute("inert", ""); made.push(el);
    }
    const items = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => !e.closest("[inert]") && e.getClientRects().length);
    if (!box.contains(document.activeElement)) (box.querySelector<HTMLElement>("[autofocus]") ?? items()[0] ?? box).focus();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const f = items();
      if (!f.length) { e.preventDefault(); return; }
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
    };
    box.addEventListener("keydown", key);
    return () => { box.removeEventListener("keydown", key); made.forEach((el) => el.removeAttribute("inert")); setTimeout(() => { if (back?.isConnected && !back.closest("[inert]")) back.focus(); }, 0); };
  }, [ref, open]);
}

function ConnectSheet() {
  const t = useT();
  const { sheet, openSheet, connect, connecting, error } = useWallet();
  const announced = useAnnounced();
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, sheet);
  useEffect(() => {
    if (!sheet) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && openSheet(false);
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [sheet, openSheet]);
  if (!sheet) return null;
  const rows = announced.length ? announced : [legacy()].filter((x): x is Announced => !!x);
  const phone = isPhone();
  return (
    <div className="sheet-bg" onClick={() => openSheet(false)}>
      <div ref={box} tabIndex={-1} className="sheet wallet-sheet" role="dialog" aria-modal="true" aria-labelledby="ws-h" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2 id="ws-h">{t("Connect a wallet")}</h2><button className="x" aria-label={t("Close")} autoFocus onClick={() => openSheet(false)}>×</button></div>
        {rows.map((w) => (
          <button key={w.info.uuid} className="row wrow" onClick={() => connect(w)} disabled={!!connecting}>
            <span className="ic">{w.info.icon ? <img src={w.info.icon} width={28} height={28} alt="" /> : <span className="dot" aria-hidden="true" />}</span>
            <span>{w.info.name}{connecting === w.info.uuid ? ` · ${t("confirm in wallet…")}` : ""}</span>
          </button>
        ))}
        {phone && OPEN_IN.map((o) => (
          <a key={o.id} className="row wrow" href={o.href(location.href)}><span className="ic"><span className="dot" aria-hidden="true" /></span><span>{t("Open in {x}", { x: o.name })}</span></a>
        ))}
        {!rows.length && !phone && <p className="note">{t("No wallet extension found. Install")} <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">MetaMask</a> {t("or")} <a href="https://rabby.io/" target="_blank" rel="noreferrer">Rabby</a>{t(", then reload.")}</p>}
        {error && <p className="note err" role="alert">{error}</p>}
        <p className="fine">{t("IMD PICKS never asks for a seed phrase or private key, and never asks for an unlimited approval.")}</p>
      </div>
    </div>
  );
}

/** Header control: Connect, Switch to Ethereum, or the address with balance and Disconnect. */
export function AccountControl() {
  const t = useT();
  const { address, chainId, balance, wallet, openSheet, disconnect, switchChain } = useWallet();
  const [menu, setMenu] = useState(false);
  if (!address) return <button className="btn primary acct" onClick={() => openSheet(true)}>{t("Connect")}</button>;
  // Narrow headers show only "Ethereum"; the accessible name keeps the full action. Checkout and Swap keep the full label.
  if (chainId !== CHAIN_ID) return <button className="btn primary acct" aria-label={t("Switch to Ethereum")} onClick={switchChain}><span className="acct-long" aria-hidden="true">{t("Switch to Ethereum")}</span><span className="acct-short" aria-hidden="true">Ethereum</span></button>;
  return (
    <div className="acct-wrap">
      <button className="btn ghost acct" aria-expanded={menu} onClick={() => setMenu(!menu)}>
        {wallet?.info.icon && <img src={wallet.info.icon} width={18} height={18} alt="" />}
        <span className="num">{fmt(balance, 18, 2)} IMD</span><span className="muted">{short(address)}</span>
      </button>
      {menu && (
        <div className="acct-menu" role="menu">
          <p className="fine">{wallet?.info.name} · Ethereum</p>
          <a role="menuitem" href={`https://etherscan.io/address/${address}`} target="_blank" rel="noreferrer">{t("View on Etherscan")}</a>
          <button role="menuitem" className="btn ghost small" onClick={() => { setMenu(false); openSheet(true); }}>{t("Change wallet")}</button>
          <button role="menuitem" className="btn ghost small" onClick={() => { setMenu(false); disconnect(); }}>{t("Disconnect")}</button>
        </div>
      )}
    </div>
  );
}
