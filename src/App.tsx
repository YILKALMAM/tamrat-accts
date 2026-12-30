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
import { KeysAndBillingModule } from './components/KeysAndBillingModule';
import { ForecastingPricingModule } from './components/ForecastingPricingModule';
import { ChurnFraudInfraModule } from './components/ChurnFraudInfraModule';
import { AgentsSupportReportsAdmin } from './components/AgentsSupportReportsAdmin';
import { CustomerPortal } from './components/CustomerPortal';
import { SecurityLayerModule } from './components/SecurityLayerModule';
import { RagKnowledgeModule } from './components/RagKnowledgeModule';
import { UnifiedAgentCenter, UNIFIED_AGENTS } from './components/UnifiedAgentCenter';
import { FlaggedRegistrationsAdmin } from './components/FlaggedRegistrationsAdmin';
import { AdminOrdersCatalog } from './components/AdminOrdersCatalog';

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
  const [securitySub, setSecuritySub] = useState<'governance' | 'threats' | 'registrations'>('governance');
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
    const [maRes, fraudRes, supRes, adminRes, ragRes, billRes] = await Promise.all([
      apiFetch('/multi-agent/overview').catch(() => null),
      apiFetch('/fraud/overview').catch(() => null),
      apiFetch('/support/overview').catch(() => null),
      apiFetch('/admin/overview').catch(() => null),
      apiFetch('/rag/overview').catch(() => null),
      apiFetch('/billing/overview').catch(() => null),
    ]);
    const pendingApprovals = Number(maRes?.metrics?.pendingApprovals || 0);
    const openAlerts = (fraudRes?.alerts || []).filter((a: any) => a.status === 'open').length;
    const openTickets = (supRes?.tickets || []).filter((t: any) => t.status !== 'resolved' && t.status !== 'closed').length;
    setBadgeCounts({ approvals: pendingApprovals, alerts: openAlerts, tickets: openTickets });
    if (adminRes?.notifications) setNotifications(adminRes.notifications);
    setSearchModels([]);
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
      setActiveNav('comm_products');
      return;
    } else if (id === 'model_marketplace' || id === 'model_providers' || id === 'model_config' || id === 'model_performance' || id === 'model_routing') {
      setActiveNav('infra_gpu');
      return;
    }

    if (id === 'sec_threats') setSecuritySub('threats');
    else if (id === 'sec_identity') setSecuritySub('registrations');
    else if (id === 'sec_center' || id === 'sec_mfa_rbac' || id === 'sec_tenant' || id === 'sec_audit') {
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

    const combined = [...navEntries, ...agentEntries, ...customerEntries, ...docEntries, ...txEntries];
    if (!q) return [...navEntries.slice(0, 8), ...agentEntries.slice(0, 4)];
    return combined.filter((entry) => entry.searchBlob.includes(q)).slice(0, 18);
  }, [searchQuery, previewCustomers, searchDocs, searchTransactions]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.is_read).length, [notifications]);

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#ECEBF7] dark:bg-[#0D0C1D] flex items-center justify-center text-xs text-[#6E6B87] dark:text-slate-400">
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
    <div className="min-h-screen bg-[#ECEBF7] dark:bg-[#0D0C1D] text-[#18162B] dark:text-[#F2F1FA] flex transition-colors">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#121028]/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Soft Lavender Sidebar (236px expanded / 68px collapsed) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 bg-[#F2F1FA] dark:bg-[#131129] flex flex-col transition-[width,transform] duration-200 ease-out border-r border-[#E4E2F2] lg:border-r-0 dark:border-[#252246] ${
          sidebarCollapsed ? 'lg:w-[68px]' : 'lg:w-[236px]'
        } w-[236px] ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="h-[64px] px-5 flex items-center justify-between gap-2 shrink-0">
          <button
            onClick={() => navigateTo(user.scope === 'customer' ? 'portal' : 'overview_executive')}
            className={`flex items-center gap-2.5 min-w-0 text-left ${sidebarCollapsed ? 'lg:mx-auto' : ''}`}
          >
            <div className="w-8 h-8 rounded-xl bg-white dark:bg-[#1F1C3D] border border-[#E6E4F0] dark:border-[#2F2B5A] flex items-center justify-center shrink-0 overflow-hidden p-1 shadow-[0_1px_2px_rgba(24,21,56,0.04)]">
              <img
                src="/assets/aistudio/image_2b3d0558.png"
                alt="ACCTS"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            {!sidebarCollapsed && (
              <span className="font-bold text-[18px] tracking-[-0.025em] text-[#18162B] dark:text-white whitespace-nowrap truncate" style={{ fontFamily: 'var(--font-display)' }}>
                ACCTS
              </span>
            )}
          </button>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden text-[#6E6B87] dark:text-slate-400 p-1 rounded-lg hover:bg-[#E7E5F6] dark:hover:bg-[#221F42]"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3.5 py-2 space-y-1">
          {user.scope === 'internal' ? (
            <>
              {filteredNavGroups.map((group) => {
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
                  <div key={group.groupId}>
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
                        className={`relative w-full h-10 flex items-center justify-center rounded-xl transition-colors ${
                          isGroupActive
                            ? 'bg-gradient-to-r from-[#D9D5FA] to-[#ECEAFD] dark:from-[#2F2A68] dark:to-[#242050] text-[#18162B] dark:text-white'
                            : 'text-[#6E6B87] dark:text-slate-400 hover:bg-[#E7E5F6]/80 dark:hover:bg-[#1F1C3D] hover:text-[#18162B] dark:hover:text-white'
                        }`}
                      >
                        <GroupIcon className={`w-[18px] h-[18px] shrink-0 ${isGroupActive ? 'text-[#4F42E2] dark:text-[#A8A0FC]' : ''}`} />
                        {groupBadgeTotal > 0 && (
                          <span className="absolute top-1.5 right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-[#6355F6] text-white text-[9px] font-mono font-semibold flex items-center justify-center leading-none">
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
                          className={`w-full h-10 flex items-center justify-between gap-2.5 px-3.5 rounded-xl text-[13.5px] transition-all whitespace-nowrap ${
                            isDirect && isGroupActive
                              ? 'bg-gradient-to-r from-[#D7D2FA] via-[#E1DDFB] to-[#EDEBFB] dark:from-[#322C6F] dark:to-[#231F4E] text-[#18162B] dark:text-white font-semibold'
                              : isGroupActive
                                ? 'bg-[#E8E5F8]/80 dark:bg-[#232049] text-[#18162B] dark:text-white font-semibold'
                                : 'text-[#5C5975] dark:text-slate-300 font-medium hover:bg-[#E8E6F5]/70 dark:hover:bg-[#1E1B3B] hover:text-[#18162B] dark:hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <GroupIcon
                              className={`w-[17px] h-[17px] shrink-0 ${
                                isGroupActive
                                  ? 'text-[#4F42E2] dark:text-[#A8A0FC]'
                                  : 'text-[#6E6B87] dark:text-slate-400'
                              }`}
                            />
                            <span className="truncate">{group.title}</span>
                          </span>
                          {!isDirect && (
                            <span className="flex items-center gap-1.5 shrink-0">
                              {!isOpen && groupBadgeTotal > 0 && (
                                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full bg-[#E3E0FB] dark:bg-[#2C2760] text-[#4F42E2] dark:text-[#B4ACFD] leading-none tabular-nums">
                                  {groupBadgeTotal}
                                </span>
                              )}
                              <ChevronRight
                                className={`w-3.5 h-3.5 opacity-55 transition-transform duration-200 ${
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
                              <div className="pl-4 pr-0.5 pt-1 pb-1.5 space-y-0.5 ml-3 border-l border-[#DEDBEF] dark:border-[#2A2652]">
                                {group.items.map((item) => {
                                  const Icon = item.icon;
                                  const active = activeNav === item.id;
                                  const badge = item.badgeKey ? badgeCounts[item.badgeKey] : 0;
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      onClick={() => navigateTo(item.id, true)}
                                      className={`w-full h-9 flex items-center justify-between gap-2 px-2.5 rounded-xl text-[12.5px] transition-colors whitespace-nowrap ${
                                        active
                                          ? 'bg-gradient-to-r from-[#D7D2FA] to-[#ECEAFD] dark:from-[#322C6F] dark:to-[#231F4E] text-[#18162B] dark:text-white font-semibold'
                                          : 'text-[#63607C] dark:text-slate-300 font-medium hover:text-[#18162B] dark:hover:text-white hover:bg-[#E8E6F5]/65 dark:hover:bg-[#1E1B3B]'
                                      }`}
                                    >
                                      <span className="flex items-center gap-2.5 min-w-0">
                                        <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#4F42E2] dark:text-[#A8A0FC]' : 'text-[#87849F]'}`} />
                                        <span className="truncate">{item.label}</span>
                                      </span>
                                      {badge > 0 && (
                                        <span
                                          className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-full leading-none shrink-0 tabular-nums ${
                                            active
                                              ? 'bg-[#6355F6] text-white'
                                              : item.badgeKey === 'alerts'
                                                ? 'bg-[#FEECEC] dark:bg-red-950/60 text-[#C83232] dark:text-red-300'
                                                : 'bg-[#E3E0FB] dark:bg-[#2C2760] text-[#4F42E2] dark:text-[#B4ACFD]'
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
              className="w-full h-10 flex items-center justify-center lg:justify-start gap-2.5 px-3.5 rounded-xl text-[13.5px] font-semibold bg-gradient-to-r from-[#D7D2FA] to-[#ECEAFD] dark:from-[#322C6F] dark:to-[#231F4E] text-[#18162B] dark:text-white"
            >
              <LayoutDashboard className="w-4 h-4 shrink-0 text-[#4F42E2] dark:text-[#A8A0FC]" />
              {!sidebarCollapsed && <span>Customer Portal</span>}
            </button>
          )}
        </nav>

        {/* Bottom Settings + Functional Portal Card */}
        <div className="mt-auto px-3.5 pb-4 pt-2 space-y-3 shrink-0">
          {user.scope === 'internal' && !sidebarCollapsed && (
            <>
              <button
                type="button"
                onClick={() => navigateTo('adm_settings', true)}
                className={`w-full h-9 flex items-center gap-2.5 px-3.5 rounded-xl text-[13px] font-medium transition-colors ${
                  activeNav === 'adm_settings'
                    ? 'bg-[#E8E5F8] dark:bg-[#232049] text-[#18162B] dark:text-white font-semibold'
                    : 'text-[#5C5975] dark:text-slate-300 hover:bg-[#E8E6F5]/70 dark:hover:bg-[#1E1B3B]'
                }`}
              >
                <Settings className="w-4 h-4 text-[#6E6B87] dark:text-slate-400" />
                <span>Settings</span>
              </button>

              <div className="px-3 pt-3 pb-1 text-center">
                <div className="w-10 h-10 mx-auto mb-2.5 rounded-2xl bg-gradient-to-br from-[#6355F6]/20 via-[#A79FFC]/35 to-[#E4E1FD] dark:from-[#6355F6]/35 dark:to-[#292556] border border-white/80 dark:border-[#393472] flex items-center justify-center shadow-[0_6px_14px_rgba(99,85,246,0.14)]">
                  <Bot className="w-5 h-5 text-[#5143E0] dark:text-[#B4ACFD]" />
                </div>
                <p className="text-[13px] font-semibold text-[#18162B] dark:text-white leading-tight">
                  Customer Portal
                </p>
                <p className="text-[11px] text-[#6E6B87] dark:text-slate-400 mt-1 leading-snug">
                  Preview catalog, quotas, and the multilingual Sales Agent.
                </p>
                <button
                  type="button"
                  onClick={() => navigateTo('portal', true)}
                  className="mt-3 w-full h-9 rounded-full bg-[#12111F] hover:bg-[#232138] dark:bg-[#6355F6] dark:hover:bg-[#5143E0] text-white text-[12px] font-medium transition-colors"
                >
                  Open Portal
                </button>
              </div>
            </>
          )}

          {sidebarCollapsed && (
            <div className="flex flex-col items-center gap-2">
              {user.scope === 'internal' && (
                <button
                  type="button"
                  onClick={() => navigateTo('adm_settings', true)}
                  aria-label="Settings"
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-[#6E6B87] dark:text-slate-400 hover:bg-[#E7E5F6] dark:hover:bg-[#1E1B3B]"
                >
                  <Settings className="w-[18px] h-[18px]" />
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                title="Sign Out"
                aria-label="Sign Out"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-[#6E6B87] dark:text-slate-400 hover:bg-[#E7E5F6] dark:hover:bg-[#1E1B3B] hover:text-[#C83232]"
              >
                <LogOut className="w-[18px] h-[18px]" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {sidebarCollapsed && hoveredTip && (
        <div
          style={{ top: hoveredTip.top }}
          className="hidden lg:flex fixed left-[76px] -translate-y-1/2 z-50 items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#18162B] dark:bg-[#242046] text-white text-[12px] font-medium shadow-lg border border-[#2F2B5A] pointer-events-none whitespace-nowrap"
        >
          <span>{hoveredTip.label}</span>
          {hoveredTip.badge !== undefined && (
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[#6355F6] text-white leading-none tabular-nums">
              {hoveredTip.badge}
            </span>
          )}
        </div>
      )}

      {/* Main Content Wrapper — Floating White Sheet inside Lavender Frame */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ease-out ${
          sidebarCollapsed ? 'lg:pl-[68px]' : 'lg:pl-[236px]'
        }`}
      >
        <div className="flex-1 flex flex-col bg-white dark:bg-[#16142B] lg:my-2.5 lg:mr-2.5 lg:rounded-[22px] lg:border lg:border-[#E6E4F0] lg:dark:border-[#28254B] lg:shadow-[0_1px_4px_rgba(24,21,56,0.03)] min-h-[calc(100vh-20px)]">
          {/* Clean Top Header Bar */}
          <header className="sticky top-0 z-20 h-[64px] bg-white/95 dark:bg-[#16142B]/95 backdrop-blur-md lg:rounded-t-[22px] px-4 sm:px-7 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                onClick={() => {
                  if (window.innerWidth < 1024) setMobileMenuOpen(true);
                  else setSidebarCollapsed((p) => !p);
                }}
                className="p-2 rounded-xl text-[#6E6B87] dark:text-slate-300 hover:bg-[#F4F3FA] dark:hover:bg-[#221F42] shrink-0"
                aria-label="Toggle sidebar"
              >
                <PanelLeft className="w-[18px] h-[18px]" />
              </button>

              {user.scope === 'internal' ? (
                <button
                  onClick={() => {
                    setSearchOpen(true);
                    refreshChromeTelemetry();
                  }}
                  className="hidden sm:inline-flex items-center gap-2.5 px-3.5 h-10 rounded-full bg-[#FAF9FE] dark:bg-[#1E1B3A] border border-[#E6E4F0] dark:border-[#2D2955] text-[13px] text-[#8A87A3] dark:text-slate-400 hover:border-[#6355F6]/60 w-full max-w-[300px] justify-between transition-colors"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Search className="w-4 h-4 text-[#8A87A3]" />
                    <span>Search...</span>
                  </span>
                  <kbd className="hidden md:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#16142B] border border-[#E6E4F0] dark:border-[#2D2955] rounded-md text-[#7B7894]">
                    <Command className="w-2.5 h-2.5" />K
                  </kbd>
                </button>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="text-[15px] font-semibold text-[#18162B] dark:text-white truncate">{currentTitle}</h1>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {/* Quick Actions */}
              {user.scope === 'internal' && (
                <div className="relative" ref={quickRef}>
                  <button
                    onClick={() => {
                      setQuickOpen((o) => !o);
                      setNotifOpen(false);
                      setProfileOpen(false);
                    }}
                    className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-full bg-[#F4F3FC] hover:bg-[#EAE8F9] dark:bg-[#221F44] dark:hover:bg-[#2B2755] text-[#18162B] dark:text-white text-[12px] font-medium transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#6355F6] dark:text-[#A8A0FC]" />
                    <span className="hidden sm:inline">Quick Actions</span>
                  </button>
                  {quickOpen && (
                    <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-[#1A1734] border border-[#E6E4F0] dark:border-[#2D2955] rounded-2xl shadow-[0_12px_32px_rgba(24,21,56,0.1)] py-1.5 z-50 text-xs">
                      {[
                        { label: 'Run Central Orchestrator', icon: Network, nav: 'agent_orchestrator' as NavSection },
                        { label: 'Open AI Agent Center', icon: Bot, nav: 'agent_command' as NavSection },
                        { label: 'Upload RAG Document', icon: Upload, nav: 'know_rag' as NavSection },
                        { label: 'Flagged Registrations', icon: Users, nav: 'sec_identity' as NavSection },
                        { label: 'Review Security Alerts', icon: ShieldAlert, nav: 'sec_center' as NavSection },
                        { label: 'Connect Google Docs', icon: FileText, nav: 'adm_integrations' as NavSection },
                      ].map((qa) => {
                        const QIcon = qa.icon;
                        return (
                          <button
                            key={qa.label}
                            onClick={() => navigateTo(qa.nav, true)}
                            className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[#302D47] dark:text-slate-200 hover:bg-[#F4F3FC] dark:hover:bg-[#242046] text-left"
                          >
                            <QIcon className="w-3.5 h-3.5 text-[#6355F6] dark:text-[#9B92FA]" />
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
                    aria-label="Notifications"
                    className="relative w-9 h-9 rounded-full bg-[#F5F4FA] dark:bg-[#201D3D] border border-[#E9E8F2] dark:border-[#2E2A55] text-[#45425E] dark:text-slate-300 hover:border-[#6355F6]/50 flex items-center justify-center transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#6355F6] text-white text-[9px] font-mono font-semibold flex items-center justify-center leading-none tabular-nums">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    )}
                  </button>
                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#1A1734] border border-[#E6E4F0] dark:border-[#2D2955] rounded-2xl shadow-[0_12px_32px_rgba(24,21,56,0.1)] overflow-hidden z-50">
                      <div className="px-4 py-3 border-b border-[#E6E4F0] dark:border-[#2D2955] flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#18162B] dark:text-white">
                          Notifications ({unreadCount})
                        </span>
                        {unreadCount > 0 && (
                          <button onClick={handleMarkAllRead} className="text-[11px] font-medium text-[#6355F6] hover:underline">
                            Mark all read
                          </button>
                        )}
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-[#F0EEF7] dark:divide-[#262248]">
                        {notifications.length === 0 ? (
                          <p className="p-5 text-xs text-[#6E6B87] text-center">No notifications right now.</p>
                        ) : (
                          notifications.slice(0, 8).map((n) => (
                            <div key={n.id} className={`px-4 py-3 text-xs ${!n.is_read ? 'bg-[#F3F1FD]/80 dark:bg-[#24204A]/70' : ''}`}>
                              <p className="font-medium text-[#18162B] dark:text-white">{n.title}</p>
                              <p className="text-[11px] text-[#6E6B87] dark:text-slate-300 mt-0.5 line-clamp-2">{n.message}</p>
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
                className="w-9 h-9 rounded-full bg-[#F5F4FA] dark:bg-[#201D3D] border border-[#E9E8F2] dark:border-[#2E2A55] text-[#45425E] dark:text-slate-200 hover:border-[#6355F6]/50 flex items-center justify-center transition-colors"
                aria-label="Toggle color theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <div className="relative pl-1" ref={profileRef}>
                <button
                  onClick={() => {
                    setProfileOpen((o) => !o);
                    setNotifOpen(false);
                    setQuickOpen(false);
                  }}
                  className="flex items-center gap-2.5 pr-1 py-1 rounded-full hover:bg-[#F5F4FA] dark:hover:bg-[#201D3D] transition-colors"
                >
                  <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#6355F6] to-[#4638D6] text-white text-[12px] font-semibold flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                  <span className="hidden md:flex flex-col items-start text-left leading-tight">
                    <span className="text-[12.5px] font-semibold text-[#18162B] dark:text-white max-w-[140px] truncate">
                      {user.fullName}
                    </span>
                    <span className="text-[11px] text-[#6E6B87] dark:text-slate-400 max-w-[140px] truncate">
                      {user.roleName}
                    </span>
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#6E6B87] hidden md:block" />
                </button>
                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-[#1A1734] border border-[#E6E4F0] dark:border-[#2D2955] rounded-2xl shadow-[0_12px_32px_rgba(24,21,56,0.1)] overflow-hidden z-50 text-xs">
                    <div className="px-4 py-3 border-b border-[#E6E4F0] dark:border-[#2D2955]">
                      <p className="font-semibold text-[#18162B] dark:text-white truncate">{user.fullName}</p>
                      <p className="text-[11px] text-[#6E6B87] truncate">{user.email}</p>
                      <p className="text-[10.5px] font-medium text-[#6355F6] dark:text-[#9B92FA] mt-0.5">{user.roleName}</p>
                    </div>
                    <div className="py-1.5">
                      {user.scope === 'internal' && (
                        <>
                          <button onClick={() => navigateTo('sec_center', true)} className="w-full px-4 py-2 flex items-center gap-2.5 text-[#302D47] dark:text-slate-200 hover:bg-[#F4F3FC] dark:hover:bg-[#242046] text-left">
                            <Lock className="w-3.5 h-3.5 text-[#6E6B87]" /> Security &amp; Governance
                          </button>
                          <button onClick={() => navigateTo('adm_settings', true)} className="w-full px-4 py-2 flex items-center gap-2.5 text-[#302D47] dark:text-slate-200 hover:bg-[#F4F3FC] dark:hover:bg-[#242046] text-left">
                            <Settings className="w-3.5 h-3.5 text-[#6E6B87]" /> Platform Settings
                          </button>
                        </>
                      )}
                      <button onClick={handleLogout} className="w-full px-4 py-2 flex items-center gap-2.5 text-[#C83232] dark:text-red-400 hover:bg-[#FEECEC] dark:hover:bg-red-950/40 text-left">
                        <LogOut className="w-3.5 h-3.5" /> Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Subtle context breadcrumb for deep sub-modules only */}
          {activeNav !== 'overview_executive' && activeNav !== 'overview_system' && user.scope === 'internal' && (
            <div className="px-4 sm:px-7 pt-1 pb-2 flex items-center gap-1.5 text-[12px] text-[#6E6B87] dark:text-slate-400">
              <span>{currentBreadcrumbGroup}</span>
              <span className="opacity-50">/</span>
              <span className="font-semibold text-[#18162B] dark:text-white">{currentTitle}</span>
            </div>
          )}

          {/* Main Viewport */}
          <main className="flex-1 px-4 sm:px-7 pb-7 pt-2 max-w-[1440px] w-full mx-auto space-y-4">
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
              <div className="flex flex-wrap gap-1 bg-[#F5F4FC] dark:bg-[#1E1B3A] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-1 w-fit">
                {[
                  { id: 'performance', label: 'Business Performance' },
                  { id: 'pricing', label: 'Dynamic Pricing' },
                  { id: 'forecast', label: 'Demand Forecasting' },
                  { id: 'reports', label: 'Reports & Export' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setAnalyticsSub(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      analyticsSub === t.id ? 'bg-white dark:bg-[#2F2A68] text-[#18162B] dark:text-white shadow-[0_1px_2px_rgba(24,21,56,0.06)]' : 'text-[#6E6B87] dark:text-slate-300 hover:text-[#18162B] dark:hover:text-white'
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
              <div className="flex flex-wrap gap-1 bg-[#F5F4FC] dark:bg-[#1E1B3A] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-1 w-fit">
                {[
                  { id: 'directory', label: 'Customers' },
                  { id: 'churn', label: 'Churn & Retention' },
                  { id: 'support', label: 'Support Tickets' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setCustomersSub(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      customersSub === t.id ? 'bg-white dark:bg-[#2F2A68] text-[#18162B] dark:text-white shadow-[0_1px_2px_rgba(24,21,56,0.06)]' : 'text-[#6E6B87] dark:text-slate-300 hover:text-[#18162B] dark:hover:text-white'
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
              <div className="flex flex-wrap gap-1 bg-[#F5F4FC] dark:bg-[#1E1B3A] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-1 w-fit">
                {[
                  { id: 'billing', label: 'Billing & Invoices' },
                  { id: 'subscriptions', label: 'Subscriptions & Plans' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setBillingSub(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      billingSub === t.id ? 'bg-white dark:bg-[#2F2A68] text-[#18162B] dark:text-white shadow-[0_1px_2px_rgba(24,21,56,0.06)]' : 'text-[#6E6B87] dark:text-slate-300 hover:text-[#18162B] dark:hover:text-white'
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

          {activeNav === 'comm_products' && (
            <AdminOrdersCatalog onChanged={refreshChromeTelemetry} />
          )}

          {activeNav === 'portal' && user.scope === 'internal' && (
            <CustomerPortal
              customerId={portalPreviewId}
              isInternalPreview
              availableCustomers={previewCustomers}
              onChangePreviewCustomer={setPortalPreviewId}
              initialTab="overview"
            />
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
              <div className="flex flex-wrap gap-1 bg-[#F5F4FC] dark:bg-[#1E1B3A] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-1 w-fit">
                {[
                  { id: 'governance', label: 'IAM, MFA, RBAC & Audit Logs' },
                  { id: 'registrations', label: 'Flagged Registrations' },
                  { id: 'threats', label: 'Fraud & Threat Monitoring' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSecuritySub(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      securitySub === t.id ? 'bg-white dark:bg-[#2F2A68] text-[#18162B] dark:text-white shadow-[0_1px_2px_rgba(24,21,56,0.06)]' : 'text-[#6E6B87] dark:text-slate-300 hover:text-[#18162B] dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {securitySub === 'threats' ? (
                <ChurnFraudInfraModule mode="fraud" />
              ) : securitySub === 'registrations' ? (
                <FlaggedRegistrationsAdmin onReviewed={refreshChromeTelemetry} />
              ) : (
                <SecurityLayerModule
                  initialTab={
                    activeNav === 'sec_mfa_rbac'
                      ? 'mfa'
                      : activeNav === 'sec_audit'
                        ? 'compliance'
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
              <div className="flex flex-wrap gap-1 bg-[#F5F4FC] dark:bg-[#1E1B3A] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-1 w-fit">
                {[
                  { id: 'general', label: 'Users, Roles & System Audit' },
                  { id: 'integrations', label: 'Integrations (Google Docs)' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSettingsSub(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      settingsSub === t.id ? 'bg-white dark:bg-[#2F2A68] text-[#18162B] dark:text-white shadow-[0_1px_2px_rgba(24,21,56,0.06)]' : 'text-[#6E6B87] dark:text-slate-300 hover:text-[#18162B] dark:hover:text-white'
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
      </div>

      {/* Global Search Palette: Modules, Agents, Customers, Documents, Transactions */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#121028]/55 backdrop-blur-xs flex items-start justify-center pt-16 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white dark:bg-[#1A1734] border border-[#E6E4F0] dark:border-[#2D2955] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#E6E4F0] dark:border-[#2D2955]">
              <Search className="w-4 h-4 text-[#8A87A3] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search modules, AI agents, customers, documents, transactions..."
                className="flex-1 bg-transparent text-sm text-[#18162B] dark:text-white placeholder:text-[#8A87A3] focus:outline-none"
              />
              <button
                onClick={() => setSearchOpen(false)}
                className="text-[10px] font-mono px-1.5 py-0.5 rounded-md border border-[#E6E4F0] dark:border-[#2D2955] text-[#6E6B87]"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-[#F1EFF8] dark:divide-[#262248]">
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
                      } else if (entry.kind === 'doc') {
                        navigateTo('know_rag', true);
                      } else if (entry.kind === 'tx') {
                        navigateTo('bill_invoices', true);
                      } else {
                        navigateTo(entry.id, true);
                      }
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F4FC] dark:hover:bg-[#242046]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 text-[#6355F6] dark:text-[#9B92FA] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#18162B] dark:text-white truncate">{entry.title}</p>
                        <p className="text-[11px] text-[#6E6B87] dark:text-slate-400 truncate">{entry.subtitle}</p>
                      </div>
                    </div>
                    <span className="text-[11px] text-[#8A87A3] shrink-0">Open</span>
                  </button>
                );
              })}
              {flatSearchItems.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-[#6E6B87]">
                  No matching modules, agents, customers, documents, or transactions.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
