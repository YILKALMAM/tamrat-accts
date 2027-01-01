CREATE TABLE IF NOT EXISTS customer_needs_profiles (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
  survey_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (survey_status IN ('not_started', 'skipped', 'completed', 'deleted')),
  survey_version INTEGER NOT NULL DEFAULT 1,
  consent_at TEXT,
  answers_json TEXT,
  updated_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customer_needs_sizing_rules (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cpu_cores_per_concurrent_user REAL NOT NULL DEFAULT 0.2,
  ram_gb_per_concurrent_user REAL NOT NULL DEFAULT 0.75,
  storage_growth_years REAL NOT NULL DEFAULT 1,
  storage_buffer_pct REAL NOT NULL DEFAULT 25,
  connectivity_mbps_per_concurrent_user REAL NOT NULL DEFAULT 2,
  critical_downtime_buffer_pct REAL NOT NULL DEFAULT 25,
  starter_multiplier REAL NOT NULL DEFAULT 1,
  recommended_multiplier REAL NOT NULL DEFAULT 1.5,
  growth_multiplier REAL NOT NULL DEFAULT 2,
  video_connectivity_multiplier REAL NOT NULL DEFAULT 2,
  ai_compute_multiplier REAL NOT NULL DEFAULT 2,
  database_ram_multiplier REAL NOT NULL DEFAULT 1.5,
  backup_storage_multiplier REAL NOT NULL DEFAULT 1.5,
  is_sample_data INTEGER NOT NULL DEFAULT 1 CHECK (is_sample_data IN (0, 1)),
  updated_by_email TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO customer_needs_sizing_rules (id) VALUES (1);

CREATE INDEX IF NOT EXISTS idx_customer_needs_profiles_status
  ON customer_needs_profiles(survey_status, updated_at DESC);
