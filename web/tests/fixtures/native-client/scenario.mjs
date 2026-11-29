import { encodeAbiParameters, encodeEventTopics, encodeFunctionData, stringToHex, zeroAddress } from "viem";

export const hash = (n) => "0x" + n.toString(16).padStart(64, "0");
export const TX = hash(1);
export const DONE = hash(2);
export const REQUEST = hash(3);
export const RESULT = hash(4);
export const PAYER = "0xa300000000000000000000000000000000000001";
export const OTHER = "0xa300000000000000000000000000000000000002";
export const TREASURY = "0xa300000000000000000000000000000000000003";
export const AMOUNT = 500_000_000_000_000_000n;
export const BODY = '{  "objective": "Café research ☕", "deliver": {"mode":"none"} }\n';
export const JOB = "5be33c31-eb59-4e94-aed9-c4aa46f840c0";
export const URI = "ipfs://bafytest/result.json";
export const REQUEST_BLOCK = 100n;
export const DONE_BLOCK = 120n;
export const DONE_TIME = 1_800_000_005n;

export function scenario({ INTAKE, IMD, JOB_ACTION, intakeAbi, erc20Abi }) {
  const callback = { target: zeroAddress, selector: "0x00000000" };
  const bytes = stringToHex(BODY);
  const tx = {
    hash: TX, blockHash: hash(100), blockNumber: REQUEST_BLOCK,
    from: PAYER, to: INTAKE, value: 0n, chainId: 1,
    input: encodeFunctionData({ abi: intakeAbi, functionName: "request", args: [JOB_ACTION, bytes, callback, IMD, AMOUNT] }),
  };
  function log(abi, eventName, address, args, logIndex, transactionHash, blockNumber) {
    const event = abi.find((item) => item.type === "event" && item.name === eventName);
    const data = event.inputs.filter((input) => !input.indexed);
    return { address, logIndex, transactionHash, blockNumber, blockHash: hash(blockNumber),
      transactionIndex: 1, removed: false, topics: encodeEventTopics({ abi, eventName, args }),
      data: encodeAbiParameters(data, data.map(({ name }) => args[name])),
    };
  }
  const transfer = (overrides = {}) => log(erc20Abi, "Transfer", IMD,
    { from: PAYER, to: TREASURY, value: AMOUNT, ...overrides }, 10, TX, REQUEST_BLOCK);
  const requested = (overrides = {}) => log(intakeAbi, "Requested", INTAKE,
    { payer: PAYER, requestId: REQUEST, action: JOB_ACTION, body: bytes, callbackTarget: callback.target,
      callbackSelector: callback.selector, asset: IMD, amount: AMOUNT, ...overrides }, 11, TX, REQUEST_BLOCK);
  const completed = (overrides = {}) => log(intakeAbi, "Completed", INTAKE,
    { requestId: REQUEST, status: 0, resultHash: RESULT, uri: URI, delivered: false, ...overrides },
    6, DONE, DONE_BLOCK);
  const receipts = {
    [TX]: { ...tx, transactionHash: TX, status: "success", logs: [transfer(), requested()] },
    [DONE]: { transactionHash: DONE, blockHash: hash(120), blockNumber: DONE_BLOCK, status: "success", logs: [completed()] },
  };
  const entry = {
    logIndex: 11, blockNumber: Number(REQUEST_BLOCK), kind: "request", intake: INTAKE, state: "completed",
    asset: IMD, amount: AMOUNT.toString(), requestId: REQUEST, action: "job.open", actionVersion: "job-1",
    order: { status: "paid", action: "job.open" },
    admission: { action: "job.open", result: { kind: "job", jobId: JOB, statusUrl: "https://untrusted.invalid" } },
    completion: { state: "confirmed", status: 0, txHash: DONE, resultHash: RESULT, uri: URI, delivered: false },
  };
  return {
    tx, receipts, entry, transfer, requested, completed, head: DONE_BLOCK + 3n, chainId: 1,
    intake: { chainId: 1, transactionHash: TX, entries: [entry] },
    job: { id: JOB, state: "completed", paidBy: PAYER, deliveredAt: 1 },
    result: { jobId: JOB, state: "completed", complete: true, deliveredAt: 2 },
    blocks: {
      [REQUEST_BLOCK]: { number: REQUEST_BLOCK, hash: hash(100), timestamp: 1_800_000_000n },
      [DONE_BLOCK]: { number: DONE_BLOCK, hash: hash(120), timestamp: DONE_TIME },
    },
  };
}
