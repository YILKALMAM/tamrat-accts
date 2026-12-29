-- 013_hardware_platform.sql
-- Additive hardware resource platform schema (CPU, RAM, Storage, Connectivity).
-- Does NOT drop any archived token/model/invoice tables.

CREATE TABLE IF NOT EXISTS hardware_servers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'production',
  total_vcpu INTEGER NOT NULL CHECK (total_vcpu > 0),
  used_vcpu INTEGER NOT NULL DEFAULT 0 CHECK (used_vcpu >= 0),
  total_ram_gb INTEGER NOT NULL CHECK (total_ram_gb > 0),
  used_ram_gb INTEGER NOT NULL DEFAULT 0 CHECK (used_ram_gb >= 0),
  total_storage_gb INTEGER NOT NULL CHECK (total_storage_gb > 0),
  used_storage_gb INTEGER NOT NULL DEFAULT 0 CHECK (used_storage_gb >= 0),
  total_bandwidth_mbps INTEGER NOT NULL CHECK (total_bandwidth_mbps > 0),
  used_bandwidth_mbps INTEGER NOT NULL DEFAULT 0 CHECK (used_bandwidth_mbps >= 0),
  cpu_pct REAL,
  ram_pct REAL,
  storage_pct REAL,
  network_pct REAL,
  status TEXT NOT NULL DEFAULT 'good' CHECK (status IN ('good', 'warning', 'problem', 'no_data')),
  is_running INTEGER NOT NULL DEFAULT 1,
  is_example INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS hardware_server_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  label TEXT NOT NULL,
  cpu_pct REAL,
  ram_pct REAL,
  storage_pct REAL,
  network_pct REAL,
  FOREIGN KEY (server_id) REFERENCES hardware_servers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS resource_packages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('compute', 'storage', 'connectivity', 'bundle')),
  description TEXT NOT NULL,
  vcpu INTEGER NOT NULL DEFAULT 0,
  ram_gb INTEGER NOT NULL DEFAULT 0,
  storage_gb INTEGER NOT NULL DEFAULT 0,
  iops INTEGER NOT NULL DEFAULT 0,
  bandwidth_mbps INTEGER NOT NULL DEFAULT 0,
  data_transfer_gb INTEGER NOT NULL DEFAULT 0,
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('hourly', 'monthly', 'yearly')),
  price_etb REAL NOT NULL CHECK (price_etb >= 0),
  overage_price_etb REAL NOT NULL DEFAULT 0,
  overage_unit TEXT NOT NULL DEFAULT '',
  sla_text TEXT NOT NULL DEFAULT '99.9% uptime target',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'draft', 'archived')),
  is_example INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS hardware_orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  task_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  server_id TEXT,
  step TEXT NOT NULL DEFAULT 'ordered' CHECK (step IN ('ordered', 'checked', 'approved', 'setup', 'active', 'stopped', 'released')),
  status TEXT NOT NULL DEFAULT 'good' CHECK (status IN ('good', 'warning', 'problem', 'no_data')),
  vcpu_allocated INTEGER NOT NULL DEFAULT 0,
  ram_gb_allocated INTEGER NOT NULL DEFAULT 0,
  storage_gb_allocated INTEGER NOT NULL DEFAULT 0,
  bandwidth_mbps_allocated INTEGER NOT NULL DEFAULT 0,
  price_etb REAL NOT NULL DEFAULT 0,
  capacity_check_note TEXT,
  approval_by TEXT,
  approval_at TEXT,
  rollback_note TEXT,
  is_example INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  FOREIGN KEY (package_id) REFERENCES resource_packages(id) ON DELETE RESTRICT,
  FOREIGN KEY (server_id) REFERENCES hardware_servers(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS hardware_order_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  action TEXT NOT NULL,
  from_step TEXT,
  to_step TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (order_id) REFERENCES hardware_orders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS hardware_alerts (
  id TEXT PRIMARY KEY,
  server_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('good', 'warning', 'problem', 'no_data')),
  resolved INTEGER NOT NULL DEFAULT 0,
  is_example INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (server_id) REFERENCES hardware_servers(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS hardware_usage_meters (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  vcpu_hours REAL NOT NULL DEFAULT 0,
  ram_gb_hours REAL NOT NULL DEFAULT 0,
  storage_gb_months REAL NOT NULL DEFAULT 0,
  data_transfer_gb REAL NOT NULL DEFAULT 0,
  amount_etb REAL NOT NULL DEFAULT 0,
  billed INTEGER NOT NULL DEFAULT 0,
  invoice_id TEXT,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (order_id) REFERENCES hardware_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT
);

-- Seed Example Ethiopian Data Center Servers
INSERT OR IGNORE INTO hardware_servers (
  id, name, location, environment,
  total_vcpu, used_vcpu, total_ram_gb, used_ram_gb,
  total_storage_gb, used_storage_gb, total_bandwidth_mbps, used_bandwidth_mbps,
  cpu_pct, ram_pct, storage_pct, network_pct,
  status, is_running, is_example, last_checked_at
) VALUES
  ('srv_addis_core_1', 'Addis Core-01', 'Addis Ababa · Bole Data Center', 'production',
   64, 34, 256, 152, 8000, 4200, 10000, 3800,
   53, 59, 53, 38, 'good', 1, 1, datetime('now', '-2 minutes')),
  ('srv_addis_core_2', 'Addis Core-02', 'Addis Ababa · Kazanchis Hall B', 'production',
   64, 52, 256, 210, 10000, 8400, 10000, 6200,
   81, 82, 84, 62, 'warning', 1, 1, datetime('now', '-1 minutes')),
  ('srv_hawassa_edge_1', 'Hawassa Edge-01', 'Hawassa · Industrial Park Node', 'production',
   32, 12, 128, 48, 4000, 1600, 5000, 1400,
   38, 38, 40, 28, 'good', 1, 1, datetime('now', '-3 minutes')),
  ('srv_adama_stor_1', 'Adama Storage-01', 'Adama · Rift Valley Facility', 'production',
   32, 29, 128, 98, 20000, 18400, 5000, 4600,
   91, 77, 92, 92, 'problem', 1, 1, datetime('now', '-1 minutes')),
  ('srv_bahirdar_dr_1', 'Bahir Dar Backup-01', 'Bahir Dar · Standby Site', 'staging',
   32, 0, 128, 0, 12000, 0, 2000, 0,
   NULL, NULL, NULL, NULL, 'no_data', 0, 1, NULL);

-- Seed Simple History Points for Server Charts (last 6 time buckets)
INSERT OR IGNORE INTO hardware_server_history (id, server_id, recorded_at, label, cpu_pct, ram_pct, storage_pct, network_pct) VALUES
  (1, 'srv_addis_core_1', datetime('now', '-5 hours'), '06:00', 41, 52, 51, 29),
  (2, 'srv_addis_core_1', datetime('now', '-4 hours'), '07:00', 45, 55, 51, 32),
  (3, 'srv_addis_core_1', datetime('now', '-3 hours'), '08:00', 50, 57, 52, 35),
  (4, 'srv_addis_core_1', datetime('now', '-2 hours'), '09:00', 58, 61, 52, 42),
  (5, 'srv_addis_core_1', datetime('now', '-1 hours'), '10:00', 55, 60, 53, 40),
  (6, 'srv_addis_core_1', datetime('now'),            '11:00', 53, 59, 53, 38),

  (7, 'srv_addis_core_2', datetime('now', '-5 hours'), '06:00', 65, 70, 81, 48),
  (8, 'srv_addis_core_2', datetime('now', '-4 hours'), '07:00', 70, 74, 82, 52),
  (9, 'srv_addis_core_2', datetime('now', '-3 hours'), '08:00', 75, 78, 82, 56),
  (10, 'srv_addis_core_2', datetime('now', '-2 hours'), '09:00', 84, 83, 83, 65),
  (11, 'srv_addis_core_2', datetime('now', '-1 hours'), '10:00', 83, 83, 84, 64),
  (12, 'srv_addis_core_2', datetime('now'),             '11:00', 81, 82, 84, 62),

  (13, 'srv_hawassa_edge_1', datetime('now', '-5 hours'), '06:00', 26, 30, 39, 20),
  (14, 'srv_hawassa_edge_1', datetime('now', '-4 hours'), '07:00', 30, 33, 39, 22),
  (15, 'srv_hawassa_edge_1', datetime('now', '-3 hours'), '08:00', 33, 35, 39, 25),
  (16, 'srv_hawassa_edge_1', datetime('now', '-2 hours'), '09:00', 40, 39, 40, 30),
  (17, 'srv_hawassa_edge_1', datetime('now', '-1 hours'), '10:00', 39, 38, 40, 29),
  (18, 'srv_hawassa_edge_1', datetime('now'),             '11:00', 38, 38, 40, 28),

  (19, 'srv_adama_stor_1', datetime('now', '-5 hours'), '06:00', 74, 66, 86, 70),
  (20, 'srv_adama_stor_1', datetime('now', '-4 hours'), '07:00', 79, 69, 88, 76),
  (21, 'srv_adama_stor_1', datetime('now', '-3 hours'), '08:00', 83, 72, 89, 81),
  (22, 'srv_adama_stor_1', datetime('now', '-2 hours'), '09:00', 88, 75, 90, 88),
  (23, 'srv_adama_stor_1', datetime('now', '-1 hours'), '10:00', 93, 78, 91, 94),
  (24, 'srv_adama_stor_1', datetime('now'),             '11:00', 91, 77, 92, 92);

-- Seed Resource Packages (Compute, Storage, Connectivity, Bundles) in ETB
INSERT OR IGNORE INTO resource_packages (
  id, name, category, description,
  vcpu, ram_gb, storage_gb, iops, bandwidth_mbps, data_transfer_gb,
  billing_cycle, price_etb, overage_price_etb, overage_unit, sla_text, status, is_example
) VALUES
  ('pkg_comp_starter', 'Starter Compute', 'compute', 'Good for small business websites, internal tools, and testing.',
   4, 16, 0, 0, 0, 0, 'monthly', 6500, 12, 'per vCPU-hour', '99.5% uptime target', 'active', 1),
  ('pkg_comp_business', 'Business Compute', 'compute', 'Dedicated CPU and memory for daily business apps and databases.',
   8, 32, 0, 0, 0, 0, 'monthly', 12400, 10, 'per vCPU-hour', '99.9% uptime target', 'active', 1),
  ('pkg_stor_fast', 'Fast SSD Storage 1 TB', 'storage', 'Fast block storage for databases, records, and active files.',
   0, 0, 1000, 6000, 0, 0, 'monthly', 4800, 6, 'per extra GB/month', '99.9% durability target', 'active', 1),
  ('pkg_stor_archive', 'Backup Storage 5 TB', 'storage', 'Large space for backups, photos, videos, and long-term archives.',
   0, 0, 5000, 2000, 0, 0, 'monthly', 9500, 3, 'per extra GB/month', '99.9% durability target', 'active', 1),
  ('pkg_conn_500', 'Office Connectivity 500', 'connectivity', 'Steady link for offices, portals, and moderate file transfers.',
   0, 0, 0, 0, 500, 2000, 'monthly', 5200, 2.5, 'per extra GB', '99.9% link target', 'active', 1),
  ('pkg_conn_2000', 'Enterprise Link 2 Gbps', 'connectivity', 'High-speed link for banking, media, and busy multi-branch teams.',
   0, 0, 0, 0, 2000, 10000, 'monthly', 16800, 2, 'per extra GB', '99.95% link target', 'active', 1),
  ('pkg_bundle_team', 'All-in-One Team Bundle', 'bundle', 'CPU, RAM, fast storage, and network link together in one simple monthly plan.',
   8, 32, 1000, 4000, 500, 3000, 'monthly', 19800, 10, 'per extra vCPU-hour', '99.9% uptime target', 'active', 1),
  ('pkg_bundle_growth', 'Growth Data Center Bundle', 'bundle', 'Strong server capacity, big storage, and fast connectivity for growing companies.',
   16, 64, 4000, 8000, 1500, 8000, 'monthly', 38500, 9, 'per extra vCPU-hour', '99.95% uptime target', 'active', 1);

-- Seed Needs Attention Alerts
INSERT OR IGNORE INTO hardware_alerts (id, server_id, title, description, severity, resolved, is_example, created_at) VALUES
  ('alr_adama_disk', 'srv_adama_stor_1', 'Adama Storage-01 is almost full', 'Storage reached 92% used (1,600 GB free). Move old backups or add space before placing new orders here.', 'problem', 0, 1, datetime('now', '-25 minutes')),
  ('alr_addis2_cpu', 'srv_addis_core_2', 'Addis Core-02 CPU and memory are high', 'CPU is at 81% and RAM is at 82%. Consider moving new orders to Addis Core-01 or Hawassa Edge-01.', 'warning', 0, 1, datetime('now', '-1 hour')),
  ('alr_bahirdar_off', 'srv_bahirdar_dr_1', 'Bahir Dar Backup-01 is sending no data', 'This standby server is currently stopped or disconnected. Start it to resume health reporting.', 'no_data', 0, 1, datetime('now', '-4 hours'));

-- Update agent runtime control notes to reflect the 8-assistant architecture
UPDATE agent_runtime_controls
SET notes = 'Canonical 8-assistant default control'
WHERE notes LIKE '%Canonical 7-agent%';

-- Update knowledge sources to plain ACCTS hardware language
UPDATE knowledge_sources
SET name = 'ACCTS Public Help Center',
    description = 'Simple guides covering hardware packages, server uptime, billing in ETB, and basic troubleshooting.'
WHERE id = 'src_internal_docs';

UPDATE knowledge_sources
SET name = 'ACCTS Internal Operations Runbooks',
    description = 'Staff runbooks for CPU, RAM, storage, network maintenance, and customer support.'
WHERE id = 'src_internal_ops';

UPDATE knowledge_sources
SET name = 'ACCTS Hardware & Network Standards',
    description = 'Reference uptime targets, link speeds, and capacity guidelines for Ethiopian data centers.'
WHERE id = 'src_ext_provider_advisory';

UPDATE knowledge_sources
SET name = 'ACCTS Security & Compliance Guides',
    description = 'Internal account safety, access rules, and incident response guides.'
WHERE id = 'src_ext_threat_intel';

-- Remove old synthetic test pack docs from knowledge_documents (chunks cascade delete)
DELETE FROM knowledge_documents WHERE id IN ('doc_326c1ca56759', 'doc_202fdd8e98ef');

-- Clear old chunks for refreshed docs so seedRagLayerDefaults re-indexes hardware help articles
DELETE FROM knowledge_chunks WHERE document_id IN (
  'doc_api_auth', 'doc_billing_models', 'doc_rate_limits', 'doc_models_sla',
  'doc_fraud_policy', 'doc_retention_playbook', 'doc_ext_owasp_llm', 'doc_ext_provider_benchmarks'
);

-- Refresh existing knowledge documents to hardware resource guides (keeps doc IDs & visibility intact)
UPDATE knowledge_documents
SET title = 'Account Sign-In, API Keys & Security Basics',
    category = 'Getting Started',
    content = 'ACCTS protects every customer and admin account with encrypted passwords, optional two-step verification (MFA), and session expiry. Technical API keys are used only for connecting monitoring tools or automated backups to your account. Never share keys in public code or email. If you suspect a key was exposed, revoke it immediately and create a replacement.',
    source_ref = 'ACCTS Help Center · Security',
    updated_at = datetime('now')
WHERE id = 'doc_api_auth';

UPDATE knowledge_documents
SET title = 'Billing in Ethiopian Birr (ETB) & 15% VAT',
    category = 'Billing & Payments',
    content = 'All ACCTS hardware packages are billed in Ethiopian Birr (ETB) with 15% VAT clearly shown on every invoice. Orders move through Ordered, Checked, Approved, Set up, and Active before monthly billing starts. Customers can pay via bank wire transfer (CBE or other local banks), corporate card, or approved credit terms. Receipts can be printed, saved as PDF, or emailed directly from the Billing page.',
    source_ref = 'ACCTS Help Center · Billing',
    updated_at = datetime('now')
WHERE id = 'doc_billing_models';

UPDATE knowledge_documents
SET title = 'Troubleshooting Slow Servers, Full Disks & Dropped Links',
    category = 'Troubleshooting',
    content = 'If a server shows Warning or Problem: (1) Check CPU and RAM usage on the Servers page. Sustained usage above 80% means it is time to upgrade or move an order to a quieter server. (2) If Storage is above 85%, archive old backups or add a Fast SSD Storage package. (3) If Network shows high packet loss or No data, check the site power and link status, and open a support ticket with the server name.',
    source_ref = 'ACCTS Help Center · Troubleshooting',
    updated_at = datetime('now')
WHERE id = 'doc_rate_limits';

UPDATE knowledge_documents
SET title = 'Resource Packages & Uptime Targets (SLA)',
    category = 'Packages & Plans',
    content = 'ACCTS offers four simple package types: Compute (vCPU and RAM for running apps), Storage (GB and IOPS for databases and backups), Connectivity (bandwidth in Mbps and monthly data transfer), and Bundles (all four together at a lower monthly price). Standard business packages include a 99.9% uptime target; Growth and Enterprise Link packages include 99.95% uptime targets. Overages are charged only if you exceed your package limit.',
    source_ref = 'ACCTS Help Center · Packages',
    updated_at = datetime('now')
WHERE id = 'doc_models_sla';

UPDATE knowledge_documents
SET title = 'Internal Staff Policy: Approvals Before Changes',
    category = 'Operations Policy',
    content = 'Administrators must review and confirm before stopping a server, deleting a package, releasing an active customer order, or resizing capacity beyond current limits. The platform never oversells CPU, RAM, storage, or network capacity beyond what a server physically has free. Every order change is recorded in the audit log with who did it, when, and what changed.',
    source_ref = 'ACCTS Operations · Policy',
    updated_at = datetime('now')
WHERE id = 'doc_fraud_policy';

UPDATE knowledge_documents
SET title = 'Customer Care & Renewal Runbook',
    category = 'Customer Care',
    content = 'When a customer has an overdue invoice (marked Problem in red), contact their billing owner first before suspending any active hardware order. Offer a resize to a smaller package if their workload dropped. Record every follow-up and keep customer communication clear, friendly, and written in plain language.',
    source_ref = 'ACCTS Operations · Customer Care',
    updated_at = datetime('now')
WHERE id = 'doc_retention_playbook';

UPDATE knowledge_documents
SET title = 'Infrastructure Access & Data Safety Standard',
    category = 'Security Policy',
    content = 'Only authorized administrators may manage servers, approve orders, or adjust alerts. Customers can only view and manage their own orders, resources, bills, and support tickets. Backups and snapshots must never be deleted by automated assistants; manual confirmation and approval are always required.',
    source_ref = 'ACCTS Security · Standard',
    updated_at = datetime('now')
WHERE id = 'doc_ext_owasp_llm';

UPDATE knowledge_documents
SET title = 'Ethiopian Data Center Locations & Latency Guide',
    category = 'Network & Locations',
    content = 'ACCTS operates hardware nodes across Addis Ababa (Bole Data Center and Kazanchis Hall B), Hawassa Industrial Park, Adama Rift Valley Facility, and a standby backup site in Bahir Dar. Choose Addis Ababa sites for lowest latency to capital-area offices and banks. Use Hawassa or Adama for regional redundancy and large backup storage.',
    source_ref = 'ACCTS Help Center · Locations',
    updated_at = datetime('now')
WHERE id = 'doc_ext_provider_benchmarks';

