-- Additive migration for Phase 2: Admin review decisions on flagged customer registrations.
-- Preserves all existing tables and CHECK constraints without rebuilding customers or users.

CREATE TABLE IF NOT EXISTS registration_review_decisions (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  decision TEXT NOT NULL CHECK(decision IN ('approved', 'rejected')),
  previous_verification_status TEXT NOT NULL,
  reviewer_user_id TEXT NOT NULL,
  reviewer_email TEXT NOT NULL,
  reviewer_role TEXT NOT NULL,
  notes TEXT,
  decided_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_reg_review_customer_decided
  ON registration_review_decisions(customer_id, decided_at DESC);
