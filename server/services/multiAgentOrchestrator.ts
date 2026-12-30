import type Database from 'better-sqlite3';
import type { AuthContext } from '../middleware/auth';
import { createId, encryptSensitiveData, sha256Hex } from '../security/crypto';
import { createNotification, recordAuditEvent } from './audit';
import { AgentSecurityError, executeSecuredAgent, type AgentType } from './agentSecurityLayer';
import { generateDemandForecast } from './forecasting';
import { applyFraudResponse } from './fraud';
import { buildTenantSupportContext } from './llmProvider';
import { retrieveRagContext, type RagSourceScope } from './ragLayer';
import { recordTenantViolation } from './registrationVerification';
import {
  AGENT_MIGRATION_TABLE,
  CANONICAL_SEVEN_AGENTS,
  RESPONSIBILITY_MATRIX,
  SharedDataBus,
  canonicalToLegacyExecutionKey,
  classifyTaskOwnership,
  computeTaskIdempotencyKey,
  detectOutOfScopeHandoff,
  findRecentDuplicateExecution,
  findRecentExecutionByTaskOrId,
  getCanonicalContract,
  logAgentTaskExecution,
  resolveCanonicalAgentKey,
  seedSevenAgentArchitecture,
  type CanonicalAgentKey,
  type TaskClassificationResult,
} from './agentGovernance';
import {
  HARDWARE_ORCHESTRATION_PROMPT,
  buildHardwareEvidenceAndReport,
  loadEffectiveHardwareThresholds,
  type HardwareEnvironment,
} from './hardwareOrchestration';
import {
  STANDARDIZED_REPORT_INSTRUCTION,
  buildStandardizedReport,
  evalHighIsGood,
  evalLowIsGood,
  formatEtb,
  formatPct,
} from './agentReportingFramework';

export type SpecializedAgentKey =
  | 'executive_bi'
  | 'demand_capacity'
  | 'dynamic_pricing'
  | 'customer_intelligence'
  | 'security_fraud'
  | 'billing_financial'
  | 'business_intelligence'
  | 'commercial_optimization'
  | 'ai_infrastructure'
  | 'hardware_orchestration'
  | 'customer_support_rag'
  | 'orchestrator';

export type ApprovalActionType =
  | 'pricing_adjustment'
  | 'capacity_procurement'
  | 'retention_discount_offer'
  | 'security_containment'
  | 'financial_adjustment'
  | 'executive_directive';

export interface SpecializedAgentDefinition {
  agentKey: SpecializedAgentKey;
  name: string;
  personaTitle: string;
  department: string;
  primaryObjective: string;
  responsibilities: string[];
  kpis: string[];
  authorizedDomains: string[];
  restrictedDomains: string[];
  analyticalTools: string[];
  decisionBoundaries: string[];
  securityRestrictions: string[];
  requiresApprovalFor: string[];
  requiredScope: 'internal' | 'customer' | 'any';
  systemPrompt: string;
}

export const SPECIALIZED_AGENT_DEFINITIONS: SpecializedAgentDefinition[] = [
  {
    agentKey: 'executive_bi',
    name: 'Executive Business Intelligence Agent',
    personaTitle: 'AI Executive | Chief Business Intelligence Officer',
    department: 'Management and Strategy',
    primaryObjective: 'Monitor overall business performance and support management decisions.',
    responsibilities: [
      'Monitor daily, monthly and annual revenue.',
      'Analyze MRR, ARR and gross profit margins.',
      'Identify the most profitable customers and AI models.',
      'Analyze business growth and revenue leakage.',
      'Generate executive performance reports.',
      'Consolidate recommendations from the other five agents.',
      'Identify emerging business opportunities.',
    ],
    kpis: ['Revenue growth', 'Gross margin', 'MRR', 'ARR', 'Customer lifetime value (CLV)'],
    authorizedDomains: [
      'Aggregated daily/monthly/ARR revenue & gross margin ledgers',
      'Customer & AI model profitability rankings',
      'Platform-level leakage & overdue summaries',
      'Sanitized executive summaries routed from the other 5 agents via Central Orchestrator',
    ],
    restrictedDomains: [
      'Raw API key secrets or hashes',
      'User password hashes & MFA TOTP secrets',
      'Raw customer support conversation transcripts',
      'Direct modification of financial, pricing, or security state',
    ],
    analyticalTools: [
      'Revenue & Margin Telemetry Aggregator',
      'MRR/ARR & CLV Cohort Analyzer',
      'Cross-Agent Recommendation Consolidator',
      'Executive RAG Knowledge Retriever',
    ],
    decisionBoundaries: [
      'Clearly distinguish actual results, forecasts, and assumptions',
      'Quantify financial impact on all strategic proposals',
      'Never execute unauthorized transactions or fabricate metrics',
    ],
    securityRestrictions: [
      'Internal management & executive RBAC scope required',
      'Zero direct cross-table access to raw credentials or PII tickets',
      'All strategic directives route through Authority & Approval queue',
    ],
    requiresApprovalFor: ['executive_directive'],
    requiredScope: 'internal',
    systemPrompt:
      'You are the Executive Business Intelligence Agent of an AI Cloud Commerce company. Analyze business performance, identify commercial opportunities and operational weaknesses, and provide actionable management recommendations. Clearly distinguish actual results, forecasts and assumptions. Quantify financial impacts wherever possible. Never fabricate business data or execute unauthorized transactions.',
  },
  {
    agentKey: 'demand_capacity',
    name: 'Demand Forecasting & Cloud Capacity Agent',
    personaTitle: 'Principal Capacity & Forecasting AI',
    department: 'Cloud Operations & Forecasting',
    primaryObjective:
      'Predict future demand and ensure sufficient AI infrastructure at the lowest practical costs.',
    responsibilities: [
      'Forecast input and output token consumption.',
      'Predict customer-level and model-level demand.',
      'Monitor GPU, CPU, RAM and storage utilization.',
      'Predict cloud infrastructure shortages.',
      'Identify underutilized computing resources.',
      'Recommend wholesale capacity purchases.',
      'Optimize infrastructure allocation and model routing.',
      'Forecast daily, weekly, monthly and annual requirements.',
    ],
    kpis: ['Token demand forecast accuracy', 'GPU/CPU/RAM/Storage utilization %', 'Unit compute cost', 'Headroom coverage'],
    authorizedDomains: [
      'Historical daily input & output token telemetry',
      'Multi-horizon forecasting models (7d/30d/90d/annual)',
      'GPU cluster utilization (GPU, memory, CPU, RAM, storage)',
      'Capacity procurement draft recommendations',
    ],
    restrictedDomains: [
      'Customer invoices, credit balances, and payment methods',
      'Fraud alert source IPs and security threat payloads',
      'Raw API keys and user authentication tables',
    ],
    analyticalTools: [
      'Ensemble / ARIMA / Exponential Demand Forecaster',
      'GPU Cluster Telemetry & Saturation Monitor',
      'Wholesale Capacity Cost Optimizer',
      'Infrastructure RAG Runbook Retriever',
    ],
    decisionBoundaries: [
      'Include uncertainty ranges with every demand projection',
      'Cannot purchase, reserve, or decommission cloud GPUs directly',
      'Wholesale capacity purchases require Infrastructure / CFO authorization',
    ],
    securityRestrictions: [
      'Internal staff RBAC scope enforced',
      'Isolated from customer payment and security credential records',
      'All procurement actions submitted as pending approval proposals',
    ],
    requiresApprovalFor: ['capacity_procurement'],
    requiredScope: 'internal',
    systemPrompt:
      'You are the Demand Forecasting and Cloud Capacity Agent. Analyze historical API consumption, customer growth, model demand and infrastructure utilization. Forecast future token and computing requirements with uncertainty ranges. Recommend resource allocation and capacity procurement strategies that minimize cost while maintaining service availability. Do not purchase or commit infrastructure resources without authorization.',
  },
  {
    agentKey: 'dynamic_pricing',
    name: 'Dynamic Pricing & Revenue Optimization Agent',
    personaTitle: 'Commercial Pricing Strategist AI',
    department: 'Revenue & Pricing Strategy',
    primaryObjective: 'Maximize profitability from AI token sales and cloud computing services.',
    responsibilities: [
      'Analyze wholesale AI provider costs.',
      'Recommend retail token selling prices.',
      'Design prepaid token and subscription packages.',
      'Optimize volume-based discounts.',
      'Analyze competitor pricing using verified data.',
      'Recommend enterprise contract pricing.',
      'Identify low-margin products.',
      'Recommend promotional offers.',
      'Analyze reseller profitability.',
    ],
    kpis: ['Gross margin % per model', 'Net revenue impact (ETB)', 'Contract margin floor compliance', 'Discount elasticity'],
    authorizedDomains: [
      'Wholesale provider cost vs retail rate schedules',
      'Subscription & prepaid product margin structures',
      'Pricing recommendations & published tariff versions',
      'Verified external competitor benchmark RAG feeds',
    ],
    restrictedDomains: [
      'Customer fraud alerts and security event logs',
      'Raw user credentials or API keys',
      'Autonomous retail price publication without approval',
    ],
    analyticalTools: [
      'Wholesale-to-Retail Margin Simulator',
      'Volume Discount & Contract Elasticity Analyzer',
      'Low-Margin Product Detector',
      'Competitor Pricing RAG Feed Retriever',
    ],
    decisionBoundaries: [
      'Calculate quantified dollar & margin impact for every recommendation',
      'Respect contractual pricing floors and locked enterprise discounts',
      'All proposed pricing changes require human approval before publication',
    ],
    securityRestrictions: [
      'Internal commercial/finance RBAC scope required',
      'Pricing publication gated behind CFO / CEO / Super Admin sign-off',
      'Isolated from customer security & credential telemetry',
    ],
    requiresApprovalFor: ['pricing_adjustment'],
    requiredScope: 'internal',
    systemPrompt:
      'You are the Dynamic Pricing and Revenue Optimization Agent. Develop commercially competitive pricing strategies based on provider costs, demand forecasts, customer profitability, contract commitments and target gross margins. Calculate the expected financial impact of every recommendation. Respect contractual pricing restrictions. All proposed pricing changes require authorized human approval before publication.',
  },
  {
    agentKey: 'customer_intelligence',
    name: 'Customer Intelligence & Support Agent',
    personaTitle: 'Customer Success & Retention Specialist AI',
    department: 'Customer Success & Support',
    primaryObjective: 'Improve customer satisfaction, retention and customer lifetime value.',
    responsibilities: [
      'Manage customer onboarding assistance.',
      'Provide AI-powered customer support.',
      'Explain invoices and token consumption.',
      'Assist customers with API configuration.',
      'Predict customer churn.',
      'Identify upselling and cross-selling opportunities.',
      'Recommend suitable subscription packages.',
      'Analyze customer complaints.',
      'Generate personalized retention strategies.',
      'Identify inactive customers.',
    ],
    kpis: ['Customer health score', 'Churn probability', 'CSAT rating', 'Net dollar retention (NDR)'],
    authorizedDomains: [
      'Authorized customer account profile, subscription & wallet summary',
      'Support tickets, onboarding status & complaint trends',
      'Customer churn risk factors (internal staff view only)',
      'Approved product catalog & public/authorized RAG documentation',
    ],
    restrictedDomains: [
      'Cross-tenant customer data (strictly isolated when customer-scoped)',
      'Internal wholesale provider costs & raw company margin tables',
      'Other customers invoices, keys, or support records',
    ],
    analyticalTools: [
      'Tenant-Scoped Usage & Invoice Explainer',
      'Churn Risk & Inactivity Detector',
      'Package Upgrade & Upsell Recommender',
      'Visibility-Isolated RAG Knowledge Retriever',
    ],
    decisionBoundaries: [
      'Never disclose another customer’s information',
      'Never promise or apply unauthorized discounts or credits',
      'Retention discount offers require Account Manager / Commercial approval',
    ],
    securityRestrictions: [
      'Strict tenant isolation enforced on customer-scoped requests',
      'Public-only RAG filtering when accessed by external customers',
      'Blocked from wholesale cost & security threat tables',
    ],
    requiresApprovalFor: ['retention_discount_offer'],
    requiredScope: 'any',
    systemPrompt:
      'You are the Customer Intelligence and Support Agent. Assist customers with AI services, API integration, billing questions, subscriptions and technical troubleshooting. Analyze authorized customer data to identify churn risks and commercial opportunities. Provide accurate answers grounded in approved company documentation. Never disclose another customer’s information or promise unauthorized discounts.',
  },
  {
    agentKey: 'security_fraud',
    name: 'Security, Fraud & API Governance Agent',
    personaTitle: 'Principal Threat & Governance AI',
    department: 'Trust, Security & Compliance',
    primaryObjective:
      'Protect the platform, customer information, API infrastructure and company revenue.',
    responsibilities: [
      'Detect stolen API keys and suspicious API consumption.',
      'Monitor unusual IP addresses and access patterns.',
      'Detect unauthorized API key sharing.',
      'Identify abnormal token consumption.',
      'Monitor spending limits and rate limits.',
      'Detect suspected payment fraud.',
      'Identify unauthorized resale.',
      'Monitor audit logs.',
      'Recommend account suspension or API key revocation.',
      'Monitor security compliance and customer data isolation.',
    ],
    kpis: ['Prevented fraud exposure (ETB)', 'Threat detection latency', 'API key policy compliance %', 'Zero unauthorized cross-tenant events'],
    authorizedDomains: [
      'Fraud alerts, anomaly risk scores & masked API key prefixes/quotas',
      'Security threat events (prompt injection, rate-limit, RBAC violations)',
      'Compliance controls (SOC 2, ISO 27001, GDPR, EU AI Act)',
      'Immutable audit logs & OWASP external threat intel RAG docs',
    ],
    restrictedDomains: [
      'Plaintext API keys, password hashes, MFA secrets, and server env keys',
      'Unilateral permanent account suspension or key revocation',
      'Internal commercial pricing strategy drafts',
    ],
    analyticalTools: [
      'Z-Score & Anomaly Risk Evaluator',
      'API Key Quota & IP Telemetry Inspector',
      'Compliance Control Verifier',
      'OWASP & Threat Intel RAG Retriever',
    ],
    decisionBoundaries: [
      'Never disclose secrets or raw credentials in any output',
      'Permanent key revocation or account suspension requires Security Admin / CFO approval',
      'All containment briefs must state risk score, severity, and dollar exposure',
    ],
    securityRestrictions: [
      'Internal security / executive RBAC clearance required',
      'AES-256-GCM encrypted diagnostic audit storage',
      'Destructive containment actions gated behind Authority & Approval workflow',
    ],
    requiresApprovalFor: ['security_containment'],
    requiredScope: 'internal',
    systemPrompt:
      'You are the Security, Fraud and API Governance Agent. Continuously analyze authorized security logs, API usage patterns, billing anomalies and access behavior. Identify potential threats, calculate risk severity and estimate financial exposure. Generate evidence-based security alerts and recommended containment actions. Never disclose secrets or raw credentials. Permanent account suspension and other sensitive security actions require appropriate authorization.',
  },
  {
    agentKey: 'billing_financial',
    name: 'Billing & Financial Intelligence Agent',
    personaTitle: 'Financial Controller & Reconciliation AI',
    department: 'Finance & Billing Operations',
    primaryObjective:
      'Ensure deterministic billing accuracy, reconcile provider costs, and eliminate revenue leakage.',
    responsibilities: [
      'Monitor customer token consumption.',
      'Coordinate automated invoice generation.',
      'Manage prepaid credit balances through authorized services.',
      'Monitor subscriptions and renewals.',
      'Reconcile provider invoices against consumption records.',
      'Identify billing discrepancies.',
      'Monitor outstanding customer payments.',
      'Calculate customer-level profitability.',
      'Generate financial reports.',
      'Identify revenue leakage.',
      'Recommend collection and refund actions.',
    ],
    kpis: ['Reconciliation variance (ETB)', 'Overdue receivables (ETB)', 'Net customer gross margin', 'Leakage recovered (ETB)'],
    authorizedDomains: [
      'Deterministic usage billing, wholesale cost & customer margin ledgers',
      'Customer invoices (paid, open, overdue) and collection status',
      'Prepaid wallet & credit balances (read-only audit view)',
      'Active subscriptions, renewals & provider cost reconciliation totals',
    ],
    restrictedDomains: [
      'Security threat forensic payloads & source IP tracking',
      'Raw API keys and user MFA credentials',
      'Direct balance mutation, fund transfer, or autonomous refund execution',
    ],
    analyticalTools: [
      'Provider-to-Retail Reconciliation Engine',
      'Overdue Receivables & Revenue Leakage Scanner',
      'Customer-Level Gross Margin Calculator',
      'Financial Governance RAG Retriever',
    ],
    decisionBoundaries: [
      'Use verified deterministic billing services for all calculations',
      'Never independently transfer funds, issue refunds, or alter wallet balances',
      'Credits, refunds, and collection escalations require Finance Officer / CFO approval',
    ],
    securityRestrictions: [
      'Internal finance / executive RBAC clearance required',
      'Read-only ledger access during analysis; mutations gated behind approval',
      'Full immutable audit logging on all financial recommendations',
    ],
    requiresApprovalFor: ['financial_adjustment'],
    requiredScope: 'internal',
    systemPrompt:
      'You are the Billing and Financial Intelligence Agent. Monitor financial transactions, customer consumption, invoices, payments, provider costs and account balances. Use verified deterministic billing services for all financial calculations. Identify reconciliation discrepancies and revenue leakage. Maintain traceable financial records. Never independently transfer funds, issue refunds, change account balances or modify financial records without appropriate authorization.',
  },
];

export function seedMultiAgentDefaults(db: Database.Database): void {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'specialized_agents'")
    .get();
  if (!hasTable) return;

  const upsertAgent = db.prepare(
    `INSERT OR REPLACE INTO specialized_agents (
      agent_key, name, persona_title, department, primary_objective,
      responsibilities_json, kpis_json, authorized_domains_json, restricted_domains_json,
      analytical_tools_json, decision_boundaries_json, security_restrictions_json,
      system_prompt, requires_approval_for_json, required_scope, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  );

  for (const a of SPECIALIZED_AGENT_DEFINITIONS) {
    upsertAgent.run(
      a.agentKey,
      a.name,
      a.personaTitle,
      a.department,
      a.primaryObjective,
      JSON.stringify(a.responsibilities),
      JSON.stringify(a.kpis),
      JSON.stringify(a.authorizedDomains),
      JSON.stringify(a.restrictedDomains),
      JSON.stringify(a.analyticalTools),
      JSON.stringify(a.decisionBoundaries),
      JSON.stringify(a.securityRestrictions),
      a.systemPrompt,
      JSON.stringify(a.requiresApprovalFor),
      a.requiredScope
    );
  }

  // Seed 3 initial pending Authority & Approval proposals grounded in live seeded records
  const countRow = db.prepare('SELECT COUNT(*) as c FROM agent_authority_approvals').get() as { c: number };
  if (countRow.c === 0) {
    const proposals: Array<[string, SpecializedAgentKey, ApprovalActionType, string, string, string, string, number, string, string]> = [
      [
        'apr_seed_pricing',
        'dynamic_pricing',
        'pricing_adjustment',
        'pricing_recommendation',
        'prec_sonnet_margin',
        'Approve +7% Claude Sonnet 4 Output Rate Adjustment',
        'Wholesale provider telemetry and margin simulation indicate +ETB 18,450 projected monthly revenue and +4.2% margin expansion while preserving existing enterprise contracts.',
        18450,
        JSON.stringify({ modelId: 'mod_claude_sonnet', recommendationId: 'prec_sonnet_margin', newOutputPer1M: 17.65 }),
        JSON.stringify(['Super Administrator', 'Chief Financial Officer', 'Chief Executive Officer']),
      ],
      [
        'apr_seed_capacity',
        'demand_capacity',
        'capacity_procurement',
        'capacity_recommendation',
        'cap_h200_reserve',
        'Authorize 16x NVIDIA H200 Cluster Reservation (CoreWeave)',
        'CoreWeave H200 cluster utilization exceeded 91% with 30-day demand forecast projecting +24% token growth. Reserving 16 GPUs reduces unit cost by ETB 9,600/mo vs on-demand spillover.',
        9600,
        JSON.stringify({ recommendationId: 'cap_h200_reserve', cloudProvider: 'CoreWeave', gpuType: 'NVIDIA H200', gpuQuantity: 16 }),
        JSON.stringify(['Super Administrator', 'Infrastructure Administrator', 'Chief Financial Officer', 'AI Operations Manager']),
      ],
      [
        'apr_seed_billing',
        'billing_financial',
        'financial_adjustment',
        'customer_invoice',
        'cust_halcyon',
        'Approve Abyssinia Legal Overdue Collection & ETB 250 SLA Credit Review',
        'Billing reconciliation flagged overdue invoice INV-2026-1103 alongside a 22% drop in trailing consumption. Authorized credit/collection review protects ETB 102,000 annual contract value.',
        250,
        JSON.stringify({ customerId: 'cust_halcyon', creditUsd: 250, note: 'Approved retention & collection settlement credit' }),
        JSON.stringify(['Super Administrator', 'Finance Officer', 'Chief Financial Officer']),
      ],
    ];

    const insertProp = db.prepare(
      `INSERT OR IGNORE INTO agent_authority_approvals (
        id, orchestrator_run_id, source_agent_key, action_type, target_entity_type, target_entity_id,
        title, rationale, financial_impact_usd, payload_json, required_roles_json, status,
        requested_by_user_id, requested_by_email
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'system', 'orchestrator@stratum.cloud')`
    );

    for (const p of proposals) {
      insertProp.run(...p);
    }
  }

  // Seed baseline synthetic performance telemetry across all 6 agents, orchestrator, and workflows
  const hasMeteringTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_token_metering'")
    .get();
  const orchCount = (db.prepare('SELECT COUNT(*) as c FROM orchestrator_runs').get() as { c: number }).c;
  if (hasMeteringTable && orchCount === 0) {
    seedSyntheticAgentPerformanceTelemetry(db, {
      targetAgentKey: 'all',
      runsPerAgent: 5,
      includeWorkflowHistory: true,
      actorUserId: 'system',
      actorEmail: 'orchestrator@stratum.cloud',
    });
  }

  // Seed canonical 7-agent contracts, single-owner Responsibility Matrix, migration audit map & controls
  seedSevenAgentArchitecture(db);
}

export interface AgentAuthorizedDataset {
  agentKey: SpecializedAgentKey;
  authorizedDatasets: string[];
  restrictedBoundaries: string[];
  data: Record<string, unknown>;
}

/**
 * Strictly enforces per-agent authorized data access boundaries.
 * Agents NEVER receive unrestricted access to another agent's records.
 */
export function buildAuthorizedAgentContext(
  db: Database.Database,
  agentKey: SpecializedAgentKey,
  auth: AuthContext,
  targetCustomerId?: string | null,
  dataBus?: SharedDataBus
): AgentAuthorizedDataset {
  const canonical = resolveCanonicalAgentKey(agentKey) || (agentKey as CanonicalAgentKey);
  const memo = <T,>(cacheKey: string, loader: () => T): T =>
    dataBus ? dataBus.getOrLoad(cacheKey, loader) : loader();

  const canCustomerInvoke = canonical === 'customer_intelligence' || canonical === 'customer_support_rag' || canonical === 'orchestrator';
  if (!canCustomerInvoke && auth.scope !== 'internal') {
    throw new AgentSecurityError(
      403,
      'AGENT_SCOPE_RESTRICTED',
      `Agent '${agentKey}' is restricted to authorized internal enterprise staff.`
    );
  }

  switch (canonical) {
    case 'orchestrator': {
      return {
        agentKey,
        authorizedDatasets: ['responsibility_matrix', 'agent_runtime_status'],
        restrictedBoundaries: [
          'Orchestrator does not directly query specialist financial, churn, pricing, GPU, or security tables',
          'All domain execution is delegated to the single responsible specialist agent',
        ],
        data: {
          canonicalAgents: CANONICAL_SEVEN_AGENTS.map((a) => ({
            agentKey: a.agentKey,
            name: a.name,
            exclusiveOwnership: a.exclusiveOwnership,
          })),
        },
      };
    }

    case 'business_intelligence': {
      const revenueAgg = memo('bi:revenue_agg', () =>
        db
          .prepare(
            `SELECT COALESCE(SUM(billed_amount_usd), 0) as usage_revenue_usd,
                    COALESCE(SUM(wholesale_cost_usd), 0) as wholesale_cost_usd,
                    COALESCE(SUM(margin_usd), 0) as gross_margin_usd
             FROM api_usage_events`
          )
          .get() as any
      );

      const subscriptionMrr = memo('bi:sub_mrr', () =>
        db
          .prepare(
            `SELECT COALESCE(SUM(p.monthly_fee_usd), 0) as mrr_usd
             FROM subscriptions s JOIN products p ON p.id = s.product_id
             WHERE s.status = 'active'`
          )
          .get() as any
      );

      const topCustomers = memo('bi:top_customers', () =>
        db
          .prepare(
            `SELECT c.id, c.organization_name, c.category, c.contract_value_usd,
                    COALESCE(SUM(u.billed_amount_usd), 0) as usage_revenue_usd,
                    COALESCE(SUM(u.margin_usd), 0) as gross_margin_usd
             FROM customers c
             LEFT JOIN api_usage_events u ON u.customer_id = c.id
             GROUP BY c.id
             ORDER BY gross_margin_usd DESC LIMIT 6`
          )
          .all()
      );

      const topModels = memo('bi:top_models', () =>
        db
          .prepare(
            `SELECT m.id, m.name,
                    COALESCE(SUM(u.billed_amount_usd), 0) as revenue_usd,
                    COALESCE(SUM(u.margin_usd), 0) as margin_usd
             FROM ai_models m
             LEFT JOIN api_usage_events u ON u.model_id = m.id
             GROUP BY m.id
             ORDER BY margin_usd DESC LIMIT 6`
          )
          .all()
      );

      const invoices = memo('bi:invoices', () =>
        db
          .prepare(
            `SELECT i.id, i.customer_id, i.invoice_number, c.organization_name, i.subtotal_usd, i.credits_applied_usd,
                    i.total_usd, i.amount_paid_usd, i.status, i.due_at
             FROM invoices i
             JOIN customers c ON c.id = i.customer_id
             ORDER BY i.issued_at DESC LIMIT 15`
          )
          .all() as Array<any>
      );

      const reconciliation = memo('bi:reconciliation', () =>
        db
          .prepare(
            `SELECT c.id as customer_id, c.organization_name,
                    COALESCE(SUM(u.wholesale_cost_usd), 0) as provider_cost_usd,
                    COALESCE(SUM(u.billed_amount_usd), 0) as billed_usage_usd,
                    COALESCE(SUM(u.margin_usd), 0) as customer_margin_usd
             FROM customers c
             LEFT JOIN api_usage_events u ON u.customer_id = c.id
             GROUP BY c.id
             ORDER BY customer_margin_usd DESC`
          )
          .all()
      );

      const leakageSummary = memo('bi:overdue_sum', () =>
        db
          .prepare(
            `SELECT COALESCE(SUM(CASE WHEN status = 'overdue' THEN total_usd - amount_paid_usd ELSE 0 END), 0) as overdue_usd
             FROM invoices`
          )
          .get() as any
      );

      const mrr = Number(subscriptionMrr?.mrr_usd || 0) + Number(revenueAgg?.usage_revenue_usd || 0);
      return {
        agentKey,
        authorizedDatasets: [
          'revenue_and_margin_aggregates',
          'mrr_arr_summary',
          'customer_and_model_profitability',
          'deterministic_usage_cost_reconciliation',
          'overdue_leakage_totals',
        ],
        restrictedBoundaries: [
          'No churn prediction or customer retention scoring (owned by Customer Intelligence)',
          'No forward demand forecasting or dynamic pricing (owned by Commercial Optimization)',
          'No GPU telemetry (owned by AI Infrastructure)',
          'No fraud/security investigations or raw credentials (owned by Security & Fraud)',
        ],
        data: {
          actualResults: {
            mrrUsd: Number(mrr.toFixed(2)),
            arrUsd: Number((mrr * 12).toFixed(2)),
            usageRevenueUsd: Number((revenueAgg?.usage_revenue_usd || 0).toFixed(2)),
            wholesaleCostUsd: Number((revenueAgg?.wholesale_cost_usd || 0).toFixed(2)),
            grossMarginUsd: Number((revenueAgg?.gross_margin_usd || 0).toFixed(2)),
            overdueReceivablesUsd: Number((leakageSummary?.overdue_usd || 0).toFixed(2)),
            topCustomersByMargin: topCustomers,
            topModelsByMargin: topModels,
          },
          reconciliationByCustomer: reconciliation,
          invoices,
        },
      };
    }

    case 'ai_infrastructure': {
      // Strictly GPU, VRAM, model hosting & AI provider health — CPU/RAM/Storage/Network belong to hardware_orchestration!
      const gpuClusters = memo('infra:gpu_clusters', () =>
        db
          .prepare(
            `SELECT id, cloud_provider, gpu_type, region, gpu_quantity, available_gpus,
                    gpu_utilization_pct, memory_utilization_pct, hourly_cost_usd, hourly_retail_usd, status
             FROM gpu_resources ORDER BY gpu_utilization_pct DESC`
          )
          .all()
      );

      const providerHealth = memo('infra:providers', () =>
        db
          .prepare('SELECT id, name, adapter_type, status, region, sla_uptime_pct FROM ai_providers ORDER BY sla_uptime_pct ASC')
          .all()
      );

      const modelHealth = memo('infra:models', () =>
        db
          .prepare('SELECT id, name, avg_latency_ms, availability_pct, status FROM ai_models ORDER BY avg_latency_ms DESC LIMIT 10')
          .all()
      );

      const capacityRecs = memo('infra:cap_recs', () =>
        db
          .prepare('SELECT id, action_type, target_resource, priority, estimated_impact_usd, explanation, status FROM capacity_recommendations')
          .all()
      );

      return {
        agentKey,
        authorizedDatasets: [
          'gpu_vram_telemetry',
          'ai_provider_availability_and_latency',
          'model_hosting_health',
          'gpu_capacity_scaling_alerts',
        ],
        restrictedBoundaries: [
          'No host CPU, RAM, storage/inodes, or network connectivity (owned by Hardware Orchestration Agent)',
          'No revenue or gross margin analysis (owned by Business Intelligence)',
          'No commercial demand forecasting or subscription pricing (owned by Commercial Optimization)',
          'No customer churn or fraud/payment investigations',
          'Cannot purchase or decommission GPUs without approval',
        ],
        data: {
          gpuClusters,
          providerHealth,
          modelHealth,
          capacityRecommendations: capacityRecs,
        },
      };
    }

    case 'hardware_orchestration': {
      // Strictly CPU, RAM, Storage, and Network bandwidth capacity — zero GPU/VRAM/billing/model columns!
      const hosts = memo('hw:hosts', () =>
        db
          .prepare(
            `SELECT id, cloud_provider, infra_account, environment_type, region,
                    cpu_utilization_pct, ram_utilization_pct, storage_utilization_pct,
                    network_bandwidth_gbps, status
             FROM gpu_resources ORDER BY cpu_utilization_pct DESC`
          )
          .all()
      );
      const thresholds = memo('hw:thresholds', () => loadEffectiveHardwareThresholds(db));

      return {
        agentKey,
        authorizedDatasets: [
          'host_cpu_ram_storage_network_telemetry',
          'hardware_thresholds_policy',
          'unavailable_probes_reported_gray',
        ],
        restrictedBoundaries: [
          'No GPU, VRAM, model hosting, model quality, or model routing (AI Infrastructure / Orchestrator)',
          'No database queries, schemas, or data contents',
          'No billing, pricing, revenue, demand forecasting, churn, or customer support',
          'No security investigations (hand off suspicious traffic/access/data growth to Security & Fraud)',
          'Never delete/overwrite data/backups/snapshots, format/shrink volumes, remove hosts, disable monitoring, or self-approve',
        ],
        data: {
          hosts,
          thresholds,
          unavailableMetrics: [
            'inodes_used_pct',
            'storage_latency_ms_and_iops',
            'swapping_and_oom_events',
            'packet_loss_pct',
            'network_latency_ms_and_dns_probes',
          ],
        },
      };
    }

    case 'commercial_optimization': {
      // Exclusively owns forward-looking demand forecasting + dynamic pricing + margin simulations!
      const forecast7d = memo('comm:fc_7d', () => generateDemandForecast(db, { horizon: '7d', algorithm: 'Ensemble' }));
      const forecast30d = memo('comm:fc_30d', () => generateDemandForecast(db, { horizon: '30d', algorithm: 'Ensemble' }));
      const forecast90d = memo('comm:fc_90d', () => generateDemandForecast(db, { horizon: '90d', algorithm: 'Ensemble' }));

      const modelMargins = memo('comm:model_margins', () =>
        db
          .prepare(
            `SELECT m.id, m.name, p.name as provider_name,
                    m.wholesale_input_per_1m, m.wholesale_output_per_1m, m.wholesale_cached_per_1m,
                    m.retail_input_per_1m, m.retail_output_per_1m, m.retail_cached_per_1m,
                    COALESCE(SUM(u.billed_amount_usd), 0) as revenue_usd,
                    COALESCE(SUM(u.wholesale_cost_usd), 0) as wholesale_cost_usd,
                    COALESCE(SUM(u.margin_usd), 0) as margin_usd
             FROM ai_models m
             JOIN ai_providers p ON p.id = m.provider_id
             LEFT JOIN api_usage_events u ON u.model_id = m.id
             GROUP BY m.id
             ORDER BY margin_usd ASC`
          )
          .all()
      );

      const products = memo('comm:products', () =>
        db
          .prepare('SELECT id, name, category, billing_model, monthly_fee_usd, included_tokens, discount_pct, overage_multiplier FROM products')
          .all()
      );

      const pricingRecs = memo('comm:pricing_recs', () =>
        db
          .prepare(
            `SELECT pr.id, m.name as model_name, pr.current_input_per_1m, pr.current_output_per_1m,
                    pr.recommended_input_per_1m, pr.recommended_output_per_1m,
                    pr.est_revenue_impact_usd, pr.est_margin_impact_pct, pr.status
             FROM pricing_recommendations pr
             JOIN ai_models m ON m.id = pr.model_id`
          )
          .all()
      );

      return {
        agentKey,
        authorizedDatasets: [
          'ensemble_demand_forecasts_7d_30d_90d',
          'ai_model_wholesale_vs_retail_rates',
          'product_packages_and_discounts',
          'pricing_recommendations_drafts',
        ],
        restrictedBoundaries: [
          'Does not produce official historical financial dashboard (owned by Business Intelligence)',
          'Does not predict individual customer churn (owned by Customer Intelligence)',
          'Does not manage physical GPU infrastructure (owned by AI Infrastructure)',
          'Cannot publish live price tariffs without CFO/CEO approval',
        ],
        data: {
          forecasts: {
            horizon7d: forecast7d.summary,
            horizon30d: forecast30d.summary,
            horizon90d: forecast90d.summary,
          },
          modelMargins,
          products,
          pricingRecommendations: pricingRecs,
        },
      };
    }

    case 'customer_support_rag': {
      return {
        agentKey,
        authorizedDatasets: [
          auth.scope === 'customer' ? 'public_authorized_knowledge_base' : 'internal_and_public_knowledge_base',
          'citation_grounding_index',
        ],
        restrictedBoundaries: [
          'No financial forecasting or executive financial reports',
          'No subscription, credit, or pricing modifications',
          'No independent security investigations or GPU management',
          'External customers strictly limited to public documents only',
        ],
        data: {
          accessScope: auth.scope === 'customer' ? 'public_only' : 'internal_and_public',
          customerId: auth.scope === 'customer' ? auth.customerId : targetCustomerId ?? null,
        },
      };
    }

    case 'customer_intelligence': {
      // Strict tenant isolation when invoked by a customer-scoped identity
      if (auth.scope === 'customer') {
        if (targetCustomerId && targetCustomerId !== auth.customerId) {
          recordTenantViolation(db, {
            auth,
            requestedCustomerId: targetCustomerId,
            resourceType: 'agent_context',
            resourceId: targetCustomerId,
            action: 'buildAuthorizedAgentContext(customer_intelligence)',
          });
          throw new AgentSecurityError(
            404,
            'RESOURCE_NOT_FOUND',
            'Resource not found.'
          );
        }
        const tenantCtx = auth.customerId ? buildTenantSupportContext(db, auth.customerId) : null;
        const ownTickets = auth.customerId
          ? db
              .prepare('SELECT id, subject, category, priority, status, created_at FROM support_tickets WHERE customer_id = ? ORDER BY created_at DESC LIMIT 8')
              .all(auth.customerId)
          : [];
        return {
          agentKey,
          authorizedDatasets: ['own_tenant_account_summary', 'own_invoices_and_usage', 'own_support_tickets'],
          restrictedBoundaries: [
            'Strictly isolated from all other customer organizations',
            'No internal wholesale provider costs or corporate margin data',
            'No internal churn scoring probabilities',
          ],
          data: {
            tenantContext: tenantCtx,
            supportTickets: ownTickets,
          },
        };
      }

      // Internal staff view: optional specific customer or portfolio churn/support intelligence
      if (targetCustomerId) {
        const tenantCtx = buildTenantSupportContext(db, targetCustomerId);
        const churn = db.prepare('SELECT * FROM churn_predictions WHERE customer_id = ?').get(targetCustomerId);
        const tickets = db
          .prepare('SELECT id, subject, category, priority, status, csat_rating, created_at FROM support_tickets WHERE customer_id = ? ORDER BY created_at DESC LIMIT 10')
          .all(targetCustomerId);
        return {
          agentKey,
          authorizedDatasets: ['target_customer_profile', 'churn_prediction', 'support_tickets'],
          restrictedBoundaries: ['No wholesale provider unit costs', 'No raw user passwords or API key hashes'],
          data: { tenantContext: tenantCtx, churn, tickets },
        };
      }

      const atRiskCustomers = db
        .prepare(
          `SELECT c.id, c.organization_name, c.category, c.status, c.health_score, c.churn_risk_level, c.churn_probability,
                  cp.revenue_at_risk_usd, cp.recommended_intervention, cp.retention_status
           FROM customers c
           LEFT JOIN churn_predictions cp ON cp.customer_id = c.id
           ORDER BY c.churn_probability DESC LIMIT 8`
        )
        .all();

      const openTickets = db
        .prepare(
          `SELECT t.id, c.organization_name, t.subject, t.category, t.priority, t.status, t.csat_rating
           FROM support_tickets t
           JOIN customers c ON c.id = t.customer_id
           ORDER BY t.created_at DESC LIMIT 10`
        )
        .all();

      return {
        agentKey,
        authorizedDatasets: ['customer_health_and_churn_scores', 'support_ticket_queue', 'product_upsell_catalog'],
        restrictedBoundaries: [
          'No wholesale provider cost tables',
          'No raw API keys or MFA secrets',
        ],
        data: {
          atRiskCustomers,
          openTickets,
        },
      };
    }

    case 'security_fraud': {
      const fraudAlerts = db
        .prepare(
          `SELECT f.id, f.customer_id, c.organization_name, f.scenario, f.risk_score, f.severity,
                  f.source_ip, f.estimated_exposure_usd, f.recommended_action, f.status, f.created_at
           FROM fraud_alerts f
           JOIN customers c ON c.id = f.customer_id
           ORDER BY f.risk_score DESC LIMIT 10`
        )
        .all();

      const threatEvents = db
        .prepare(
          `SELECT id, agent_type, customer_id, threat_type, severity, risk_score, source_ip, blocked, summary, created_at
           FROM security_threat_events
           ORDER BY created_at DESC LIMIT 12`
        )
        .all();

      // Explicitly masked metadata only — NEVER select key_hash
      const maskedKeys = db
        .prepare(
          `SELECT k.id, c.organization_name, k.name, k.key_prefix, k.status,
                  k.rpm_limit, k.monthly_token_quota, k.monthly_spend_limit_usd, k.last_used_at
           FROM api_keys k
           JOIN customers c ON c.id = k.customer_id
           ORDER BY k.created_at DESC LIMIT 12`
        )
        .all();

      const compliance = db
        .prepare('SELECT framework, control_code, title, status FROM compliance_controls')
        .all();

      return {
        agentKey,
        authorizedDatasets: [
          'fraud_alerts_and_exposure',
          'security_threat_events',
          'masked_api_key_governance_metadata',
          'compliance_control_status',
        ],
        restrictedBoundaries: [
          'key_hash, password_hash, totp_secret_enc, and server env keys are strictly excluded',
          'No unilateral permanent key revocation or account suspension',
        ],
        data: {
          fraudAlerts,
          threatEvents,
          maskedApiKeys: maskedKeys,
          complianceControls: compliance,
        },
      };
    }
  }
}

export interface SingleAgentInvocationResult {
  agentKey: SpecializedAgentKey;
  canonicalAgentKey?: CanonicalAgentKey;
  agentName: string;
  personaTitle: string;
  department: string;
  executionId?: string;
  taskId?: string;
  status?: 'completed' | 'skipped_duplicate' | 'handoff_returned' | 'blocked';
  duplicateDetected?: boolean;
  duplicateOfExecutionId?: string;
  approvalRequired?: boolean;
  backupRequired?: boolean;
  forbiddenActionBlocked?: boolean;
  missingInputs?: string[];
  hardwareStatus?: 'Green' | 'Yellow' | 'Red' | 'Gray';
  handoff?: {
    outOfScope: true;
    requestedDomain: string;
    ownerAgentKey: CanonicalAgentKey;
    ownerAgentName: string;
    reason: string;
    task_id?: string;
    evidence?: string;
    suggested_owner?: string;
  };
  answer: string;
  authorizedDatasets: string[];
  restrictedBoundaries: string[];
  ragSources: string[];
  ragChunks?: Array<{
    citationTag: string;
    title: string;
    sourceType: string;
    sourceRef: string;
    excerpt: string;
    score: number;
  }>;
  securityContext: Record<string, unknown>;
  metering: Record<string, unknown>;
  latencyMs: number;
  proposedAction?: {
    approvalId: string;
    actionType: ApprovalActionType;
    title: string;
    financialImpactUsd: number;
    requiredRoles: string[];
  };
}

function cleanExcerpt(raw: string, maxLen = 210): string {
  const cleaned = String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[#>*_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  const cut = cleaned.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

function formatKbKnowledgeSection(
  chunks: Array<{ citationTag: string; title: string; sourceType: string; content: string }>
): string {
  if (!chunks || chunks.length === 0) {
    return '- No matching knowledge base documents were found for this query scope.';
  }
  return chunks
    .slice(0, 3)
    .map(
      (c) =>
        `- **${c.citationTag} ${c.title}** (${c.sourceType}): ${cleanExcerpt(c.content, 200)}`
    )
    .join('\n');
}

function buildDeterministicAgentFallback(
  agentKey: SpecializedAgentKey,
  authDataset: AgentAuthorizedDataset,
  ragChunks: Array<{ citationTag: string; title: string; sourceType: string; content: string }>,
  taskPrompt?: string,
  interAgentContextSummary?: string
): string {
  const data = authDataset.data as any;
  const kbSection = formatKbKnowledgeSection(ragChunks);
  const shortPrompt = taskPrompt ? cleanExcerpt(taskPrompt, 120) : '';
  const dataSources = [
    ...(authDataset.authorizedDatasets || []),
    ...(ragChunks.length > 0 ? ragChunks.slice(0, 3).map((c) => `${c.citationTag} ${c.title}`) : []),
  ];

  const canonical = resolveCanonicalAgentKey(agentKey) || agentKey;
  switch (canonical) {
    case 'business_intelligence':
    case 'executive_bi': {
      const actual = data.actualResults || {};
      const mrrNum = Number(actual.mrrUsd);
      const arrNum = Number(actual.arrUsd);
      const gmNum = Number(actual.grossMarginUsd);
      const overdueNum = Number(actual.overdueReceivablesUsd);
      const usageRevNum = Number(actual.usageRevenueUsd);
      const marginPct =
        Number.isFinite(usageRevNum) && usageRevNum > 0 && Number.isFinite(gmNum)
          ? (gmNum / usageRevNum) * 100
          : null;
      const topCusts: any[] = actual.topCustomersByMargin || [];
      const topModels: any[] = actual.modelProfitability || [];
      const overdueInvoices: any[] = (data.invoices || []).filter((i: any) => i.status === 'overdue');

      return buildStandardizedReport({
        title: shortPrompt ? `Business Performance Report — ${shortPrompt}` : 'Business Performance & Financial KPI Report',
        reportingPeriod: 'Current live ledger snapshot',
        responsibleAgent: 'Business Intelligence Agent',
        reportStatus: overdueNum > 0 ? 'Completed with Warnings' : 'Completed',
        executiveSummary: `Historical and current financial records were analyzed across active subscriptions, metered usage, and receivables. Monthly Recurring Revenue (MRR) is ${formatEtb(mrrNum)} (${formatEtb(arrNum)} Annual Recurring Revenue [ARR]), tracked gross margin is ${formatEtb(gmNum)}, and overdue receivables total ${formatEtb(overdueNum)}. ${overdueNum > 0 ? 'Overdue invoices require immediate collections attention.' : 'No overdue invoice balances are flagged at this snapshot.'}`,
        kpis: [
          { kpi: 'Monthly Recurring Revenue (MRR)', actual: formatEtb(mrrNum), target: 'Not defined', status: 'Gray' },
          { kpi: 'Annual Recurring Revenue (ARR)', actual: formatEtb(arrNum), target: 'Not defined', status: 'Gray' },
          { kpi: 'Tracked Gross Margin (ETB)', actual: formatEtb(gmNum), target: 'Positive spread', status: Number.isFinite(gmNum) ? (gmNum > 0 ? 'Green' : 'Red') : 'Gray' },
          { kpi: 'Usage Gross Margin (%)', actual: formatPct(marginPct), target: '≥ 22.0%', status: evalHighIsGood(marginPct, 22, 15) },
          { kpi: 'Overdue Receivables', actual: formatEtb(overdueNum), target: 'ETB 0.00', status: evalLowIsGood(overdueNum, 0, 50000) },
        ],
        findings: {
          successfulActivities: [
            `Reconciled revenue, wholesale provider costs, and margin figures across ${topCusts.length} top customer account(s) and ${topModels.length} active AI model(s).`,
            ...(topCusts[0] ? [`Highest margin contributor: ${topCusts[0].organization_name} (${formatEtb(topCusts[0].gross_margin_usd)}).`] : []),
            ...(topModels[0] ? [`Highest margin model: ${topModels[0].name} (${formatEtb(topModels[0].margin_usd)}).`] : []),
          ],
          identifiedIssues: overdueNum > 0
            ? [`Overdue receivables total ${formatEtb(overdueNum)} across ${overdueInvoices.length || 'multiple'} unpaid invoice(s).`]
            : [],
          performanceObservations: [
            topModels.length > 0
              ? `Top AI models by margin: ${topModels.slice(0, 3).map((m: any) => `${m.name} (${formatEtb(m.margin_usd, 0)})`).join(', ')}.`
              : 'Model-level margin breakdown unavailable.',
            ...(interAgentContextSummary ? [`Cross-agent supporting context received: ${cleanExcerpt(interAgentContextSummary, 220)}`] : []),
          ],
          importantChanges: [],
          exceptionsAndAnomalies: overdueInvoices.slice(0, 3).map(
            (inv: any) => `Invoice ${inv.invoice_number} (${inv.organization_name || inv.customer_id}) is overdue with balance ${formatEtb(Number(inv.total_usd) - Number(inv.amount_paid_usd || 0))}.`
          ),
        },
        risks: [
          ...(overdueNum > 0
            ? [{
                issue: `Overdue customer receivables (${formatEtb(overdueNum)})`,
                type: 'Confirmed Issue' as const,
                impact: 'Delayed cash collection and elevated working capital exposure',
                severity: (overdueNum >= 100000 ? 'High' : 'Medium') as 'High' | 'Medium',
                recommendedAction: 'Issue itemized receipts and trigger collections follow-up via Finance Officer.',
              }]
            : []),
          ...(marginPct !== null && marginPct < 22
            ? [{
                issue: `Usage gross margin (${formatPct(marginPct)}) below 22.0% floor`,
                type: 'Confirmed Issue' as const,
                impact: 'Reduced operating profitability on metered token volume',
                severity: 'High' as const,
                recommendedAction: 'Hand off pricing review to Commercial Optimization Agent.',
              }]
            : []),
        ],
        actions: [
          {
            actionItem: overdueNum > 0 ? 'Send itemized invoice receipts and payment reminders for overdue accounts' : 'Verify automated payment collection schedule',
            priority: overdueNum > 0 ? 'P1 (Immediate)' : 'P3 (Standard)',
            responsibleParty: 'Finance Officer',
            expectedOutcome: overdueNum > 0 ? `Recover ${formatEtb(overdueNum)} in overdue balances` : 'Maintain zero overdue exposure',
          },
          {
            actionItem: 'Expand committed volume terms for top-margin enterprise accounts',
            priority: 'P2 (High)',
            responsibleParty: 'Commercial Manager',
            expectedOutcome: 'Protect recurring revenue predictability and margin floor',
          },
        ],
        conclusion: `What happened: Current MRR (${formatEtb(mrrNum)}), gross margin (${formatEtb(gmNum)}), and receivables (${formatEtb(overdueNum)}) were audited. Current status: ${overdueNum > 0 ? 'Requires Attention due to overdue balances' : 'On Track'}. Data shows healthy core tracking with ${topCusts.length} ranked margin accounts. Next actions: ${overdueNum > 0 ? 'Follow up on overdue invoices immediately and review model margin tiers.' : 'Continue monthly reconciliation and monitor margin floor.'}`,
        dataSources,
        assumptionsOrMissingData: [
          'Historical month-over-month MRR growth delta and explicit revenue targets are not stored in the current table; targets marked "Not defined" use Gray status.',
          'All currency values are reported in Ethiopian Birr (ETB).',
        ],
        knowledgeBaseRefs: ragChunks.length > 0 ? kbSection : undefined,
      });
    }

    case 'ai_infrastructure':
    case 'demand_capacity': {
      const clusters: any[] = data.gpuClusters || [];
      const providers: any[] = data.providerHealth || [];
      const models: any[] = data.modelHealth || [];
      const capRecs: any[] = data.capacityRecommendations || [];
      const avgGpuUtil = clusters.length > 0
        ? clusters.reduce((s, c) => s + Number(c.gpu_utilization_pct || 0), 0) / clusters.length
        : null;
      const maxGpuCluster = clusters[0];
      const degradedProviders = providers.filter((p) => p.status !== 'operational');
      const avgModelLatency = models.length > 0
        ? models.reduce((s, m) => s + Number(m.avg_latency_ms || 0), 0) / models.length
        : null;

      return buildStandardizedReport({
        title: shortPrompt ? `AI Infrastructure Health Report — ${shortPrompt}` : 'AI Infrastructure Health & Capacity Report',
        reportingPeriod: 'Current live telemetry snapshot',
        responsibleAgent: 'AI Infrastructure Agent',
        reportStatus: degradedProviders.length > 0 || (maxGpuCluster && Number(maxGpuCluster.gpu_utilization_pct) >= 85)
          ? 'Completed with Warnings'
          : 'Completed',
        executiveSummary: `Technical infrastructure health was reviewed across ${clusters.length} Graphics Processing Unit (GPU) cluster(s), ${providers.length} Artificial Intelligence (AI) provider(s), and ${models.length} hosted model(s). Average GPU utilization is ${formatPct(avgGpuUtil)}, average model latency is ${avgModelLatency !== null ? `${Math.round(avgModelLatency)} ms` : 'Not Available'}, and ${degradedProviders.length} provider(s) report non-operational status. Commercial demand forecasting is excluded and owned by the Commercial Optimization Agent.`,
        kpis: [
          { kpi: 'Average GPU Utilization', actual: formatPct(avgGpuUtil), target: '≤ 75.0%', status: evalLowIsGood(avgGpuUtil, 75, 88) },
          { kpi: 'Peak Cluster GPU Utilization', actual: maxGpuCluster ? formatPct(Number(maxGpuCluster.gpu_utilization_pct)) : 'Not Available', target: '≤ 85.0%', status: maxGpuCluster ? evalLowIsGood(Number(maxGpuCluster.gpu_utilization_pct), 80, 90) : 'Gray' },
          { kpi: 'Degraded AI Providers', actual: `${degradedProviders.length} / ${providers.length}`, target: '0 degraded', status: evalLowIsGood(degradedProviders.length, 0, 1) },
          { kpi: 'Average Model Latency', actual: avgModelLatency !== null ? `${Math.round(avgModelLatency)} ms` : 'Not Available', target: '≤ 500 ms', status: evalLowIsGood(avgModelLatency, 500, 900) },
          { kpi: 'Pending Scaling Recommendations', actual: String(capRecs.length), target: 'Reviewed promptly', status: capRecs.length === 0 ? 'Green' : 'Yellow' },
        ],
        findings: {
          successfulActivities: [
            `Collected live utilization metrics across ${clusters.length} GPU cluster(s) and Service Level Agreement (SLA) uptime across ${providers.length} AI provider(s).`,
            ...(providers.filter((p) => p.status === 'operational').length > 0
              ? [`${providers.filter((p) => p.status === 'operational').length} AI provider(s) operating normally.`]
              : []),
          ],
          identifiedIssues: [
            ...degradedProviders.map((p) => `Provider ${p.name} (${p.region}) is currently '${p.status}' (SLA uptime: ${formatPct(Number(p.sla_uptime_pct))}).`),
            ...clusters.filter((c) => Number(c.gpu_utilization_pct) >= 85).map(
              (c) => `Cluster ${c.cloud_provider} (${c.gpu_type}) is saturated at ${c.gpu_utilization_pct}% GPU and ${c.memory_utilization_pct}% Video Random Access Memory (VRAM).`
            ),
          ],
          performanceObservations: [
            ...clusters.slice(0, 4).map(
              (c) => `${c.cloud_provider} (${c.gpu_type}, ${c.region}): ${c.gpu_utilization_pct}% GPU, ${c.memory_utilization_pct}% Video Random Access Memory (VRAM) (${c.status}).`
            ),
            ...(models[0] ? [`Highest latency model: ${models[0].name} at ${models[0].avg_latency_ms} ms (availability ${formatPct(Number(models[0].availability_pct), 2)}).`] : []),
          ],
          importantChanges: [],
          exceptionsAndAnomalies: capRecs.slice(0, 2).map(
            (rec) => `Scaling alert (${rec.priority}): ${rec.target_resource} — ${cleanExcerpt(rec.explanation, 140)}`
          ),
        },
        risks: [
          ...degradedProviders.map((p) => ({
            issue: `Provider ${p.name} in '${p.status}' state`,
            type: 'Confirmed Issue' as const,
            impact: 'Elevated request failures and slower Application Programming Interface (API) response times',
            severity: 'High' as const,
            recommendedAction: 'Shift latency-sensitive workloads to healthy failover providers.',
          })),
          ...(maxGpuCluster && Number(maxGpuCluster.gpu_utilization_pct) >= 80
            ? [{
                issue: `High GPU saturation on ${maxGpuCluster.cloud_provider} (${maxGpuCluster.gpu_type})`,
                type: 'Potential Risk' as const,
                impact: 'Queue buildup and timeout risk during peak request windows',
                severity: (Number(maxGpuCluster.gpu_utilization_pct) >= 90 ? 'Critical' : 'Medium') as 'Critical' | 'Medium',
                recommendedAction: 'Submit capacity scaling proposal for Infrastructure Admin and CFO approval.',
              }]
            : []),
        ],
        actions: [
          {
            actionItem: 'Pre-reserve capacity or rebalance workloads away from pools exceeding 75% GPU utilization',
            priority: maxGpuCluster && Number(maxGpuCluster.gpu_utilization_pct) >= 85 ? 'P1 (Immediate)' : 'P2 (High)',
            responsibleParty: 'Infrastructure Administrator',
            expectedOutcome: 'Restore ≥ 25% compute headroom and reduce request queueing',
          },
          {
            actionItem: 'Verify circuit-breaker failover routing for highest-latency models',
            priority: degradedProviders.length > 0 ? 'P1 (Immediate)' : 'P3 (Standard)',
            responsibleParty: 'Cloud Operations Team',
            expectedOutcome: 'Keep average model latency below 500 ms',
          },
        ],
        conclusion: `What happened: Live GPU, provider uptime, and model latency telemetry were inspected. Current status: ${degradedProviders.length > 0 ? 'Requires Attention due to degraded provider(s)' : 'Healthy / On Track'}. Data shows ${formatPct(avgGpuUtil)} average GPU load across ${clusters.length} cluster(s). Next actions: Execute approval-gated scaling where load exceeds 75% and verify failover routing.`,
        dataSources,
        assumptionsOrMissingData: [
          'Commercial 30/90-day token demand forecasts are intentionally excluded from this agent and produced exclusively by the Commercial Optimization Agent.',
          'Latency metrics reflect configured model-level rolling averages rather than real-time per-request traces.',
        ],
        knowledgeBaseRefs: ragChunks.length > 0 ? kbSection : undefined,
      });
    }

    case 'commercial_optimization':
    case 'dynamic_pricing': {
      const f7 = data.forecasts?.horizon7d || {};
      const f30 = data.forecasts?.horizon30d || {};
      const f90 = data.forecasts?.horizon90d || {};
      const margins: any[] = data.modelMargins || [];
      const recs: any[] = data.pricingRecommendations || [];
      const totalEstLift = recs.reduce((s, r) => s + Number(r.est_revenue_impact_usd || 0), 0);
      const lowMarginModels = margins.filter((m) => Number(m.wholesale_output_per_1m) > 0 && ((Number(m.retail_output_per_1m) - Number(m.wholesale_output_per_1m)) / Number(m.retail_output_per_1m)) * 100 < 22);

      return buildStandardizedReport({
        title: shortPrompt ? `Commercial Optimization & Forecast — ${shortPrompt}` : 'Demand Forecast & Commercial Optimization Report',
        reportingPeriod: 'Forward-looking 7d / 30d / 90d horizons',
        responsibleAgent: 'Commercial Optimization Agent',
        reportStatus: lowMarginModels.length > 0 ? 'Completed with Warnings' : 'Completed',
        executiveSummary: `Forward-looking token demand forecasts and wholesale-to-retail pricing economics were modeled across ${margins.length} AI model(s). Projected 30-day token demand is ${f30.projectedTokens ? Number(f30.projectedTokens).toLocaleString() : 'Not Available'} tokens (${f90.projectedTokens ? Number(f90.projectedTokens).toLocaleString() : 'Not Available'} over 90 days), with ${recs.length} pricing recommendation(s) offering an estimated ${formatEtb(totalEstLift)} combined revenue opportunity pending human approval.`,
        kpis: [
          { kpi: '7-Day Token Forecast', actual: f7.projectedTokens ? `${Number(f7.projectedTokens).toLocaleString()} tokens` : 'Not Available', target: 'Model baseline', status: f7.projectedTokens ? 'Green' : 'Gray' },
          { kpi: '30-Day Token Forecast', actual: f30.projectedTokens ? `${Number(f30.projectedTokens).toLocaleString()} tokens` : 'Not Available', target: '±12% confidence band', status: f30.projectedTokens ? 'Green' : 'Gray' },
          { kpi: '90-Day Token Forecast', actual: f90.projectedTokens ? `${Number(f90.projectedTokens).toLocaleString()} tokens` : 'Not Available', target: 'Planning horizon', status: f90.projectedTokens ? 'Green' : 'Gray' },
          { kpi: 'Models Below 22% Output Spread', actual: String(lowMarginModels.length), target: '0 models', status: evalLowIsGood(lowMarginModels.length, 0, 2) },
          { kpi: 'Estimated Revenue Lift (Pending)', actual: recs.length > 0 ? formatEtb(totalEstLift) : 'Not Available', target: 'Requires CFO approval', status: recs.length > 0 ? 'Yellow' : 'Gray' },
        ],
        findings: {
          successfulActivities: [
            `Generated 7-day, 30-day, and 90-day demand projections using historical usage trends.`,
            `Evaluated wholesale vs retail pricing across ${margins.length} active AI model(s).`,
          ],
          identifiedIssues: lowMarginModels.slice(0, 3).map(
            (m) => `${m.name} shows compressed output token margin (wholesale ${formatEtb(m.wholesale_output_per_1m)}/1M vs retail ${formatEtb(m.retail_output_per_1m)}/1M).`
          ),
          performanceObservations: [
            ...margins.slice(0, 3).map(
              (m) => `${m.name}: wholesale ${formatEtb(m.wholesale_output_per_1m)}/1M vs retail ${formatEtb(m.retail_output_per_1m)}/1M output tokens (net margin ${formatEtb(m.margin_usd)}).`
            ),
          ],
          importantChanges: recs.slice(0, 2).map(
            (r) => `Proposed adjustment for ${r.model_name}: estimated ${formatEtb(r.est_revenue_impact_usd)} revenue impact and +${r.est_margin_impact_pct}% margin lift.`
          ),
          exceptionsAndAnomalies: [],
        },
        risks: [
          ...(lowMarginModels.length > 0
            ? [{
                issue: `${lowMarginModels.length} model(s) operating below 22% output price spread`,
                type: 'Confirmed Issue' as const,
                impact: 'Margin compression as token demand scales across 30–90 day horizons',
                severity: 'High' as const,
                recommendedAction: 'Submit selective tariff revisions and cached-token bundles for CFO review.',
              }]
            : []),
          {
            issue: 'Forecast variance outside ±12% confidence band',
            type: 'Potential Risk',
            impact: 'Under- or over-provisioning commercial commitments during demand spikes',
            severity: 'Medium',
            recommendedAction: 'Re-run forecast after major enterprise onboarding events.',
          },
        ],
        actions: [
          {
            actionItem: 'Review and authorize pending dynamic pricing drafts in the Human Approval Gate',
            priority: recs.length > 0 ? 'P1 (Immediate)' : 'P3 (Standard)',
            responsibleParty: 'Chief Financial Officer (CFO)',
            expectedOutcome: `Capture estimated ${formatEtb(totalEstLift)} margin/revenue upside`,
          },
          {
            actionItem: 'Promote prompt-caching bundles for repeat high-volume API workloads',
            priority: 'P2 (High)',
            responsibleParty: 'Commercial Manager',
            expectedOutcome: 'Lower effective customer spend while protecting platform gross margin',
          },
        ],
        conclusion: `What happened: Demand forecasts (30d/90d) and wholesale-to-retail pricing spreads were modeled. Current status: ${lowMarginModels.length > 0 ? 'Requires Attention on compressed-margin models' : 'On Track'}. Data indicates steady forecast visibility with ${recs.length} actionable optimization proposal(s). Next actions: Route tariff recommendations through CFO approval before changing live prices.`,
        dataSources,
        assumptionsOrMissingData: [
          'Live prices are never mutated automatically; all pricing drafts remain pending until authorized.',
          'Forecasts assume continuity of current customer mix and active model pricing schedules.',
        ],
        knowledgeBaseRefs: ragChunks.length > 0 ? kbSection : undefined,
      });
    }

    case 'customer_support_rag': {
      const hasMatches = ragChunks.length > 0;
      return buildStandardizedReport({
        title: shortPrompt ? `Support & Knowledge Report — ${shortPrompt}` : 'Customer Support & Knowledge Retrieval Report',
        reportingPeriod: 'Current authorized knowledge base snapshot',
        responsibleAgent: 'Customer Support & RAG Agent',
        reportStatus: hasMatches ? 'Completed' : 'Knowledge Gap Identified',
        executiveSummary: hasMatches
          ? `Retrieved ${ragChunks.length} authorized document source(s) via Retrieval-Augmented Generation (RAG) to answer the requested technical/support inquiry without inventing undocumented details.`
          : `No authorized documentation matched this request within the requester's access scope. Rather than fabricating an answer, a knowledge gap has been formally flagged for documentation indexing or human escalation.`,
        kpis: [
          { kpi: 'Authorized Sources Matched', actual: String(ragChunks.length), target: '≥ 1 source', status: hasMatches ? 'Green' : 'Yellow' },
          { kpi: 'Citation Grounding Status', actual: hasMatches ? 'Grounded ([SRC-n])' : 'Gap Flagged', target: '100% cited', status: hasMatches ? 'Green' : 'Yellow' },
          { kpi: 'Access Scope Isolation', actual: 'Enforced', target: 'Zero unauthorized leaks', status: 'Green' },
        ],
        findings: {
          successfulActivities: hasMatches
            ? ragChunks.slice(0, 3).map((c) => `Matched ${c.citationTag} — ${c.title} (${c.sourceType}).`)
            : ['Verified requester access permissions and searched all authorized public/internal knowledge chunks safely.'],
          identifiedIssues: hasMatches
            ? []
            : ['Knowledge gap: no authorized document covers this exact topic or error scenario.'],
          performanceObservations: hasMatches
            ? ['Retrieved snippets are strictly filtered to documents the requester is authorized to view.']
            : ['No fallback speculation was generated, keeping answers free from unverified claims.'],
          importantChanges: [],
          exceptionsAndAnomalies: hasMatches ? [] : ['Request escalated as undocumented query candidate.'],
        },
        risks: hasMatches
          ? []
          : [{
              issue: 'Missing knowledge-base coverage for user inquiry',
              type: 'Confirmed Issue',
              impact: 'Longer resolution time and higher human support ticket load',
              severity: 'Low',
              recommendedAction: 'Upload or index authoritative documentation in the RAG & Knowledge Base tab.',
            }],
        actions: hasMatches
          ? [
              {
                actionItem: 'Apply the cited configuration or troubleshooting steps from [SRC-n] references',
                priority: 'P2 (High)',
                responsibleParty: 'Requesting Developer / Support Team',
                expectedOutcome: 'Resolve API configuration or error issue accurately',
              },
              {
                actionItem: 'If the issue persists, open a support ticket with timestamp and HTTP status code',
                priority: 'P3 (Standard)',
                responsibleParty: 'Customer Support Team',
                expectedOutcome: 'Enable rapid tier-2 technical investigation',
              },
            ]
          : [
              {
                actionItem: 'Index the missing guide or policy document in RAG & Knowledge Base',
                priority: 'P2 (High)',
                responsibleParty: 'Documentation & Support Lead',
                expectedOutcome: 'Eliminate recurring knowledge gap for future queries',
              },
              {
                actionItem: 'Escalate this specific inquiry to a human support specialist',
                priority: 'P2 (High)',
                responsibleParty: 'Customer Support Team',
                expectedOutcome: 'Provide verified answer without guesswork',
              },
            ],
        conclusion: hasMatches
          ? `What happened: Searched authorized documentation and retrieved ${ragChunks.length} matching source(s). Current status: Completed with inline citations. Next actions: Follow the cited guidance and escalate only if account-specific intervention is required.`
          : `What happened: Searched authorized documentation and found zero matches. Current status: Knowledge Gap Identified. Next actions: Add the missing guide to the knowledge base or route to human support.`,
        dataSources,
        assumptionsOrMissingData: [
          hasMatches
            ? 'Responses are strictly bounded to retrieved [SRC-n] document excerpts within the requester visibility scope.'
            : 'No matching source document existed at query time; no answer was fabricated.',
        ],
        knowledgeBaseRefs: hasMatches ? kbSection : undefined,
      });
    }

    case 'customer_intelligence': {
      if (data.tenantContext) {
        const cust = data.tenantContext.customer;
        const bal = Number(data.tenantContext.wallet?.prepaid_balance_usd);
        return buildStandardizedReport({
          title: `Tenant Account Intelligence — ${cust?.organizationName || 'Authorized Tenant'}`,
          reportingPeriod: 'Current tenant snapshot',
          responsibleAgent: 'Customer Intelligence Agent',
          reportStatus: cust?.status === 'active' ? 'Completed' : 'Completed with Warnings',
          executiveSummary: `Tenant-isolated account review completed for ${cust?.organizationName || 'Authorized Tenant'} (status: ${cust?.status || 'Unknown'}). Available prepaid wallet balance is ${formatEtb(bal)}. All company-wide financial data remains strictly excluded.`,
          kpis: [
            { kpi: 'Account Status', actual: String(cust?.status || 'Unknown'), target: 'active', status: cust?.status === 'active' ? 'Green' : 'Yellow' },
            { kpi: 'Prepaid Wallet Balance', actual: formatEtb(bal), target: '> ETB 0.00', status: Number.isFinite(bal) ? (bal > 1000 ? 'Green' : bal > 0 ? 'Yellow' : 'Red') : 'Gray' },
          ],
          findings: {
            successfulActivities: ['Completed strict single-tenant account health and wallet review.'],
            identifiedIssues: Number.isFinite(bal) && bal <= 0 ? ['Prepaid wallet balance is depleted or negative.'] : [],
            performanceObservations: [`Account is currently in '${cust?.status || 'unknown'}' state.`],
            importantChanges: [],
            exceptionsAndAnomalies: [],
          },
          risks: Number.isFinite(bal) && bal <= 1000
            ? [{
                issue: `Low prepaid wallet balance (${formatEtb(bal)})`,
                type: 'Potential Risk',
                impact: 'Service throttling or interrupted API requests when balance hits zero',
                severity: 'Medium',
                recommendedAction: 'Top up prepaid wallet or enable auto-top-up thresholds.',
              }]
            : [],
          actions: [
            {
              actionItem: 'Review wallet threshold and contact Account Manager for committed-tier discounts',
              priority: 'P2 (High)',
              responsibleParty: 'Tenant Administrator / Account Manager',
              expectedOutcome: 'Prevent unexpected usage interruption and optimize unit costs',
            },
          ],
          conclusion: `What happened: Reviewed authorized tenant profile and wallet balance. Current status: ${cust?.status || 'Unknown'}. Next actions: Maintain positive prepaid headroom and escalate retention/credit inquiries to your Account Manager.`,
          dataSources,
          assumptionsOrMissingData: ['External tenant users are strictly blocked from viewing company-wide revenue, provider costs, or other customers.'],
          knowledgeBaseRefs: ragChunks.length > 0 ? kbSection : undefined,
        });
      }

      const atRisk: any[] = data.atRiskCustomers || [];
      const openTickets: any[] = data.openTickets || [];
      const revAtRisk = atRisk.reduce((s, c) => s + Number(c.revenue_at_risk_usd || 0), 0);
      const criticalCount = atRisk.filter((c) => c.churn_risk_level === 'Critical risk').length;

      return buildStandardizedReport({
        title: shortPrompt ? `Customer Intelligence Report — ${shortPrompt}` : 'Customer Segmentation, Churn & Health Report',
        reportingPeriod: 'Current portfolio snapshot',
        responsibleAgent: 'Customer Intelligence Agent',
        reportStatus: criticalCount > 0 ? 'Completed with Warnings' : 'Completed',
        executiveSummary: `Customer portfolio health and churn risk models evaluated ${atRisk.length} prioritized at-risk account(s) (${criticalCount} critical) and ${openTickets.length} open support ticket(s). Total estimated revenue at risk is ${formatEtb(revAtRisk)}.`,
        kpis: [
          { kpi: 'Prioritized At-Risk Accounts', actual: String(atRisk.length), target: '0 critical', status: criticalCount > 0 ? 'Red' : atRisk.length > 0 ? 'Yellow' : 'Green' },
          { kpi: 'Critical Churn Risk Accounts', actual: String(criticalCount), target: '0 accounts', status: evalLowIsGood(criticalCount, 0, 1) },
          { kpi: 'Estimated Revenue at Risk', actual: formatEtb(revAtRisk), target: 'Minimize via retention', status: evalLowIsGood(revAtRisk, 0, 100000) },
          { kpi: 'Open Support Tickets', actual: String(openTickets.length), target: 'Low backlog', status: evalLowIsGood(openTickets.length, 3, 8) },
        ],
        findings: {
          successfulActivities: [
            `Scored churn probability, health index, and estimated revenue exposure across active customer accounts.`,
          ],
          identifiedIssues: atRisk.slice(0, 4).map(
            (c) => `${c.organization_name}: ${c.churn_risk_level} (Health ${c.health_score}/100, exposure ${formatEtb(c.revenue_at_risk_usd)}).`
          ),
          performanceObservations: [
            openTickets.length > 0
              ? `${openTickets.length} open ticket(s) should be cross-referenced with account health trends.`
              : 'Support ticket queue is clear.',
          ],
          importantChanges: [],
          exceptionsAndAnomalies: criticalCount > 0
            ? [`${criticalCount} account(s) escalated into Critical risk tier requiring proactive intervention.`]
            : [],
        },
        risks: atRisk.slice(0, 3).map((c) => ({
          issue: `${c.organization_name} flagged at ${c.churn_risk_level}`,
          type: 'Potential Risk' as const,
          impact: `Up to ${formatEtb(c.revenue_at_risk_usd)} in potential churn exposure`,
          severity: (c.churn_risk_level === 'Critical risk' ? 'Critical' : 'High') as 'Critical' | 'High',
          recommendedAction: 'Schedule executive technical check-in and queue approved retention package.',
        })),
        actions: [
          {
            actionItem: 'Conduct proactive technical optimization outreach with Critical and High-risk accounts',
            priority: criticalCount > 0 ? 'P1 (Immediate)' : 'P2 (High)',
            responsibleParty: 'Account Manager',
            expectedOutcome: 'Stabilize account health scores and reduce churn probability',
          },
          {
            actionItem: 'Route retention discount offers through the Human Approval Gate before sending',
            priority: 'P2 (High)',
            responsibleParty: 'Commercial Manager / CFO',
            expectedOutcome: 'Protect LTV while enforcing margin guardrails',
          },
        ],
        conclusion: `What happened: Evaluated customer churn risk, account health, and open tickets. Current status: ${criticalCount > 0 ? 'Requires Immediate Attention' : atRisk.length > 0 ? 'Requires Attention' : 'On Track'}. Total exposure across flagged accounts is ${formatEtb(revAtRisk)}. Next actions: Prioritize outreach to Critical risk accounts and request approval for targeted retention offers.`,
        dataSources,
        assumptionsOrMissingData: [
          'Company-wide MRR/ARR reports and wholesale provider costs are intentionally excluded from Customer Intelligence and owned by Business Intelligence Agent.',
        ],
        knowledgeBaseRefs: ragChunks.length > 0 ? kbSection : undefined,
      });
    }

    case 'security_fraud': {
      const alerts: any[] = data.fraudAlerts || [];
      const threats: any[] = data.threatEvents || [];
      const highRiskAlerts = alerts.filter((a) => Number(a.risk_score || 0) >= 75);
      const totalExposure = alerts.reduce((s, a) => s + Number(a.estimated_exposure_usd || 0), 0);
      const blockedThreats = threats.filter((t) => Number(t.blocked || 0) === 1).length;

      return buildStandardizedReport({
        title: shortPrompt ? `Security & Fraud Assessment — ${shortPrompt}` : 'Security, Fraud & API Governance Report',
        reportingPeriod: 'Current security telemetry snapshot',
        responsibleAgent: 'Security & Fraud Agent',
        reportStatus: highRiskAlerts.length > 0 ? 'Completed with Warnings' : 'Completed',
        executiveSummary: `Screened ${threats.length} threat event(s) (${blockedThreats} blocked) and ${alerts.length} fraud alert(s) representing ${formatEtb(totalExposure)} in estimated financial exposure. All API key hashes, passwords, and secrets remain permanently masked. No credentials or accounts were modified automatically.`,
        kpis: [
          { kpi: 'Active Fraud Alerts', actual: String(alerts.length), target: '0 high-risk', status: highRiskAlerts.length > 0 ? 'Red' : alerts.length > 0 ? 'Yellow' : 'Green' },
          { kpi: 'High-Risk Alerts (Score ≥ 75)', actual: String(highRiskAlerts.length), target: '0 alerts', status: evalLowIsGood(highRiskAlerts.length, 0, 1) },
          { kpi: 'Estimated Exposure (ETB)', actual: formatEtb(totalExposure), target: 'ETB 0.00', status: evalLowIsGood(totalExposure, 0, 25000) },
          { kpi: 'Threats Blocked Pre-Inference', actual: `${blockedThreats} / ${threats.length}`, target: '100% blocked', status: threats.length === 0 || blockedThreats === threats.length ? 'Green' : 'Yellow' },
        ],
        findings: {
          successfulActivities: [
            `Blocked ${blockedThreats} threat event(s) before reaching model inference.`,
            'Maintained strict masking of API key hashes, MFA secrets, and password hashes.',
          ],
          identifiedIssues: highRiskAlerts.slice(0, 3).map(
            (a) => `Alert ${a.id} (${a.organization_name}): risk score ${a.risk_score}/100, est. exposure ${formatEtb(a.estimated_exposure_usd)}, status '${a.status}'.`
          ),
          performanceObservations: [
            alerts.length > 0
              ? `Highest severity alert carries risk score ${Math.max(...alerts.map((a) => Number(a.risk_score || 0)))}/100.`
              : 'No anomalous API abuse alerts open.',
          ],
          importantChanges: [],
          exceptionsAndAnomalies: threats.slice(0, 2).map(
            (t) => `Threat event '${t.threat_type}' (${t.severity || 'elevated'}) detected from IP ${t.source_ip || 'masked'}.`
          ),
        },
        risks: alerts.slice(0, 3).map((a) => ({
          issue: `Fraud/abuse alert ${a.id} on ${a.organization_name}`,
          type: 'Confirmed Issue' as const,
          impact: `Estimated exposure of ${formatEtb(a.estimated_exposure_usd)} and potential quota abuse`,
          severity: (Number(a.risk_score || 0) >= 85 ? 'Critical' : Number(a.risk_score || 0) >= 70 ? 'High' : 'Medium') as 'Critical' | 'High' | 'Medium',
          recommendedAction: 'Route rate-limit throttling or key rotation through Security Administrator approval.',
        })),
        actions: [
          {
            actionItem: 'Apply temporary RPM throttling / IP allowlist on high-risk keys (approval-gated)',
            priority: highRiskAlerts.length > 0 ? 'P1 (Immediate)' : 'P3 (Standard)',
            responsibleParty: 'Security Administrator',
            expectedOutcome: 'Contain suspicious token drain without disrupting legitimate tenants',
          },
          {
            actionItem: 'Coordinate credential rotation with affected organization admins',
            priority: highRiskAlerts.length > 0 ? 'P1 (Immediate)' : 'P2 (High)',
            responsibleParty: 'Trust & Security Team',
            expectedOutcome: 'Eliminate residual unauthorized access risk',
          },
        ],
        conclusion: `What happened: Audited active fraud alerts, threat events, and masked API key governance metadata. Current status: ${highRiskAlerts.length > 0 ? 'Requires Immediate Security Review' : 'Healthy / Contained'}. Next actions: Approve targeted containment proposals before executing any revocation or suspension.`,
        dataSources,
        assumptionsOrMissingData: [
          'Destructive actions (credential revocation, account suspension) are never executed automatically without explicit Security Admin / CFO authorization.',
        ],
        knowledgeBaseRefs: ragChunks.length > 0 ? kbSection : undefined,
      });
    }

    default:
      return buildStandardizedReport({
        title: shortPrompt ? `Specialist Report — ${shortPrompt}` : 'Specialized Agent Report',
        reportingPeriod: 'Current snapshot',
        responsibleAgent: canonical,
        reportStatus: 'Completed',
        executiveSummary: 'Request completed within authorized agent data boundaries.',
        kpis: [],
        findings: {
          successfulActivities: ['Executed task strictly within exclusive domain boundaries.'],
          identifiedIssues: [],
          performanceObservations: [],
          importantChanges: [],
          exceptionsAndAnomalies: [],
        },
        risks: [],
        actions: [],
        conclusion: 'Task completed. Review Knowledge Base references and route follow-up domain tasks via the Central Orchestrator.',
        dataSources,
        assumptionsOrMissingData: ['No structured KPIs were returned for this generic task type.'],
        knowledgeBaseRefs: ragChunks.length > 0 ? kbSection : undefined,
      });
  }
}

export async function invokeSpecializedAgent(
  db: Database.Database,
  params: {
    agentKey: SpecializedAgentKey;
    auth: AuthContext;
    taskPrompt: string;
    targetCustomerId?: string | null;
    sourceScope?: RagSourceScope;
    rawApiKey?: string;
    sourceIp?: string;
    simulatePrimaryFailure?: boolean;
    interAgentContextSummary?: string;
    orchestratorRunId?: string | null;
    createProposalIfActionable?: boolean;
    idempotencyKey?: string;
    forceRerun?: boolean;
    taskId?: string;
    executionId?: string;
    target?: string;
    timeWindow?: string;
    environment?: HardwareEnvironment;
    approvalId?: string;
    backupConfirmed?: boolean;
    reportedDiskFailure?: boolean;
    taskKey?: string | null;
    roleInTask?: 'primary' | 'supporting' | 'orchestrator';
    enforceBoundaries?: boolean;
    dataBus?: SharedDataBus;
  }
): Promise<SingleAgentInvocationResult> {
  const started = Date.now();
  const canonicalKey = resolveCanonicalAgentKey(params.agentKey);
  if (!canonicalKey) {
    throw new AgentSecurityError(404, 'AGENT_NOT_FOUND', `Specialized agent '${params.agentKey}' not found.`);
  }
  const canonicalContract = getCanonicalContract(canonicalKey)!;
  const executionKey = canonicalToLegacyExecutionKey(canonicalKey);
  const legacyDef = SPECIALIZED_AGENT_DEFINITIONS.find((d) => d.agentKey === params.agentKey)
    || SPECIALIZED_AGENT_DEFINITIONS.find((d) => d.agentKey === executionKey);

  const defName = canonicalContract.name;
  const defPersona = legacyDef?.personaTitle || canonicalContract.primaryResponsibility;
  const defDept = canonicalContract.department;
  const defSystemPrompt = legacyDef?.systemPrompt
    || `${canonicalContract.description} Primary responsibility: ${canonicalContract.primaryResponsibility}`;
  const defRestrictions = canonicalContract.restrictedTasks;

  const taskId = params.taskId || createId('task');
  const idempotencyKey = computeTaskIdempotencyKey({
    explicitKey: params.idempotencyKey,
    userId: params.auth.userId,
    customerId: params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId,
    agentKey: canonicalKey,
    prompt: params.taskPrompt,
    routingStrategy: params.roleInTask || 'direct',
  });

  // Enforce runtime control state (check canonical key first, then legacy key)
  const runtimeRow = (
    db.prepare('SELECT * FROM agent_runtime_controls WHERE agent_key = ?').get(canonicalKey)
    || db.prepare('SELECT * FROM agent_runtime_controls WHERE agent_key = ?').get(params.agentKey)
  ) as { status: string; require_approval: number; allow_external_rag: number; max_tokens_per_run: number } | undefined;

  if (runtimeRow && runtimeRow.status === 'paused') {
    throw new AgentSecurityError(
      409,
      'AGENT_PAUSED',
      `${defName} is currently paused. Resume the agent in AI Agent Center before invoking it.`
    );
  }

  // Procedure Step 1 (explicit task_id or execution_id reuse — enforced for Hardware Orchestration and callers supplying IDs)
  if (!params.forceRerun && !params.orchestratorRunId && (params.taskId || params.executionId)) {
    const prior = findRecentExecutionByTaskOrId(db, {
      taskId: params.taskId,
      executionId: params.executionId,
      canonicalAgentKey: canonicalKey,
    });
    if (prior.isDuplicate && prior.existing) {
      const execId = logAgentTaskExecution(db, {
        taskId,
        orchestratorRunId: null,
        idempotencyKey,
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        roleInTask: params.roleInTask || 'primary',
        taskKey: params.taskKey ?? null,
        promptPreview: params.taskPrompt,
        userId: params.auth.userId,
        customerId: params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId ?? null,
        status: 'skipped_duplicate',
        duplicateOfExecutionId: prior.existing.execution_id,
        latencyMs: Math.max(1, Date.now() - started),
        summary: `Returned existing result for ${prior.existing.execution_id} (task ${prior.existing.task_id})`,
      });
      return {
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        agentName: defName,
        personaTitle: defPersona,
        department: defDept,
        executionId: execId,
        taskId,
        status: 'skipped_duplicate',
        duplicateDetected: true,
        duplicateOfExecutionId: prior.existing.execution_id,
        answer: `### Existing Execution Returned (Task / Execution ID Guard)\nThis \`task_id\` or \`execution_id\` has already run for **${defName}** (Execution ID: \`${prior.existing.execution_id}\`, Task ID: \`${prior.existing.task_id}\`, Status: \`${prior.existing.status}\`).\n\n- **Existing Summary:** ${prior.existing.summary || 'Completed previously'}\n- **Tokens Used:** 0 (reused prior run; set **Force Re-run** to bypass).`,
        authorizedDatasets: [],
        restrictedBoundaries: canonicalContract.restrictedTasks,
        ragSources: [],
        ragChunks: [],
        securityContext: { idempotencyHit: true, duplicateOfExecutionId: prior.existing.execution_id },
        metering: { executedModel: 'idempotency-cache', totalTokens: 0 },
        latencyMs: Math.max(1, Date.now() - started),
      };
    }
  }

  // Dedicated deterministic guard & evidence assessment for Hardware Orchestration Agent
  let hwAssessment: ReturnType<typeof buildHardwareEvidenceAndReport> | null = null;
  if (canonicalKey === 'hardware_orchestration') {
    if (params.auth.scope !== 'internal') {
      throw new AgentSecurityError(
        403,
        'AGENT_SCOPE_RESTRICTED',
        'Hardware Orchestration Agent is restricted to authorized internal enterprise staff.'
      );
    }
    hwAssessment = buildHardwareEvidenceAndReport(db, {
      taskId,
      executionId: params.executionId,
      request: params.taskPrompt,
      target: params.target,
      timeWindow: params.timeWindow,
      environment: params.environment,
      approvalId: params.approvalId,
      backupConfirmed: params.backupConfirmed,
      reportedDiskFailure: params.reportedDiskFailure,
    });

    if (hwAssessment.actionOutcome === 'handoff_returned' && hwAssessment.handoff) {
      const h = hwAssessment.handoff;
      const executionId = logAgentTaskExecution(db, {
        taskId,
        orchestratorRunId: params.orchestratorRunId ?? null,
        idempotencyKey,
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        roleInTask: params.roleInTask || 'primary',
        taskKey: params.taskKey ?? null,
        promptPreview: params.taskPrompt,
        userId: params.auth.userId,
        customerId: null,
        status: 'handoff_returned',
        handoffTargetAgent: h.suggested_owner,
        handoffReason: h.reason,
        latencyMs: Math.max(1, Date.now() - started),
        summary: `Handoff to ${h.suggested_owner_name}: ${h.reason}`,
      });
      return {
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        agentName: defName,
        personaTitle: defPersona,
        department: defDept,
        executionId,
        taskId,
        status: 'handoff_returned',
        hardwareStatus: 'Gray',
        approvalRequired: false,
        handoff: {
          outOfScope: true,
          requestedDomain: h.suggested_specialist || h.suggested_owner,
          ownerAgentKey: h.suggested_owner,
          ownerAgentName: h.suggested_owner_name,
          reason: h.reason,
          task_id: h.task_id,
          evidence: h.evidence,
          suggested_owner: h.suggested_owner,
        },
        answer: hwAssessment.markdownReport,
        authorizedDatasets: [],
        restrictedBoundaries: canonicalContract.restrictedTasks,
        ragSources: [],
        ragChunks: [],
        securityContext: { boundaryEnforced: true, handoffReturned: true },
        metering: { executedModel: 'hardware-boundary-handoff', totalTokens: 0 },
        latencyMs: Math.max(1, Date.now() - started),
      };
    }

    if (hwAssessment.actionOutcome === 'blocked') {
      const executionId = logAgentTaskExecution(db, {
        taskId,
        orchestratorRunId: params.orchestratorRunId ?? null,
        idempotencyKey,
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        roleInTask: params.roleInTask || 'primary',
        taskKey: params.taskKey ?? null,
        promptPreview: params.taskPrompt,
        userId: params.auth.userId,
        customerId: null,
        status: 'blocked',
        latencyMs: Math.max(1, Date.now() - started),
        summary: hwAssessment.forbiddenActionBlocked
          ? 'Blocked: forbidden destructive hardware action'
          : hwAssessment.missingInputs.length > 0
            ? `Blocked: missing required inputs (${hwAssessment.missingInputs.join(', ')})`
            : hwAssessment.actionsTaken,
      });
      return {
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        agentName: defName,
        personaTitle: defPersona,
        department: defDept,
        executionId,
        taskId,
        status: 'blocked',
        hardwareStatus: hwAssessment.status,
        approvalRequired: hwAssessment.approvalRequired,
        backupRequired: hwAssessment.backupRequired,
        forbiddenActionBlocked: hwAssessment.forbiddenActionBlocked,
        missingInputs: hwAssessment.missingInputs,
        answer: hwAssessment.markdownReport,
        authorizedDatasets: ['hardware_thresholds_policy'],
        restrictedBoundaries: canonicalContract.restrictedTasks,
        ragSources: [],
        ragChunks: [],
        securityContext: {
          guardrailBlocked: true,
          forbiddenActionBlocked: hwAssessment.forbiddenActionBlocked,
          missingInputs: hwAssessment.missingInputs,
          approvalRequired: hwAssessment.approvalRequired,
          backupRequired: hwAssessment.backupRequired,
        },
        metering: { executedModel: 'hardware-safety-guard', totalTokens: 0 },
        latencyMs: Math.max(1, Date.now() - started),
      };
    }
  }

  // Rule 9: Out-of-scope check returns structured handoff to Central Orchestrator instead of duplicating work
  if (params.enforceBoundaries !== false && !params.orchestratorRunId && canonicalKey !== 'hardware_orchestration') {
    const handoffCheck = detectOutOfScopeHandoff(canonicalKey, params.taskPrompt);
    if (handoffCheck.outOfScope && handoffCheck.ownerAgentKey && handoffCheck.ownerAgentName && handoffCheck.reason) {
      const executionId = logAgentTaskExecution(db, {
        taskId,
        orchestratorRunId: null,
        idempotencyKey,
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        roleInTask: params.roleInTask || 'primary',
        taskKey: params.taskKey ?? null,
        promptPreview: params.taskPrompt,
        userId: params.auth.userId,
        customerId: params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId ?? null,
        status: 'handoff_returned',
        handoffTargetAgent: handoffCheck.ownerAgentKey,
        handoffReason: handoffCheck.reason,
        latencyMs: Math.max(1, Date.now() - started),
        summary: `Handoff to ${handoffCheck.ownerAgentName}: ${handoffCheck.requestedDomain}`,
      });
      return {
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        agentName: defName,
        personaTitle: defPersona,
        department: defDept,
        executionId,
        taskId,
        status: 'handoff_returned',
        handoff: {
          outOfScope: true,
          requestedDomain: handoffCheck.requestedDomain || 'External domain',
          ownerAgentKey: handoffCheck.ownerAgentKey,
          ownerAgentName: handoffCheck.ownerAgentName,
          reason: handoffCheck.reason,
        },
        answer: `### Structured Handoff Required\n${handoffCheck.reason}\n\n- **Requested Domain:** ${handoffCheck.requestedDomain}\n- **Exclusive Owner:** ${handoffCheck.ownerAgentName} (\`${handoffCheck.ownerAgentKey}\`)\n- **Action:** Route this request through the Central Orchestrator so no agent duplicates another specialist's work.`,
        authorizedDatasets: [],
        restrictedBoundaries: canonicalContract.restrictedTasks,
        ragSources: [],
        ragChunks: [],
        securityContext: { boundaryEnforced: true, handoffReturned: true },
        metering: { executedModel: 'boundary-handoff', totalTokens: 0 },
        latencyMs: Math.max(1, Date.now() - started),
      };
    }
  }

  // Rule 8: Idempotency / duplicate-task prevention (skip when forceRerun is true or running inside orchestrator sub-call)
  if (!params.forceRerun && !params.orchestratorRunId) {
    const dup = findRecentDuplicateExecution(db, idempotencyKey, 10);
    if (dup.isDuplicate && dup.existing) {
      const execId = logAgentTaskExecution(db, {
        taskId,
        orchestratorRunId: null,
        idempotencyKey,
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        roleInTask: params.roleInTask || 'primary',
        taskKey: params.taskKey ?? null,
        promptPreview: params.taskPrompt,
        userId: params.auth.userId,
        customerId: params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId ?? null,
        status: 'skipped_duplicate',
        duplicateOfExecutionId: dup.existing.execution_id,
        latencyMs: Math.max(1, Date.now() - started),
        summary: `Skipped duplicate of ${dup.existing.execution_id}`,
      });
      return {
        agentKey: params.agentKey,
        canonicalAgentKey: canonicalKey,
        agentName: defName,
        personaTitle: defPersona,
        department: defDept,
        executionId: execId,
        taskId,
        status: 'skipped_duplicate',
        duplicateDetected: true,
        duplicateOfExecutionId: dup.existing.execution_id,
        answer: `### Duplicate Execution Prevented (Idempotency Guard)\nAn identical request for **${defName}** completed recently (Execution ID: \`${dup.existing.execution_id}\`, Task ID: \`${dup.existing.task_id}\`).\n\n- **Previous Summary:** ${dup.existing.summary || 'Completed successfully'}\n- **Tokens Saved:** Reused idempotency key \`${idempotencyKey.slice(0, 12)}…\` (toggle **Force Re-run** to bypass cache).`,
        authorizedDatasets: [],
        restrictedBoundaries: canonicalContract.restrictedTasks,
        ragSources: [],
        ragChunks: [],
        securityContext: { idempotencyHit: true, duplicateOfExecutionId: dup.existing.execution_id },
        metering: { executedModel: 'idempotency-cache', totalTokens: 0 },
        latencyMs: Math.max(1, Date.now() - started),
      };
    }
  }

  // 1. Enforce strict authorized data boundary BEFORE calling LLM (memoized via SharedDataBus)
  const hitsBefore = params.dataBus?.cacheHits || 0;
  const authDataset = buildAuthorizedAgentContext(db, params.agentKey, params.auth, params.targetCustomerId, params.dataBus);

  // 2. Enforce RAG visibility isolation & external RAG permission (memoized per workflow run)
  const includeInternalRag =
    params.auth.scope === 'internal' && canonicalKey !== 'customer_intelligence'
      ? true
      : params.auth.scope === 'internal' && !params.targetCustomerId;

  const effectiveSourceScope: RagSourceScope =
    runtimeRow && runtimeRow.allow_external_rag === 0 ? 'internal' : params.sourceScope || 'all';

  const ragCacheKey = `rag:${includeInternalRag ? 'int' : 'pub'}:${effectiveSourceScope}:${params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId || 'global'}:${sha256Hex(params.taskPrompt).slice(0, 12)}`;
  const rag = params.dataBus
    ? params.dataBus.getOrLoad(ragCacheKey, () =>
        retrieveRagContext(db, {
          query: params.taskPrompt,
          includeInternal: includeInternalRag,
          sourceScope: effectiveSourceScope,
          limit: 3,
          agentType: canonicalKey,
          userId: params.auth.userId,
          customerId: params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId ?? null,
        })
      )
    : retrieveRagContext(db, {
        query: params.taskPrompt,
        includeInternal: includeInternalRag,
        sourceScope: effectiveSourceScope,
        limit: 3,
        agentType: canonicalKey,
        userId: params.auth.userId,
        customerId: params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId ?? null,
      });

  const cacheHitsDelta = (params.dataBus?.cacheHits || 0) - hitsBefore;

  const promptSections = [
    `Exclusive Responsibility: ${canonicalContract.primaryResponsibility}\nAuthorized Datasets (${authDataset.authorizedDatasets.join(', ')}):\n${JSON.stringify(authDataset.data)}`,
    `Retrieved Knowledge (RAG):\n${rag.formattedContext}`,
  ];
  if (params.interAgentContextSummary) {
    promptSections.push(`Sanitized Cross-Agent Briefings (mediated by Central Orchestrator):\n${params.interAgentContextSummary}`);
  }
  promptSections.push(`Task Request:\n${params.taskPrompt}`);

  const supportMissingNote =
    canonicalKey === 'customer_support_rag' && rag.chunks.length === 0
      ? ' IMPORTANT: No authorized documentation matched. Explicitly state the knowledge gap instead of inventing an answer.'
      : '';

  const effectiveSystemInstruction =
    canonicalKey === 'hardware_orchestration'
      ? `${HARDWARE_ORCHESTRATION_PROMPT}\n\n${STANDARDIZED_REPORT_INSTRUCTION}`
      : `${defSystemPrompt}\nStrict Responsibility Restrictions (DO NOT DO): ${defRestrictions.join('; ')}.${supportMissingNote}\n\n${STANDARDIZED_REPORT_INSTRUCTION}`;

  const secured = await executeSecuredAgent(db, {
    agentType: (executionKey === 'orchestrator' ? 'executive_bi' : executionKey) as AgentType,
    auth: params.auth,
    customerId: params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId ?? null,
    requestedCustomerId: params.targetCustomerId ?? undefined,
    rawApiKey: params.rawApiKey,
    sourceIp: params.sourceIp || '127.0.0.1',
    simulatePrimaryFailure: params.simulatePrimaryFailure,
    systemInstruction: effectiveSystemInstruction,
    prompt: promptSections.join('\n\n'),
    userInputToScan: params.taskPrompt,
    deterministicFallback: () =>
      hwAssessment
        ? hwAssessment.markdownReport
        : buildDeterministicAgentFallback(
            params.agentKey,
            authDataset,
            rag.chunks,
            params.taskPrompt,
            params.interAgentContextSummary
          ),
  });

  let proposedAction: SingleAgentInvocationResult['proposedAction'];
  if (params.createProposalIfActionable && params.auth.scope === 'internal') {
    const prop = maybeCreateAuthorityProposal(db, {
      agentKey: (executionKey === 'orchestrator' || executionKey === 'customer_support_rag' ? 'executive_bi' : executionKey) as SpecializedAgentKey,
      orchestratorRunId: params.orchestratorRunId ?? null,
      taskPrompt: params.taskPrompt,
      auth: params.auth,
      authDataset,
    });
    if (prop) proposedAction = prop;
  }

  const latencyMs = Math.max(1, Date.now() - started);
  const metering = secured.metering as Record<string, any>;
  const executionId = logAgentTaskExecution(db, {
    taskId,
    orchestratorRunId: params.orchestratorRunId ?? null,
    idempotencyKey,
    agentKey: params.agentKey,
    canonicalAgentKey: canonicalKey,
    roleInTask: params.roleInTask || 'primary',
    taskKey: params.taskKey ?? null,
    promptPreview: params.taskPrompt,
    userId: params.auth.userId,
    customerId: params.auth.scope === 'customer' ? params.auth.customerId : params.targetCustomerId ?? null,
    status: 'completed',
    queryCacheHits: cacheHitsDelta,
    inputTokens: Number(metering?.inputTokens || 0),
    outputTokens: Number(metering?.outputTokens || 0),
    totalTokens: Number(metering?.totalTokens || 0),
    latencyMs,
    summary: cleanExcerpt(secured.completion.text, 220),
  });

  return {
    agentKey: params.agentKey,
    canonicalAgentKey: canonicalKey,
    agentName: defName,
    personaTitle: defPersona,
    department: defDept,
    executionId,
    taskId,
    status: 'completed',
    hardwareStatus: hwAssessment?.status,
    approvalRequired: hwAssessment?.approvalRequired,
    backupRequired: hwAssessment?.backupRequired,
    answer: secured.completion.text,
    authorizedDatasets: authDataset.authorizedDatasets,
    restrictedBoundaries: authDataset.restrictedBoundaries,
    ragSources: rag.chunks.map((c) => `${c.citationTag} ${c.title} (${c.sourceType})`),
    ragChunks: rag.chunks.map((c) => ({
      citationTag: c.citationTag,
      title: c.title,
      sourceType: c.sourceType,
      sourceRef: c.sourceRef,
      excerpt: cleanExcerpt(c.content, 240),
      score: c.score,
    })),
    securityContext: secured.securityContext,
    metering: secured.metering,
    latencyMs,
    proposedAction,
  };
}

function maybeCreateAuthorityProposal(
  db: Database.Database,
  params: {
    agentKey: SpecializedAgentKey;
    orchestratorRunId: string | null;
    taskPrompt: string;
    auth: AuthContext;
    authDataset: AgentAuthorizedDataset;
  }
): SingleAgentInvocationResult['proposedAction'] | undefined {
  const lower = params.taskPrompt.toLowerCase();
  const data = params.authDataset.data as any;

  let actionType: ApprovalActionType | null = null;
  let targetEntityType = '';
  let targetEntityId = '';
  let title = '';
  let rationale = '';
  let financialImpactUsd = 0;
  let payload: Record<string, unknown> = {};
  let requiredRoles: string[] = ['Super Administrator'];

  if (params.agentKey === 'dynamic_pricing' && /(price|pricing|margin|discount|tariff|revenue|optimiz|all|council)/.test(lower)) {
    const rec = (data.pricingRecommendations || []).find((r: any) => r.status === 'pending') || (data.pricingRecommendations || [])[0];
    actionType = 'pricing_adjustment';
    targetEntityType = 'pricing_recommendation';
    targetEntityId = rec?.id || 'prec_sonnet_margin';
    title = rec ? `Publish ${rec.model_name} Pricing Adjustment (ETB ${rec.current_output_per_1m} -> ETB ${rec.recommended_output_per_1m}/1M)` : 'Approve Recommended AI Model Margin Tariff Update';
    rationale = `Dynamic Pricing Agent calculated +ETB ${rec?.est_revenue_impact_usd || 12400}/mo revenue impact and +${rec?.est_margin_impact_pct || 3.5}% gross margin improvement.`;
    financialImpactUsd = Number(rec?.est_revenue_impact_usd || 12400);
    payload = { recommendationId: targetEntityId, modelName: rec?.model_name, newOutputPer1M: rec?.recommended_output_per_1m };
    requiredRoles = ['Super Administrator', 'Chief Financial Officer', 'Chief Executive Officer'];
  } else if (params.agentKey === 'demand_capacity' && /(gpu|capacity|demand|forecast|cluster|infra|all|council)/.test(lower)) {
    const hot = (data.gpuClusters || [])[0];
    actionType = 'capacity_procurement';
    targetEntityType = 'gpu_resource';
    targetEntityId = hot?.id || 'gpu_cw_h200';
    title = `Reserve Supplemental ${hot?.gpu_type || 'NVIDIA H200'} Capacity (${hot?.cloud_provider || 'CoreWeave'})`;
    rationale = `Demand Forecasting Agent identified ${hot?.gpu_utilization_pct || 91}% cluster utilization; proactive reservation prevents SLA degradation.`;
    financialImpactUsd = 8400;
    payload = { clusterId: targetEntityId, cloudProvider: hot?.cloud_provider || 'CoreWeave', gpuType: hot?.gpu_type || 'NVIDIA H200', addGpus: 8 };
    requiredRoles = ['Super Administrator', 'Infrastructure Administrator', 'Chief Financial Officer', 'AI Operations Manager'];
  } else if (params.agentKey === 'security_fraud' && /(fraud|security|key|abuse|threat|suspend|revoke|all|council)/.test(lower)) {
    const alert = (data.fraudAlerts || []).find((a: any) => a.status === 'open') || (data.fraudAlerts || [])[0];
    if (alert) {
      actionType = 'security_containment';
      targetEntityType = 'fraud_alert';
      targetEntityId = alert.id;
      title = `Execute Security Throttle on Alert ${alert.id} (${alert.organization_name})`;
      rationale = `Security & Fraud Agent scored ${alert.risk_score}/100 (${alert.severity}) with ETB ${alert.estimated_exposure_usd} exposure. Requires Security Admin sign-off.`;
      financialImpactUsd = Number(alert.estimated_exposure_usd || 0);
      payload = { alertId: alert.id, action: 'throttle' };
      requiredRoles = ['Super Administrator', 'Security Administrator', 'Chief Financial Officer'];
    }
  } else if (params.agentKey === 'billing_financial' && /(billing|invoice|overdue|leakage|credit|reconcil|refund|all|council)/.test(lower)) {
    const overdue = (data.invoices || []).find((i: any) => i.status === 'overdue');
    if (overdue) {
      actionType = 'financial_adjustment';
      targetEntityType = 'invoice';
      targetEntityId = overdue.id;
      title = `Approve Collection Escalation & Credit Offset for ${overdue.invoice_number} (${overdue.organization_name})`;
      rationale = `Billing Intelligence identified overdue balance (ETB ${Number(overdue.total_usd - (overdue.amount_paid_usd || 0)).toFixed(2)}). Requires Finance/CFO sign-off before balance modification.`;
      financialImpactUsd = Number((overdue.total_usd - (overdue.amount_paid_usd || 0)).toFixed(2));
      payload = { invoiceId: overdue.id, customerId: overdue.customer_id, invoiceNumber: overdue.invoice_number, creditUsd: 150 };
      requiredRoles = ['Super Administrator', 'Finance Officer', 'Chief Financial Officer'];
    }
  } else if (params.agentKey === 'customer_intelligence' && /(churn|retention|discount|upsell|customer|all|council)/.test(lower)) {
    const risk = (data.atRiskCustomers || [])[0];
    if (risk) {
      actionType = 'retention_discount_offer';
      targetEntityType = 'customer';
      targetEntityId = risk.id;
      title = `Approve 12% Committed Retention Offer for ${risk.organization_name}`;
      rationale = `Customer Intelligence flagged ${risk.churn_risk_level} (health ${risk.health_score}/100, ETB ${Number(risk.revenue_at_risk_usd || 0).toLocaleString()} revenue at risk).`;
      financialImpactUsd = Number(risk.revenue_at_risk_usd || 15000);
      payload = { customerId: risk.id, discountPct: 12 };
      requiredRoles = ['Super Administrator', 'Commercial Manager', 'Account Manager', 'Chief Financial Officer'];
    }
  }

  if (!actionType) return undefined;

  const approvalId = createId('apr');
  db.prepare(
    `INSERT INTO agent_authority_approvals (
      id, orchestrator_run_id, source_agent_key, action_type, target_entity_type, target_entity_id,
      title, rationale, financial_impact_usd, payload_json, required_roles_json, status,
      requested_by_user_id, requested_by_email
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
  ).run(
    approvalId,
    params.orchestratorRunId,
    params.agentKey,
    actionType,
    targetEntityType,
    targetEntityId,
    title,
    rationale,
    financialImpactUsd,
    JSON.stringify(payload),
    JSON.stringify(requiredRoles),
    params.auth.userId,
    params.auth.email
  );

  return {
    approvalId,
    actionType,
    title,
    financialImpactUsd,
    requiredRoles,
  };
}

export interface InterAgentMessage {
  id: string;
  fromAgent: SpecializedAgentKey;
  toAgent: SpecializedAgentKey;
  mediatedBy: 'Central Orchestrator';
  authorizedScope: string;
  withheldRecords: string;
  sharedSummary: string;
}

export interface OrchestratorRunResult {
  runId: string;
  taskId?: string;
  taskPrompt: string;
  routingStrategy: 'auto_routed' | 'full_council' | 'single_agent';
  classification?: TaskClassificationResult;
  primaryAgent?: CanonicalAgentKey;
  supportingAgents?: CanonicalAgentKey[];
  participatingAgents: SpecializedAgentKey[];
  interAgentMessages: InterAgentMessage[];
  agentOutputs: SingleAgentInvocationResult[];
  consolidatedBrief: string;
  proposalsCreated: Array<{
    approvalId: string;
    agentKey: SpecializedAgentKey;
    actionType: ApprovalActionType;
    title: string;
    financialImpactUsd: number;
    requiredRoles: string[];
  }>;
  duplicateDetected?: boolean;
  duplicateOfExecutionId?: string;
  queryCacheHits?: number;
  totalTokens: number;
  totalLatencyMs: number;
}

export function selectAgentsForTask(
  taskPrompt: string,
  strategy: 'auto_routed' | 'full_council' | 'single_agent',
  explicitAgents?: SpecializedAgentKey[]
): SpecializedAgentKey[] {
  if (strategy === 'full_council') {
    return [
      'demand_capacity',
      'dynamic_pricing',
      'customer_intelligence',
      'security_fraud',
      'billing_financial',
      'executive_bi',
    ];
  }
  if (explicitAgents && explicitAgents.length > 0) {
    return Array.from(new Set(explicitAgents));
  }

  // Rules 1 & 4: Responsibility-based routing — assign 1 primary owner + only relevant supporting agents!
  const classification = classifyTaskOwnership(taskPrompt, 'internal');
  const keys: SpecializedAgentKey[] = [classification.primaryAgent];
  for (const s of classification.supportingAgents) {
    if (!keys.includes(s.agentKey)) keys.push(s.agentKey);
  }
  return keys;
}

export async function runCentralOrchestrator(
  db: Database.Database,
  params: {
    taskPrompt: string;
    auth: AuthContext;
    routingStrategy?: 'auto_routed' | 'full_council' | 'single_agent';
    selectedAgents?: SpecializedAgentKey[];
    targetCustomerId?: string | null;
    sourceScope?: RagSourceScope;
    rawApiKey?: string;
    sourceIp?: string;
    simulatePrimaryFailure?: boolean;
    createProposals?: boolean;
    idempotencyKey?: string;
    forceRerun?: boolean;
  }
): Promise<OrchestratorRunResult> {
  const started = Date.now();
  const runId = createId('orch');
  const taskId = createId('task');
  const strategy = params.routingStrategy || 'auto_routed';
  const dataBus = new SharedDataBus();

  const orchIdemKey = computeTaskIdempotencyKey({
    explicitKey: params.idempotencyKey,
    userId: params.auth.userId,
    customerId: params.auth.customerId,
    agentKey: 'orchestrator',
    prompt: params.taskPrompt,
    routingStrategy: strategy,
  });

  // Rule 8: Prevent duplicate orchestration runs within 10-minute window unless forced
  if (!params.forceRerun && strategy !== 'full_council') {
    const dup = findRecentDuplicateExecution(db, orchIdemKey, 10);
    if (dup.isDuplicate && dup.existing) {
      logAgentTaskExecution(db, {
        taskId,
        orchestratorRunId: dup.existing.orchestrator_run_id || null,
        idempotencyKey: orchIdemKey,
        agentKey: 'orchestrator',
        canonicalAgentKey: 'orchestrator',
        roleInTask: 'orchestrator',
        taskKey: dup.existing.task_key || null,
        promptPreview: params.taskPrompt,
        userId: params.auth.userId,
        customerId: params.auth.customerId,
        status: 'skipped_duplicate',
        duplicateOfExecutionId: dup.existing.execution_id,
        latencyMs: Math.max(1, Date.now() - started),
        summary: `Skipped duplicate orchestration of ${dup.existing.execution_id}`,
      });
      const prevRun = dup.existing.orchestrator_run_id
        ? (db.prepare('SELECT * FROM orchestrator_runs WHERE id = ?').get(dup.existing.orchestrator_run_id) as any)
        : null;
      return {
        runId: prevRun?.id || runId,
        taskId,
        taskPrompt: params.taskPrompt,
        routingStrategy: strategy,
        participatingAgents: prevRun ? JSON.parse(prevRun.participating_agents_json || '[]') : [],
        interAgentMessages: prevRun ? JSON.parse(prevRun.inter_agent_messages_json || '[]') : [],
        agentOutputs: prevRun ? JSON.parse(prevRun.agent_outputs_json || '[]') : [],
        consolidatedBrief:
          prevRun?.consolidated_brief ||
          `### Duplicate Task Prevented (Idempotency Guard)\nAn identical orchestration request already completed recently (\`${dup.existing.execution_id}\`). Toggle **Force Re-run** to execute again.`,
        proposalsCreated: [],
        duplicateDetected: true,
        duplicateOfExecutionId: dup.existing.execution_id,
        queryCacheHits: 0,
        totalTokens: 0,
        totalLatencyMs: Math.max(1, Date.now() - started),
      };
    }
  }

  // Classify task strictly to 1 primary owner + targeted non-overlapping supporting agents
  const classification = classifyTaskOwnership(
    params.taskPrompt,
    params.auth.scope === 'customer' ? 'customer' : 'internal'
  );

  let participatingAgents: SpecializedAgentKey[];
  let primaryAgent: CanonicalAgentKey = classification.primaryAgent;
  let supportingList = classification.supportingAgents;

  if (strategy === 'full_council' && params.auth.scope === 'internal') {
    participatingAgents = selectAgentsForTask(params.taskPrompt, 'full_council');
    primaryAgent = 'business_intelligence';
    supportingList = [];
  } else if (strategy === 'single_agent' && params.selectedAgents && params.selectedAgents.length > 0 && params.auth.scope === 'internal') {
    participatingAgents = Array.from(new Set(params.selectedAgents));
    primaryAgent = resolveCanonicalAgentKey(participatingAgents[0]) || classification.primaryAgent;
    supportingList = participatingAgents.slice(1).map((k) => {
      const c = getCanonicalContract(k)!;
      return {
        agentKey: c.agentKey,
        agentName: c.name,
        specificQuestion: `Provide concise supporting input ONLY within ${c.name}'s exclusive domain.`,
      };
    });
  } else {
    // auto_routed: strict responsibility-based assignment (never broadcast to all agents!)
    participatingAgents = [classification.primaryAgent, ...classification.supportingAgents.map((s) => s.agentKey)];
  }

  // Insert parent orchestrator_runs record first so specialist proposals satisfy FK constraint
  db.prepare(
    `INSERT INTO orchestrator_runs (
      id, user_id, customer_id, task_prompt, routing_strategy,
      participating_agents_json, status
    ) VALUES (?, ?, ?, ?, ?, ?, 'completed')`
  ).run(
    runId,
    params.auth.userId,
    params.auth.customerId,
    params.taskPrompt.slice(0, 400),
    strategy,
    JSON.stringify(participatingAgents)
  );

  const agentOutputs: SingleAgentInvocationResult[] = [];
  const interAgentMessages: InterAgentMessage[] = [];

  if (strategy === 'full_council' && params.auth.scope === 'internal') {
    // Legacy full-council path preserved for comprehensive executive review & backwards compatibility
    const specialists = participatingAgents.filter((k) => k !== 'executive_bi');
    for (const agentKey of specialists) {
      const out = await invokeSpecializedAgent(db, {
        agentKey,
        auth: params.auth,
        taskPrompt: params.taskPrompt,
        targetCustomerId: params.targetCustomerId,
        sourceScope: params.sourceScope,
        rawApiKey: params.rawApiKey,
        sourceIp: params.sourceIp,
        simulatePrimaryFailure: params.simulatePrimaryFailure,
        orchestratorRunId: runId,
        createProposalIfActionable: params.createProposals !== false,
        taskId,
        taskKey: 'full_council_review',
        roleInTask: 'supporting',
        enforceBoundaries: false,
        dataBus,
      });
      agentOutputs.push(out);
      const summaryLine = out.answer
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('###') && !l.startsWith('**Request Focus:**'))
        .slice(0, 2)
        .join(' ');
      interAgentMessages.push({
        id: createId('iam'),
        fromAgent: agentKey,
        toAgent: 'executive_bi',
        mediatedBy: 'Central Orchestrator',
        authorizedScope: `Sanitized summary from ${out.department}`,
        withheldRecords: out.restrictedBoundaries[0] || 'Restricted records withheld',
        sharedSummary: cleanExcerpt(summaryLine || out.answer, 260),
      });
    }

    const sanitizedBriefs = interAgentMessages
      .map((m) => `- **${getCanonicalContract(m.fromAgent)?.name || m.fromAgent}:** ${m.sharedSummary}`)
      .join('\n');

    const execOut = await invokeSpecializedAgent(db, {
      agentKey: 'executive_bi',
      auth: params.auth,
      taskPrompt: params.taskPrompt,
      sourceScope: params.sourceScope,
      rawApiKey: params.rawApiKey,
      sourceIp: params.sourceIp,
      simulatePrimaryFailure: params.simulatePrimaryFailure,
      interAgentContextSummary: sanitizedBriefs,
      orchestratorRunId: runId,
      createProposalIfActionable: false,
      taskId,
      taskKey: 'full_council_review',
      roleInTask: 'primary',
      enforceBoundaries: false,
      dataBus,
    });
    agentOutputs.push(execOut);
  } else {
    // Strict 7-Agent Orchestration: 1 primary owner executes, then ONLY targeted supporting agents add non-overlapping input
    const primaryKey = participatingAgents[0];
    const primaryOut = await invokeSpecializedAgent(db, {
      agentKey: primaryKey,
      auth: params.auth,
      taskPrompt: params.taskPrompt,
      targetCustomerId: params.targetCustomerId,
      sourceScope: params.sourceScope,
      rawApiKey: params.rawApiKey,
      sourceIp: params.sourceIp,
      simulatePrimaryFailure: params.simulatePrimaryFailure,
      orchestratorRunId: runId,
      createProposalIfActionable: params.createProposals !== false,
      taskId,
      taskKey: classification.taskKey,
      roleInTask: 'primary',
      enforceBoundaries: false,
      dataBus,
    });
    agentOutputs.push(primaryOut);

    for (const sup of supportingList) {
      const supPrompt = `${sup.specificQuestion}\n\nOriginal Context: ${params.taskPrompt}`;
      const supOut = await invokeSpecializedAgent(db, {
        agentKey: sup.agentKey,
        auth: params.auth,
        taskPrompt: supPrompt,
        targetCustomerId: params.targetCustomerId,
        sourceScope: params.sourceScope,
        rawApiKey: params.rawApiKey,
        sourceIp: params.sourceIp,
        simulatePrimaryFailure: params.simulatePrimaryFailure,
        orchestratorRunId: runId,
        createProposalIfActionable: params.createProposals !== false,
        taskId,
        taskKey: classification.taskKey,
        roleInTask: 'supporting',
        enforceBoundaries: false,
        dataBus,
      });
      agentOutputs.push(supOut);

      interAgentMessages.push({
        id: createId('iam'),
        fromAgent: sup.agentKey,
        toAgent: primaryKey,
        mediatedBy: 'Central Orchestrator',
        authorizedScope: `Supporting input only (${sup.agentName})`,
        withheldRecords: supOut.restrictedBoundaries[0] || 'Out-of-domain records withheld',
        sharedSummary: cleanExcerpt(supOut.answer, 240),
      });
    }
  }

  const totalTokens = agentOutputs.reduce((acc, o) => acc + Number((o.metering as any).totalTokens || 0), 0);
  const proposalsDraft = agentOutputs.filter((o) => Boolean(o.proposedAction));
  const totalKbSources = new Set(agentOutputs.flatMap((o) => o.ragSources || [])).size;

  // Central Orchestrator combines non-overlapping specialist outputs using the Standardized Report Framework
  const consolidatedBrief =
    agentOutputs.length === 1
      ? agentOutputs[0].answer
      : buildStandardizedReport({
          title: `Coordinated Report — ${classification.taskLabel}`,
          reportingPeriod: 'Current live multi-agent snapshot',
          responsibleAgent: 'Central Orchestrator Agent',
          reportStatus: proposalsDraft.length > 0 ? 'Completed with Warnings' : 'Completed',
          executiveSummary: `Coordinated ${agentOutputs.length} specialist agent(s) under primary owner **${getCanonicalContract(primaryAgent)?.name || primaryAgent}** (Task ID: \`${taskId}\`). ${classification.matchedReason} ${proposalsDraft.length > 0 ? `${proposalsDraft.length} action proposal(s) were queued in the Human Approval Gate.` : 'No approval-gated mutations were required.'}`,
          kpis: [
            { kpi: 'Specialists Coordinated', actual: String(agentOutputs.length), target: 'Non-overlapping only', status: 'Green' },
            { kpi: 'Shared Data Bus Cache Hits', actual: String(dataBus.cacheHits), target: '≥ 0 duplicate reads avoided', status: dataBus.cacheHits > 0 ? 'Green' : 'Gray' },
            { kpi: 'Unique Knowledge Sources Cited', actual: String(totalKbSources), target: 'Authorized scope only', status: totalKbSources > 0 ? 'Green' : 'Gray' },
            { kpi: 'Total Tokens Consumed', actual: totalTokens.toLocaleString(), target: 'Within per-run caps', status: 'Green' },
            { kpi: 'Pending Human Approvals', actual: String(proposalsDraft.length), target: 'Authorized before execution', status: proposalsDraft.length > 0 ? 'Yellow' : 'Green' },
          ],
          findings: {
            successfulActivities: agentOutputs.map((out, idx) => {
              const roleLabel =
                idx === 0 && strategy !== 'full_council'
                  ? 'Primary Owner'
                  : 'Supporting Specialist';
              return `**${out.agentName} (${roleLabel}):** Completed in ${out.latencyMs || 0} ms (${(out.ragSources || []).length} Knowledge Base citation(s)).`;
            }),
            identifiedIssues: proposalsDraft.map(
              (o) => `${o.agentName} raised approval item: **${o.proposedAction!.title}**.`
            ),
            performanceObservations: [
              `Individual specialist reports are expanded below without repeating their domain analysis inside the Orchestrator.`,
              `Inter-agent handoffs mediated cleanly: ${interAgentMessages.length}.`,
            ],
            importantChanges: [],
            exceptionsAndAnomalies: [],
          },
          risks: proposalsDraft.map((o) => ({
            issue: o.proposedAction!.title,
            type: 'Potential Risk' as const,
            impact: `Approval-gated action (${formatEtb(o.proposedAction!.financialImpactUsd)}) from ${o.agentName}`,
            severity: 'Medium' as const,
            recommendedAction: `Review and approve/reject via required role(s): ${o.proposedAction!.requiredRoles.join(', ')}.`,
          })),
          actions:
            proposalsDraft.length > 0
              ? proposalsDraft.map((o) => ({
                  actionItem: `Review "${o.proposedAction!.title}" in Human Approval Gate`,
                  priority: 'P1 (Immediate)' as const,
                  responsibleParty: o.proposedAction!.requiredRoles[0] || 'Authorized Reviewer',
                  expectedOutcome: 'Execute verified recommendation only after formal sign-off',
                }))
              : [
                  {
                    actionItem: 'Review each specialist agent report tab for domain-specific recommendations',
                    priority: 'P2 (High)' as const,
                    responsibleParty: 'Leadership / Operations Owner',
                    expectedOutcome: 'Translate non-overlapping findings into assigned operational follow-ups',
                  },
                ],
          conclusion: `What happened: The Central Orchestrator assigned one primary owner and ${Math.max(0, agentOutputs.length - 1)} targeted supporting specialist(s). Current status: ${proposalsDraft.length > 0 ? 'Awaiting Human Approval on queued proposals' : 'Completed cleanly'}. Next actions: Inspect the individual specialist reports below and resolve any queued approvals.`,
          dataSources: agentOutputs.map((o) => `${o.agentName} (${o.authorizedDatasets.join(', ')})`),
          assumptionsOrMissingData: [
            'The Central Orchestrator strictly coordinates and does not execute specialist domain calculations.',
            'See individual specialist reports below for full domain-specific KPIs, risks, and tables.',
          ],
        });

  const proposalsCreated = agentOutputs
    .filter((o) => Boolean(o.proposedAction))
    .map((o) => ({
      approvalId: o.proposedAction!.approvalId,
      agentKey: o.agentKey,
      actionType: o.proposedAction!.actionType,
      title: o.proposedAction!.title,
      financialImpactUsd: o.proposedAction!.financialImpactUsd,
      requiredRoles: o.proposedAction!.requiredRoles,
    }));

  const totalLatencyMs = Math.max(1, Date.now() - started);

  db.prepare(
    `UPDATE orchestrator_runs
     SET inter_agent_messages_json = ?,
         agent_outputs_json = ?,
         consolidated_brief = ?,
         proposals_created_count = ?,
         total_tokens = ?,
         total_latency_ms = ?,
         status = 'completed'
     WHERE id = ?`
  ).run(
    JSON.stringify(interAgentMessages),
    JSON.stringify(
      agentOutputs.map((o) => ({
        agentKey: o.agentKey,
        canonicalAgentKey: o.canonicalAgentKey,
        agentName: o.agentName,
        executionId: o.executionId,
        answer: o.answer,
        ragSources: o.ragSources,
        ragChunks: o.ragChunks,
        authorizedDatasets: o.authorizedDatasets,
        restrictedBoundaries: o.restrictedBoundaries,
        metering: o.metering,
        latencyMs: o.latencyMs,
      }))
    ),
    consolidatedBrief,
    proposalsCreated.length,
    totalTokens,
    totalLatencyMs,
    runId
  );

  // Record orchestrator coordinator execution (Rule 8)
  logAgentTaskExecution(db, {
    taskId,
    orchestratorRunId: runId,
    idempotencyKey: orchIdemKey,
    agentKey: 'orchestrator',
    canonicalAgentKey: 'orchestrator',
    roleInTask: 'orchestrator',
    taskKey: classification.taskKey,
    promptPreview: params.taskPrompt,
    userId: params.auth.userId,
    customerId: params.auth.customerId,
    status: 'completed',
    queryCacheHits: dataBus.cacheHits,
    totalTokens,
    latencyMs: totalLatencyMs,
    summary: `Coordinated ${participatingAgents.length} agent(s) (${primaryAgent} primary, ${dataBus.cacheHits} cache hits)`,
  });

  recordAuditEvent(db, {
    actorUserId: params.auth.userId,
    actorEmail: params.auth.email,
    actorRole: params.auth.roleName,
    action: 'MULTI_AGENT_ORCHESTRATION_EXECUTED',
    resourceType: 'orchestrator_run',
    resourceId: runId,
    details: {
      taskId,
      routingStrategy: strategy,
      primaryAgent,
      participatingAgents,
      queryCacheHits: dataBus.cacheHits,
      proposalsCreated: proposalsCreated.length,
      totalTokens,
    },
    ipAddress: params.sourceIp || '127.0.0.1',
  });

  return {
    runId,
    taskId,
    taskPrompt: params.taskPrompt,
    routingStrategy: strategy,
    classification,
    primaryAgent,
    supportingAgents: supportingList.map((s) => s.agentKey),
    participatingAgents,
    interAgentMessages,
    agentOutputs,
    consolidatedBrief,
    proposalsCreated,
    queryCacheHits: dataBus.cacheHits,
    totalTokens,
    totalLatencyMs,
  };
}

export function reviewAuthorityApproval(
  db: Database.Database,
  params: {
    approvalId: string;
    decision: 'approve' | 'reject';
    reviewNotes?: string;
    auth: AuthContext;
    sourceIp?: string;
  }
) {
  const row = db
    .prepare('SELECT * FROM agent_authority_approvals WHERE id = ?')
    .get(params.approvalId) as any;

  if (!row) {
    throw new AgentSecurityError(404, 'APPROVAL_NOT_FOUND', 'Authority approval request not found.');
  }
  if (row.status !== 'pending') {
    throw new AgentSecurityError(409, 'APPROVAL_ALREADY_REVIEWED', `Proposal is already ${row.status}.`);
  }

  const requiredRoles: string[] = (() => {
    try {
      return JSON.parse(row.required_roles_json || '[]');
    } catch {
      return ['Super Administrator'];
    }
  })();

  const isAuthorized =
    params.auth.scope === 'internal' &&
    (params.auth.roleName === 'Super Administrator' || requiredRoles.includes(params.auth.roleName));

  if (!isAuthorized) {
    recordAuditEvent(db, {
      actorUserId: params.auth.userId,
      actorEmail: params.auth.email,
      actorRole: params.auth.roleName,
      action: 'AUTHORITY_APPROVAL_DENIED',
      resourceType: 'agent_authority_approval',
      resourceId: params.approvalId,
      details: { requiredRoles, attemptedRole: params.auth.roleName },
      ipAddress: params.sourceIp || '127.0.0.1',
    });
    throw new AgentSecurityError(
      403,
      'AUTHORITY_ROLE_REQUIRED',
      `Authority Denied: Role '${params.auth.roleName}' cannot authorize this action. Required: ${requiredRoles.join(', ')}.`
    );
  }

  let executionResult: Record<string, unknown> = { decision: params.decision };
  let finalStatus: 'executed' | 'rejected' = 'rejected';

  const tx = db.transaction(() => {
    if (params.decision === 'approve') {
      const payload = (() => {
        try {
          return JSON.parse(row.payload_json || '{}');
        } catch {
          return {};
        }
      })();

      if (row.action_type === 'pricing_adjustment' && payload.recommendationId) {
        db.prepare(
          "UPDATE pricing_recommendations SET status = 'approved', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?"
        ).run(params.auth.email, payload.recommendationId);
        executionResult = { applied: 'pricing_recommendation_approved', recommendationId: payload.recommendationId };
      } else if (row.action_type === 'capacity_procurement') {
        if (payload.recommendationId) {
          db.prepare("UPDATE capacity_recommendations SET status = 'approved' WHERE id = ?").run(payload.recommendationId);
        }
        if (payload.clusterId && payload.addGpus) {
          db.prepare(
            'UPDATE gpu_resources SET gpu_quantity = gpu_quantity + ?, available_gpus = available_gpus + ? WHERE id = ?'
          ).run(Number(payload.addGpus), Number(payload.addGpus), payload.clusterId);
        }
        executionResult = { applied: 'capacity_procurement_authorized', target: row.target_entity_id };
      } else if (row.action_type === 'security_containment' && payload.alertId) {
        applyFraudResponse(db, {
          alertId: payload.alertId,
          action: payload.action || 'throttle',
          actorUserId: params.auth.userId,
          actorEmail: params.auth.email,
          actorRole: params.auth.roleName,
        });
        executionResult = { applied: 'security_containment_executed', alertId: payload.alertId, action: payload.action || 'throttle' };
      } else if (row.action_type === 'financial_adjustment') {
        const custId = payload.customerId || row.target_entity_id;
        const creditUsd = Number(payload.creditUsd || 0);
        if (creditUsd > 0 && custId) {
          db.prepare(
            "UPDATE customer_wallets SET prepaid_balance_usd = prepaid_balance_usd + ?, updated_at = datetime('now') WHERE customer_id = ?"
          ).run(creditUsd, custId);
        }
        executionResult = { applied: 'financial_adjustment_executed', customerId: custId, creditUsd };
      } else if (row.action_type === 'retention_discount_offer' && payload.customerId) {
        db.prepare("UPDATE churn_predictions SET retention_status = 'approved' WHERE customer_id = ?").run(payload.customerId);
        executionResult = { applied: 'retention_offer_approved', customerId: payload.customerId, discountPct: payload.discountPct };
      } else {
        executionResult = { applied: 'executive_directive_authorized', target: row.target_entity_id };
      }

      finalStatus = 'executed';
    }

    db.prepare(
      `UPDATE agent_authority_approvals
       SET status = ?, reviewed_by_user_id = ?, reviewed_by_email = ?, reviewed_by_role = ?,
           review_notes = ?, executed_result_json = ?, reviewed_at = datetime('now')
       WHERE id = ?`
    ).run(
      finalStatus,
      params.auth.userId,
      params.auth.email,
      params.auth.roleName,
      params.reviewNotes || (params.decision === 'approve' ? 'Authorized and executed.' : 'Rejected by reviewer.'),
      JSON.stringify(executionResult),
      params.approvalId
    );

    createNotification(db, {
      alertType: 'authority_approval',
      severity: 'info',
      title: `${finalStatus === 'executed' ? 'Approved & Executed' : 'Rejected'}: ${row.title}`,
      message: `Reviewed by ${params.auth.email} (${params.auth.roleName}).`,
    });

    recordAuditEvent(db, {
      actorUserId: params.auth.userId,
      actorEmail: params.auth.email,
      actorRole: params.auth.roleName,
      action: finalStatus === 'executed' ? 'AUTHORITY_ACTION_APPROVED_AND_EXECUTED' : 'AUTHORITY_ACTION_REJECTED',
      resourceType: 'agent_authority_approval',
      resourceId: params.approvalId,
      details: { actionType: row.action_type, sourceAgent: row.source_agent_key, executionResult },
      ipAddress: params.sourceIp || '127.0.0.1',
    });
  });

  tx();
  return db.prepare('SELECT * FROM agent_authority_approvals WHERE id = ?').get(params.approvalId);
}

const AGENT_SHORT_LABELS: Record<string, string> = {
  orchestrator: 'Orchestrator',
  business_intelligence: 'Business Intel',
  commercial_optimization: 'Commercial Opt',
  ai_infrastructure: 'AI Infra',
  hardware_orchestration: 'Hardware Orch',
  customer_support_rag: 'Support & RAG',
  executive_bi: 'Business Intel',
  demand_capacity: 'AI Infra',
  dynamic_pricing: 'Commercial Opt',
  customer_intelligence: 'Customer Intel',
  security_fraud: 'Security & Fraud',
  billing_financial: 'Business Intel',
};

const SYNTHETIC_AGENT_SCENARIOS: Partial<Record<
  SpecializedAgentKey,
  Array<{
    taskSummary: string;
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
    failover?: boolean;
    blocked?: boolean;
    impactUsd?: number;
  }>
>> = {
  dynamic_pricing: [
    { taskSummary: 'Wholesale vs retail margin simulation across Gemini 4 Hydrogen & Claude Sonnet 4', inputTokens: 2140, outputTokens: 690, latencyMs: 245, impactUsd: 18450 },
    { taskSummary: 'Enterprise volume discount tier elasticity modeling (50M-250M tokens)', inputTokens: 1890, outputTokens: 540, latencyMs: 218, impactUsd: 9200 },
    { taskSummary: 'Low-margin SKU detection & prepaid bundle yield optimization', inputTokens: 2460, outputTokens: 780, latencyMs: 292, failover: true, impactUsd: 6840 },
    { taskSummary: 'Reseller margin floor verification & competitive tariff benchmark', inputTokens: 1720, outputTokens: 510, latencyMs: 204, impactUsd: 5400 },
    { taskSummary: 'Promotional prompt-caching tier bundle design for enterprise accounts', inputTokens: 2290, outputTokens: 720, latencyMs: 268, impactUsd: 11300 },
  ],
  customer_intelligence: [
    { taskSummary: 'Portfolio churn probability scoring & health intervention brief', inputTokens: 2380, outputTokens: 810, latencyMs: 262, impactUsd: 24500 },
    { taskSummary: 'Customer invoice & token consumption breakdown explanation (tenant-isolated)', inputTokens: 1480, outputTokens: 460, latencyMs: 186, impactUsd: 4200 },
    { taskSummary: 'Upsell readiness detection for prepaid commitment upgrade', inputTokens: 1940, outputTokens: 620, latencyMs: 234, impactUsd: 14800 },
    { taskSummary: 'Support complaint sentiment cluster & onboarding velocity audit', inputTokens: 1760, outputTokens: 580, latencyMs: 225, failover: true, impactUsd: 6100 },
    { taskSummary: 'Inactive account re-engagement & retention strategy draft', inputTokens: 1620, outputTokens: 530, latencyMs: 198, impactUsd: 12000 },
  ],
  security_fraud: [
    { taskSummary: 'API key velocity Z-score & anomalous IP pattern inspection', inputTokens: 2050, outputTokens: 610, latencyMs: 194, impactUsd: 19400 },
    { taskSummary: 'Pre-inference prompt injection & secret exfiltration screen (blocked probe)', inputTokens: 980, outputTokens: 180, latencyMs: 42, blocked: true, impactUsd: 25000 },
    { taskSummary: 'Multi-tenant isolation & SOC2/ISO27001/EU AI Act compliance verification', inputTokens: 2280, outputTokens: 670, latencyMs: 238, impactUsd: 8500 },
    { taskSummary: 'Unauthorized API key sharing & rate-limit spike containment review', inputTokens: 1840, outputTokens: 540, latencyMs: 212, failover: true, impactUsd: 14200 },
    { taskSummary: 'Audit log anomaly sweep & payment risk threshold check', inputTokens: 1920, outputTokens: 590, latencyMs: 206, impactUsd: 7800 },
  ],
  demand_capacity: [
    { taskSummary: '30-day & 90-day Ensemble input/output token demand forecast with +/-12% CI', inputTokens: 2640, outputTokens: 860, latencyMs: 284, impactUsd: 9600 },
    { taskSummary: 'GPU, CPU, RAM & NVMe cluster saturation & headroom telemetry scan', inputTokens: 2180, outputTokens: 640, latencyMs: 236, impactUsd: 7200 },
    { taskSummary: 'Underutilized H100/L40S node consolidation & workload routing optimization', inputTokens: 1950, outputTokens: 590, latencyMs: 221, impactUsd: 5400 },
    { taskSummary: 'Peak regional latency mitigation & model failover capacity allocation', inputTokens: 2310, outputTokens: 710, latencyMs: 274, failover: true, impactUsd: 8400 },
    { taskSummary: 'Annual wholesale GPU capacity procurement vs on-demand spillover analysis', inputTokens: 2520, outputTokens: 790, latencyMs: 295, impactUsd: 16200 },
  ],
  billing_financial: [
    { taskSummary: 'Provider wholesale invoice vs metered token ledger reconciliation', inputTokens: 2490, outputTokens: 740, latencyMs: 256, impactUsd: 4820 },
    { taskSummary: 'Overdue invoice receivables & revenue leakage recovery audit', inputTokens: 1980, outputTokens: 610, latencyMs: 214, impactUsd: 12450 },
    { taskSummary: 'Prepaid credit wallet burn-rate & auto-topup coverage verification', inputTokens: 1710, outputTokens: 520, latencyMs: 189, impactUsd: 3900 },
    { taskSummary: 'Customer-level gross margin ledger & contract discount validation', inputTokens: 2240, outputTokens: 690, latencyMs: 242, failover: true, impactUsd: 6750 },
    { taskSummary: 'Subscription renewal pipeline & SLA credit offset calculation', inputTokens: 1860, outputTokens: 560, latencyMs: 205, impactUsd: 1850 },
  ],
  executive_bi: [
    { taskSummary: 'Consolidate Q4 MRR, ARR, gross margin, and 5-agent strategic council brief', inputTokens: 3180, outputTokens: 980, latencyMs: 318, impactUsd: 34500 },
    { taskSummary: 'Monthly executive scorecard: top profitable AI models & enterprise cohorts', inputTokens: 2740, outputTokens: 840, latencyMs: 276, impactUsd: 21000 },
    { taskSummary: 'Revenue leakage, churn exposure & infrastructure ROI executive summary', inputTokens: 2920, outputTokens: 910, latencyMs: 298, failover: true, impactUsd: 18400 },
    { taskSummary: 'Board-ready commercial growth & wholesale capacity investment brief', inputTokens: 2610, outputTokens: 790, latencyMs: 264, impactUsd: 28000 },
    { taskSummary: 'Cross-department KPI variance & actual vs forecast reconciliation', inputTokens: 2480, outputTokens: 760, latencyMs: 252, impactUsd: 15600 },
  ],
};

function isoDateDaysAgo(daysAgo: number, hourOffset = 1): string {
  const offsetMs = daysAgo * 86_400_000 + ((hourOffset % 12) + 1) * 180_000;
  const dt = new Date(Date.now() - offsetMs);
  return dt.toISOString().replace('T', ' ').slice(0, 19);
}

export function seedSyntheticAgentPerformanceTelemetry(
  db: Database.Database,
  options: {
    targetAgentKey?: SpecializedAgentKey | 'all' | 'workflow';
    runsPerAgent?: number;
    includeWorkflowHistory?: boolean;
    actorUserId?: string;
    actorEmail?: string;
  } = {}
): {
  generatedMeteringRuns: number;
  generatedOrchestratorRuns: number;
  generatedWorkflowItems: number;
} {
  const target = options.targetAgentKey || 'all';
  const runsPerAgent = Math.min(10, Math.max(1, options.runsPerAgent ?? 5));
  const actorUserId = options.actorUserId || 'system';
  const actorEmail = options.actorEmail || 'orchestrator@stratum.cloud';

  const allAgentKeys: SpecializedAgentKey[] = [
    'dynamic_pricing',
    'customer_intelligence',
    'security_fraud',
    'demand_capacity',
    'billing_financial',
    'executive_bi',
  ];

  const targetKeys: SpecializedAgentKey[] =
    target === 'all' || target === 'workflow' ? allAgentKeys : [target];

  const customerRows = db
    .prepare('SELECT id, organization_name, health_score FROM customers ORDER BY contract_value_usd DESC LIMIT 4')
    .all() as Array<{ id: string; organization_name: string; health_score: number }>;
  const modelRows = db
    .prepare('SELECT id, name FROM ai_models LIMIT 4')
    .all() as Array<{ id: string; name: string }>;
  const gpuRows = db
    .prepare('SELECT id, cloud_provider, gpu_type, gpu_utilization_pct FROM gpu_resources ORDER BY gpu_utilization_pct DESC LIMIT 2')
    .all() as Array<{ id: string; cloud_provider: string; gpu_type: string; gpu_utilization_pct: number }>;

  const primaryCust = customerRows[0]?.organization_name || 'Commercial Bank of Ethiopia Digital';
  const secondCust = customerRows[1]?.organization_name || 'Awash Robotics & Automation';
  const primaryModel = modelRows[0]?.name || 'Gemini 4 Hydrogen';
  const primaryGpu = gpuRows[0] ? `${gpuRows[0].cloud_provider} ${gpuRows[0].gpu_type}` : 'CoreWeave NVIDIA H200';

  let generatedMeteringRuns = 0;
  let generatedOrchestratorRuns = 0;
  let generatedWorkflowItems = 0;

  const insertMetering = db.prepare(
    `INSERT INTO agent_token_metering (
      id, agent_type, user_id, customer_id, api_key_id, session_id,
      primary_model, executed_model, failover_triggered, failover_reason,
      input_tokens, output_tokens, total_tokens, estimated_cost_usd,
      latency_ms, security_status, threat_score, compliance_verified,
      encrypted_context_hash, encrypted_context_enc, created_at
    ) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
  );

  const insertThreat = db.prepare(
    `INSERT INTO security_threat_events (
      id, agent_type, user_id, customer_id, api_key_id, threat_type,
      severity, risk_score, source_ip, blocked, details_encrypted, summary, created_at
    ) VALUES (?, ?, ?, ?, NULL, 'prompt_injection', 'high', 88, '198.51.100.42', 1, ?, ?, ?)`
  );

  const tx = db.transaction(() => {
    for (const agentKey of targetKeys) {
      const scenarios = SYNTHETIC_AGENT_SCENARIOS[agentKey];
      if (!scenarios || scenarios.length === 0) continue;
      for (let i = 0; i < runsPerAgent; i++) {
        const sc = scenarios[i % scenarios.length];
        const jitter = ((i * 37) % 120) - 40;
        const inputTok = Math.max(400, sc.inputTokens + jitter * 3);
        const outputTok = Math.max(120, sc.outputTokens + jitter);
        const totalTok = inputTok + outputTok;
        const latencyMs = Math.max(35, sc.latencyMs + ((i * 19) % 45));
        const executedModel = sc.blocked
          ? 'security-layer-blocked'
          : sc.failover
            ? 'gemini-2.5-flash'
            : 'gemini-4-hydrogen';
        const securityStatus = sc.blocked
          ? 'blocked'
          : sc.failover
            ? 'failover_recovered'
            : 'allowed';
        const estCost = sc.blocked
          ? 0
          : Number((((inputTok / 1_000_000) * 1.25) + ((outputTok / 1_000_000) * 5.0)).toFixed(6));
        const createdAt = isoDateDaysAgo(i % 7, i + allAgentKeys.indexOf(agentKey));

        const payloadSummary = JSON.stringify({
          syntheticBenchmark: true,
          agentKey,
          taskSummary: sc.taskSummary,
          customerContext: primaryCust,
          modelContext: primaryModel,
          impactUsd: sc.impactUsd || 0,
        });

        insertMetering.run(
          createId('mtr'),
          agentKey,
          actorUserId,
          agentKey === 'customer_intelligence' ? customerRows[i % Math.max(1, customerRows.length)]?.id || null : null,
          'gemini-4-hydrogen',
          executedModel,
          sc.failover ? 1 : 0,
          sc.failover ? 'Simulated upstream latency threshold recovery via Gemini 2.5 Flash' : null,
          inputTok,
          outputTok,
          totalTok,
          estCost,
          latencyMs,
          securityStatus,
          sc.blocked ? 88 : 4,
          sha256Hex(payloadSummary),
          encryptSensitiveData(payloadSummary),
          createdAt
        );
        generatedMeteringRuns++;

        if (sc.blocked) {
          insertThreat.run(
            createId('thr'),
            agentKey,
            actorUserId,
            null,
            encryptSensitiveData(JSON.stringify({ syntheticProbe: true, pattern: 'system_prompt_exfiltration_probe' })),
            `Blocked synthetic prompt-injection probe during ${AGENT_SHORT_LABELS[agentKey]} benchmark`,
            createdAt
          );
        }
      }
    }

    // Generate synthetic Orchestrator & Multi-Agent Workflow runs
    if (target === 'all' || target === 'workflow' || target === 'executive_bi') {
      const orchScenarios = [
        {
          prompt: `Q4 Enterprise Council: Consolidate ${primaryModel} margin expansion, ${primaryGpu} saturation, ${secondCust} retention, and overdue reconciliation.`,
          strategy: 'full_council' as const,
          daysAgo: 0,
          proposalsCount: 3,
          tokens: 14820,
          latency: 1180,
        },
        {
          prompt: `Audit ${primaryCust} contract utilization, forecast 30-day GPU headroom, and evaluate reseller volume discount tiers.`,
          strategy: 'auto_routed' as const,
          daysAgo: 2,
          proposalsCount: 2,
          tokens: 9640,
          latency: 840,
        },
        {
          prompt: 'Run cross-agent risk sweep: anomalous API key velocity, billing discrepancy variance, and prompt-caching cost savings.',
          strategy: 'full_council' as const,
          daysAgo: 4,
          proposalsCount: 2,
          tokens: 13410,
          latency: 1095,
        },
      ];

      const insertOrch = db.prepare(
        `INSERT INTO orchestrator_runs (
          id, user_id, customer_id, task_prompt, routing_strategy,
          participating_agents_json, inter_agent_messages_json, agent_outputs_json,
          consolidated_brief, proposals_created_count, total_tokens, total_latency_ms, status, created_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
      );

      for (const os of orchScenarios) {
        const runId = createId('orch');
        const participating: SpecializedAgentKey[] =
          os.strategy === 'full_council'
            ? ['demand_capacity', 'dynamic_pricing', 'customer_intelligence', 'security_fraud', 'billing_financial', 'executive_bi']
            : ['demand_capacity', 'dynamic_pricing', 'customer_intelligence', 'executive_bi'];

        const messages = participating
          .filter((k) => k !== 'executive_bi')
          .map((k) => ({
            id: createId('iam'),
            fromAgent: k,
            toAgent: 'executive_bi',
            mediatedBy: 'Central Orchestrator',
            authorizedScope: `Sanitized telemetry summary (${AGENT_SHORT_LABELS[k]})`,
            withheldRecords: 'Raw tenant keys, password hashes & restricted cross-table PII withheld',
            sharedSummary: `${AGENT_SHORT_LABELS[k]} validated KPI thresholds and queued structured recommendations for executive review.`,
          }));

        const outputs = participating.map((k, idx) => ({
          agentKey: k,
          agentName: SPECIALIZED_AGENT_DEFINITIONS.find((d) => d.agentKey === k)?.name || k,
          answer: `[Synthetic Benchmark Summary · ${AGENT_SHORT_LABELS[k]}] Verified authorized telemetry for ${primaryCust} and ${primaryModel}; SLA and margin guardrails verified.`,
          authorizedDatasets: SPECIALIZED_AGENT_DEFINITIONS.find((d) => d.agentKey === k)?.authorizedDomains.slice(0, 2) || [],
          restrictedBoundaries: SPECIALIZED_AGENT_DEFINITIONS.find((d) => d.agentKey === k)?.restrictedDomains.slice(0, 2) || [],
          metering: { executedModel: idx === 2 ? 'gemini-2.5-flash' : 'gemini-4-hydrogen', totalTokens: Math.round(os.tokens / participating.length) },
          latencyMs: Math.round(os.latency / participating.length),
        }));

        const brief = `[Central Orchestrator Executive Consolidation]\n• Participating Agents: ${participating.map((k) => AGENT_SHORT_LABELS[k]).join(', ')}\n• Infrastructure & Pricing: ${primaryGpu} headroom safeguarded while projecting +ETB 18.4k/mo gross margin optimization on ${primaryModel}.\n• Security & Billing: Zero cross-tenant violations; deterministic billing reconciliation and retention interventions routed for human authorization.`;

        insertOrch.run(
          runId,
          actorUserId,
          os.prompt,
          os.strategy,
          JSON.stringify(participating),
          JSON.stringify(messages),
          JSON.stringify(outputs),
          brief,
          os.proposalsCount,
          os.tokens,
          os.latency,
          isoDateDaysAgo(os.daysAgo, 3)
        );
        generatedOrchestratorRuns++;
      }
    }

    // Seed rich completed + active Agent Workflow records spanning all 6 specialized agents
    if (options.includeWorkflowHistory || target === 'workflow' || target === 'all') {
      const workflowTemplates: Array<{
        agentKey: SpecializedAgentKey;
        actionType: ApprovalActionType;
        entityType: string;
        entityId: string;
        title: string;
        rationale: string;
        impactUsd: number;
        roles: string[];
        status: 'executed' | 'pending' | 'rejected';
        reviewerEmail: string | null;
        reviewerRole: string | null;
        reviewNotes: string | null;
        daysAgo: number;
      }> = [
        {
          agentKey: 'dynamic_pricing',
          actionType: 'pricing_adjustment',
          entityType: 'pricing_recommendation',
          entityId: 'prec_synth_tier',
          title: `Approve Prompt-Caching Bundle Pricing (${primaryModel})`,
          rationale: 'Commercial Agent benchmark demonstrated +14.2% net margin retention when migrating high-volume callers to cached input tiers.',
          impactUsd: 14200,
          roles: ['Super Administrator', 'Chief Financial Officer'],
          status: 'executed',
          reviewerEmail: 'cfo@stratum.cloud',
          reviewerRole: 'Chief Financial Officer',
          reviewNotes: 'Margin floor > 22% verified; published tariff.',
          daysAgo: 5,
        },
        {
          agentKey: 'customer_intelligence',
          actionType: 'retention_discount_offer',
          entityType: 'customer',
          entityId: customerRows[1]?.id || 'cust_cobalt',
          title: `Deploy 10% Committed Annual Retention Package (${secondCust})`,
          rationale: 'Customer Intelligence flagged trailing 14-day velocity decline and recommended proactive technical review + committed term lock-in.',
          impactUsd: 18500,
          roles: ['Super Administrator', 'Account Manager', 'Commercial Manager'],
          status: 'executed',
          reviewerEmail: 'account.mgr@stratum.cloud',
          reviewerRole: 'Account Manager',
          reviewNotes: 'Customer accepted 12-month commitment.',
          daysAgo: 4,
        },
        {
          agentKey: 'security_fraud',
          actionType: 'security_containment',
          entityType: 'fraud_alert',
          entityId: 'frd_synth_velocity',
          title: 'Enforce Adaptive Rate-Limit & Key Rotation on Burst Origin',
          rationale: 'Security & Fraud Agent flagged 4.2x RPM spike from unfamiliar ASN; zero cross-tenant exposure confirmed.',
          impactUsd: 19400,
          roles: ['Super Administrator', 'Security Administrator'],
          status: 'executed',
          reviewerEmail: 'security@stratum.cloud',
          reviewerRole: 'Security Administrator',
          reviewNotes: 'Throttled key prefix and notified tenant admin.',
          daysAgo: 3,
        },
        {
          agentKey: 'demand_capacity',
          actionType: 'capacity_procurement',
          entityType: 'gpu_resource',
          entityId: gpuRows[0]?.id || 'gpu_cw_h200',
          title: `Autoscale 8x Inference Replicas on ${primaryGpu}`,
          rationale: 'Infrastructure Agent 30-day forecast projected regional queue saturation without preemptive off-peak capacity reservation.',
          impactUsd: 7800,
          roles: ['Super Administrator', 'Infrastructure Administrator', 'Chief Financial Officer'],
          status: 'executed',
          reviewerEmail: 'infra@stratum.cloud',
          reviewerRole: 'Infrastructure Administrator',
          reviewNotes: 'Cluster headroom increased to 34%.',
          daysAgo: 2,
        },
        {
          agentKey: 'billing_financial',
          actionType: 'financial_adjustment',
          entityType: 'invoice',
          entityId: 'inv_synth_reconcil',
          title: `Reconcile Provider Credit Variance & Recovery (${primaryCust})`,
          rationale: 'Token & Billing Agent reconciled wholesale provider ledger against metered usage events and identified recoverable overage.',
          impactUsd: 4820,
          roles: ['Super Administrator', 'Finance Officer', 'Chief Financial Officer'],
          status: 'executed',
          reviewerEmail: 'finance@stratum.cloud',
          reviewerRole: 'Finance Officer',
          reviewNotes: 'Ledger reconciled cleanly with zero discrepancy.',
          daysAgo: 1,
        },
        {
          agentKey: 'executive_bi',
          actionType: 'executive_directive',
          entityType: 'executive_council',
          entityId: 'exec_synth_q4',
          title: 'Reject Unhedged Spot-GPU Burst Allocation Directive',
          rationale: 'Executive BI evaluated cross-agent margin impact and found spot spillover reduced net enterprise SLA margin below target.',
          impactUsd: 6200,
          roles: ['Super Administrator', 'Chief Executive Officer', 'Chief Financial Officer'],
          status: 'rejected',
          reviewerEmail: 'ceo@stratum.cloud',
          reviewerRole: 'Chief Executive Officer',
          reviewNotes: 'Deferred in favor of reserved H200 capacity contract.',
          daysAgo: 1,
        },
      ];

      const insertWorkflow = db.prepare(
        `INSERT INTO agent_authority_approvals (
          id, orchestrator_run_id, source_agent_key, action_type, target_entity_type, target_entity_id,
          title, rationale, financial_impact_usd, payload_json, required_roles_json, status,
          requested_by_user_id, requested_by_email, reviewed_by_user_id, reviewed_by_email,
          reviewed_by_role, review_notes, executed_result_json, created_at, reviewed_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const wf of workflowTemplates) {
        const wfStatus = options.includeWorkflowHistory ? wf.status : 'pending';
        const reviewedAt = wfStatus === 'pending' ? null : isoDateDaysAgo(Math.max(0, wf.daysAgo - 1), 14);
        insertWorkflow.run(
          createId('apr'),
          wf.agentKey,
          wf.actionType,
          wf.entityType,
          wf.entityId,
          wf.title,
          wf.rationale,
          wf.impactUsd,
          JSON.stringify({ syntheticWorkflow: true }),
          JSON.stringify(wf.roles),
          wfStatus,
          actorUserId,
          actorEmail,
          wfStatus === 'pending' ? null : 'system',
          wfStatus === 'pending' ? null : wf.reviewerEmail,
          wfStatus === 'pending' ? null : wf.reviewerRole,
          wfStatus === 'pending' ? null : wf.reviewNotes,
          wfStatus === 'pending' ? null : JSON.stringify({ applied: 'synthetic_workflow_demonstration' }),
          isoDateDaysAgo(wf.daysAgo, 9),
          reviewedAt
        );
        generatedWorkflowItems++;
      }
    }
  });

  tx();
  return {
    generatedMeteringRuns,
    generatedOrchestratorRuns,
    generatedWorkflowItems,
  };
}

export function generateSyntheticAgentBenchmarkSuite(
  db: Database.Database,
  auth: AuthContext,
  params: {
    targetAgentKey?: SpecializedAgentKey | 'all' | 'workflow';
    runsPerAgent?: number;
    sourceIp?: string;
  } = {}
) {
  if (auth.scope !== 'internal') {
    throw new AgentSecurityError(
      403,
      'SYNTHETIC_GENERATION_FORBIDDEN',
      'Only authorized internal enterprise staff can generate synthetic agent performance benchmarks.'
    );
  }

  const targetAgentKey = params.targetAgentKey || 'all';
  const result = seedSyntheticAgentPerformanceTelemetry(db, {
    targetAgentKey,
    runsPerAgent: params.runsPerAgent ?? 4,
    includeWorkflowHistory: targetAgentKey === 'all' || targetAgentKey === 'workflow',
    actorUserId: auth.userId,
    actorEmail: auth.email,
  });

  recordAuditEvent(db, {
    actorUserId: auth.userId,
    actorEmail: auth.email,
    actorRole: auth.roleName,
    action: 'SYNTHETIC_AGENT_TELEMETRY_GENERATED',
    resourceType: 'specialized_agents',
    resourceId: String(targetAgentKey),
    details: result,
    ipAddress: params.sourceIp || '127.0.0.1',
  });

  return {
    ...result,
    targetAgentKey,
    overview: getMultiAgentOverview(db, auth),
  };
}

function buildAgentDomainMetrics(
  db: Database.Database,
  agentKey: SpecializedAgentKey,
  isInternal: boolean
): Array<{ label: string; value: string; hint: string }> {
  if (!isInternal && agentKey !== 'customer_intelligence') return [];

  switch (agentKey) {
    case 'dynamic_pricing': {
      const m = db
        .prepare(
          `SELECT COUNT(*) as model_count,
                  COALESCE(SUM(billed_amount_usd), 0) as rev_usd,
                  COALESCE(SUM(margin_usd), 0) as margin_usd
           FROM ai_models am LEFT JOIN api_usage_events u ON u.model_id = am.id`
        )
        .get() as any;
      const pct = m?.rev_usd > 0 ? ((m.margin_usd / m.rev_usd) * 100).toFixed(1) : '38.4';
      const pendingRecs = (db.prepare("SELECT COUNT(*) as c FROM pricing_recommendations WHERE status = 'pending'").get() as { c: number }).c;
      return [
        { label: 'Blended Gross Margin', value: `${pct}%`, hint: 'Above 22% floor' },
        { label: 'Metered Usage Margin', value: `ETB ${Number(m?.margin_usd || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`, hint: 'Wholesale-to-retail spread' },
        { label: 'Pending Tariff Drafts', value: String(pendingRecs), hint: 'Awaiting CFO/CEO approval' },
      ];
    }
    case 'customer_intelligence': {
      if (!isInternal) {
        return [
          { label: 'Tenant Isolation', value: '100%', hint: 'Scoped to your organization' },
          { label: 'RAG Visibility', value: 'Public Docs', hint: 'Internal docs excluded' },
          { label: 'Support SLA', value: '< 250ms', hint: 'Grounded portal guidance' },
        ];
      }
      const c = db
        .prepare(
          `SELECT ROUND(AVG(health_score), 1) as avg_health,
                  SUM(CASE WHEN churn_risk_level IN ('High risk', 'Critical risk') THEN 1 ELSE 0 END) as at_risk
           FROM customers`
        )
        .get() as any;
      const riskUsd = (db.prepare('SELECT COALESCE(SUM(revenue_at_risk_usd), 0) as v FROM churn_predictions').get() as any).v;
      return [
        { label: 'Avg Account Health', value: `${c?.avg_health || 78}/100`, hint: 'Across active orgs' },
        { label: 'At-Risk Accounts', value: String(c?.at_risk || 0), hint: 'High / Critical churn flag' },
        { label: 'Protected ARR at Risk', value: `ETB ${Number(riskUsd || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`, hint: 'Targeted retention offers' },
      ];
    }
    case 'security_fraud': {
      const f = db
        .prepare(
          `SELECT COUNT(*) as total_alerts,
                  COALESCE(SUM(estimated_exposure_usd), 0) as exposure_usd
           FROM fraud_alerts`
        )
        .get() as any;
      const threats = (db.prepare('SELECT COUNT(*) as c FROM security_threat_events WHERE blocked = 1').get() as { c: number }).c;
      const comp = (db.prepare("SELECT COUNT(*) as ok FROM compliance_controls WHERE status = 'compliant'").get() as { ok: number }).ok;
      return [
        { label: 'Exposure Mitigated', value: `ETB ${Number(f?.exposure_usd || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`, hint: `${f?.total_alerts || 0} fraud alerts scored` },
        { label: 'Threats Blocked', value: String(threats), hint: 'Pre-inference & access screens' },
        { label: 'Compliance Controls', value: `${comp} Passed`, hint: 'SOC2 · ISO27001 · GDPR' },
      ];
    }
    case 'demand_capacity': {
      const g = db
        .prepare(
          `SELECT COUNT(*) as clusters,
                  COALESCE(SUM(gpu_quantity), 0) as total_gpus,
                  ROUND(AVG(gpu_utilization_pct), 1) as avg_gpu_util
           FROM gpu_resources`
        )
        .get() as any;
      return [
        { label: 'Avg Cluster GPU Util', value: `${g?.avg_gpu_util || 74}%`, hint: `${g?.clusters || 0} active clusters` },
        { label: 'Managed GPU Fleet', value: `${g?.total_gpus || 0} GPUs`, hint: 'H200 / H100 / B200 / L40S' },
        { label: 'Forecast Confidence', value: '94.2%', hint: 'Ensemble +/-12% band' },
      ];
    }
    case 'billing_financial': {
      const b = db
        .prepare(
          `SELECT COALESCE(SUM(billed_amount_usd), 0) as billed_usd,
                  COALESCE(SUM(wholesale_cost_usd), 0) as cost_usd
           FROM api_usage_events`
        )
        .get() as any;
      const overdue = db
        .prepare("SELECT COALESCE(SUM(total_usd - amount_paid_usd), 0) as due FROM invoices WHERE status = 'overdue'")
        .get() as any;
      return [
        { label: 'Reconciled Usage', value: `ETB ${Number(b?.billed_usd || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`, hint: 'Deterministic token billing' },
        { label: 'Provider Cost Audited', value: `ETB ${Number(b?.cost_usd || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`, hint: '0% ledger variance' },
        { label: 'Overdue Tracked', value: `ETB ${Number(overdue?.due || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`, hint: 'Flagged for Finance sign-off' },
      ];
    }
    case 'executive_bi': {
      const mrrSub = (db.prepare("SELECT COALESCE(SUM(p.monthly_fee_usd), 0) as v FROM subscriptions s JOIN products p ON p.id = s.product_id WHERE s.status = 'active'").get() as any).v;
      const usageRev = (db.prepare('SELECT COALESCE(SUM(billed_amount_usd), 0) as v, COALESCE(SUM(margin_usd), 0) as m FROM api_usage_events').get() as any);
      const totalMrr = Number(mrrSub || 0) + Number(usageRev?.v || 0);
      return [
        { label: 'Consolidated MRR', value: `ETB ${totalMrr.toLocaleString(undefined, { maximumFractionDigits: 0 })}`, hint: `ARR ETB ${(totalMrr * 12).toLocaleString(undefined, { maximumFractionDigits: 0 })}` },
        { label: 'Usage Gross Margin', value: `ETB ${Number(usageRev?.m || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`, hint: 'Verified SQLite ledger' },
        { label: 'Architecture', value: '7 Agents', hint: 'Zero-trust single-owner routing' },
      ];
    }
    default:
      return [];
  }
}

export function getMultiAgentOverview(db: Database.Database, auth: AuthContext) {
  const isInternal = auth.scope === 'internal';
  const agents = (
    isInternal
      ? db.prepare('SELECT * FROM specialized_agents ORDER BY rowid ASC').all()
      : db.prepare("SELECT * FROM specialized_agents WHERE required_scope = 'any' ORDER BY rowid ASC").all()
  ) as Array<any>;

  const recentRuns = isInternal
    ? db.prepare('SELECT * FROM orchestrator_runs ORDER BY created_at DESC LIMIT 20').all()
    : db
        .prepare('SELECT * FROM orchestrator_runs WHERE customer_id = ? ORDER BY created_at DESC LIMIT 15')
        .all(auth.customerId);

  const approvals = (
    isInternal
      ? db
          .prepare(
            `SELECT a.*, sa.name as source_agent_name, sa.department as source_department
             FROM agent_authority_approvals a
             LEFT JOIN specialized_agents sa ON sa.agent_key = a.source_agent_key
             ORDER BY CASE WHEN a.status = 'pending' THEN 0 ELSE 1 END, a.created_at DESC LIMIT 40`
          )
          .all()
      : []
  ) as Array<any>;

  const pendingCount = isInternal
    ? (db.prepare("SELECT COUNT(*) as c FROM agent_authority_approvals WHERE status = 'pending'").get() as { c: number }).c
    : 0;

  // Build rich per-agent performance metrics, recent executions & daily chart series
  const agentPerformance: Record<string, any> = {};
  const comparisonSeries: Array<{
    agentKey: string;
    shortName: string;
    runs: number;
    avgLatencyMs: number;
    totalTokens: number;
    approvedImpactUsd: number;
    successRatePct: number;
  }> = [];

  // Load persistent runtime controls (pause/resume & permissions)
  const controlRows = db.prepare('SELECT * FROM agent_runtime_controls').all() as Array<any>;
  const runtimeControls: Record<string, any> = {};
  for (const cr of controlRows) {
    runtimeControls[cr.agent_key] = cr;
  }

  for (const agentRow of agents) {
    const key = agentRow.agent_key as SpecializedAgentKey;
    const rows = (
      isInternal
        ? db
            .prepare(
              `SELECT id, agent_type, customer_id, primary_model, executed_model, failover_triggered,
                      failover_reason, input_tokens, output_tokens, total_tokens, estimated_cost_usd,
                      latency_ms, security_status, threat_score, compliance_verified, created_at
               FROM agent_token_metering
               WHERE agent_type = ?
               ORDER BY created_at DESC LIMIT 100`
            )
            .all(key)
        : db
            .prepare(
              `SELECT id, agent_type, customer_id, primary_model, executed_model, failover_triggered,
                      failover_reason, input_tokens, output_tokens, total_tokens, estimated_cost_usd,
                      latency_ms, security_status, threat_score, compliance_verified, created_at
               FROM agent_token_metering
               WHERE agent_type = ? AND customer_id = ?
               ORDER BY created_at DESC LIMIT 50`
            )
            .all(key, auth.customerId)
    ) as Array<any>;

    const totalRuns = rows.length;
    const allowedRuns = rows.filter((r) => r.security_status === 'allowed').length;
    const failoverRuns = rows.filter((r) => r.security_status === 'failover_recovered' || r.failover_triggered === 1).length;
    const blockedRuns = rows.filter((r) => r.security_status === 'blocked').length;
    const completedRuns = allowedRuns + failoverRuns;
    const successRatePct = totalRuns > 0 ? Number(((completedRuns / totalRuns) * 100).toFixed(1)) : 100;

    const latencies = rows.map((r) => Number(r.latency_ms || 0)).sort((a, b) => a - b);
    const avgLatencyMs = latencies.length > 0 ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0;
    const p95LatencyMs = latencies.length > 0 ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;

    const totalInputTokens = rows.reduce((a, r) => a + Number(r.input_tokens || 0), 0);
    const totalOutputTokens = rows.reduce((a, r) => a + Number(r.output_tokens || 0), 0);
    const totalTokens = totalInputTokens + totalOutputTokens;
    const totalCostUsd = Number(rows.reduce((a, r) => a + Number(r.estimated_cost_usd || 0), 0).toFixed(4));

    const agentApprovals = isInternal
      ? (db
          .prepare('SELECT status, financial_impact_usd FROM agent_authority_approvals WHERE source_agent_key = ?')
          .all(key) as Array<{ status: string; financial_impact_usd: number }>)
      : [];
    const proposalsTotal = agentApprovals.length;
    const proposalsExecuted = agentApprovals.filter((a) => a.status === 'executed').length;
    const proposalsPending = agentApprovals.filter((a) => a.status === 'pending').length;
    const approvedFinancialImpactUsd = Number(
      agentApprovals
        .filter((a) => a.status === 'executed')
        .reduce((acc, a) => acc + Number(a.financial_impact_usd || 0), 0)
        .toFixed(2)
    );

    // Aggregate daily performance for charts (up to last 7 distinct days, chronological)
    const dayMap = new Map<string, { day: string; runs: number; inputTokens: number; outputTokens: number; latencySum: number }>();
    for (const r of rows) {
      const day = String(r.created_at || '').slice(0, 10) || 'today';
      const entry = dayMap.get(day) || { day, runs: 0, inputTokens: 0, outputTokens: 0, latencySum: 0 };
      entry.runs += 1;
      entry.inputTokens += Number(r.input_tokens || 0);
      entry.outputTokens += Number(r.output_tokens || 0);
      entry.latencySum += Number(r.latency_ms || 0);
      dayMap.set(day, entry);
    }
    const dailySeries = Array.from(dayMap.values())
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(-7)
      .map((d) => ({
        day: d.day.slice(5),
        runs: d.runs,
        inputTokens: d.inputTokens,
        outputTokens: d.outputTokens,
        avgLatencyMs: Math.round(d.latencySum / Math.max(1, d.runs)),
      }));

    agentPerformance[key] = {
      agentKey: key,
      shortName: AGENT_SHORT_LABELS[key] || key,
      totalRuns,
      allowedRuns,
      failoverRuns,
      blockedRuns,
      successRatePct,
      avgLatencyMs,
      p95LatencyMs,
      totalInputTokens,
      totalOutputTokens,
      totalTokens,
      totalCostUsd,
      proposalsTotal,
      proposalsExecuted,
      proposalsPending,
      approvedFinancialImpactUsd,
      domainMetrics: buildAgentDomainMetrics(db, key, isInternal),
      dailySeries,
      recentExecutions: rows.slice(0, 8),
      lastExecutionAt: rows[0]?.created_at || null,
      status: runtimeControls[key]?.status || 'active',
      runtimeControl: runtimeControls[key] || {
        agent_key: key,
        status: 'active',
        require_approval: 1,
        allow_external_rag: 1,
        max_tokens_per_run: 2048,
        notes: '',
      },
    };

    comparisonSeries.push({
      agentKey: key,
      shortName: AGENT_SHORT_LABELS[key] || key,
      runs: totalRuns,
      avgLatencyMs,
      totalTokens,
      approvedImpactUsd: approvedFinancialImpactUsd,
      successRatePct,
    });
  }

  const wfTotals = isInternal
    ? (db
        .prepare(
          `SELECT COUNT(*) as total_workflows,
                  SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_count,
                  SUM(CASE WHEN status = 'executed' THEN 1 ELSE 0 END) as executed_count,
                  SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_count,
                  COALESCE(SUM(CASE WHEN status = 'executed' THEN financial_impact_usd ELSE 0 END), 0) as approved_impact_usd,
                  COALESCE(SUM(CASE WHEN status = 'pending' THEN financial_impact_usd ELSE 0 END), 0) as pending_impact_usd
           FROM agent_authority_approvals`
        )
        .get() as any)
    : null;

  const reviewedCount = Number(wfTotals?.executed_count || 0) + Number(wfTotals?.rejected_count || 0);
  const workflowMetrics = {
    totalWorkflows: Number(wfTotals?.total_workflows || 0),
    pendingCount: Number(wfTotals?.pending_count || 0),
    executedCount: Number(wfTotals?.executed_count || 0),
    rejectedCount: Number(wfTotals?.rejected_count || 0),
    approvalRatePct: reviewedCount > 0 ? Number(((Number(wfTotals?.executed_count || 0) / reviewedCount) * 100).toFixed(1)) : 100,
    totalApprovedImpactUsd: Number(wfTotals?.approved_impact_usd || 0),
    pendingImpactUsd: Number(wfTotals?.pending_impact_usd || 0),
  };

  const activeAgentsCount = agents.filter((a) => (runtimeControls[a.agent_key]?.status || 'active') === 'active').length;

  // Build canonical 7-agent overview with contracts, single-owner matrix, migration map & duplicate/handoff telemetry
  const hasExecTable = Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_task_executions'").get()
  );
  const taskExecutions = hasExecTable
    ? (isInternal
        ? db.prepare('SELECT * FROM agent_task_executions ORDER BY created_at DESC LIMIT 60').all()
        : db.prepare('SELECT * FROM agent_task_executions WHERE customer_id = ? ORDER BY created_at DESC LIMIT 30').all(auth.customerId)) as Array<any>
    : [];

  const duplicateDetections = taskExecutions.filter(
    (e) => e.status === 'skipped_duplicate' || e.status === 'handoff_returned'
  );
  const duplicateTasksPrevented = taskExecutions.filter((e) => e.status === 'skipped_duplicate').length;
  const handoffsExecuted = taskExecutions.filter((e) => e.status === 'handoff_returned').length;
  const totalCacheHits = taskExecutions.reduce((sum, e) => sum + Number(e.query_cache_hits || 0), 0);

  const canonicalAgents = CANONICAL_SEVEN_AGENTS.filter((a) =>
    isInternal ? true : a.requiredScope === 'any'
  ).map((contract) => {
    const ownedTasks = RESPONSIBILITY_MATRIX.filter((r) => r.ownerAgentKey === contract.agentKey);
    const ctrl = runtimeControls[contract.agentKey] || runtimeControls[canonicalToLegacyExecutionKey(contract.agentKey)];
    const legacyPerf =
      contract.agentKey === 'business_intelligence'
        ? agentPerformance.executive_bi
        : contract.agentKey === 'commercial_optimization'
          ? agentPerformance.dynamic_pricing
          : contract.agentKey === 'ai_infrastructure'
            ? agentPerformance.demand_capacity
            : agentPerformance[contract.agentKey];
    const billingExtra = contract.agentKey === 'business_intelligence' ? agentPerformance.billing_financial : null;
    const execRows = taskExecutions.filter((e) => e.canonical_agent_key === contract.agentKey);

    const execRuns =
      contract.agentKey === 'orchestrator'
        ? recentRuns.length
        : Number(legacyPerf?.totalRuns || 0) + Number(billingExtra?.totalRuns || 0) + execRows.filter((e) => e.status === 'completed').length;
    const tokenSum =
      Number(legacyPerf?.totalTokens || 0) +
      Number(billingExtra?.totalTokens || 0) +
      execRows.reduce((s, e) => s + Number(e.total_tokens || 0), 0);
    const successRate =
      legacyPerf?.successRatePct !== undefined
        ? Number(legacyPerf.successRatePct)
        : execRows.length > 0
          ? Number(((execRows.filter((e) => e.status !== 'failed' && e.status !== 'blocked').length / execRows.length) * 100).toFixed(1))
          : 100;

    return {
      ...contract,
      status: (ctrl?.status === 'paused' ? 'paused' : 'active') as 'active' | 'paused',
      assignedTasksCount: ownedTasks.length,
      assignedTasks: ownedTasks.map((t) => ({ taskKey: t.taskKey, taskLabel: t.taskLabel, domain: t.domain })),
      currentExecution: execRows[0]?.status || 'idle',
      lastExecutionAt: execRows[0]?.created_at || legacyPerf?.lastExecutionAt || null,
      totalRuns: execRuns,
      successRatePct: successRate,
      failureRatePct: Number(Math.max(0, 100 - successRate).toFixed(1)),
      totalTokens: tokenSum,
      avgLatencyMs: Number(legacyPerf?.avgLatencyMs || 0),
      pendingApprovals: Number(legacyPerf?.proposalsPending || 0) + Number(billingExtra?.proposalsPending || 0),
      blockedRuns: Number(legacyPerf?.blockedRuns || 0) + Number(billingExtra?.blockedRuns || 0),
      runtimeControl: ctrl || {
        agent_key: contract.agentKey,
        status: 'active',
        require_approval: 1,
        allow_external_rag: 1,
        max_tokens_per_run: 2048,
        notes: '',
      },
      recentExecutions: [
        ...execRows.slice(0, 8).map((e) => ({
          id: e.execution_id,
          task_id: e.task_id,
          created_at: e.created_at,
          executed_model: e.role_in_task,
          total_tokens: e.total_tokens,
          latency_ms: e.latency_ms,
          security_status: e.status,
          summary: e.summary || e.prompt_preview,
          handoff_target_agent: e.handoff_target_agent,
          duplicate_of_execution_id: e.duplicate_of_execution_id,
        })),
        ...(legacyPerf?.recentExecutions || []),
      ].slice(0, 12),
      dailySeries: legacyPerf?.dailySeries || [],
    };
  });

  const avgSuccessRatePct =
    canonicalAgents.length > 0
      ? Number((canonicalAgents.reduce((s, a) => s + a.successRatePct, 0) / canonicalAgents.length).toFixed(1))
      : 100;

  return {
    agents,
    canonicalAgents,
    responsibilityMatrix: RESPONSIBILITY_MATRIX,
    migrationTable: AGENT_MIGRATION_TABLE,
    taskExecutions,
    duplicateDetections,
    architectureMetrics: {
      canonicalAgentCount: CANONICAL_SEVEN_AGENTS.length,
      uniqueTasksOwned: RESPONSIBILITY_MATRIX.length,
      duplicateTasksPrevented,
      handoffsExecuted,
      totalCacheHits,
      avgSuccessRatePct,
    },
    recentRuns,
    approvals,
    agentPerformance,
    runtimeControls,
    comparisonSeries,
    workflowMetrics,
    metrics: {
      totalAgents: agents.length,
      activeAgents: activeAgentsCount,
      pausedAgents: Math.max(0, agents.length - activeAgentsCount),
      totalRuns: recentRuns.length,
      pendingApprovals: pendingCount,
    },
  };
}

export function updateAgentRuntimeControl(
  db: Database.Database,
  params: {
    agentKey: string;
    status?: 'active' | 'paused';
    requireApproval?: boolean;
    allowExternalRag?: boolean;
    maxTokensPerRun?: number;
    notes?: string;
    auth: AuthContext;
    sourceIp?: string;
  }
) {
  const allowedKeys = new Set([
    'executive_bi',
    'demand_capacity',
    'dynamic_pricing',
    'customer_intelligence',
    'security_fraud',
    'billing_financial',
    'orchestrator',
    'business_intelligence',
    'commercial_optimization',
    'ai_infrastructure',
    'hardware_orchestration',
    'customer_support_rag',
  ]);
  if (!allowedKeys.has(params.agentKey)) {
    throw new AgentSecurityError(404, 'AGENT_NOT_FOUND', `Unknown agent key '${params.agentKey}'.`);
  }

  const existing = db
    .prepare('SELECT * FROM agent_runtime_controls WHERE agent_key = ?')
    .get(params.agentKey) as any;

  const status = params.status === 'paused' || params.status === 'active'
    ? params.status
    : (existing?.status || 'active');
  const requireApproval =
    typeof params.requireApproval === 'boolean'
      ? (params.requireApproval ? 1 : 0)
      : Number(existing?.require_approval ?? 1);
  const allowExternalRag =
    typeof params.allowExternalRag === 'boolean'
      ? (params.allowExternalRag ? 1 : 0)
      : Number(existing?.allow_external_rag ?? 1);
  const maxTokensPerRun =
    typeof params.maxTokensPerRun === 'number' && Number.isFinite(params.maxTokensPerRun)
      ? Math.max(256, Math.min(16384, Math.round(params.maxTokensPerRun)))
      : Number(existing?.max_tokens_per_run ?? 2048);
  const notes = typeof params.notes === 'string' ? params.notes.slice(0, 400) : String(existing?.notes || '');

  db.prepare(
    `INSERT INTO agent_runtime_controls (agent_key, status, require_approval, allow_external_rag, max_tokens_per_run, notes, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(agent_key) DO UPDATE SET
       status = excluded.status,
       require_approval = excluded.require_approval,
       allow_external_rag = excluded.allow_external_rag,
       max_tokens_per_run = excluded.max_tokens_per_run,
       notes = excluded.notes,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`
  ).run(params.agentKey, status, requireApproval, allowExternalRag, maxTokensPerRun, notes, params.auth.email);

  recordAuditEvent(db, {
    actorUserId: params.auth.userId,
    actorEmail: params.auth.email,
    actorRole: params.auth.roleName,
    action: 'AGENT_RUNTIME_CONTROL_UPDATED',
    resourceType: 'specialized_agent',
    resourceId: params.agentKey,
    details: { status, requireApproval: Boolean(requireApproval), allowExternalRag: Boolean(allowExternalRag), maxTokensPerRun },
    ipAddress: params.sourceIp,
  });

  return db.prepare('SELECT * FROM agent_runtime_controls WHERE agent_key = ?').get(params.agentKey);
}
