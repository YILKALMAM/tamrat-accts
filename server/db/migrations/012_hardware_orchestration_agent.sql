PRAGMA foreign_keys = ON;

-- Configurable hardware thresholds overriding the Hardware Orchestration Agent defaults.
CREATE TABLE IF NOT EXISTS hardware_thresholds (
  metric_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  warning_value REAL NOT NULL,
  critical_value REAL NOT NULL,
  unit TEXT NOT NULL,
  sustained_minutes INTEGER NOT NULL DEFAULT 5,
  comparison_mode TEXT NOT NULL CHECK(comparison_mode IN ('pct', 'baseline_ratio', 'immediate_critical')),
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO hardware_thresholds (
  metric_key, label, warning_value, critical_value, unit, sustained_minutes, comparison_mode, updated_by
) VALUES
  ('cpu_utilization_pct', 'CPU Utilization', 75, 90, '%', 5, 'pct', 'system'),
  ('ram_utilization_pct', 'RAM Utilization', 80, 90, '%', 5, 'pct', 'system'),
  ('storage_used_pct', 'Storage Space Used', 75, 90, '%', 5, 'pct', 'system'),
  ('inodes_used_pct', 'Storage Inodes Used', 75, 90, '%', 5, 'pct', 'system'),
  ('storage_latency_ratio', 'Storage Latency vs Baseline', 1.5, 3.0, 'x baseline', 5, 'baseline_ratio', 'system'),
  ('packet_loss_pct', 'Network Packet Loss', 1, 5, '%', 5, 'pct', 'system'),
  ('network_latency_ratio', 'Network Latency vs Baseline', 1.5, 3.0, 'x baseline', 5, 'baseline_ratio', 'system'),
  ('disk_or_mount_failure', 'Disk or Mount Failure', 1, 1, 'event', 0, 'immediate_critical', 'system');
