import {
  BarChart3,
  Bot,
  Boxes,
  Briefcase,
  Cpu,
  CreditCard,
  Database,
  LayoutDashboard,
  Network,
  Package,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { NavSection } from '../types/platform';

export interface NavItemConfig {
  id: NavSection;
  label: string;
  icon: any;
  keywords?: string;
  badgeKey?: 'approvals' | 'alerts' | 'tickets';
}

export interface NavGroupConfig {
  groupId: string;
  index: string;
  title: string;
  icon: any;
  directNavId?: NavSection;
  items: NavItemConfig[];
}

export const PLATFORM_NAV_GROUPS: NavGroupConfig[] = [
  {
    groupId: 'overview',
    index: '',
    title: 'Overview',
    icon: LayoutDashboard,
    directNavId: 'overview_executive',
    items: [
      {
        id: 'overview_executive',
        label: 'Executive Dashboard',
        icon: LayoutDashboard,
        keywords: 'kpi revenue mrr arr margin overview executive system dashboard',
      },
    ],
  },
  {
    groupId: 'ai_intelligence',
    index: '',
    title: 'AI Intelligence',
    icon: Bot,
    items: [
      {
        id: 'agent_command',
        label: 'AI Agent Center',
        icon: Bot,
        keywords:
          'agents business intelligence customer commercial infrastructure security fraud support rag pause resume logs permissions',
      },
      {
        id: 'agent_orchestrator',
        label: 'Agent Workflows & Orchestration',
        icon: Network,
        keywords: 'orchestrator workflow collaboration routing retry fallback approvals authority pipeline',
        badgeKey: 'approvals',
      },
      {
        id: 'overview_performance',
        label: 'Analytics & Optimization',
        icon: BarChart3,
        keywords: 'revenue analytics business performance pricing forecasting optimization margin profitability reports',
      },
    ],
  },
  {
    groupId: 'business',
    index: '',
    title: 'Business & Commerce',
    icon: Briefcase,
    items: [
      {
        id: 'cust_directory',
        label: 'Customers & Support',
        icon: Users,
        keywords: 'customers organizations profiles churn retention support tickets helpdesk',
        badgeKey: 'tickets',
      },
      {
        id: 'bill_invoices',
        label: 'Billing & Subscriptions',
        icon: CreditCard,
        keywords: 'billing invoices payments prepaid credits transactions reconciliation subscriptions plans mrr',
      },
      {
        id: 'comm_products',
        label: 'Token Commerce',
        icon: Package,
        keywords: 'products packages bundles pricing catalog token commerce',
      },
    ],
  },
  {
    groupId: 'infrastructure',
    index: '',
    title: 'Platform & Infrastructure',
    icon: Cpu,
    items: [
      {
        id: 'model_marketplace',
        label: 'Models & AI Gateway',
        icon: Boxes,
        keywords: 'ai models providers routing config performance universal gateway api keys quotas rate limits playground',
      },
      {
        id: 'know_rag',
        label: 'RAG & Knowledge Base',
        icon: Database,
        keywords: 'rag knowledge base sources upload google docs drive chunking embeddings retrieval citations audit',
      },
      {
        id: 'infra_gpu',
        label: 'Cloud & GPU Resources',
        icon: Cpu,
        keywords: 'gpu h100 h200 cloud compute storage allocation capacity clusters',
      },
    ],
  },
  {
    groupId: 'security_admin',
    index: '',
    title: 'Security & Administration',
    icon: ShieldCheck,
    items: [
      {
        id: 'sec_center',
        label: 'Security & Governance',
        icon: ShieldCheck,
        keywords: 'security fraud threats iam rbac mfa tenant isolation audit logs compliance governance',
        badgeKey: 'alerts',
      },
      {
        id: 'adm_settings',
        label: 'Platform Settings',
        icon: Settings,
        keywords: 'settings users roles integrations webhooks google docs backup disaster recovery admin',
      },
    ],
  },
];

// Legacy route redirection metadata (preserves all old links & breadcrumbs with zero sidebar duplication)
const SECONDARY_ROUTE_META: Record<string, { groupTitle: string; label: string; groupId: string }> = {
  overview_system: { groupId: 'overview', groupTitle: 'Overview', label: 'Executive Dashboard · System' },
  agent_executive: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Business Intelligence Agent' },
  agent_infrastructure: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'AI Infrastructure Agent' },
  agent_commercial: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Commercial Optimization Agent' },
  agent_customer: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Customer Intelligence Agent' },
  agent_security: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Security & Fraud Agent' },
  agent_billing: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Business Intelligence Agent' },
  agent_workflows: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Agent Workflows & Orchestration' },
  comm_revenue: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Analytics & Optimization' },
  comm_pricing: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Dynamic Pricing' },
  comm_profitability: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Customer Profitability' },
  comm_subscriptions: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Billing & Subscriptions' },
  cust_profiles: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Customer Profile' },
  cust_intelligence: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Customer Intelligence' },
  cust_churn: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Churn Prediction' },
  cust_support: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Customers & Support' },
  bill_payments: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Payments' },
  bill_credits: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Prepaid Credits' },
  bill_transactions: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Transactions' },
  bill_reconciliation: { groupId: 'business', groupTitle: 'Business & Commerce', label: 'Financial Reconciliation' },
  model_providers: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'AI Providers' },
  model_config: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Model Configuration' },
  model_performance: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Model Performance' },
  model_routing: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Model Routing' },
  token_gateway: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Universal AI Gateway' },
  token_consumption: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'API Management' },
  token_keys: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'API Keys' },
  token_quotas: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Usage Quotas' },
  token_rate_limits: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Rate Limits' },
  infra_compute: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Compute Resources' },
  infra_storage: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Storage & Networking' },
  infra_allocation: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Resource Allocation' },
  infra_capacity: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Analytics & Optimization' },
  sec_threats: { groupId: 'security_admin', groupTitle: 'Security & Administration', label: 'Threat & Fraud Monitoring' },
  sec_identity: { groupId: 'security_admin', groupTitle: 'Security & Administration', label: 'Identity & Access Management' },
  sec_mfa_rbac: { groupId: 'security_admin', groupTitle: 'Security & Administration', label: 'RBAC & MFA' },
  sec_tenant: { groupId: 'security_admin', groupTitle: 'Security & Administration', label: 'Tenant Isolation' },
  sec_audit: { groupId: 'security_admin', groupTitle: 'Security & Administration', label: 'Audit Logs' },
  know_docs: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'RAG & Knowledge Base' },
  know_embeddings: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'RAG & Knowledge Base' },
  know_retrieval: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'RAG & Knowledge Base' },
  rep_business: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Business Reports' },
  rep_usage: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'Usage Reports' },
  rep_infra: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'Infrastructure Reports' },
  rep_ai: { groupId: 'ai_intelligence', groupTitle: 'AI Intelligence', label: 'AI Performance Reports' },
  adm_users: { groupId: 'security_admin', groupTitle: 'Security & Administration', label: 'User Management' },
  adm_roles: { groupId: 'security_admin', groupTitle: 'Security & Administration', label: 'Roles & Permissions' },
  adm_integrations: { groupId: 'security_admin', groupTitle: 'Security & Administration', label: 'Platform Integrations' },
  portal: { groupId: 'infrastructure', groupTitle: 'Platform & Infrastructure', label: 'API Playground' },
};

export function findNavMeta(id: NavSection): { group: NavGroupConfig; item: NavItemConfig } | null {
  for (const group of PLATFORM_NAV_GROUPS) {
    const item = group.items.find((i) => i.id === id);
    if (item) return { group, item };
  }
  const fallback = SECONDARY_ROUTE_META[id];
  if (fallback) {
    const group = PLATFORM_NAV_GROUPS.find((g) => g.groupId === fallback.groupId) || PLATFORM_NAV_GROUPS[0];
    return {
      group,
      item: { id, label: fallback.label, icon: group.icon },
    };
  }
  return null;
}
