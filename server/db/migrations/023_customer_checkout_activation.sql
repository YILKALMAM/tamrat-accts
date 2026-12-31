CREATE TABLE IF NOT EXISTS customer_final_invoices (
  id TEXT PRIMARY KEY,
  checkout_id TEXT NOT NULL UNIQUE REFERENCES customer_checkouts(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL UNIQUE,
  currency TEXT NOT NULL DEFAULT 'ETB' CHECK (currency = 'ETB'),
  subtotal_etb REAL NOT NULL CHECK (subtotal_etb >= 0),
  vat_rate_pct REAL NOT NULL DEFAULT 15 CHECK (vat_rate_pct = 15),
  vat_amount_etb REAL NOT NULL CHECK (vat_amount_etb >= 0),
  total_etb REAL NOT NULL CHECK (total_etb >= 0),
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status = 'paid'),
  issued_at TEXT NOT NULL,
  paid_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_final_invoice_items (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES customer_final_invoices(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  unit_price_etb REAL NOT NULL CHECK (unit_price_etb >= 0),
  subtotal_etb REAL NOT NULL CHECK (subtotal_etb >= 0),
  vat_amount_etb REAL NOT NULL CHECK (vat_amount_etb >= 0),
  total_etb REAL NOT NULL CHECK (total_etb >= 0)
);

CREATE TABLE IF NOT EXISTS customer_provisioning_tasks (
  id TEXT PRIMARY KEY,
  task_number TEXT NOT NULL UNIQUE,
  checkout_id TEXT NOT NULL UNIQUE REFERENCES customer_checkouts(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'completed')),
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_by_email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_by_user_id TEXT REFERENCES users(id),
  completed_by_email TEXT,
  completed_at TEXT,
  completion_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_customer_final_invoices_customer_issued
  ON customer_final_invoices(customer_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_provisioning_tasks_status
  ON customer_provisioning_tasks(status, created_at ASC);
