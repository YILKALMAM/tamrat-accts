-- Additive migration for Phase 1: Customer Registration, Language Preference, and Hashed OTP Verification
-- Existing customer and user rows default to 'verified' so pre-existing accounts remain usable.

ALTER TABLE customers ADD COLUMN phone TEXT;
ALTER TABLE customers ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en'
  CHECK(preferred_language IN ('en', 'am', 'om'));
ALTER TABLE customers ADD COLUMN verification_channel TEXT NOT NULL DEFAULT 'email'
  CHECK(verification_channel IN ('email', 'phone'));
ALTER TABLE customers ADD COLUMN email_verified_at TEXT;
ALTER TABLE customers ADD COLUMN phone_verified_at TEXT;
ALTER TABLE customers ADD COLUMN account_verification_status TEXT NOT NULL DEFAULT 'verified'
  CHECK(account_verification_status IN ('pending', 'verified', 'flagged'));

UPDATE customers
SET email_verified_at = datetime('now')
WHERE email_verified_at IS NULL;

ALTER TABLE users ADD COLUMN phone TEXT;
ALTER TABLE users ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en'
  CHECK(preferred_language IN ('en', 'am', 'om'));
ALTER TABLE users ADD COLUMN email_verified_at TEXT;
ALTER TABLE users ADD COLUMN phone_verified_at TEXT;

UPDATE users
SET email_verified_at = datetime('now')
WHERE email_verified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

CREATE TABLE IF NOT EXISTS verification_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK(channel IN ('email', 'phone')),
  destination_masked TEXT NOT NULL,
  destination_hash TEXT NOT NULL,
  code_salt TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'registration'
    CHECK(purpose IN ('registration', 'login', 'email_change', 'phone_change')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  invalidated_at TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'pending'
    CHECK(delivery_status IN ('pending', 'sent', 'provider_not_configured', 'failed')),
  delivery_provider TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_verification_codes_user_created
  ON verification_codes(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_codes_dest_hash
  ON verification_codes(destination_hash, channel, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_codes_customer
  ON verification_codes(customer_id);
