// Offline: renders the real NativeCheckout (web/src/checkout.tsx) with react-dom into a minimal in-memory DOM.
// The wallet hook, schedule helpers and the Intake payment calls are simulated; nothing reaches Ethereum.
// Run from web/: node --test tests/native-checkout-ui.test.mjs
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { build } from "esbuild";
import { games } from "./fixtures/native-body/games.mjs";

const web = fileURLToPath(new URL("..", import.meta.url));

/* ---------- minimal DOM: just what react-dom's client renderer and event system use ---------- */
class FakeNode {
  constructor(doc) { this.ownerDocument = doc; this.childNodes = []; this.parentNode = null; this.listeners = {}; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) + 1] ?? null : null; }
  appendChild(child) { child.parentNode?.removeChild(child); this.childNodes.push(child); child.parentNode = this; return child; }
  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    child.parentNode?.removeChild(child);
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, child); child.parentNode = this; return child;
  }
  removeChild(child) { const i = this.childNodes.indexOf(child); if (i >= 0) this.childNodes.splice(i, 1); child.parentNode = null; return child; }
  addEventListener(type, fn, options) {
    (this.listeners[type] ??= []).push({ fn, capture: typeof options === "boolean" ? options : !!options?.capture });
  }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] ?? []).filter((l) => l.fn !== fn); }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(value) { this.childNodes = []; if (value !== "" && value != null) this.appendChild(this.ownerDocument.createTextNode(String(value))); }
}
class FakeText extends FakeNode {
  constructor(doc, value) { super(doc); this.nodeType = 3; this.nodeName = "#text"; this.nodeValue = value; }
  get textContent() { return this.nodeValue; }
  set textContent(value) { this.nodeValue = value; }
}
class FakeElement extends FakeNode {
  constructor(doc, tag) {
    super(doc); this.nodeType = 1; this.tagName = tag.toUpperCase(); this.nodeName = this.tagName;
    this.namespaceURI = "http://www.w3.org/1999/xhtml"; this.attributes = {}; this.style = {};
  }
  get type() { return this.attributes.type; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  hasAttribute(name) { return name in this.attributes; }
  removeAttribute(name) { delete this.attributes[name]; }
  focus() {} blur() {}
}
class FakeDocument extends FakeNode {
  constructor() {
    super(null); this.ownerDocument = this; this.nodeType = 9; this.nodeName = "#document";
    this.documentElement = new FakeElement(this, "html"); this.body = new FakeElement(this, "body");
    this.documentElement.appendChild(this.body); this.activeElement = null;
  }
  createElement(tag) { return new FakeElement(this, tag); }
  createTextNode(value) { return new FakeText(this, value); }
  querySelector() { return null; }
}
function dispatch(target, type) {
  const path = [];
  for (let node = target; node; node = node.parentNode) path.push(node);
  const event = {
    type, target, bubbles: true, cancelable: true, defaultPrevented: false, timeStamp: Date.now(), stopped: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; },
  };
  for (const [nodes, capture] of [[[...path].reverse(), true], [path, false]]) {
    for (const node of nodes) {
      event.currentTarget = node;
      for (const l of node.listeners[type] ?? []) if (l.capture === capture) l.fn.call(node, event);
      if (event.stopped) return event;
    }
  }
  return event;
}
const all = (node, test, out = []) => { if (test(node)) out.push(node); node.childNodes.forEach((c) => all(c, test, out)); return out; };

const store = new Map();
globalThis.localStorage = {
  get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null,
  getItem: (k) => store.has(k) ? store.get(k) : null, setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); }, clear: () => store.clear(),
};
globalThis.document = new FakeDocument();
globalThis.window = globalThis;
globalThis.HTMLIFrameElement = class {};
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// React's bundled act() queues work on a MessageChannel; Node's real ports would keep the test process alive.
globalThis.MessageChannel = class {
  constructor() {
    const port1 = { onmessage: null, close() {} };
    this.port1 = port1;
    this.port2 = { postMessage: (data) => setImmediate(() => port1.onmessage?.({ data })), close() {} };
  }
};

/* ---------- simulated wallet, schedule and Intake payment calls, bound only for checkout.tsx ---------- */
const fake = globalThis.__checkoutFake = {};
const fakes = {
  "./wallet": `
    export const useWallet = () => globalThis.__checkoutFake.wallet;
    export const useDialog = () => {};`,
  "./games": `
    export const SCHEDULE_TTL = 120000;
    export const useSlip = () => globalThis.__checkoutFake.games;
    export const liveSlip = (games) => games;
    export const recheckForPayment = async (games) => ({ status: "ok", changed: false, eligible: games });`,
  "./native/payment": `
    export { validateNativeBody } from ${JSON.stringify(join(web, "src/native/payment.ts"))};
    export const quoteNativePayment = (...a) => globalThis.__checkoutFake.quote(...a);
    export const submitNativePayment = (...a) => globalThis.__checkoutFake.submit(...a);
    export const reopenNativePayment = (...a) => globalThis.__checkoutFake.reopen(...a);`,
};
const bundle = await build({
  stdin: {
    contents: `
      export { NativeCheckout } from "./src/checkout";
      export { nativeJobBody } from "./src/native/body";
      export { jobBody } from "./src/orders";
      export { publicClient } from "./src/config";
      export { LANGS, setLang, tr, hasEntry } from "./src/i18n";
      export { createElement } from "react";
      export { act } from "react";
      export { createRoot } from "react-dom/client";`,
    resolveDir: web, loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", jsx: "automatic", write: false, logLevel: "error",
  loader: { ".woff2": "empty", ".css": "empty" },
  define: { "import.meta.env": JSON.stringify({ VITE_PAID_RESEARCH_OPEN: "true" }) },
  plugins: [{
    name: "checkout-fakes",
    setup(b) {
      b.onResolve({ filter: /^\.\/(wallet|games|native\/payment)$/ }, (args) =>
        args.importer.endsWith(join("src", "checkout.tsx")) ? { path: args.path, namespace: "fake" } : undefined);
      b.onLoad({ filter: /.*/, namespace: "fake" }, (args) => ({ contents: fakes[args.path], loader: "js", resolveDir: web }));
    },
  }],
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const { NativeCheckout, nativeJobBody, jobBody, publicClient, LANGS, setLang, tr, hasEntry, createElement, act, createRoot } = ui;

const CHAIN_ID = 1;
const payer = "0x" + "ab".repeat(20);
const PRICE = 2_000_000_000_000_000_000n;
const hash = (c) => "0x" + c.repeat(64);
const selected = games.slice(0, 2);
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const quietConsole = console.error;
// Promise callbacks of the simulated wallet settle between act() scopes; React's dev warning about that is noise here.
console.error = (...args) => { if (!/not wrapped in act/.test(String(args[0]))) quietConsole(...args); };

let chain, walletCalls, receipts, root, container, submitted;
beforeEach(() => {
  store.clear();
  setLang("en");
  chain = { amount: PRICE, allowance: 0n, balance: PRICE * 5n, eth: 10n ** 18n, gas: 10n ** 15n };
  walletCalls = [];
  receipts = {};
  submitted = [];
  const client = {
    async writeContract(request) {
      walletCalls.push(request.functionName);
      if (request.functionName === "approve") { chain.allowance = request.args[1]; return hash("a"); }
      throw Object.assign(new Error("User rejected the request."), { code: 4001 });
    },
  };
  fake.games = selected;
  fake.wallet = {
    address: payer, balance: chain.balance, ethBalance: chain.eth, chainId: CHAIN_ID, client,
    openSheet() {}, switchChain() {}, refresh() {},
  };
  fake.quote = async () => ({ ...chain });
  fake.reopen = async (_payer, _slip, txHash) => txHash;
  // Mirrors the order of submitNativePayment: approve and wait for it to be mined, then ask for the Intake request.
  fake.submit = async (p) => {
    if (chain.allowance < p.amount) await p.wallet.writeContract({ functionName: "approve", args: ["intake", p.amount] });
    return p.wallet.writeContract({ functionName: "request" });
  };
  publicClient.getTransactionReceipt = async ({ hash: h }) => {
    if (!receipts[h]) throw new Error("Transaction receipt not found.");
    return receipts[h];
  };
});

async function render(gamesToShow = selected) {
  fake.games = gamesToShow;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(createElement(NativeCheckout, { onClose() {}, onSubmitted: (h) => submitted.push(h) })); });
  await settle();
}
async function unmount() { await act(async () => root.unmount()); container.parentNode?.removeChild(container); }
const text = () => container.textContent;
const buttons = () => all(container, (n) => n.tagName === "BUTTON");
const button = (re) => buttons().find((b) => re.test(b.textContent));
const disabled = (b) => b.hasAttribute("disabled");
async function click(node) { await act(async () => { dispatch(node, "click"); }); await settle(); }
async function acceptAge() {
  const box = all(container, (n) => n.tagName === "INPUT")[0];
  box.checked = true;
  await click(box);
}
function saveOrder(slipId, txHash) {
  const key = `imd-picks:native-attempt:v1:${payer}:${txHash}`;
  localStorage.setItem(key, JSON.stringify({ key, payer, slipId, body: "{}", amount: PRICE.toString(), createdAt: Date.now(), fromBlock: "1", txHash }));
}
const slipOf = (gs) => jobBody(gs, "", "", "en").slipId;
const APPROVE = "Your wallet will first ask you to approve the quoted IMD amount.";

test("(1) a saved order for the same selection disables Pay and offers only to open that request", async () => {
  saveOrder(slipOf(selected), hash("1"));
  await render();
  await acceptAge();
  const pay = button(/^Pay /);
  assert.ok(pay, "the Pay button is still rendered");
  assert.match(pay.textContent, /^Pay 2 IMD and start research$/);
  assert.ok(disabled(pay), "Pay stays disabled while the earlier request for this selection is unresolved");
  assert.match(text(), /An earlier order exists for this selection\./);
  assert.ok(!text().includes(APPROVE), "no approval invitation while the only offer is to open the earlier request");
  const open = buttons().filter((b) => /^Open request /.test(b.textContent) && !disabled(b));
  assert.ok(open.length >= 1);
  await click(open[0]);
  assert.deepEqual(submitted, [hash("1")], "opening hands the earlier transaction to the tracker");
  assert.deepEqual(walletCalls, [], "the wallet is never asked to sign");
  await unmount();
});

test("(1) Pay stays enabled for another selection's order, and for an order whose request reverted", async () => {
  saveOrder(slipOf(games.slice(5, 6)), hash("2"));
  await render();
  await acceptAge();
  assert.ok(!disabled(button(/^Pay /)), "an order for a different selection does not block payment");
  assert.ok(!text().includes("An earlier order exists for this selection."));
  await unmount();

  store.clear();
  saveOrder(slipOf(selected), hash("3"));
  receipts[hash("3")] = { status: "reverted", from: payer };
  await render();
  await acceptAge();
  assert.ok(!disabled(button(/^Pay /)), "a reverted request is retried by the payment code, so Pay is offered");
  await unmount();

  store.clear();
  saveOrder(slipOf(selected), hash("4"));
  receipts[hash("4")] = { status: "success", from: payer };
  await render();
  await acceptAge();
  assert.ok(disabled(button(/^Pay /)), "a mined request for this selection still blocks Pay");
  await unmount();
});

test("(2) after the wallet declines the Intake request, the mined approval is read back and the approval note goes", async () => {
  await render();
  await acceptAge();
  assert.ok(text().includes(APPROVE), "before paying, the allowance is short and the note is shown");
  const pay = button(/^Pay /);
  assert.ok(!disabled(pay));
  await click(pay);
  assert.deepEqual(walletCalls, ["approve", "request"]);
  assert.match(text(), /Request declined in the wallet\./);
  assert.ok(!text().includes(APPROVE), "the refreshed quote shows the approval is already in place");
  assert.ok(!disabled(button(/^Pay /)), "the customer can choose Pay again");
  assert.deepEqual(submitted, []);
  await unmount();
});

test("(2) any error after an approval refreshes the quote, and a declined approval keeps the note", async () => {
  fake.submit = async (p) => {
    await p.wallet.writeContract({ functionName: "approve", args: ["intake", p.amount] });
    throw new Error("The schedule or odds changed. Review the selection before paying.");
  };
  await render();
  await acceptAge();
  await click(button(/^Pay /));
  assert.match(text(), /The schedule or odds changed/);
  assert.ok(!text().includes(APPROVE));
  await unmount();

  chain.allowance = 0n;
  let quotes = 0;
  fake.quote = async () => { quotes++; return { ...chain }; };
  fake.submit = async (p) => p.wallet.writeContract({ functionName: "approve-declined", args: ["intake", p.amount] });
  await render();
  await acceptAge();
  const before = quotes;
  await click(button(/^Pay /));
  assert.ok(quotes > before, "the quote is read again after a wallet error");
  assert.ok(text().includes(APPROVE), "the allowance is still short, so the note stays");
  await unmount();
});

// The checkout builds the body in the page language (a translated report adds lines), so do the same here.
function limitError(gs, lang) {
  try { nativeJobBody(gs, "", "", lang); } catch (error) { return error; }
  return null;
}
const objectiveGames = () => [{ ...games[0], label: "a".repeat(9000) }];
// CJK labels: 3 UTF-8 bytes per character, so the byte limit is reached before the character limit.
function byteGames(lang) {
  for (let n = 3000; n <= 5400; n += 50) {
    const gs = [{ ...games[0], label: "東".repeat(n) }];
    if (limitError(gs, lang)?.template?.includes("UTF-8 bytes")) return gs;
  }
  return null;
}

for (const [name, pick, english] of [
  ["objective-limit", objectiveGames, /^Research objective exceeds 8000 characters \(\d+\); shorten the question, feedback or selection details\. No events were dropped\.$/],
  ["byte-limit", byteGames, /^Research job body exceeds 16384 UTF-8 bytes \(\d+\); shorten the question, feedback or selection details\. No events were dropped\.$/],
]) {
  test(`(3) the ${name} error is translated with its numbers in every catalogue language`, async () => {
    try {
      for (const { id } of LANGS) {
        const gs = pick(id);
        assert.ok(gs, `${id}: fixture reaches the ${name}`);
        const error = limitError(gs, id);
        assert.match(error.message, english, `${id}: English text is unchanged`);
        const numbers = Object.values(error.values).map(String);
        setLang(id);
        await render(gs);
        const alerts = all(container, (n) => n.getAttribute?.("role") === "alert").map((n) => n.textContent);
        const expected = tr(error.template, error.values);
        assert.ok(hasEntry(id, error.template), `${id} has a catalogue entry`);
        assert.deepEqual(alerts, [expected], `${id}: the alert is the translated template`);
        assert.ok(!/[{}]/.test(expected), `${id}: every placeholder is filled`);
        for (const n of numbers) assert.ok(expected.includes(n), `${id}: shows ${n}`);
        if (id === "en" || id === "en-NG") assert.equal(expected, error.message);
        else assert.notEqual(expected, error.message, `${id}: not left in English`);
        await unmount();
      }
    } finally { setLang("en"); }
  });
}
