PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS agent_runtime_controls (
  agent_key TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused')),
  require_approval INTEGER NOT NULL DEFAULT 1,
  allow_external_rag INTEGER NOT NULL DEFAULT 1,
  max_tokens_per_run INTEGER NOT NULL DEFAULT 2048,
  notes TEXT NOT NULL DEFAULT '',
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
