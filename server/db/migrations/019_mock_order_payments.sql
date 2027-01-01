CREATE TABLE IF NOT EXISTS order_payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('mock', 'legacy')),
  status TEXT NOT NULL CHECK(status IN ('awaiting_payment', 'succeeded', 'failed', 'not_required', 'legacy_unverified')),
  receipt_review_status TEXT NOT NULL CHECK(receipt_review_status IN ('not_submitted', 'pending', 'approved', 'rejected', 'not_applicable')),
  amount_etb REAL NOT NULL CHECK(amount_etb >= 0),
  currency TEXT NOT NULL DEFAULT 'ETB',
  payment_reference TEXT UNIQUE,
  receipt_number TEXT UNIQUE,
  paid_at TEXT,
  reviewed_by_user_id TEXT,
  reviewed_by_email TEXT,
  reviewed_at TEXT,
  review_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_order_payments_status_created
  ON order_payments(status, receipt_review_status, created_at DESC);

INSERT OR IGNORE INTO order_payments (
  id, order_id, provider, status, receipt_review_status, amount_etb
)
SELECT
  'pay_legacy_' || o.id,
  o.id,
  CASE WHEN o.status = 'pending_approval' THEN 'mock' ELSE 'legacy' END,
  CASE WHEN o.status = 'pending_approval' THEN 'awaiting_payment' ELSE 'legacy_unverified' END,
  CASE WHEN o.status = 'pending_approval' THEN 'not_submitted' ELSE 'not_applicable' END,
  o.total_etb
FROM orders o;
