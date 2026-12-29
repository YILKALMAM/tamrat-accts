import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  Boxes,
  ChevronDown,
  ChevronRight,
  Command,
  CreditCard,
  FileText,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  Network,
  PanelLeft,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, setSessionToken } from './lib/api';
import type { AuthStatus, AuthUser, NavSection } from './types/platform';
import { PLATFORM_NAV_GROUPS, findNavMeta } from './config/navigation';
import { AuthGate } from './components/AuthGate';
import { ExecutiveDashboard } from './components/ExecutiveDashboard';
import { CustomersModule } from './components/CustomersModule';
import { ModelsProductsModule } from './components/ModelsProductsModule';
import { KeysAndBillingModule } from './components/KeysAndBillingModule';
import { ForecastingPricingModule } from './components/ForecastingPricingModule';
import { ChurnFraudInfraModule } from './components/ChurnFraudInfraModule';
import { AgentsSupportReportsAdmin } from './components/AgentsSupportReportsAdmin';
import { CustomerPortal } from './components/CustomerPortal';
import { SecurityLayerModule } from './components/SecurityLayerModule';
import { RagKnowledgeModule } from './components/RagKnowledgeModule';
import { UnifiedAgentCenter, UNIFIED_AGENTS } from './components/UnifiedAgentCenter';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: string;
  is_read: number;
  created_at: string;
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeNav, setActiveNav] = useState<NavSection>('overview_executive');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedAgentDeepLink, setSelectedAgentDeepLink] = useState<string | undefined>(undefined);
  const [previewCustomers, setPreviewCustomers] = useState<Array<{ id: string; organization_name: string }>>([]);
  const [portalPreviewId, setPortalPreviewId] = useState<string>('cust_meridian');

  // Consolidated sub-tabs for unified business/platform/security views
  const [analyticsSub, setAnalyticsSub] = useState<'performance' | 'pricing' | 'forecast' | 'reports'>('performance');
  const [customersSub, setCustomersSub] = useState<'directory' | 'support' | 'churn'>('directory');
  const [billingSub, setBillingSub] = useState<'billing' | 'subscriptions'>('billing');
  const [modelsSub, setModelsSub] = useState<'models' | 'gateway' | 'playground'>('models');
  const [securitySub, setSecuritySub] = useState<'governance' | 'threats'>('governance');
  const [settingsSub, setSettingsSub] = useState<'general' | 'integrations'>('general');

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [hoveredTip, setHoveredTip] = useState<{ label: string; top: number; badge?: number } | null>(null);

  // Expandable 5 main categories — collapsed by default for ultra-clean initial sidebar
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Header menus & badges
  const [badgeCounts, setBadgeCounts] = useState<{ approvals: number; alerts: number; tickets: number }>({
    approvals: 0,
    alerts: 0,
    tickets: 0,
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const quickRef = useRef<HTMLDivElement>(null);

  // Global search live indices (modules, agents, customers, models, documents, transactions)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchModels, setSearchModels] = useState<any[]>([]);
  const [searchDocs, setSearchDocs] = useState<any[]>([]);
  const [searchTransactions, setSearchTransactions] = useState<any[]>([]);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('stratum_theme_mode');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('stratum_theme_mode', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'j' || e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
        setQuickOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
      if (quickRef.current && !quickRef.current.contains(e.target as Node)) setQuickOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  useEffect(() => {
    apiFetch<AuthStatus>('/auth/status')
      .then(setAuthStatus)
      .catch(() => setAuthStatus({ adminClaimed: false, envPasscodeConfigured: false, platformName: 'ACCTS' }));
  }, []);

  const refreshChromeTelemetry = async () => {
    const [maRes, fraudRes, supRes, adminRes, modelsRes, ragRes, billRes] = await Promise.all([
      apiFetch('/multi-agent/overview').catch(() => null),
      apiFetch('/fraud/overview').catch(() => null),
      apiFetch('/support/overview').catch(() => null),
      apiFetch('/admin/overview').catch(() => null),
      apiFetch('/models').catch(() => null),
      apiFetch('/rag/overview').catch(() => null),
      apiFetch('/billing/overview').catch(() => null),
    ]);
    const pendingApprovals = Number(maRes?.metrics?.pendingApprovals || 0);
    const openAlerts = (fraudRes?.alerts || []).filter((a: any) => a.status === 'open').length;
    const openTickets = (supRes?.tickets || []).filter((t: any) => t.status !== 'resolved' && t.status !== 'closed').length;
    setBadgeCounts({ approvals: pendingApprovals, alerts: openAlerts, tickets: openTickets });
    if (adminRes?.notifications) setNotifications(adminRes.notifications);
    if (modelsRes?.models) setSearchModels(modelsRes.models);
    if (ragRes?.documents) setSearchDocs(ragRes.documents);
    if (billRes?.invoices) setSearchTransactions(billRes.invoices);
  };

  useEffect(() => {
    if (user) {
      if (user.scope === 'customer') {
        setActiveNav('portal');
      } else {
        setActiveNav('overview_executive');
        apiFetch('/customers')
          .then((res) => setPreviewCustomers(res.customers || []))
          .catch(() => {});
        refreshChromeTelemetry();
      }
    }
  }, [user]);

  const navigateTo = (id: NavSection, expandParent = false) => {
    setMobileMenuOpen(false);
    setSearchOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
    setQuickOpen(false);
    setHoveredTip(null);

    // Map legacy deep-link routes to their consolidated destinations cleanly
    if (id === 'cust_support') setCustomersSub('support');
    else if (id === 'cust_churn' || id === 'cust_intelligence') setCustomersSub('churn');
    else if (id === 'cust_directory') setCustomersSub('directory');

    if (id === 'comm_subscriptions') setBillingSub('subscriptions');
    else if (id === 'bill_invoices' || id === 'bill_payments' || id === 'bill_credits' || id === 'bill_transactions' || id === 'bill_reconciliation') {
      setBillingSub('billing');
    }

    if (id === 'comm_pricing') setAnalyticsSub('pricing');
    else if (id === 'comm_revenue' || id === 'infra_capacity') setAnalyticsSub('forecast');
    else if (id === 'rep_business' || id === 'rep_usage' || id === 'rep_infra' || id === 'rep_ai') setAnalyticsSub('reports');
    else if (id === 'overview_performance') setAnalyticsSub('performance');

    if (id === 'token_gateway' || id === 'token_consumption' || id === 'token_keys' || id === 'token_quotas' || id === 'token_rate_limits') {
      setModelsSub('gateway');
    } else if (id === 'portal' && user?.scope === 'internal') {
      setModelsSub('playground');
    } else if (id === 'model_marketplace' || id === 'model_providers' || id === 'model_config' || id === 'model_performance' || id === 'model_routing') {
      setModelsSub('models');
    }

    if (id === 'sec_threats') setSecuritySub('threats');
    else if (id === 'sec_center' || id === 'sec_identity' || id === 'sec_mfa_rbac' || id === 'sec_tenant' || id === 'sec_audit') {
      setSecuritySub('governance');
    }

    if (id === 'adm_integrations') setSettingsSub('integrations');
    else if (id === 'adm_settings' || id === 'adm_users' || id === 'adm_roles') setSettingsSub('general');

    if (
      id === 'agent_executive' ||
      id === 'agent_commercial' ||
      id === 'agent_customer' ||
      id === 'agent_security' ||
      id === 'agent_infrastructure' ||
      id === 'agent_billing'
    ) {
      const keyMap: Record<string, string> = {
        agent_executive: 'business_intelligence',
        agent_billing: 'business_intelligence',
        agent_commercial: 'commercial_optimization',
        agent_customer: 'customer_intelligence',
        agent_security: 'security_fraud',
        agent_infrastructure: 'ai_infrastructure',
      };
      setSelectedAgentDeepLink(keyMap[id]);
    } else if (id === 'agent_command') {
      setSelectedAgentDeepLink(undefined);
    }

    setActiveNav(id);

    if (expandParent) {
      const meta = findNavMeta(id);
      if (meta && !meta.group.directNavId) {
        setExpandedGroups((prev) => ({ ...prev, [meta.group.groupId]: true }));
      }
    }
  };

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleMarkAllRead = async () => {
    await apiFetch('/notifications/read-all', { method: 'POST' }).catch(() => {});
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  };

  const handleLogout = async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionToken(null);
    setUser(null);
    setProfileOpen(false);
    setNotifOpen(false);
    setQuickOpen(false);
    apiFetch<AuthStatus>('/auth/status').then(setAuthStatus).catch(() => {});
  };

  const filteredNavGroups = useMemo(() => {
    const q = sidebarFilter.trim().toLowerCase();
    if (!q) return PLATFORM_NAV_GROUPS;
    return PLATFORM_NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (i) =>
          i.label.toLowerCase().includes(q) ||
          g.title.toLowerCase().includes(q) ||
          (i.keywords || '').toLowerCase().includes(q)
      ),
    })).filter((g) => g.items.length > 0);
  }, [sidebarFilter]);

  const flatSearchItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const navEntries = PLATFORM_NAV_GROUPS.flatMap((g) =>
      g.items.map((item) => ({
        kind: 'nav' as const,
        id: item.id,
        title: item.label,
        subtitle: `Module · ${g.title}`,
        icon: item.icon,
        searchBlob: `${g.title} ${item.label} ${item.keywords || ''}`.toLowerCase(),
      }))
    );
    const agentEntries = UNIFIED_AGENTS.map((a) => ({
      kind: 'agent' as const,
      id: a.key,
      title: a.name,
      subtitle: `AI Agent · ${a.department}`,
      icon: Bot,
      searchBlob: `agent ${a.name} ${a.responsibility} ${a.department}`.toLowerCase(),
    }));
    const customerEntries = previewCustomers.map((c) => ({
      kind: 'customer' as const,
      id: c.id,
      title: c.organization_name,
      subtitle: 'Customer Organization',
      icon: Users,
      searchBlob: `customer organization ${c.organization_name} ${c.id}`.toLowerCase(),
    }));
    const modelEntries = searchModels.map((m) => ({
      kind: 'model' as const,
      id: m.id,
      title: m.name,
      subtitle: `AI Model · ${m.provider_name || 'Provider'}`,
      icon: Boxes,
      searchBlob: `model llm ${m.name} ${m.provider_name || ''}`.toLowerCase(),
    }));
    const docEntries = searchDocs.map((d) => ({
      kind: 'doc' as const,
      id: d.id,
      title: d.title,
      subtitle: `RAG Document · ${d.category || d.source_type}`,
      icon: FileText,
      searchBlob: `document rag docs ${d.title} ${d.source_ref || ''} ${d.category || ''}`.toLowerCase(),
    }));
    const txEntries = searchTransactions.map((inv) => ({
      kind: 'tx' as const,
      id: inv.id,
      title: `${inv.invoice_number || inv.id} — ${inv.organization_name || 'Customer'}`,
      subtitle: `Transaction · ${inv.status}`,
      icon: CreditCard,
      searchBlob: `transaction invoice billing ${inv.invoice_number || ''} ${inv.organization_name || ''} ${inv.status || ''}`.toLowerCase(),
    }));

    const combined = [...navEntries, ...agentEntries, ...customerEntries, ...modelEntries, ...docEntries, ...txEntries];
    if (!q) return [...navEntries.slice(0, 8), ...agentEntries.slice(0, 4)];
    return combined.filter((entry) => entry.searchBlob.includes(q)).slice(0, 18);
  }, [searchQuery, previewCustomers, searchModels, searchDocs, searchTransactions]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.is_read).length, [notifications]);

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#EAECEF] dark:bg-[#06152E] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
        Loading ACCTS...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        authStatus={authStatus}
        onAuthenticated={setUser}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />
    );
  }

  const activeMeta = findNavMeta(activeNav);
  const currentBreadcrumbGroup = activeNav === 'portal' && user.scope === 'customer' ? 'Portal' : activeMeta?.group.title || 'Overview';
  const currentTitle = activeNav === 'portal' && user.scope === 'customer' ? 'Customer Portal' : activeMeta?.item.label || 'Executive Dashboard';

  const initials = (user.fullName || user.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="min-h-screen bg-[#EAECEF] dark:bg-[#06152E] text-[#0A1929] dark:text-[#F1F5F9] flex transition-colors">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#041028]/70 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Fixed Compact Sidebar (224px expanded / 64px collapsed) — Strictly 5 Categories */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 bg-[#F4F5F7] dark:bg-[#081C3D] border-r border-[#D4D8E0] dark:border-[#1B417D] flex flex-col transition-[width,transform] duration-200 ease-out ${
          sidebarCollapsed ? 'lg:w-[64px]' : 'lg:w-[224px]'
        } w-[224px] ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="h-12 px-3 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between gap-2 shrink-0">
          <button
            onClick={() => navigateTo(user.scope === 'customer' ? 'portal' : 'overview_executive')}
            className={`flex items-center gap-2 min-w-0 text-left ${sidebarCollapsed ? 'lg:mx-auto' : ''}`}
          >
            <div className="w-7 h-7 rounded-md bg-white border border-[#D4D8E0] dark:border-transparent flex items-center justify-center shrink-0 overflow-hidden p-0.5">
              <img
                src="/assets/aistudio/image_2b3d0558.png"
                alt="ACCTS"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            {!sidebarCollapsed && (
              <span className="font-semibold text-[13px] tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
                ACCTS
              </span>
            )}
          </button>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden text-slate-500 dark:text-slate-400 p-1"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Sidebar Filter */}
        {user.scope === 'internal' && (
          <div className="px-2.5 pt-2.5 pb-2 border-b border-[#D4D8E0]/60 dark:border-[#1B417D]/60 shrink-0">
            {sidebarCollapsed ? (
              <button
                onClick={() => setSearchOpen(true)}
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHoveredTip({ label: 'Search (⌘K)', top: rect.top + rect.height / 2 });
                }}
                onMouseLeave={() => setHoveredTip(null)}
                className="w-full h-8 rounded-md bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-500 dark:text-slate-400 hover:text-[#2563EB] flex items-center justify-center"
                aria-label="Search modules"
              >
                <Search className="w-4 h-4" />
              </button>
            ) : (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={sidebarFilter}
                  onChange={(e) => setSidebarFilter(e.target.value)}
                  placeholder="Filter menu..."
                  aria-label="Filter navigation"
                  className="w-full h-8 pl-8 pr-7 text-[12px] rounded-md bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                />
                {sidebarFilter && (
                  <button
                    onClick={() => setSidebarFilter('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 5 Unified Collapsible Categories */}
        <nav className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
          {user.scope === 'internal' ? (
            <>
              {filteredNavGroups.map((group, idx) => {
                const GroupIcon = group.icon;
                const isDirect = Boolean(group.directNavId);
                const isGroupActive = isDirect
                  ? activeNav === group.directNavId || activeNav === 'overview_system'
                  : group.items.some((i) => i.id === activeNav) || activeMeta?.group.groupId === group.groupId;
                const isOpen =
                  !isDirect && (sidebarFilter.trim().length > 0 || Boolean(expandedGroups[group.groupId]));
                const groupBadgeTotal = group.items.reduce(
                  (sum, item) => sum + (item.badgeKey ? badgeCounts[item.badgeKey] : 0),
                  0
                );

                return (
                  <div
                    key={group.groupId}
                    className={
                      idx > 0 ? 'pt-1 mt-1 border-t border-[#D4D8E0]/60 dark:border-[#1B417D]/50' : ''
                    }
                  >
                    {sidebarCollapsed ? (
                      <button
                        type="button"
                        onClick={() => navigateTo(isDirect && group.directNavId ? group.directNavId : group.items[0].id)}
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setHoveredTip({
                            label: group.title,
                            top: rect.top + rect.height / 2,
                            badge: groupBadgeTotal > 0 ? groupBadgeTotal : undefined,
                          });
                        }}
                        onMouseLeave={() => setHoveredTip(null)}
                        aria-label={group.title}
                        className={`relative w-full h-9 flex items-center justify-center rounded-md transition-colors ${
                          isGroupActive
                            ? 'bg-[#2563EB] text-white'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-[#E2E5EB] dark:hover:bg-[#123263] hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <GroupIcon className="w-4 h-4 shrink-0" />
                        {groupBadgeTotal > 0 && (
                          <span className="absolute top-1 right-1.5 min-w-[14px] h-[14px] px-1 rounded-full bg-amber-500 text-white text-[9px] font-mono font-semibold flex items-center justify-center leading-none">
                            {groupBadgeTotal > 9 ? '9+' : groupBadgeTotal}
                          </span>
                        )}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (isDirect && group.directNavId) navigateTo(group.directNavId);
                            else toggleGroup(group.groupId);
                          }}
                          aria-expanded={isDirect ? undefined : isOpen}
                          className={`w-full h-9 flex items-center justify-between gap-2 px-2.5 rounded-md text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                            isDirect && isGroupActive
                              ? 'bg-[#2563EB] text-white'
                              : isGroupActive
                                ? 'text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#E2E5EB]/80 dark:hover:bg-[#123263]'
                                : 'text-slate-800 dark:text-slate-200 hover:bg-[#E2E5EB]/80 dark:hover:bg-[#123263]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <GroupIcon
                              className={`w-4 h-4 shrink-0 ${
                                isDirect && isGroupActive
                                  ? 'text-white'
                                  : isGroupActive
                                    ? 'text-[#2563EB] dark:text-[#60A5FA]'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            />
                            <span className="truncate">{group.title}</span>
                          </span>
                          {!isDirect && (
                            <span className="flex items-center gap-1.5 shrink-0">
                              {!isOpen && groupBadgeTotal > 0 && (
                                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/70 text-[#1D4ED8] dark:text-[#60A5FA] leading-none">
                                  {groupBadgeTotal}
                                </span>
                              )}
                              <ChevronRight
                                className={`w-3.5 h-3.5 opacity-60 transition-transform duration-200 ${
                                  isOpen ? 'rotate-90' : ''
                                }`}
                              />
                            </span>
                          )}
                        </button>

                        {!isDirect && (
                          <div
                            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                              isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                            }`}
                          >
                            <div className="overflow-hidden">
                              <div className="pl-3.5 pr-0.5 pt-0.5 pb-1 space-y-0.5 ml-3 border-l border-[#D4D8E0] dark:border-[#1B417D]">
                                {group.items.map((item) => {
                                  const Icon = item.icon;
                                  const active = activeNav === item.id;
                                  const badge = item.badgeKey ? badgeCounts[item.badgeKey] : 0;
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      onClick={() => navigateTo(item.id, true)}
                                      className={`w-full h-8 flex items-center justify-between gap-2 px-2 rounded-md text-[12px] font-medium transition-colors whitespace-nowrap ${
                                        active
                                          ? 'bg-[#2563EB] text-white'
                                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-[#E2E5EB]/80 dark:hover:bg-[#123263]'
                                      }`}
                                    >
                                      <span className="flex items-center gap-2 min-w-0">
                                        <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                                        <span className="truncate">{item.label}</span>
                                      </span>
                                      {badge > 0 && (
                                        <span
                                          className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded leading-none shrink-0 ${
                                            active
                                              ? 'bg-white/20 text-white'
                                              : item.badgeKey === 'alerts'
                                                ? 'bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300'
                                                : 'bg-blue-100 dark:bg-blue-950/70 text-[#1D4ED8] dark:text-[#60A5FA]'
                                          }`}
                                        >
                                          {badge}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </>
          ) : (
            <button
              onClick={() => navigateTo('portal')}
              className="w-full h-9 flex items-center justify-center lg:justify-start gap-2.5 px-2.5 rounded-md text-[13px] font-medium bg-[#2563EB] text-white"
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>Customer Portal</span>}
            </button>
          )}
        </nav>

        {/* Fixed Bottom User Profile */}
        <div className="mt-auto p-2 border-t border-[#D4D8E0] dark:border-[#1B417D] shrink-0">
          <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between gap-2'}`}>
            <div
              className="flex items-center gap-2 min-w-0"
              onMouseEnter={(e) => {
                if (!sidebarCollapsed) return;
                const rect = e.currentTarget.getBoundingClientRect();
                setHoveredTip({ label: `${user.fullName} · ${user.roleName}`, top: rect.top + rect.height / 2 });
              }}
              onMouseLeave={() => setHoveredTip(null)}
            >
              <div className="w-8 h-8 rounded-md bg-[#2563EB] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
                {initials}
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-slate-900 dark:text-white truncate leading-tight">
                    {user.fullName}
                  </p>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                    {user.roleName}
                  </p>
                </div>
              )}
            </div>
            {!sidebarCollapsed && (
              <button
                onClick={handleLogout}
                title="Sign Out"
                className="w-8 h-8 flex items-center justify-center rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-[#E2E5EB] dark:hover:bg-[#123263]"
                aria-label="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {sidebarCollapsed && hoveredTip && (
        <div
          style={{ top: hoveredTip.top }}
          className="hidden lg:flex fixed left-[72px] -translate-y-1/2 z-50 items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-900 dark:bg-[#123263] text-white text-[12px] font-medium shadow-lg border border-slate-700/60 dark:border-[#204D94] pointer-events-none whitespace-nowrap"
        >
          <span>{hoveredTip.label}</span>
          {hoveredTip.badge !== undefined && (
            <span className="font-mono text-[10px] px-1 py-0.5 rounded bg-amber-500 text-white leading-none">
              {hoveredTip.badge}
            </span>
          )}
        </div>
      )}

      {/* Main Content */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ease-out ${
          sidebarCollapsed ? 'lg:pl-[64px]' : 'lg:pl-[224px]'
        }`}
      >
        {/* Compact Sticky Top Bar */}
        <header className="sticky top-0 z-20 h-12 bg-[#F4F5F7]/95 dark:bg-[#081C3D]/95 backdrop-blur border-b border-[#D4D8E0] dark:border-[#1B417D] px-3.5 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => {
                if (window.innerWidth < 1024) setMobileMenuOpen(true);
                else setSidebarCollapsed((p) => !p);
              }}
              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-[#E2E5EB] dark:hover:bg-[#123263]"
              aria-label="Toggle sidebar"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline truncate">
                {currentBreadcrumbGroup}
              </span>
              <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-white truncate">{currentTitle}</h1>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Global Search Trigger */}
            {user.scope === 'internal' && (
              <button
                onClick={() => {
                  setSearchOpen(true);
                  refreshChromeTelemetry();
                }}
                className="hidden md:inline-flex items-center gap-2 px-2.5 h-8 rounded-md bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] text-[11px] text-slate-500 dark:text-slate-400 hover:border-[#2563EB] min-w-[200px] justify-between"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Search className="w-3.5 h-3.5" />
                  <span>Search modules, agents, docs...</span>
                </span>
                <kbd className="inline-flex items-center gap-0.5 px-1 py-0.5 text-[10px] font-mono bg-[#F4F5F7] dark:bg-[#081C3D] border border-[#D4D8E0] dark:border-[#204D94] rounded">
                  <Command className="w-2.5 h-2.5" />K
                </kbd>
              </button>
            )}

            {/* Quick Actions Menu */}
            {user.scope === 'internal' && (
              <div className="relative" ref={quickRef}>
                <button
                  onClick={() => {
                    setQuickOpen((o) => !o);
                    setNotifOpen(false);
                    setProfileOpen(false);
                  }}
                  className="h-8 inline-flex items-center gap-1 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Quick Actions</span>
                  <ChevronDown className="w-3 h-3 opacity-80" />
                </button>
                {quickOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg shadow-xl py-1 z-50 text-xs">
                    {[
                      { label: 'Run Central Orchestrator', icon: Network, nav: 'agent_orchestrator' as NavSection },
                      { label: 'Open AI Agent Center', icon: Bot, nav: 'agent_command' as NavSection },
                      { label: 'Upload RAG Document', icon: Upload, nav: 'know_rag' as NavSection },
                      { label: 'Manage API Keys', icon: KeyRound, nav: 'token_keys' as NavSection },
                      { label: 'Review Security Alerts', icon: ShieldAlert, nav: 'sec_center' as NavSection },
                      { label: 'Connect Google Docs', icon: FileText, nav: 'adm_integrations' as NavSection },
                    ].map((qa) => {
                      const QIcon = qa.icon;
                      return (
                        <button
                          key={qa.label}
                          onClick={() => navigateTo(qa.nav, true)}
                          className="w-full px-3 py-2 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-[#F4F5F7] dark:hover:bg-[#123263] text-left"
                        >
                          <QIcon className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                          <span>{qa.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Notifications */}
            {user.scope === 'internal' && (
              <div className="relative" ref={notifRef}>
                <button
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    setProfileOpen(false);
                    setQuickOpen(false);
                    refreshChromeTelemetry();
                  }}
                  title="Notifications"
                  className="relative w-8 h-8 rounded-md bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-600 dark:text-slate-300 hover:border-[#2563EB] flex items-center justify-center"
                >
                  <Bell className="w-3.5 h-3.5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[#2563EB] text-white text-[9px] font-mono font-semibold flex items-center justify-center leading-none">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg shadow-xl overflow-hidden z-50">
                    <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Notifications ({unreadCount})
                      </span>
                      {unreadCount > 0 && (
                        <button onClick={handleMarkAllRead} className="text-[11px] text-[#2563EB] hover:underline">
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-[#183B73]">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-xs text-slate-500 text-center">No notifications right now.</p>
                      ) : (
                        notifications.slice(0, 8).map((n) => (
                          <div key={n.id} className={`px-3.5 py-2.5 text-xs ${!n.is_read ? 'bg-[#EFF6FF]/60 dark:bg-[#123263]/60' : ''}`}>
                            <p className="font-medium text-slate-900 dark:text-white">{n.title}</p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title="Toggle theme"
              className="w-8 h-8 rounded-md bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-600 dark:text-slate-200 hover:border-[#2563EB] flex items-center justify-center"
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>

            <div className="relative" ref={profileRef}>
              <button
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                  setQuickOpen(false);
                }}
                className="h-8 pl-1 pr-2 rounded-md bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] hover:border-[#2563EB] flex items-center gap-1.5"
              >
                <span className="w-6 h-6 rounded bg-[#2563EB] text-white text-[10px] font-semibold flex items-center justify-center">
                  {initials}
                </span>
                <ChevronDown className="w-3 h-3 text-slate-500" />
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg shadow-xl overflow-hidden z-50 text-xs">
                  <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{user.fullName}</p>
                    <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
                    <p className="text-[10px] text-[#2563EB] dark:text-[#60A5FA] mt-0.5">{user.roleName}</p>
                  </div>
                  <div className="py-1">
                    {user.scope === 'internal' && (
                      <>
                        <button onClick={() => navigateTo('sec_center', true)} className="w-full px-3.5 py-2 flex items-center gap-2 hover:bg-[#F4F5F7] dark:hover:bg-[#123263] text-left">
                          <Lock className="w-3.5 h-3.5 text-slate-400" /> Security &amp; Governance
                        </button>
                        <button onClick={() => navigateTo('adm_settings', true)} className="w-full px-3.5 py-2 flex items-center gap-2 hover:bg-[#F4F5F7] dark:hover:bg-[#123263] text-left">
                          <Settings className="w-3.5 h-3.5 text-slate-400" /> Platform Settings
                        </button>
                      </>
                    )}
                    <button onClick={handleLogout} className="w-full px-3.5 py-2 flex items-center gap-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-left">
                      <LogOut className="w-3.5 h-3.5" /> Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-3.5 sm:p-4 max-w-[1440px] w-full mx-auto space-y-3">
          {/* A. OVERVIEW */}
          {(activeNav === 'overview_executive' || activeNav === 'overview_system') && (
            <ExecutiveDashboard
              subView={activeNav === 'overview_system' ? 'system' : 'executive'}
              onNavigate={(nav) => navigateTo(nav, true)}
              onSelectCustomer={(id) => {
                setSelectedCustomerId(id);
                navigateTo('cust_profiles', true);
              }}
            />
          )}

          {/* B. AI INTELLIGENCE */}
          {(activeNav === 'agent_command' ||
            activeNav === 'agent_executive' ||
            activeNav === 'agent_commercial' ||
            activeNav === 'agent_customer' ||
            activeNav === 'agent_security' ||
            activeNav === 'agent_infrastructure' ||
            activeNav === 'agent_billing') && (
            <UnifiedAgentCenter mode="center" initialAgentKey={selectedAgentDeepLink} />
          )}

          {(activeNav === 'agent_orchestrator' || activeNav === 'agent_workflows') && (
            <UnifiedAgentCenter mode="orchestrator" />
          )}

          {(activeNav === 'overview_performance' ||
            activeNav === 'comm_revenue' ||
            activeNav === 'comm_pricing' ||
            activeNav === 'infra_capacity' ||
            activeNav === 'rep_business' ||
            activeNav === 'rep_usage' ||
            activeNav === 'rep_infra' ||
            activeNav === 'rep_ai') && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-1.5 w-fit">
                {[
                  { id: 'performance', label: 'Business Performance' },
                  { id: 'pricing', label: 'Dynamic Pricing' },
                  { id: 'forecast', label: 'Demand Forecasting' },
                  { id: 'reports', label: 'Reports & Export' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setAnalyticsSub(t.id as any)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                      analyticsSub === t.id ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#123263]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {analyticsSub === 'performance' && (
                <ExecutiveDashboard
                  subView="performance"
                  onNavigate={(nav) => navigateTo(nav, true)}
                  onSelectCustomer={(id) => {
                    setSelectedCustomerId(id);
                    navigateTo('cust_profiles', true);
                  }}
                />
              )}
              {analyticsSub === 'pricing' && <ForecastingPricingModule mode="pricing" />}
              {analyticsSub === 'forecast' && <ForecastingPricingModule mode="forecasting" subView="comm_revenue" />}
              {analyticsSub === 'reports' && <AgentsSupportReportsAdmin mode="reports" subView="rep_business" />}
            </div>
          )}

          {/* C. BUSINESS & COMMERCE */}
          {(activeNav === 'cust_directory' ||
            activeNav === 'cust_profiles' ||
            activeNav === 'cust_support' ||
            activeNav === 'cust_intelligence' ||
            activeNav === 'cust_churn' ||
            activeNav === 'comm_profitability') && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-1.5 w-fit">
                {[
                  { id: 'directory', label: 'Customers' },
                  { id: 'churn', label: 'Churn & Retention' },
                  { id: 'support', label: 'Support Tickets' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setCustomersSub(t.id as any)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                      customersSub === t.id ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#123263]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {customersSub === 'directory' && (
                <CustomersModule
                  initialCustomerId={selectedCustomerId}
                  subView={activeNav === 'cust_profiles' ? 'profiles' : activeNav === 'comm_profitability' ? 'profitability' : 'directory'}
                  onOpenPortalPreview={(id) => {
                    setPortalPreviewId(id);
                    navigateTo('portal', true);
                  }}
                />
              )}
              {customersSub === 'churn' && <ChurnFraudInfraModule mode="intelligence" subView="cust_churn" />}
              {customersSub === 'support' && <AgentsSupportReportsAdmin mode="support" />}
            </div>
          )}

          {(activeNav === 'bill_invoices' ||
            activeNav === 'bill_payments' ||
            activeNav === 'bill_credits' ||
            activeNav === 'bill_transactions' ||
            activeNav === 'bill_reconciliation' ||
            activeNav === 'comm_subscriptions') && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-1.5 w-fit">
                {[
                  { id: 'billing', label: 'Billing & Invoices' },
                  { id: 'subscriptions', label: 'Subscriptions & Plans' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setBillingSub(t.id as any)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                      billingSub === t.id ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#123263]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {billingSub === 'billing' ? (
                <KeysAndBillingModule mode="billing" subView={activeNav} />
              ) : (
                <KeysAndBillingModule mode="subscriptions" />
              )}
            </div>
          )}

          {activeNav === 'comm_products' && <ModelsProductsModule mode="products" />}

          {/* D. PLATFORM & INFRASTRUCTURE */}
          {(activeNav === 'model_marketplace' ||
            activeNav === 'model_providers' ||
            activeNav === 'model_config' ||
            activeNav === 'model_performance' ||
            activeNav === 'model_routing' ||
            activeNav === 'token_gateway' ||
            activeNav === 'token_consumption' ||
            activeNav === 'token_keys' ||
            activeNav === 'token_quotas' ||
            activeNav === 'token_rate_limits' ||
            (activeNav === 'portal' && user.scope === 'internal')) && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-1.5 w-fit">
                {[
                  { id: 'models', label: 'AI Models & Providers' },
                  { id: 'gateway', label: 'Gateway, API Keys & Quotas' },
                  { id: 'playground', label: 'API Playground' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setModelsSub(t.id as any)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                      modelsSub === t.id ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#123263]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {modelsSub === 'models' && <ModelsProductsModule mode="models" subView={activeNav} />}
              {modelsSub === 'gateway' && <KeysAndBillingModule mode="keys" subView={activeNav} />}
              {modelsSub === 'playground' && (
                <CustomerPortal
                  customerId={portalPreviewId}
                  isInternalPreview
                  availableCustomers={previewCustomers}
                  onChangePreviewCustomer={setPortalPreviewId}
                  initialTab="playground"
                />
              )}
            </div>
          )}

          {(activeNav === 'know_rag' ||
            activeNav === 'know_docs' ||
            activeNav === 'know_embeddings' ||
            activeNav === 'know_retrieval') && (
            <RagKnowledgeModule
              initialTab={
                activeNav === 'know_embeddings'
                  ? 'ingestion'
                  : activeNav === 'know_retrieval'
                    ? 'retrieval'
                    : 'sources'
              }
            />
          )}

          {(activeNav === 'infra_gpu' ||
            activeNav === 'infra_compute' ||
            activeNav === 'infra_storage' ||
            activeNav === 'infra_allocation') && <ChurnFraudInfraModule mode="infrastructure" subView={activeNav} />}

          {/* E. SECURITY & ADMINISTRATION */}
          {(activeNav === 'sec_center' ||
            activeNav === 'sec_threats' ||
            activeNav === 'sec_identity' ||
            activeNav === 'sec_mfa_rbac' ||
            activeNav === 'sec_tenant' ||
            activeNav === 'sec_audit') && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-1.5 w-fit">
                {[
                  { id: 'governance', label: 'IAM, MFA, RBAC & Audit Logs' },
                  { id: 'threats', label: 'Fraud & Threat Monitoring' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSecuritySub(t.id as any)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                      securitySub === t.id ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#123263]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {securitySub === 'threats' ? (
                <ChurnFraudInfraModule mode="fraud" />
              ) : (
                <SecurityLayerModule
                  initialTab={
                    activeNav === 'sec_mfa_rbac'
                      ? 'mfa'
                      : activeNav === 'sec_audit'
                        ? 'compliance'
                        : activeNav === 'sec_identity'
                          ? 'metering'
                          : 'policies'
                  }
                />
              )}
            </div>
          )}

          {(activeNav === 'adm_settings' ||
            activeNav === 'adm_users' ||
            activeNav === 'adm_roles' ||
            activeNav === 'adm_integrations') && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-1.5 w-fit">
                {[
                  { id: 'general', label: 'Users, Roles & System Audit' },
                  { id: 'integrations', label: 'Integrations (Google Docs)' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSettingsSub(t.id as any)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                      settingsSub === t.id ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#123263]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <AgentsSupportReportsAdmin
                mode="admin"
                subView={settingsSub === 'integrations' ? 'adm_integrations' : activeNav}
              />
            </div>
          )}

          {/* Customer Scope Portal */}
          {activeNav === 'portal' && user.scope === 'customer' && (
            <CustomerPortal customerId={user.customerId} isInternalPreview={false} initialTab="overview" />
          )}
        </main>
      </div>

      {/* Global Search Palette: Modules, Agents, Customers, Models, Documents, Transactions */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#041028]/70 backdrop-blur-xs flex items-start justify-center pt-16 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search modules, AI agents, customers, models, documents, transactions..."
                className="flex-1 bg-transparent text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              <button
                onClick={() => setSearchOpen(false)}
                className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-[#D4D8E0] dark:border-[#204D94] text-slate-500"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-[#183B73]">
              {flatSearchItems.map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={`${entry.kind}_${entry.id}`}
                    onClick={() => {
                      if (entry.kind === 'customer') {
                        setSelectedCustomerId(entry.id);
                        navigateTo('cust_profiles', true);
                      } else if (entry.kind === 'agent') {
                        setSelectedAgentDeepLink(entry.id);
                        navigateTo('agent_command', true);
                      } else if (entry.kind === 'model') {
                        navigateTo('model_marketplace', true);
                      } else if (entry.kind === 'doc') {
                        navigateTo('know_rag', true);
                      } else if (entry.kind === 'tx') {
                        navigateTo('bill_invoices', true);
                      } else {
                        navigateTo(entry.id, true);
                      }
                    }}
                    className="w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left hover:bg-[#F4F5F7] dark:hover:bg-[#123263]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{entry.title}</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{entry.subtitle}</p>
                      </div>
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0">Open</span>
                  </button>
                );
              })}
              {flatSearchItems.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  No matching modules, agents, customers, models, documents, or transactions.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
