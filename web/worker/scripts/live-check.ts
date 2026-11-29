import { createPublicClient, http, formatEther, parseAbi, getAddress } from "viem";
import { mainnet } from "viem/chains";
import { verifyEscrow, accounting, EXPECTED, ACTION } from "../../src/engine/sdk.ts";
import { verifyReserve } from "../../src/engine/reserve.ts";
import { escrowAbi } from "../../src/engine/abi.ts";
const pc = createPublicClient({ chain: mainnet, transport: http(process.env.RPC!) }) as any;
const ESC = getAddress("0xa1988b43dafb75f25adfaa6752bdc5d966038e98"), RES = getAddress("0xc93f2cbc2e3c9ef3772af8a6160ef36422772584"), VER = getAddress("0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69");
const head = await pc.getBlockNumber(); console.log("head", head);
console.log("verifyEscrow mismatches:", await verifyEscrow(pc, ESC));
console.log("verifyReserve mismatches:", await verifyReserve(pc, RES, ESC));
const ia = parseAbi(["function priceOf(bytes32,address) view returns (uint256)","function payTo() view returns (address)","function callbackGas() view returns (uint64)","event Requested(bytes32 indexed requestId, address indexed payer, bytes32 indexed action, bytes body, address callbackTarget, bytes4 callbackSelector, address asset, uint256 amount)","event Completed(bytes32 indexed requestId, uint8 status, bytes32 resultHash, string uri, bool delivered)"]);
console.log("Intake priceOf(job.open@job-1, IMD) =", formatEther(await pc.readContract({address:EXPECTED.INTAKE,abi:ia,functionName:"priceOf",args:[ACTION,EXPECTED.IMD]})));
console.log("Intake payTo =", await pc.readContract({address:EXPECTED.INTAKE,abi:ia,functionName:"payTo"}));
try { console.log("Intake callbackGas =", await pc.readContract({address:EXPECTED.INTAKE,abi:ia,functionName:"callbackGas"})); } catch(e){ console.log("callbackGas unreadable"); }
const ea = parseAbi(["function decimals() view returns (uint8)","function symbol() view returns (string)","function balanceOf(address) view returns (uint256)"]);
console.log("IMD decimals", await pc.readContract({address:EXPECTED.IMD,abi:ea,functionName:"decimals"}), "symbol", await pc.readContract({address:EXPECTED.IMD,abi:ea,functionName:"symbol"}));
console.log("verifier ETH", formatEther(await pc.getBalance({address:VER})), "nonce", await pc.getTransactionCount({address:VER}));
console.log("reserve IMD", formatEther(await pc.readContract({address:EXPECTED.IMD,abi:ea,functionName:"balanceOf",args:[RES]})));
const acc = await accounting(pc, ESC, head); console.log("accounting", JSON.stringify(acc, (k,v)=>typeof v==="bigint"?v.toString():v));
for (const n of [1,4,5,9,10,14]) console.log("distributionOf", n, (await pc.readContract({address:ESC,abi:escrowAbi,functionName:"distributionOf",args:[BigInt(n)]}) as bigint[]).map((x) => formatEther(x)).join(" / "));
// Recent job.open@job-1 activity on the Intake: last ~50k blocks
const from = head - 50000n; let req:any[] = [], comp:any[] = [];
for (let b = from; b <= head; b += 10000n) { const t = b + 9999n > head ? head : b + 9999n;
  req.push(...await pc.getLogs({address:EXPECTED.INTAKE, event: ia[3], args:{action:ACTION}, fromBlock:b, toBlock:t}));
  comp.push(...await pc.getLogs({address:EXPECTED.INTAKE, event: ia[4], fromBlock:b, toBlock:t})); }
console.log("job.open requests in last 50k blocks:", req.length, "completions (all actions):", comp.length);
const byId = new Map(comp.map((c:any)=>[c.args.requestId, c]));
const lat:number[] = []; let ok=0, fail=0, open=0;
for (const r of req) { const c:any = byId.get(r.args.requestId); if (!c) { open++; continue; } if (c.args.status===0) ok++; else fail++; lat.push(Number(c.blockNumber - r.blockNumber)*12/60); }
lat.sort((a,b)=>a-b); console.log("ok", ok, "failed", fail, "open", open, "latency min (approx, 12s blocks) p50", lat[Math.floor(lat.length/2)], "p90", lat[Math.floor(lat.length*0.9)], "max", lat.at(-1));
const esc = req.filter((r:any)=>getAddress(r.args.payer)===ESC); console.log("requests from the IMD PICKS escrow:", esc.length);
console.log("sample completed uri:", (comp.find((c:any)=>c.args.status===0) as any)?.args.uri);
