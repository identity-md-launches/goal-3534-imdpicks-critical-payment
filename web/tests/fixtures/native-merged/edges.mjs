// Synthetic wallet/RPC/HTTP responses only. No application module is replaced.
import assert from "node:assert/strict";
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, encodeFunctionResult, numberToHex } from "viem";

const hex = numberToHex;
const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
const BLOOM = "0x" + "00".repeat(256);

export function memoryStorage(entries = []) {
  const data = new Map(entries);
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    entries: () => [...data.entries()],
  };
}

export function edges(config, ids, body, fixture, delivery) {
  const { IMD, INTAKE, JOB_ACTION, intakeAbi, erc20Abi, INTAKE_DEPLOY_BLOCK, RPCS } = config;
  const { TX, APPROVAL, DONE, REQUEST, PAYER, TREASURY, REQUEST_BLOCK_HASH, DONE_BLOCK_HASH } = ids;
  const amount = 503_000_000_000_000_101n; // Deliberately not a hard-coded 0.5 IMD checkout price.
  const requestBlock = INTAKE_DEPLOY_BLOCK + 10n, doneBlock = requestBlock + 20n;
  const deliveredAt = Date.parse("2035-06-01T12:05:00Z") / 1000;
  const api = structuredClone(fixture);
  const entry = { ...api.entry, intake: INTAKE, asset: IMD, payer: PAYER,
    amount: amount.toString(), blockNumber: Number(requestBlock), requestId: REQUEST };
  const intake = { ...api.intake, transactionHash: TX, entries: [entry] };
  const job = { ...api.job, paidBy: PAYER }, result = api.result;
  const state = { head: requestBlock, allowance: 0n, mined: false, indexed: false,
    intakeResponse: undefined, resultResponse: undefined, completeLog: true, completionStatus: 0, requestLogs: undefined,
    transaction: undefined, writes: [], rpc: [], http: [], unexpected: [], onArtifact: undefined };
  let requestTx;

  function log(abi, eventName, address, args, logIndex, transactionHash, blockNumber, blockHash) {
    const inputs = abi.find((e) => e.type === "event" && e.name === eventName).inputs.filter((i) => !i.indexed);
    return { address, topics: encodeEventTopics({ abi, eventName, args }),
      data: encodeAbiParameters(inputs, inputs.map((i) => args[i.name])),
      logIndex: hex(logIndex), transactionIndex: "0x0", transactionHash,
      blockNumber: hex(blockNumber), blockHash, removed: false };
  }
  function requested(overrides = {}) {
    assert.ok(requestTx, "request calldata must come from the real wallet write");
    const [action, bytes, callback, asset, value] = decodeFunctionData({ abi: intakeAbi, data: requestTx.data }).args;
    return log(intakeAbi, "Requested", INTAKE, { requestId: REQUEST, payer: PAYER, action,
      body: bytes, callbackTarget: callback.target, callbackSelector: callback.selector, asset, amount: value, ...overrides },
    11, TX, requestBlock, REQUEST_BLOCK_HASH);
  }
  const transferred = () => log(erc20Abi, "Transfer", IMD, { from: PAYER, to: TREASURY, value: amount },
    10, TX, requestBlock, REQUEST_BLOCK_HASH);
  function completed() {
    return log(intakeAbi, "Completed", INTAKE, { requestId: REQUEST, status: state.completionStatus,
      resultHash: delivery.hash, uri: delivery.uri, delivered: false }, 6, DONE, doneBlock, DONE_BLOCK_HASH);
  }
  function receipt(hash) {
    if (hash === TX && !state.mined) return null;
    const done = hash === DONE, blockNumber = done ? doneBlock : requestBlock;
    if (![TX, DONE, APPROVAL].includes(hash)) return null;
    if (hash === APPROVAL) state.allowance = amount;
    return { transactionHash: hash, transactionIndex: "0x0", blockNumber: hex(blockNumber),
      blockHash: done ? DONE_BLOCK_HASH : REQUEST_BLOCK_HASH, from: PAYER,
      to: hash === APPROVAL ? IMD : INTAKE, contractAddress: null, cumulativeGasUsed: "0x186a0",
      gasUsed: "0x186a0", effectiveGasPrice: "0x1", status: "0x1", type: "0x0", logsBloom: BLOOM,
      logs: hash === APPROVAL ? [] : done ? (state.completeLog ? [completed()] : []) : state.requestLogs ?? [transferred(), requested()] };
  }
  function block(number) {
    const done = number === doneBlock;
    return { number: hex(number), hash: done ? DONE_BLOCK_HASH : REQUEST_BLOCK_HASH,
      parentHash: REQUEST_BLOCK_HASH, timestamp: hex(done ? deliveredAt : deliveredAt - 60), transactions: [],
      gasLimit: "0x1c9c380", gasUsed: "0x186a0", baseFeePerGas: "0x1", difficulty: "0x0",
      totalDifficulty: "0x0", size: "0x100", nonce: "0x0000000000000000", uncles: [],
      miner: TREASURY, extraData: "0x", logsBloom: BLOOM };
  }
  function transaction() {
    return state.transaction ?? { ...requestTx, input: requestTx.data, hash: TX, nonce: "0x9", gas: "0x1e8480",
      gasPrice: "0x1", value: "0x0", type: "0x0", v: "0x1b", r: REQUEST, s: REQUEST,
      transactionIndex: "0x0", blockNumber: hex(requestBlock), blockHash: REQUEST_BLOCK_HASH, chainId: "0x1" };
  }
  function unexpected(message) {
    state.unexpected.push(message);
    throw new Error(message);
  }
  function rpc({ method, params = [] }) {
    state.rpc.push({ method, params });
    switch (method) {
      case "eth_chainId": return "0x1";
      case "eth_blockNumber": return hex(state.head);
      case "eth_gasPrice": return "0x1";
      case "eth_getBalance": return hex(10n ** 18n);
      case "eth_getLogs": return []; // No historical purchases for this synthetic wallet.
      case "eth_getTransactionCount": return "0x9";
      case "eth_getTransactionReceipt": return receipt(params[0]);
      case "eth_getTransactionByHash": return transaction();
      case "eth_getBlockByNumber": return block(params[0] === "latest" ? state.head : BigInt(params[0]));
      case "eth_call": {
        const call = params[0];
        const abi = same(call.to, IMD) ? erc20Abi : same(call.to, INTAKE) ? intakeAbi : null;
        if (!abi) return unexpected(`Unexpected contract ${call.to}`);
        const { functionName, args } = decodeFunctionData({ abi, data: call.data });
        let value;
        switch (functionName) {
          case "priceOf": assert.deepEqual(args, [JOB_ACTION, IMD]); value = amount; break;
          case "allowance": assert.ok(same(args[0], PAYER) && same(args[1], INTAKE)); value = state.allowance; break;
          case "balanceOf": assert.ok(same(args[0], PAYER)); value = amount * 6n; break;
          case "payTo": assert.equal(params[1], hex(requestBlock)); value = TREASURY; break;
          case "request": value = REQUEST; break; // Real viem simulation; no state mutation.
          default: return unexpected(`Unexpected eth_call ${functionName}`);
        }
        return encodeFunctionResult({ abi, functionName, result: value });
      }
      default: return unexpected(`Unexpected RPC method ${method}`);
    }
  }
  const provider = { async request({ method, params = [] }) {
    switch (method) {
      case "eth_accounts": return [PAYER];
      case "eth_chainId": return "0x1";
      case "eth_getTransactionByHash": assert.equal(params[0], TX); return { nonce: "0x9" };
      case "eth_sendTransaction": {
        const call = params[0];
        const abi = same(call.to, IMD) ? erc20Abi : same(call.to, INTAKE) ? intakeAbi : null;
        if (!abi) return unexpected(`Unexpected wallet target ${call.to}`);
        const decoded = decodeFunctionData({ abi, data: call.data });
        if (!["approve", "request"].includes(decoded.functionName)) return unexpected(`Unexpected wallet write ${decoded.functionName}`);
        state.writes.push({ ...decoded, to: call.to, from: call.from, value: call.value ?? "0x0", data: call.data });
        if (decoded.functionName === "approve") return APPROVAL;
        requestTx = call;
        return TX;
      }
      default: return unexpected(`Unexpected wallet method ${method}`);
    }
  } };
  async function fetchEdge(input, init = {}) {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if (RPCS.some((base) => url.href.replace(/\/$/, "") === base.replace(/\/$/, ""))) {
      assert.equal(init.method, "POST");
      const req = JSON.parse(init.body);
      const answer = (q) => ({ jsonrpc: "2.0", id: q.id, result: rpc(q) });
      return Response.json(Array.isArray(req) ? req.map(answer) : answer(req));
    }
    state.http.push(url.href);
    if (url.origin === "https://api.imd.fun" && !url.pathname.startsWith("/artifacts/")) {
      assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error");
      assert.equal(init.method ?? "GET", "GET");
      if (url.pathname === `/intake/1/${TX}`) {
        const response = state.intakeResponse ?? (state.indexed ? undefined : api.unknown);
        return response ? new Response(null, response) : Response.json(intake);
      }
      if (url.pathname === `/jobs/${api.job.id}`) return Response.json(job);
      if (url.pathname === `/jobs/${api.job.id}/result`) return state.resultResponse ? new Response(null, state.resultResponse) : Response.json(result);
    }
    if (url.href === delivery.uri) return new Response(delivery.raw);
    if (delivery.served.has(url.href)) {
      state.onArtifact?.(url.href);
      const bytes = delivery.served.get(url.href);
      return bytes === null ? new Response(null, { status: 404 }) : new Response(bytes);
    }
    return unexpected(`Unexpected HTTP request ${url.href}`);
  }
  function confirm() { state.mined = true; state.head = requestBlock + 3n; }
  function admit() {
    confirm(); state.indexed = true; entry.order.status = "paid"; entry.state = "admitted";
    entry.admission = structuredClone(api.admission);
  }
  function finish() {
    admit(); state.head = doneBlock + 3n; entry.state = "completed";
    job.state = result.state = "completed"; result.complete = true;
    entry.completion = { ...api.completion, txHash: DONE, resultHash: delivery.hash, uri: delivery.uri };
  }
  return { state, provider, fetch: fetchEdge, confirm, admit, finish, entry, intake, job, result,
    requested, transferred, requestBlock, doneBlock, amount, deliveredAtMs: deliveredAt * 1000 };
}
