// Synthetic, offline-only snapshots; these identifiers are never sent to a wallet, RPC or API.
export const TX = "0x" + "a7".repeat(32);
export const REQUEST = "0x" + "b8".repeat(32);
export const JOB = "23c78a90-c1d2-4e5f-8a90-123456789abc";
export const OTHER_JOB = "34d89b01-d2e3-4f60-9b01-23456789abcd";
export const PAYER = "0x" + "a1".repeat(20);
export const BODY = JSON.stringify({
  objective: "Report language: English (en)\n1. [NBA] Away at Home | starts 2030-04-01T12:00:00Z | espn basketball/nba 401",
  outputs: [{ path: "artifacts/report.md", mediaType: "text/markdown" }, { path: "artifacts/report.json", mediaType: "application/json" }],
});
export const COMPLETION = {
  resultHash: "0x" + "c9".repeat(32), uri: "ipfs://offline-native-view-report",
  deliveredAtMs: Date.parse("2030-03-31T12:00:00Z"),
};
export const snapshot = (extra = {}) => ({
  txHash: TX, phase: "verifying", paid: true, payer: PAYER, requestId: REQUEST,
  jobId: JOB, body: BODY, completion: COMPLETION, ...extra,
});
export const report = (extra = {}) => ({
  f: { hashOk: true, jsonOk: false, text: "# Verified research\n\n[Cited research](https://example.test/source) supports this analysis.", url: "https://example.test/report" },
  complete: true, issues: [], ...extra,
});
export const predictions = {
  generatedAt: "2030-03-31T11:00:00Z",
  games: [{ espnId: "401", league: "NBA", label: "Away at Home", probability: 0.62,
    bookmakerProbability: 0.55, verdict: "pick", confidence: "medium",
    pick: { market: "moneyline", selection: "Home" }, supporting: ["Verified form research"],
    opposing: ["Travel uncertainty"],
    sources: [{ url: "https://example.test/source", title: "Offline fixture source", accessedAt: "2030-03-31T10:00:00Z" }],
  }],
};

// Every reader reason, including terminal reasons assembled from a state and the three incoming codes.
export const REASONS = {
  "awaiting-receipt": "This transaction has not been mined yet.",
  "awaiting-index": "IMD has not indexed this transaction or job yet.",
  "rate-limited": "IMD is limiting status checks, so this page will try again shortly.",
  "api-unavailable": "IMD's status service is unavailable, so confirmation cannot be refreshed yet.",
  "invalid-api-response": "IMD returned an unreadable status response, so confirmation cannot be refreshed yet.",
  "receipt-mismatch": "The transaction receipt does not match this transaction, so it cannot confirm the order.",
  "block-mismatch": "The transaction's block does not match Ethereum's current records, so confirmation must be checked again.",
  "awaiting-confirmations": "The transaction needs more Ethereum confirmations before this page can use it.",
  "unknown-receipt-status": "The transaction receipt has an unrecognized outcome, so it cannot confirm the order.",
  "request-transaction-mismatch": "The transaction details do not match the expected IMD Intake request.",
  "invalid-request-calldata": "This page could not read the order details in the transaction.",
  "unexpected-intake-function": "This transaction did not call IMD Intake's order request function.",
  "request-calldata-mismatch": "The order details in this transaction do not match the required IMD request.",
  "requested-log-mismatch": "IMD Intake's recorded request does not match the transaction details.",
  "payment-transfer-mismatch": "The recorded token transfer does not match this order's IMD payment.",
  "intake-entry-mismatch": "IMD's order record does not match the confirmed transaction details.",
  "invalid-completion-transaction": "IMD has not supplied a valid transaction for the report's completion.",
  "completion-log-mismatch": "IMD's completion record does not match the completion recorded on Ethereum.",
  "invalid-completion-result": "The confirmed completion is missing valid report details.",
  "chain-mismatch": "The connection returned a different network, so Ethereum confirmation is unavailable.",
  "request-reverted": "The order transaction failed on Ethereum, so it did not create an IMD order.",
  "order-action-mismatch": "IMD's payment record is for a different kind of request.",
  "unknown-intake-state": "IMD returned an unrecognized order status, so confirmation remains unresolved.",
  "intake-completion-disagreement": "IMD's order and completion records disagree, so completion cannot be confirmed.",
  "admission-action-mismatch": "IMD's job admission record is for a different kind of request.",
  "admission-refusal-disagreement": "IMD's admission and refusal records disagree, so the order's outcome cannot be confirmed.",
  "request-refused": "IMD refused this research request.",
  "request-failed": "IMD could not complete this research request.",
  "request-blocked": "IMD reports that this research request is blocked.",
  "awaiting-admission": "IMD has not confirmed a research job for this request yet.",
  "awaiting-paid-order": "IMD has not confirmed this order as paid yet.",
  "job-identity-mismatch": "IMD's job records do not match this order and payer.",
  "job-result-disagreement": "IMD's job and result records disagree, so the report cannot be confirmed.",
  "job-completion-disagreement": "IMD's job and completion records disagree, so completion cannot be confirmed.",
  "job-failed": "The Swarm research job failed.",
  "job-cancelled": "The Swarm research job was cancelled.",
  "job-refused": "The Swarm research job was refused.",
  "job-blocked": "The Swarm research job is blocked.",
  "awaiting-confirmed-result": "IMD has not confirmed the completed report yet.",
  "unresolved-job-state": "IMD's job status cannot yet be reconciled with its completion record.",
  "invalid-transaction-hash": "This transaction hash is invalid, so this page cannot find the order.",
  "read-timeout": "The confirmation check took too long, so this page will try again.",
  "read-unavailable": "Confirmation is temporarily unavailable, so this page will try again.",
  "unsupported-transaction": "This transaction did not call IMD's Intake directly from the paying wallet, so this page cannot follow it.",
  "not-an-intake-request": "This transaction is not an IMDPicks order.",
};
export const UNKNOWN_REASON = "IMD confirmation is unresolved; keep this link and try again.";
