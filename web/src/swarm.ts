import { parseBundle, type Bundle } from "./engine/report";
import { classifyLegs, type LegInput, type LegSettlement } from "./engine/legs";
import { hexToString, keccak256, sha256, type Address, type Hash } from "viem";
import { ARCHIVE_URL, BURN, BURN_SHARE, DEV_SHARE_V1, IMD, INTAKE, INTAKE_DEPLOY_BLOCK, JOB_ACTION, LEGS_V2, WALLET_1, WALLET_2, W1_SHARE, W2_SHARE, erc20Abi, intakeAbi, publicClient, type LegTag } from "./config";
import { leagueByName, LEAGUES } from "./games";
import { loadFeedback, saveFeedback } from "./backtest";
import { legacyFromV2, type MarketType, type ReportV2 } from "./predict";

/* ---------- Swarm report (report.json as the job brief asks for it; every field optional, nothing filled in) ---------- */
export type Source = { url?: string; title?: string; accessedAt?: string };
export type ReportGame = {
  espnId?: string; league?: string; label?: string; start?: string; verdict?: string;
  /** `type`, `line` and `participantId` are set when the pick comes from a schema-2 market; settlement then dispatches on `type`. */
  pick?: { market?: string; selection?: string; side?: string | null; type?: MarketType; line?: number | string; participantId?: string } | null;
  /** Risks the report names for this event (main risk, fight-week status), besides upsetRisk. */
  risks?: string[];
  probability?: number; bookmakerProbability?: number; edge?: number; confidence?: number | string; uncertainty?: number | string;
  supporting?: string[]; opposing?: string[]; upsetRisk?: string | number; sources?: (Source | string)[]; likelyWinner?: string;
  /** The Swarm's probability for likelyWinner, kept apart from the value pick. */
  winnerProbability?: number; dataQuality?: string | number;
  /** Every market the Swarm evaluated for this event, not only the recommended one. */
  markets?: MarketCall[];
};
export type MarketCall = {
  market?: string; type?: MarketType; selection?: string; line?: number | string; sportsbook?: string; observedAt?: string; odds?: number | string; probability?: number; bookmakerProbability?: number;
  value?: number; confidence?: number | string; uncertainty?: number | string; dataQuality?: number | string; correlation?: string; recommended?: boolean;
};
export type Report = { /** V8.1: the Swarm's own imd-picks.report/3 bundle, when it delivered one. */ v3?: Bundle; /** The Swarm's own schema-2 report, when it delivered one; the fields beside it are flattened from it. */ v2?: ReportV2; /** Set when the predictions were parsed from report.md's summary table. */ recoveredFrom?: "summary-table"; generatedAt?: string; agents?: { count?: number; roles?: string[] }; games?: ReportGame[]; parlay?: { probability?: number; correlationNote?: string; weakest?: string }; strongest?: string; weakest?: string; followUp?: string };
/** One file a delivery manifest lists, and whether its bytes match the hash the (verified) manifest declares. */
export type Artifact = { name: string; url: string; mediaType?: string; bytes?: number; ok: boolean | null; err?: string };
/**
 * What was downloaded and what it proves. `hashOk` is about the exact bytes at the on-chain URI.
 * `jsonOk` is true only when the structured predictions shown are covered by a hash chain back to Ethereum: the
 * hashed bytes themselves, a JSON block embedded in them, or a manifest artifact whose declared hash verified inside
 * a manifest that matches the on-chain hash. A report.json fetched beside a report.md is not covered: it is shown
 * as unverified and never enters the Track Record.
 */
export type Fetched = {
  json?: Report; text?: string; url: string; hashOk: boolean | null; jsonSource?: "hashed" | "embedded" | "sibling" | "artifact"; jsonOk: boolean; siblingUrl?: string;
  /** Set when the on-chain URI is a delivery manifest: the files it lists, as checked. */
  artifacts?: Artifact[]; textUrl?: string; textOk?: boolean;
  /** The Swarm request this report belongs to: the archive (VITE_IMD_ARCHIVE_URL) is looked up by it. */
  requestId?: string;
  /** The verified manifest's file list, the verified bodies by name, and the required files not verified yet. */
  manifest?: ManifestFile[]; bodies?: Record<string, string>; missing?: string[];
};

/** Public IPFS gateways tried in order; the first can rate-limit (HTTP 429), so a CID is never tied to one. */
/**
 * Gateways in the order that served the delivered report on 2026-11-28: filebase and pinata returned the bytes;
 * ipfs.io and dweb.link answered HTTP 429 with a "switching to a service worker gateway" notice, so they are last.
 */
export const GATEWAYS = ["https://ipfs.filebase.io", "https://gateway.pinata.cloud", "https://dweb.link", "https://ipfs.io"];
export const gateway = (u: string, i = 0) => (u.startsWith("ipfs://") ? `${GATEWAYS[i]}/ipfs/${u.slice(7)}` : u);
/** The archived copy of one report artifact (`result` is the on-chain URI's file), when an archive is configured. */
export const archiveUrl = (requestId: string | undefined, artifact: string) => (ARCHIVE_URL && requestId ? `${ARCHIVE_URL}/reports/${requestId.toLowerCase()}/${encodeURIComponent(artifact)}` : undefined);
/**
 * Downloads exact bytes, through every gateway in turn for an ipfs:// URI, then from the verified archive (`archive`)
 * when the original sources all fail. Archived bytes are only accepted when they match the expected hash; a source
 * that answers with other bytes is skipped while another may still have the right ones.
 */
export async function download(uri: string, expect?: string, archive?: string): Promise<{ bytes: Uint8Array; url: string; type: string }> {
  const urls = uri.startsWith("ipfs://") ? GATEWAYS.map((_, i) => gateway(uri, i)) : [uri];
  const known = !!expect && !/^(0x)?0+$/.test(expect);
  const errs: string[] = [];
  let wrong: { bytes: Uint8Array; url: string; type: string } | undefined;
  for (const url of archive ? [...urls, archive] : urls) {
    const fromArchive = url === archive;
    try {
      const res = await fetch(url);
      if (!res.ok) { errs.push(`${fromArchive ? "archive" : new URL(url).host} HTTP ${res.status}`); continue; }
      const bytes = new Uint8Array(await res.arrayBuffer());
      // A gateway that answers 200 with a notice instead of the content is skipped when the expected hash is known.
      if (known && !hashMatches(bytes, expect!)) { if (!fromArchive) wrong ??= { bytes, url, type: res.headers.get("content-type") ?? "" }; errs.push(`${fromArchive ? "archive" : new URL(url).host} wrong bytes`); continue; }
      return { bytes, url, type: res.headers.get("content-type") ?? "" };
    } catch (e) { errs.push(`${fromArchive ? "archive" : new URL(url).host} ${String((e as Error)?.message ?? e).slice(0, 40)}`); }
  }
  // No source had the hashed bytes: the original's bytes are returned so the page can say they do not match.
  if (wrong) return wrong;
  throw new Error(errs.join("; "));
}
/** True when the bytes match a declared hash, given as Keccak-256 or SHA-256, with or without 0x. */
export const hashMatches = (bytes: Uint8Array, h: string) => {
  const x = (h.startsWith("0x") ? h : `0x${h}`).toLowerCase();
  return /^0x[0-9a-f]{64}$/.test(x) && (keccak256(bytes) === x || sha256(bytes) === x);
};
const prob = (v: unknown) => { const n = typeof v === "number" ? v : parseFloat(String(v)); return Number.isFinite(n) ? (n > 1 ? n / 100 : n) : undefined; };
const num = (v: unknown) => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "")); return Number.isFinite(n) ? n : undefined; };
const normMarket = (m: MarketCall) => ({ ...m, probability: prob(m.probability), bookmakerProbability: prob(m.bookmakerProbability), value: num(m.value) });
export type NormMarket = ReturnType<typeof normMarket>;
export const normGame = (g: ReportGame) => ({ ...g, probability: prob(g.probability), bookmakerProbability: prob(g.bookmakerProbability), edge: g.edge === undefined ? undefined : prob(g.edge), winnerProbability: prob(g.winnerProbability), markets: Array.isArray(g.markets) ? g.markets.filter((m) => m && typeof m === "object").map(normMarket) : undefined });
/** Expected value per unit staked at the recorded price: the Swarm's own figure when given, else p / bookmaker p − 1. */
export const evOf = (m: NormMarket) => m.value ?? (m.probability !== undefined && m.bookmakerProbability ? m.probability / m.bookmakerProbability - 1 : undefined);
/** Highest Swarm probability and best value among the evaluated markets: they are often different selections. */
export function bestOf(markets: NormMarket[]) {
  const withP = markets.filter((m) => m.probability !== undefined);
  const byP = [...withP].sort((a, b) => b.probability! - a.probability!)[0];
  const byV = withP.filter((m) => evOf(m) !== undefined).sort((a, b) => evOf(b)! - evOf(a)!)[0];
  return { byP, byV };
}

/**
 * Structured predictions recovered from the summary table of a hash-verified report.md, for reports that carry no
 * report.json. The delivered IMD PICKS report has a table with the bout, both win estimates "41% / 59%", the side with
 * the higher EV and its best decimal price, the EV and a Bet / No bet verdict. Only cells the table actually has are used.
 */
export function fromSummaryTable(md: string): Report | undefined {
  const lines = md.split("\n");
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim().replace(/\*\*/g, ""));
  for (let i = 0; i < lines.length - 2; i++) {
    if (!/^\s*\|/.test(lines[i]) || !/verdict/i.test(lines[i])) continue;
    const h = cells(lines[i]).map((x) => x.toLowerCase());
    const col = (re: RegExp) => h.findIndex((x) => re.test(x));
    const cLabel = col(/bout|match|game|event|fixture/), cProb = col(/estimate|probab/), cSide = col(/side|pick|selection/), cEv = col(/^ev\b|expected value|edge/), cVerdict = col(/verdict/);
    if (cLabel < 0 || cProb < 0 || cVerdict < 0) continue;
    const games: ReportGame[] = [];
    for (let j = i + 2; j < lines.length && /^\s*\|/.test(lines[j]); j++) {
      const r = cells(lines[j]);
      const label = r[cLabel] ?? "";
      const names = label.split(/\s+(?:vs\.?|v|at|@)\s+/i).map((x) => x.trim());
      const ps = [...(r[cProb] ?? "").matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]) / 100);
      if (names.length !== 2 || ps.length !== 2) continue;
      const fav = ps[0] >= ps[1] ? 0 : 1;
      const sideCell = cSide >= 0 ? r[cSide] ?? "" : "";
      const dec = Number(/(\d+(?:\.\d+)?)\s*$/.exec(sideCell)?.[1]);
      const sideName = sideCell.replace(/\s*\d+(?:\.\d+)?\s*$/, "").trim();
      const si = names.findIndex((n) => n.toLowerCase() === sideName.toLowerCase());
      const ev = cEv >= 0 ? Number(/([+-]?\d+(?:\.\d+)?)\s*%/.exec(r[cEv] ?? "")?.[1]) / 100 : NaN;
      const bet = /^(bet|pick|yes)$/i.test(r[cVerdict] ?? "");
      const p = si >= 0 ? ps[si] : undefined;
      const book = dec > 1 ? 1 / dec : undefined;
      games.push({
        label, verdict: bet ? "pick" : "no-pick", likelyWinner: names[fav], winnerProbability: ps[fav],
        pick: bet && sideName ? { market: "moneyline", selection: sideName, side: null } : null,
        probability: bet ? p : undefined, bookmakerProbability: bet ? book : undefined, edge: bet && p !== undefined && book ? p - book : undefined,
        // Both sides of the bout with the table's own win estimates. The table prices only the side with the higher EV,
        // so only that outcome carries odds, value and the Bet flag; the other side's price stays unknown.
        markets: names.map((n, k) => k === si
          ? { market: "Moneyline", selection: n, odds: dec > 1 ? dec : undefined, probability: ps[k], bookmakerProbability: book, value: Number.isFinite(ev) ? ev : undefined, recommended: bet }
          : { market: "Moneyline", selection: n, probability: ps[k], recommended: false }),
      });
    }
    if (games.length) return { games: enrichFromSections(md, games), recoveredFrom: "summary-table" };
  }
  return undefined;
}
/**
 * Attaches what the same verified report states in each event's own section ("## 9. A vs B"): the ESPN id, the stated
 * confidence, the best decimal price and sportsbook for each side, the evidence, assessment, main risk and fight-week
 * status, and the section's source links. The observation window is the report's own "captures span" range, kept as an
 * interval, never as one quote time. A price that disagrees with the summary table is not attached, and nothing a
 * section does not state is filled in.
 */
export function enrichFromSections(md: string, games: ReportGame[]): ReportGame[] {
  const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const day = (s: string) => { const d = new Date(`${s} UTC`); return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10); };
  const snap = /snapshot,\s*\**([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(md)?.[1];
  const year = snap ? snap.slice(-4) : null;
  const span = /captures span ([A-Z][a-z]+) (\d{1,2})\s*[–-]\s*(\d{1,2})/.exec(md);
  const from = span && year ? day(`${span[1]} ${span[2]}, ${year}`) : null, to = span && year ? day(`${span[1]} ${span[3]}, ${year}`) : null;
  const observed = from && to ? `${from}/${to}` : undefined;
  const sections = md.split(/^## /m).slice(1).map((s) => ({ title: norm(s.split("\n")[0].replace(/^\d+\.\s*/, "")), body: s }));
  return games.map((g) => {
    const sec = sections.find((s) => s.title === norm(g.label ?? ""))?.body;
    if (!sec) return g;
    const para = (name: string) => new RegExp(`\\*\\*${name}\\.\\*\\*\\s*([^\\n]+)`).exec(sec)?.[1]?.trim();
    const confidence = /\*\*([A-Za-z]+(?:[ -][A-Za-z]+)?) confidence\*\*/.exec(sec)?.[1]?.toLowerCase();
    const espnId = /ESPN ID `(?:[^`]*:)?(\d+)`/.exec(sec)?.[1];
    const prices = new Map<string, { dec: number; book: string }>();
    for (const m of sec.matchAll(/^\|\s*([^|]+?)\s*\|\s*[\d.]+%\s*\|\s*[\d.]+\s*\|\s*(\d+(?:\.\d+)?)\s*·\s*([^|]+?)\s*\|/gm)) prices.set(norm(m[1]), { dec: Number(m[2]), book: m[3] });
    const sources: Source[] = [];
    for (const m of sec.matchAll(/\[([^\]]*?·\s*[^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) if (!sources.some((x) => x.url === m[2])) sources.push({ url: m[2], title: m[1].replace(/^[^·]*·\s*/, "").trim() });
    const evidence = para("Evidence"), assessment = para("Assessment"), risk = para("Main risk"), status = para("Head-to-head and fight-week status");
    const markets = g.markets?.map((mk) => {
      const p = prices.get(norm(mk.selection ?? ""));
      if (!p || (mk.odds !== undefined && Math.abs(Number(mk.odds) - p.dec) > 0.0005)) return mk;
      return { ...mk, odds: mk.odds ?? p.dec, bookmakerProbability: mk.bookmakerProbability ?? 1 / p.dec, sportsbook: p.book, ...(observed ? { observedAt: observed } : {}) };
    });
    return {
      ...g, espnId: g.espnId ?? espnId, markets,
      ...(confidence ? { confidence } : {}),
      ...(evidence || assessment ? { supporting: [evidence && `Evidence: ${evidence}`, assessment && `Assessment: ${assessment}`].filter((x): x is string => !!x) } : {}),
      ...(risk ? { opposing: [`Main risk: ${risk}`] } : {}),
      ...(risk || status ? { risks: [risk, status && `Head-to-head and fight-week status: ${status}`].filter((x): x is string => !!x) } : {}),
      ...(sources.length ? { sources } : {}),
    };
  });
}
/** Fills espnId, league and start from the paid job body for predictions that name the event only by its label. */
export function attachEvents<G extends ReportGame>(games: G[], events: { label: string; league?: string; espnId?: string; start: string }[]): G[] {
  const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return games.map((g) => {
    if (g.espnId || !g.label) return g;
    const parts = norm(g.label).split(/ (?:vs|v|at) /);
    const e = events.find((x) => parts.length === 2 && parts.every((p) => norm(x.label).includes(p)));
    return e ? { ...g, espnId: e.espnId, league: g.league ?? e.league, start: g.start ?? e.start } : g;
  });
}
/** A v3 bundle flattened to the games the existing views read; the bundle itself is kept whole for export. */
const legacyFromV3 = (b: Bundle): Report => ({ v3: b, generatedAt: b.reports[0]?.createdAt, agents: { count: undefined, roles: [...new Set(b.reports.flatMap((r) => r.agents.filter((a) => a.participated).map((a) => a.role)))] },
  games: b.reports.map((r) => {
    const w = r.markets.find((m) => ["moneyline", "1x2", "winner"].includes(m.kind)) ?? r.markets[0];
    const top = w?.outcomes.find((x) => x.id === w.mostLikely);
    const pickM = r.markets.find((m) => m.verdict === "pick" && m.bestValue);
    const pick = pickM?.outcomes.find((x) => x.id === pickM.bestValue);
    return { espnId: r.event.id.split(":").pop(), league: r.event.sport, label: r.event.name, start: r.event.start, verdict: pickM ? "pick" : "no-pick", likelyWinner: top?.label,
      probability: pick ? pick.p : top?.p, pick: pickM && pick ? { market: pickM.label, selection: pick.label, side: null } : null, risks: w?.risks } as ReportGame;
  }) });
const asReport = (v: unknown): Report | undefined => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const b3 = parseBundle(v);
  if (b3) { try { return legacyFromV3(b3); } catch { return undefined; } }
  const x = v as ReportV2;
  if (typeof x.schema === "string" && x.schema.startsWith("imd-picks.prediction/2") && Array.isArray(x.events)) {
    try { return { ...legacyFromV2(x), v2: x }; } catch { return undefined; }
  }
  return Array.isArray((v as Report).games) ? (v as Report) : undefined;
};
const embedded = (text: string) => {
  for (const m of text.matchAll(/```json\s*\n([\s\S]*?)\n```/g)) { try { const j = asReport(JSON.parse(m[1])); if (j) return j; } catch { /* not this block */ } }
  return undefined;
};
type ManifestFile = { name?: string; path?: string; url?: string; hash?: string; mediaType?: string; bytes?: number };
const asManifest = (v: unknown) => (v && typeof v === "object" && Array.isArray((v as { files?: unknown }).files) ? ((v as { files: unknown[] }).files.filter((f) => f && typeof f === "object") as ManifestFile[]) : undefined);
/** Files read per delivery, as in the settlement Worker (web/worker/src/keeper.ts MANIFEST_MAX_FILES). */
export const MANIFEST_MAX_FILES = 32;
const baseName = (f: ManifestFile) => (f.path ?? f.name ?? f.url ?? "").split(/[\\/]/).pop()!.split("?")[0].toLowerCase();
/** report.json, then report.md, then the rest in manifest order: the report itself is never crowded out by attachments. */
export const reportFirst = <T extends ManifestFile>(files: T[]) => {
  const rank = (f: T) => (baseName(f) === "report.json" ? 0 : baseName(f) === "report.md" ? 1 : 2);
  return files.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map((x) => x.f);
};

/**
 * Follows a delivery manifest: downloads each file it lists and checks it against the hash the manifest declares.
 * Only called once the manifest itself matched the on-chain hash, so a verified file is covered end to end.
 * With `prev` (an earlier result for the same verified manifest) files that already verified are reused, and only the
 * missing ones are downloaded again: a retry never re-reads the manifest, never pays and never loses what it has.
 */
async function fromManifest(files: ManifestFile[], base: Omit<Fetched, "jsonOk">, prev?: Fetched): Promise<Fetched> {
  const artifacts: Artifact[] = [];
  const bodies: Record<string, string> = {};
  const missing: string[] = [];
  let text: string | undefined, textUrl: string | undefined, json: Report | undefined, jsonOk = false, jsonSource: Fetched["jsonSource"];
  for (const [i, f] of reportFirst(files).entries()) {
    const name = f.path ?? f.name ?? f.url ?? `file-${i}`;
    // Past the bound a hashed (required) file is reported missing, never silently dropped.
    if (i >= MANIFEST_MAX_FILES) { if (f.hash) missing.push(name); continue; }
    if (!f.url) { if (f.hash) missing.push(name); continue; }
    const kind = /markdown|text\/plain/i.test(f.mediaType ?? "") || /\.md$/i.test(name) ? "md" : /json/i.test(f.mediaType ?? "") || /\.json$/i.test(name) ? "json" : null;
    if (!kind) { artifacts.push({ name, url: f.url, mediaType: f.mediaType, bytes: f.bytes, ok: null }); continue; }
    let body = prev?.bodies?.[name];
    if (body !== undefined) artifacts.push(prev!.artifacts!.find((a) => a.name === name)!);
    else {
      try {
        const d = await download(f.url, f.hash, f.hash ? archiveUrl(base.requestId, name) : undefined);
        const ok = f.hash ? hashMatches(d.bytes, f.hash) : null;
        artifacts.push({ name, url: d.url, mediaType: f.mediaType, bytes: d.bytes.length, ok });
        if (ok === true) body = new TextDecoder().decode(d.bytes);
      } catch (e) { artifacts.push({ name, url: f.url, mediaType: f.mediaType, bytes: f.bytes, ok: null, err: String((e as Error)?.message ?? e) }); }
    }
    // A required file (one the manifest hashes) that is not verified yet is missing; an unverified file is linked, never rendered.
    if (body === undefined) { if (f.hash) missing.push(name); continue; }
    bodies[name] = body;
    if (kind === "md") {
      // The primary text is report.md (sorted first); any other Markdown is the text only when there is no report.md.
      text ??= body; textUrl ??= artifacts[artifacts.length - 1].url;
      const j = embedded(body) ?? fromSummaryTable(body); if (j && !json) { json = j; jsonOk = true; jsonSource = "embedded"; }
    } else {
      try { const j = asReport(JSON.parse(body)); if (j) { json = j; jsonOk = true; jsonSource = "artifact"; } } catch { /* not a report */ }
    }
  }
  return { ...base, artifacts, manifest: files, bodies, missing, text: text ?? base.text, textUrl, textOk: !!text, json, jsonOk, jsonSource };
}
/** Downloads again only the files a verified manifest lists that are still missing, keeping every verified one. */
export async function retryMissing(f: Fetched): Promise<Fetched> {
  if (!f.manifest || !f.missing?.length) return f;
  const { artifacts: _a, bodies: _b, missing: _m, json: _j, jsonOk: _o, jsonSource: _s, textUrl: _t, textOk: _k, manifest: _f, ...base } = f;
  return fromManifest(f.manifest, { ...base, text: undefined }, f);
}

/**
 * Downloads the Swarm's report and checks its bytes against the on-chain resultHash. With `requestId`, the verified
 * archive (VITE_IMD_ARCHIVE_URL) is the last source for the report and for each file its manifest lists.
 */
export async function fetchReport(uri: string, resultHash?: Hash, requestId?: string): Promise<Fetched> {
  const { bytes, url } = await download(uri, resultHash, resultHash && !/^0x0+$/.test(resultHash) ? archiveUrl(requestId, "result") : undefined);
  const zero = !resultHash || /^0x0+$/.test(resultHash);
  const hashOk = zero ? null : hashMatches(bytes, resultHash);
  const text = new TextDecoder().decode(bytes);
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { /* not JSON */ }
  const j = asReport(parsed);
  if (j) return { json: j, url, hashOk, jsonSource: "hashed", jsonOk: hashOk === true };
  const files = asManifest(parsed);
  if (files && hashOk === true) return fromManifest(files, { url, hashOk, text, requestId });
  // A fenced ```json block inside the hashed report.md is covered by the same hash.
  const e = embedded(text) ?? fromSummaryTable(text);
  if (e) return { json: e, text, url, hashOk, jsonSource: "embedded", jsonOk: hashOk === true };
  const sib = url.replace(/[^/]*$/, "report.json");
  if (sib !== url && !files) {
    try { const r = await fetch(sib); if (r.ok) { const j = asReport(await r.json()); if (j) return { json: j, text, url, hashOk, jsonSource: "sibling", jsonOk: false, siblingUrl: sib }; } } catch { /* no sibling */ }
  }
  return { text, url, hashOk, jsonOk: false };
}

/* ---------- Parlay probability with correlation ---------- */
/** Inverse normal CDF (Acklam's rational approximation). */
function invNorm(p: number): number {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const q = Math.min(Math.max(p, 1e-9), 1 - 1e-9);
  if (q < 0.02425) { const r = Math.sqrt(-2 * Math.log(q)); return (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1); }
  if (q > 1 - 0.02425) return -invNorm(1 - q);
  const r = q - 0.5, s = r * r;
  return (((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
}
export type Leg = { p: number; event: string; league: string; day: string; market?: string; selection?: string; side?: string | null };
/** Pairwise correlation assumed between two legs on different events: same league on the same day 0.1, otherwise 0. */
export const rho = (a: Leg, b: Leg) => (a.event === b.event ? 0.6 : a.league === b.league && a.day === b.day ? 0.1 : 0);
/**
 * Whether two legs can be combined in a parlay and priced. Opposing winner calls on one event cannot both win.
 * Any other two legs on the same event (a side and a total, two props) have no verified joint model here, so the
 * adjusted figure is left unavailable rather than assumed.
 */
export function legPair(a: Leg, b: Leg): "ok" | "exclusive" | "unmodelled" {
  if (!a.event || a.event !== b.event) return "ok";
  if (winnerMarket(a.market) && winnerMarket(b.market)) {
    const same = (a.side && a.side === b.side) || (a.selection ?? "").trim().toLowerCase() === (b.selection ?? "").trim().toLowerCase();
    return same ? "unmodelled" : "exclusive";
  }
  return "unmodelled";
}
/**
 * Probability that every leg wins, with a Gaussian copula over the assumed cross-event correlations.
 * Deterministic: a fixed-seed generator and 40,000 draws, so the same report gives the same number.
 * `conflict` is set when two legs cannot both win (the joint chance is 0); `adjusted` is null when a same-event pair
 * has no verified joint model.
 */
export function parlay(legs: Leg[]): { independent: number; adjusted: number | null; conflict: boolean; unmodelled: boolean } {
  const independent = legs.reduce((s, l) => s * l.p, 1);
  const n = legs.length;
  const pairs = legs.flatMap((a, i) => legs.slice(i + 1).map((b) => legPair(a, b)));
  if (pairs.includes("exclusive")) return { independent, adjusted: 0, conflict: true, unmodelled: false };
  if (pairs.includes("unmodelled")) return { independent, adjusted: null, conflict: false, unmodelled: true };
  if (n < 2 || legs.every((a, i) => legs.every((b, j) => i === j || rho(a, b) === 0))) return { independent, adjusted: independent, conflict: false, unmodelled: false };
  // Cholesky of the correlation matrix.
  const S = legs.map((a, i) => legs.map((b, j) => (i === j ? 1 : rho(a, b))));
  const L = S.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let sum = S[i][j];
    for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(Math.max(sum, 1e-9)) : sum / L[j][j];
  }
  const thr = legs.map((l) => invNorm(l.p));
  let seed = 0x9e3779b9;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) + 0.5) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const N = 40_000;
  let hits = 0;
  for (let t = 0; t < N; t++) {
    const z = legs.map(() => gauss());
    let all = true;
    for (let i = 0; i < n && all; i++) { let x = 0; for (let k = 0; k <= i; k++) x += L[i][k] * z[k]; if (x > thr[i]) all = false; }
    if (all) hits++;
  }
  return { independent, adjusted: hits / N, conflict: false, unmodelled: false };
}

/* ---------- On-chain record of IMD PICKS analyses ---------- */
export type Analysis = {
  requestId: Hash; payer: Address; tx: Hash; block: bigint; amount: bigint; body: string; games: number;
  outcome?: { status: number; resultHash: Hash; uri: string; tx: Hash; block: bigint };
};
export const STATUS = ["Report delivered", "Refused by the Swarm", "Ended without a result"];
const STEP = 9_000n;

/**
 * Reads every block range from `from` to the head. A range that fails is retried once, then the whole scan
 * rejects: an unreadable ledger is reported as unreadable, never as an empty one.
 */
async function chunks<T>(fn: (from: bigint, to: bigint) => Promise<T[]>, from: bigint = INTAKE_DEPLOY_BLOCK, head?: bigint) {
  const top = head ?? (await publicClient.getBlockNumber());
  const ranges: [bigint, bigint][] = [];
  for (let f = from; f <= top; f += STEP) ranges.push([f, f + STEP - 1n > top ? top : f + STEP - 1n]);
  const out: T[] = [];
  for (let i = 0; i < ranges.length; i += 4) {
    const got = await Promise.all(ranges.slice(i, i + 4).map(([f, t]) => fn(f, t).catch(() => fn(f, t)).catch((e) => {
      throw new Error(`Ethereum logs for blocks ${f}–${t} could not be read (${String((e as Error)?.message ?? e).split("\n")[0].slice(0, 80)}). Nothing is shown as zero; try again.`);
    })));
    got.forEach((x) => out.push(...x));
  }
  return out;
}
export const scanChunks = chunks;

const toAnalysis = (l: { args: { requestId?: Hash; payer?: Address; amount?: bigint; body?: `0x${string}` }; transactionHash: Hash; blockNumber: bigint }): Analysis | null => {
  let text = ""; try { text = hexToString(l.args.body!); } catch { return null; }
  return { requestId: l.args.requestId as Hash, payer: l.args.payer as Address, tx: l.transactionHash, block: l.blockNumber, amount: l.args.amount ?? 0n, body: text, games: eventsOf(text).length };
};

/** The last successful archive read and the block it covers up to. Only the in-flight read is shared between callers. */
let archive: { head: bigint; rows: Map<Hash, Analysis> } | null = null;
let scan: Promise<Analysis[]> | null = null;
const snapshot = (a: NonNullable<typeof archive>) => [...a.rows.values()].map((r) => ({ ...r })).sort((a, b) => Number(b.block - a.block));
/**
 * Every IMD PICKS analysis ever paid through the Intake, from its deployment block to the head, with the Swarm's
 * on-chain answer. Read from public logs only. The first call reads everything; every later call reads the head again
 * and only the blocks after the last one read (new requests, and completions of any request still open), merged by
 * request id, so a job that completes while a tab is open appears at the next read. A failed first read rejects
 * (never an empty ledger) and is not cached; a failed later read keeps the last good snapshot and its cursor, so the
 * same blocks are read again next time.
 */
export function scanAnalyses(): Promise<Analysis[]> {
  scan ??= (async () => {
    const prev = archive;
    try {
      const head = await publicClient.getBlockNumber();
      if (prev && head <= prev.head) return snapshot(prev);
      const from = prev ? prev.head + 1n : INTAKE_DEPLOY_BLOCK;
      const req = await chunks((fromBlock, toBlock) => publicClient.getLogs({ address: INTAKE, event: intakeAbi[4], args: { action: JOB_ACTION }, fromBlock, toBlock }), from, head);
      const rows = new Map(prev?.rows ?? []);
      for (const r of req.map(toAnalysis)) if (r && r.body.includes("IMD PICKS slip") && !rows.has(r.requestId)) rows.set(r.requestId, r);
      const open = [...rows.values()].filter((r) => !r.outcome);
      if (open.length) {
        // A completion is never older than its request, and any completion before `from` was already read.
        const lo = prev ? from : open.reduce((m, r) => (r.block < m ? r.block : m), head);
        const done = await chunks((fromBlock, toBlock) => publicClient.getLogs({ address: INTAKE, event: intakeAbi[5], args: { requestId: open.map((r) => r.requestId) }, fromBlock, toBlock }), lo, head);
        for (const c of done) { const r = rows.get(c.args.requestId as Hash); if (r && !r.outcome) rows.set(r.requestId, { ...r, outcome: { status: c.args.status!, resultHash: c.args.resultHash!, uri: c.args.uri!, tx: c.transactionHash, block: c.blockNumber } }); }
      }
      archive = { head, rows };
      return snapshot(archive);
    } catch (e) {
      if (prev) return snapshot(prev);
      throw e;
    }
  })().finally(() => { scan = null; });
  return scan;
}
/** Forgets the stored archive, so the next read starts again from the Intake's deployment block (Retry). */
export const rescan = () => { archive = null; };

export type LegTx = { to: LegTag; from: Address; value: bigint; tx: Hash; block: bigint; requestId?: Hash; why?: string; engine?: "escrow" | "direct" };
/**
 * The developer and burn transfers sent by IMD PICKS payers, read from the IMD token's own Transfer logs, split by
 * whether the chain itself binds them to one IMD PICKS request. Checkout sends each leg as
 * IMD.transfer(to, 0.25 IMD) with the request id appended to the calldata (the token ignores trailing bytes), so the
 * transaction input names the request it pays for. A leg is attributed only when that input is exactly one
 * transfer of the checkout amount to the right address, from the payer of that request, at or after its block, and
 * it is the first such leg for that request. Every other transfer, of any amount, stays out of the site totals and
 * is listed as unattributed.
 */
/**
 * The request id a payment leg's own transaction names: the input must be exactly IMD.transfer(dest, amount) followed
 * by one 32-byte word, the request id checkout appends. Anything else (a plain transfer, another function, another
 * recipient) names no request and returns null. Shared by checkout recovery and the site accounting.
 */
export function legRequestId(input: string, to: LegTag): Hash | null {
  const x = input.toLowerCase();
  const dest = (to === "developer" ? WALLET_1 : to === "developer2" ? WALLET_2 : BURN).slice(2).toLowerCase().padStart(64, "0");
  return x.length === 202 && x.startsWith(`0xa9059cbb${dest}`) ? (`0x${x.slice(138)}` as Hash) : null;
}
/**
 * V10: `opts.escrow` and `opts.settlements` (the escrow's OrderSettled joined to OrderPaid, `sdk.settlementsOf`) bind the
 * escrow's settle transfers to their request; legacy direct legs keep the calldata rule. See engine/legs.ts.
 */
export async function scanLegs(rows: Analysis[], opts: { escrow?: Address | null; settlements?: readonly LegSettlement[] } = {}): Promise<{ attributed: LegTx[]; unattributed: LegTx[] }> {
  const payers = [...new Set(rows.map((r) => r.payer))];
  if (!payers.length) return { attributed: [], unattributed: [] };
  const from = rows.reduce((m, r) => (r.block < m ? r.block : m), rows[0].block);
  const ev = erc20Abi[6];
  const head = await publicClient.getBlockNumber();
  const found = await Promise.all(LEGS_V2.map((leg) =>
    chunks((fromBlock, toBlock) => publicClient.getLogs({ address: IMD, event: ev, args: { from: payers, to: leg.to }, fromBlock, toBlock }), from, head)));
  const map = (to: LegTx["to"]) => (l: (typeof found)[number][number]): LegTx => ({ to, from: l.args.from as Address, value: l.args.value ?? 0n, tx: l.transactionHash, block: l.blockNumber });
  const legs = found.flatMap((list, i) => list.map(map(LEGS_V2[i].tag))).sort((a, b) => Number(a.block - b.block));
  // Each direct leg's transaction input, read once per hash (escrow settlements are bound by their events instead).
  // A failed read rejects: totals are never guessed.
  const inputs = new Map<string, LegInput>();
  const esc = opts.escrow?.toLowerCase();
  const hashes = [...new Set(legs.filter((l) => l.from.toLowerCase() !== esc).map((l) => l.tx))];
  for (let i = 0; i < hashes.length; i += 8) {
    await Promise.all(hashes.slice(i, i + 8).map(async (h) => { const t = await publicClient.getTransaction({ hash: h }); inputs.set(h, { input: t.input.toLowerCase(), to: t.to, from: t.from }); }));
  }
  // Wallet 1 took 0.25 IMD under split version 1 (before wallet 2 existed) and takes 0.125 under version 2.
  const { attributed, unattributed } = classifyLegs(legs, inputs, rows, {
    imd: IMD, requestIdOf: legRequestId, shares: { developer: [W1_SHARE, DEV_SHARE_V1], developer2: [W2_SHARE], burn: [BURN_SHARE] },
    escrow: opts.escrow, settlements: opts.settlements,
  });
  const desc = (a: LegTx, b: LegTx) => Number(b.block - a.block);
  return { attributed: attributed.sort(desc), unattributed: unattributed.sort(desc) };
}

/** One analysis by request id and the block it was paid in: the public, shareable view. */
export async function analysisById(requestId: Hash, block: bigint): Promise<Analysis | null> {
  const [l] = await publicClient.getLogs({ address: INTAKE, event: intakeAbi[4], args: { requestId }, fromBlock: block, toBlock: block });
  if (!l) return null;
  const a = toAnalysis(l) ?? { requestId, payer: l.args.payer as Address, tx: l.transactionHash, block, amount: l.args.amount ?? 0n, body: "", games: 0 };
  const done = await chunks((fromBlock, toBlock) => publicClient.getLogs({ address: INTAKE, event: intakeAbi[5], args: { requestId }, fromBlock, toBlock }), block);
  const c = done[0];
  if (c) a.outcome = { status: c.args.status!, resultHash: c.args.resultHash!, uri: c.args.uri!, tx: c.transactionHash, block: c.blockNumber };
  return a;
}

/** The objective text inside a job body: the JSON envelope's objective, or the body itself for the older plain-text format. */
export function objectiveOf(body: string) {
  try { const j = JSON.parse(body) as { objective?: unknown }; if (j && typeof j.objective === "string") return j.objective; } catch { /* plain text */ }
  return body;
}
/**
 * The events listed in a job body, parsed back from its text. Two formats are on-chain:
 * current  "1. [NFL] A at B | starts <ISO> | espn football/nfl 401…"
 * earlier  "1. [NFL] A at B — starts <ISO> (ESPN id 2:401…:401…)", the suffix being leagueId:eventId:competitionId.
 * Both give the same canonical league path and competition id, so a selection paid with either is recognised.
 */
export function eventsOf(body: string) {
  return [...objectiveOf(body).matchAll(/(?:^|\n)\d+\. \[([^\]]+)\] (.+?) (?:\||—) starts (\S+)(?: \| espn (\S+) (\S+)| \(ESPN id (\d+):([^:\s)]+):([^:\s)]+)\))?/g)].map((m) => ({
    league: m[1], label: m[2], start: m[3],
    path: m[4] ?? (m[6] !== undefined ? LEAGUES.find((l) => l.id === Number(m[6]))?.path : undefined),
    espnId: m[5] ?? m[8],
  }));
}

export const blockTime = async (b: bigint) => Number((await publicClient.getBlock({ blockNumber: b })).timestamp) * 1000;

/* ---------- Automatic result verification against ESPN finals ---------- */
/** Markets settled from the winner flag alone. Anything else (handicaps, spreads, totals, props) is left for manual settlement. */
const WINNER_MARKETS = new Set(["moneyline", "money line", "ml", "h2h", "head to head", "1x2", "3-way", "three-way", "winner", "to win", "win", "match winner", "game winner", "fight winner", "bout winner", "match result", "game result", "fight result", "full time result", "full-time result", "ft result", "result"]);
export const winnerMarket = (m?: string) => WINNER_MARKETS.has((m ?? "moneyline").toLowerCase().replace(/\(.*?\)/g, "").replace(/[_\s]+/g, " ").trim());
export type Settlement = "won" | "lost" | "void" | "pending" | "manual";
type EspnCompetitor = { winner?: boolean; score?: string | { displayValue?: string }; homeAway?: string; team?: { displayName?: string }; athlete?: { displayName?: string }; linescores?: { value?: number }[] };
type EspnCompetition = { id?: string; status?: { period?: number; type?: { completed?: boolean; name?: string; detail?: string } }; competitors?: EspnCompetitor[] };
const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");
/**
 * The competition as ESPN publishes it. Team sports have a summary per game. A tennis match or a UFC fight is one
 * competition inside a tournament or a card, and ESPN's summary route does not serve it (HTTP 400/404), so it is read
 * from the scoreboard of its scheduled day, one day either side for time zones, and picked out by its own id.
 * Returns null when it cannot be read: the pick stays pending.
 */
const compCache = new Map<string, { p: Promise<EspnCompetition | null>; at: number }>();
/** How long a scheduled or in-progress ESPN read is reused. A final (or postponed/cancelled) result is immutable and kept. */
export const NONFINAL_TTL = 60_000;
const isFinal = (c: EspnCompetition | null) => !!c && (!!c.status?.type?.completed || /POSTPONED|CANCELED|CANCELLED/i.test(c.status?.type?.name ?? ""));
/** Shared per session, so a pick and its most-probable-winner call share one ESPN read. Failed or empty reads are not kept. */
export function competitionOf(path: string, espnId: string, teams: boolean, start?: string): Promise<EspnCompetition | null> {
  const k = `${path}/${espnId}`;
  const hit = compCache.get(k);
  if (hit && (hit.at === Infinity || Date.now() - hit.at < NONFINAL_TTL)) return hit.p;
  const p = readCompetition(path, espnId, teams, start);
  const entry = { p, at: Date.now() };
  compCache.set(k, entry);
  p.then((c) => { if (!c) compCache.delete(k); else if (isFinal(c)) entry.at = Infinity; }, () => compCache.delete(k));
  return p;
}
async function readCompetition(path: string, espnId: string, teams: boolean, start?: string): Promise<EspnCompetition | null> {
  if (teams) {
    const r = await fetch(`${ESPN}/${path}/summary?event=${espnId}`);
    if (!r.ok) return null;
    return ((await r.json()) as { header?: { competitions?: EspnCompetition[] } }).header?.competitions?.[0] ?? null;
  }
  const t = Date.parse(start ?? "");
  if (!Number.isFinite(t)) return null;
  for (const d of [t, t - 864e5, t + 864e5]) {
    const r = await fetch(`${ESPN}/${path}/scoreboard?dates=${ymd(d)}&limit=500`).catch(() => null);
    if (!r?.ok) continue;
    const j = (await r.json()) as { events?: { competitions?: EspnCompetition[]; groupings?: { competitions?: EspnCompetition[] }[] }[] };
    for (const e of j.events ?? []) {
      const hit = [...(e.competitions ?? []), ...(e.groupings ?? []).flatMap((g) => g.competitions ?? [])].find((c) => String(c.id) === String(espnId));
      if (hit) return hit;
    }
  }
  return null;
}
const nameOf = (x: EspnCompetitor) => x.team?.displayName ?? x.athlete?.displayName ?? "";
const scoreOf = (x: EspnCompetitor) => (typeof x.score === "object" ? x.score?.displayValue : x.score) ?? (x.linescores?.length ? x.linescores.map((l) => l.value).join("-") : "");
/** Settles a winner (moneyline) pick from ESPN's final result. Other markets are listed as needing manual settlement, never guessed. */
export async function settle(g: ReportGame, path?: string, start?: string): Promise<{ result: Settlement; final?: string }> {
  const lg = path ? LEAGUES.find((l) => l.path === path) : g.league ? leagueByName(g.league) : undefined;
  if (!g.pick || g.verdict === "no-pick" || !g.pick.selection) return { result: "void" };
  if (!lg || !g.espnId) return { result: "manual" };
  const c = await competitionOf(lg.path, g.espnId, lg.teams, start ?? g.start);
  if (!c) return { result: "pending" };
  const st = c.status?.type;
  if (/POSTPONED|CANCELED|CANCELLED/i.test(st?.name ?? "")) return { result: "void" };
  if (!st?.completed || !c.competitors) return { result: "pending" };
  const w = c.competitors.find((x) => x.winner), l = c.competitors.find((x) => x !== w);
  // Fights and matches read "Winner def. Loser 6-1, 6-2"; team games list each side's score.
  const final = !lg.teams && w && l ? `${nameOf(w)} def. ${nameOf(l)}${w.linescores?.length && l.linescores?.length ? ` ${w.linescores.map((s, i) => `${s.value ?? "?"}-${l.linescores?.[i]?.value ?? "?"}`).join(", ")}` : ""}`
    : c.competitors.map((x) => `${nameOf(x) || "?"} ${scoreOf(x)}`.trim()).join(" · ");
  // A schema-2 pick carries its market type: dispatch on the structured rule, not on the market's wording.
  const type = g.pick.type;
  if (type && type !== "moneyline" && type !== "1x2") {
    if (type === "spread" || type === "total" || type === "team-total") return { result: lineSettle(type === "team-total" ? "team total" : type, g.pick.selection, g.pick.line, c.competitors, lg.teams, g.pick.side) ?? "manual", final };
    if (type === "btts") return { result: bttsSettle(g.pick.selection, c, lg.path) ?? "manual", final };
    return { result: "manual", final };
  }
  if (!type && !winnerMarket(g.pick.market)) {
    const r = /btts|both teams/i.test(g.pick.market ?? "") ? bttsSettle(g.pick.selection, c, lg.path) : lineSettle(g.pick.market ?? "", g.pick.selection, g.pick.line, c.competitors, lg.teams, g.pick.side);
    return { result: r ?? "manual", final };
  }
  const sel = g.pick.selection.toLowerCase();
  if (/draw|tie/.test(sel) || g.pick.side === "draw") return { result: c.competitors.some((x) => x.winner) ? "lost" : "won", final };
  const mine = c.competitors.find((x) => (g.pick?.side && x.homeAway === g.pick.side) || (nameOf(x) && (sel.includes(nameOf(x).toLowerCase()) || nameOf(x).toLowerCase().includes(sel))));
  if (!mine) return { result: "manual", final };
  // A finished fight or match with no winner (draw, no contest) settles a winner pick as void; in team sports a draw loses a side pick.
  if (!lg.teams && !c.competitors.some((x) => x.winner)) return { result: "void", final };
  return { result: mine.winner ? "won" : "lost", final };
}

/**
 * Both teams to score, football only, from the regulation score: ESPN's final score counts only when the match ended
 * in regulation (period 2 or less, and the status is not after extra time or penalties). Anything else is null (manual).
 */
export function bttsSettle(selection: string, c: EspnCompetition, path: string): Settlement | null {
  if (!/^soccer\//.test(path) || !c.status?.type?.completed || c.competitors?.length !== 2) return null;
  const st = `${c.status.type.name ?? ""} ${c.status.type.detail ?? ""}`;
  if ((c.status.period !== undefined && c.status.period > 2) || /AET|PEN|EXTRA|SHOOTOUT/i.test(st)) return null;
  const sc = c.competitors.map((x) => Number(scoreOf(x)));
  if (sc.some((x) => !Number.isInteger(x) || x < 0)) return null;
  const yes = /^\s*y(es)?\s*$/i.test(selection), no = /^\s*no?\s*$/i.test(selection);
  if (!yes && !no) return null;
  const both = sc[0] > 0 && sc[1] > 0;
  return yes === both ? "won" : "lost";
}

/**
 * Totals (over/under) and spreads/handicaps for team sports, from ESPN's final score, dispatched on the market's scope.
 * - A full-game match total compares both teams' combined score with the line.
 * - A team total compares only the named or flagged (side) team's score.
 * - A spread or handicap adds the line to the named team's score.
 * Anything period-specific (halves, quarters, periods, innings, sets, rounds) or any team it cannot resolve returns
 * null: manual settlement, never a guess. The line comes from pick.line or the selection text ("Over 221.5", "BOS -5.5").
 */
export function lineSettle(market: string, selection: string, line: number | string | undefined, cs: EspnCompetitor[], teams: boolean, side?: string | null): Settlement | null {
  if (!teams || cs.length !== 2) return null;
  const sc = cs.map((x) => Number(scoreOf(x)));
  if (sc.some((x) => !Number.isFinite(x))) return null;
  const m = market.toLowerCase(), sel = selection.toLowerCase();
  const n = Number(line ?? /([+-]?\d+(?:\.\d+)?)\s*$/.exec(selection)?.[1]);
  if (!Number.isFinite(n)) return null;
  // A period or partial-game market cannot be settled from the final score.
  if (/\b(1st|2nd|3rd|4th|first|second|third|fourth|half|halves|1h|2h|quarter|q[1-4]|period|p[1-3]|inning|innings|f5|first five|set|round|map|frame|overtime excluded|regulation)\b/.test(`${m} ${sel}`)) return null;
  const cmp = (a: number, b: number): Settlement => (a > b ? "won" : a < b ? "lost" : "void");
  // The team a selection names: by its side flag (home/away), else by a name in the selection text. -1 when none, -2 when ambiguous.
  const teamOf = () => {
    const bySide = side === "home" || side === "away" ? cs.findIndex((x) => x.homeAway === side) : -1;
    const text = sel.replace(/\b(over|under|o|u)\b/g, " ").replace(/[+-]?\d+(?:\.\d+)?/g, " ").replace(/\s+/g, " ").trim();
    const byName = cs.map((x, i) => { const nm = nameOf(x).toLowerCase(); return nm && text && (nm.includes(text) || text.includes(nm)) ? i : -1; }).filter((i) => i >= 0);
    if (bySide >= 0) return byName.length && !byName.includes(bySide) ? -2 : bySide;
    return byName.length === 1 ? byName[0] : byName.length > 1 ? -2 : -1;
  };
  const dir = /\bover\b|^o\b/.test(sel) ? "over" : /\bunder\b|^u\b/.test(sel) ? "under" : null;
  if (/team total|team points|team goals|team runs/.test(m)) {
    const i = teamOf();
    if (i < 0 || !dir) return null;
    return dir === "over" ? cmp(sc[i], n) : cmp(n, sc[i]);
  }
  if (/total|over|under|o\/u/.test(m) || /^(over|under)\b/.test(sel)) {
    // Only a full-game match total settles on the combined score; a total that names one team is not that market.
    if (!dir || teamOf() !== -1) return null;
    const sum = sc[0] + sc[1];
    return dir === "over" ? cmp(sum, n) : cmp(n, sum);
  }
  if (/spread|handicap|puck line|run line/.test(m)) {
    const i = teamOf();
    if (i < 0) return null;
    return cmp(sc[i] + n, sc[1 - i]);
  }
  return null;
}

/** Calibration feedback for the next brief: the verified record settled before now, saved by the Track Record and read back in any tab. */
let feedback = "";
export const setFeedback = (f: string) => { feedback = f; saveFeedback(f); };
export const getFeedback = () => feedback || loadFeedback();
