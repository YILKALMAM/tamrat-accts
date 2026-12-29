PRAGMA foreign_keys = ON;

-- Canonical 7-agent contracts declaring exclusive ownership, allowed/restricted tasks,
-- required inputs, tools, permissions, expected outputs, and handoff conditions.
CREATE TABLE IF NOT EXISTS agent_contracts (
  agent_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  department TEXT NOT NULL,
  is_orchestrator INTEGER NOT NULL DEFAULT 0,
  primary_responsibility TEXT NOT NULL,
  exclusive_ownership TEXT NOT NULL,
  description TEXT NOT NULL,
  allowed_tasks_json TEXT NOT NULL DEFAULT '[]',
  restricted_tasks_json TEXT NOT NULL DEFAULT '[]',
  required_inputs_json TEXT NOT NULL DEFAULT '[]',
  tools_json TEXT NOT NULL DEFAULT '[]',
  permissions_json TEXT NOT NULL DEFAULT '[]',
  expected_output_json TEXT NOT NULL DEFAULT '[]',
  handoff_conditions_json TEXT NOT NULL DEFAULT '[]',
  replaces_legacy_keys_json TEXT NOT NULL DEFAULT '[]',
  required_scope TEXT NOT NULL CHECK(required_scope IN ('internal', 'customer', 'any')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Single-owner Responsibility Matrix: every task_key maps to EXACTLY ONE primary agent.
CREATE TABLE IF NOT EXISTS agent_responsibility_matrix (
  task_key TEXT PRIMARY KEY,
  task_label TEXT NOT NULL,
  domain TEXT NOT NULL,
  owner_agent_key TEXT NOT NULL REFERENCES agent_contracts(agent_key),
  supporting_agents_json TEXT NOT NULL DEFAULT '[]',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  approval_required INTEGER NOT NULL DEFAULT 0,
  legacy_source TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_resp_matrix_owner ON agent_responsibility_matrix(owner_agent_key);

-- Traceable, idempotent task execution ledger enforcing Rules 7, 8, and 9.
CREATE TABLE IF NOT EXISTS agent_task_executions (
  execution_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  orchestrator_run_id TEXT REFERENCES orchestrator_runs(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL,
  agent_key TEXT NOT NULL,
  canonical_agent_key TEXT NOT NULL,
  role_in_task TEXT NOT NULL CHECK(role_in_task IN ('primary', 'supporting', 'orchestrator')),
  task_key TEXT,
  prompt_preview TEXT NOT NULL,
  user_id TEXT NOT NULL,
  customer_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('completed', 'skipped_duplicate', 'handoff_returned', 'failed', 'blocked')),
  handoff_target_agent TEXT,
  handoff_reason TEXT,
  duplicate_of_execution_id TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  query_cache_hits INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_task_exec_idem ON agent_task_executions(idempotency_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_exec_agent ON agent_task_executions(canonical_agent_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_exec_task ON agent_task_executions(task_id);
CREATE INDEX IF NOT EXISTS idx_task_exec_status ON agent_task_executions(status, created_at DESC);

-- Audit table recording the old-agent-to-new-seven-agent migration mapping.
CREATE TABLE IF NOT EXISTS agent_migration_map (
  legacy_key TEXT PRIMARY KEY,
  legacy_name TEXT NOT NULL,
  legacy_location TEXT NOT NULL,
  target_canonical_key TEXT NOT NULL,
  secondary_target_key TEXT,
  migration_action TEXT NOT NULL CHECK(migration_action IN ('consolidated', 'split', 'promoted', 'deprecated_alias', 'retained_refactored')),
  overlaps_eliminated TEXT NOT NULL,
  unique_features_preserved TEXT NOT NULL,
  api_compatibility_note TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
