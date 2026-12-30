export type NavSection =
  | 'overview_executive'
  | 'overview_performance'
  | 'overview_system'
  | 'agent_command'
  | 'agent_orchestrator'
  | 'agent_executive'
  | 'agent_commercial'
  | 'agent_customer'
  | 'agent_security'
  | 'agent_infrastructure'
  | 'agent_billing'
  | 'agent_workflows'
  | 'model_marketplace'
  | 'model_providers'
  | 'model_config'
  | 'model_performance'
  | 'model_routing'
  | 'comm_revenue'
  | 'comm_pricing'
  | 'comm_products'
  | 'comm_profitability'
  | 'comm_subscriptions'
  | 'cust_directory'
  | 'cust_profiles'
  | 'cust_intelligence'
  | 'cust_churn'
  | 'cust_support'
  | 'token_consumption'
  | 'token_gateway'
  | 'token_keys'
  | 'token_quotas'
  | 'token_rate_limits'
  | 'bill_invoices'
  | 'bill_payments'
  | 'bill_credits'
  | 'bill_transactions'
  | 'bill_reconciliation'
  | 'infra_gpu'
  | 'infra_compute'
  | 'infra_storage'
  | 'infra_allocation'
  | 'infra_capacity'
  | 'sec_center'
  | 'sec_threats'
  | 'sec_identity'
  | 'sec_mfa_rbac'
  | 'sec_tenant'
  | 'sec_audit'
  | 'know_rag'
  | 'know_docs'
  | 'know_embeddings'
  | 'know_retrieval'
  | 'rep_business'
  | 'rep_usage'
  | 'rep_infra'
  | 'rep_ai'
  | 'adm_users'
  | 'adm_roles'
  | 'adm_integrations'
  | 'adm_settings'
  | 'portal';

export interface AuthUser {
  userId: string;
  email: string;
  phone?: string | null;
  preferredLanguage?: 'en' | 'am' | 'om';
  fullName: string;
  roleName: string;
  scope: 'internal' | 'customer';
  customerId: string | null;
  mfaEnabled?: boolean;
  mfaVerified?: boolean;
}

export interface AuthStatus {
  adminClaimed: boolean;
  adminEmail?: string;
  adminFullName?: string;
  adminPasswordless?: boolean;
  envPasscodeConfigured: boolean;
  platformName: string;
}
