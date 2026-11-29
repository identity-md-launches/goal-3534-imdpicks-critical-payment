-- IMD PICKS settlement Worker: Cloudflare D1 schema. Idempotent; run once from the D1 console or
-- `npx wrangler d1 execute imd-picks --remote --file=web/worker/schema.sql`. The Worker also creates it on first use.
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
-- One row per escrow order (orderId = keccak256(chainId, escrow, payer, clientOrderId), from OrderPaid). `doc` is the
-- full JSON record; the other columns are the indexed copies the keeper and the API query on.
CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  payer TEXT,
  request_id TEXT,
  status TEXT NOT NULL,
  final INTEGER NOT NULL DEFAULT 0,
  next_try_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  doc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_payer ON orders (payer);
CREATE INDEX IF NOT EXISTS orders_request ON orders (request_id);
CREATE INDEX IF NOT EXISTS orders_open ON orders (final, next_try_at);
-- Every escrow log applied once (txHash:logIndex), so a re-read of the same block range changes nothing.
CREATE TABLE IF NOT EXISTS seen (k TEXT PRIMARY KEY);
-- The verified report archive: the on-chain URI's bytes (name "result") and every manifest file whose hash verified.
CREATE TABLE IF NOT EXISTS artifacts (
  request_id TEXT NOT NULL,
  name TEXT NOT NULL,
  media_type TEXT,
  hash TEXT,
  hash_ok INTEGER,
  size INTEGER NOT NULL,
  source TEXT,
  body BLOB,
  PRIMARY KEY (request_id, name)
);
-- Artifacts above 1,000,000 bytes (D1 caps a row/BLOB at 2,000,000): artifacts.body is NULL and the bytes are these
-- ordered chunks. The artifacts row is written last; a body is served only when the chunks add up to its size.
CREATE TABLE IF NOT EXISTS artifact_chunks (
  request_id TEXT NOT NULL,
  name TEXT NOT NULL,
  idx INTEGER NOT NULL,
  body BLOB NOT NULL,
  PRIMARY KEY (request_id, name, idx)
);
