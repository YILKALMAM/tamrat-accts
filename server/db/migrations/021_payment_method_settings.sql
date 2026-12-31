CREATE TABLE IF NOT EXISTS payment_method_settings (
  id TEXT PRIMARY KEY,
  method_code TEXT NOT NULL UNIQUE
    CHECK (method_code IN ('telebirr', 'cbe', 'awash', 'dashen', 'boa', 'chapa')),
  display_name TEXT NOT NULL,
  method_type TEXT NOT NULL
    CHECK (method_type IN ('mobile_wallet', 'bank_transfer', 'gateway')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  account_name TEXT NOT NULL DEFAULT '',
  account_identifier TEXT NOT NULL DEFAULT '',
  branch_name TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  requires_provider_api INTEGER NOT NULL DEFAULT 0 CHECK (requires_provider_api IN (0, 1)),
  updated_by_email TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO payment_method_settings
  (id, method_code, display_name, method_type, requires_provider_api)
VALUES
  ('paymethod_telebirr', 'telebirr', 'Telebirr', 'mobile_wallet', 0),
  ('paymethod_cbe', 'cbe', 'Commercial Bank of Ethiopia (CBE)', 'bank_transfer', 0),
  ('paymethod_awash', 'awash', 'Awash Bank', 'bank_transfer', 0),
  ('paymethod_dashen', 'dashen', 'Dashen Bank', 'bank_transfer', 0),
  ('paymethod_boa', 'boa', 'Bank of Abyssinia', 'bank_transfer', 0),
  ('paymethod_chapa', 'chapa', 'Chapa (gateway)', 'gateway', 1);
