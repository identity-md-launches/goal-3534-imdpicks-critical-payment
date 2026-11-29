/**
 * Full-refund reserve (contracts/src/ImdPicksRefundReserve.sol), DEPLOYED on Ethereum Mainnet at
 * 0xc93f2cbc2e3c9ef3772af8a6160ef36422772584, bound to the escrow 0xa1988b43…8e98. It holds only what a funder sends it
 * (no owner, no withdraw). While funded, the indexer's keeper calls `topUp` for every refunded order the Swarm failed or never
 * answered, so the customer gets the full tier price back: price - 0.5 IMD from the escrow and the 0.5 IMD Swarm share (V10: the
 * same for every tier) from the separately funded reserve.
 */
import { getAddress, parseAbi, type Address, type Hash, type PublicClient, type WalletClient } from "viem";
import { EXPECTED } from "./sdk.ts";

export const reserveAbi = parseAbi([
  "function IMD() view returns (address)",
  "function ESCROW() view returns (address)",
  "function VERIFIER() view returns (address)",
  "function TOPUP_GRACE() view returns (uint256)",
  "function ESCROW_MAX_DELIVERY_WINDOW() view returns (uint256)",
  "function checkEscrow() view",
  "function TOP_UP() view returns (uint256)",
  "function topUpOf(bytes32 orderId) view returns (uint256)",
  "function coverage() view returns (uint256 orders)",
  "function available() view returns (uint256)",
  "function toppedUp(bytes32) view returns (bool)",
  "function totalFunded() view returns (uint256)",
  "function totalToppedUp() view returns (uint256)",
  "function ordersToppedUp() view returns (uint256)",
  "function eligibility(bytes32 orderId) view returns (uint8 why, address payer)",
  "function fund(uint256 amount)",
  "function topUp(bytes32 orderId)",
  "event ReserveFunded(address indexed from, uint256 amount)",
  "event RefundToppedUp(bytes32 indexed orderId, address indexed payer, uint256 amount)",
]);
/**
 * `Ineligible` in the contract: 0 eligible, 1 not refunded yet, 2 refused by the plane (never topped up), 3 done,
 * 7 (launch adaptation) a report was delivered on time and then rejected or left unattested: never topped up.
 */
export const INELIGIBLE = ["eligible", "not-refunded", "refused", "already-topped-up", "late-report", "grace-pending", "intake-completed", "report-delivered"] as const;
/** V10: a top-up is the order's Swarm share: 0.5 IMD for every tier. */
export const TOP_UP = EXPECTED.SWARM_SHARE; // 0.5 IMD

/** Problems with a configured reserve address (empty when it is the expected contract for this escrow). */
export async function verifyReserve(pc: PublicClient, reserve: Address, escrow: Address): Promise<string[]> {
  const code = await pc.getCode({ address: reserve });
  if (!code || code === "0x") return ["no contract at the configured reserve address"];
  const bad: string[] = [];
  try {
    const [imd, esc, top] = await Promise.all([
      pc.readContract({ address: reserve, abi: reserveAbi, functionName: "IMD" }),
      pc.readContract({ address: reserve, abi: reserveAbi, functionName: "ESCROW" }),
      pc.readContract({ address: reserve, abi: reserveAbi, functionName: "TOP_UP" }),
    ]);
    if (getAddress(imd) !== getAddress(EXPECTED.IMD)) bad.push(`reserve IMD is ${imd}`);
    if (getAddress(esc) !== getAddress(escrow)) bad.push(`reserve ESCROW is ${esc}, expected ${escrow}`);
    if (top !== TOP_UP) bad.push(`reserve TOP_UP is ${top}, expected ${TOP_UP}`);
    const [ver, grace] = await Promise.all([
      pc.readContract({ address: reserve, abi: reserveAbi, functionName: "VERIFIER" }),
      pc.readContract({ address: reserve, abi: reserveAbi, functionName: "TOPUP_GRACE" }),
    ]);
    if (getAddress(ver) !== getAddress(EXPECTED.VERIFIER)) bad.push(`reserve VERIFIER is ${ver}, expected ${EXPECTED.VERIFIER}`);
    if (grace !== 86_400n) bad.push(`reserve TOPUP_GRACE is ${grace}, expected 86400`);
  } catch { bad.push("reserve constants unreadable"); }
  // The reserve's own binding check (launch adaptation): it reverts unless the escrow reports every expected constant.
  try { await pc.readContract({ address: reserve, abi: reserveAbi, functionName: "checkEscrow" }); } catch { bad.push("reserve checkEscrow() refuses the escrow"); }
  return bad;
}

export async function reserveStatus(pc: PublicClient, reserve: Address, orderId: Hash) {
  const [[why], available, amount] = await Promise.all([
    pc.readContract({ address: reserve, abi: reserveAbi, functionName: "eligibility", args: [orderId] }),
    pc.readContract({ address: reserve, abi: reserveAbi, functionName: "available" }),
    pc.readContract({ address: reserve, abi: reserveAbi, functionName: "topUpOf", args: [orderId] }),
  ]);
  return { why: INELIGIBLE[Number(why)] ?? "not-refunded", available, amount, covered: available >= amount };
}

/** Permissionless: pays the order's payer the missing 0.5 IMD Swarm share. Simulated first, so an ineligible call costs no gas. */
export async function topUp(pc: PublicClient, w: WalletClient, reserve: Address, orderId: Hash): Promise<Hash> {
  if (!w.account) throw new Error("wallet has no account");
  const { request } = await pc.simulateContract({ address: reserve, abi: reserveAbi, functionName: "topUp", args: [orderId], account: w.account, chain: w.chain });
  const hash = await w.writeContract(request);
  const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error("topUp reverted");
  return hash;
}

/** Lifetime totals of the reserve, read at one block (developer dashboard). */
export async function reserveTotals(pc: PublicClient, reserve: Address, blockNumber?: bigint) {
  const block = blockNumber ?? (await pc.getBlockNumber());
  const r = (functionName: "totalFunded" | "totalToppedUp" | "ordersToppedUp" | "available" | "coverage") => pc.readContract({ address: reserve, abi: reserveAbi, functionName, blockNumber: block }) as Promise<bigint>;
  const [funded, toppedUp, orders, available, coverage] = await Promise.all([r("totalFunded"), r("totalToppedUp"), r("ordersToppedUp"), r("available"), r("coverage")]);
  return { block, funded, toppedUp, orders, available, coverage };
}
