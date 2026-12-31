CREATE TABLE IF NOT EXISTS customer_checkouts (
  id TEXT PRIMARY KEY,
  checkout_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment', 'under_review', 'paid', 'rejected', 'expired', 'cancelled', 'activating', 'active')),
  subtotal_etb REAL NOT NULL CHECK (subtotal_etb >= 0),
  vat_rate_pct REAL NOT NULL DEFAULT 15 CHECK (vat_rate_pct = 15),
  vat_amount_etb REAL NOT NULL CHECK (vat_amount_etb >= 0),
  total_etb REAL NOT NULL CHECK (total_etb >= 0),
  hold_expires_at TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (customer_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_customer_checkouts_customer_created
  ON customer_checkouts(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_checkouts_status_hold
  ON customer_checkouts(status, hold_expires_at);

CREATE TABLE IF NOT EXISTS customer_checkout_items (
  id TEXT PRIMARY KEY,
  checkout_id TEXT NOT NULL REFERENCES customer_checkouts(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'annual')),
  months INTEGER NOT NULL CHECK (months IN (1, 12)),
  unit_price_etb REAL NOT NULL CHECK (unit_price_etb >= 0),
  subtotal_etb REAL NOT NULL CHECK (subtotal_etb >= 0),
  vat_amount_etb REAL NOT NULL CHECK (vat_amount_etb >= 0),
  total_etb REAL NOT NULL CHECK (total_etb >= 0),
  cpu_cores REAL NOT NULL DEFAULT 0,
  ram_gb REAL NOT NULL DEFAULT 0,
  storage_tb REAL NOT NULL DEFAULT 0,
  connectivity_mbps REAL NOT NULL DEFAULT 0,
  price_is_sample_data INTEGER NOT NULL DEFAULT 1 CHECK (price_is_sample_data IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_customer_checkout_items_checkout
  ON customer_checkout_items(checkout_id);

CREATE TABLE IF NOT EXISTS customer_proforma_invoices (
  id TEXT PRIMARY KEY,
  checkout_id TEXT NOT NULL UNIQUE REFERENCES customer_checkouts(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL UNIQUE,
  payment_reference TEXT NOT NULL UNIQUE,
  currency TEXT NOT NULL DEFAULT 'ETB' CHECK (currency = 'ETB'),
  subtotal_etb REAL NOT NULL CHECK (subtotal_etb >= 0),
  vat_rate_pct REAL NOT NULL DEFAULT 15 CHECK (vat_rate_pct = 15),
  vat_amount_etb REAL NOT NULL CHECK (vat_amount_etb >= 0),
  total_etb REAL NOT NULL CHECK (total_etb >= 0),
  status TEXT NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'paid', 'rejected', 'expired', 'void')),
  issued_at TEXT NOT NULL,
  due_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_proforma_customer_due
  ON customer_proforma_invoices(customer_id, due_at DESC);
