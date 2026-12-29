PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS specialized_agents (
  agent_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  persona_title TEXT NOT NULL,
  department TEXT NOT NULL,
  primary_objective TEXT NOT NULL,
  responsibilities_json TEXT NOT NULL,
  kpis_json TEXT NOT NULL,
  authorized_domains_json TEXT NOT NULL,
  restricted_domains_json TEXT NOT NULL,
  analytical_tools_json TEXT NOT NULL,
  decision_boundaries_json TEXT NOT NULL,
  security_restrictions_json TEXT NOT NULL,
  system_prompt TEXT NOT NULL,
  requires_approval_for_json TEXT NOT NULL,
  required_scope TEXT NOT NULL CHECK(required_scope IN ('internal', 'customer', 'any')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orchestrator_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  customer_id TEXT,
  task_prompt TEXT NOT NULL,
  routing_strategy TEXT NOT NULL CHECK(routing_strategy IN ('auto_routed', 'full_council', 'single_agent')),
  participating_agents_json TEXT NOT NULL DEFAULT '[]',
  inter_agent_messages_json TEXT NOT NULL DEFAULT '[]',
  agent_outputs_json TEXT NOT NULL DEFAULT '[]',
  consolidated_brief TEXT NOT NULL DEFAULT '',
  proposals_created_count INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  total_latency_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'blocked', 'failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_orch_runs_created ON orchestrator_runs(created_at DESC);

CREATE TABLE IF NOT EXISTS agent_authority_approvals (
  id TEXT PRIMARY KEY,
  orchestrator_run_id TEXT REFERENCES orchestrator_runs(id) ON DELETE SET NULL,
  source_agent_key TEXT NOT NULL REFERENCES specialized_agents(agent_key),
  action_type TEXT NOT NULL CHECK(
    action_type IN (
      'pricing_adjustment',
      'capacity_procurement',
      'retention_discount_offer',
      'security_containment',
      'financial_adjustment',
      'executive_directive'
    )
  ),
  target_entity_type TEXT NOT NULL,
  target_entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  rationale TEXT NOT NULL,
  financial_impact_usd REAL NOT NULL DEFAULT 0.0,
  payload_json TEXT NOT NULL DEFAULT '{}',
  required_roles_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'executed')),
  requested_by_user_id TEXT NOT NULL,
  requested_by_email TEXT NOT NULL,
  reviewed_by_user_id TEXT,
  reviewed_by_email TEXT,
  reviewed_by_role TEXT,
  review_notes TEXT,
  executed_result_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_agent_approvals_status ON agent_authority_approvals(status, created_at DESC);
