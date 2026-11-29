import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { IMD, etherscan, short } from "./config";
import { LANGS, setLang, useLang, useT, type Lang } from "./i18n";
import { GameCard, GamesList, Matchup, Slip, SPORTS, liveSlip, noVig, pct, timeFmt, toggle, tooSoon, useSchedule, useSlip } from "./games";
import { NativeCheckout } from "./checkout";
import { NATIVE_RESEARCH_OPEN } from "./native/policy";
import { NativeResearch, parseNativeRoute } from "./native/view";
import { Swap } from "./swap";
import { Admin, Dashboard, HomePerformance, How, MyResearch, ReadFailed, Record, ResearchIndex, ResearchView, shareHash } from "./pages";
import { scanAnalyses, type Analysis } from "./swarm";
import { AccountControl, WalletProvider } from "./wallet";

const NAV = [
  { hash: "#/", label: "Home" }, { hash: "#/sports", label: "Sports" }, { hash: "#/picks", label: "My Picks" }, { hash: "#/mine", label: "My Research" },
  { hash: "#/record", label: "Track Record" }, { hash: "#/swap", label: "Swap" }, { hash: "#/how", label: "How It Works" },
];
/** Old links keep working. The public Token Economy page is gone; its accounting lives at the restricted #/admin. */
const ALIAS: Record<string, string> = { "#/history": "#/mine", "#/dashboard": "#/mine", "#/safe": "#/how", "#/economy": "#/" };
const HIDDEN = ["#/research", "#/admin"];
const useHash = () => {
  const [h, set] = useState(location.hash || "#/");
  useEffect(() => {
    const f = () => { set(location.hash || "#/"); scrollTo(0, 0); requestAnimationFrame(() => document.getElementById("main")?.focus({ preventScroll: true })); };
    addEventListener("hashchange", f); return () => removeEventListener("hashchange", f);
  }, []);
  return ALIAS[h] ?? h;
};

export function Mark({ size = 30 }: { size?: number }) {
  // Original mark: a rising probability curve breaking out of a frame, the "beyond the odds" moment.
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="2" y="2" width="60" height="60" rx="18" fill="#111C2C" />
      <path d="M14 46 C24 46 26 30 34 30 S44 22 50 14" fill="none" stroke="#40E5AC" strokeWidth="6" strokeLinecap="round" />
      <circle cx="50" cy="14" r="6" fill="#FFFFFF" />
      <path d="M14 52h22" stroke="#40E5AC" strokeOpacity=".45" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
const Brand = () => <span className="logo"><Mark /><span className="logo-word">IMD <span className="logo-accent">PICKS</span></span></span>;

const PHOTOS: Record<string, string> = { NBA: "nba", NHL: "nhl", NFL: "nfl", MLB: "mlb", Tennis: "tennis", Football: "football", UFC: "ufc" };

function Home({ onCheckout }: { onCheckout: () => void }) {
  const t = useT();
  const { data, err: schedErr, retry } = useSchedule();
  const slip = useSlip();
  const picked = new Set(slip.map((g) => g.key));
  const [recent, setRecent] = useState<Analysis[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => { setErr(null); scanAnalyses().then(setRecent).catch((e) => setErr(String(e?.message ?? e))); }, [n]);
  const unknown = (x: string) => (recent ? x : err ? t("Unknown") : "…");
  // Only events still open for research (before their dynamic deadline) are featured; those with a bookmaker line come first,
  // and eligible events without one fill the remaining slots.
  const open = (data?.events ?? []).filter((g) => !tooSoon(g));
  const next = [...open.filter((g) => noVig(g.odds)), ...open.filter((g) => !noVig(g.odds))].slice(0, 4);
  const delivered = recent?.filter((r) => r.outcome?.status === 0).length ?? 0;
  return (
    <>
      <section className="hero" aria-labelledby="hero-h">
        <img className="hero-img" src="./img/hero.webp" alt="" width={1600} height={900} fetchPriority="high" />
        <div className="hero-copy">
          <h1 id="hero-h">{t("Beyond the Odds.")}</h1>
          <p className="hero-line">{t("You select the games. The Swarm does the thinking.")}</p>
          <p className="lede">{t("Select up to 14 games. Pay through IMD, then receive research, probability estimates and source citations.")}</p>
          <div className="cta"><a className="btn primary" href="#/sports">{t("Select events")}</a>{slip.length > 0 && <button className="btn ghost" onClick={onCheckout}>{NATIVE_RESEARCH_OPEN ? t("Continue to IMD checkout") : t("Preview checkout")}</button>}</div>
          {!NATIVE_RESEARCH_OPEN && <p className="fine pause-note" role="status">{t("Paid research is paused. You can browse events and save selections.")}</p>}
        </div>
        {/* V9: Next Up sits beside the hero on desktop again (a later 320px rule had collapsed the hero to one column). */}
        <aside className="hero-side" aria-labelledby="nu-h">
          <div className="sec-head"><h2 id="nu-h" className="hs-h">{t("Next up")}</h2><a href="#/sports" className="fine">{t("Browse sports")}</a></div>
          {!data && !schedErr && <ul className="hs-list" aria-hidden="true">{[0, 1, 2].map((i) => <li key={i} className="hs-row skeleton" />)}</ul>}
          {/* V9.1: an outage leaves the inventory unknown, so it is never shown as an empty slate. */}
          {((data && next.length === 0 && data.failed.length > 0) || (!data && schedErr)) && <div className="load-fail" role="alert"><p className="err-text">{t("Could not load upcoming events.")}</p><button className="btn small ghost" onClick={retry}>{t("Retry schedules")}</button></div>}
          {data && next.length === 0 && data.failed.length === 0 && <p className="fine">{t("No events open for research right now. Each event shows when its research closes.")}</p>}
          {next.length > 0 && <ul className="hs-list">{next.slice(0, 4).map((g) => {
              const nv = noVig(g.odds);
              return <li key={g.key}><a href="#/sports" className="hs-row"><span className="league">{g.league.name}</span><span className="hs-name">{g.label}</span>
                <span className="fine num">{timeFmt(g.start)}{nv ? ` · ${pct(nv.away)} / ${pct(nv.home)}` : ""}</span></a></li>;
            })}</ul>}
        </aside>
      </section>
      <section className="stack" aria-labelledby="up-h">
        <div className="sec-head"><h2 id="up-h">{t("Upcoming events")}</h2><a href="#/sports">{data?.events.length ? t("All {n} events", { n: data.events.length }) : t("Browse sports")}</a></div>
        {!data && <ul className="grid" aria-hidden="true">{[0, 1, 2, 3].map((i) => <li key={i} className="game skeleton" />)}</ul>}
        <ul className="grid">{next.map((g) => <li key={g.key}><GameCard g={g} on={picked.has(g.key)} onPick={toggle} /></li>)}</ul>
        {data && data.failed.length > 0 && next.length === 0 && <div className="load-fail spaced" role="alert"><p className="err-text">{t("ESPN schedules could not be loaded.")}</p><button className="btn small ghost" onClick={retry}>{t("Retry schedules")}</button></div>}
        {data && data.failed.length === 0 && next.length === 0 && <p className="note" role="status">{t("No events open for research right now. Each event shows when its research closes.")}</p>}
        {next.length > 0 && <p className="fine">{t("Percentages beside each name are the bookmaker's no-vig probabilities from the ESPN line, not the Swarm's.")}</p>}
      </section>
      <section className="stack" aria-labelledby="sp-h">
        <h2 id="sp-h">{t("Seven sports, one analysis")}</h2>
        <ul className="sport-tiles">{SPORTS.map((s) => (
          <li key={s}><a className="tile" href="#/sports"><img src={`./img/${PHOTOS[s]}.webp`} alt="" loading="lazy" width={640} height={400} /><span>{t(s)}</span></a></li>
        ))}</ul>
      </section>
      <section className="steps" aria-label={t("How it works")}>
        <div className="card step"><span className="step-n num">1</span><h3>{t("Select games")}</h3><p>{t("Up to 14 events across UFC, NHL, NFL, NBA, MLB, tennis and football.")}</p></div>
        <div className="card step"><span className="step-n num">2</span><h3>{t("Pay in IMD")}</h3><p>{t("The current IMD fee is quoted at checkout. Ethereum gas is extra.")}</p></div>
        <div className="card step"><span className="step-n num">3</span><h3>{t("Swarm research")}</h3><p>{t("Specialists, a model, both sides argued and a critic. No pick when there is no edge.")}</p></div>
        <div className="card step"><span className="step-n num">4</span><h3>{t("Receive report")}</h3><p>{t("Predictions, probability estimates, research and cited sources appear after verification.")}</p></div>
      </section>
      <section className="chart-grid two-col">
        <div className="card">
          <div className="sec-head"><h2>{t("Recent research")}</h2><a href="#/research">{t("Open")}</a></div>
          {!recent && !err && <p className="muted" role="status">{t("Reading Ethereum…")}</p>}
          {err && <ReadFailed inline what={t("Recent research")} err={err} retry={() => setN((x) => x + 1)} />}
          {recent && recent.length === 0 && <p className="muted">{t("No paid analyses yet. Yours could be the first.")}</p>}
          <ul className="ledger">{recent?.slice(0, 4).map((r) => <li key={r.requestId}><a href={shareHash(r)}>{t(r.games === 1 ? "1 event · block {b}" : "{n} events · block {b}", { n: r.games, b: r.block.toString() })}</a><span className="fine">{t(r.outcome ? (r.outcome.status === 0 ? "Delivered" : "Ended") : "Researching")}</span></li>)}</ul>
          <dl className="facts">
            <div><dt>{t("Analyses paid on Ethereum")}</dt><dd className="num">{unknown(String(recent?.length))}</dd></div>
            <div><dt>{t("Reports delivered")}</dt><dd className="num">{unknown(String(delivered))}</dd></div>
          </dl>
        </div>
        <HomePerformance />
      </section>
    </>
  );
}

function Picks({ onCheckout }: { onCheckout: () => void }) {
  const t = useT();
  const slip = useSlip();
  return (
    <>
      <h1 className="page-h">{t("My Picks")}</h1>
      <div className="layout">
        <div className="stack">
          {slip.length === 0 ? <div className="card empty"><p>{t("No events selected yet.")}</p><a className="btn primary" href="#/sports">{t("Browse sports")}</a></div> : (
            <ul className="grid">{slip.map((g) => {
              const nv = noVig(g.odds);
              return <li key={g.key} className="card">
                <span className="league">{g.league.name}</span><h3>{g.label}</h3>
                <Matchup g={g} />
                <dl className="facts sr">
                  {g.competitors.map((c) => <div key={c.name}><dt>{c.name}{c.record ? ` (${c.record})` : ""}</dt><dd className="num">{nv && c.side ? `${t("book")} ${pct(c.side === "home" ? nv.home : nv.away, 1)}` : t("no line")}</dd></div>)}
                  {nv?.draw !== undefined && <div><dt>{t("Draw")}</dt><dd className="num">{t("book")} {pct(nv.draw, 1)}</dd></div>}
                  {nv && <div><dt>{t("Bookmaker margin")}</dt><dd className="num">{pct(nv.margin, 1)}</dd></div>}
                </dl>
                <button className="btn ghost small" onClick={() => toggle(g)}>{t("Remove")}</button>
              </li>;
            })}</ul>
          )}
        </div>
        {slip.length > 0 && <aside className="aside always" id="picks-panel" aria-label={t("Selection panel")}><Slip onCheckout={onCheckout} /></aside>}
        {slip.length === 0 && <aside className="aside" aria-label={t("Selection panel")}><Slip onCheckout={onCheckout} /></aside>}
      </div>
    </>
  );
}

function App() {
  const t = useT();
  const lang = useLang();
  const hash = useHash();
  const slip = useSlip();
  const [pay, setPay] = useState(false);
  const nativeRoute = parseNativeRoute(hash);
  const mine = /^#\/research\/(0x[0-9a-fA-F]{64})$/.exec(hash)?.[1];
  const pub = /^#\/r\/(0x[0-9a-fA-F]{64})\/(\d+)$/.exec(hash);
  const page = nativeRoute ? "#/native" : mine || pub ? "#/research" : HIDDEN.includes(hash) ? hash : NAV.find((n) => n.hash === hash)?.hash ?? "#/";
  const checkout = () => setPay(true);
  useEffect(() => { document.title = page === "#/" ? `IMD PICKS · ${t("Beyond the Odds.").replace(/\.$/, "")}` : `${t(NAV.find((n) => n.hash === page)?.label ?? (page === "#/admin" ? "Admin" : "Research"))} · IMD PICKS`; }, [page, lang]); // eslint-disable-line
  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>{t("Skip to content")}</a>
      <header className="top">
        <a className="brand" href="#/" aria-label={t("IMD PICKS home")}><Brand /></a>
        <nav aria-label={t("Main")} className="nav">{NAV.slice(1).map((n) => <a key={n.hash} href={n.hash} aria-current={page === n.hash || (n.hash === "#/mine" && page === "#/research") ? "page" : undefined}>{t(n.label)}</a>)}</nav>
        <label className="lang-wrap">
          {/* Phones show only the active code; the select itself (full native names) sits on top and opens the picker. */}
          <span className="lang-code" aria-hidden="true">{LANGS.find((l) => l.id === lang)?.short}</span>
          <select className="lang-sel" value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label={`${t("Language")}, ${LANGS.find((l) => l.id === lang)?.label ?? ""}`}>
            {LANGS.map((l) => <option key={l.id} value={l.id} lang={l.id}>{l.short} · {l.label}</option>)}
          </select>
        </label>
        <a className="btn ghost slip-btn" href="#/picks" aria-label={`${t("My Picks")}, ${slip.length} / 14`}>{t("Picks")} <span className="pill-n num">{slip.length}</span></a>
        <AccountControl />
      </header>
      <nav aria-label={t("Sections")} className="mnav">{NAV.map((n) => <a key={n.hash} href={n.hash} aria-current={page === n.hash || (n.hash === "#/mine" && page === "#/research") ? "page" : undefined}>{t(n.label)}</a>)}</nav>
      <main id="main" className="wrap" tabIndex={-1}>
        {page === "#/" && <Home onCheckout={checkout} />}
        {page === "#/sports" && (<><h1 className="page-h">{t("Sports")}</h1><div className="layout"><GamesList /><aside className="aside" aria-label={t("Selection panel")}><Slip onCheckout={checkout} /></aside></div></>)}
        {page === "#/picks" && <Picks onCheckout={checkout} />}
        {page === "#/research" && (mine ? <MyResearch slipId={mine} /> : pub ? <ResearchView requestId={pub[1] as `0x${string}`} block={BigInt(pub[2])} /> : <ResearchIndex />)}
        {page === "#/mine" && <Dashboard />}
        {nativeRoute && <NativeResearch route={nativeRoute} />}
        {page === "#/record" && <Record />}
        {page === "#/swap" && (<><h1 className="page-h">{t("Swap")}</h1><p className="muted lede-s">{t("Swap between ETH, IMD, USDC and USDT from your own wallet. Quotes from the KyberSwap aggregator, with no platform fee.")}</p><div className="swap-wrap"><Swap /></div></>)}
        {page === "#/admin" && <Admin />}
        {page === "#/how" && <How />}
      </main>
      {slip.length > 0 && !pay && !nativeRoute && (
        <div className="dock" role="region" aria-label={t("Selection")}>
          {page === "#/picks" ? <button className="dock-l linkish plain" onClick={() => document.getElementById("picks-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })}>{t("{n} selected · save", { n: slip.length })}</button>
            : <a href="#/picks" className="dock-l">{t("{n} selected · review", { n: slip.length })}</a>}
          <button className="btn primary small" onClick={checkout} disabled={!liveSlip(slip).length}>{NATIVE_RESEARCH_OPEN ? t("Continue to IMD checkout") : t("Preview checkout")}</button>
        </div>
      )}
      <footer className="foot wrap">
        <div className="foot-brand"><Brand /><p className="fine">{t("Research, not betting advice. No profit is guaranteed. 18+ or the legal age where you live. Help: 1-800-GAMBLER.")}</p></div>
        <p className="fine">{t("The current IMD fee is quoted at checkout. Ethereum gas is extra.")} {t("Paid in the IMD token {token} on Ethereum Mainnet. Every payment is public on Etherscan.", { token: short(IMD) })} <a href={etherscan("token", IMD)} target="_blank" rel="noreferrer">Etherscan</a> · <a href="#/how">{t("Payment terms and disclosures")}</a></p>
      </footer>
      {pay && <NativeCheckout onClose={() => setPay(false)} onSubmitted={(txHash: string) => { setPay(false); location.hash = `#/tx/${txHash}`; }} />}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><WalletProvider><App /></WalletProvider></StrictMode>);
