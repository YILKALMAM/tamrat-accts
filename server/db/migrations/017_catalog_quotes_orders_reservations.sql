-- Additive migration for Phase 3: Admin-managed capacity pools, package pricing rules,
-- expiring quotes, approval-gated orders, and atomic expiring capacity reservations.
-- Preserves all existing tables, historical invoices, token records, and API keys.

CREATE TABLE IF NOT EXISTS resource_capacity_pools (
  id TEXT PRIMARY KEY,
  resource_type TEXT UNIQUE NOT NULL CHECK(resource_type IN ('cpu', 'ram', 'storage', 'connectivity')),
  label TEXT NOT NULL,
  unit TEXT NOT NULL,
  total_capacity REAL NOT NULL CHECK(total_capacity >= 0),
  committed_capacity REAL NOT NULL DEFAULT 0 CHECK(committed_capacity >= 0),
  is_sample_data INTEGER NOT NULL DEFAULT 1,
  updated_by_email TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed clearly labeled sample capacity pool totals (admins can update to live datacenter totals)
INSERT OR IGNORE INTO resource_capacity_pools (id, resource_type, label, unit, total_capacity, committed_capacity, is_sample_data)
VALUES
  ('pool_cpu', 'cpu', 'CPU Capacity Pool', 'vCPU cores', 256, 0, 1),
  ('pool_ram', 'ram', 'RAM Capacity Pool', 'GB', 1024, 0, 1),
  ('pool_storage', 'storage', 'Storage Capacity Pool', 'TB', 100, 0, 1),
  ('pool_connectivity', 'connectivity', 'Connectivity Capacity Pool', 'Mbps', 5000, 0, 1);

CREATE TABLE IF NOT EXISTS package_pricing_rules (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  cpu_cores REAL NOT NULL DEFAULT 0 CHECK(cpu_cores >= 0),
  ram_gb REAL NOT NULL DEFAULT 0 CHECK(ram_gb >= 0),
  storage_tb REAL NOT NULL DEFAULT 0 CHECK(storage_tb >= 0),
  connectivity_mbps REAL NOT NULL DEFAULT 0 CHECK(connectivity_mbps >= 0),
  unit_price_etb REAL NOT NULL CHECK(unit_price_etb >= 0),
  vat_rate_pct REAL NOT NULL DEFAULT 15.0 CHECK(vat_rate_pct >= 0 AND vat_rate_pct <= 100),
  is_sample_data INTEGER NOT NULL DEFAULT 1,
  is_orderable INTEGER NOT NULL DEFAULT 1,
  updated_by_email TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  quote_number TEXT UNIQUE NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  created_by_user_id TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK(quantity >= 1),
  billing_cycle TEXT NOT NULL CHECK(billing_cycle IN ('monthly', 'annual')),
  months INTEGER NOT NULL CHECK(months IN (1, 12)),
  unit_price_etb REAL NOT NULL,
  subtotal_etb REAL NOT NULL,
  vat_rate_pct REAL NOT NULL DEFAULT 15.0,
  vat_amount_etb REAL NOT NULL,
  total_etb REAL NOT NULL,
  cpu_cores REAL NOT NULL DEFAULT 0,
  ram_gb REAL NOT NULL DEFAULT 0,
  storage_tb REAL NOT NULL DEFAULT 0,
  connectivity_mbps REAL NOT NULL DEFAULT 0,
  price_is_sample_data INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'converted', 'expired', 'cancelled')),
  expires_at TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quotes_customer_created ON quotes(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotes_status_expires ON quotes(status, expires_at);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT UNIQUE NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  quote_id TEXT REFERENCES quotes(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK(quantity >= 1),
  billing_cycle TEXT NOT NULL CHECK(billing_cycle IN ('monthly', 'annual')),
  months INTEGER NOT NULL CHECK(months IN (1, 12)),
  unit_price_etb REAL NOT NULL,
  subtotal_etb REAL NOT NULL,
  vat_rate_pct REAL NOT NULL DEFAULT 15.0,
  vat_amount_etb REAL NOT NULL,
  total_etb REAL NOT NULL,
  quote_total_at_creation_etb REAL,
  price_recalculated INTEGER NOT NULL DEFAULT 0,
  price_is_sample_data INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('pending_approval', 'approved', 'rejected', 'cancelled', 'expired')),
  idempotency_key TEXT,
  created_by_user_id TEXT NOT NULL,
  reviewed_by_user_id TEXT,
  reviewed_by_email TEXT,
  reviewed_by_role TEXT,
  review_notes TEXT,
  reviewed_at TEXT,
  activated_subscription_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(customer_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status, created_at DESC);

CREATE TABLE IF NOT EXISTS capacity_reservations (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL CHECK(resource_type IN ('cpu', 'ram', 'storage', 'connectivity')),
  quantity REAL NOT NULL CHECK(quantity > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'converted', 'released', 'expired')),
  expires_at TEXT NOT NULL,
  released_at TEXT,
  release_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_reservations_type_status_expires
  ON capacity_reservations(resource_type, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_reservations_order
  ON capacity_reservations(order_id);
