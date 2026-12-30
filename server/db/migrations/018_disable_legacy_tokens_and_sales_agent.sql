-- Additive migration for legacy token deactivation and Phase 4 Sales Agent logging/handoffs.
-- Deletes NO rows and preserves all historical invoices, subscriptions, models, and API key history.

-- 1. Permanently revoke existing active/throttled/suspended demo API keys (idempotent; keeps rows for history).
UPDATE api_keys
SET status = 'revoked'
WHERE status != 'revoked';

-- 2. Mark legacy Pay-As-You-Go token package as non-orderable (keeps row for historical subscriptions).
UPDATE products
SET status = 'non_orderable'
WHERE id = 'prod_payg' AND status != 'non_orderable';

-- 3. Phase 4 Sales Agent conversation & orchestrator trace log (no duplicate agent definitions).
CREATE TABLE IF NOT EXISTS sales_agent_messages (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  language TEXT NOT NULL CHECK(language IN ('en', 'am', 'om')),
  user_message TEXT NOT NULL,
  assistant_reply TEXT NOT NULL,
  intent TEXT NOT NULL,
  collaborated_agents_json TEXT NOT NULL DEFAULT '[]',
  recommended_product_id TEXT,
  draft_quote_id TEXT REFERENCES quotes(id),
  handover_required INTEGER NOT NULL DEFAULT 0,
  handover_reason TEXT,
  handover_id TEXT,
  provider_mode TEXT NOT NULL DEFAULT 'live_llm',
  prompt_injection_detected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sales_agent_messages_customer_created
  ON sales_agent_messages(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_agent_messages_session
  ON sales_agent_messages(session_id, created_at ASC);

-- 4. Phase 4 Sales Agent human handover queue (discounts, complaints, unclear requests, agent failures).
CREATE TABLE IF NOT EXISTS sales_agent_handoffs (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  language TEXT NOT NULL CHECK(language IN ('en', 'am', 'om')),
  reason TEXT NOT NULL CHECK(reason IN ('discount_request', 'complaint', 'unclear_request', 'agent_failure', 'security_policy', 'customer_requested')),
  summary TEXT NOT NULL,
  customer_message TEXT NOT NULL,
  ticket_id TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'assigned', 'resolved')),
  assigned_to_email TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sales_agent_handoffs_status_created
  ON sales_agent_handoffs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_agent_handoffs_customer
  ON sales_agent_handoffs(customer_id, created_at DESC);
