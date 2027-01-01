CREATE TABLE IF NOT EXISTS customer_payment_submissions (
  id TEXT PRIMARY KEY,
  checkout_id TEXT NOT NULL REFERENCES customer_checkouts(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  method_code TEXT NOT NULL REFERENCES payment_method_settings(method_code),
  transaction_number TEXT NOT NULL,
  transaction_number_key TEXT NOT NULL UNIQUE,
  amount_etb REAL NOT NULL CHECK (amount_etb > 0),
  payment_reference TEXT NOT NULL,
  receiving_account_identifier TEXT NOT NULL,
  transfer_date TEXT NOT NULL,
  receipt_storage_key TEXT NOT NULL UNIQUE,
  receipt_mime_type TEXT NOT NULL CHECK (receipt_mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  receipt_size_bytes INTEGER NOT NULL CHECK (receipt_size_bytes > 0),
  receipt_sha256 TEXT NOT NULL,
  scan_status TEXT NOT NULL CHECK (scan_status IN ('clean')),
  status TEXT NOT NULL DEFAULT 'under_review'
    CHECK (status IN ('under_review', 'confirmed', 'rejected', 'late')),
  overpayment_resolution TEXT CHECK (overpayment_resolution IN ('manual_refund', 'manual_credit')),
  review_note TEXT,
  reviewed_by_user_id TEXT REFERENCES users(id),
  reviewed_by_email TEXT,
  reviewed_at TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_customer_payment_submissions_checkout
  ON customer_payment_submissions(checkout_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_payment_submissions_review
  ON customer_payment_submissions(status, submitted_at ASC);
