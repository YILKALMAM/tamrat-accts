ALTER TABLE gpu_resources ADD COLUMN cpu_capacity_cores REAL NOT NULL DEFAULT 0;
ALTER TABLE gpu_resources ADD COLUMN ram_capacity_gb REAL NOT NULL DEFAULT 0;
ALTER TABLE gpu_resources ADD COLUMN storage_capacity_tb REAL NOT NULL DEFAULT 0;
ALTER TABLE gpu_resources ADD COLUMN storage_available_tb REAL NOT NULL DEFAULT 0;
ALTER TABLE gpu_resources ADD COLUMN network_capacity_gbps REAL NOT NULL DEFAULT 0;
ALTER TABLE gpu_resources ADD COLUMN network_used_gbps REAL NOT NULL DEFAULT 0;
ALTER TABLE gpu_resources ADD COLUMN cpu_retail_per_core_hour REAL NOT NULL DEFAULT 0.018;
ALTER TABLE gpu_resources ADD COLUMN ram_retail_per_gb_hour REAL NOT NULL DEFAULT 0.004;
ALTER TABLE gpu_resources ADD COLUMN storage_retail_per_tb_month REAL NOT NULL DEFAULT 18;
ALTER TABLE gpu_resources ADD COLUMN network_retail_per_gbps_month REAL NOT NULL DEFAULT 45;

UPDATE gpu_resources
SET
  cpu_capacity_cores = CASE WHEN cpu_capacity_cores = 0 THEN gpu_quantity * 128 ELSE cpu_capacity_cores END,
  ram_capacity_gb = CASE WHEN ram_capacity_gb = 0 THEN gpu_quantity * 512 ELSE ram_capacity_gb END,
  storage_capacity_tb = CASE WHEN storage_capacity_tb = 0 THEN gpu_quantity * 4 ELSE storage_capacity_tb END,
  storage_available_tb = CASE WHEN storage_available_tb = 0 THEN
    (gpu_quantity * 4) * (1 - storage_utilization_pct / 100.0)
  ELSE storage_available_tb END,
  network_capacity_gbps = CASE WHEN network_capacity_gbps = 0 THEN network_bandwidth_gbps ELSE network_capacity_gbps END,
  network_used_gbps = CASE WHEN network_used_gbps = 0 THEN network_bandwidth_gbps * 0.42 ELSE network_used_gbps END;

CREATE TABLE IF NOT EXISTS hardware_resource_orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  resource_type TEXT NOT NULL CHECK(resource_type IN ('cpu', 'ram', 'storage', 'connectivity')),
  quantity REAL NOT NULL,
  unit TEXT NOT NULL,
  monthly_amount_etb REAL NOT NULL,
  region TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK(status IN ('draft', 'pending_approval', 'approved', 'provisioned', 'cancelled')),
  notes TEXT,
  created_by TEXT NOT NULL,
  approved_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at TEXT
);
