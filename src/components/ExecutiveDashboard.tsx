import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bot,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Cpu,
  CreditCard,
  DollarSign,
  Download,
  Globe,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { apiFetch, downloadCsv, formatCurrency, formatTokens } from '../lib/api';
import type { NavSection } from '../types/platform';

interface ExecutiveDashboardProps {
  subView?: 'executive' | 'performance' | 'system';
  onSelectCustomer?: (customerId: string) => void;
  onNavigate?: (nav: NavSection) => void;
}

const BLUE_SHADES = ['#1D4ED8', '#2563EB', '#3B82F6', '#60A5FA', '#93C5FD'];

function shortDay(day: string) {
  if (!day) return '';
  const parts = String(day).split('-');
  return parts.length === 3 ? `${parts[1]}/${parts[2]}` : day;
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
    <div className="bg-white dark:bg-[#081C3D] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg px-2.5 py-2 shadow-sm text-[11px]">
      {label && <p className="font-semibold text-slate-900 dark:text-white mb-1">{label}</p>}
      <div className="space-y-0.5">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: entry.color || '#2563EB' }} />
              {entry.name}
            </span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
              {fmt(Number(entry.value || 0))}
            </span>
          </div>
        ))}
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
  const [showSecondary, setShowSecondary] = useState(false);

  const [data, setData] = useState<any>(null);
  const [agentOverview, setAgentOverview] = useState<any>(null);
  const [fraudOverview, setFraudOverview] = useState<any>(null);
  const [infraData, setInfraData] = useState<any>(null);
  const [adminOverview, setAdminOverview] = useState<any>(null);
  const [billingData, setBillingData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    return items.slice(0, 7);
  }, [adminOverview, billingData]);

  if (loading && !data) {
    return (
      <div className="space-y-3">
        <div className="h-10 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="h-[80px] bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="h-60 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg animate-pulse" />
          <div className="h-60 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 bg-white dark:bg-[#0D254C] border border-red-200 dark:border-red-900 rounded-lg flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-red-700 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          onClick={() => load(true)}
          className="px-3 py-1.5 text-xs font-medium bg-[#2563EB] text-white rounded-md hover:bg-[#1D4ED8]"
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
  const byModel = data.charts?.byModel || [];
  const topModels = byModel.slice(0, 5);
  const byCustomer = data.charts?.byCustomer || [];
  const clusters: any[] = infraData?.clusters || [];
  const activeAgents = Number(agentOverview?.metrics?.activeAgents ?? agentOverview?.metrics?.totalAgents ?? 6);
  const totalAgents = Number(agentOverview?.metrics?.totalAgents ?? 6);
  const recentOrchRuns: any[] = agentOverview?.recentRuns || [];

  const kpiCards: Array<{
    label: string;
    value: string;
    subtext: string;
    icon: React.ComponentType<{ className?: string }>;
    accent?: 'blue' | 'emerald' | 'amber';
    onClick?: () => void;
  }> = [
    {
      label: 'Total Revenue',
      value: formatCurrency(f.totalRevenueUsd),
      subtext: `MRR ${formatCurrency(f.mrrUsd)} · ${days}D`,
      icon: DollarSign,
      accent: 'blue',
      onClick: () => onNavigate?.('bill_invoices'),
    },
    {
      label: 'Token Consumption',
      value: formatTokens(c.totalTokens),
      subtext: `${Number(c.totalRequests || 0).toLocaleString()} API requests`,
      icon: Zap,
      accent: 'blue',
      onClick: () => onNavigate?.('model_marketplace'),
    },
    {
      label: 'Active Customers',
      value: `${cust.activeCustomers} / ${cust.totalCustomers}`,
      subtext: `${cust.retentionRatePct}% retention · ${cust.atRiskCustomers} at risk`,
      icon: Users,
      accent: 'blue',
      onClick: () => onNavigate?.('cust_directory'),
    },
    {
      label: 'Gross Margin',
      value: `${f.grossMarginPct}%`,
      subtext: `Profit ${formatCurrency(f.grossProfitUsd)}`,
      icon: TrendingUp,
      accent: Number(f.grossMarginPct) >= 35 ? 'emerald' : 'amber',
      onClick: () => onNavigate?.('overview_performance'),
    },
    {
      label: 'AI Provider Status',
      value: `${inf.apiAvailabilityPct}% SLA`,
      subtext: `${inf.avgLatencyMs}ms avg latency · Healthy`,
      icon: Globe,
      accent: 'emerald',
      onClick: () => onNavigate?.('model_marketplace'),
    },
    {
      label: 'GPU Utilization',
      value: `${inf.gpuUtilizationPct}%`,
      subtext: `${inf.reservedGpus}/${inf.totalGpus} GPUs allocated`,
      icon: Cpu,
      accent: Number(inf.gpuUtilizationPct) >= 85 ? 'amber' : 'blue',
      onClick: () => onNavigate?.('infra_gpu'),
    },
    {
      label: 'Active Agents',
      value: `${activeAgents} / ${totalAgents}`,
      subtext: `${recentOrchRuns.length} recent orchestrations`,
      icon: Bot,
      accent: 'blue',
      onClick: () => onNavigate?.('agent_command'),
    },
    {
      label: 'Pending Approvals',
      value: String(pendingApprovals.length),
      subtext: `${openAlerts.length} open security alert${openAlerts.length === 1 ? '' : 's'}`,
      icon: ClipboardCheck,
      accent: pendingApprovals.length > 0 ? 'amber' : 'emerald',
      onClick: () => onNavigate?.('agent_orchestrator'),
    },
  ];

  const iconAccentClass = (accent?: 'blue' | 'emerald' | 'amber') => {
    if (accent === 'amber') return 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400';
    if (accent === 'emerald') return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400';
    return 'bg-[#EFF6FF] dark:bg-[#123263] text-[#2563EB] dark:text-[#60A5FA]';
  };

  return (
    <div className="space-y-3">
      {/* Compact Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 bg-[#EAECEF] dark:bg-[#081C3D] rounded-md">
            {[
              { id: 'executive', label: 'Executive' },
              { id: 'performance', label: 'Business Performance' },
              { id: 'system', label: 'System Ledger' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setView(t.id as any)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                  view === t.id
                    ? 'bg-white dark:bg-[#153A75] text-[#2563EB] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 p-0.5 bg-[#EAECEF] dark:bg-[#081C3D] rounded-md">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                  days === d ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {d}D
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by AI provider"
            value={providerId}
            onChange={(e) => setProviderId(e.target.value)}
            className="h-7 px-2 text-[11px] bg-white dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] rounded-md text-slate-700 dark:text-slate-200"
          >
            <option value="all">All Providers</option>
            <option value="prov_anthropic">Anthropic</option>
            <option value="prov_google">Google Vertex / Gemini</option>
            <option value="prov_openai">OpenAI Enterprise</option>
            <option value="prov_stratum_gpu">Dedicated GPU</option>
          </select>

          <select
            aria-label="Filter by customer segment"
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            className="h-7 px-2 text-[11px] bg-white dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] rounded-md text-slate-700 dark:text-slate-200"
          >
            <option value="all">All Segments</option>
            <option value="Enterprise">Enterprise</option>
            <option value="Institutional">Institutional</option>
            <option value="SME">SME</option>
            <option value="Developer">Developer</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => load(true)}
            disabled={refreshing}
            className="h-7 inline-flex items-center gap-1 px-2.5 text-[11px] font-medium border border-[#D4D8E0] dark:border-[#1B417D] rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => downloadCsv(`executive-daily-${days}d.csv`, daily)}
            className="h-7 inline-flex items-center gap-1 px-2.5 text-[11px] font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md"
          >
            <Download className="w-3 h-3" />
            CSV
          </button>
        </div>
      </div>

      {/* UNIFIED EXECUTIVE VIEW */}
      {view === 'executive' && (
        <>
          {/* 8 Compact KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {kpiCards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.label}
                  type="button"
                  onClick={card.onClick}
                  className="text-left bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] hover:border-[#2563EB]/60 dark:hover:border-[#3B82F6] rounded-lg px-3.5 py-2.5 transition-colors flex items-start justify-between gap-2 min-h-[80px]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                      {card.label}
                    </p>
                    <p className="text-lg font-bold tracking-tight tabular-nums text-slate-900 dark:text-white mt-0.5 leading-tight">
                      {card.value}
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                      {card.subtext}
                    </p>
                  </div>
                  <span className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${iconAccentClass(card.accent)}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Row 1: Revenue & Usage Trends + Model Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-7 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-3.5">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Revenue &amp; Usage Trends</h3>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    Daily revenue vs wholesale cost ({days}D)
                  </p>
                </div>
                <span className="text-[10.5px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-[#2563EB]" /> Revenue
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-[#93C5FD]" /> Cost
                  </span>
                </span>
              </div>
              <div className="h-[190px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={daily.map((d: any) => ({ ...d, dayLabel: shortDay(d.day) }))}
                    margin={{ top: 4, right: 6, left: -10, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94A3B8" strokeOpacity={0.2} />
                    <XAxis dataKey="dayLabel" tick={{ fontSize: 10, fill: '#64748B' }} minTickGap={18} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} tickFormatter={(v) => `ETB ${v}`} />
                    <Tooltip content={<ChartTooltip format="currency" />} />
                    <Area
                      type="monotone"
                      dataKey="revenue_usd"
                      name="Revenue"
                      stroke="#2563EB"
                      fill="#2563EB"
                      fillOpacity={0.18}
                      strokeWidth={1.75}
                    />
                    <Area
                      type="monotone"
                      dataKey="cost_usd"
                      name="Wholesale Cost"
                      stroke="#93C5FD"
                      fill="#93C5FD"
                      fillOpacity={0.18}
                      strokeWidth={1.5}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-3.5">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Model Performance</h3>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Revenue &amp; margin by top AI models</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate?.('model_marketplace')}
                  className="text-[11px] text-[#2563EB] dark:text-[#60A5FA] hover:underline inline-flex items-center gap-0.5"
                >
                  Catalog <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
              <div className="grid grid-cols-12 gap-2 items-center h-[190px]">
                <div className="col-span-5 h-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={topModels}
                        dataKey="revenue_usd"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={38}
                        outerRadius={66}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {topModels.map((_: any, idx: number) => (
                          <Cell key={idx} fill={BLUE_SHADES[idx % BLUE_SHADES.length]} />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip format="currency" />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="col-span-7 space-y-1.5 min-w-0">
                  {topModels.map((m: any, idx: number) => (
                    <div key={m.id || idx} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 min-w-0 text-slate-700 dark:text-slate-200">
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: BLUE_SHADES[idx % BLUE_SHADES.length] }}
                        />
                        <span className="truncate">{m.name}</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-white shrink-0">
                        {formatCurrency(m.revenue_usd)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Row 2: Agent Activity + Infrastructure Health */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Agent Activity</h3>
                <button
                  type="button"
                  onClick={() => onNavigate?.('agent_command')}
                  className="text-[11px] text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                >
                  Open Agent Center
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#123263] max-h-[220px] overflow-y-auto">
                {recentOrchRuns.length === 0 ? (
                  <p className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    No recent agent executions yet.
                  </p>
                ) : (
                  recentOrchRuns.slice(0, 5).map((run) => (
                    <div key={run.id} className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-white truncate">{run.task_prompt}</p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {run.routing_strategy} · {formatTokens(run.total_tokens || 0)} tok · {run.total_latency_ms || 0}ms
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          run.status === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {run.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Infrastructure Health</h3>
                <button
                  type="button"
                  onClick={() => onNavigate?.('infra_gpu')}
                  className="text-[11px] text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                >
                  View Clusters
                </button>
              </div>
              <div className="overflow-x-auto max-h-[220px]">
                <table className="w-full text-left border-collapse text-[11px]">
                  <tbody className="divide-y divide-slate-100 dark:divide-[#123263]">
                    {clusters.slice(0, 5).map((cl) => {
                      const util = Number(cl.gpu_utilization_pct || 0);
                      const barColor = util >= 85 ? 'bg-red-500' : util >= 72 ? 'bg-amber-500' : 'bg-[#2563EB]';
                      return (
                        <tr key={cl.id} className="hover:bg-slate-50 dark:hover:bg-[#123263] cursor-pointer" onClick={() => onNavigate?.('infra_gpu')}>
                          <td className="py-2 px-3.5">
                            <p className="font-medium text-slate-900 dark:text-white">{cl.gpu_type}</p>
                            <p className="text-[10px] text-slate-400">{cl.cloud_provider} · {cl.region}</p>
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {cl.gpu_quantity} GPUs
                          </td>
                          <td className="py-2 px-2 w-28">
                            <div className="flex items-center gap-1.5">
                              <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-[#081C3D] overflow-hidden">
                                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, util)}%` }} />
                              </div>
                              <span className="font-mono tabular-nums w-7 text-right">{Math.round(util)}%</span>
                            </div>
                          </td>
                          <td className="py-2 px-3.5 text-right font-medium capitalize text-emerald-600 dark:text-emerald-400">
                            {cl.status || 'healthy'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Row 3: Security Alerts + Recent Business Activities */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                  Security Alerts ({openAlerts.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate?.('sec_center')}
                  className="text-[11px] text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                >
                  Security Center
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#123263] max-h-[210px] overflow-y-auto">
                {openAlerts.length === 0 ? (
                  <p className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    No active security or fraud alerts.
                  </p>
                ) : (
                  openAlerts.slice(0, 5).map((al) => (
                    <div key={al.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-white truncate">
                          {al.scenario} — {al.organization_name}
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          Risk score {al.risk_score} · Exposure {formatCurrency(al.estimated_exposure_usd || 0)}
                        </p>
                      </div>
                      <span className="text-[11px] font-medium text-red-600 dark:text-red-400 capitalize shrink-0">
                        {al.severity}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                  Recent Business Activities
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate?.('sec_audit')}
                  className="text-[11px] text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                >
                  Audit Log
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#123263] max-h-[210px] overflow-y-auto">
                {recentActivities.length === 0 ? (
                  <p className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    No recent activity recorded.
                  </p>
                ) : (
                  recentActivities.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => onNavigate?.(act.target)}
                      className="w-full text-left px-3.5 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-[#123263]"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-white truncate">{act.title}</p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">{act.meta}</p>
                      </div>
                      <span className="font-mono text-[10px] text-slate-400 shrink-0">{act.time}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Expandable Secondary Telemetry */}
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowSecondary((p) => !p)}
              className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
            >
              <span className="inline-flex items-center gap-1.5">
                {showSecondary ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                Financial &amp; Gateway Breakdown
              </span>
              <span className="text-[10.5px] text-slate-400">
                ARR {formatCurrency(f.arrUsd)} · Avg Rev/1M tok ETB {f.avgRevenuePer1MTokensUsd}
              </span>
            </button>
            {showSecondary && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 px-3.5 py-3 border-t border-[#D4D8E0] dark:border-[#1B417D] text-[11px] bg-slate-50/40 dark:bg-[#081C3D]/50">
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Deferred Credits</p>
                  <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatCurrency(f.deferredPrepaidCreditsUsd)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Outstanding A/R</p>
                  <p className="font-mono font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
                    {formatCurrency(f.outstandingBalancesUsd)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Active API Keys</p>
                  <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">{c.activeApiKeys}</p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Failed / 429 Reqs</p>
                  <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">{inf.failedRequests}</p>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* BUSINESS PERFORMANCE VIEW */}
      {view === 'performance' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-8 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-3.5">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white mb-2">
                Revenue, Cost &amp; Gross Margin ({days}D)
              </h3>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={daily.slice(-14).map((d: any) => ({ ...d, dayLabel: shortDay(d.day) }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94A3B8" strokeOpacity={0.2} />
                    <XAxis dataKey="dayLabel" tick={{ fontSize: 10, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} tickFormatter={(v) => `ETB ${v}`} />
                    <Tooltip content={<ChartTooltip format="currency" />} />
                    <Bar dataKey="revenue_usd" name="Revenue" fill="#93C5FD" radius={[2, 2, 0, 0]} />
                    <Bar dataKey="margin_usd" name="Gross Margin" fill="#2563EB" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="lg:col-span-4 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">MRR by Plan</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#123263]">
                {(data.charts?.byPlan || []).map((p: any) => (
                  <div key={p.plan_name} className="px-3.5 py-2.5 flex justify-between text-xs">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white">{p.plan_name}</p>
                      <p className="text-[10.5px] text-slate-400">{p.subscriber_count} orgs</p>
                    </div>
                    <span className="font-mono font-semibold tabular-nums">{formatCurrency(p.mrr_usd)}/mo</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex justify-between">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Top Customers by Revenue &amp; Margin</h3>
              <CreditCard className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50/70 dark:bg-[#081C3D] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3.5 font-medium">Organization</th>
                    <th className="py-2 px-3 font-medium">Segment</th>
                    <th className="py-2 px-3 font-medium text-right">Tokens</th>
                    <th className="py-2 px-3 font-medium text-right">Revenue</th>
                    <th className="py-2 px-3.5 font-medium text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#123263]">
                  {byCustomer.map((row: any) => (
                    <tr key={row.id} onClick={() => onSelectCustomer?.(row.id)} className="hover:bg-slate-50 dark:hover:bg-[#123263] cursor-pointer">
                      <td className="py-2 px-3.5 font-medium text-slate-900 dark:text-white">{row.organization_name}</td>
                      <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{row.category}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatTokens(row.total_tokens)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatCurrency(row.revenue_usd)}</td>
                      <td className="py-2 px-3.5 text-right font-mono tabular-nums text-[#2563EB] dark:text-[#60A5FA]">{formatCurrency(row.margin_usd)}</td>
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-3.5 space-y-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-900 dark:text-white">Financial</h4>
            <div className="flex justify-between"><span className="text-slate-500">ARR</span><span className="font-mono">{formatCurrency(f.arrUsd)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Rev / Customer</span><span className="font-mono">{formatCurrency(f.revenuePerCustomerUsd)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Outstanding A/R</span><span className="font-mono text-amber-600">{formatCurrency(f.outstandingBalancesUsd)}</span></div>
          </div>
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-3.5 space-y-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-900 dark:text-white">Consumption</h4>
            <div className="flex justify-between"><span className="text-slate-500">Requests</span><span className="font-mono">{c.totalRequests.toLocaleString()}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Cached Tokens</span><span className="font-mono">{formatTokens(c.cachedTokens)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Active Keys</span><span className="font-mono">{c.activeApiKeys}</span></div>
          </div>
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-3.5 space-y-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-900 dark:text-white">Infrastructure</h4>
            <div className="flex justify-between"><span className="text-slate-500">GPU Memory</span><span className="font-mono">{inf.gpuMemoryUtilizationPct}%</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Latency</span><span className="font-mono">{inf.avgLatencyMs}ms</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Alerts</span><span className="font-mono text-red-600">{inf.capacityAlerts}</span></div>
          </div>
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-3.5 space-y-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-900 dark:text-white">AI Governance</h4>
            <div className="flex justify-between"><span className="text-slate-500">Active Agents</span><span className="font-mono">{activeAgents}/{totalAgents}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Pending Approvals</span><span className="font-mono">{pendingApprovals.length}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Open Threats</span><span className="font-mono text-amber-600">{openAlerts.length}</span></div>
          </div>
        </div>
      )}
    </div>
  );
};
