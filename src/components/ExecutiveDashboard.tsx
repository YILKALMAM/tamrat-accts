import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  DollarSign,
  Download,
  FileText,
  Percent,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiFetch, downloadCsv, formatCurrency, formatTokens } from '../lib/api';
import type { NavSection } from '../types/platform';

interface ExecutiveDashboardProps {
  subView?: 'executive' | 'performance' | 'system';
  onSelectCustomer?: (customerId: string) => void;
  onNavigate?: (nav: NavSection) => void;
}

function shortDay(day: string) {
  if (!day) return '';
  const parts = String(day).split('-');
  if (parts.length === 3) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(parts[1]) - 1;
    const monthName = months[mIdx] || parts[1];
    return `${monthName} ${Number(parts[2])}`;
  }
  return day;
}

function formatCompactEtb(value: number): string {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `ETB ${(num / 1_000_000).toFixed(2)}M`;
  if (abs >= 100_000) return `ETB ${Math.round(num / 1_000)}k`;
  return formatCurrency(num);
}

function daysUntil(iso?: string | null): number | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (!Number.isFinite(target)) return null;
  return Math.ceil((target - Date.now()) / (1000 * 60 * 60 * 24));
}

const ChartTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
  format?: 'currency' | 'tokens' | 'number';
}> = ({ active, payload, label, format = 'currency' }) => {
  if (!active || !payload || payload.length === 0) return null;
  const fmt = (val: number) => {
    if (format === 'currency') return formatCurrency(val);
    if (format === 'tokens') return formatTokens(val);
    return Number(val || 0).toLocaleString();
  };
  return (
    <div className="bg-white dark:bg-[#1A1734] border border-[#E6E4F0] dark:border-[#2E2A55] rounded-xl px-3 py-2.5 shadow-[0_8px_24px_rgba(24,21,56,0.08)] text-[11px]">
      {label && <p className="font-semibold text-[#18162B] dark:text-white mb-1.5">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[#6E6B87] dark:text-slate-300">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: entry.color || '#6355F6' }} />
              {entry.name}
            </span>
            <span className="font-mono tabular-nums font-semibold text-[#18162B] dark:text-white">
              {fmt(Number(entry.value || 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

// Signature 28-segment semi-circular stability gauge matching reference UI
const StabilityArcGauge: React.FC<{
  pct: number;
  label: string;
  caption: string;
}> = ({ pct, label, caption }) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const totalTicks = 28;
  const activeTicks = Math.round((clamped / 100) * totalTicks);
  const cx = 140;
  const cy = 128;
  const innerR = 76;
  const outerR = 112;

  const ticks = Array.from({ length: totalTicks }, (_, i) => {
    const angleDeg = 180 - (i / (totalTicks - 1)) * 180;
    const rad = (angleDeg * Math.PI) / 180;
    const x1 = cx + innerR * Math.cos(rad);
    const y1 = cy - innerR * Math.sin(rad);
    const x2 = cx + outerR * Math.cos(rad);
    const y2 = cy - outerR * Math.sin(rad);
    const isActive = i < activeTicks;
    return { i, x1, y1, x2, y2, isActive };
  });

  return (
    <div className="flex flex-col items-center justify-center pt-1">
      <svg viewBox="0 0 280 144" className="w-full max-w-[300px] h-auto overflow-visible" role="img" aria-label={`Revenue stability ${Math.round(clamped)} percent`}>
        {ticks.map((t) => (
          <line
            key={t.i}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            strokeWidth="7.5"
            strokeLinecap="round"
            className={
              t.isActive
                ? 'stroke-[#6857F5] dark:stroke-[#7F72FA] transition-colors duration-300'
                : 'stroke-[#E8E7EE] dark:stroke-[#2B284C]'
            }
          />
        ))}
        <text
          x={cx}
          y={cy - 18}
          textAnchor="middle"
          className="fill-[#18162B] dark:fill-white font-bold tabular-nums"
          style={{ fontSize: '30px', fontFamily: 'var(--font-display)' }}
        >
          {Math.round(clamped)}%
        </text>
        <text
          x={cx}
          y={cy + 3}
          textAnchor="middle"
          className="fill-[#7B7894] dark:fill-slate-400 font-medium"
          style={{ fontSize: '12px' }}
        >
          {label}
        </text>
      </svg>
      <div className="w-full max-w-[290px] flex items-center justify-between text-[11.5px] text-[#7B7894] dark:text-slate-400 px-2 mt-0.5">
        <span>Low</span>
        <span className="font-medium text-[#5A5775] dark:text-slate-300 truncate px-2">{caption}</span>
        <span>High</span>
      </div>
    </div>
  );
};

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  subView = 'executive',
  onSelectCustomer,
  onNavigate,
}) => {
  const [view, setView] = useState<'executive' | 'performance' | 'system'>(subView);
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [providerId, setProviderId] = useState('all');
  const [segment, setSegment] = useState('all');
  const [showOpsPanel, setShowOpsPanel] = useState(false);

  const [data, setData] = useState<any>(null);
  const [agentOverview, setAgentOverview] = useState<any>(null);
  const [fraudOverview, setFraudOverview] = useState<any>(null);
  const [infraData, setInfraData] = useState<any>(null);
  const [adminOverview, setAdminOverview] = useState<any>(null);
  const [billingData, setBillingData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('just now');

  useEffect(() => {
    setView(subView);
  }, [subView]);

  const load = async (isManual = false) => {
    if (data || isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [execRes, maRes, fraudRes, infraRes, adminRes, billRes] = await Promise.all([
        apiFetch(
          `/executive/dashboard?days=${days}&providerId=${encodeURIComponent(providerId)}&segment=${encodeURIComponent(segment)}`
        ),
        apiFetch('/multi-agent/overview').catch(() => null),
        apiFetch('/fraud/overview').catch(() => null),
        apiFetch('/infrastructure').catch(() => null),
        apiFetch('/admin/overview').catch(() => null),
        apiFetch('/billing/overview').catch(() => null),
      ]);
      setData(execRes);
      if (maRes) setAgentOverview(maRes);
      if (fraudRes) setFraudOverview(fraudRes);
      if (infraRes) setInfraData(infraRes);
      if (adminRes) setAdminOverview(adminRes);
      if (billRes) setBillingData(billRes);
      setLastUpdatedLabel('just now');
    } catch (err: any) {
      setError(err?.message || 'Failed to load dashboard metrics');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, providerId, segment]);

  const pendingApprovals: any[] = useMemo(
    () => (agentOverview?.approvals || []).filter((a: any) => a.status === 'pending'),
    [agentOverview]
  );

  const openAlerts: any[] = useMemo(
    () => (fraudOverview?.alerts || []).filter((a: any) => a.status === 'open' || a.status === 'investigating'),
    [fraudOverview]
  );

  const recentInvoices: any[] = useMemo(
    () => (billingData?.invoices || []).slice(0, 4),
    [billingData]
  );

  const upcomingRenewals: any[] = useMemo(() => {
    const subs: any[] = billingData?.subscriptions || [];
    return [...subs]
      .filter((s) => s.status === 'active' || s.status === 'past_due')
      .sort((a, b) => {
        const ta = new Date(a.renews_at || '2099-01-01').getTime();
        const tb = new Date(b.renews_at || '2099-01-01').getTime();
        return ta - tb;
      })
      .slice(0, 4);
  }, [billingData]);

  const invoiceCollectionStats = useMemo(() => {
    const all: any[] = billingData?.invoices || [];
    if (all.length === 0) return { paidPct: 0, paidCount: 0, totalCount: 0 };
    const paidCount = all.filter((inv) => inv.status === 'paid').length;
    return { paidPct: Math.round((paidCount / all.length) * 100), paidCount, totalCount: all.length };
  }, [billingData]);

  const activeSubscriptionCount = useMemo(() => {
    const subs: any[] = billingData?.subscriptions || [];
    if (subs.length > 0) {
      return subs.filter((s) => s.status === 'active' || s.status === 'past_due').length;
    }
    const plans: any[] = data?.charts?.byPlan || [];
    return plans.reduce((sum, p) => sum + Number(p.subscriber_count || 0), 0);
  }, [billingData, data]);

  const recentActivities = useMemo(() => {
    const items: Array<{ id: string; title: string; meta: string; time: string; target: NavSection }> = [];
    for (const log of (adminOverview?.auditLogs || []).slice(0, 5)) {
      items.push({
        id: `aud_${log.id}`,
        title: String(log.action || '').replace(/_/g, ' '),
        meta: `${log.actor_email || 'System'} · ${log.resource_type || ''}`,
        time: String(log.created_at || '').slice(5, 16),
        target: 'sec_center',
      });
    }
    for (const inv of (billingData?.invoices || []).slice(0, 3)) {
      items.push({
        id: `inv_${inv.id}`,
        title: `Invoice ${inv.invoice_number || inv.id} (${inv.status})`,
        meta: `${inv.organization_name || 'Organization'} · ${formatCurrency(inv.total_usd || 0)}`,
        time: String(inv.issued_at || '').slice(5, 16),
        target: 'bill_invoices',
      });
    }
    return items.slice(0, 6);
  }, [adminOverview, billingData]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-14 bg-[#F5F4FC] dark:bg-[#1E1B3A] rounded-2xl animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-[112px] bg-[#F5F4FC] dark:bg-[#1E1B3A] rounded-2xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 h-64 bg-[#F5F4FC] dark:bg-[#1E1B3A] rounded-2xl animate-pulse" />
          <div className="lg:col-span-7 h-64 bg-[#F5F4FC] dark:bg-[#1E1B3A] rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-5 bg-white dark:bg-[#1A1734] border border-red-200 dark:border-red-900 rounded-2xl flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-[#C83232] dark:text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          onClick={() => load(true)}
          className="px-4 py-2 text-xs font-medium bg-[#6355F6] text-white rounded-full hover:bg-[#5143E0]"
        >
          Retry
        </button>
      </div>
    );
  }

  const f = data.financial;
  const c = data.consumption;
  const inf = data.infrastructure;
  const cust = data.customers;
  const daily = data.charts?.dailySeries || [];
  const byCustomer = data.charts?.byCustomer || [];
  const clusters: any[] = infraData?.clusters || [];
  const activeAgents = Number(agentOverview?.metrics?.activeAgents ?? agentOverview?.metrics?.totalAgents ?? 6);
  const totalAgents = Number(agentOverview?.metrics?.totalAgents ?? 6);
  const recentOrchRuns: any[] = agentOverview?.recentRuns || [];

  // Weighted stability score calculated strictly from live backend ratios
  const marginScore = Math.max(0, Math.min(100, Number(f.grossMarginPct || 0)));
  const retentionScore = Math.max(0, Math.min(100, Number(cust.retentionRatePct || 0)));
  const paymentScore = invoiceCollectionStats.totalCount > 0 ? invoiceCollectionStats.paidPct : retentionScore;
  const stabilityScore = Math.round(retentionScore * 0.45 + paymentScore * 0.35 + marginScore * 0.2);
  const stabilityRating =
    stabilityScore >= 80 ? 'Strong' : stabilityScore >= 60 ? 'Good' : stabilityScore >= 40 ? 'Moderate' : 'Needs Review';

  const topKpis: Array<{
    label: string;
    value: string;
    highlight: string;
    context: string;
    tone: 'positive' | 'warning' | 'neutral';
    icon: React.ComponentType<{ className?: string }>;
    onClick?: () => void;
  }> = [
    {
      label: 'Current MRR',
      value: formatCompactEtb(f.mrrUsd),
      highlight: formatCompactEtb(f.totalRevenueUsd),
      context: `revenue (${days}D)`,
      tone: 'positive',
      icon: DollarSign,
      onClick: () => onNavigate?.('bill_invoices'),
    },
    {
      label: 'Annual Run Rate',
      value: formatCompactEtb(f.arrUsd),
      highlight: `${f.grossMarginPct}%`,
      context: 'gross margin',
      tone: Number(f.grossMarginPct) >= 35 ? 'positive' : 'warning',
      icon: TrendingUp,
      onClick: () => onNavigate?.('overview_performance'),
    },
    {
      label: 'Active Subscriptions',
      value: String(activeSubscriptionCount),
      highlight: `${pendingApprovals.length}`,
      context: 'pending approvals',
      tone: pendingApprovals.length > 0 ? 'warning' : 'positive',
      icon: CreditCard,
      onClick: () => onNavigate?.('comm_subscriptions'),
    },
    {
      label: 'Total Customers',
      value: String(cust.totalCustomers),
      highlight: `${cust.activeCustomers}`,
      context: 'active orgs',
      tone: 'positive',
      icon: Users,
      onClick: () => onNavigate?.('cust_directory'),
    },
    {
      label: 'Retention Rate',
      value: `${cust.retentionRatePct}%`,
      highlight: `${cust.atRiskCustomers}`,
      context: 'at-risk accounts',
      tone: Number(cust.atRiskCustomers) > 0 ? 'warning' : 'positive',
      icon: Percent,
      onClick: () => onNavigate?.('cust_churn'),
    },
  ];

  const toneText = (tone: 'positive' | 'warning' | 'neutral') => {
    if (tone === 'warning') return 'text-[#C77815] dark:text-amber-400';
    if (tone === 'neutral') return 'text-[#6E6B87] dark:text-slate-400';
    return 'text-[#168A47] dark:text-emerald-400';
  };

  return (
    <div className="space-y-4">
      {/* Header Row — Mirrors Revora's Clean Executive Title + Mint Delta Pill */}
      <div className="flex flex-wrap items-start justify-between gap-3 pt-1">
        <div>
          <h2 className="text-[26px] leading-tight font-bold tracking-[-0.025em] text-[#18162B] dark:text-white">
            {view === 'performance' ? 'Business Performance' : view === 'system' ? 'System Ledger' : 'Revenue Overview'}
          </h2>
          <p className="text-[13px] text-[#7B7894] dark:text-slate-400 mt-1">
            Your cloud packages &amp; AI operations at a glance · Last updated {lastUpdatedLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate?.('overview_performance')}
            className="h-8 px-3 rounded-lg bg-[#E9F8EE] dark:bg-emerald-950/50 text-[#168A47] dark:text-emerald-300 text-[12px] font-semibold inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap hover:bg-[#DCF4E4] dark:hover:bg-emerald-950/80 transition-colors"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            {f.grossMarginPct}% gross margin ({days}D)
          </button>

          <button
            type="button"
            onClick={() => load(true)}
            disabled={refreshing}
            className="h-8 px-3 rounded-lg border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#1E1B3A] text-[12px] font-medium text-[#45425E] dark:text-slate-200 hover:border-[#6355F6]/50 inline-flex items-center gap-1.5"
            aria-label="Refresh overview"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => downloadCsv(`executive-daily-${days}d.csv`, daily)}
            className="h-8 px-3 rounded-lg bg-[#12111F] hover:bg-[#24223B] dark:bg-[#6355F6] dark:hover:bg-[#5143E0] text-white text-[12px] font-medium inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </button>
        </div>
      </div>

      {/* Subtle Filter Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-1 bg-[#F4F3FC] dark:bg-[#1E1B3A] rounded-xl">
            {[
              { id: 'executive', label: 'Overview' },
              { id: 'performance', label: 'Performance' },
              { id: 'system', label: 'System Ledger' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setView(t.id as any)}
                className={`px-3 py-1 text-[12px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                  view === t.id
                    ? 'bg-white dark:bg-[#2F2A68] text-[#18162B] dark:text-white shadow-[0_1px_2px_rgba(24,21,56,0.06)]'
                    : 'text-[#6E6B87] dark:text-slate-400 hover:text-[#18162B] dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 p-1 bg-[#F4F3FC] dark:bg-[#1E1B3A] rounded-xl">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-2.5 py-1 text-[12px] font-medium rounded-lg transition-colors tabular-nums ${
                  days === d
                    ? 'bg-[#6355F6] text-white'
                    : 'text-[#6E6B87] dark:text-slate-400 hover:text-[#18162B] dark:hover:text-white'
                }`}
              >
                {d}D
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by customer segment"
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            className="h-8 px-3 text-[12px] bg-[#FAF9FE] dark:bg-[#1E1B3A] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl text-[#45425E] dark:text-slate-200 focus:outline-none focus:border-[#6355F6]"
          >
            <option value="all">All Segments</option>
            <option value="Enterprise">Enterprise</option>
            <option value="Institutional">Institutional</option>
            <option value="SME">SME</option>
            <option value="Developer">Developer</option>
          </select>

          <select
            aria-label="Filter by provider"
            value={providerId}
            onChange={(e) => setProviderId(e.target.value)}
            className="h-8 px-3 text-[12px] bg-[#FAF9FE] dark:bg-[#1E1B3A] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl text-[#45425E] dark:text-slate-200 focus:outline-none focus:border-[#6355F6]"
          >
            <option value="all">All Infrastructure</option>
            <option value="prov_stratum_gpu">Dedicated Compute</option>
            <option value="prov_anthropic">Anthropic</option>
            <option value="prov_google">Google Vertex</option>
            <option value="prov_openai">OpenAI Enterprise</option>
          </select>
        </div>
      </div>

      {/* UNIFIED EXECUTIVE VIEW — 5 KPI Cards + 2x2 Bento Grid */}
      {view === 'executive' && (
        <>
          {/* 5-Column KPI Card Row */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
            {topKpis.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.label}
                  type="button"
                  onClick={card.onClick}
                  className="text-left bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] hover:border-[#6355F6]/50 rounded-2xl p-4 transition-colors shadow-[0_1px_2px_rgba(24,21,56,0.025)] flex flex-col justify-between min-h-[116px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-[#5A5775] dark:text-slate-300 truncate">
                      {card.label}
                    </span>
                    <span className="w-8 h-8 rounded-lg bg-[#F4F3FA] dark:bg-[#252148] text-[#35324D] dark:text-[#C0B9FD] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                  </div>
                  <p className="text-[22px] xl:text-[23px] font-bold tracking-[-0.025em] tabular-nums text-[#18162B] dark:text-white mt-2 leading-none truncate">
                    {card.value}
                  </p>
                  <p className="text-[11.5px] mt-2 truncate tabular-nums">
                    <span className={`font-semibold ${toneText(card.tone)}`}>{card.highlight}</span>{' '}
                    <span className="text-[#8A87A3] dark:text-slate-400">{card.context}</span>
                  </p>
                </button>
              );
            })}
          </div>

          {/* Middle Bento Row: Recent Invoices (5 cols) + Upcoming Renewals (7 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Recent Invoices */}
            <div className="lg:col-span-5 bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5 shadow-[0_1px_2px_rgba(24,21,56,0.025)] flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[#18162B] dark:text-white">
                  Recent Invoices
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate?.('bill_invoices')}
                  className="text-[12px] font-medium text-[#6355F6] dark:text-[#A8A0FC] hover:underline whitespace-nowrap"
                >
                  View all
                </button>
              </div>

              <div className="divide-y divide-[#F3F2F8] dark:divide-[#262248] flex-1">
                {recentInvoices.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#7B7894] dark:text-slate-400">
                    No invoices issued yet.
                  </p>
                ) : (
                  recentInvoices.map((inv) => {
                    const isPaid = inv.status === 'paid';
                    const isOverdue = inv.status === 'overdue';
                    return (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => onNavigate?.('bill_invoices')}
                        className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#FAF9FE] dark:hover:bg-[#231F45] -mx-2 px-2 rounded-xl transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-[#EBF3FE] dark:bg-[#232C58] text-[#3B82F6] dark:text-[#93C5FD] flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#18162B] dark:text-white truncate">
                              {inv.organization_name || 'Customer'}
                            </p>
                            <p className="text-[11px] text-[#8A87A3] dark:text-slate-400 truncate tabular-nums">
                              {inv.invoice_number || inv.id} · {shortDay(String(inv.issued_at || '').slice(0, 10))}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[13px] font-semibold tabular-nums text-[#18162B] dark:text-white">
                            {formatCurrency(inv.total_usd || 0)}
                          </span>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-md capitalize ${
                              isPaid
                                ? 'bg-[#E9F8EE] dark:bg-emerald-950/60 text-[#168A47] dark:text-emerald-300'
                                : isOverdue
                                  ? 'bg-[#FEECEC] dark:bg-red-950/60 text-[#C83232] dark:text-red-300'
                                  : 'bg-[#FEF6E6] dark:bg-amber-950/60 text-[#C77815] dark:text-amber-300'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Upcoming Renewals */}
            <div className="lg:col-span-7 bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5 shadow-[0_1px_2px_rgba(24,21,56,0.025)] flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[#18162B] dark:text-white">
                  Upcoming Renewals
                </h3>
                <div className="flex items-center gap-3 text-[11.5px] text-[#7B7894] dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#168A47] dark:text-emerald-400" />
                    Active
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#C77815] dark:text-amber-400" />
                    Past due / Pending
                  </span>
                </div>
              </div>

              <div className="divide-y divide-[#F3F2F8] dark:divide-[#262248] flex-1">
                {upcomingRenewals.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#7B7894] dark:text-slate-400">
                    No active renewals scheduled.
                  </p>
                ) : (
                  upcomingRenewals.map((sub) => {
                    const remDays = daysUntil(sub.renews_at);
                    const dueLabel =
                      remDays === null
                        ? 'Scheduled'
                        : remDays < 0
                          ? `${Math.abs(remDays)}d overdue`
                          : remDays === 0
                            ? 'Today'
                            : `In ${remDays} days`;
                    const isLikely = sub.status === 'active' && (remDays === null || remDays >= 0);
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => onNavigate?.('comm_subscriptions')}
                        className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-[#FAF9FE] dark:hover:bg-[#231F45] -mx-2 px-2 rounded-xl transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-[#18162B] dark:text-white truncate">
                            {sub.organization_name || 'Organization'}
                          </p>
                          <p className="text-[11.5px] text-[#8A87A3] dark:text-slate-400 truncate">
                            {sub.product_name || 'Cloud Package'}
                          </p>
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          <div className="text-right">
                            <p className="text-[13px] font-semibold tabular-nums text-[#18162B] dark:text-white">
                              {formatCurrency(sub.monthly_recurring_usd || 0)}/mo
                            </p>
                            <p className="text-[11px] text-[#8A87A3] dark:text-slate-400 tabular-nums">
                              {dueLabel}
                            </p>
                          </div>
                          <span
                            className={`text-[11.5px] font-medium px-2.5 py-1 rounded-md inline-flex items-center gap-1 whitespace-nowrap ${
                              isLikely
                                ? 'bg-[#E9F8EE] dark:bg-emerald-950/60 text-[#168A47] dark:text-emerald-300'
                                : 'bg-[#FEF6E6] dark:bg-amber-950/60 text-[#C77815] dark:text-amber-300'
                            }`}
                          >
                            {isLikely ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                            {isLikely ? 'Likely' : 'Uncertain'}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Bottom Bento Row: Revenue Stability Gauge (5 cols) + Revenue & Cost Trend (7 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Revenue Stability Gauge */}
            <div className="lg:col-span-5 bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5 shadow-[0_1px_2px_rgba(24,21,56,0.025)] flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div>
                  <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[#18162B] dark:text-white">
                    Revenue Stability
                  </h3>
                  <p className="text-[11.5px] text-[#8A87A3] dark:text-slate-400 mt-0.5">
                    Weighted from retention, billing &amp; margin
                  </p>
                </div>
                <div className="text-right text-[11px] text-[#6E6B87] dark:text-slate-400 space-y-0.5 shrink-0 tabular-nums">
                  <p>Paid invoices · {invoiceCollectionStats.paidPct}%</p>
                  <p>Retention · {cust.retentionRatePct}%</p>
                </div>
              </div>

              <StabilityArcGauge
                pct={stabilityScore}
                label={stabilityRating}
                caption={`Margin ${f.grossMarginPct}% · ${activeAgents}/${totalAgents} agents`}
              />
            </div>

            {/* Revenue & Cost Growth Trend — Soft Lavender Card Gradient */}
            <div className="lg:col-span-7 bg-gradient-to-b from-[#F5F4FD] via-[#FAF9FE] to-white dark:from-[#211E44] dark:via-[#1C1938] dark:to-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5 shadow-[0_1px_2px_rgba(24,21,56,0.025)] flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-[#18162B] dark:text-white">
                    Revenue Growth Trend
                  </h3>
                  <p className="text-[11.5px] text-[#7B7894] dark:text-slate-400">
                    Daily revenue vs wholesale cost ({days}D)
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[12px] text-[#5A5775] dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#6355F6]" />
                    Revenue
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E5BEB0]" />
                    Cost
                  </span>
                </div>
              </div>

              <div className="h-[210px] flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={daily.map((d: any) => ({ ...d, dayLabel: shortDay(d.day) }))}
                    margin={{ top: 8, right: 10, left: -8, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#D9D6EC" strokeOpacity={0.55} />
                    <XAxis
                      dataKey="dayLabel"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#7B7894' }}
                      minTickGap={22}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#7B7894' }}
                      tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)}
                    />
                    <Tooltip content={<ChartTooltip format="currency" />} />
                    <Line
                      type="monotone"
                      dataKey="revenue_usd"
                      name="Revenue"
                      stroke="#6355F6"
                      strokeWidth={2.2}
                      dot={false}
                      activeDot={{ r: 4, fill: '#6355F6', stroke: '#fff', strokeWidth: 2 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="cost_usd"
                      name="Wholesale Cost"
                      stroke="#E5BEB0"
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4, fill: '#D99E89', stroke: '#fff', strokeWidth: 2 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Expandable Operations Drawer (Agents, Infrastructure, Security Alerts, Activity) */}
          <div className="bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowOpsPanel((p) => !p)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-[13px] font-medium text-[#302D47] dark:text-slate-200 hover:bg-[#FAF9FE] dark:hover:bg-[#231F45] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                {showOpsPanel ? <ChevronDown className="w-4 h-4 text-[#6355F6]" /> : <ChevronRight className="w-4 h-4 text-[#8A87A3]" />}
                Operations, Agents &amp; Security Feed
              </span>
              <span className="text-[11.5px] text-[#7B7894] dark:text-slate-400 tabular-nums">
                {activeAgents}/{totalAgents} agents · {openAlerts.length} open alerts · {pendingApprovals.length} pending approvals
              </span>
            </button>

            {showOpsPanel && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-5 pt-2 border-t border-[#F1EFF8] dark:border-[#262248]">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[12.5px] font-semibold text-[#18162B] dark:text-white inline-flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#C77815]" />
                      Security Alerts ({openAlerts.length})
                    </h4>
                    <button onClick={() => onNavigate?.('sec_center')} className="text-[11.5px] text-[#6355F6] hover:underline">
                      Open center
                    </button>
                  </div>
                  <div className="divide-y divide-[#F3F2F8] dark:divide-[#262248] text-xs">
                    {openAlerts.length === 0 ? (
                      <p className="py-3 text-[#7B7894]">No active security alerts.</p>
                    ) : (
                      openAlerts.slice(0, 4).map((al) => (
                        <div key={al.id} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-[#18162B] dark:text-white truncate">{al.scenario} — {al.organization_name}</p>
                            <p className="text-[11px] text-[#8A87A3] tabular-nums">Risk {al.risk_score} · {formatCurrency(al.estimated_exposure_usd || 0)}</p>
                          </div>
                          <span className="text-[11px] font-medium text-[#C83232] capitalize shrink-0">{al.severity}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[12.5px] font-semibold text-[#18162B] dark:text-white inline-flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-[#6355F6]" />
                      Recent Activity &amp; Agent Runs
                    </h4>
                    <button onClick={() => onNavigate?.('agent_command')} className="text-[11.5px] text-[#6355F6] hover:underline">
                      Agent Center
                    </button>
                  </div>
                  <div className="divide-y divide-[#F3F2F8] dark:divide-[#262248] text-xs">
                    {recentActivities.slice(0, 4).map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => onNavigate?.(act.target)}
                        className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-[#6355F6]"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#18162B] dark:text-white truncate">{act.title}</p>
                          <p className="text-[11px] text-[#8A87A3] truncate">{act.meta}</p>
                        </div>
                        <span className="font-mono text-[10.5px] text-[#8A87A3] shrink-0">{act.time}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#F1EFF8] dark:border-[#262248] text-xs">
                  <div>
                    <p className="text-[#8A87A3]">Compute Clusters</p>
                    <p className="font-semibold text-[#18162B] dark:text-white tabular-nums mt-0.5">
                      {clusters.length} active · {inf.gpuUtilizationPct}% load
                    </p>
                  </div>
                  <div>
                    <p className="text-[#8A87A3]">Outstanding A/R</p>
                    <p className="font-semibold text-[#C77815] tabular-nums mt-0.5">
                      {formatCurrency(f.outstandingBalancesUsd)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#8A87A3]">Orchestration Runs</p>
                    <p className="font-semibold text-[#18162B] dark:text-white tabular-nums mt-0.5">
                      {recentOrchRuns.length} recent
                    </p>
                  </div>
                  <div>
                    <p className="text-[#8A87A3]">SLA Availability</p>
                    <p className="font-semibold text-[#168A47] tabular-nums mt-0.5">
                      {inf.apiAvailabilityPct}%
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* BUSINESS PERFORMANCE VIEW */}
      {view === 'performance' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5">
              <h3 className="text-[15px] font-semibold text-[#18162B] dark:text-white mb-3">
                Revenue &amp; Gross Margin ({days}D)
              </h3>
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={daily.slice(-14).map((d: any) => ({ ...d, dayLabel: shortDay(d.day) }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#D9D6EC" strokeOpacity={0.55} />
                    <XAxis dataKey="dayLabel" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#7B7894' }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#7B7894' }} />
                    <Tooltip content={<ChartTooltip format="currency" />} />
                    <Bar dataKey="revenue_usd" name="Revenue" fill="#CFC9FC" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="margin_usd" name="Gross Margin" fill="#6355F6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="lg:col-span-4 bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5">
              <h3 className="text-[15px] font-semibold text-[#18162B] dark:text-white mb-3">MRR by Plan</h3>
              <div className="divide-y divide-[#F3F2F8] dark:divide-[#262248]">
                {(data.charts?.byPlan || []).map((p: any) => (
                  <div key={p.plan_name} className="py-3 flex justify-between items-center text-xs">
                    <div>
                      <p className="font-semibold text-[#18162B] dark:text-white">{p.plan_name}</p>
                      <p className="text-[11px] text-[#8A87A3]">{p.subscriber_count} orgs</p>
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-[#18162B] dark:text-white">
                      {formatCurrency(p.mrr_usd)}/mo
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#F1EFF8] dark:border-[#262248] flex justify-between items-center">
              <h3 className="text-[15px] font-semibold text-[#18162B] dark:text-white">Top Customers by Revenue &amp; Margin</h3>
              <CreditCard className="w-4 h-4 text-[#8A87A3]" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#F1EFF8] dark:border-[#262248] bg-[#FAF9FE] dark:bg-[#1E1B3A] text-[11px] text-[#7B7894] dark:text-slate-400">
                    <th className="py-3 px-5 font-medium">Organization</th>
                    <th className="py-3 px-3 font-medium">Segment</th>
                    <th className="py-3 px-3 font-medium text-right">Revenue</th>
                    <th className="py-3 px-5 font-medium text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F2F8] dark:divide-[#262248]">
                  {byCustomer.map((row: any) => (
                    <tr
                      key={row.id}
                      onClick={() => onSelectCustomer?.(row.id)}
                      className="hover:bg-[#FAF9FE] dark:hover:bg-[#231F45] cursor-pointer"
                    >
                      <td className="py-3 px-5 font-semibold text-[#18162B] dark:text-white">{row.organization_name}</td>
                      <td className="py-3 px-3 text-[#7B7894] dark:text-slate-400">{row.category}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#18162B] dark:text-white">{formatCurrency(row.revenue_usd)}</td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-[#6355F6] dark:text-[#A8A0FC] font-semibold">{formatCurrency(row.margin_usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SYSTEM LEDGER VIEW */}
      {view === 'system' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5 space-y-2.5">
            <h4 className="text-[13px] font-semibold text-[#18162B] dark:text-white">Financial</h4>
            <div className="flex justify-between"><span className="text-[#7B7894]">ARR</span><span className="font-mono tabular-nums">{formatCurrency(f.arrUsd)}</span></div>
            <div className="flex justify-between"><span className="text-[#7B7894]">Rev / Customer</span><span className="font-mono tabular-nums">{formatCurrency(f.revenuePerCustomerUsd)}</span></div>
            <div className="flex justify-between"><span className="text-[#7B7894]">Outstanding A/R</span><span className="font-mono tabular-nums text-[#C77815]">{formatCurrency(f.outstandingBalancesUsd)}</span></div>
          </div>
          <div className="bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5 space-y-2.5">
            <h4 className="text-[13px] font-semibold text-[#18162B] dark:text-white">Usage Summary</h4>
            <div className="flex justify-between"><span className="text-[#7B7894]">Total Requests</span><span className="font-mono tabular-nums">{Number(c.totalRequests || 0).toLocaleString()}</span></div>
            <div className="flex justify-between"><span className="text-[#7B7894]">Legacy Keys</span><span className="font-mono tabular-nums">{c.activeApiKeys} active</span></div>
            <div className="flex justify-between"><span className="text-[#7B7894]">Gross Margin</span><span className="font-mono tabular-nums text-[#168A47]">{f.grossMarginPct}%</span></div>
          </div>
          <div className="bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5 space-y-2.5">
            <h4 className="text-[13px] font-semibold text-[#18162B] dark:text-white">Infrastructure</h4>
            <div className="flex justify-between"><span className="text-[#7B7894]">Utilization</span><span className="font-mono tabular-nums">{inf.gpuUtilizationPct}%</span></div>
            <div className="flex justify-between"><span className="text-[#7B7894]">Avg Latency</span><span className="font-mono tabular-nums">{inf.avgLatencyMs}ms</span></div>
            <div className="flex justify-between"><span className="text-[#7B7894]">Alerts</span><span className="font-mono tabular-nums text-[#C83232]">{inf.capacityAlerts}</span></div>
          </div>
          <div className="bg-white dark:bg-[#1B1836] border border-[#EAE8F2] dark:border-[#2C2854] rounded-2xl p-5 space-y-2.5">
            <h4 className="text-[13px] font-semibold text-[#18162B] dark:text-white">AI Governance</h4>
            <div className="flex justify-between"><span className="text-[#7B7894]">Active Agents</span><span className="font-mono tabular-nums">{activeAgents}/{totalAgents}</span></div>
            <div className="flex justify-between"><span className="text-[#7B7894]">Pending Approvals</span><span className="font-mono tabular-nums">{pendingApprovals.length}</span></div>
            <div className="flex justify-between"><span className="text-[#7B7894]">Open Threats</span><span className="font-mono tabular-nums text-[#C77815]">{openAlerts.length}</span></div>
          </div>
        </div>
      )}
    </div>
  );
};
