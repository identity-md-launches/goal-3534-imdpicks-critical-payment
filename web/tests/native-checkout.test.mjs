// Offline wallet and Ethereum RPC doubles. Run from web with node --test tests/native-checkout.test.mjs.
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import {
  encodeAbiParameters, encodeEventTopics, getAddress, stringToHex, zeroAddress,
} from "viem";

const web = fileURLToPath(new URL("..", import.meta.url));
let bundleInstance = 0;
async function loadSource(flag) {
  const bundle = await build({
    stdin: {
      contents: `
        export * from "./src/native/payment";
        export * from "./src/native/orders";
        export * from "./src/native/policy";
        export { jobBody } from "./src/orders";
        export { nativeJobBody } from "./tests/fixtures/native-checkout/body";
        export { LEAGUES } from "./src/games";
        export { ESCROW, ESCROW_FROM_BLOCK, IMD, INTAKE, INTAKE_DEPLOY_BLOCK, JOB_ACTION, intakeAbi, publicClient } from "./src/config";
        export { clientOrderId } from "./src/engine/sdk";
        export { TransactionReceiptNotFoundError, TransactionNotFoundError } from "viem";
      `,
      resolveDir: web,
      loader: "ts",
    },
    bundle: true, format: "esm", platform: "node", jsx: "automatic", write: false,
    loader: { ".woff2": "empty", ".css": "empty" },
    define: { "import.meta.env": JSON.stringify(flag === undefined ? {} : { VITE_PAID_RESEARCH_OPEN: flag }) },
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}#${bundleInstance++}`);
}

const source = await loadSource("true");
const {
  ESCROW, ESCROW_FROM_BLOCK, IMD, INTAKE, JOB_ACTION, intakeAbi, INTAKE_DEPLOY_BLOCK, publicClient,
  clientOrderId, LEAGUES, jobBody, nativeJobBody,
  submitNativePayment, reopenNativePayment, quoteNativePayment, validateNativeBody, nativeOrdersOf, nativeAttemptsOf,
  saveNativeJob, startNativeAttempt, TransactionReceiptNotFoundError, TransactionNotFoundError,
} = source;

const payer = getAddress("0x" + "ab".repeat(20));
const other = getAddress("0x" + "42".repeat(20));
const id = (c) => "0x" + c.repeat(64);
const APPROVAL = id("1");
const TX = id("2");
const NEW_TX = id("3");
const OLD_TX = id("4");
const REQUEST = id("5");
const REPLACEMENT = id("6");
const BLOCK = INTAKE_DEPLOY_BLOCK + 10n;
const PRICE = 503_000_000_000_000_101n;
const QUESTION = "How does rest affect this game?";
const league = LEAGUES.find((item) => item.name === "NBA");
const game = {
  key: "basketball/nba/401",
  league,
  start: "2099-04-01T12:00:00.000Z",
  label: "Away at Home",
  title: "Away at Home",
  espnId: "401",
  competitors: [],
};
const body = nativeJobBody([game], QUESTION);
const legacy = jobBody([game], QUESTION);

let state, writes, reads, simulations, estimates;
beforeEach(() => {
  const storage = new Map();
  globalThis.localStorage = {
    get length() { return storage.size; },
    key: (index) => [...storage.keys()][index] ?? null,
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  state = {
    price: PRICE, allowance: 0n, balance: 6n * PRICE, eth: 10n ** 18n,
    account: payer, chain: 1, approvalStatus: "success", nonce: 9,
    receipts: new Map(), logs: [], escrowLogs: [], head: BLOCK,
  };
  writes = []; reads = []; simulations = []; estimates = [];

  Object.assign(publicClient, {
    readContract: async (call) => {
      reads.push(call);
      switch (call.functionName) {
        case "priceOf": return state.price;
        case "allowance": return state.allowance;
        case "balanceOf": return state.balance;
        default: throw new Error(`Unexpected contract call ${call.functionName}`);
      }
    },
    getLogs: async ({ address, fromBlock, toBlock }) => address === INTAKE
      ? state.logs.filter((log) => fromBlock <= log.blockNumber && log.blockNumber <= toBlock) : [],
    getContractEvents: async ({ address, eventName, args, fromBlock, toBlock }) => {
      assert.equal(address, ESCROW);
      assert.equal(eventName, "OrderPaid");
      assert.equal(args.payer, payer);
      if (state.escrowError) throw new Error(state.escrowError);
      return state.escrowLogs.filter((log) => fromBlock <= log.blockNumber && log.blockNumber <= toBlock);
    },
    getChainId: async () => 1,
    getBlockNumber: async () => state.head,
    getGasPrice: async () => 20_000_000_000n,
    estimateFeesPerGas: async () => {
      if (state.legacyFees) throw new Error("EIP-1559 fees unavailable");
      return { maxFeePerGas: 40_000_000_000n };
    },
    estimateContractGas: async (call) => {
      estimates.push(call);
      if (state.estimateError) throw new Error("Gas estimation unavailable");
      if (call.functionName === "approve") return 50_000n;
      assert.equal(call.functionName, "request");
      assert.ok(state.allowance >= state.price);
      return 200_001n;
    },
    getBalance: async () => state.eth,
    getTransactionCount: async ({ blockNumber, blockTag }) => {
      if (blockTag === "pending") {
        if (state.pendingError) throw new Error("Pending nonce unavailable");
        return state.pendingNonce ?? state.nonce;
      }
      return state.replacement && blockNumber >= state.head ? state.nonce + 1 : state.nonce;
    },
    getBlock: async () => ({ timestamp: 1_800_000_000n, transactions: state.replacement ? [state.replacement] : [] }),
    getTransaction: async ({ hash }) => { throw new TransactionNotFoundError({ hash }); },
    getTransactionReceipt: async ({ hash }) => {
      if (state.receiptError) throw new Error(state.receiptError);
      if (!state.receipts.has(hash)) throw new TransactionReceiptNotFoundError({ hash });
      return state.receipts.get(hash);
    },
    waitForTransactionReceipt: async ({ hash, onReplaced }) => {
      assert.equal(hash, APPROVAL);
      if (state.cancelApproval) onReplaced({ reason: "cancelled" });
      if (state.approvalStatus === "success" && !state.cancelApproval) state.allowance = PRICE;
      await state.afterApproval?.();
      return { status: state.approvalStatus };
    },
    simulateContract: async (request) => {
      simulations.push(request);
      await state.onSimulation?.();
      return { request };
    },
  });
});

function payment(overrides = {}) {
  return {
    payer, slipId: legacy.slipId, legacyId: legacy.legacyId, body, amount: PRICE,
    assertCurrent() { if (state.selectionChanged) throw new Error("selection changed"); },
    assertFresh() { if (state.expired) throw new Error("schedule expired"); },
    async checkSchedule() {
      if (state.stale) throw new Error("stale schedule");
      await state.onSchedule?.();
    },
    wallet: {
      getAddresses: async () => [state.account],
      getChainId: async () => state.chain,
      request: async ({ method, params }) => {
        assert.equal(method, "eth_getTransactionByHash");
        assert.ok([TX, NEW_TX].includes(params[0]));
        return { nonce: `0x${state.nonce.toString(16)}` };
      },
      async writeContract(call) {
        writes.push(call);
        if (call.functionName === "approve") {
          if (state.rejectApproval) throw Object.assign(new Error("Approval rejected"), { code: 4001 });
          return APPROVAL;
        }
        if (state.walletError) {
          state.onWalletError?.();
          throw state.walletError;
        }
        await state.beforeRequestHash?.();
        return state.hash ?? TX;
      },
    },
    ...overrides,
  };
}

function requestedLog(text = body) {
  const args = {
    requestId: REQUEST, payer, action: JOB_ACTION, body: stringToHex(text),
    callbackTarget: zeroAddress, callbackSelector: "0x00000000", asset: IMD, amount: PRICE,
  };
  return {
    address: INTAKE, blockNumber: state.head, transactionHash: OLD_TX, logIndex: 0, args,
    topics: encodeEventTopics({ abi: intakeAbi, eventName: "Requested", args }),
    data: encodeAbiParameters(
      [{ type: "bytes" }, { type: "address" }, { type: "bytes4" }, { type: "address" }, { type: "uint256" }],
      [args.body, args.callbackTarget, args.callbackSelector, args.asset, args.amount],
    ),
  };
}

const names = () => writes.map((call) => call.functionName);

test("open policy is exact and defaults closed independently of the archive", async () => {
  assert.equal(source.NATIVE_RESEARCH_OPEN, true);
  for (const flag of [undefined, "TRUE"]) {
    const closed = await loadSource(flag);
    assert.equal(closed.NATIVE_RESEARCH_OPEN, false);
    await assert.rejects(closed.submitNativePayment(payment()), /paused/);
  }
  assert.deepEqual(writes, []);
});

test("exact live quote, exact approval and one simulated no-callback Intake request", async () => {
  assert.equal((await quoteNativePayment(payer, body)).amount, PRICE);
  assert.deepEqual(await submitNativePayment(payment()), { kind: "submitted", txHash: TX });
  assert.deepEqual(names(), ["approve", "request"]);
  assert.equal(writes[0].address, IMD);
  assert.equal(writes[0].account, payer);
  assert.deepEqual(writes[0].args, [INTAKE, PRICE]);
  assert.equal(simulations.length, 1);
  assert.equal(writes[1], simulations[0]);
  assert.equal(writes[1].address, INTAKE);
  assert.equal(writes[1].account, payer);
  assert.equal(writes[1].chain.id, 1);
  assert.equal(writes[1].value, undefined);
  assert.deepEqual(writes[1].args, [
    stringToHex("job.open@job-1", { size: 32 }), stringToHex(body),
    { target: zeroAddress, selector: "0x00000000" }, IMD, PRICE,
  ]);
  assert.ok(reads.filter((call) => call.functionName === "priceOf").every((call) =>
    call.address === INTAKE && call.args[0] === JOB_ACTION && call.args[1] === IMD));
  assert.deepEqual(nativeOrdersOf(payer).map(({ createdAt, ...rest }) => {
    assert.ok(createdAt <= Date.now() && createdAt > 0);
    return rest;
  }), [{ payer, txHash: TX, slipId: legacy.slipId, body, amount: PRICE.toString() }]);
  await Promise.resolve();
  assert.equal(nativeAttemptsOf(payer, legacy.slipId)[0].nonce, 9);
});

test("sufficient allowance skips approval", async () => {
  state.allowance = PRICE + 1n;
  await submitNativePayment(payment());
  assert.deepEqual(names(), ["request"]);
});

test("approval rejection, revert and cancellation each stop the request", async () => {
  state.rejectApproval = true;
  await assert.rejects(submitNativePayment(payment()), /Approval rejected/);
  state.rejectApproval = false;
  state.approvalStatus = "reverted";
  await assert.rejects(submitNativePayment(payment()), /approval did not succeed/);
  state.approvalStatus = "success";
  state.cancelApproval = true;
  await assert.rejects(submitNativePayment(payment()), /approval did not succeed/);
  assert.deepEqual(names(), ["approve", "approve", "approve"]);
  assert.deepEqual(simulations, []);
  assert.deepEqual(nativeOrdersOf(payer), []);
});

test("changed price requires a new consent even after approval or after simulation", async () => {
  state.price = PRICE + 1n;
  assert.deepEqual(await submitNativePayment(payment()), { kind: "price", amount: PRICE + 1n });
  assert.deepEqual(writes, []);
  state.price = PRICE;
  state.afterApproval = () => { state.price = PRICE - 1n; };
  assert.deepEqual(await submitNativePayment(payment()), { kind: "price", amount: PRICE - 1n });
  assert.deepEqual(names(), ["approve"]);
  state.onSimulation = () => { state.price = PRICE - 2n; };
  assert.deepEqual(await submitNativePayment(payment({ amount: PRICE - 1n })), { kind: "price", amount: PRICE - 2n });
  assert.deepEqual(names(), ["approve"]);
  state.onSimulation = undefined;
  await submitNativePayment(payment({ amount: PRICE - 2n }));
  assert.equal(writes.at(-1).args[4], PRICE - 2n);
});

test("stale schedule and selection changes before and after simulation stop payment", async () => {
  state.allowance = PRICE;
  state.stale = true;
  await assert.rejects(submitNativePayment(payment()), /stale schedule/);
  state.stale = false;
  state.onSimulation = () => { state.selectionChanged = true; };
  await assert.rejects(submitNativePayment(payment()), /selection changed/);
  state.selectionChanged = false;
  state.onSimulation = () => { state.expired = true; };
  await assert.rejects(submitNativePayment(payment()), /schedule expired/);
  assert.deepEqual(writes, []);
});

test("wallet account and network are checked after awaits", async () => {
  state.afterApproval = () => { state.account = other; };
  await assert.rejects(submitNativePayment(payment()), /account or network changed/);
  assert.deepEqual(names(), ["approve"]);
  state.account = payer;
  state.onSimulation = () => { state.chain = 10; };
  await assert.rejects(submitNativePayment(payment()), /account or network changed/);
  assert.deepEqual(names(), ["approve"]);
});

test("an earlier direct or historical escrow payment can be opened without a new write", async () => {
  state.logs = [requestedLog(legacy.body)];
  assert.deepEqual(await submitNativePayment(payment()), { kind: "historical", href: `#/r/${REQUEST}/${BLOCK}` });
  state.logs = [];
  state.head = ESCROW_FROM_BLOCK + 1n;
  state.escrowLogs = [{ blockNumber: state.head, args: { clientOrderId: clientOrderId(legacy.slipId, 3) } }];
  assert.deepEqual(await submitNativePayment(payment()), { kind: "historical", href: "#/mine" });
  assert.deepEqual(writes, []);
});

test("an unreadable historical ledger prevents a charge", async () => {
  state.head = ESCROW_FROM_BLOCK + 1n;
  state.escrowError = "archive RPC unavailable";
  await assert.rejects(submitNativePayment(payment()), /archive RPC unavailable/);
  assert.deepEqual(writes, []);
});

test("an exact native duplicate can reconstruct the tracker order without prior browser storage", async () => {
  state.logs = [requestedLog()];
  state.receipts.set(OLD_TX, { status: "success", from: payer, to: INTAKE, blockNumber: BLOCK, logs: state.logs });
  state.price = PRICE + 100n;
  assert.deepEqual(await submitNativePayment(payment()), { kind: "reopen", txHash: OLD_TX });
  assert.deepEqual(nativeOrdersOf(payer), [{
    txHash: OLD_TX, payer, slipId: legacy.slipId, body, amount: PRICE.toString(), createdAt: 1_800_000_000_000,
  }]);
  assert.deepEqual(writes, []);
});

test("persisted hashes and job mappings are restored with no payment flag", async () => {
  state.allowance = PRICE;
  await submitNativePayment(payment());
  saveNativeJob(TX, REQUEST, "job-fixture");
  const reloaded = await loadSource("true");
  assert.deepEqual(reloaded.nativeOrdersOf(payer.toLowerCase()).map(({ txHash, requestId, jobId, paid }) =>
    ({ txHash, requestId, jobId, paid })), [{ txHash: TX, requestId: REQUEST, jobId: "job-fixture", paid: undefined }]);
  Object.assign(reloaded.publicClient, {
    getTransactionReceipt: async ({ hash }) => { throw new reloaded.TransactionReceiptNotFoundError({ hash }); },
    getBlockNumber: publicClient.getBlockNumber,
    getTransactionCount: publicClient.getTransactionCount,
  });
  assert.deepEqual(await reloaded.submitNativePayment(payment()), { kind: "reopen", txHash: TX });
  assert.deepEqual(names(), ["request"]);
});

test("unknown receipt RPC, unseen hash and a pending nonce all prevent repayment", async () => {
  state.allowance = PRICE;
  await submitNativePayment(payment());
  state.receiptError = "RPC unavailable";
  await assert.rejects(submitNativePayment(payment()), /RPC unavailable/);
  state.receiptError = undefined;
  assert.deepEqual(await submitNativePayment(payment()), { kind: "reopen", txHash: TX });
  assert.deepEqual(names(), ["request"]);
});

test("a mined replacement with the same request reopens the replacement hash", async () => {
  state.allowance = PRICE;
  await submitNativePayment(payment());
  state.head += 2n;
  state.replacement = { from: payer, nonce: state.nonce, hash: REPLACEMENT };
  state.receipts.set(REPLACEMENT, { status: "success", from: payer, to: INTAKE, logs: [requestedLog()] });
  assert.equal(await reopenNativePayment(payer, legacy.slipId, TX), REPLACEMENT);
  assert.deepEqual(await submitNativePayment(payment()), { kind: "reopen", txHash: REPLACEMENT });
  assert.equal(nativeAttemptsOf(payer, legacy.slipId)[0].txHash, TX);
  assert.equal(nativeOrdersOf(payer)[0].txHash, REPLACEMENT);
  assert.deepEqual(names(), ["request"]);
});

test("a mined cancellation or revert permits a new consent while preserving earlier hashes", async () => {
  state.allowance = PRICE;
  await submitNativePayment(payment());
  state.receipts.set(TX, { status: "reverted", from: payer });
  state.hash = NEW_TX;
  state.nonce += 1;
  assert.deepEqual(await submitNativePayment(payment()), { kind: "submitted", txHash: NEW_TX });
  state.head += 1n;
  state.replacement = { from: payer, nonce: state.nonce, hash: REPLACEMENT };
  state.receipts.set(REPLACEMENT, { status: "success", from: payer, logs: [] });
  state.logs = [requestedLog(legacy.body)];
  assert.equal((await submitNativePayment(payment())).kind, "historical");
  const attempts = nativeAttemptsOf(payer, legacy.slipId);
  assert.ok(attempts.some((a) => a.txHash === TX));
  assert.ok(attempts.some((a) => a.txHash === NEW_TX && a.observedReplacementHash === REPLACEMENT));
  assert.deepEqual(names(), ["request", "request"]);
});

test("same-wallet simultaneous sends are locked and a nonce advance guards an unknown wallet error", async () => {
  state.allowance = PRICE;
  let entered, release;
  const entering = new Promise((resolve) => { entered = resolve; });
  state.beforeRequestHash = () => { entered(); return new Promise((resolve) => { release = resolve; }); };
  const submit = submitNativePayment(payment());
  await entering;
  await assert.rejects(submitNativePayment(payment()), /already waiting/);
  release();
  await submit;
  assert.deepEqual(names(), ["request"]);

  const differentQuestion = "How does travel affect these teams?";
  const otherLegacy = jobBody([game], differentQuestion);
  const different = payment({
    slipId: otherLegacy.slipId, legacyId: otherLegacy.legacyId, body: nativeJobBody([game], differentQuestion),
  });
  state.walletError = new Error("Network disconnected during broadcast");
  state.beforeRequestHash = undefined;
  state.onWalletError = () => { state.pendingNonce = state.nonce + 1; };
  await assert.rejects(submitNativePayment(different), /Network disconnected/);
  await assert.rejects(submitNativePayment(different), /still needs confirmation/);
  assert.deepEqual(names(), ["request", "request"]);
});

test("an unchanged nonce clears a hashless wallet error and allows retry", async () => {
  state.allowance = PRICE;
  state.pendingNonce = state.nonce + 1; // An unrelated transaction was already pending.
  state.walletError = new Error("Insufficient funds during request");
  await assert.rejects(submitNativePayment(payment()), /Insufficient funds/);
  assert.deepEqual(nativeAttemptsOf(payer, legacy.slipId), []);
  state.walletError = undefined;
  assert.deepEqual(await submitNativePayment(payment()), { kind: "submitted", txHash: TX });
});

test("an older hashless attempt with no nonce advance is retryable after checking the ledger", async () => {
  state.allowance = PRICE;
  startNativeAttempt({ payer, slipId: legacy.slipId, amount: PRICE.toString(), body, createdAt: Date.now() }, BLOCK);
  state.head += 1n;
  state.pendingError = true;
  await assert.rejects(submitNativePayment(payment()), /Pending nonce unavailable/);
  assert.deepEqual(names(), []);
  state.pendingError = false;
  assert.deepEqual(await submitNativePayment(payment()), { kind: "submitted", txHash: TX });
});

test("the quote estimates the actual funded request and rounds up the gas margin at the wallet fee cap", async () => {
  state.allowance = PRICE;
  const quote = await quoteNativePayment(payer, body);
  assert.equal(quote.gas, 240_002n * 40_000_000_000n);
  await submitNativePayment(payment());
  assert.deepEqual(estimates[0], writes[0]);
  assert.ok(estimates.every((call) => call.functionName === "request"));
});

test("a 14-game approval requires enough ETH for both transactions before a prompt", async () => {
  const games = Array.from({ length: 14 }, (_, i) => ({
    ...game, key: `basketball/nba/${401 + i}`, espnId: String(401 + i),
  }));
  const longBody = nativeJobBody(games, QUESTION);
  const selection = jobBody(games, QUESTION);
  const bytes = validateNativeBody(longBody);
  state.eth = (155_000n + 25n * BigInt(bytes)) * 20_000_000_000n;
  await assert.rejects(submitNativePayment(payment({
    body: longBody, slipId: selection.slipId, legacyId: selection.legacyId,
  })), /insufficient ETH/);
  assert.deepEqual(names(), []);
  assert.deepEqual(estimates.map((call) => call.functionName), ["approve"]);
  assert.deepEqual(estimates[0].args, [INTAKE, PRICE]);
  const { gas } = await quoteNativePayment(payer, longBody);
  assert.equal(gas, (50_000n + 30_000n + 40n * BigInt(bytes)) * 6n / 5n * 40_000_000_000n);
});

test("unavailable estimators use measured gas floors and legacy gas pricing", async () => {
  state.estimateError = true;
  state.legacyFees = true;
  assert.equal((await quoteNativePayment(payer, body)).gas,
    (55_000n + 30_000n + 40n * BigInt(validateNativeBody(body))) * 6n / 5n * 20_000_000_000n);
});

test("explicit request rejection releases the presend journal for another consent", async () => {
  state.allowance = PRICE;
  state.walletError = Object.assign(new Error("Request rejected in wallet"), { code: 4001 });
  await assert.rejects(submitNativePayment(payment()), /Request rejected/);
  assert.deepEqual(nativeAttemptsOf(payer, legacy.slipId), []);
  state.walletError = undefined;
  assert.equal((await submitNativePayment(payment())).kind, "submitted");
});

test("invalid JSON, excessive bytes, non-research body and low balances fail closed", async () => {
  assert.throws(() => validateNativeBody("not JSON"), /must be JSON/);
  assert.throws(() => validateNativeBody(JSON.stringify({ skill: "research-report", objective: "漢".repeat(6000) })), /body limit/);
  assert.throws(() => validateNativeBody(JSON.stringify({ skill: "research-report", objective: "x".repeat(8001) })), /8,000/);
  assert.throws(() => validateNativeBody(JSON.stringify({ skill: "research-report", objective: "brief", onchain: {} })), /research-report/);
  assert.throws(() => validateNativeBody(JSON.stringify({ skill: "research-report", objective: "brief" })), /1 to 14/);
  await assert.rejects(submitNativePayment(payment({ slipId: id("f") })), /does not match/);
  state.balance = PRICE - 1n;
  await assert.rejects(submitNativePayment(payment()), /insufficient IMD/);
  state.balance = PRICE;
  state.eth = 0n;
  await assert.rejects(submitNativePayment(payment()), /insufficient ETH/);
  assert.deepEqual(writes, []);
});
