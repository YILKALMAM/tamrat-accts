import type Database from 'better-sqlite3';
import { createId, sha256Hex } from '../security/crypto';

export type CanonicalAgentKey =
  | 'orchestrator'
  | 'business_intelligence'
  | 'customer_intelligence'
  | 'commercial_optimization'
  | 'ai_infrastructure'
  | 'hardware_orchestration'
  | 'security_fraud'
  | 'customer_support_rag';

export type LegacyOrCanonicalAgentKey =
  | CanonicalAgentKey
  | 'executive_bi'
  | 'demand_capacity'
  | 'dynamic_pricing'
  | 'billing_financial';

export interface HandoffCondition {
  trigger: string;
  targetAgentKey: CanonicalAgentKey;
  reason: string;
}

export interface AgentContract {
  agentKey: CanonicalAgentKey;
  name: string;
  shortName: string;
  department: string;
  isOrchestrator: boolean;
  primaryResponsibility: string;
  exclusiveOwnership: string;
  description: string;
  allowedTasks: string[];
  restrictedTasks: string[];
  requiredInputs: string[];
  tools: string[];
  permissions: string[];
  expectedOutput: string[];
  handoffConditions: HandoffCondition[];
  replacesLegacyKeys: string[];
  requiredScope: 'internal' | 'customer' | 'any';
  sortOrder: number;
}

export interface ResponsibilityMatrixEntry {
  taskKey: string;
  taskLabel: string;
  domain: string;
  ownerAgentKey: CanonicalAgentKey;
  supportingAgents: CanonicalAgentKey[];
  keywords: string[];
  approvalRequired: boolean;
  legacySource: string;
}

export interface AgentMigrationRow {
  legacyKey: string;
  legacyName: string;
  legacyLocation: string;
  targetCanonicalKey: CanonicalAgentKey;
  secondaryTargetKey: CanonicalAgentKey | null;
  migrationAction: 'consolidated' | 'split' | 'promoted' | 'deprecated_alias' | 'retained_refactored';
  overlapsEliminated: string;
  uniqueFeaturesPreserved: string;
  apiCompatibilityNote: string;
}

export const CANONICAL_SEVEN_AGENTS: AgentContract[] = [
  {
    agentKey: 'orchestrator',
    name: 'Central Orchestrator Agent',
    shortName: 'Orchestrator',
    department: 'Coordination & Workflow Engine',
    isOrchestrator: true,
    primaryResponsibility: 'Coordinate all specialized agents without executing specialist domain work.',
    exclusiveOwnership: 'Task classification, routing, workflow coordination, retries, deduplication, and unified response assembly.',
    description:
      'Receives requests, classifies the single primary owner, pulls targeted supporting inputs only when needed, prevents duplicate executions via idempotency keys, handles retries/handoffs, and returns one combined brief.',
    allowedTasks: [
      'Receive and normalize user requests',
      'Classify tasks against the Responsibility Matrix',
      'Assign one primary specialist and targeted supporting agents',
      'Coordinate multi-agent handoffs over the shared read-only data bus',
      'Track task IDs, execution IDs, and idempotency keys',
      'Handle transient failures with retries and failover',
      'Combine specialist results into a unified brief',
    ],
    restrictedTasks: [
      'Independently perform specialist financial analysis',
      'Perform customer churn prediction',
      'Independently calculate pricing recommendations',
      'Conduct infrastructure optimization',
      'Perform security investigations',
      'Independently answer knowledge-base questions owned by the RAG agent',
    ],
    requiredInputs: [
      'User task prompt or system alert',
      'Authenticated user scope & tenant ID',
      'Optional idempotencyKey & routingStrategy',
    ],
    tools: [
      'Responsibility Matrix Classifier',
      'Idempotency & Duplicate-Task Guard',
      'Memoized SharedDataBus Coordinator',
      'Retry & Failover Execution Supervisor',
      'Human Approval Gate Router',
    ],
    permissions: [
      'orchestrator:route',
      'orchestrator:coordinate',
      'approvals:enqueue (read-only execution until human sign-off)',
    ],
    expectedOutput: [
      'Task classification & primary owner assignment',
      'Traceable taskId, executionId & idempotency status',
      'Unified response combining non-overlapping specialist sections',
      'Routed human approval proposals when required',
    ],
    handoffConditions: [
      {
        trigger: 'Task requires historical revenue/MRR/margin reporting',
        targetAgentKey: 'business_intelligence',
        reason: 'Exclusive owner of descriptive business & financial analytics',
      },
      {
        trigger: 'Task requires churn prediction or customer segmentation',
        targetAgentKey: 'customer_intelligence',
        reason: 'Exclusive owner of customer-level intelligence',
      },
      {
        trigger: 'Task requires demand forecasting or dynamic pricing',
        targetAgentKey: 'commercial_optimization',
        reason: 'Exclusive owner of forward-looking commercial planning',
      },
      {
        trigger: 'Task requires GPU/VRAM, model hosting, or AI provider health/latency diagnostics',
        targetAgentKey: 'ai_infrastructure',
        reason: 'Exclusive owner of GPU, model hosting, and AI provider availability/latency',
      },
      {
        trigger: 'Task requires CPU, RAM, storage, disk/inode, or network connectivity orchestration',
        targetAgentKey: 'hardware_orchestration',
        reason: 'Exclusive owner of CPU, RAM, storage, and network connectivity only',
      },
      {
        trigger: 'Task requires fraud, API abuse, or security investigation',
        targetAgentKey: 'security_fraud',
        reason: 'Exclusive owner of threat detection & incident management',
      },
      {
        trigger: 'Task requires documentation, API setup, or troubleshooting answers',
        targetAgentKey: 'customer_support_rag',
        reason: 'Exclusive owner of authorized RAG retrieval & support answers',
      },
    ],
    replacesLegacyKeys: ['executive_bi (consolidation role)'],
    requiredScope: 'any',
    sortOrder: 0,
  },
  {
    agentKey: 'business_intelligence',
    name: 'Business Intelligence Agent',
    shortName: 'Business Intel',
    department: 'Finance & Performance Reporting',
    isOrchestrator: false,
    primaryResponsibility: 'Analyze business performance and provide accurate historical and current business insights.',
    exclusiveOwnership: 'Business reporting and descriptive business analytics (revenue, MRR/ARR, gross margin, provider cost, consumption, KPI dashboards).',
    description:
      'Produces authoritative historical and current financial performance reports by combining revenue ledgers, MRR/ARR, gross margins, wholesale provider costs, and billing reconciliation summaries.',
    allowedTasks: [
      'Revenue analysis (daily, monthly, annual)',
      'MRR and ARR reporting',
      'Gross margin reporting by customer and model',
      'Provider wholesale cost analysis',
      'Historical token consumption reporting',
      'Financial KPI monitoring & variance checks',
      'Billing ledger & overdue receivables reconciliation summary',
      'Historical trend analysis',
    ],
    restrictedTasks: [
      'Predict customer churn',
      'Recommend dynamic pricing changes',
      'Forecast future demand',
      'Execute billing transactions or issue credits/refunds',
      'Investigate security incidents or fraud alerts',
      'Manage GPU infrastructure or answer documentation tickets',
    ],
    requiredInputs: [
      'Aggregated revenue & usage ledger snapshot (SharedDataBus)',
      'Active subscriptions & product fee summary',
      'Invoice status & overdue receivables totals',
    ],
    tools: [
      'Revenue & Margin Telemetry Aggregator',
      'MRR / ARR Cohort Reporter',
      'Wholesale-to-Billed Reconciliation Ledger (read-only)',
      'KPI Trend Analyzer',
    ],
    permissions: [
      'Scope: internal only',
      'Read-only access to aggregated revenue, margin, cost & invoice ledgers',
      'Cannot mutate wallets, invoices, prices, or security records',
    ],
    expectedOutput: [
      'Historical & current business performance reports',
      'MRR, ARR, gross margin & provider cost KPI summaries',
      'Historical trends & receivables reconciliation insights',
    ],
    handoffConditions: [
      {
        trigger: 'Request asks to predict customer churn or retention risk',
        targetAgentKey: 'customer_intelligence',
        reason: 'Churn prediction is exclusively owned by Customer Intelligence Agent',
      },
      {
        trigger: 'Request asks for future demand forecasts or pricing changes',
        targetAgentKey: 'commercial_optimization',
        reason: 'Forward-looking forecasts and pricing belong exclusively to Commercial Optimization Agent',
      },
      {
        trigger: 'Request asks to investigate suspicious usage or API abuse',
        targetAgentKey: 'security_fraud',
        reason: 'Fraud and security investigation belong exclusively to Security & Fraud Agent',
      },
    ],
    replacesLegacyKeys: ['executive_bi', 'billing_financial', 'commercial_ops'],
    requiredScope: 'internal',
    sortOrder: 1,
  },
  {
    agentKey: 'customer_intelligence',
    name: 'Customer Intelligence Agent',
    shortName: 'Customer Intel',
    department: 'Customer Success & Retention',
    isOrchestrator: false,
    primaryResponsibility: 'Understand customers and predict customer behavior.',
    exclusiveOwnership: 'Customer-level intelligence, segmentation, churn risk prediction, LTV, and relationship growth insights.',
    description:
      'Monitors account health, segments customer cohorts, predicts churn probability, tracks CSAT signals, analyzes lifetime value, and identifies upsell/cross-sell and engagement opportunities.',
    allowedTasks: [
      'Customer segmentation & tier profiling',
      'Customer behavior & usage drop analysis',
      'Customer satisfaction (CSAT) monitoring',
      'Churn risk prediction & scoring',
      'Customer lifetime value (LTV) analysis',
      'Upselling and cross-selling opportunity detection',
      'Customer engagement & retention recommendations',
    ],
    restrictedTasks: [
      'Generate overall company revenue reports',
      'Change subscription or token prices',
      'Execute invoices, credits, or payments',
      'Investigate API security incidents',
      'Forecast GPU or platform-wide token demand',
      'Handle general technical documentation / RAG Q&A',
    ],
    requiredInputs: [
      'Customer profiles, health scores & contract values (tenant-scoped for customer users)',
      'Churn prediction records & intervention status',
      'CSAT ratings & ticket sentiment metadata (no raw wholesale costs)',
    ],
    tools: [
      'Customer Cohort Segmenter',
      'Churn Risk & Health Scorer',
      'LTV & Expansion Opportunity Analyzer',
      'Retention Offer Proposal Builder (approval-gated)',
    ],
    permissions: [
      'Scope: internal (portfolio) or customer (strictly own tenant only)',
      'Blocked from wholesale provider costs & company-wide financials',
      'Retention discounts require Account Manager / Commercial / CFO approval',
    ],
    expectedOutput: [
      'Customer profiles & cohort segmentation',
      'Churn risk scores & contributing health factors',
      'LTV & customer growth / retention recommendations',
    ],
    handoffConditions: [
      {
        trigger: 'Request asks for company-wide MRR/ARR or gross margin report',
        targetAgentKey: 'business_intelligence',
        reason: 'Overall company financial reporting belongs to Business Intelligence Agent',
      },
      {
        trigger: 'Request asks for API setup, 429 troubleshooting, or docs citations',
        targetAgentKey: 'customer_support_rag',
        reason: 'Knowledge-base Q&A and troubleshooting belong exclusively to Customer Support & RAG Agent',
      },
      {
        trigger: 'Request asks for pricing tier changes or demand forecasts',
        targetAgentKey: 'commercial_optimization',
        reason: 'Pricing strategy and demand forecasts belong to Commercial Optimization Agent',
      },
    ],
    replacesLegacyKeys: ['retention', 'customer_intelligence (support split out)'],
    requiredScope: 'any',
    sortOrder: 2,
  },
  {
    agentKey: 'commercial_optimization',
    name: 'Commercial Optimization Agent',
    shortName: 'Commercial Opt',
    department: 'Commercial Strategy & Forecasting',
    isOrchestrator: false,
    primaryResponsibility: 'Optimize commercial performance using demand forecasting and economic recommendations.',
    exclusiveOwnership: 'Forward-looking demand forecasting, dynamic pricing recommendations, discount/margin simulations, and commercial scenario planning.',
    description:
      'Combines multi-horizon token/GPU demand forecasting with wholesale-to-retail pricing economics, elasticity analysis, cost/profit optimization, and scenario planning. Never publishes live price changes without human approval.',
    allowedTasks: [
      'AI service & token demand forecasting (7d/30d/90d/annual)',
      'Dynamic pricing recommendations',
      'Revenue & profit optimization strategies',
      'Cost optimization recommendations',
      'Subscription & prepaid bundle pricing recommendations',
      'Discount and gross margin simulations',
      'Commercial scenario planning',
    ],
    restrictedTasks: [
      'Produce the official historical financial dashboard',
      'Predict individual customer churn',
      'Execute billing, invoices, or payments',
      'Manage physical GPU infrastructure or scaling',
      'Change live prices without authorized approval',
      'Investigate fraud or security incidents',
    ],
    requiredInputs: [
      'Historical daily token volume series (for forecasting)',
      'Wholesale vs retail AI model pricing schedules',
      'Product catalog, discounts & pending pricing drafts',
    ],
    tools: [
      'Ensemble / ARIMA Demand Forecaster (7d/30d/90d)',
      'Wholesale-to-Retail Margin Simulator',
      'Dynamic Pricing & Elasticity Recommender',
      'Commercial Scenario Planner (approval-gated)',
    ],
    permissions: [
      'Scope: internal only',
      'Read-only access to pricing schedules & demand telemetry',
      'All live price publications gated behind CFO / CEO / Super Admin approval',
    ],
    expectedOutput: [
      'Multi-horizon token demand forecasts with confidence ranges',
      'Pricing recommendations with quantified ETB & margin impact',
      'Discount/margin simulations & commercial optimization plans',
    ],
    handoffConditions: [
      {
        trigger: 'Request asks for official historical MRR/ARR/margin report',
        targetAgentKey: 'business_intelligence',
        reason: 'Historical financial reporting belongs to Business Intelligence Agent',
      },
      {
        trigger: 'Request asks to monitor GPU memory, latency, or provider outages',
        targetAgentKey: 'ai_infrastructure',
        reason: 'Technical infrastructure monitoring belongs to AI Infrastructure Agent',
      },
      {
        trigger: 'Request asks to predict churn for specific customers',
        targetAgentKey: 'customer_intelligence',
        reason: 'Customer-level churn prediction belongs to Customer Intelligence Agent',
      },
    ],
    replacesLegacyKeys: ['dynamic_pricing', 'demand_capacity (forecasting portion)'],
    requiredScope: 'internal',
    sortOrder: 3,
  },
  {
    agentKey: 'ai_infrastructure',
    name: 'AI Infrastructure Agent',
    shortName: 'AI Infra',
    department: 'Cloud & Model Operations',
    isOrchestrator: false,
    primaryResponsibility: 'Monitor and optimize GPU pools, model hosting, and AI provider availability.',
    exclusiveOwnership: 'GPU/VRAM utilization, model hosting health, AI provider availability, circuit-breaker failover, and model latency diagnostics (CPU, RAM, storage, and network belong to Hardware Orchestration).',
    description:
      'Tracks cloud GPU pools, GPU memory (VRAM) headroom, model hosting health, AI provider uptime, and model request latency. Hands off host CPU, RAM, storage, and network issues exclusively to Hardware Orchestration Agent.',
    allowedTasks: [
      'GPU utilization & core allocation monitoring',
      'GPU memory (VRAM) utilization tracking',
      'Model hosting health monitoring',
      'AI provider availability & circuit-breaker checks',
      'Model latency & performance diagnostics',
      'GPU capacity alerts & scaling recommendations',
    ],
    restrictedTasks: [
      'Manage CPU, RAM, storage/inodes, or network connectivity (owned by Hardware Orchestration Agent)',
      'Analyze company revenue or gross margins',
      'Forecast commercial token demand or pricing',
      'Calculate customer subscription prices',
      'Predict customer churn',
      'Investigate payment fraud or API abuse',
      'Answer customer documentation questions',
    ],
    requiredInputs: [
      'GPU cluster telemetry (GPU & VRAM utilization)',
      'AI provider availability & model latency metrics',
      'Circuit-breaker states & GPU capacity alert thresholds',
    ],
    tools: [
      'GPU/VRAM Cluster Telemetry Monitor',
      'Provider Health & Latency Inspector',
      'Circuit-Breaker & Failover Verifier',
      'GPU Scaling Proposal Builder (approval-gated)',
    ],
    permissions: [
      'Scope: internal only',
      'Read-only access to GPU telemetry & provider health',
      'GPU procurement requires Infrastructure Admin / CFO approval',
    ],
    expectedOutput: [
      'GPU & AI provider health reports',
      'VRAM utilization & model latency metrics',
      'GPU capacity alerts & scaling recommendations',
    ],
    handoffConditions: [
      {
        trigger: 'Issue involves host CPU, RAM, swapping, storage/inodes, disk/mount failures, or network/DNS/packet loss',
        targetAgentKey: 'hardware_orchestration',
        reason: 'CPU, RAM, storage, and network connectivity belong exclusively to Hardware Orchestration Agent',
      },
      {
        trigger: 'Slowdown or saturation shows suspicious traffic / scraping patterns',
        targetAgentKey: 'security_fraud',
        reason: 'Suspicious traffic and API abuse investigation belong to Security & Fraud Agent',
      },
      {
        trigger: 'Request asks for 30/90-day commercial demand forecast or pricing',
        targetAgentKey: 'commercial_optimization',
        reason: 'Demand forecasting and economic planning belong to Commercial Optimization Agent',
      },
      {
        trigger: 'Request asks for revenue impact or company financials',
        targetAgentKey: 'business_intelligence',
        reason: 'Financial reporting belongs to Business Intelligence Agent',
      },
    ],
    replacesLegacyKeys: ['demand_capacity (GPU/provider portion)', 'gateway_playground'],
    requiredScope: 'internal',
    sortOrder: 4,
  },
  {
    agentKey: 'hardware_orchestration',
    name: 'Hardware Orchestration Agent',
    shortName: 'Hardware Orch',
    department: 'Compute, Storage & Network Ops',
    isOrchestrator: false,
    primaryResponsibility: 'Manage only CPU, RAM, storage, and network connectivity with strict approval and backup guardrails.',
    exclusiveOwnership: 'CPU load/throttling, RAM/swapping/OOM, storage space/inodes/IOPS/disk health/mounts, and network reachability/latency/packet loss/DNS/link health.',
    description:
      'Monitors CPU, RAM, storage, and network connectivity using verified tools only (reports Gray when unavailable), validates target/environment/time window before acting, blocks forbidden destructive ops, enforces approval_id for mutations, and confirms restorable backups before any storage change.',
    allowedTasks: [
      'CPU usage, load, saturation, throttling, and core allocation checks',
      'RAM usage, swapping, memory leaks, OOM events, and allocation checks',
      'Storage space, free space, inodes, latency, IOPS, throughput, disk health, and mount checks',
      'Network reachability, latency, packet loss, bandwidth, DNS, connection errors, and link health',
      'Short-term capacity risk & scaling recommendations for CPU, RAM, storage, and network',
      'Approval-gated scaling, restarts, limit updates, volume mounts/expansions (with backup confirmed), and routing/DNS changes',
    ],
    restrictedTasks: [
      'Analyze or act on GPU, VRAM, model quality, or model routing',
      'Inspect database queries, schemas, or data contents',
      'Debug application code or handle customer support',
      'Perform billing, pricing, revenue, demand forecasting, or churn analysis',
      'Investigate security incidents (hand off suspicious traffic/access/data growth to Security & Fraud)',
      'Delete/overwrite data, backups, or snapshots; format/shrink volumes; remove hosts; disable monitoring/security; self-approve actions',
    ],
    requiredInputs: [
      'task_id and optional execution_id (checked for prior runs first)',
      'request and explicit target (hosts, volumes, or services — never guessed)',
      'timeWindow and environment (development | staging | production)',
      'approval_id for any mutating action; confirmed restorable backup for any storage change',
    ],
    tools: [
      'Host CPU/RAM/Storage Telemetry Reader (gpu_resources non-GPU columns)',
      'Hardware Threshold Policy Evaluator (DB overrides defaults)',
      'Approval Gate Verifier (agent_authority_approvals)',
      'Backup Prerequisite & Forbidden-Action Guardrail',
      'Network/Disk Health Probe Reporter (honest Gray when unattached)',
    ],
    permissions: [
      'Scope: internal only',
      'Read/diagnose/recommend allowed without approval',
      'All mutating operations require valid approval_id; storage changes additionally require confirmed restorable backup',
      'Destructive actions & self-approval permanently blocked',
    ],
    expectedOutput: [
      'Status (Green, Yellow, Red, or Gray) and affected resources',
      'Evidence table: metric, value, threshold, and timestamp',
      'Likely cause with confidence level',
      'Recommended smallest safe action, risk, and rollback plan',
      'Approval required (yes/no), actions taken, and verification result (facts/interpretations/recommendations separated)',
    ],
    handoffConditions: [
      {
        trigger: 'Suspicious traffic, access, or abnormal data growth detected',
        targetAgentKey: 'security_fraud',
        reason: 'Security investigations belong exclusively to Security & Fraud Agent',
      },
      {
        trigger: 'GPU, database, model, billing, forecast, or application fault',
        targetAgentKey: 'orchestrator',
        reason: 'Out-of-scope domains are returned to Central Orchestrator with task_id, reason, evidence, and suggested_owner',
      },
    ],
    replacesLegacyKeys: ['demand_capacity (CPU/RAM/storage/network split)'],
    requiredScope: 'internal',
    sortOrder: 5,
  },
  {
    agentKey: 'security_fraud',
    name: 'Security & Fraud Agent',
    shortName: 'Security & Fraud',
    department: 'Trust, Security & Compliance',
    isOrchestrator: false,
    primaryResponsibility: 'Protect the platform, customers, API services and financial usage environment.',
    exclusiveOwnership: 'Threat detection, API abuse detection, fraud investigation, tenant isolation monitoring, and security incident management.',
    description:
      'Investigates abnormal token spikes, suspicious billing behavior, credential/auth anomalies, prompt injection attempts, and tenant-isolation risks. Never revokes credentials or suspends accounts without required human authorization.',
    allowedTasks: [
      'API abuse & scraping detection',
      'Suspicious token consumption investigation',
      'Fraud pattern identification',
      'Unusual IP / access pattern detection',
      'Authentication anomaly monitoring',
      'Security incident investigation',
      'Tenant isolation violation detection',
      'Suspicious billing behavior detection',
      'Security alerts & incident mitigation reports',
    ],
    restrictedTasks: [
      'Perform general financial reporting',
      'Predict customer churn',
      'Recommend commercial pricing',
      'Manage infrastructure capacity or GPU scaling',
      'Handle ordinary customer support or docs requests',
      'Autonomously revoke credentials or suspend customers without approval',
    ],
    requiredInputs: [
      'Fraud alerts, risk scores & estimated exposure',
      'Security threat events & blocked prompt-injection logs',
      'Masked API key metadata (never hashes/secrets) & compliance control status',
    ],
    tools: [
      'Z-Score & Anomaly Risk Evaluator',
      'Threat Event & Prompt-Injection Inspector',
      'Masked API Key Governance Auditor',
      'Compliance Control Verifier (SOC2/ISO27001/GDPR)',
      'Containment Proposal Builder (approval-gated)',
    ],
    permissions: [
      'Scope: internal only',
      'Secrets, password hashes & MFA keys permanently excluded',
      'Containment/suspension/revocation gated behind Security Admin / CFO approval',
    ],
    expectedOutput: [
      'Security alerts & severity/risk assessments',
      'Fraud investigation evidence & exposure estimates (ETB)',
      'Mitigation recommendations routed for approval',
    ],
    handoffConditions: [
      {
        trigger: 'Need GPU / provider latency check during traffic spike',
        targetAgentKey: 'ai_infrastructure',
        reason: 'Resource utilization diagnostics belong to AI Infrastructure Agent',
      },
      {
        trigger: 'Need overall financial impact of usage anomaly',
        targetAgentKey: 'business_intelligence',
        reason: 'Financial reporting belongs to Business Intelligence Agent',
      },
      {
        trigger: 'Ordinary customer question about API key configuration docs',
        targetAgentKey: 'customer_support_rag',
        reason: 'Documentation Q&A belongs exclusively to Customer Support & RAG Agent',
      },
    ],
    replacesLegacyKeys: ['fraud_investigation', 'security_fraud (tightened boundaries)'],
    requiredScope: 'internal',
    sortOrder: 6,
  },
  {
    agentKey: 'customer_support_rag',
    name: 'Customer Support & RAG Agent',
    shortName: 'Support & RAG',
    department: 'Support & Knowledge Base',
    isOrchestrator: false,
    primaryResponsibility: 'Provide customer assistance using authorized platform documentation and knowledge sources.',
    exclusiveOwnership: 'Authorized RAG knowledge retrieval, document search, technical Q&A, API docs assistance, troubleshooting, and citation-based answers.',
    description:
      'Answers technical, API, billing-policy, and troubleshooting questions strictly from authorized knowledge-base documents with [SRC-n] citations. Enforces user/tenant visibility isolation and reports knowledge gaps instead of inventing answers.',
    allowedTasks: [
      'Authorized RAG knowledge retrieval',
      'Internal & external document search',
      'Technical question answering',
      'API key & gateway configuration docs assistance',
      '429 rate-limit & error troubleshooting guidance',
      'Customer support responses with citations',
      'Knowledge-gap identification when docs are missing',
    ],
    restrictedTasks: [
      'Perform financial forecasting or executive financial reports',
      'Change customer subscriptions, wallets, or prices',
      'Investigate security incidents independently',
      'Manage GPU or cloud infrastructure resources',
      'Retrieve unauthorized internal documents for external customers',
    ],
    requiredInputs: [
      'User technical/support question',
      'Requester scope & visibility clearance (public vs internal)',
      'Indexed authorized RAG chunks with [SRC-n] metadata',
    ],
    tools: [
      'Visibility-Isolated Hybrid RAG Retriever',
      'Citation Formatter & Grounding Checker',
      'Knowledge-Gap Detector',
      'Support Ticket Draft Assistant',
    ],
    permissions: [
      'Scope: any (public docs only for customer scope; internal+public for staff)',
      'Read-only access to authorized knowledge documents',
      'Cannot alter subscriptions, credits, prices, or security controls',
    ],
    expectedOutput: [
      'Evidence-based answers grounded in authorized docs',
      '[SRC-n] document citations & excerpts',
      'Troubleshooting steps & explicit knowledge-gap notices when missing',
    ],
    handoffConditions: [
      {
        trigger: 'Question reveals suspicious API abuse or compromised key',
        targetAgentKey: 'security_fraud',
        reason: 'Security incidents belong exclusively to Security & Fraud Agent',
      },
      {
        trigger: 'Request asks for churn risk or customer expansion strategy',
        targetAgentKey: 'customer_intelligence',
        reason: 'Customer intelligence belongs exclusively to Customer Intelligence Agent',
      },
      {
        trigger: 'Request asks for revenue reports or financial forecasting',
        targetAgentKey: 'business_intelligence',
        reason: 'Financial reporting belongs exclusively to Business Intelligence Agent',
      },
    ],
    replacesLegacyKeys: ['customer_support', 'customer_intelligence (docs/RAG split out)'],
    requiredScope: 'any',
    sortOrder: 7,
  },
];

export const CANONICAL_AGENTS = CANONICAL_SEVEN_AGENTS;

export const RESPONSIBILITY_MATRIX: ResponsibilityMatrixEntry[] = [
  // Business Intelligence
  {
    taskKey: 'revenue_decline_analysis',
    taskLabel: 'Revenue Decline & Trend Analysis',
    domain: 'Business Reporting',
    ownerAgentKey: 'business_intelligence',
    supportingAgents: ['customer_intelligence', 'commercial_optimization'],
    keywords: ['revenue declin', 'revenue drop', 'sales drop', 'falling revenue', 'revenue down'],
    approvalRequired: false,
    legacySource: 'executive_bi + billing_financial',
  },
  {
    taskKey: 'mrr_arr_reporting',
    taskLabel: 'MRR & ARR Financial Reporting',
    domain: 'Business Reporting',
    ownerAgentKey: 'business_intelligence',
    supportingAgents: [],
    keywords: ['mrr', 'arr', 'monthly recurring', 'annual recurring', 'revenue report', 'business performance'],
    approvalRequired: false,
    legacySource: 'executive_bi',
  },
  {
    taskKey: 'gross_margin_kpi',
    taskLabel: 'Gross Margin, Provider Cost & KPI Report',
    domain: 'Business Reporting',
    ownerAgentKey: 'business_intelligence',
    supportingAgents: [],
    keywords: ['gross margin', 'provider cost', 'kpi', 'financial insight', 'profit report', 'historical trend'],
    approvalRequired: false,
    legacySource: 'executive_bi + billing_financial',
  },
  {
    taskKey: 'billing_reconciliation',
    taskLabel: 'Billing Ledger & Overdue Receivables Summary',
    domain: 'Business Reporting',
    ownerAgentKey: 'business_intelligence',
    supportingAgents: [],
    keywords: ['reconcil', 'overdue', 'receivable', 'invoice audit', 'billing variance', 'leakage', 'wallet audit'],
    approvalRequired: true,
    legacySource: 'billing_financial',
  },
  {
    taskKey: 'token_consumption_report',
    taskLabel: 'Historical Token Consumption Reporting',
    domain: 'Business Reporting',
    ownerAgentKey: 'business_intelligence',
    supportingAgents: [],
    keywords: ['token report', 'usage report', 'consumption report', 'historical usage'],
    approvalRequired: false,
    legacySource: 'executive_bi + billing_financial',
  },

  // Customer Intelligence
  {
    taskKey: 'churn_prediction',
    taskLabel: 'Churn Risk Prediction & Retention Strategy',
    domain: 'Customer Intelligence',
    ownerAgentKey: 'customer_intelligence',
    supportingAgents: [],
    keywords: ['churn', 'at-risk', 'at risk', 'retention', 'cancel', 'inactive customer', 'health score'],
    approvalRequired: true,
    legacySource: 'retention + customer_intelligence',
  },
  {
    taskKey: 'customer_segmentation',
    taskLabel: 'Customer Segmentation & Behavior Analysis',
    domain: 'Customer Intelligence',
    ownerAgentKey: 'customer_intelligence',
    supportingAgents: [],
    keywords: ['segment', 'customer behavior', 'cohort', 'customer profile', 'lifetime value', 'clv', 'ltv'],
    approvalRequired: false,
    legacySource: 'customer_intelligence',
  },
  {
    taskKey: 'upsell_cross_sell',
    taskLabel: 'Upsell, Cross-Sell & CSAT Insights',
    domain: 'Customer Intelligence',
    ownerAgentKey: 'customer_intelligence',
    supportingAgents: [],
    keywords: ['upsell', 'cross-sell', 'csat', 'satisfaction', 'expansion opportunit', 'engagement'],
    approvalRequired: false,
    legacySource: 'customer_intelligence',
  },

  // Commercial Optimization
  {
    taskKey: 'demand_forecasting',
    taskLabel: 'Token & AI Service Demand Forecasting',
    domain: 'Commercial Optimization',
    ownerAgentKey: 'commercial_optimization',
    supportingAgents: [],
    keywords: ['demand forecast', 'token forecast', 'forecast demand', 'predict demand', '30-day forecast', '90-day forecast', 'future demand'],
    approvalRequired: false,
    legacySource: 'demand_capacity (split)',
  },
  {
    taskKey: 'dynamic_pricing',
    taskLabel: 'Dynamic Pricing & Tariff Recommendations',
    domain: 'Commercial Optimization',
    ownerAgentKey: 'commercial_optimization',
    supportingAgents: [],
    keywords: ['dynamic pric', 'price adjustment', 'pricing recommendation', 'tariff', 'retail price', 'wholesale margin', 'subscription pric'],
    approvalRequired: true,
    legacySource: 'dynamic_pricing',
  },
  {
    taskKey: 'margin_discount_simulation',
    taskLabel: 'Discount, Cost & Profitability Simulation',
    domain: 'Commercial Optimization',
    ownerAgentKey: 'commercial_optimization',
    supportingAgents: [],
    keywords: ['discount simulation', 'margin simulation', 'cost optimization', 'profit optimization', 'scenario plan', 'commercial optimiz', 'elasticity'],
    approvalRequired: true,
    legacySource: 'dynamic_pricing',
  },

  // AI Infrastructure
  {
    taskKey: 'api_latency_diagnostics',
    taskLabel: 'AI API Slowness & Latency Diagnostics',
    domain: 'AI Infrastructure',
    ownerAgentKey: 'ai_infrastructure',
    supportingAgents: [],
    keywords: ['slow', 'latency', 'timeout', 'response time', 'degraded', 'model performance'],
    approvalRequired: false,
    legacySource: 'demand_capacity (split)',
  },
  {
    taskKey: 'gpu_resource_monitoring',
    taskLabel: 'GPU & VRAM Pool Utilization',
    domain: 'AI Infrastructure',
    ownerAgentKey: 'ai_infrastructure',
    supportingAgents: [],
    keywords: ['gpu', 'vram', 'gpu memory', 'h100', 'h200', 'b200', 'l40s', 'model hosting'],
    approvalRequired: false,
    legacySource: 'demand_capacity (split)',
  },
  {
    taskKey: 'provider_health_scaling',
    taskLabel: 'AI Provider Health & GPU Scaling Plan',
    domain: 'AI Infrastructure',
    ownerAgentKey: 'ai_infrastructure',
    supportingAgents: [],
    keywords: ['provider health', 'availability', 'outage', 'failover health', 'gpu scaling', 'shortage'],
    approvalRequired: true,
    legacySource: 'demand_capacity (split)',
  },

  // Hardware Orchestration (CPU, RAM, Storage, Network ONLY)
  {
    taskKey: 'cpu_ram_diagnostics',
    taskLabel: 'CPU Load & RAM / Swapping Diagnostics',
    domain: 'Hardware Orchestration',
    ownerAgentKey: 'hardware_orchestration',
    supportingAgents: [],
    keywords: ['cpu', 'throttl', 'core allocation', 'ram', 'swapping', 'memory leak', 'oom', 'out-of-memory', 'out of memory'],
    approvalRequired: false,
    legacySource: 'demand_capacity (hardware split)',
  },
  {
    taskKey: 'storage_disk_health',
    taskLabel: 'Storage Space, Inodes, IOPS & Mount Health',
    domain: 'Hardware Orchestration',
    ownerAgentKey: 'hardware_orchestration',
    supportingAgents: [],
    keywords: ['storage', 'disk', 'volume', 'inode', 'iops', 'throughput', 'mount failure', 'unmount', 'backup before storage'],
    approvalRequired: true,
    legacySource: 'demand_capacity (hardware split)',
  },
  {
    taskKey: 'network_connectivity_health',
    taskLabel: 'Network Reachability, Packet Loss & DNS Health',
    domain: 'Hardware Orchestration',
    ownerAgentKey: 'hardware_orchestration',
    supportingAgents: [],
    keywords: ['packet loss', 'network latency', 'dns', 'reachability', 'bandwidth', 'link health', 'interface', 'connection error', 'firewall', 'load balancer'],
    approvalRequired: true,
    legacySource: 'demand_capacity (hardware split)',
  },
  {
    taskKey: 'hardware_capacity_scaling',
    taskLabel: 'Host CPU/RAM/Storage/Network Short-Term Capacity',
    domain: 'Hardware Orchestration',
    ownerAgentKey: 'hardware_orchestration',
    supportingAgents: [],
    keywords: ['restart service', 'move workload', 'cpu limit', 'memory limit', 'expand volume', 'storage tier'],
    approvalRequired: true,
    legacySource: 'demand_capacity (hardware split)',
  },

  // Security & Fraud
  {
    taskKey: 'token_spike_investigation',
    taskLabel: 'Sudden Token Consumption Spike Investigation',
    domain: 'Security & Fraud',
    ownerAgentKey: 'security_fraud',
    supportingAgents: ['ai_infrastructure', 'business_intelligence'],
    keywords: ['sudden increase', 'token spike', 'spike in token', 'consumption spike', 'abnormal token', 'burst', 'scraping'],
    approvalRequired: true,
    legacySource: 'fraud_investigation + security_fraud',
  },
  {
    taskKey: 'fraud_api_abuse',
    taskLabel: 'Fraud Detection & API Abuse Investigation',
    domain: 'Security & Fraud',
    ownerAgentKey: 'security_fraud',
    supportingAgents: [],
    keywords: ['fraud', 'api abuse', 'stolen key', 'compromised', 'unusual ip', 'suspicious billing', 'threat', 'injection', 'attack'],
    approvalRequired: true,
    legacySource: 'fraud_investigation + security_fraud',
  },
  {
    taskKey: 'auth_tenant_isolation',
    taskLabel: 'Auth Anomaly & Tenant Isolation Audit',
    domain: 'Security & Fraud',
    ownerAgentKey: 'security_fraud',
    supportingAgents: [],
    keywords: ['tenant isolation', 'cross-tenant', 'auth anomaly', 'failed login', 'credential', 'security alert', 'incident report', 'compliance'],
    approvalRequired: true,
    legacySource: 'security_fraud',
  },

  // Customer Support & RAG
  {
    taskKey: 'api_key_docs_help',
    taskLabel: 'API Key Configuration & Docs Assistance',
    domain: 'Support & RAG',
    ownerAgentKey: 'customer_support_rag',
    supportingAgents: [],
    keywords: ['api key config', 'configure api', 'how do i', 'how to', 'documentation', 'docs', 'sdk', 'integration guide', 'bearer header'],
    approvalRequired: false,
    legacySource: 'customer_support',
  },
  {
    taskKey: 'troubleshooting_429_rag',
    taskLabel: 'Troubleshooting, Rate Limits & Citations',
    domain: 'Support & RAG',
    ownerAgentKey: 'customer_support_rag',
    supportingAgents: [],
    keywords: ['429', 'rate limit', 'troubleshoot', 'error help', 'knowledge base', 'rag', 'citation', 'prompt caching', 'billing policy'],
    approvalRequired: false,
    legacySource: 'customer_support + customer_intelligence (split)',
  },
];

export const AGENT_MIGRATION_TABLE: AgentMigrationRow[] = [
  {
    legacyKey: 'executive_bi',
    legacyName: 'Executive Business Intelligence Agent',
    legacyLocation: 'server/services/multiAgentOrchestrator.ts',
    targetCanonicalKey: 'business_intelligence',
    secondaryTargetKey: 'orchestrator',
    migrationAction: 'split',
    overlapsEliminated: 'Removed cross-agent consolidation responsibility (moved to Central Orchestrator) and separated forward-looking forecasting.',
    uniqueFeaturesPreserved: 'MRR/ARR, gross margin, top customers & models profitability, historical KPI trends.',
    apiCompatibilityNote: 'Legacy key executive_bi resolves to business_intelligence in contracts and remains supported on /invoke & /control.',
  },
  {
    legacyKey: 'billing_financial',
    legacyName: 'Billing & Financial Intelligence Agent',
    legacyLocation: 'server/services/multiAgentOrchestrator.ts',
    targetCanonicalKey: 'business_intelligence',
    secondaryTargetKey: null,
    migrationAction: 'consolidated',
    overlapsEliminated: 'Eliminated duplicate customer margin & overdue receivables analysis shared with Executive BI.',
    uniqueFeaturesPreserved: 'Deterministic usage-to-provider cost reconciliation, overdue invoice & prepaid wallet audit snapshots.',
    apiCompatibilityNote: 'Legacy key billing_financial kept in specialized_agents for FK safety; maps to business_intelligence in Responsibility Matrix.',
  },
  {
    legacyKey: 'demand_capacity',
    legacyName: 'Demand Forecasting & Cloud Capacity Agent',
    legacyLocation: 'server/services/multiAgentOrchestrator.ts',
    targetCanonicalKey: 'ai_infrastructure',
    secondaryTargetKey: 'commercial_optimization',
    migrationAction: 'split',
    overlapsEliminated: 'Separated commercial token demand forecasting from GPU/provider monitoring and isolated host CPU/RAM/storage/network into Hardware Orchestration.',
    uniqueFeaturesPreserved: 'GPU/VRAM & provider health go to AI Infrastructure; CPU/RAM/storage/network go to Hardware Orchestration; 7d/30d/90d forecasts move to Commercial Optimization.',
    apiCompatibilityNote: 'Legacy key demand_capacity maps to ai_infrastructure (no longer runs generateDemandForecast or manages CPU/RAM/storage/network).',
  },
  {
    legacyKey: 'dynamic_pricing',
    legacyName: 'Dynamic Pricing & Revenue Optimization Agent',
    legacyLocation: 'server/services/multiAgentOrchestrator.ts',
    targetCanonicalKey: 'commercial_optimization',
    secondaryTargetKey: null,
    migrationAction: 'retained_refactored',
    overlapsEliminated: 'Centralized all forward-looking economic planning (forecasting + pricing + margin simulation) under one owner.',
    uniqueFeaturesPreserved: 'Wholesale-to-retail rate comparisons, discount/margin simulations, pricing recommendation drafts & CFO approval gate.',
    apiCompatibilityNote: 'Legacy key dynamic_pricing resolves to commercial_optimization; owns Ensemble demand forecasts.',
  },
  {
    legacyKey: 'customer_intelligence',
    legacyName: 'Customer Intelligence & Support Agent',
    legacyLocation: 'server/services/multiAgentOrchestrator.ts',
    targetCanonicalKey: 'customer_intelligence',
    secondaryTargetKey: 'customer_support_rag',
    migrationAction: 'split',
    overlapsEliminated: 'Removed general docs Q&A / RAG troubleshooting overlap so Customer Intelligence focuses exclusively on customer behavior, churn & LTV.',
    uniqueFeaturesPreserved: 'Tenant-isolated profiles, churn risk prediction, CSAT, segmentation, upsell & retention approval proposals.',
    apiCompatibilityNote: 'Same key retained; support/docs tasks route strictly to customer_support_rag.',
  },
  {
    legacyKey: 'security_fraud',
    legacyName: 'Security, Fraud & API Governance Agent',
    legacyLocation: 'server/services/multiAgentOrchestrator.ts',
    targetCanonicalKey: 'security_fraud',
    secondaryTargetKey: null,
    migrationAction: 'retained_refactored',
    overlapsEliminated: 'Removed ordinary support/docs bleed-over and clarified handoffs to AI Infrastructure for latency & BI for financial impact.',
    uniqueFeaturesPreserved: 'Fraud scoring, threat events, masked API key auditing, compliance checks & approval-gated containment.',
    apiCompatibilityNote: 'Same key retained with strict out-of-scope handoffs.',
  },
  {
    legacyKey: 'customer_support',
    legacyName: 'AI Customer Support & RAG Assistant',
    legacyLocation: 'server/routes/api.ts (/agents/support) & agentSecurityLayer.ts',
    targetCanonicalKey: 'customer_support_rag',
    secondaryTargetKey: null,
    migrationAction: 'promoted',
    overlapsEliminated: 'Promoted from ad-hoc route to a full first-class agent with contract, matrix ownership, runtime controls & execution logging.',
    uniqueFeaturesPreserved: 'Visibility-isolated hybrid RAG retrieval, [SRC-n] citations, knowledge-gap detection & support responses.',
    apiCompatibilityNote: 'POST /api/agents/support preserved and now tracked in agent_task_executions.',
  },
  {
    legacyKey: 'commercial_ops',
    legacyName: 'AI Commercial Operations Agent',
    legacyLocation: 'server/routes/api.ts (/agents/commercial-ops) & agentSecurityLayer.ts',
    targetCanonicalKey: 'business_intelligence',
    secondaryTargetKey: 'commercial_optimization',
    migrationAction: 'deprecated_alias',
    overlapsEliminated: 'Eliminated duplicate standalone BI + forecasting agent outside the orchestrator.',
    uniqueFeaturesPreserved: 'POST /api/agents/commercial-ops endpoint remains functional for backwards compatibility.',
    apiCompatibilityNote: 'Policy retained in agent_security_policies; governance routed to canonical 7 agents.',
  },
  {
    legacyKey: 'retention',
    legacyName: 'Churn Prediction & Retention Agent',
    legacyLocation: 'server/services/agentSecurityLayer.ts',
    targetCanonicalKey: 'customer_intelligence',
    secondaryTargetKey: null,
    migrationAction: 'deprecated_alias',
    overlapsEliminated: 'Eliminated duplicate churn policy separate from Customer Intelligence Agent.',
    uniqueFeaturesPreserved: 'Retention draft & approval endpoints continue operating under Customer Intelligence ownership.',
    apiCompatibilityNote: 'Legacy policy kept for historical metering rows.',
  },
  {
    legacyKey: 'fraud_investigation',
    legacyName: 'Cloud Security & Fraud Investigation Agent',
    legacyLocation: 'server/services/agentSecurityLayer.ts',
    targetCanonicalKey: 'security_fraud',
    secondaryTargetKey: null,
    migrationAction: 'deprecated_alias',
    overlapsEliminated: 'Merged into single Security & Fraud Agent owner.',
    uniqueFeaturesPreserved: 'Fraud alert investigation endpoint continues operating with RAG security policies.',
    apiCompatibilityNote: 'Legacy policy kept for historical metering rows.',
  },
  {
    legacyKey: 'gateway_playground',
    legacyName: 'Metered AI Gateway Playground Agent',
    legacyLocation: 'server/services/agentSecurityLayer.ts',
    targetCanonicalKey: 'ai_infrastructure',
    secondaryTargetKey: null,
    migrationAction: 'deprecated_alias',
    overlapsEliminated: 'Aligned model availability, latency, and circuit-breaker telemetry under AI Infrastructure Agent.',
    uniqueFeaturesPreserved: 'Metered playground inference endpoint remains active and tenant-scoped.',
    apiCompatibilityNote: 'Legacy policy kept for historical metering rows.',
  },
];

export function resolveCanonicalAgentKey(key: string): CanonicalAgentKey | null {
  switch (key) {
    case 'orchestrator':
    case 'business_intelligence':
    case 'customer_intelligence':
    case 'commercial_optimization':
    case 'ai_infrastructure':
    case 'hardware_orchestration':
    case 'security_fraud':
    case 'customer_support_rag':
      return key;
    case 'executive_bi':
    case 'billing_financial':
    case 'commercial_ops':
      return 'business_intelligence';
    case 'dynamic_pricing':
      return 'commercial_optimization';
    case 'demand_capacity':
    case 'gateway_playground':
      return 'ai_infrastructure';
    case 'fraud_investigation':
      return 'security_fraud';
    case 'retention':
      return 'customer_intelligence';
    case 'customer_support':
      return 'customer_support_rag';
    default:
      return null;
  }
}

export function canonicalToLegacyExecutionKey(key: CanonicalAgentKey): string {
  switch (key) {
    case 'business_intelligence':
      return 'executive_bi';
    case 'commercial_optimization':
      return 'dynamic_pricing';
    case 'ai_infrastructure':
      return 'demand_capacity';
    case 'hardware_orchestration':
      return 'hardware_orchestration';
    case 'customer_intelligence':
      return 'customer_intelligence';
    case 'security_fraud':
      return 'security_fraud';
    case 'customer_support_rag':
      return 'customer_support_rag';
    case 'orchestrator':
      return 'orchestrator';
  }
}

export function getCanonicalContract(agentKey: string): AgentContract | undefined {
  const canonical = resolveCanonicalAgentKey(agentKey);
  if (!canonical) return undefined;
  return CANONICAL_SEVEN_AGENTS.find((a) => a.agentKey === canonical);
}

export function seedSevenAgentArchitecture(db: Database.Database): void {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_contracts'")
    .get();
  if (!hasTable) return;

  const upsertContract = db.prepare(
    `INSERT OR REPLACE INTO agent_contracts (
      agent_key, name, short_name, department, is_orchestrator,
      primary_responsibility, exclusive_ownership, description,
      allowed_tasks_json, restricted_tasks_json, required_inputs_json,
      tools_json, permissions_json, expected_output_json,
      handoff_conditions_json, replaces_legacy_keys_json,
      required_scope, sort_order, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  );

  for (const a of CANONICAL_SEVEN_AGENTS) {
    upsertContract.run(
      a.agentKey,
      a.name,
      a.shortName,
      a.department,
      a.isOrchestrator ? 1 : 0,
      a.primaryResponsibility,
      a.exclusiveOwnership,
      a.description,
      JSON.stringify(a.allowedTasks),
      JSON.stringify(a.restrictedTasks),
      JSON.stringify(a.requiredInputs),
      JSON.stringify(a.tools),
      JSON.stringify(a.permissions),
      JSON.stringify(a.expectedOutput),
      JSON.stringify(a.handoffConditions),
      JSON.stringify(a.replacesLegacyKeys),
      a.requiredScope,
      a.sortOrder
    );
  }

  const upsertMatrix = db.prepare(
    `INSERT OR REPLACE INTO agent_responsibility_matrix (
      task_key, task_label, domain, owner_agent_key, supporting_agents_json,
      keywords_json, approval_required, legacy_source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  );

  for (const row of RESPONSIBILITY_MATRIX) {
    upsertMatrix.run(
      row.taskKey,
      row.taskLabel,
      row.domain,
      row.ownerAgentKey,
      JSON.stringify(row.supportingAgents),
      JSON.stringify(row.keywords),
      row.approvalRequired ? 1 : 0,
      row.legacySource
    );
  }

  const upsertMigration = db.prepare(
    `INSERT OR REPLACE INTO agent_migration_map (
      legacy_key, legacy_name, legacy_location, target_canonical_key,
      secondary_target_key, migration_action, overlaps_eliminated,
      unique_features_preserved, api_compatibility_note, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  );

  for (const m of AGENT_MIGRATION_TABLE) {
    upsertMigration.run(
      m.legacyKey,
      m.legacyName,
      m.legacyLocation,
      m.targetCanonicalKey,
      m.secondaryTargetKey,
      m.migrationAction,
      m.overlapsEliminated,
      m.uniqueFeaturesPreserved,
      m.apiCompatibilityNote
    );
  }

  // Ensure runtime controls exist for all 7 canonical agents
  const hasControls = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_runtime_controls'")
    .get();
  if (hasControls) {
    const insertCtrl = db.prepare(
      `INSERT OR IGNORE INTO agent_runtime_controls (agent_key, status, require_approval, allow_external_rag, max_tokens_per_run, notes, updated_by)
       VALUES (?, 'active', 1, 1, 2048, 'Canonical 8-assistant default control', 'system')`
    );
    for (const a of CANONICAL_SEVEN_AGENTS) {
      insertCtrl.run(a.agentKey);
    }
  }
}

export interface TaskClassificationResult {
  taskKey: string;
  taskLabel: string;
  domain: string;
  primaryAgent: CanonicalAgentKey;
  primaryAgentName: string;
  supportingAgents: Array<{
    agentKey: CanonicalAgentKey;
    agentName: string;
    specificQuestion: string;
  }>;
  approvalRequired: boolean;
  matchedReason: string;
}

/**
 * Rule 1, Rule 4, Rule 5:
 * Classifies a request to EXACTLY ONE primary owner and ONLY relevant supporting agents
 * with targeted non-overlapping sub-questions. Never broadcasts blindly to every agent.
 */
export function classifyTaskOwnership(
  taskPrompt: string,
  authScope: 'internal' | 'customer' = 'internal'
): TaskClassificationResult {
  const lower = String(taskPrompt || '').toLowerCase();

  // Customer-scoped requests can only engage Customer Support & RAG (docs) or own-tenant Customer Intelligence
  if (authScope === 'customer') {
    const isDocs = /(api key|config|doc|guide|429|rate limit|error|troubleshoot|caching|policy|how do|how to|sdk|rag)/.test(lower);
    const primary: CanonicalAgentKey = isDocs ? 'customer_support_rag' : 'customer_intelligence';
    const contract = getCanonicalContract(primary)!;
    return {
      taskKey: isDocs ? 'api_key_docs_help' : 'customer_segmentation',
      taskLabel: isDocs ? 'API Key Configuration & Docs Assistance' : 'Customer Account & Behavior Summary',
      domain: contract.department,
      primaryAgent: primary,
      primaryAgentName: contract.name,
      supportingAgents: [],
      approvalRequired: false,
      matchedReason: `Tenant-scoped customer request routed exclusively to ${contract.name}.`,
    };
  }

  // Explicitly detect canonical multi-agent collaboration scenarios from Section 9
  if (/(revenue.*(declin|drop|down|fall)|sales.*(drop|declin))/.test(lower)) {
    return {
      taskKey: 'revenue_decline_analysis',
      taskLabel: 'Revenue Decline & Trend Analysis',
      domain: 'Business Reporting',
      primaryAgent: 'business_intelligence',
      primaryAgentName: 'Business Intelligence Agent',
      supportingAgents: [
        {
          agentKey: 'customer_intelligence',
          agentName: 'Customer Intelligence Agent',
          specificQuestion: 'Identify whether customer churn or usage contraction contributes to the decline (no company-wide financial reporting).',
        },
        {
          agentKey: 'commercial_optimization',
          agentName: 'Commercial Optimization Agent',
          specificQuestion: 'Propose pricing, demand, or margin optimization improvements (do not repeat historical BI analysis).',
        },
      ],
      approvalRequired: false,
      matchedReason: 'Example A workflow: BI owns trend analysis, Customer Intel checks churn contribution, Commercial Opt proposes improvements.',
    };
  }

  if (/(token.*(sudden|spike|burst|surge|abnormal)|sudden.*token|consumption.*spike)/.test(lower)) {
    const wantsFinancial = /(financial|cost impact|revenue impact|bill|etb|margin)/.test(lower);
    const support: TaskClassificationResult['supportingAgents'] = [
      {
        agentKey: 'ai_infrastructure',
        agentName: 'AI Infrastructure Agent',
        specificQuestion: 'Check GPU, CPU, and provider utilization headroom for the consumption spike only.',
      },
    ];
    if (wantsFinancial) {
      support.push({
        agentKey: 'business_intelligence',
        agentName: 'Business Intelligence Agent',
        specificQuestion: 'Assess historical cost & revenue financial impact of the token spike only.',
      });
    }
    return {
      taskKey: 'token_spike_investigation',
      taskLabel: 'Sudden Token Consumption Spike Investigation',
      domain: 'Security & Fraud',
      primaryAgent: 'security_fraud',
      primaryAgentName: 'Security & Fraud Agent',
      supportingAgents: support,
      approvalRequired: true,
      matchedReason: 'Example B workflow: Security & Fraud leads anomaly investigation; AI Infra checks utilization; BI joins only when financial impact is requested.',
    };
  }

  if (/(slow|latency|timeout|degraded|response time)/.test(lower)) {
    const suspectTraffic = /(suspicious|attack|abuse|ddos|scrap|fraud|bot|unusual traffic)/.test(lower);
    return {
      taskKey: 'api_latency_diagnostics',
      taskLabel: 'AI API Slowness & Latency Diagnostics',
      domain: 'AI Infrastructure',
      primaryAgent: 'ai_infrastructure',
      primaryAgentName: 'AI Infrastructure Agent',
      supportingAgents: suspectTraffic
        ? [
            {
              agentKey: 'security_fraud',
              agentName: 'Security & Fraud Agent',
              specificQuestion: 'Investigate suspicious traffic or API abuse only; do not repeat GPU/latency checks.',
            },
          ]
        : [],
      approvalRequired: false,
      matchedReason: suspectTraffic
        ? 'Example C workflow: AI Infra diagnoses latency & provider health; Security & Fraud checks suspected abusive traffic.'
        : 'Example C workflow: AI Infra exclusively diagnoses provider health, GPU utilization, and latency.',
    };
  }

  if (/(api key.*(config|setup|header|use)|configure.*api key|how (do i|to)|documentation|prompt caching|429|rate limit|troubleshoot)/.test(lower) && !/(fraud|stolen|abuse|revok)/.test(lower)) {
    return {
      taskKey: 'api_key_docs_help',
      taskLabel: 'API Key Configuration & Docs Assistance',
      domain: 'Support & RAG',
      primaryAgent: 'customer_support_rag',
      primaryAgentName: 'Customer Support & RAG Agent',
      supportingAgents: [],
      approvalRequired: false,
      matchedReason: 'Example D workflow: Customer Support & RAG exclusively retrieves authorized documentation with citations.',
    };
  }

  // Score all Responsibility Matrix tasks
  let bestEntry: ResponsibilityMatrixEntry | null = null;
  let bestScore = 0;
  const secondaryMatches: Array<{ entry: ResponsibilityMatrixEntry; score: number }> = [];

  for (const entry of RESPONSIBILITY_MATRIX) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (lower.includes(kw)) {
        score += kw.includes(' ') ? 3 : 2;
      }
    }
    if (score > 0) {
      secondaryMatches.push({ entry, score });
      if (score > bestScore) {
        bestScore = score;
        bestEntry = entry;
      }
    }
  }

  // Broad secondary keyword fallback (still assigns 1 primary owner, never all 6)
  if (!bestEntry) {
    const fallbackChecks: Array<{ key: CanonicalAgentKey; taskKey: string; re: RegExp }> = [
      { key: 'security_fraud', taskKey: 'fraud_api_abuse', re: /(security|fraud|abuse|threat|attack|key leak|alert|suspicious|audit|isolation)/ },
      { key: 'hardware_orchestration', taskKey: 'cpu_ram_diagnostics', re: /(cpu|ram|swap|oom|disk|inode|storage|volume|mount|packet loss|dns|network|bandwidth|iops)/ },
      { key: 'ai_infrastructure', taskKey: 'gpu_resource_monitoring', re: /(gpu|vram|h100|h200|provider|model hosting|health|infra|outage)/ },
      { key: 'commercial_optimization', taskKey: 'dynamic_pricing', re: /(forecast|price|pricing|discount|optimi|tariff|scenario|bundle|wholesale)/ },
      { key: 'customer_intelligence', taskKey: 'churn_prediction', re: /(customer|churn|retention|segment|csat|ltv|clv|upsell|cohort)/ },
      { key: 'customer_support_rag', taskKey: 'troubleshooting_429_rag', re: /(doc|guide|help|support|question|error|rag|citation|policy|setup)/ },
      { key: 'business_intelligence', taskKey: 'mrr_arr_reporting', re: /(revenue|mrr|arr|margin|profit|kpi|billing|invoice|overdue|reconcil|financial|report|quarter|executive)/ },
    ];
    for (const fc of fallbackChecks) {
      if (fc.re.test(lower)) {
        bestEntry = RESPONSIBILITY_MATRIX.find((r) => r.taskKey === fc.taskKey) || null;
        break;
      }
    }
  }

  if (!bestEntry) {
    // Default safely to Business Intelligence for ambiguous executive status questions
    bestEntry = RESPONSIBILITY_MATRIX.find((r) => r.taskKey === 'mrr_arr_reporting')!;
  }

  const primaryContract = getCanonicalContract(bestEntry.ownerAgentKey)!;
  const supportSet = new Set<CanonicalAgentKey>();

  // Only include distinct secondary domains explicitly mentioned in the prompt (cap at 2 supporting agents)
  for (const m of secondaryMatches.sort((a, b) => b.score - a.score)) {
    if (m.entry.ownerAgentKey !== bestEntry.ownerAgentKey && supportSet.size < 2) {
      supportSet.add(m.entry.ownerAgentKey);
    }
  }

  const supportingAgents = Array.from(supportSet).map((agentKey) => {
    const c = getCanonicalContract(agentKey)!;
    return {
      agentKey,
      agentName: c.name,
      specificQuestion: `Provide concise supporting input ONLY within your exclusive domain (${c.shortName}: ${c.primaryResponsibility}). Do not repeat ${primaryContract.shortName}'s analysis.`,
    };
  });

  return {
    taskKey: bestEntry.taskKey,
    taskLabel: bestEntry.taskLabel,
    domain: bestEntry.domain,
    primaryAgent: bestEntry.ownerAgentKey,
    primaryAgentName: primaryContract.name,
    supportingAgents,
    approvalRequired: bestEntry.approvalRequired,
    matchedReason: `Assigned exclusively to ${primaryContract.name} via Responsibility Matrix (${bestEntry.taskLabel})${
      supportingAgents.length > 0 ? ` with targeted support from ${supportingAgents.map((s) => s.agentName).join(', ')}.` : '.'
    }`,
  };
}

export interface HandoffCheckResult {
  outOfScope: boolean;
  requestedDomain?: string;
  ownerAgentKey?: CanonicalAgentKey;
  ownerAgentName?: string;
  reason?: string;
}

/**
 * Rule 2 & Rule 9:
 * If a specialist agent directly receives a request belonging exclusively to another agent,
 * it returns a structured handoff back to the Central Orchestrator instead of duplicating work.
 */
export function detectOutOfScopeHandoff(
  targetAgentKey: string,
  taskPrompt: string
): HandoffCheckResult {
  const canonical = resolveCanonicalAgentKey(targetAgentKey);
  if (!canonical || canonical === 'orchestrator') return { outOfScope: false };

  const lower = String(taskPrompt || '').toLowerCase();
  const matches: Array<{ owner: CanonicalAgentKey; domain: string; re: RegExp }> = [
    {
      owner: 'customer_support_rag',
      domain: 'Documentation & Knowledge Retrieval',
      re: /(how do i configure api key|api key configuration doc|429 troubleshooting guide|documentation assistance|what does the knowledge base say|cite.*docs)/,
    },
    {
      owner: 'security_fraud',
      domain: 'Security & Fraud Investigation',
      re: /(investigate.*fraud|api abuse detection|revoke.*api key|prompt injection|tenant isolation violation|unusual ip.*threat|suspicious billing anomaly)/,
    },
    {
      owner: 'customer_intelligence',
      domain: 'Customer Churn & Segmentation',
      re: /(predict.*customer churn|churn risk score|customer segmentation|customer lifetime value|upsell opportunit)/,
    },
    {
      owner: 'commercial_optimization',
      domain: 'Demand Forecasting & Dynamic Pricing',
      re: /(forecast.*future.*demand|30-day token demand forecast|90-day.*forecast|recommend.*dynamic pric|change subscription price|margin simulation)/,
    },
    {
      owner: 'hardware_orchestration',
      domain: 'CPU, RAM, Storage & Network Hardware',
      re: /(cpu thrott|ram swap|memory leak|oom event|inode|mount failure|disk failure|packet loss|dns probe|expand volume|storage latency)/,
    },
    {
      owner: 'ai_infrastructure',
      domain: 'GPU Infrastructure & Provider Health',
      re: /(gpu memory utilization|model hosting health|provider availability outage|check gpu cluster)/,
    },
    {
      owner: 'business_intelligence',
      domain: 'Historical Business & Financial Reporting',
      re: /(official mrr.*arr report|historical gross margin dashboard|company revenue report|provider cost report)/,
    },
  ];

  // If the prompt strongly contains the target agent's own primary keywords, allow execution
  const ownPatterns: Record<CanonicalAgentKey, RegExp> = {
    orchestrator: /.*/,
    business_intelligence: /(mrr|arr|revenue|gross margin|kpi|reconcil|overdue|invoice|provider cost|billing)/,
    customer_intelligence: /(churn|segment|csat|ltv|clv|upsell|retention|customer health|cohort)/,
    commercial_optimization: /(forecast|price|pricing|discount|margin sim|elasticity|scenario|optimiz|tariff)/,
    ai_infrastructure: /(gpu|vram|h100|h200|latency|provider health|model hosting|cluster|slow)/,
    hardware_orchestration: /(cpu|ram|swap|oom|storage|disk|volume|inode|iops|mount|network|packet loss|dns|bandwidth|link)/,
    security_fraud: /(fraud|abuse|threat|spike|ip|auth|isolation|security|injection|credential)/,
    customer_support_rag: /(doc|guide|how do|how to|429|rate limit|troubleshoot|caching|api key|rag|citation|policy)/,
  };

  for (const m of matches) {
    if (m.owner !== canonical && m.re.test(lower) && !ownPatterns[canonical].test(lower)) {
      const ownerContract = getCanonicalContract(m.owner)!;
      const targetContract = getCanonicalContract(canonical)!;
      return {
        outOfScope: true,
        requestedDomain: m.domain,
        ownerAgentKey: m.owner,
        ownerAgentName: ownerContract.name,
        reason: `${targetContract.name} does not own '${m.domain}'. Returning structured handoff to Central Orchestrator for routing to ${ownerContract.name}.`,
      };
    }
  }

  return { outOfScope: false };
}

/**
 * Rule 8: Deterministic idempotency key preventing duplicate execution of identical tasks.
 */
export function computeTaskIdempotencyKey(params: {
  explicitKey?: string;
  userId: string;
  customerId?: string | null;
  agentKey: string;
  prompt: string;
  routingStrategy?: string;
}): string {
  if (params.explicitKey && params.explicitKey.trim().length > 0) {
    return sha256Hex(`explicit:${params.userId}:${params.agentKey}:${params.explicitKey.trim()}`).slice(0, 32);
  }
  const normalizedPrompt = String(params.prompt || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return sha256Hex(
    `auto:${params.userId}:${params.customerId || 'internal'}:${params.agentKey}:${params.routingStrategy || 'direct'}:${normalizedPrompt}`
  ).slice(0, 32);
}

export interface DuplicateExecutionCheck {
  isDuplicate: boolean;
  existing?: any;
}

export function findRecentDuplicateExecution(
  db: Database.Database,
  idempotencyKey: string,
  windowMinutes = 10
): DuplicateExecutionCheck {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_task_executions'")
    .get();
  if (!hasTable) return { isDuplicate: false };

  const row = db
    .prepare(
      `SELECT * FROM agent_task_executions
       WHERE idempotency_key = ?
         AND status = 'completed'
         AND created_at >= datetime('now', ?)
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(idempotencyKey, `-${Math.max(1, windowMinutes)} minutes`) as any;

  if (row) return { isDuplicate: true, existing: row };
  return { isDuplicate: false };
}

export function findRecentExecutionByTaskOrId(
  db: Database.Database,
  params: { taskId?: string; executionId?: string; canonicalAgentKey?: CanonicalAgentKey }
): DuplicateExecutionCheck {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_task_executions'")
    .get();
  if (!hasTable) return { isDuplicate: false };

  if (params.executionId && params.executionId.trim()) {
    const row = db
      .prepare(
        `SELECT * FROM agent_task_executions
         WHERE execution_id = ?
           AND status IN ('completed', 'blocked', 'handoff_returned')
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(params.executionId.trim()) as any;
    if (row) return { isDuplicate: true, existing: row };
  }

  if (params.taskId && params.taskId.trim()) {
    const row = params.canonicalAgentKey
      ? (db
          .prepare(
            `SELECT * FROM agent_task_executions
             WHERE task_id = ? AND canonical_agent_key = ?
               AND status IN ('completed', 'blocked', 'handoff_returned')
             ORDER BY created_at DESC LIMIT 1`
          )
          .get(params.taskId.trim(), params.canonicalAgentKey) as any)
      : (db
          .prepare(
            `SELECT * FROM agent_task_executions
             WHERE task_id = ?
               AND status IN ('completed', 'blocked', 'handoff_returned')
             ORDER BY created_at DESC LIMIT 1`
          )
          .get(params.taskId.trim()) as any);
    if (row) return { isDuplicate: true, existing: row };
  }

  return { isDuplicate: false };
}

export function logAgentTaskExecution(
  db: Database.Database,
  entry: {
    executionId?: string;
    taskId: string;
    orchestratorRunId?: string | null;
    idempotencyKey: string;
    agentKey: string;
    canonicalAgentKey: CanonicalAgentKey;
    roleInTask: 'primary' | 'supporting' | 'orchestrator';
    taskKey?: string | null;
    promptPreview: string;
    userId: string;
    customerId?: string | null;
    status: 'completed' | 'skipped_duplicate' | 'handoff_returned' | 'failed' | 'blocked';
    handoffTargetAgent?: string | null;
    handoffReason?: string | null;
    duplicateOfExecutionId?: string | null;
    retryCount?: number;
    queryCacheHits?: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    latencyMs?: number;
    summary?: string;
  }
): string {
  const executionId = entry.executionId || createId('exec');
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_task_executions'")
    .get();
  if (!hasTable) return executionId;

  db.prepare(
    `INSERT INTO agent_task_executions (
      execution_id, task_id, orchestrator_run_id, idempotency_key,
      agent_key, canonical_agent_key, role_in_task, task_key,
      prompt_preview, user_id, customer_id, status,
      handoff_target_agent, handoff_reason, duplicate_of_execution_id,
      retry_count, query_cache_hits, input_tokens, output_tokens,
      total_tokens, latency_ms, summary
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    executionId,
    entry.taskId,
    entry.orchestratorRunId ?? null,
    entry.idempotencyKey,
    entry.agentKey,
    entry.canonicalAgentKey,
    entry.roleInTask,
    entry.taskKey ?? null,
    entry.promptPreview.slice(0, 240),
    entry.userId,
    entry.customerId ?? null,
    entry.status,
    entry.handoffTargetAgent ?? null,
    entry.handoffReason ?? null,
    entry.duplicateOfExecutionId ?? null,
    entry.retryCount ?? 0,
    entry.queryCacheHits ?? 0,
    entry.inputTokens ?? 0,
    entry.outputTokens ?? 0,
    entry.totalTokens ?? 0,
    entry.latencyMs ?? 0,
    String(entry.summary || '').slice(0, 400)
  );
  return executionId;
}

/**
 * Rule 3 & Rule 7: Request-scoped memoized read-only Data Bus so multiple agents
 * in one workflow share loaded snapshots instead of repeating SQL queries or RAG lookups.
 */
export class SharedDataBus {
  private cache = new Map<string, unknown>();
  public cacheHits = 0;

  getOrLoad<T>(key: string, loader: () => T): T {
    if (this.cache.has(key)) {
      this.cacheHits += 1;
      return this.cache.get(key) as T;
    }
    const val = loader();
    this.cache.set(key, val);
    return val;
  }

  getCacheKeys(): string[] {
    return Array.from(this.cache.keys());
  }
}
