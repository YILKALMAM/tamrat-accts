CREATE TABLE IF NOT EXISTS subscription_resource_usage_daily (
  subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  package_id TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK(resource_type IN ('cpu', 'ram', 'storage', 'connectivity', 'gpu', 'orchestration')),
  resource_capacity REAL NOT NULL,
  unit TEXT NOT NULL,
  utilization_pct REAL NOT NULL CHECK(utilization_pct >= 0 AND utilization_pct <= 100),
  usage_date TEXT NOT NULL,
  PRIMARY KEY (subscription_id, resource_type, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_resource_usage_date_type
  ON subscription_resource_usage_daily(resource_type, usage_date);

CREATE INDEX IF NOT EXISTS idx_resource_usage_customer_date
  ON subscription_resource_usage_daily(customer_id, usage_date);

CREATE TABLE IF NOT EXISTS demo_api_access_logs (
  id TEXT PRIMARY KEY,
  api_key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  timestamp_eat TEXT NOT NULL,
  source_ip TEXT NOT NULL,
  country TEXT NOT NULL,
  requests INTEGER NOT NULL,
  failed_auth INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_demo_access_logs_key_time
  ON demo_api_access_logs(api_key_id, timestamp_eat);
