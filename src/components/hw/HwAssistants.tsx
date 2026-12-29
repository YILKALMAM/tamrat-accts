import React, { useEffect, useState } from 'react';
import {
  getBillingSummary,
  getSupportData,
  listAlerts,
  listAssistants,
  listCustomersSummary,
  listOrders,
  listPackages,
  listServers,
  recordAssistantSummary,
  toggleAssistant,
} from '../../lib/firestoreStore';
import {
  fetchLiveAgentsOverview,
  reviewLiveApproval,
  runLiveAgentCheck,
  runLiveOrchestrator,
  toggleLiveAgent,
  type LiveAgentsOverview,
  type LiveSnapshot,
  type OrchestratorApproval,
  type OrchestratorResult,
} from '../../lib/liveAgentsApi';
import { parseUserFriendlyError } from '../../lib/firebase';
import { ConfirmModal, EmptyState, ErrorNotice, StatusLabel, SuccessNotice, formatEtb, type HwStatus } from './shared';
import { Check, Play, Send, Square, X } from 'lucide-react';

async function collectLiveSnapshot(): Promise<LiveSnapshot> {
  const [servers, alerts, orders, billing, customers, packages, support] = await Promise.all([
    listServers(),
    listAlerts(),
    listOrders('', 'admin'),
    getBillingSummary('', 'admin'),
    listCustomersSummary(),
    listPackages('admin'),
    getSupportData('', 'admin'),
  ]);

  const srvList = servers || [];
  const running = srvList.filter((s: any) => s.isRunning);
  const ordList = orders || [];

  return {
    runningServers: running.length,
    totalServers: srvList.length,
    problemServers: srvList.filter((s: any) => s.status === 'problem').map((s: any) => String(s.name)),
    warningServers: srvList.filter((s: any) => s.status === 'warning').map((s: any) => String(s.name)),
    openAlerts: (alerts || []).length,
    activeOrders: ordList.filter((o: any) => o.step === 'active').length,
    waitingOrders: ordList.filter((o: any) => ['ordered', 'checked', 'approved', 'setup'].includes(o.step)).length,
    paidEtb: Number(billing?.summary?.totalPaidEtb || 0),
    dueEtb: Number(billing?.summary?.totalDueEtb || 0),
    totalCustomers: (customers || []).length,
    totalPackages: (packages || []).length,
    openTickets: (support?.tickets || []).filter((t: any) => t.status !== 'resolved').length,
  };
}

function buildLocalFallbackSummary(key: string, snap: LiveSnapshot): string {
  switch (key) {
    case 'hardware_orchestration':
      return (
        `${snap.runningServers} of ${snap.totalServers} servers running. ${snap.openAlerts} alert(s) open.` +
        (snap.problemServers.length ? ` Problem on: ${snap.problemServers.join(', ')}.` : '') +
        (snap.warningServers.length ? ` Warning on: ${snap.warningServers.join(', ')}.` : '') +
        (!snap.problemServers.length && !snap.warningServers.length && snap.runningServers > 0
          ? ' All running servers look good.'
          : '')
      );
    case 'business_intelligence':
      return `${snap.paidEtb > 0 ? formatEtb(snap.paidEtb) : 'ETB 0'} collected, ${formatEtb(snap.dueEtb)} due. ${snap.activeOrders} active order(s), ${snap.waitingOrders} waiting.`;
    case 'customer_intelligence':
      return `${snap.totalCustomers} customer(s) tracked.`;
    case 'commercial_optimization':
      return `${snap.totalPackages} active package(s) configured across Compute, Storage, Connectivity, and Bundles.`;
    case 'customer_support_rag':
      return `${snap.openTickets} open support ticket(s) waiting for review.`;
    case 'security_fraud':
      return `Google Sign-In verification active. ${snap.openTickets} ticket(s) waiting and ${snap.openAlerts} server alert(s) open.`;
    case 'ai_infrastructure':
      return `${Math.max(0, snap.totalServers - snap.runningServers)} standby/stopped server(s) ready for backup or expansion.`;
    default:
      return `Summary: ${snap.runningServers}/${snap.totalServers} servers running, ${snap.activeOrders} active orders, ${snap.openAlerts} alerts, ${snap.openTickets} open tickets, ${formatEtb(snap.dueEtb)} due.`;
  }
}

export const HwAssistants: React.FC = () => {
  const [assistants, setAssistants] = useState<any[]>([]);
  const [orchestratorOverview, setOrchestratorOverview] = useState<LiveAgentsOverview | null>(null);
  const [orchestratorConnected, setOrchestratorConnected] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stopTarget, setStopTarget] = useState<any | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Central orchestrator modal / drawer state
  const [showOrchestrator, setShowOrchestrator] = useState(false);
  const [orchQuestion, setOrchQuestion] = useState('');
  const [orchStrategy, setOrchStrategy] = useState<'auto_routed' | 'full_council'>('auto_routed');
  const [orchBusy, setOrchBusy] = useState(false);
  const [orchResult, setOrchResult] = useState<OrchestratorResult | null>(null);

  // Individual assistant run modal
  const [runTarget, setRunTarget] = useState<any | null>(null);
  const [runQuestion, setRunQuestion] = useState('');
  const [runResult, setRunResult] = useState<{
    text: string;
    modelLabel?: string;
    handoff?: { reason: string; ownerAgentName: string } | null;
    proposedTitle?: string | null;
  } | null>(null);
  const [runningCheck, setRunningCheck] = useState(false);

  // Approval confirmation modal
  const [approvalTarget, setApprovalTarget] = useState<{
    approval: OrchestratorApproval;
    decision: 'approve' | 'reject';
  } | null>(null);
  const [reviewingApproval, setReviewingApproval] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [fsList, orchRes] = await Promise.allSettled([listAssistants(), fetchLiveAgentsOverview()]);

      const liveOverview = orchRes.status === 'fulfilled' ? orchRes.value : null;
      setOrchestratorOverview(liveOverview);
      setOrchestratorConnected(Boolean(liveOverview?.connected));

      const baseList = fsList.status === 'fulfilled' ? fsList.value || [] : [];
      const liveMap = new Map((liveOverview?.assistants || []).map((a) => [a.key, a]));

      const merged = (baseList.length > 0 ? baseList : liveOverview?.assistants || []).map((a: any) => {
        const live = liveMap.get(a.key);
        const isRunning = live ? live.isRunning : Boolean(a.isRunning);
        return {
          ...a,
          name: live?.name || a.name,
          whatItDoes: live?.whatItDoes || a.whatItDoes,
          focus: live?.focus || a.focus,
          isRunning,
          runs: live?.runs ?? 0,
          lastSummary: a.lastSummary || live?.lastSummary || null,
          status: isRunning ? 'good' : 'no_data',
          statusLabel: isRunning ? 'Running' : 'Paused',
        };
      });

      setAssistants(merged);
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not load AI Assistants. Refresh the page and try again.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleStart = async (a: any) => {
    setBusyKey(a.key);
    setError(null);
    try {
      await Promise.allSettled([toggleAssistant(a.key, true), toggleLiveAgent(a.key, true)]);
      setNotice(`${a.name} is now running.`);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not start this assistant.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmStop = async () => {
    if (!stopTarget) return;
    setBusyKey(stopTarget.key);
    setError(null);
    try {
      await Promise.allSettled([
        toggleAssistant(stopTarget.key, false),
        toggleLiveAgent(stopTarget.key, false),
      ]);
      setNotice(`${stopTarget.name} is now paused.`);
      setStopTarget(null);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not pause this assistant.'));
      setStopTarget(null);
    } finally {
      setBusyKey(null);
    }
  };

  const handleAskOrchestrator = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = orchQuestion.trim();
    if (!q || orchBusy) return;
    setOrchBusy(true);
    setOrchResult(null);
    setError(null);
    try {
      const liveSnapshot = await collectLiveSnapshot();
      const result = await runLiveOrchestrator({
        question: q,
        routingStrategy: orchStrategy,
        forceRerun: false,
        liveSnapshot,
      });
      setOrchResult(result);
      const shortSummary = result.consolidatedBrief.slice(0, 260);
      await recordAssistantSummary('orchestrator', shortSummary).catch(() => {});
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'The orchestrator could not complete this request.'));
    } finally {
      setOrchBusy(false);
    }
  };

  const handleRunCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!runTarget) return;
    setRunningCheck(true);
    setRunResult(null);
    setError(null);
    try {
      const liveSnapshot = await collectLiveSnapshot();
      const prompt =
        runQuestion.trim() || `Give a short live status check for ${runTarget.name} using our latest data.`;

      try {
        const res = await runLiveAgentCheck(runTarget.key, { question: prompt, liveSnapshot });
        const summary = res.answer.slice(0, 260);
        await recordAssistantSummary(runTarget.key, summary).catch(() => {});
        setRunResult({
          text: res.answer,
          modelLabel: res.modelLabel,
          handoff: res.handoff,
          proposedTitle: res.proposedAction?.title || null,
        });
      } catch {
        const fallbackText = buildLocalFallbackSummary(runTarget.key, liveSnapshot);
        await recordAssistantSummary(runTarget.key, fallbackText).catch(() => {});
        setRunResult({
          text: fallbackText,
          modelLabel: 'Cloud Snapshot Check',
        });
      }
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'The assistant could not complete this check. Try again in a moment.'));
    } finally {
      setRunningCheck(false);
    }
  };

  const handleConfirmApproval = async () => {
    if (!approvalTarget) return;
    setReviewingApproval(true);
    setError(null);
    try {
      await reviewLiveApproval(approvalTarget.approval.id, approvalTarget.decision);
      setNotice(
        approvalTarget.decision === 'approve'
          ? `Approved "${approvalTarget.approval.title}".`
          : `Rejected "${approvalTarget.approval.title}".`
      );
      setApprovalTarget(null);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not record your approval decision.'));
      setApprovalTarget(null);
    } finally {
      setReviewingApproval(false);
    }
  };

  const pendingApprovals = (orchestratorOverview?.approvals || []).filter((a) => a.status === 'pending');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">AI Assistants</h1>
          <p className="text-sm text-slate-600 mt-1">
            Coordinate helper assistants, review action proposals, and run checks against live cloud data.
          </p>
        </div>
        <button
          onClick={() => {
            setShowOrchestrator(true);
            setOrchResult(null);
            if (!orchQuestion) {
              setOrchQuestion('Check our active servers, open orders, billing balances, and flag anything urgent.');
            }
          }}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          Ask orchestrator
        </button>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

      {/* Orchestrator Connection Summary */}
      {orchestratorOverview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Orchestrator</p>
            <div className="mt-2">
              <StatusLabel
                status={orchestratorConnected ? 'good' : 'warning'}
                customWord={orchestratorConnected ? 'Connected' : 'Standby'}
              />
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Active assistants</p>
            <p className="text-2xl font-semibold text-slate-900 mt-1">
              {orchestratorOverview.metrics.activeAgents} / {orchestratorOverview.metrics.totalAgents}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Waiting for approval</p>
            <p className="text-2xl font-semibold text-slate-900 mt-1">
              {orchestratorOverview.metrics.pendingApprovals}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Coordinated runs</p>
            <p className="text-2xl font-semibold text-slate-900 mt-1">
              {orchestratorOverview.metrics.totalRuns}
            </p>
          </div>
        </div>
      )}

      {/* Pending Approvals Queue */}
      {pendingApprovals.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Waiting for your approval</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Actions proposed by the orchestrator require an administrator decision before proceeding.
              </p>
            </div>
            <StatusLabel status="warning" customWord={`${pendingApprovals.length} pending`} />
          </div>
          <div className="divide-y divide-slate-100">
            {pendingApprovals.map((approval) => (
              <div key={approval.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-slate-500">
                    {approval.sourceAgentName || 'Assistant'} · {approval.actionType.replace(/_/g, ' ')}
                  </p>
                  <p className="text-sm font-semibold text-slate-900">{approval.title}</p>
                  {approval.rationale && (
                    <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">{approval.rationale}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setApprovalTarget({ approval, decision: 'approve' })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    onClick={() => setApprovalTarget({ approval, decision: 'reject' })}
                    className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Assistant Cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-52 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
      ) : assistants.length === 0 ? (
        <EmptyState
          title="No assistants found"
          description="Load example data from the Home page to initialize the helper assistant cards."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {assistants.map((a) => (
            <div key={a.key} className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500">{a.focus}</p>
                    <h2 className="text-xl font-semibold text-slate-900 mt-0.5">{a.name}</h2>
                  </div>
                  <StatusLabel status={a.status as HwStatus} customWord={a.statusLabel} />
                </div>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">{a.whatItDoes}</p>

                <div className="mt-4 pt-4 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Latest action</p>
                  <p className="text-xs text-slate-700 mt-2 leading-relaxed">
                    {a.lastSummary || 'No checks run yet.'}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                {a.isRunning ? (
                  <button
                    disabled={busyKey === a.key}
                    onClick={() => setStopTarget(a)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 disabled:opacity-50"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Stop
                  </button>
                ) : (
                  <button
                    disabled={busyKey === a.key}
                    onClick={() => handleStart(a)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Start
                  </button>
                )}
                <button
                  onClick={() => {
                    setRunTarget(a);
                    setRunQuestion('');
                    setRunResult(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
                >
                  Run now
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Recent Orchestrator Runs */}
      {orchestratorOverview && orchestratorOverview.recentRuns.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="text-lg font-semibold text-slate-900">Recent coordinated runs</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              History of requests routed through the multi-agent orchestrator.
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {orchestratorOverview.recentRuns.slice(0, 5).map((run) => (
              <div key={run.id} className="p-5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">
                    {run.participatingAgents.map((a) => a.name).join(', ') || 'Task Coordinator'}
                  </span>
                  <span>{run.totalLatencyMs} ms</span>
                </div>
                <p className="text-sm font-medium text-slate-900">{run.taskPrompt}</p>
                {run.consolidatedBrief && (
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{run.consolidatedBrief}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Central Orchestrator Modal */}
      {showOrchestrator && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[88vh] overflow-y-auto p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-semibold text-slate-900">Multi-Agent Orchestrator</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Routes your request to the right helper assistant(s) using live Firestore data.
                </p>
              </div>
              <button onClick={() => setShowOrchestrator(false)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAskOrchestrator} className="space-y-3">
              <textarea
                rows={3}
                value={orchQuestion}
                onChange={(e) => setOrchQuestion(e.target.value)}
                placeholder="Ask a question about servers, alerts, ETB billing, packages, or customer health..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-[#2563EB]"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <select
                  value={orchStrategy}
                  onChange={(e) => setOrchStrategy(e.target.value as 'auto_routed' | 'full_council')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                  aria-label="Routing mode"
                >
                  <option value="auto_routed">Auto-route to best assistant</option>
                  <option value="full_council">Consult all core assistants</option>
                </select>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowOrchestrator(false)}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={orchBusy || !orchQuestion.trim()}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    {orchBusy ? 'Coordinating...' : 'Run orchestrator'}
                  </button>
                </div>
              </div>
            </form>

            {orchResult && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    Lead: <strong className="text-slate-900">{orchResult.primaryAgent.name}</strong>
                    {orchResult.participatingAgents.length > 1
                      ? ` · Team: ${orchResult.participatingAgents.map((a) => a.name).join(', ')}`
                      : ''}
                  </span>
                  <span>
                    {orchResult.modelLabel} · {orchResult.totalLatencyMs} ms
                  </span>
                </div>

                {orchResult.duplicateDetected && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Returned cached result from a recent identical run to avoid duplicate work.
                  </p>
                )}

                {orchResult.interAgentMessages.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">Agent handoffs</p>
                    {orchResult.interAgentMessages.map((m, idx) => (
                      <p key={idx} className="text-xs text-slate-600">
                        <strong className="text-slate-800">{m.fromAgent}</strong> →{' '}
                        <strong className="text-slate-800">{m.toAgent}</strong>: {m.summary}
                      </p>
                    ))}
                  </div>
                )}

                {orchResult.proposalsCreated.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                    <p className="text-xs font-semibold text-amber-900">
                      Added {orchResult.proposalsCreated.length} action proposal(s) to the approval queue.
                    </p>
                    {orchResult.proposalsCreated.map((p) => (
                      <p key={p.approvalId} className="text-xs text-amber-800">
                        • {p.title} ({p.agentName})
                      </p>
                    ))}
                  </div>
                )}

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-96 overflow-y-auto">
                  {orchResult.consolidatedBrief}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Individual Assistant Run Modal */}
      {runTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-semibold text-slate-900">{runTarget.name}</h3>
              <button onClick={() => setRunTarget(null)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-600">{runTarget.whatItDoes}</p>
            <form onSubmit={handleRunCheck} className="space-y-3">
              <textarea
                rows={3}
                value={runQuestion}
                onChange={(e) => setRunQuestion(e.target.value)}
                placeholder="Ask a specific question or leave blank for a standard check..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setRunTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700">
                  Close
                </button>
                <button
                  type="submit"
                  disabled={runningCheck}
                  className="px-5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {runningCheck ? 'Checking...' : 'Run check'}
                </button>
              </div>
            </form>
            {runResult && (
              <div className="space-y-2">
                {runResult.modelLabel && (
                  <p className="text-xs text-slate-500">Engine: {runResult.modelLabel}</p>
                )}
                {runResult.handoff && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Handed off to <strong>{runResult.handoff.ownerAgentName}</strong>: {runResult.handoff.reason}
                  </p>
                )}
                {runResult.proposedTitle && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Created approval request: <strong>{runResult.proposedTitle}</strong>
                  </p>
                )}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
                  {runResult.text}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(stopTarget)}
        description={`Stopping ${stopTarget?.name || 'this assistant'} pauses automatic checks until you start it again. Your servers and customer orders keep running normally.`}
        confirmLabel="Yes, stop assistant"
        tone="warning"
        busy={Boolean(stopTarget && busyKey === stopTarget.key)}
        onCancel={() => setStopTarget(null)}
        onConfirm={handleConfirmStop}
      />

      <ConfirmModal
        open={Boolean(approvalTarget)}
        description={
          approvalTarget?.decision === 'approve'
            ? `Approve "${approvalTarget.approval.title}" proposed by ${approvalTarget.approval.sourceAgentName}? This decision will be recorded in the audit log.`
            : `Reject "${approvalTarget?.approval.title || 'this proposal'}"? No action will be taken.`
        }
        confirmLabel={approvalTarget?.decision === 'approve' ? 'Yes, approve' : 'Yes, reject'}
        tone={approvalTarget?.decision === 'approve' ? 'warning' : 'danger'}
        busy={reviewingApproval}
        onCancel={() => setApprovalTarget(null)}
        onConfirm={handleConfirmApproval}
      />
    </div>
  );
};
