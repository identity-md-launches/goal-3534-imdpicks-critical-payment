/** Production Chain for the keeper: viem over the configured RPC, the verifier key from a Worker secret. */
import { createPublicClient, createWalletClient, getAddress, http, type Hash, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { escrowAbi } from "../../src/engine/abi.ts";
import { reserveAbi, reserveStatus } from "../../src/engine/reserve.ts";
import { EXPECTED, escrowEvents, getOrder, requestBody, swarmProgress } from "../../src/engine/sdk.ts";
import type { Budget, Chain, SendKind } from "./keeper.ts";

export const DEPLOYED = Object.freeze({
  chainId: 1,
  escrow: getAddress("0xa1988b43dafb75f25adfaa6752bdc5d966038e98"),
  reserve: getAddress("0xc93f2cbc2e3c9ef3772af8a6160ef36422772584"),
  verifier: getAddress(EXPECTED.VERIFIER),
  block: 26_517_914n,
});

/** A private key is accepted only as 32 bytes of hex; its address must be the escrow's immutable VERIFIER. */
export function keeperAccount(key: string | undefined): { account: ReturnType<typeof privateKeyToAccount> | null; problem?: string } {
  if (!key) return { account: null, problem: "VERIFIER_PRIVATE_KEY is not set: the Worker runs read-only (archive and status only)" };
  const k = key.trim().startsWith("0x") ? key.trim() : `0x${key.trim()}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(k)) return { account: null, problem: "VERIFIER_PRIVATE_KEY is not 32 bytes of hex" };
  const account = privateKeyToAccount(k as Hash);
  if (getAddress(account.address) !== DEPLOYED.verifier) return { account: null, problem: `VERIFIER_PRIVATE_KEY belongs to ${account.address}, not the escrow's VERIFIER ${DEPLOYED.verifier}; nothing is sent` };
  return { account };
}

export function viemChain(rpcUrl: string, key: string | undefined, budget: Budget): { chain: Chain; pc: PublicClient; problem?: string } {
  const transport = http(rpcUrl, { onFetchRequest: () => { budget.left--; }, timeout: 20_000, retryCount: 1 });
  const pc = createPublicClient({ chain: mainnet, transport, pollingInterval: 6_000 }) as PublicClient;
  const { account, problem } = keeperAccount(key);
  const wc = account ? createWalletClient({ account, chain: mainnet, transport }) : null;
  const chain: Chain = {
    keeper: account ? { address: account.address } : null,
    head: () => pc.getBlockNumber(),
    events: (from, to) => escrowEvents(pc, DEPLOYED.escrow, from, to),
    order: (id) => getOrder(pc, DEPLOYED.escrow, id),
    progress: (rid, from) => swarmProgress(pc, rid, from),
    body: (rid, from) => requestBody(pc, rid, from),
    reserveStatus: (id) => reserveStatus(pc, DEPLOYED.reserve, id),
    receipt: async (tx) => { try { const r = await pc.getTransactionReceipt({ hash: tx }); return r.status === "success" ? "success" : "reverted"; } catch { return null; } },
    async send(kind: SendKind, orderId, args = [], onSent) {
      if (!wc || !account) throw new Error("no verifier key");
      const isReserve = kind === "topUp";
      const { request } = await pc.simulateContract({ address: isReserve ? DEPLOYED.reserve : DEPLOYED.escrow, abi: (isReserve ? reserveAbi : escrowAbi) as never, functionName: kind as never, args: [orderId, ...args] as never, account, chain: mainnet });
      const hash = await wc.writeContract(request as never);
      await onSent?.(hash);
      const r = await pc.waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (r.status !== "success") throw new Error(`${kind} reverted (${hash})`);
      return hash;
    },
  };
  return { chain, pc, problem };
}
