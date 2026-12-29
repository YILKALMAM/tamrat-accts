import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Cpu,
  CreditCard,
  Lock,
  Network,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch, formatCurrencyExact } from '../lib/api';

type MultiAgentTab = 'orchestrator' | 'agents' | 'approvals';

interface MultiAgentModuleProps {
  initialTab?: MultiAgentTab;
  initialAgentKey?: string;
}

const AGENT_ICONS: Record<string, any> = {
  executive_bi: TrendingUp,
  demand_capacity: Cpu,
  dynamic_pricing: ArrowRight,
  customer_intelligence: Users,
  security_fraud: ShieldAlert,
  billing_financial: CreditCard,
};

export const MultiAgentModule: React.FC<MultiAgentModuleProps> = ({
  initialTab = 'orchestrator',
  initialAgentKey = 'executive_bi',
}) => {
  const [tab, setTab] = useState<MultiAgentTab>(initialTab);
  const [overview, setOverview] = useState<any>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Orchestrator state
  const [taskPrompt, setTaskPrompt] = useState(
    'Prepare an executive quarterly review consolidating revenue leakage, H200 GPU capacity headroom, dynamic pricing margin expansion, and open fraud containment.'
  );
  const [routingStrategy, setRoutingStrategy] = useState<'auto_routed' | 'full_council' | 'single_agent'>('full_council');
  const [selectedAgents, setSelectedAgents] = useState<string[]>([
    'demand_capacity',
    'dynamic_pricing',
    'customer_intelligence',
    'security_fraud',
    'billing_financial',
    'executive_bi',
  ]);
  const [orchBusy, setOrchBusy] = useState(false);
  const [orchResult, setOrchResult] = useState<any>(null);

  // Direct Specialist Agent Consultation
  const [activeAgentKey, setActiveAgentKey] = useState<string>(initialAgentKey);
  const [directPrompt, setDirectPrompt] = useState('Analyze MRR, ARR, gross margin, and top profitable AI models.');
  const [directBusy, setDirectBusy] = useState(false);
  const [directResult, setDirectResult] = useState<any>(null);

  // Authority & Approvals
  const [reviewNotesById, setReviewNotesById] = useState<Record<string, string>>({});
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);

  // Run Drilldown
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setActiveAgentKey(initialAgentKey);
    setDirectResult(null);
  }, [initialAgentKey]);

  const load = async () => {
    const res = await apiFetch('/multi-agent/overview');
    setOverview(res);
  };

  useEffect(() => {
    load().catch((err) => setBanner({ type: 'err', text: err?.message || 'Failed to load multi-agent overview.' }));
  }, []);

  const handleRunOrchestrator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskPrompt.trim()) return;
    setOrchBusy(true);
    setBanner(null);
    try {
      const res = await apiFetch('/multi-agent/orchestrate', {
        method: 'POST',
        body: JSON.stringify({
          taskPrompt,
          routingStrategy,
          selectedAgents: routingStrategy === 'single_agent' ? selectedAgents : undefined,
          simulatePrimaryFailure: false,
          createProposals: true,
        }),
      });
      setOrchResult(res);
      setBanner({
        type: 'ok',
        text: `Central Orchestrator coordinated ${res.participatingAgents.length} agent(s) (${res.proposalsCreated.length} proposal(s) queued for approval).`,
      });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Orchestration failed.' });
    } finally {
      setOrchBusy(false);
    }
  };

  const handleConsultAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directPrompt.trim()) return;
    setDirectBusy(true);
    setBanner(null);
    try {
      const res = await apiFetch(`/multi-agent/agents/${activeAgentKey}/invoke`, {
        method: 'POST',
        body: JSON.stringify({
          taskPrompt: directPrompt,
          simulatePrimaryFailure: false,
          createProposal: true,
        }),
      });
      setDirectResult(res);
      if (res.proposedAction) {
        setBanner({
          type: 'ok',
          text: `${res.agentName} completed analysis and submitted "${res.proposedAction.title}" to the Agent Workflows queue.`,
        });
      }
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Agent consultation failed.' });
    } finally {
      setDirectBusy(false);
    }
  };

  const handleReviewApproval = async (approvalId: string, decision: 'approve' | 'reject') => {
    setBusyApprovalId(approvalId);
    setBanner(null);
    try {
      const res = await apiFetch<any>(`/multi-agent/approvals/${approvalId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewNotes: reviewNotesById[approvalId] || undefined,
        }),
      });
      setBanner({
        type: 'ok',
        text:
          decision === 'approve'
            ? `Authorized and executed proposal: ${res.approval?.title}`
            : `Rejected proposal: ${res.approval?.title}`,
      });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Authority review failed.' });
    } finally {
      setBusyApprovalId(null);
    }
  };

  const toggleSelectedAgent = (key: string) => {
    setSelectedAgents((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  if (!overview) {
    return (
      <div className="h-72 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl animate-pulse" />
    );
  }

  const agents = overview.agents || [];
  const approvals = overview.approvals || [];
  const recentRuns = overview.recentRuns || [];
  const agentPerformance = overview.agentPerformance || {};
  const comparisonSeries = overview.comparisonSeries || [];
  const workflowMetrics = overview.workflowMetrics || {};
  const activeDef = agents.find((a: any) => a.agent_key === activeAgentKey) || agents[0];
  const activePerf = activeDef ? agentPerformance[activeDef.agent_key] || null : null;

  const parseJsonArr = (raw: string | undefined): any[] => {
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Coordinated Agents</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[#0B2545] dark:text-white">
            {overview.metrics?.totalAgents || 6}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Defined tools &amp; scoped access</p>
        </div>
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Multi-Agent Communication</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">Orchestrated</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">No unrestricted cross-access</p>
        </div>
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Authority &amp; Approval Queue</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
            {overview.metrics?.pendingApprovals || 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Human authorization required</p>
        </div>
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Workflow Approval Rate</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {workflowMetrics.approvalRatePct ?? 100}%
          </p>
          <p className="mt-1 text-xs text-[#2563EB] dark:text-[#60A5FA] font-medium">
            {workflowMetrics.executedCount ?? 0} executed · {overview.metrics?.totalRuns || 0} orchestrator runs
          </p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'orchestrator', label: 'Central Orchestrator', icon: Network },
            { id: 'agents', label: '6 Specialized Agents', icon: Bot },
            {
              id: 'approvals',
              label: `Authority & Approval System (${overview.metrics?.pendingApprovals || 0})`,
              icon: ShieldCheck,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as MultiAgentTab)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-[#E2E5EB] dark:hover:bg-[#123263] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => load().catch(() => {})}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh State
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex justify-between gap-4 ${
            banner.type === 'ok'
              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: CENTRAL MULTI-AGENT ORCHESTRATOR */}
      {tab === 'orchestrator' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Central Multi-Agent Orchestrator &amp; Communication Hub
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  A central orchestrator coordinates the agents, routing tasks, exchanging authorized information and consolidating findings. Agents do not have unrestricted access to each other’s records.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {[
                'Prepare an executive quarterly review consolidating revenue leakage, H200 GPU capacity headroom, dynamic pricing margin expansion, and open fraud containment.',
                'Evaluate low-margin AI models and recommend retail pricing & volume discount adjustments without violating contract floors.',
                'Audit overdue invoices, billing reconciliation variance, and critical customer churn retention options.',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTaskPrompt(preset)}
                  className="px-3 py-1.5 bg-[#E2E5EB] dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg text-slate-700 dark:text-slate-300 hover:border-[#2563EB] text-left"
                >
                  {preset.slice(0, 78)}...
                </button>
              ))}
            </div>

            <form onSubmit={handleRunOrchestrator} className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-2">
                <select
                  value={routingStrategy}
                  onChange={(e) => setRoutingStrategy(e.target.value as any)}
                  className="px-3 py-2 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg bg-slate-50 dark:bg-[#071836] text-slate-900 dark:text-white"
                >
                  <option value="full_council">Full 6-Agent Executive Council</option>
                  <option value="auto_routed">Auto-Route Relevant Specialists + CBIO</option>
                  <option value="single_agent">Targeted Agent Selection</option>
                </select>
                <input
                  value={taskPrompt}
                  onChange={(e) => setTaskPrompt(e.target.value)}
                  placeholder="Enter a multi-domain directive for the Central Orchestrator..."
                  className="flex-1 min-w-64 px-3.5 py-2 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={orchBusy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2563EB] text-white font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  {orchBusy ? 'Coordinating Agents...' : 'Run Orchestrator'}
                </button>
              </div>

              {routingStrategy === 'single_agent' && (
                <div className="flex flex-wrap gap-3 p-3 bg-slate-50 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
                  {agents.map((a: any) => (
                    <label key={a.agent_key} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={selectedAgents.includes(a.agent_key)}
                        onChange={() => toggleSelectedAgent(a.agent_key)}
                      />
                      <span>{a.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </form>

            {orchResult && (
              <div className="space-y-5 pt-2">
                <div className="border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
                  <div className="bg-[#0B2545] dark:bg-[#123263] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-sky-300" />
                      <span className="font-semibold">Consolidated Executive BI Brief</span>
                      <span className="text-sky-200 font-mono">· {orchResult.participatingAgents.length} agents</span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-sky-100 flex gap-4">
                      <span>Proposals Queued: {orchResult.proposalsCreated.length}</span>
                    </div>
                  </div>
                  <div className="p-4 bg-white dark:bg-[#071836] text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {orchResult.consolidatedBrief}
                  </div>
                </div>

                {orchResult.interAgentMessages?.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Multi-Agent Communication (Central Orchestrator Mediated)
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {orchResult.interAgentMessages.map((msg: any) => (
                        <div
                          key={msg.id}
                          className="p-3.5 bg-[#E2E5EB] dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#0B2545] dark:text-white font-semibold">
                            <span>
                              {msg.fromAgent} → {msg.toAgent}
                            </span>
                            <span className="text-[#2563EB] dark:text-[#60A5FA]">{msg.mediatedBy}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{msg.sharedSummary}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Authorized Exchange: {msg.authorizedScope} · Restricted: {msg.withheldRecords}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Specialist Findings, Authorized Data &amp; Boundaries
                  </h4>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {orchResult.agentOutputs.map((out: any) => (
                      <div
                        key={out.agentKey}
                        className="p-4 bg-white dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">{out.agentName}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {out.department}
                            </p>
                          </div>
                        </div>
                        <div className="p-3 bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                          {out.answer}
                        </div>
                        {out.authorizedDatasets?.length > 0 && (
                          <p className="text-[11px] text-[#2563EB] dark:text-[#60A5FA]">
                            Authorized Data: {out.authorizedDatasets.join(', ')}
                          </p>
                        )}
                        {out.restrictedBoundaries?.length > 0 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Restrictions: {out.restrictedBoundaries.join(' · ')}
                          </p>
                        )}
                        {out.proposedAction && (
                          <div className="pt-1 flex items-center justify-between text-[11px] text-[#2563EB] dark:text-[#60A5FA] font-medium">
                            <span>Authority Proposal: {out.proposedAction.title}</span>
                            <button type="button" onClick={() => setTab('approvals')} className="underline shrink-0">
                              Review
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 6-Agent Performance Comparison Chart */}
          {comparisonSeries.length > 0 && (
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
                    Cross-Agent Performance Overview
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Executed runs, response speed, and approved financial impact across all six specialized agents
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparisonSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.2} />
                      <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B2545',
                          border: '1px solid #1B417D',
                          borderRadius: '8px',
                          fontSize: '12px',
                          color: '#fff',
                        }}
                      />
                      <Bar dataKey="runs" name="Executed Runs" fill="#2563EB" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="avgLatencyMs" name="Avg Response (ms)" fill="#60A5FA" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparisonSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.2} />
                      <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B2545',
                          border: '1px solid #1B417D',
                          borderRadius: '8px',
                          fontSize: '12px',
                          color: '#fff',
                        }}
                      />
                      <Bar dataKey="approvedImpactUsd" name="Approved Financial Impact (ETB)" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* Orchestrator Run History */}
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                Recent Multi-Agent Orchestrator Runs (Click row to inspect brief)
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50 dark:bg-[#123263] text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-medium">Directive</th>
                    <th className="py-2.5 px-4 font-medium">Routing Mode</th>
                    <th className="py-2.5 px-4 font-medium">Agents</th>
                    <th className="py-2.5 px-4 font-medium text-right">Proposals</th>
                    <th className="py-2.5 px-4 font-medium text-right">Response Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#123263]">
                  {recentRuns.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500 dark:text-slate-400">
                        No orchestrator runs recorded yet. Submit a directive above to coordinate the council.
                      </td>
                    </tr>
                  ) : (
                    recentRuns.map((r: any) => {
                      const count = parseJsonArr(r.participating_agents_json).length;
                      const isExpanded = expandedRunId === r.id;
                      const strategyLabel =
                        r.routing_strategy === 'full_council'
                          ? 'Full Council'
                          : r.routing_strategy === 'auto_routed'
                            ? 'Auto-Routed'
                            : 'Targeted';
                      return (
                        <React.Fragment key={r.id}>
                          <tr
                            onClick={() => setExpandedRunId(isExpanded ? null : r.id)}
                            className="cursor-pointer hover:bg-slate-50 dark:hover:bg-[#123263]"
                          >
                            <td className="py-2.5 px-4 max-w-md truncate font-medium text-slate-900 dark:text-white">
                              {r.task_prompt}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{strategyLabel}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {count} agents
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                              {r.proposals_created_count}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.total_latency_ms}ms</td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-slate-50 dark:bg-[#071836]">
                              <td colSpan={5} className="p-4 text-xs space-y-2">
                                <p className="font-semibold text-[#0B2545] dark:text-[#60A5FA]">Consolidated Brief</p>
                                <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed">
                                  {r.consolidated_brief}
                                </p>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: 6 SPECIALIZED AGENTS REGISTRY & CONSULTATION */}
      {tab === 'agents' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-2.5">
            {agents.map((a: any) => {
              const Icon = AGENT_ICONS[a.agent_key] || Bot;
              const isSelected = a.agent_key === activeDef?.agent_key;
              const perf = agentPerformance[a.agent_key];
              return (
                <button
                  key={a.agent_key}
                  onClick={() => {
                    setActiveAgentKey(a.agent_key);
                    setDirectResult(null);
                  }}
                  className={`w-full text-left p-4 rounded-xl border transition-colors ${
                    isSelected
                      ? 'bg-[#2563EB] border-[#2563EB] text-white'
                      : 'bg-white dark:bg-[#0D254C] border-[#D4D8E0] dark:border-[#1B417D] text-slate-900 dark:text-white hover:bg-[#E2E5EB] dark:hover:bg-[#123263]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${isSelected ? 'text-blue-100' : 'text-[#2563EB] dark:text-[#60A5FA]'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold">{a.name}</p>
                      <p className={`text-[11px] mt-0.5 ${isSelected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                        {a.persona_title} · {a.department}
                      </p>
                      <p className={`text-xs mt-1.5 leading-relaxed ${isSelected ? 'text-blue-50' : 'text-slate-600 dark:text-slate-300'}`}>
                        {a.primary_objective}
                      </p>
                      {perf && (
                        <div
                          className={`mt-2.5 pt-2 border-t flex flex-wrap gap-3 text-[11px] font-mono tabular-nums ${
                            isSelected ? 'border-blue-400/40 text-blue-100' : 'border-slate-100 dark:border-[#183B73] text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span>{perf.totalRuns} runs</span>
                          <span>{perf.avgLatencyMs}ms avg</span>
                          <span>{perf.successRatePct}% pass</span>
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {activeDef && (
            <div className="lg:col-span-8 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-5 text-xs">
              <div className="border-b border-[#D4D8E0] dark:border-[#1B417D] pb-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">{activeDef.persona_title}</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500 dark:text-slate-400">Department: {activeDef.department}</span>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">{activeDef.name}</h3>
                <div className="p-3 rounded-lg bg-[#E2E5EB]/80 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D]">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0B2545] dark:text-[#60A5FA]">
                    Primary Objective
                  </p>
                  <p className="text-slate-800 dark:text-slate-100 mt-0.5 leading-relaxed">
                    {activeDef.primary_objective}
                  </p>
                </div>
              </div>

              {/* Agent Live Performance Scorecard & Domain KPIs */}
              {activePerf && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D]">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Executed Runs</p>
                      <p className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {activePerf.totalRuns}
                      </p>
                      <p className="text-[11px] text-[#2563EB] dark:text-[#60A5FA]">
                        {activePerf.successRatePct}% completion rate
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D]">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Avg Response Time</p>
                      <p className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {activePerf.avgLatencyMs}ms
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        P95: {activePerf.p95LatencyMs}ms
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D]">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Workflows Executed</p>
                      <p className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {activePerf.proposalsExecuted}/{activePerf.proposalsTotal}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Approved actions
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D]">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Approved Impact</p>
                      <p className="text-lg font-semibold tabular-nums text-[#2563EB] dark:text-[#60A5FA] mt-0.5">
                        {formatCurrencyExact(activePerf.approvedFinancialImpactUsd)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Verified financial value
                      </p>
                    </div>
                  </div>

                  {activePerf.domainMetrics?.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {activePerf.domainMetrics.map((dm: any) => (
                        <div
                          key={dm.label}
                          className="p-3 rounded-xl bg-[#E2E5EB]/70 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D]"
                        >
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">{dm.label}</p>
                          <p className="text-base font-semibold text-[#0B2545] dark:text-white tabular-nums mt-0.5">
                            {dm.value}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{dm.hint}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {activePerf.dailySeries?.length > 0 && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                          Activity &amp; Response Performance Trend
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Runs vs Response Time (ms)
                        </span>
                      </div>
                      <div className="h-44">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={activePerf.dailySeries}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.2} />
                            <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748B' }} />
                            <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#0B2545',
                                border: '1px solid #1B417D',
                                borderRadius: '8px',
                                fontSize: '12px',
                                color: '#fff',
                              }}
                            />
                            <Area
                              type="monotone"
                              dataKey="runs"
                              name="Executed Tasks"
                              stroke="#2563EB"
                              fill="#2563EB"
                              fillOpacity={0.25}
                            />
                            <Area
                              type="monotone"
                              dataKey="avgLatencyMs"
                              name="Avg Response (ms)"
                              stroke="#38BDF8"
                              fill="#38BDF8"
                              fillOpacity={0.2}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#D4D8E0] dark:border-[#1B417D]">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D]">
                  <h4 className="font-semibold text-slate-900 dark:text-white mb-1.5">Defined Responsibilities</h4>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc list-inside">
                    {parseJsonArr(activeDef.responsibilities_json).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D]">
                    <h4 className="font-semibold text-slate-900 dark:text-white mb-1.5 flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                      Analytical Tools
                    </h4>
                    <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc list-inside">
                      {parseJsonArr(activeDef.analytical_tools_json).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D]">
                    <h4 className="font-semibold text-slate-900 dark:text-white mb-1.5">Key Performance Indicators</h4>
                    <ul className="space-y-1 text-slate-600 dark:text-slate-300 list-disc list-inside">
                      {parseJsonArr(activeDef.kpis_json).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
                <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-[#123263] border border-blue-200 dark:border-[#1B417D]">
                  <h4 className="font-semibold text-[#2563EB] dark:text-[#60A5FA] mb-1.5">Authorized Data Access</h4>
                  <ul className="space-y-1 text-slate-700 dark:text-slate-200 list-disc list-inside">
                    {parseJsonArr(activeDef.authorized_domains_json).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D]">
                  <h4 className="font-semibold text-slate-900 dark:text-white mb-1.5">Decision-Making Boundaries</h4>
                  <ul className="space-y-1 text-slate-700 dark:text-slate-300 list-disc list-inside">
                    {parseJsonArr(activeDef.decision_boundaries_json).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-3.5 rounded-xl bg-red-50/60 dark:bg-[#071836] border border-red-200 dark:border-red-900/60">
                  <h4 className="font-semibold text-red-700 dark:text-red-400 mb-1.5 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    Security Restrictions
                  </h4>
                  <ul className="space-y-1 text-slate-700 dark:text-slate-300 list-disc list-inside">
                    {parseJsonArr(activeDef.security_restrictions_json).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                    {parseJsonArr(activeDef.restricted_domains_json).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <form onSubmit={handleConsultAgent} className="pt-3 border-t border-[#D4D8E0] dark:border-[#1B417D] space-y-2.5">
                <label className="block font-semibold text-slate-900 dark:text-white">
                  Consult {activeDef.name} Directly
                </label>
                <div className="flex gap-2">
                  <input
                    value={directPrompt}
                    onChange={(e) => setDirectPrompt(e.target.value)}
                    placeholder={`Ask ${activeDef.name} a business or operational question...`}
                    className="flex-1 px-3.5 py-2 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={directBusy}
                    className="px-4 py-2 bg-[#2563EB] text-white font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap"
                  >
                    {directBusy ? 'Running...' : 'Ask Agent'}
                  </button>
                </div>
              </form>

              {directResult && (
                <div className="p-4 bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
                  <div className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {directResult.answer}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: AUTHORITY & HUMAN APPROVAL SYSTEM */}
      {tab === 'approvals' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Workflow Actions</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {workflowMetrics.totalWorkflows ?? approvals.length}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {workflowMetrics.executedCount ?? 0} executed · {workflowMetrics.rejectedCount ?? 0} rejected
              </p>
            </div>
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Workflow Approval Rate</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                {workflowMetrics.approvalRatePct ?? 100}%
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Human-in-the-loop review</p>
            </div>
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Approved Financial Impact</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatCurrencyExact(Number(workflowMetrics.totalApprovedImpactUsd || 0))}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Verified executed value</p>
            </div>
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Pending Queue Impact</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-[#0B2545] dark:text-white">
                {formatCurrencyExact(Number(workflowMetrics.pendingImpactUsd || 0))}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {workflowMetrics.pendingCount ?? 0} awaiting sign-off
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#D4D8E0] dark:border-[#1B417D] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Authority &amp; Approval System
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Specialized agents cannot independently commit pricing changes, cloud capacity purchases, key revocations, retention discounts, or financial adjustments without authorized human approval
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-[#123263]">
            {approvals.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No authority approval items queued.
              </div>
            ) : (
              approvals.map((item: any) => {
                const reqRoles = parseJsonArr(item.required_roles_json);
                const isPending = item.status === 'pending';
                const actionLabel = String(item.action_type || '').replace(/_/g, ' ');
                return (
                  <div key={item.id} className="p-5 text-xs space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1 max-w-3xl">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-[#0B2545] dark:text-[#60A5FA]">
                            {item.source_agent_name || item.source_agent_key}
                          </span>
                          <span>·</span>
                          <span className="capitalize">{actionLabel}</span>
                          <span>·</span>
                          <span className="tabular-nums font-medium text-slate-700 dark:text-slate-300">
                            Impact: {formatCurrencyExact(Number(item.financial_impact_usd || 0))}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{item.title}</p>
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{item.rationale}</p>
                        {reqRoles.length > 0 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Required Authority: <span className="font-medium text-slate-700 dark:text-slate-200">{reqRoles.join(' / ')}</span>
                          </p>
                        )}
                      </div>

                      <div className="shrink-0 text-right">
                        <span
                          className={`inline-block px-2.5 py-1 rounded text-[11px] font-medium capitalize ${
                            item.status === 'executed'
                              ? 'bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA]'
                              : item.status === 'rejected'
                                ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {item.status}
                        </span>
                      </div>
                    </div>

                    {isPending ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          value={reviewNotesById[item.id] || ''}
                          onChange={(e) => setReviewNotesById({ ...reviewNotesById, [item.id]: e.target.value })}
                          placeholder="Optional approval notes..."
                          className="flex-1 min-w-56 px-3 py-1.5 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-white"
                        />
                        <button
                          disabled={busyApprovalId === item.id}
                          onClick={() => handleReviewApproval(item.id, 'approve')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#2563EB] text-white font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve &amp; Execute
                        </button>
                        <button
                          disabled={busyApprovalId === item.id}
                          onClick={() => handleReviewApproval(item.id, 'reject')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 border border-[#C4CAD4] dark:border-[#204D94] text-slate-700 dark:text-slate-200 font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-[#123263] disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Reviewed by {item.reviewed_by_email}{item.review_notes ? ` · ${item.review_notes}` : ''}
                      </p>
                    )}
                  </div>
                );
              })
            )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
