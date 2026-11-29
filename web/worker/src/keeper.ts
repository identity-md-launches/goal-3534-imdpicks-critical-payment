/**
 * The settlement keeper, one bounded idempotent pass per Cron Trigger. It is a port of web/server/indexer.ts `pass`
 * to Cloudflare Workers: no file system, state in D1, every network call counted against a subrequest budget.
 *
 * Per pass: (1) apply new ImdPicksEscrow logs once each; (2) for each open order due for work, re-read it on chain and
 * - Delivered, not attested: fetch the report from IPFS, check its bytes against the on-chain resultHash, fetch every
 *   file a delivery manifest lists and check each hash, read the purchased events from the Intake request whose
 *   keccak256 the escrow committed, validate report.json as imd-picks.report/3 with exactly one report per purchased
 *   event and the chain's delivery time before the deadline; then `verifyDelivery` and `settle` (burn + both
 *   developer rewards, paid by the contract to its compile-time recipients). An invalid or incomplete report is
 *   `rejectDelivery`-ed and refunded. A report that cannot be retrieved is retried free until VERIFY_WINDOW closes,
 *   then refunded.
 * - Failed, Late, or Submitted past its deliverBy: `refund` (the escrowed remainder goes to the payer only).
 * - Refunded: the reserve top-up (0.5 IMD) when the reserve says the order is eligible and it holds enough.
 * Every transaction is simulated against the latest state first, so a race (the customer refunding first, a second
 * invocation) reverts in simulation and sends nothing. At most one transaction is in flight per order.
 */
import { hexToString, keccak256, sha256, stringToHex, type Hash, type Hex } from "viem";
import { parseBundle, purchasedEventIds, validateBundle } from "../../src/engine/report.ts";
import { VERIFY_WINDOW_S, phaseOf, type EscrowEvent, type EscrowOrder } from "../../src/engine/sdk.ts";
import { FINAL, Store, type OrderDoc } from "./store.ts";

export type SendKind = "verifyDelivery" | "rejectDelivery" | "settle" | "refund" | "topUp";
/** The chain as the keeper needs it. Production: viemChain (chain.ts). Tests: a model of the escrow state machine. */
export interface Chain {
  head(): Promise<bigint>;
  events(from: bigint, to: bigint): Promise<EscrowEvent[]>;
  order(orderId: Hash): Promise<EscrowOrder>;
  progress(requestId: Hash, fromBlock: bigint): Promise<{ completed: boolean; status?: number; resultHash?: Hash; uri?: string }>;
  body(requestId: Hash, fromBlock: bigint): Promise<Hex | undefined>;
  /** Simulates, sends and waits for the receipt; throws on a simulation revert (nothing sent) or a reverted receipt. */
  send(kind: SendKind, orderId: Hash, args?: Hash[], onSent?: (tx: Hash) => Promise<void>): Promise<Hash>;
  receipt(tx: Hash): Promise<"success" | "reverted" | null>;
  reserveStatus(orderId: Hash): Promise<{ why: string; covered: boolean }>;
  /** The keeper account, only when its key is configured AND its address is the escrow's immutable VERIFIER. */
  keeper: { address: string } | null;
}
export type Budget = { left: number };
export type Ctx = {
  store: Store; chain: Chain; fetcher: typeof fetch; budget: Budget; nowMs: () => number; log?: (m: string) => void;
  confirmations?: bigint; startBlock: bigint; maxOrdersPerPass?: number; maxLogBlocks?: bigint; archiveMaxBytes?: number; reserve: boolean;
  /** Secret values (RPC_URL, keys, tokens) that must never appear in a stored or public error message. */
  secrets?: (string | undefined)[];
};

/**
 * A bounded, public description of a failure. Viem's HTTP/RPC errors carry the full request URL, which for a keyed
 * provider embeds its API token, so any RPC transport failure becomes one generic code; every other message keeps its
 * first line with URLs, host/path strings and the configured secrets removed. Applied before anything is stored,
 * logged or served, and again on the way out (index.ts publicOrder) for rows written by older code.
 */
export function safeError(e: unknown, secrets: (string | undefined)[] = []): string {
  const chain: { name?: unknown; message?: unknown; shortMessage?: unknown; status?: unknown; cause?: unknown }[] = [];
  for (let x = e as { cause?: unknown } | undefined, i = 0; x && typeof x === "object" && i < 6; x = x.cause as typeof x, i++) chain.push(x as never);
  const text = (x: unknown) => (typeof x === "string" ? x : "");
  const all = [typeof e === "string" ? e : "", ...chain.map((x) => `${text(x.name)} ${text(x.message)}`)].join("\n");
  if (/HttpRequestError|RpcRequestError|WebSocketRequestError|SocketClosedError|TimeoutError|HTTP request failed|Request body:|\bURL: /i.test(all)) {
    const status = chain.map((x) => x.status).find((v) => typeof v === "number");
    return `rpc-unavailable: the Ethereum RPC request failed${status ? ` (HTTP ${status})` : ""}; will retry`;
  }
  let m = (typeof e === "string" ? e : text(chain[0]?.shortMessage) || text(chain[0]?.message) || String(e)).split("\n")[0];
  for (const s of secrets) if (s && s.length >= 8) m = m.split(s).join("[redacted]");
  m = m.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, "[url]").replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?\/[^\s"'<>]*/gi, "[url]");
  return m.slice(0, 240);
}

export const GATEWAYS = ["https://ipfs.filebase.io", "https://gateway.pinata.cloud", "https://dweb.link", "https://ipfs.io"];
export const normHash = (h: string) => { const t = h.trim(); const x = (/^0x/i.test(t) ? `0x${t.slice(2)}` : `0x${t}`).toLowerCase(); return /^0x[0-9a-f]{64}$/.test(x) ? x : null; };
/** null: nothing to check (no hash or the zero hash); otherwise whether the bytes match it as keccak-256 or sha-256. */
export const hashOk = (b: Uint8Array, h?: string | null) => {
  if (!h || /^(0x)?0+$/i.test(h.trim())) return null;
  const x = normHash(h);
  return x !== null && (keccak256(b) === x || sha256(b) === x);
};
/** keccak256 of the canonical list of verified artifacts: identical to web/server/indexer.ts artifactsHashOf. */
export const artifactsHashOf = (files: { name: string; hash?: string | null; hashOk: boolean | null }[], resultHash: string) =>
  keccak256(stringToHex(JSON.stringify([resultHash.toLowerCase(), ...files.map((f) => [f.name, f.hash ? normHash(f.hash) : null, f.hashOk])])));
type ManifestFile = { name?: string; path?: string; url?: string; hash?: string; mediaType?: string };
export function asManifest(bytes: Uint8Array): ManifestFile[] | undefined {
  let v: unknown;
  try { v = JSON.parse(new TextDecoder().decode(bytes)); } catch { return undefined; }
  if (!v || typeof v !== "object" || !Array.isArray((v as { files?: unknown }).files)) return undefined;
  return reportFirst((v as { files: unknown[] }).files.filter((f) => f && typeof f === "object") as ManifestFile[]);
}
const ZERO = /^0x0{64}$/;
/** Largest delivered file the archive keeps (stored in D1 chunks); larger deliveries are refunded, never settled. */
export const ARCHIVE_MAX_BYTES = 20_000_000;
const backoff = (n: number) => Math.min(3_600_000, 30_000 * 2 ** Math.min(n, 7));

async function fetchVerified(ctx: Ctx, uri: string, expect?: string | null, maxBytes = Infinity) {
  const urls = uri.startsWith("ipfs://") ? GATEWAYS.map((g) => `${g}/ipfs/${uri.slice(7)}`) : /^https:\/\//.test(uri) ? [uri] : [];
  if (!urls.length) throw new Error(`unsupported URI scheme: ${uri.slice(0, 40)}`);
  const errs: string[] = [];
  for (const url of urls) {
    if (ctx.budget.left < 2) { errs.push("subrequest budget"); break; }
    ctx.budget.left--;
    try {
      const res = await ctx.fetcher(url, { signal: AbortSignal.timeout(25_000) });
      if (!res.ok) { errs.push(`${new URL(url).host} HTTP ${res.status}`); continue; }
      if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new TooLarge(Number(res.headers.get("content-length")), maxBytes);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > maxBytes) throw new TooLarge(bytes.length, maxBytes);
      const ok = hashOk(bytes, expect);
      if (ok === false) { errs.push(`${new URL(url).host} wrong bytes`); continue; }
      return { bytes, url, ok, type: res.headers.get("content-type") ?? undefined };
    } catch (e) { if (e instanceof TooLarge) throw e; errs.push(`${new URL(url).host} ${safeError(e, ctx.secrets).slice(0, 60)}`); }
  }
  throw new Error(errs.join("; "));
}
/** A delivered file above the archive's supported size: never settled unarchived; retried, then refunded at VERIFY_WINDOW. */
class TooLarge extends Error {
  constructor(n: number, max: number) { super(`archive-too-large: a delivered file is ${n} bytes, above the supported ${max}; not settled (retried until the verification window closes, then refunded)`); }
}
/** Manifest entries processed per delivery; report.json and report.md first, whatever their position in the manifest. */
export const MANIFEST_MAX_FILES = 32;
const baseName = (f: ManifestFile) => (f.path ?? f.name ?? f.url ?? "").split(/[\\/]/).pop()!.split("?")[0].toLowerCase();
export const reportFirst = <T extends ManifestFile>(files: T[]) => {
  const rank = (f: T) => (baseName(f) === "report.json" ? 0 : baseName(f) === "report.md" ? 1 : 2);
  return files.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map((x) => x.f);
};

/** Retrieves (or completes) one delivery into the D1 archive. Returns the report.json candidates' bytes. */
async function retrieve(ctx: Ctx, d: OrderDoc): Promise<Uint8Array[]> {
  const rid = d.requestId!;
  const max = ctx.archiveMaxBytes ?? ARCHIVE_MAX_BYTES;
  let main = await ctx.store.artifact(rid, "result");
  let mainBytes = main?.body ?? null;
  if (!mainBytes) {
    // Every byte is persisted (in chunks when large) before anything can count as retrieved: no settled order without its archive.
    const got = await fetchVerified(ctx, d.uri!, d.resultHash, max);
    await ctx.store.putArtifact({ requestId: rid, name: "result", mediaType: got.type, hash: d.resultHash, hashOk: got.ok, size: got.bytes.length, source: got.url, body: got.bytes });
    main = await ctx.store.artifact(rid, "result");
    if (!main?.body || main.body.length !== got.bytes.length) throw new Error("archive-write-incomplete: the report bytes were not stored completely; will retry");
    mainBytes = main.body;
  }
  const files = asManifest(mainBytes);
  const cands: Uint8Array[] = [mainBytes];
  if (!files) { d.files = []; d.missing = []; d.reportComplete = main!.hashOk !== false; return cands; }
  const out: NonNullable<OrderDoc["files"]> = [];
  const missing: string[] = [];
  for (const [i, f] of files.entries()) {
    const name = f.path ?? f.name ?? f.url ?? `file-${i}`;
    // Past the per-delivery bound a hashed file stays missing (never settled as complete); unhashed extras are not required.
    if (i >= MANIFEST_MAX_FILES) { if (f.hash) missing.push(name); continue; }
    let have = await ctx.store.artifact(rid, name);
    if (!have?.body && f.url) {
      try {
        const got = await fetchVerified(ctx, f.url, f.hash, max);
        if (f.hash && got.ok !== true) throw new Error("hash not verifiable");
        await ctx.store.putArtifact({ requestId: rid, name, mediaType: f.mediaType ?? got.type, hash: f.hash ?? null, hashOk: got.ok, size: got.bytes.length, source: got.url, body: got.bytes });
        have = await ctx.store.artifact(rid, name);
        if (have && have.body?.length !== got.bytes.length) have = null;
      } catch (e) { ctx.log?.(`${rid} ${name}: ${safeError(e, ctx.secrets).slice(0, 160)}`); }
    }
    if (have?.body) {
      out.push({ name, hash: f.hash ?? null, hashOk: have.hashOk, size: have.size });
      if (have.body && /report\.json$/i.test(name) && have.hashOk !== false) cands.push(have.body);
    } else if (f.hash) missing.push(name);
  }
  d.files = out; d.missing = missing; d.reportComplete = missing.length === 0;
  return cands;
}

/** The schema and coverage half of the gate (identical rules to web/server/indexer.ts verifyArchived). */
export function checkReport(cands: Uint8Array[], o: { reportedAt: number; deliverBy: number; events: number }, purchased: string[]) {
  for (const c of cands) {
    let v: unknown; try { v = JSON.parse(new TextDecoder().decode(c)); } catch { continue; }
    const b = parseBundle(v);
    if (!b) continue;
    const r = validateBundle(b, o.reportedAt * 1000, { deliverByMs: o.deliverBy * 1000, maxEvents: o.events, purchased, requireComplete: true });
    return { ok: r.errors.length === 0, errors: r.errors };
  }
  return { ok: false, errors: ["no imd-picks.report/3 report.json among the verified artifacts"] };
}

const fromOrder = (d: OrderDoc, o: EscrowOrder, nowSec: number) => {
  d.status = o.status; d.phase = phaseOf(o, nowSec); d.events = o.events; d.payer = o.payer; d.price = o.price.toString();
  d.submittedAt = o.submittedAt; d.deliverBy = o.deliverBy; d.reportedAt = o.reportedAt || undefined; d.verifiedAt = o.verifiedAt || undefined;
  if (!ZERO.test(o.requestId)) d.requestId = o.requestId;
  if (o.reportedAt > 0 && o.submittedAt > 0) d.latencySec = o.reportedAt - o.submittedAt;
};

export type PassResult = { ran: boolean; ingested: number; processed: number; sent: { kind: string; orderId: string; tx: string }[]; errors: string[]; budgetLeft: number };

export async function pass(ctx: Ctx, token = crypto.randomUUID()): Promise<PassResult> {
  const res: PassResult = { ran: false, ingested: 0, processed: 0, sent: [], errors: [], budgetLeft: 0 };
  await ctx.store.init();
  if (!(await ctx.store.lease(token, ctx.nowMs(), 240_000))) return res; // another invocation holds it
  res.ran = true;
  try {
    // 1. Ingest escrow logs (confirmations deep), each applied once.
    ctx.budget.left--;
    const head = (await ctx.chain.head()) - (ctx.confirmations ?? 3n);
    let from = BigInt((await ctx.store.meta("cursor")) ?? (ctx.startBlock - 1n).toString()) + 1n;
    const step = ctx.maxLogBlocks ?? 5_000n;
    while (from <= head && ctx.budget.left > 8) {
      const to = from + step - 1n < head ? from + step - 1n : head;
      ctx.budget.left--;
      for (const ev of await ctx.chain.events(from, to)) {
        if (!ev.orderId) continue; // CallbackIgnored names no order
        const seenKey = `${ev.tx}:${ev.logIndex}`;
        if (await ctx.store.isSeen(seenKey)) continue;
        const d: OrderDoc = (await ctx.store.get(ev.orderId)) ?? { orderId: ev.orderId.toLowerCase(), status: "Submitted", history: [] };
        d.history.push({ name: ev.name, block: ev.block.toString(), tx: ev.tx });
        const a = ev.args;
        if (ev.name === "OrderPaid") { d.payer = String(a.payer); d.events = Number(a.events); d.clientOrderId = String(a.clientOrderId); d.requestId = String(a.requestId); d.paidTx = ev.tx; d.paidBlock = ev.block.toString(); }
        if (ev.name === "OrderSettled") d.settledTx = ev.tx;
        if (ev.name === "OrderRefunded") d.refundedTx = ev.tx;
        // The seen marker and the order are one D1 transaction: an interrupted write leaves neither, and the cursor
        // below only moves after every log of the range is committed, so a replay rebuilds the order.
        await ctx.store.ingest(seenKey, d, ctx.nowMs()); // touched: re-read on chain below
        res.ingested++;
      }
      await ctx.store.setMeta("cursor", to.toString());
      from = to + 1n;
    }
    await ctx.store.setMeta("head", head.toString());

    // 2. Work on due orders, bounded by count and by the subrequest budget.
    for (const d of await ctx.store.due(ctx.nowMs(), ctx.maxOrdersPerPass ?? 10)) {
      if (ctx.budget.left < 6) break;
      res.processed++;
      let next = ctx.nowMs() + 60_000;
      try { d.lastError = undefined; next = await work(ctx, d, res); }
      catch (e) { d.lastError = safeError(e, ctx.secrets); res.errors.push(`${d.orderId}: ${d.lastError}`); d.fetchAttempts = (d.fetchAttempts ?? 0) + 1; next = ctx.nowMs() + backoff(d.fetchAttempts); }
      const owesTopUp = ctx.reserve && !!ctx.chain.keeper && d.status === "Refunded" && !d.toppedUpTx && !["refused", "already-topped-up", "late-report", "report-delivered", "intake-completed"].includes(d.topUp ?? "");
      await ctx.store.put(d, { final: FINAL(d, owesTopUp), nextTryAt: next, nowMs: ctx.nowMs() });
    }
    await ctx.store.setMeta("lastPassAt", String(ctx.nowMs()));
    if (res.errors.length) await ctx.store.setMeta("lastErrors", JSON.stringify(res.errors.slice(0, 10)));
  } catch (e) {
    // Ingestion or storage failed: nothing past the last committed log range is marked done; the next pass replays it.
    res.errors.push(`pass: ${safeError(e, ctx.secrets)}`);
    try { await ctx.store.setMeta("lastErrors", JSON.stringify(res.errors.slice(0, 10))); } catch { /* storage down */ }
  } finally {
    await ctx.store.release(token);
  }
  res.budgetLeft = ctx.budget.left;
  return res;
}

/** One order: returns when it should be looked at next. Throws to retry with back-off. */
async function work(ctx: Ctx, d: OrderDoc, res: PassResult): Promise<number> {
  const nowSec = () => Math.floor(ctx.nowMs() / 1000);
  const k = ctx.chain.keeper;
  // A transaction from an earlier invocation whose receipt was never seen: resolve it before sending anything else.
  if (d.pending) {
    ctx.budget.left--;
    const r = await ctx.chain.receipt(d.pending.tx as Hash);
    if (r === null && ctx.nowMs() - d.pending.at < 15 * 60_000) return ctx.nowMs() + 60_000;
    d.pending = undefined; // mined (either way) or dropped: the chain state below decides what is still due
  }
  ctx.budget.left--;
  let o = await ctx.chain.order(d.orderId as Hash);
  if (o.status === "None") return ctx.nowMs() + 300_000; // not visible yet at this RPC
  fromOrder(d, o, nowSec());
  const send = async (kind: SendKind, args?: Hash[]) => {
    ctx.budget.left -= 4; // simulate, send, receipt polls
    const tx = await ctx.chain.send(kind, d.orderId as Hash, args, async (h) => { d.pending = { kind, tx: h, at: ctx.nowMs() }; await ctx.store.put(d, { final: false, nextTryAt: ctx.nowMs() + 60_000, nowMs: ctx.nowMs() }); });
    d.pending = undefined;
    res.sent.push({ kind, orderId: d.orderId, tx });
    ctx.log?.(`${kind} ${d.orderId} ${tx}`);
    ctx.budget.left--;
    o = await ctx.chain.order(d.orderId as Hash);
    fromOrder(d, o, nowSec());
    return tx;
  };

  if (o.status === "Submitted") {
    if (!(o.escrow > 0n && nowSec() > o.deliverBy)) return Math.min(ctx.nowMs() + 120_000, (o.deliverBy + 30) * 1000); // researching
    if (!k) return ctx.nowMs() + 120_000;
    d.refundedTx = await send("refund"); // timed out: the escrowed remainder goes back to the payer; the top-up follows below
  }

  if (o.status === "Delivered" && !o.verifiedAt) {
    const fromBlock = BigInt(d.paidBlock ?? ctx.startBlock.toString());
    if (d.swarmStatus === undefined || !d.uri) {
      ctx.budget.left -= 2;
      const p = await ctx.chain.progress(o.requestId, fromBlock);
      if (p.completed && p.status !== undefined) { d.swarmStatus = p.status; d.uri = p.uri || undefined; d.resultHash = p.resultHash; }
    }
    const windowOpen = nowSec() <= o.reportedAt + VERIFY_WINDOW_S;
    if (!windowOpen) { if (!k) return ctx.nowMs() + 120_000; d.refundedTx = await send("refund"); }
  }
  if (o.status === "Delivered" && !o.verifiedAt) {
    const fromBlock = BigInt(d.paidBlock ?? ctx.startBlock.toString());
    if (!d.uri || !d.resultHash) throw new Error("delivered, but the Intake Completed log is not readable yet");
    if ((d.resultHash ?? "").toLowerCase() !== o.resultHash.toLowerCase()) throw new Error("Intake resultHash differs from the escrow's recorded resultHash");
    const cands = await retrieve(ctx, d);
    if (!d.reportComplete) throw new Error(`report not completely retrieved yet: ${(d.missing ?? []).join(", ") || "on-chain bytes"}`);
    if (!d.purchased) {
      ctx.budget.left -= 2;
      const body = await ctx.chain.body(o.requestId, fromBlock);
      if (!body) throw new Error("the Intake request body is not readable yet");
      if (keccak256(body).toLowerCase() !== o.bodyHash.toLowerCase()) throw new Error("the Intake request body does not match the order's committed bodyHash");
      d.purchased = purchasedEventIds(hexToString(body));
    }
    const v = checkReport(cands, o, d.purchased);
    d.verification = v.ok ? "verified" : "invalid";
    d.schemaErrors = v.ok ? undefined : v.errors.slice(0, 20);
    d.artifactsHash = artifactsHashOf(d.files ?? [], o.resultHash);
    if (!k) return ctx.nowMs() + 120_000; // read-only Worker: the archive is kept, nothing is sent
    if (v.ok) d.verifiedTx = await send("verifyDelivery", [o.resultHash, d.artifactsHash as Hash]);
    else d.rejectedTx = await send("rejectDelivery", [stringToHex(d.schemaErrors?.some((e) => /purchased|no report|not one of|market analysis|has no reports/.test(e)) ? "report-incomplete" : "report-schema-invalid", { size: 32 })]);
  }
  if (!k) return ctx.nowMs() + 120_000;
  if (o.status === "Delivered" && o.verifiedAt > 0) d.settledTx = await send("settle");
  if ((o.status === "Failed" || o.status === "Late") && o.escrow > 0n) d.refundedTx = await send("refund");
  if (o.status === "Refunded" && ctx.reserve && !d.toppedUpTx) {
    ctx.budget.left -= 3;
    const t = await ctx.chain.reserveStatus(d.orderId as Hash);
    d.topUp = t.why;
    if (t.why === "eligible") {
      if (!t.covered) { d.lastError = "refund reserve holds less than the 0.5 IMD top-up; will retry"; return ctx.nowMs() + 3_600_000; }
      d.toppedUpTx = await send("topUp"); d.topUp = "topped-up";
    } else if (t.why === "grace-pending" || t.why === "not-refunded") return ctx.nowMs() + 3_600_000;
  }
  return ctx.nowMs() + 60_000;
}

/** Measured latency of verified on-time deliveries, in the shape the site's dynamic-deadline module reads (/latency). */
export function latencyOf(orders: OrderDoc[], lastPassAt: number | null) {
  const verified = orders.filter((r) => typeof r.latencySec === "number" && r.latencySec > 0 && r.reportedAt && r.verification === "verified" && (r.status === "Delivered" || r.status === "Settled"));
  return {
    samples: verified.map((r) => ({ events: r.events ?? 1, seconds: r.latencySec!, at: r.reportedAt! * 1000 })),
    failures: orders.filter((r) => !verified.includes(r) && (r.status === "Failed" || r.status === "Late" || r.status === "Refunded" || r.verification === "invalid"))
      .map((r) => ({ events: r.events ?? 1, at: (r.reportedAt || r.deliverBy || 0) * 1000, kind: r.status === "Late" ? "late" : r.verification === "invalid" ? "invalid-report" : r.status === "Failed" ? "failed" : "timeout" })),
    queue: orders.filter((r) => r.status === "Submitted").length,
    measuredAt: lastPassAt, generatedAt: new Date().toISOString(), source: "ImdPicksEscrow submittedAt/reportedAt, verified deliveries only",
  };
}
