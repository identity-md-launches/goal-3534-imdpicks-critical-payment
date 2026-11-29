/**
 * IMD PICKS payment-engine indexer and keeper. Runs on Node 22.6+ directly (`node server/indexer.ts`, type stripping).
 *
 * What it does, idempotently, on every pass:
 * 1. Reads every ImdPicksEscrow event after the stored cursor (confirmations deep), and upserts one durable record per
 *    order keyed by orderId. Each log is applied once (txHash:logIndex is remembered), so a restart or a re-read of the
 *    same range changes nothing.
 *    CallbackIgnored (a late or unknown Intake callback) names no order and is kept in `ignored`, never as an order.
 * 2. Keeps outcome and retrieval state per Swarm request (`attempts[requestId]`; an order has exactly one request, as
 *    the escrow has no re-run), checked for completion through the Intake's Completed event.
 * 3. Downloads the report from IPFS (several gateways), verifies its bytes against the on-chain hash (keccak-256 or
 *    sha-256, declared with or without 0x, as the Swarm's manifest writes bare hex), and, when those bytes are a
 *    delivery manifest, downloads every file it lists and checks each against its own hash. Everything is stored under
 *    DATA_DIR/reports/<requestId>/ with an index.json describing it. Storage is complete only when every hashed file is
 *    saved; missing files are retried later with back-off. Retrieval never costs the customer anything.
 * 4. Optional keeper (only when KEEPER_PRIVATE_KEY is set; the key pays gas only and has no power over funds; it must be
 *    the escrow's immutable VERIFIER to attest deliveries): V8.1 gate: a Delivered order is attested (verifyDelivery)
 *    only after every hashed artifact is stored and verified and report.json validates as imd-picks.report/3 against
 *    the chain's delivery time, and only then settled; an invalid report is rejected (refundable now); a delivery
 *    whose artifacts cannot be retrieved within the escrow's VERIFY_WINDOW is refunded. It also refunds failed and timed-out ones (audit V-2: failed orders used to wait for the
 *    customer), and, when RESERVE_ADDRESS names a deployed ImdPicksRefundReserve, tops refunded failed/timed-out
 *    orders up to the full 1 IMD. Every call is permissionless and can only pay the fixed recipients or the payer.
 * 5. Optional read-only HTTP API (PORT): /health (503 when the last good pass is older than HEALTH_STALE_MS, with
 *    the counts a monitor alerts on: delivered-unsettled, refund-due, reports-pending, keeper errors), /orders/<orderId>, /orders?payer=0x…, and the verified report archive:
 *    /reports/<requestId> (index) and /reports/<requestId>/<artifact> (bytes; `result` is the on-chain URI's file, any
 *    other artifact is a manifest name or its file name). The website falls back to it (VITE_IMD_ARCHIVE_URL) when the
 *    original gateway or artifact host fails, and checks every byte against the same on-chain and manifest hashes.
 *    Developer accounting is NOT served over HTTP (403): it is read on the chain in the signed-in #/admin view, or on
 *    the operator's own machine with `node server/indexer.ts --accounting`.
 *
 * State is one JSON file written atomically (temp file + rename) after each pass.
 *
 * Environment:
 *   ESCROW_ADDRESS   ImdPicksEscrow (default: the deployed 0xa1988b43dafb75f25adfaa6752bdc5d966038e98)
 *   RPC_URL          Ethereum JSON-RPC (default https://ethereum-rpc.publicnode.com)
 *   START_BLOCK      first block to scan (default 26517914, the escrow's deployment block)
 *   DATA_DIR         default ./imd-picks-data
 *   CONFIRMATIONS    default 3;  INTERVAL_MS default 30000;  PORT optional
 *   KEEPER_PRIVATE_KEY_FILE / KEEPER_PRIVATE_KEY  optional, the VERIFIER's key (file preferred); absent = read-only
 *   RESERVE_ADDRESS  ImdPicksRefundReserve (default: the deployed 0xc93f…2584; empty disables top-ups; verified at start)
 *   KNOWLEDGE_DB     optional knowledge DB file: verified on-time reports are registered there as immutable predictions
 *   HEALTH_STALE_MS  default 600000: /health answers 503 when no pass succeeded for this long
 *   --once           run a single pass and exit
 *   --accounting     print the escrow's lifetime accounting (operator console only) and exit
 */
import fs from "node:fs";
import path from "node:path";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { createPublicClient, createWalletClient, http as rpc, keccak256, sha256, type Hash, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { reserveStatus, topUp, verifyReserve } from "../src/engine/reserve.ts";
import { EXPECTED, accounting, escrowEvents, getOrder, isBytes32, parseEscrow, phaseOf, refund, rejectDelivery, requestBody, settle, swarmProgress, verifyDelivery, verifyEscrow, type EscrowOrder } from "../src/engine/sdk.ts";
import { parseBundle, purchasedEventIds, validateBundle, type Report } from "../src/engine/report.ts";
import { hexToString, stringToHex } from "viem";
import type { Db } from "./knowledge/store.ts";
import { registerReport } from "./knowledge/track.ts";

/** The deployed Ethereum Mainnet contracts (verified by contracts/verify-deployment.sh). */
export const DEPLOYED = { escrow: "0xa1988b43dafb75f25adfaa6752bdc5d966038e98", reserve: "0xc93f2cbc2e3c9ef3772af8a6160ef36422772584", block: 26_517_914 } as const;

/** One stored report file: the on-chain URI's bytes, or a file a verified manifest lists. */
export type StoredFile = { name: string; path: string; bytes: number; hashOk: boolean | null; source: string; hash?: string };
/**
 * Report storage for one Swarm request. `complete` only when the on-chain bytes and every file the manifest hashes
 * (the required ones) are saved and verified. `missing` lists required files still to download (free retries).
 */
export type StoredReport = { path: string; bytes: number; hashOk: boolean | null; source: string; at: string; manifest: boolean; files: StoredFile[]; missing: string[]; complete: boolean; resultHash?: string };
/** Outcome and retrieval state of one Swarm request. */
export type Attempt = {
  requestId: Hash; block?: string; swarmStatus?: number; uri?: string; resultHash?: Hash; report?: StoredReport;
  fetchAttempts: number; nextFetchAt: number; lastError?: string;
};
export type Rec = {
  orderId: Hash; payer?: string; events?: number; clientOrderId?: Hash; requestIds: Hash[]; paidTx?: Hash; paidBlock?: string;
  status: string; phase?: string;
  /** The current request's attempt id (o.requestId); its state is attempts[requestId]. */
  current?: Hash;
  attempts: Record<string, Attempt>;
  history: { name: string; block: string; tx: Hash }[]; settledTx?: Hash; refundedTx?: Hash; updatedAt: string; lastError?: string;
  /** Full-refund reserve top-up (only with RESERVE_ADDRESS): the tx, or why none is due ("refused", "already-topped-up"). */
  toppedUpTx?: Hash; topUp?: string;
  /** V8: measured latency (seconds from payment to the Intake callback), the order's deadline, and a late report's hash. */
  latencySec?: number; reportedAt?: number; deliverBy?: number; lateReport?: string;
  /**
   * V8.1 verified-artifact gate: `verification` is "verified" once every required artifact is stored with its hash
   * checked AND report.json validates as imd-picks.report/3 against the chain's delivery time; "invalid" when the
   * bytes are stored but fail the schema (the keeper then rejects the delivery, which refunds the payer).
   */
  /** V9.1: ESPN ids of the purchased events, read from the Intake request body matching the order's bodyHash. */
  purchased?: string[];
  verification?: "pending" | "verified" | "invalid"; schemaErrors?: string[]; artifactsHash?: Hash; verifiedTx?: Hash; rejectedTx?: Hash;
  /** Predictions registered in the knowledge DB from this verified, on-time report (KNOWLEDGE_DB). */
  registered?: number;
};
/**
 * V8.1 latency feed. `samples` are VERIFIED, on-time deliveries only (artifacts retrieved and verified, settled or
 * attested); failures, refusals, unverifiable artifacts, late reports and timeouts are listed in `failures` and can
 * never validate a deadline target. `measuredAt` is the last good pass, so a stalled indexer reads as a stale feed.
 */
export function latencyOf(s: State) {
  const recs = Object.values(s.orders);
  const verified = recs.filter((r) => typeof r.latencySec === "number" && r.latencySec > 0 && r.reportedAt && r.verification === "verified" && (r.status === "Delivered" || r.status === "Settled"));
  const samples = verified.map((r) => ({ events: r.events ?? 1, seconds: r.latencySec as number, at: (r.reportedAt as number) * 1000 }));
  const failures = recs.filter((r) => !verified.includes(r) && (r.status === "Failed" || r.status === "Late" || r.status === "Refunded" || r.phase === "refund-available" || r.verification === "invalid"))
    .map((r) => ({ events: r.events ?? 1, at: (r.reportedAt || r.deliverBy || 0) * 1000, kind: r.status === "Late" || r.lateReport ? "late" : r.verification === "invalid" ? "invalid-report" : r.status === "Failed" ? "failed" : "timeout" }));
  const measuredAt = s.lastPassAt ? Date.parse(s.lastPassAt) : null;
  return { samples, failures, queue: recs.filter((r) => r.status === "Submitted").length, measuredAt, generatedAt: new Date().toISOString(), source: "ImdPicksEscrow.getOrder submittedAt/reportedAt, verified deliveries only" };
}
export type State = { cursor: string; seen: Record<string, true>; orders: Record<string, Rec>; ignored?: { requestId: string; selector: string; block: string; tx: string }[]; lastPassAt?: string; head?: string };

export const GATEWAYS = ["https://ipfs.filebase.io", "https://gateway.pinata.cloud", "https://dweb.link", "https://ipfs.io"];
/**
 * A declared digest in canonical form: lower-case, 0x-prefixed, 32 bytes. The Swarm's delivery manifest writes SHA-256 as
 * bare hex, the chain writes Keccak-256 with 0x; both are accepted, exactly as the browser does (src/swarm.ts hashMatches).
 * Anything else is null (not verifiable).
 */
export const normHash = (h: string) => { const x = (h.trim().startsWith("0x") || h.trim().startsWith("0X") ? `0x${h.trim().slice(2)}` : `0x${h.trim()}`).toLowerCase(); return /^0x[0-9a-f]{64}$/.test(x) ? x : null; };
/** null when there is nothing to check (no hash, or the all-zero hash); otherwise whether the bytes match it as Keccak-256 or SHA-256. */
export const hashOk = (b: Uint8Array, h?: string) => {
  if (!h || /^(0x)?0+$/i.test(h.trim())) return null;
  const x = normHash(h);
  return x !== null && (keccak256(b) === x || sha256(b) === x);
};

export function loadState(file: string, start: bigint): State {
  let s: State;
  try { s = JSON.parse(fs.readFileSync(file, "utf8")) as State; } catch { return { cursor: (start - 1n).toString(), seen: {}, orders: {} }; }
  return repair(s);
}
/**
 * Drops records that are not orders (an earlier version stored CallbackIgnored under "0x"), and moves records written
 * before per-request attempts existed onto them, so an old state file keeps working.
 */
export function repair(s: State): State {
  for (const [k, r] of Object.entries(s.orders)) {
    if (!isBytes32(k)) { delete s.orders[k]; continue; }
    const old = r as Rec & { uri?: string; swarmStatus?: number; resultHash?: Hash; report?: { path: string; bytes: number; hashOk: boolean | null; source: string; at: string }; fetchAttempts?: number; nextFetchAt?: number };
    r.attempts ??= {};
    r.requestIds = (r.requestIds ?? []).filter(isBytes32);
    if ("uri" in old || "swarmStatus" in old || "report" in old || "fetchAttempts" in old) {
      // The old flat fields cannot say which request they described (a re-run never replaced them), so they are
      // dropped: the next pass re-reads the current request's outcome from the Intake and stores its report again.
      delete old.uri; delete old.swarmStatus; delete old.resultHash; delete old.report; delete old.fetchAttempts; delete old.nextFetchAt;
    }
  }
  return s;
}
export function saveState(file: string, s: State) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1));
  fs.renameSync(tmp, file); // atomic on POSIX: a crash leaves the old or the new state, never half of one
}

export async function fetchVerified(uri: string, expect: string | undefined, fetcher: typeof fetch = fetch) {
  const urls = uri.startsWith("ipfs://") ? GATEWAYS.map((g) => `${g}/ipfs/${uri.slice(7)}`) : [uri];
  const errs: string[] = [];
  for (const url of urls) {
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) { errs.push(`${new URL(url).host} HTTP ${res.status}`); continue; }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const ok = hashOk(bytes, expect);
      if (ok === false) { errs.push(`${new URL(url).host} wrong bytes`); continue; }
      return { bytes, url, ok };
    } catch (e) { errs.push(`${new URL(url).host} ${String((e as Error).message).slice(0, 60)}`); }
  }
  throw new Error(errs.join("; "));
}

export type Ctx = { db?: Db; pc: PublicClient; escrow: `0x${string}`; reserve?: `0x${string}`; dataDir: string; confirmations: bigint; keeper?: ReturnType<typeof createWalletClient>; fetcher?: typeof fetch; log?: (m: string) => void };

type ManifestFile = { name?: string; path?: string; url?: string; hash?: string; mediaType?: string; bytes?: number };
/** The Swarm delivery manifest: `{ files: [{ name|path, url, hash?, mediaType?, bytes? }] }`, as the browser reads it (src/swarm.ts). */
export function asManifest(bytes: Uint8Array): ManifestFile[] | undefined {
  let v: unknown;
  try { v = JSON.parse(new TextDecoder().decode(bytes)); } catch { return undefined; }
  if (!v || typeof v !== "object" || !Array.isArray((v as { files?: unknown }).files)) return undefined;
  return ((v as { files: unknown[] }).files.filter((f) => f && typeof f === "object") as ManifestFile[]).slice(0, 32);
}
const safeName = (i: number, n: string) => `${String(i).padStart(2, "0")}-${(n.split("/").pop() || "file").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80)}`;

/**
 * Downloads (or, with `prev`, only re-downloads what is missing) one request's report: the on-chain URI's bytes and,
 * when those are a manifest, every file it lists, each checked against its own hash. Files are written under
 * DATA_DIR/reports/<requestId>/. A file the manifest hashes is required: storage is complete only when all of those
 * are saved and verified. Files without a hash are saved when reachable but never block completion.
 */
export async function storeReport(ctx: Ctx, reqId: Hash, uri: string, resultHash: Hash | undefined, prev?: StoredReport): Promise<StoredReport> {
  // One directory per request id, lower-case, whatever case the caller used (the archive API looks it up that way).
  const rid = reqId.toLowerCase();
  const dir = path.join(ctx.dataDir, "reports", rid);
  fs.mkdirSync(dir, { recursive: true });
  let main: Omit<StoredReport, "files" | "missing" | "complete">;
  let bytes: Uint8Array;
  if (prev) {
    bytes = new Uint8Array(fs.readFileSync(path.join(ctx.dataDir, prev.path)));
    main = { path: prev.path, bytes: prev.bytes, hashOk: prev.hashOk, source: prev.source, at: prev.at, manifest: prev.manifest };
  } else {
    const got = await fetchVerified(uri, resultHash, ctx.fetcher);
    bytes = got.bytes;
    const name = path.basename(new URL(got.url).pathname).replace(/[^A-Za-z0-9._-]/g, "_") || "report";
    fs.writeFileSync(path.join(dir, name), bytes);
    main = { path: path.join("reports", rid, name), bytes: bytes.length, hashOk: got.ok, source: got.url, at: new Date().toISOString(), manifest: false };
  }
  const files = asManifest(bytes);
  if (!files) return index(dir, { ...main, resultHash, manifest: false, files: [], missing: [], complete: main.hashOk !== false });
  const out: StoredFile[] = [];
  const missing: string[] = [];
  for (const [i, f] of files.entries()) {
    const name = f.path ?? f.name ?? f.url ?? `file-${i}`;
    const had = prev?.files.find((x) => x.name === name && (x.hashOk === true || !f.hash));
    if (had) { out.push(had); continue; }
    if (!f.url) { if (f.hash) missing.push(name); continue; }
    try {
      const got = await fetchVerified(f.url, f.hash, ctx.fetcher);
      if (f.hash && got.ok !== true) throw new Error("hash not verifiable");
      const file = safeName(i, name);
      fs.writeFileSync(path.join(dir, file), got.bytes);
      out.push({ name, path: path.join("reports", rid, file), bytes: got.bytes.length, hashOk: got.ok, source: got.url, hash: f.hash });
    } catch (e) {
      if (f.hash) missing.push(name);
      ctx.log?.(`report ${reqId}: ${name} not stored yet: ${String((e as Error).message).slice(0, 120)}`);
    }
  }
  return index(dir, { ...main, resultHash, manifest: true, files: out, missing, complete: missing.length === 0 });
}
/** Writes the archive's own description next to its files, so the HTTP archive needs no state file to serve them. */
function index(dir: string, r: StoredReport): StoredReport {
  const tmp = path.join(dir, `index.json.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(r, null, 1));
  fs.renameSync(tmp, path.join(dir, "index.json"));
  return r;
}

/** keccak256 of the canonical list of verified artifacts: the on-chain result hash, then every stored file's name and hash. */
export const artifactsHashOf = (r: StoredReport, resultHash: string) =>
  keccak256(stringToHex(JSON.stringify([resultHash.toLowerCase(), ...r.files.map((f) => [f.name, f.hash ? normHash(f.hash) : null, f.hashOk])])));
/**
 * The schema half of the gate: finds report.json (the on-chain file itself, or the manifest's report.json) in the
 * verified archive and validates it as imd-picks.report/3 against the chain's delivery time and the order's deadline.
 */
export function verifyArchived(dataDir: string, r: StoredReport, o: { reportedAt: number; deliverBy: number; events: number }, purchased?: string[]): { ok: boolean; errors: string[]; reports: Report[] } {
  const read = (p: string) => { try { return JSON.parse(fs.readFileSync(path.join(dataDir, p), "utf8")) as unknown; } catch { return undefined; } };
  const cands = [r.path, ...r.files.filter((f) => /report\.json$/i.test(f.name) && f.hashOk !== false).map((f) => f.path)];
  for (const p of cands) {
    const b = parseBundle(read(p));
    if (!b) continue;
    // V9.1: exactly one report per purchased event (from the committed Intake request), never a partial bundle.
    const v = validateBundle(b, o.reportedAt * 1000, { deliverByMs: o.deliverBy * 1000, maxEvents: o.events, purchased, requireComplete: true });
    return { ok: v.errors.length === 0, errors: v.errors, reports: v.reports };
  }
  return { ok: false, errors: ["no imd-picks.report/3 report.json among the verified artifacts"], reports: [] };
}

const fresh = (requestId: Hash, block?: string): Attempt => ({ requestId, block, fetchAttempts: 0, nextFetchAt: 0 });

/** One idempotent pass. Returns the new state; the caller persists it. */
export async function pass(ctx: Ctx, s: State): Promise<State> {
  const log = ctx.log ?? (() => {});
  repair(s);
  const head = (await ctx.pc.getBlockNumber()) - ctx.confirmations;
  let from = BigInt(s.cursor) + 1n;
  const touched = new Set<string>();
  while (from <= head) {
    const to = from + 4_999n < head ? from + 4_999n : head;
    for (const ev of await escrowEvents(ctx.pc, ctx.escrow, from, to)) {
      const key = `${ev.tx}:${ev.logIndex}`;
      if (s.seen[key]) continue; // idempotent: each log applied once
      s.seen[key] = true;
      const a = ev.args;
      if (!ev.orderId) {
        // CallbackIgnored (a late or unknown Intake callback) names no order: recorded, never turned into one.
        (s.ignored ??= []).push({ requestId: String(a.requestId), selector: String(a.selector), block: ev.block.toString(), tx: ev.tx });
        continue;
      }
      const r: Rec = (s.orders[ev.orderId] ??= { orderId: ev.orderId, requestIds: [], status: "Submitted", attempts: {}, history: [], updatedAt: "" });
      r.history.push({ name: ev.name, block: ev.block.toString(), tx: ev.tx });
      const addReq = (id: unknown) => {
        if (!isBytes32(id)) return;
        if (!r.requestIds.includes(id)) r.requestIds.push(id);
        r.attempts[id] ??= fresh(id, ev.block.toString());
      };
      if (ev.name === "OrderPaid") { r.payer = String(a.payer); r.events = Number(a.events); r.clientOrderId = a.clientOrderId as Hash; r.paidTx = ev.tx; r.paidBlock = ev.block.toString(); addReq(a.requestId); }
      if (ev.name === "OrderSettled") r.settledTx = ev.tx;
      if (ev.name === "OrderRefunded") r.refundedTx = ev.tx;
      touched.add(ev.orderId);
    }
    s.cursor = to.toString();
    from = to + 1n;
  }
  s.head = head.toString();
  const now = Date.now();
  for (const r of Object.values(s.orders)) {
    const final = r.status === "Settled" || r.status === "Refunded";
    const cur = r.current ? r.attempts[r.current] : undefined;
    // A request still owes work while its outcome is unknown, or it delivered and its report is not completely stored.
    const owes = !cur || cur.swarmStatus === undefined || (cur.swarmStatus === 0 && !cur.report?.complete);
    // A refunded order still owes its reserve top-up until it is paid or known ineligible (the reserve may refill later).
    const owesTopUp = !!ctx.reserve && !!ctx.keeper && r.status === "Refunded" && !r.toppedUpTx && r.topUp !== "refused" && r.topUp !== "already-topped-up";
    if (!touched.has(r.orderId) && final && !owes && !owesTopUp) continue;
    const o: EscrowOrder = await getOrder(ctx.pc, ctx.escrow, r.orderId);
    r.status = o.status; r.phase = phaseOf(o); r.updatedAt = new Date().toISOString();
    // V8 measured Swarm latency (Intake request -> callback), the input of the dynamic research deadlines (/latency).
    if (o.reportedAt > 0 && o.submittedAt > 0) { r.latencySec = o.reportedAt - o.submittedAt; r.events = o.events; r.reportedAt = o.reportedAt; }
    if (o.deliverBy) r.deliverBy = o.deliverBy;
    if (o.lateResultHash && !/^0x0{64}$/.test(o.lateResultHash)) r.lateReport = o.lateResultHash;
    if (o.status === "None" || !isBytes32(o.requestId) || /^0x0{64}$/.test(o.requestId)) continue;
    const reqId = o.requestId;
    if (!r.requestIds.includes(reqId)) r.requestIds.push(reqId);
    const at: Attempt = (r.attempts[reqId] ??= fresh(reqId, reqId === r.requestIds[0] ? r.paidBlock : undefined));
    r.current = reqId;
    if (at.swarmStatus === undefined) {
      const fromBlock = BigInt(at.block ?? r.paidBlock ?? "0");
      const p = await swarmProgress(ctx.pc, reqId, fromBlock);
      if (p.completed && p.status !== undefined) { at.swarmStatus = p.status; at.uri = p.uri || undefined; at.resultHash = p.resultHash; }
    }
    if (at.uri && at.swarmStatus === 0 && !at.report?.complete && now >= at.nextFetchAt) {
      try {
        at.report = await storeReport(ctx, reqId, at.uri, at.resultHash, at.report);
        if (!at.report.complete) throw new Error(`manifest files not stored yet: ${at.report.missing.join(", ")}`);
        at.lastError = undefined;
        log(`report ${reqId} stored (${at.report.bytes} bytes${at.report.manifest ? ` + ${at.report.files.length} files` : ""}, hash ${at.report.hashOk})`);
      } catch (e) {
        at.fetchAttempts++;
        at.nextFetchAt = now + Math.min(3_600_000, 15_000 * 2 ** Math.min(at.fetchAttempts, 8)); // free retries with back-off
        at.lastError = String((e as Error).message).slice(0, 300);
      }
    }
    // V8.1 gate, step 1: retrieval complete (every hashed artifact stored and verified) -> schema and timing check.
    // V9.1: the purchased events come from the Intake request body whose keccak256 the escrow committed as bodyHash.
    // Until that body is read and matches, nothing is verified or rejected (a transient read failure only waits).
    if ((o.status === "Delivered" || o.status === "Settled") && at.report?.complete && at.resultHash && r.verification !== "verified" && !r.purchased) {
      try {
        const body = await requestBody(ctx.pc, reqId, BigInt(at.block ?? r.paidBlock ?? "0"));
        if (!body) at.lastError = "purchased events: the Intake request body is not readable yet; will retry";
        else if (keccak256(body).toLowerCase() !== String(o.bodyHash).toLowerCase()) at.lastError = "purchased events: the Intake request body does not match the order's committed bodyHash; will retry";
        else r.purchased = purchasedEventIds(hexToString(body));
      } catch (e) { at.lastError = `purchased events: ${String((e as Error).message).slice(0, 200)}`; }
    }
    if ((o.status === "Delivered" || o.status === "Settled") && at.report?.complete && at.resultHash && r.verification !== "verified" && r.purchased) {
      const v = verifyArchived(ctx.dataDir, at.report, o, r.purchased);
      r.verification = v.ok ? "verified" : "invalid"; r.schemaErrors = v.ok ? undefined : v.errors.slice(0, 20);
      r.artifactsHash = artifactsHashOf(at.report, at.resultHash);
      if (v.ok && ctx.db) {
        try { r.registered = registerReport(ctx.db, v.reports, { requestId: reqId, resultHash: at.resultHash, confirmedAtMs: o.reportedAt * 1000, late: false }).inserted; }
        catch (e) { log(`register ${reqId}: ${(e as Error).message}`); }
      }
    } else if (o.status === "Delivered" && r.verification === undefined) r.verification = "pending";
    if (ctx.keeper) {
      try {
        if (o.status === "Delivered") {
          // V8.1 gate, step 2: settle ONLY after the verified-artifact attestation. A pending retrieval waits (the escrow
          // refunds it after VERIFY_WINDOW); an invalid report is rejected, which makes the 0.5 IMD refundable now.
          if (!o.verifiedAt && r.verification === "verified" && r.artifactsHash) { r.verifiedTx = await verifyDelivery(ctx.pc, ctx.keeper as never, ctx.escrow, r.orderId, o.resultHash, r.artifactsHash); log(`verified ${r.orderId}`); }
          else if (!o.verifiedAt && r.verification === "invalid") { r.rejectedTx = await rejectDelivery(ctx.pc, ctx.keeper as never, ctx.escrow, r.orderId, stringToHex("report-schema-invalid", { size: 32 })); log(`rejected ${r.orderId}: ${r.schemaErrors?.[0]}`); }
          const m = await getOrder(ctx.pc, ctx.escrow, r.orderId);
          if (m.status === "Delivered" && m.verifiedAt > 0) { r.settledTx = await settle(ctx.pc, ctx.keeper as never, ctx.escrow, r.orderId); log(`settled ${r.orderId}`); }
          else if (m.status === "Failed" || phaseOf(m) === "refund-available") { r.refundedTx = await refund(ctx.pc, ctx.keeper as never, ctx.escrow, r.orderId); log(`refunded ${r.orderId} (delivery not verifiable)`); }
        }
        // Failed (the Swarm reported no result) or timed out: the escrowed 0.5 IMD goes back to the payer automatically.
        else if ((o.status === "Failed" || o.status === "Late" || r.phase === "refund-available") && o.escrow > 0n) { r.refundedTx = await refund(ctx.pc, ctx.keeper as never, ctx.escrow, r.orderId); log(`refunded ${r.orderId}`); }
        const n = await getOrder(ctx.pc, ctx.escrow, r.orderId); r.status = n.status; r.phase = phaseOf(n);
        if (ctx.reserve && n.status === "Refunded" && !r.toppedUpTx) {
          const t = await reserveStatus(ctx.pc, ctx.reserve, r.orderId);
          r.topUp = t.why;
          if (t.why === "eligible") {
            if (!t.covered) throw new Error(`reserve holds ${t.available} wei, below this order's ${t.amount} wei top-up (V10: the 0.5 IMD Swarm share); will retry`);
            r.toppedUpTx = await topUp(ctx.pc, ctx.keeper as never, ctx.reserve, r.orderId); r.topUp = "topped-up"; log(`topped up ${r.orderId}`);
          }
        }
        r.lastError = undefined;
      } catch (e) { r.lastError = `keeper: ${String((e as Error).message).slice(0, 200)}`; }
    }
  }
  s.lastPassAt = new Date().toISOString();
  return s;
}

const mediaType = (n: string) => (/\.md$/i.test(n) ? "text/markdown; charset=utf-8" : /\.json$/i.test(n) ? "application/json" : /\.(txt|csv)$/i.test(n) ? "text/plain; charset=utf-8" : "application/octet-stream");
/** The archive's index for one request, or null. Only read from DATA_DIR/reports/<requestId>/index.json. */
export function archiveIndex(dataDir: string, requestId: string): StoredReport | null {
  if (!isBytes32(requestId)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, "reports", requestId.toLowerCase(), "index.json"), "utf8")) as StoredReport; } catch { return null; }
}
/**
 * One archived artifact by request id and identifier: `result` (or the stored file name) is the on-chain URI's bytes;
 * otherwise a manifest file by its exact name or its file name. Only files whose hash verified, or that had no hash to
 * check, are served; paths are confined to the request's own directory.
 */
export function archiveFile(dataDir: string, requestId: string, artifact: string): { bytes: Uint8Array; name: string } | null {
  const r = archiveIndex(dataDir, requestId);
  if (!r) return null;
  const base = path.resolve(dataDir, "reports", requestId.toLowerCase());
  const pick = (p: string, name: string) => {
    const abs = path.resolve(dataDir, p);
    if (!abs.startsWith(base + path.sep)) return null;
    try { return { bytes: new Uint8Array(fs.readFileSync(abs)), name }; } catch { return null; }
  };
  if ((artifact === "result" || artifact === path.basename(r.path)) && r.hashOk !== false) return pick(r.path, path.basename(r.path));
  const f = r.files.find((x) => x.name === artifact) ?? r.files.find((x) => x.name.split("/").pop() === artifact);
  return f && f.hashOk !== false ? pick(f.path, f.name) : null;
}

/** The read-only HTTP API. Exported for tests; `serve` listens with it. */
/** What a monitor alerts on. `stale` means no successful pass for `staleMs`; the other counts should drain to 0. */
export function healthOf(s: State, staleMs: number, nowMs = Date.now()) {
  const recs = Object.values(s.orders);
  const last = s.lastPassAt ? Date.parse(s.lastPassAt) : NaN;
  const stale = !Number.isFinite(last) || nowMs - last > staleMs;
  const cur = (r: Rec) => (r.current ? r.attempts[r.current] : undefined);
  return {
    ok: !stale, stale, lastPassAt: s.lastPassAt ?? null, cursor: s.cursor, head: s.head ?? null, orders: recs.length,
    researching: recs.filter((r) => r.status === "Submitted" && r.phase !== "refund-available").length,
    deliveredUnsettled: recs.filter((r) => r.status === "Delivered").length,
    verificationPending: recs.filter((r) => r.status === "Delivered" && r.verification !== "verified").length,
    invalidReports: recs.filter((r) => r.verification === "invalid").length,
    refundDue: recs.filter((r) => r.status === "Failed" || r.status === "Late" || r.phase === "refund-available").length,
    late: recs.filter((r) => r.status === "Late" || !!r.lateReport).length,
    reportsPending: recs.filter((r) => cur(r)?.swarmStatus === 0 && !cur(r)?.report?.complete).length,
    keeperErrors: recs.filter((r) => r.lastError).length,
    ignoredCallbacks: s.ignored?.length ?? 0,
  };
}

export function handler(file: string, dataDir: string, staleMs = Number(process.env.HEALTH_STALE_MS ?? 600_000)) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const u = new URL(req.url ?? "/", "http://x");
    const send = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*" }); res.end(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v))); };
    if (req.method !== "GET" && req.method !== "HEAD") return send(405, { error: "read-only" });
    // Private developer accounting is never served here, to anyone: no session, token or origin unlocks it.
    if (u.pathname === "/accounting") return send(403, { error: "developer accounting is not served over HTTP; use the signed-in #/admin view or `node server/indexer.ts --accounting` on the operator's machine" });
    const rep = u.pathname.match(/^\/reports\/(0x[0-9a-fA-F]{64})(?:\/(.+))?$/);
    if (rep) {
      const reqId = rep[1].toLowerCase();
      if (!rep[2]) {
        const r = archiveIndex(dataDir, reqId);
        if (!r) return send(404, { error: "not archived" });
        return send(200, { requestId: reqId, complete: r.complete, resultHash: r.resultHash, main: { name: path.basename(r.path), url: "result", bytes: r.bytes, hashOk: r.hashOk }, files: r.files.filter((f) => f.hashOk !== false).map((f) => ({ name: f.name, url: encodeURIComponent(f.name), bytes: f.bytes, hashOk: f.hashOk, hash: f.hash })), missing: r.missing });
      }
      let artifact: string;
      try { artifact = decodeURIComponent(rep[2]); } catch { return send(400, { error: "bad artifact" }); }
      const got = archiveFile(dataDir, reqId, artifact);
      if (!got) return send(404, { error: "not archived" });
      res.writeHead(200, { "content-type": mediaType(got.name), "content-length": got.bytes.length, "access-control-allow-origin": "*", "cache-control": "public, max-age=31536000, immutable" });
      return res.end(req.method === "HEAD" ? undefined : got.bytes);
    }
    let s: State;
    try { s = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return send(503, { error: "no state yet" }); }
    if (u.pathname === "/latency") return send(200, latencyOf(s));
    if (u.pathname === "/health") { const h = healthOf(s, staleMs); return send(h.ok ? 200 : 503, h); }
    const m = u.pathname.match(/^\/orders\/(0x[0-9a-fA-F]{64})$/);
    if (m) return s.orders[m[1]] ? send(200, s.orders[m[1]]) : send(404, { error: "unknown order" });
    if (u.pathname === "/orders") { const p = u.searchParams.get("payer")?.toLowerCase(); return send(200, Object.values(s.orders).filter((r) => !p || r.payer?.toLowerCase() === p)); }
    send(404, { error: "not found" });
  };
}
function serve(port: number, file: string, dataDir: string) {
  http.createServer(handler(file, dataDir)).listen(port, process.env.HOST ?? "0.0.0.0");
}

async function main() {
  // Defaults: the deployed Mainnet contracts (docs/DEPLOYMENT.md). An override is still verified constant by constant.
  const escrow = parseEscrow(process.env.ESCROW_ADDRESS || DEPLOYED.escrow);
  if (!escrow) { console.error("ESCROW_ADDRESS is not an address"); process.exit(2); }
  const pc = createPublicClient({ chain: mainnet, transport: rpc(process.env.RPC_URL ?? "https://ethereum-rpc.publicnode.com") }) as PublicClient;
  const bad = await verifyEscrow(pc, escrow);
  if (bad.length) { console.error(`Refusing escrow ${escrow}:\n- ${bad.join("\n- ")}`); process.exit(3); }
  const reserveEnv = process.env.RESERVE_ADDRESS ?? DEPLOYED.reserve; // RESERVE_ADDRESS= (empty) disables top-ups
  const reserve = reserveEnv ? parseEscrow(reserveEnv) : undefined;
  if (reserveEnv && !reserve) { console.error("RESERVE_ADDRESS is not an address"); process.exit(2); }
  if (reserve) { const rb = await verifyReserve(pc, reserve, escrow); if (rb.length) { console.error(`Refusing reserve ${reserve}:\n- ${rb.join("\n- ")}`); process.exit(3); } }
  if (process.argv.includes("--accounting")) {
    // Operator console only: the same totals the signed-in #/admin view reads. Never exposed over HTTP.
    console.log(JSON.stringify(await accounting(pc, escrow), (_, v) => (typeof v === "bigint" ? v.toString() : v), 1));
    process.exit(0);
  }
  const dataDir = path.resolve(process.env.DATA_DIR ?? "imd-picks-data");
  const file = path.join(dataDir, "state.json");
  // The verifier's key is supplied by the operator only: KEEPER_PRIVATE_KEY_FILE (a 0600 file / Docker secret) or
  // KEEPER_PRIVATE_KEY. Without one the service runs read-only (indexer, archive, health) and signs nothing.
  const keyFile = process.env.KEEPER_PRIVATE_KEY_FILE;
  const key = ((keyFile && fs.existsSync(keyFile) ? fs.readFileSync(keyFile, "utf8").trim() : "") || process.env.KEEPER_PRIVATE_KEY || undefined) as `0x${string}` | undefined;
  const keeper = key ? createWalletClient({ account: privateKeyToAccount(key), chain: mainnet, transport: rpc(process.env.RPC_URL ?? "https://ethereum-rpc.publicnode.com") }) : undefined;
  // Optional: register verified on-time reports as immutable predictions in the knowledge DB (track record).
  const db = process.env.KNOWLEDGE_DB ? (await import("./knowledge/store.ts")).openDb(path.resolve(process.env.KNOWLEDGE_DB)) : undefined;
  const ctx: Ctx = { db, pc, escrow, reserve: reserve ?? undefined, dataDir, confirmations: BigInt(process.env.CONFIRMATIONS ?? 3), keeper, log: (m) => console.log(new Date().toISOString(), m) };
  let s = loadState(file, BigInt(process.env.START_BLOCK || DEPLOYED.block));
  saveState(file, s);
  if (process.env.PORT) serve(Number(process.env.PORT), file, dataDir);
  const once = process.argv.includes("--once");
  const every = Number(process.env.INTERVAL_MS ?? 30_000);
  for (;;) {
    try { s = await pass(ctx, s); saveState(file, s); ctx.log!(`pass ok: cursor ${s.cursor}, ${Object.keys(s.orders).length} orders`); }
    catch (e) { console.error("pass failed (state kept, retrying):", (e as Error).message); }
    if (once) break;
    await new Promise((r) => setTimeout(r, every));
  }
  if (!process.env.PORT) process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
export { EXPECTED };
