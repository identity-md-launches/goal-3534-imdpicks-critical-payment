/**
 * IMD PICKS settlement Worker (Cloudflare Workers + D1 + one Cron Trigger).
 *
 * scheduled: one keeper pass (keeper.ts): track every escrow order, retrieve and verify the Swarm report, attest and
 *   settle it, or reject and refund it, and top up eligible refunds from the reserve.
 * fetch (read-only, public chain data and hash-verified report bytes only):
 *   GET /health                      keeper freshness, configuration problems, queue
 *   GET /capacity                    whether new paid orders should be accepted now, and why not
 *   GET /latency                     measured delivery latency of verified orders (the site's dynamic deadlines)
 *   GET /orders/<orderId>            one order's tracked state
 *   GET /orders?payer=0x…            wallet-based recovery (the site also recovers from chain logs without this)
 *   GET /reports/<requestId>         the archive index of one delivery
 *   GET /reports/<requestId>/<name>  archived bytes ("result" = the on-chain URI's file); the site re-checks every hash
 *   POST /admin/pass                 run a pass now; requires `Authorization: Bearer <ADMIN_TOKEN>`; no CORS
 * Developer accounting is not served: it is read on chain in the site's signed-in #/admin view.
 */
import { formatEther, type Hash } from "viem";
import { pass, latencyOf, safeError, type Budget } from "./keeper.ts";
import { Store, type D1, type OrderDoc } from "./store.ts";
import { DEPLOYED, keeperAccount, viemChain } from "./chain.ts";

export interface Env {
  DB: D1;
  RPC_URL?: string; VERIFIER_PRIVATE_KEY?: string; ADMIN_TOKEN?: string;
  ALLOWED_ORIGINS?: string; PAYMENTS_OPEN?: string; MAX_OPEN_ORDERS?: string; MIN_VERIFIER_WEI?: string;
  SUBREQUEST_BUDGET?: string; RATE_LIMIT_PER_MIN?: string; STALE_MS?: string; ARCHIVE_MAX_BYTES?: string;
}
const secretsOf = (env: Env) => [env.RPC_URL, env.VERIFIER_PRIVATE_KEY, env.ADMIN_TOKEN];

/**
 * The public shape of one order (recovery and status). An explicit allow-list of chain-derived fields: nothing is
 * passed through by default, and the diagnostic error is re-sanitized (safeError) so no RPC URL, key or token can be
 * reflected, including from rows an older Worker version wrote.
 */
export function publicOrder(d: OrderDoc, secrets: (string | undefined)[] = []) {
  return {
    orderId: d.orderId, payer: d.payer, events: d.events, clientOrderId: d.clientOrderId, requestId: d.requestId, paidTx: d.paidTx, paidBlock: d.paidBlock,
    status: d.status, phase: d.phase, price: d.price, submittedAt: d.submittedAt, deliverBy: d.deliverBy, reportedAt: d.reportedAt, verifiedAt: d.verifiedAt,
    swarmStatus: d.swarmStatus, uri: d.uri, resultHash: d.resultHash, reportComplete: d.reportComplete, missing: d.missing, files: d.files, purchased: d.purchased,
    verification: d.verification, schemaErrors: d.schemaErrors, artifactsHash: d.artifactsHash, fetchAttempts: d.fetchAttempts,
    lastError: d.lastError ? safeError(d.lastError, secrets) : undefined,
    verifiedTx: d.verifiedTx, rejectedTx: d.rejectedTx, settledTx: d.settledTx, refundedTx: d.refundedTx, topUp: d.topUp, toppedUpTx: d.toppedUpTx,
    pending: d.pending ? { kind: d.pending.kind, tx: d.pending.tx, at: d.pending.at } : undefined, latencySec: d.latencySec, history: d.history,
  };
}
type Ctx = { waitUntil(p: Promise<unknown>): void };

const DEFAULT_RPC = "https://ethereum-rpc.publicnode.com";
const DEFAULT_ORIGINS = "https://imdpicks.com,https://www.imdpicks.com,https://imd-picks-you-select-the-ga-e617.imd.site";
const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; };
const isHash = (v: string) => /^0x[0-9a-fA-F]{64}$/.test(v);
const isAddr = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);

/** Exact origins from ALLOWED_ORIGINS, plus `https://*.<suffix>` wildcards (e.g. https://*.imd-picks.pages.dev). */
export function originAllowed(origin: string | null, list: string): boolean {
  if (!origin) return false;
  return list.split(",").map((s) => s.trim()).filter(Boolean).some((o) => {
    if (o === origin) return true;
    const m = /^https:\/\/\*\.([a-z0-9.-]+)$/i.exec(o);
    return !!m && /^https:\/\/[a-z0-9-]+\./i.test(origin) && origin.toLowerCase().endsWith(`.${m[1].toLowerCase()}`);
  });
}
function headers(env: Env, req: Request, extra: Record<string, string> = {}): Headers {
  const h = new Headers({ "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store", ...extra });
  const origin = req.headers.get("origin");
  if (originAllowed(origin, env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS)) { h.set("access-control-allow-origin", origin!); h.set("vary", "Origin"); h.set("access-control-allow-methods", "GET, OPTIONS"); h.set("access-control-max-age", "86400"); }
  return h;
}
const json = (env: Env, req: Request, v: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)), { status, headers: headers(env, req, { "content-type": "application/json; charset=utf-8", ...extra }) });

/** Per-isolate fixed-window limiter (best effort). Add a Cloudflare WAF rate-limiting rule for a global limit. */
const hits = new Map<string, { n: number; reset: number }>();
export function limited(ip: string, perMin: number, now = Date.now()): boolean {
  const h = hits.get(ip);
  if (!h || now >= h.reset) { hits.set(ip, { n: 1, reset: now + 60_000 }); if (hits.size > 5000) hits.clear(); return false; }
  return ++h.n > perMin;
}
/** Constant-time bearer token comparison (both sides hashed first, so length leaks nothing). */
export async function authorized(req: Request, token: string | undefined): Promise<boolean> {
  if (!token || token.length < 32) return false;
  const got = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  const [a, b] = await Promise.all([got, token].map((s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export async function runPass(env: Env, deps: { chain?: import("./keeper.ts").Chain; fetcher?: typeof fetch; nowMs?: () => number; startBlock?: bigint } = {}) {
  const budget: Budget = { left: num(env.SUBREQUEST_BUDGET, 45) };
  const store = new Store(env.DB);
  const v = deps.chain ? { chain: deps.chain, pc: null, problem: undefined } : viemChain(env.RPC_URL || DEFAULT_RPC, env.VERIFIER_PRIVATE_KEY, budget);
  const fetcher: typeof fetch = deps.fetcher ?? ((i, init) => fetch(i, init));
  const r = await pass({ store, chain: v.chain, fetcher, budget, nowMs: deps.nowMs ?? Date.now, startBlock: deps.startBlock ?? DEPLOYED.block, reserve: true, log: (m) => console.log(m), secrets: secretsOf(env), archiveMaxBytes: num(env.ARCHIVE_MAX_BYTES, 20_000_000) });
  if (r.ran) {
    await store.setMeta("keeperProblem", v.problem ?? "");
    if (v.pc && v.chain.keeper && budget.left > 0) { try { await store.setMeta("verifierWei", (await v.pc.getBalance({ address: v.chain.keeper.address as Hash })).toString()); } catch { /* next pass */ } }
  }
  return r;
}

/** Whether a new paid order should be accepted now. The site disables payment unless `accepting` is true. */
export async function capacity(env: Env, store: Store, nowMs = Date.now()) {
  const reasons: string[] = [];
  if ((env.PAYMENTS_OPEN ?? "false").trim().toLowerCase() !== "true") reasons.push("payments-switched-off");
  const key = keeperAccount(env.VERIFIER_PRIVATE_KEY);
  if (!key.account) reasons.push("verifier-key-not-configured");
  const last = Number((await store.meta("lastPassAt")) ?? 0);
  if (!last || nowMs - last > num(env.STALE_MS, 600_000)) reasons.push("keeper-not-running");
  const wei = BigInt((await store.meta("verifierWei")) ?? "0");
  const minWei = BigInt(Math.floor(num(env.MIN_VERIFIER_WEI, 2e15)));
  if (key.account && wei < minWei) reasons.push("verifier-gas-low");
  const queue = await store.openCount();
  const maxOpen = num(env.MAX_OPEN_ORDERS, 8);
  if (queue >= maxOpen) reasons.push("queue-full");
  return { accepting: reasons.length === 0, reasons, queue, maxOpen, lastPassAt: last || null, verifierEth: key.account ? formatEther(wei) : null, escrow: DEPLOYED.escrow, chainId: DEPLOYED.chainId };
}

export default {
  async scheduled(_e: unknown, env: Env, ctx: Ctx) { ctx.waitUntil(runPass(env).then((r) => console.log(JSON.stringify(r)))); },

  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(env, req) });
    const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
    if (limited(ip, num(env.RATE_LIMIT_PER_MIN, 120))) return json(env, req, { error: "rate limited" }, 429, { "retry-after": "60" });
    const store = new Store(env.DB);
    await store.init();
    const p = url.pathname.replace(/\/+$/, "") || "/";

    if (p === "/admin/pass") {
      if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
      if (!(await authorized(req, env.ADMIN_TOKEN))) return new Response("unauthorized", { status: 401 });
      const r = await runPass(env);
      return new Response(JSON.stringify(r), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    if (req.method !== "GET" && req.method !== "HEAD") return json(env, req, { error: "method not allowed" }, 405);

    if (p === "/" || p === "/health") {
      const c = await capacity(env, store);
      const problem = (await store.meta("keeperProblem")) || null;
      const healthy = !c.reasons.includes("keeper-not-running");
      return json(env, req, { ok: healthy, keeperProblem: problem, head: await store.meta("head"), cursor: await store.meta("cursor"), lastPassAt: c.lastPassAt, queue: c.queue, lastErrors: (JSON.parse((await store.meta("lastErrors")) ?? "[]") as string[]).map((x) => safeError(String(x), secretsOf(env))) }, healthy ? 200 : 503);
    }
    if (p === "/capacity") return json(env, req, await capacity(env, store), 200, { "cache-control": "public, max-age=20" });
    if (p === "/latency") return json(env, req, latencyOf(await store.all(), Number((await store.meta("lastPassAt")) ?? 0) || null), 200, { "cache-control": "public, max-age=30" });
    if (p === "/orders") {
      const payer = url.searchParams.get("payer") ?? "";
      if (!isAddr(payer)) return json(env, req, { error: "payer must be an address" }, 400);
      return json(env, req, { payer: payer.toLowerCase(), orders: (await store.byPayer(payer)).map((d) => publicOrder(d, secretsOf(env))) });
    }
    let m = /^\/orders\/(0x[0-9a-fA-F]{64})$/.exec(p);
    if (m) { const d = await store.get(m[1]); return d ? json(env, req, publicOrder(d, secretsOf(env))) : json(env, req, { error: "unknown order" }, 404); }
    m = /^\/reports\/(0x[0-9a-fA-F]{64})$/.exec(p);
    if (m) { const files = await store.artifacts(m[1]); return files.length ? json(env, req, { requestId: m[1].toLowerCase(), files }) : json(env, req, { error: "not archived" }, 404); }
    m = /^\/reports\/(0x[0-9a-fA-F]{64})\/([^/]{1,200})$/.exec(p);
    if (m && isHash(m[1])) {
      const name = decodeURIComponent(m[2]);
      let a = await store.artifact(m[1], name);
      if (!a) { const list = await store.artifacts(m[1]); const hit = list.find((f) => f.name.split("/").pop() === name); if (hit) a = await store.artifact(m[1], hit.name); }
      // Only bytes whose hash verified (or that had no hash to check) are served; the site checks them again.
      if (!a?.body || a.hashOk === false) return json(env, req, { error: "not archived" }, 404);
      return new Response(a.body as unknown as BodyInit, { headers: headers(env, req, { "content-type": a.mediaType || "application/octet-stream", "cache-control": "public, max-age=31536000, immutable", "content-security-policy": "default-src 'none'; sandbox" }) });
    }
    void ctx;
    return json(env, req, { error: "not found" }, 404);
  },
};
