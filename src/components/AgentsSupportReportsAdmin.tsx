import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  Printer,
  Send,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch, downloadCsv } from '../lib/api';
import { GoogleDocsWorkspace } from './GoogleDocsWorkspace';

interface AgentsSupportReportsAdminProps {
  mode: 'assistant' | 'support' | 'reports' | 'admin';
  subView?: string;
}

interface AgentMessage {
  id?: string;
  role: string;
  text: string;
  sources?: string[];
  confidence?: number;
  feedback?: string;
  securityContext?: any;
  metering?: any;
  ragChunks?: Array<{ citationTag: string; title: string; sourceType: string; score: number }>;
}

const REPORT_VIEW_MAP: Record<string, string> = {
  rep_business: 'customer_profitability',
  rep_usage: 'daily_consumption',
  rep_infra: 'gpu_utilization',
  rep_ai: 'model_profitability',
};

export const AgentsSupportReportsAdmin: React.FC<AgentsSupportReportsAdminProps> = ({ mode, subView }) => {
  const [opsMessages, setOpsMessages] = useState<AgentMessage[]>([]);
  const [opsPrompt, setOpsPrompt] = useState('');
  const [opsSessionId, setOpsSessionId] = useState<string | undefined>(undefined);
  const [opsBusy, setOpsBusy] = useState(false);
  const [opsError, setOpsError] = useState<string | null>(null);

  const [supportData, setSupportData] = useState<any>(null);
  const [ragQuestion, setRagQuestion] = useState('');
  const [ragMessages, setRagMessages] = useState<AgentMessage[]>([]);
  const [ragBusy, setRagBusy] = useState(false);
  const [ragError, setRagError] = useState<string | null>(null);

  const [reportType, setReportType] = useState(
    (subView && REPORT_VIEW_MAP[subView]) || 'customer_profitability'
  );
  const [reportData, setReportData] = useState<any>(null);

  const [adminData, setAdminData] = useState<any>(null);
  const [showNewUser, setShowNewUser] = useState(false);
  const [userForm, setUserForm] = useState({ email: '', fullName: '', roleId: 'role_cfo', password: '' });
  const [adminMsg, setAdminMsg] = useState<string | null>(null);

  useEffect(() => {
    if (subView && REPORT_VIEW_MAP[subView]) {
      setReportType(REPORT_VIEW_MAP[subView]);
    }
  }, [subView]);

  const loadModeData = async () => {
    if (mode === 'support') {
      const res = await apiFetch('/support/overview');
      setSupportData(res);
    } else if (mode === 'reports') {
      const res = await apiFetch(`/reports/data?type=${encodeURIComponent(reportType)}`);
      setReportData(res);
    } else if (mode === 'admin') {
      const res = await apiFetch('/admin/overview');
      setAdminData(res);
    }
  };

  useEffect(() => {
    loadModeData();
  }, [mode, reportType]);

  const askCommercialAgent = async (q: string) => {
    if (!q.trim()) return;
    setOpsError(null);
    setOpsMessages((prev) => [...prev, { role: 'user', text: q }]);
    setOpsPrompt('');
    setOpsBusy(true);
    try {
      const res = await apiFetch('/agents/commercial-ops', {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          sessionId: opsSessionId,
          sourceScope: 'all',
          simulatePrimaryFailure: false,
        }),
      });
      setOpsSessionId(res.sessionId);
      setOpsMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          sources: res.sources,
          confidence: res.confidencePct,
        },
      ]);
    } catch (err: any) {
      setOpsError(err?.message || 'Agent request failed');
    } finally {
      setOpsBusy(false);
    }
  };

  const askSupportRag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ragQuestion.trim()) return;
    const q = ragQuestion;
    setRagError(null);
    setRagMessages((prev) => [...prev, { role: 'user', text: q }]);
    setRagQuestion('');
    setRagBusy(true);
    try {
      const res = await apiFetch('/agents/support', {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          sourceScope: 'all',
          simulatePrimaryFailure: false,
        }),
      });
      setRagMessages((prev) => [
        ...prev,
        {
          id: res.messageId,
          role: 'assistant',
          text: res.answer,
          sources: res.sources,
          confidence: res.confidencePct,
        },
      ]);
    } catch (err: any) {
      setRagError(err?.message || 'Support assistant unavailable');
    } finally {
      setRagBusy(false);
    }
  };

  const sendFeedback = async (msgId: string, feedback: 'helpful' | 'unhelpful') => {
    await apiFetch('/agents/feedback', {
      method: 'POST',
      body: JSON.stringify({ messageId: msgId, feedback }),
    });
    setRagMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, feedback } : m)));
  };

  const handleResolveTicket = async (id: string) => {
    await apiFetch(`/support/tickets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'resolved' }),
    });
    loadModeData();
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/admin/users', { method: 'POST', body: JSON.stringify(userForm) });
    setShowNewUser(false);
    setUserForm({ email: '', fullName: '', roleId: 'role_cfo', password: '' });
    setAdminMsg('Staff user created and audited.');
    loadModeData();
  };

  const handleBackupDownload = async () => {
    const snap = await apiFetch('/admin/backup');
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stratum-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setAdminMsg('Disaster recovery snapshot exported.');
    loadModeData();
  };

  const handleResilienceCheck = async () => {
    const res = await apiFetch('/admin/resilience-check', { method: 'POST' });
    setAdminMsg(
      `Integrity: ${res.integrity} · Gateway SLO ${res.sloTargets.gatewayAvailability} · RPO ${res.sloTargets.rpoMinutes}m / RTO ${res.sloTargets.rtoMinutes}m`
    );
    loadModeData();
  };

  if (mode === 'assistant') {
    const quickQuestions = [
      'Which customers generate the highest gross margin?',
      'Which AI models are most profitable?',
      'What is our projected token demand and GPU capacity requirement next month?',
      'Which customers are likely to churn and what actions are pending?',
      'Where are we experiencing fraud exposure or overdue revenue leakage?',
    ];

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Agent Command Center
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Executive insights across customer margins, AI capacity, pricing strategy, and churn intelligence
            </p>
          </div>
          <div className="space-y-2">
            {quickQuestions.map((q) => (
              <button
                key={q}
                onClick={() => askCommercialAgent(q)}
                className="w-full text-left p-3 text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg hover:border-[#2563EB] transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl flex flex-col h-[640px]">
          <div className="px-5 py-4 border-b border-[#D4D8E0] dark:border-[#1B417D] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">AI Commercial Operations Agent</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time commercial analysis, demand forecasting, and portfolio recommendations
              </p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {opsMessages.length === 0 && (
              <div className="text-center py-16 text-xs text-slate-500 dark:text-slate-400">
                Select an executive prompt or ask a custom commercial, pricing, churn, or capacity question below.
              </div>
            )}
            {opsMessages.map((m, idx) => (
              <div
                key={idx}
                className={`p-4 rounded-xl text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#2563EB] text-white ml-12'
                    : 'bg-slate-50 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-800 dark:text-slate-200 mr-8'
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>
                {m.sources && m.sources.length > 0 && (
                  <p className="mt-2 pt-2 border-t border-[#D4D8E0] dark:border-[#1B417D] text-[11px] text-slate-500 dark:text-slate-400">
                    Sources: {m.sources.join(' · ')}
                  </p>
                )}
              </div>
            ))}
            {opsBusy && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Analyzing platform telemetry and generating executive brief...
              </p>
            )}
            {opsError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-700 dark:text-red-300">
                {opsError}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              askCommercialAgent(opsPrompt);
            }}
            className="p-4 border-t border-[#D4D8E0] dark:border-[#1B417D] flex gap-2"
          >
            <input
              value={opsPrompt}
              onChange={(e) => setOpsPrompt(e.target.value)}
              placeholder="Ask about customer margin, GPU procurement, pricing elasticity, or churn..."
              className="flex-1 px-3.5 py-2 text-xs bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#D4D8E0] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
            <button
              type="submit"
              disabled={opsBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2563EB] text-white text-xs font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              Ask Agent
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (mode === 'support') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl flex flex-col h-[580px]">
          <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Customer Support Assistant</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Instant guidance grounded in product documentation, billing policy, and service advisories
              </p>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {ragMessages.length === 0 && (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-10 text-center">
                Ask about API key rotation, HTTP 429 rate limits, prompt caching discounts, external model advisories, or prepaid billing policy.
              </div>
            )}
            {ragMessages.map((m, idx) => (
              <div
                key={idx}
                className={`p-4 rounded-xl text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#2563EB] text-white ml-10'
                    : 'bg-slate-50 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-800 dark:text-slate-200 mr-6'
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>
                {m.sources && (
                  <div className="mt-2 pt-2 border-t border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>
                      References: {m.sources.join(' · ')}
                    </span>
                    {m.id && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => sendFeedback(m.id!, 'helpful')}
                          className={m.feedback === 'helpful' ? 'text-[#2563EB] dark:text-[#60A5FA]' : 'hover:text-slate-800 dark:hover:text-white'}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => sendFeedback(m.id!, 'unhelpful')}
                          className={m.feedback === 'unhelpful' ? 'text-red-600 dark:text-red-400' : 'hover:text-slate-800 dark:hover:text-white'}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            {ragBusy && <p className="text-xs text-slate-500 dark:text-slate-400">Preparing support response...</p>}
            {ragError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-700 dark:text-red-300">
                {ragError}
              </div>
            )}
          </div>
          <form onSubmit={askSupportRag} className="p-4 border-t border-[#D4D8E0] dark:border-[#1B417D] flex gap-2">
            <input
              value={ragQuestion}
              onChange={(e) => setRagQuestion(e.target.value)}
              placeholder="Ask support or policy question..."
              className="flex-1 px-3.5 py-2 text-xs bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#D4D8E0] dark:border-[#204D94] rounded-lg"
            />
            <button
              type="submit"
              disabled={ragBusy}
              className="px-4 py-2 bg-[#2563EB] text-white text-xs font-medium rounded-lg hover:bg-[#1D4ED8]"
            >
              Send
            </button>
          </form>
        </div>

        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">Support Ticket Queue</h4>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#123263] text-xs">
              {(supportData?.tickets || []).map((t: any) => (
                <div key={t.id} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-white">{t.organization_name}</span>
                    <span className={t.status === 'resolved' ? 'text-[#2563EB] dark:text-[#60A5FA]' : 'text-amber-600 dark:text-amber-400 font-medium'}>
                      {t.priority} · {t.status}
                    </span>
                  </div>
                  <p className="font-medium text-slate-800 dark:text-slate-200">{t.subject}</p>
                  <p className="text-slate-600 dark:text-slate-400">{t.description}</p>
                  {t.status !== 'resolved' && (
                    <button
                      onClick={() => handleResolveTicket(t.id)}
                      className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 bg-[#2563EB] text-white rounded text-xs hover:bg-[#1D4ED8]"
                    >
                      <Check className="w-3 h-3" />
                      Mark Resolved
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
                Indexed RAG Knowledge Base
              </h4>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#123263] text-xs">
              {(supportData?.knowledgeDocs || []).map((d: any) => (
                <div key={d.id} className="px-4 py-3">
                  <p className="font-medium text-slate-900 dark:text-white">{d.title}</p>
                  <p className="text-slate-500 dark:text-slate-400">
                    {d.category} · {d.visibility} · <span className="font-mono">{d.source_ref}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'reports') {
    const reportOptions = [
      { id: 'customer_profitability', label: 'Customer Profitability & CLV' },
      { id: 'model_profitability', label: 'AI Model Margin & Provider Cost' },
      { id: 'daily_consumption', label: 'Daily Token Consumption Ledger' },
      { id: 'gpu_utilization', label: 'GPU & Capacity Utilization' },
      { id: 'fraud_abuse', label: 'Fraud & Abuse Exposure' },
      { id: 'financial_reconciliation', label: 'Financial Invoice Reconciliation' },
    ];

    const rows = reportData?.rows || [];
    const cols = rows.length > 0 ? Object.keys(rows[0]) : [];

    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="flex flex-wrap items-center gap-2">
            {reportOptions.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setReportType(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  reportType === opt.id
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#E2E5EB] dark:bg-[#123263] text-slate-700 dark:text-slate-300 hover:bg-[#D4D8E0]/70 dark:hover:bg-[#123263]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              onClick={() => downloadCsv(`stratum-${reportType}.csv`, rows)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#2563EB] text-white rounded-lg font-medium hover:bg-[#1D4ED8]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export Excel / CSV
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] text-slate-700 dark:text-slate-200 rounded-lg font-medium hover:bg-slate-50 dark:hover:bg-[#123263]"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / PDF
            </button>
          </div>
        </div>

        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#D4D8E0] dark:border-[#1B417D] flex justify-between items-center">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {reportOptions.find((r) => r.id === reportType)?.label}
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              Generated {reportData?.generatedAt?.slice(0, 19)} UTC
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50/60 dark:bg-[#123263] text-slate-500 dark:text-slate-400">
                  {cols.map((c) => (
                    <th key={c} className="py-2.5 px-4 font-medium capitalize">
                      {c.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#123263]">
                {rows.map((r: any, idx: number) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-[#123263]">
                    {cols.map((c) => (
                      <td key={c} className="py-2.5 px-4 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {String(r[c] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Administration & Governance Center
  return (
    <div className="space-y-6">
      {adminMsg && (
        <div className="p-3.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl text-xs text-blue-800 dark:text-blue-200 font-medium flex justify-between">
          <span>{adminMsg}</span>
          <button onClick={() => setAdminMsg(null)}>Dismiss</button>
        </div>
      )}

      {subView === 'adm_integrations' && (
        <GoogleDocsWorkspace compact />
      )}

      {/* Governance & Disaster Recovery Controls */}
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {subView === 'adm_integrations'
              ? 'Integrations, Connected Providers & Governance'
              : subView === 'adm_settings'
                ? 'Webhooks, System Settings & Governance'
                : 'Enterprise Governance, RBAC & Disaster Recovery'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {subView === 'adm_integrations'
              ? 'External provider health, connector approvals, audit logs, and database integrity verification'
              : subView === 'adm_settings'
                ? 'Platform event audit trail, role permissions, approval rules, and recovery backups'
                : '13-role access matrix, pending policy approvals, immutable audit logs, and database integrity verification'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            onClick={handleResilienceCheck}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Run Integrity &amp; SLO Check
          </button>
          <button
            onClick={handleBackupDownload}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
          >
            <Download className="w-3.5 h-3.5" />
            Export DR Backup
          </button>
          <button
            onClick={() => setShowNewUser(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#2563EB] text-white rounded-lg font-medium hover:bg-[#1D4ED8]"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Staff User
          </button>
        </div>
      </div>

      {/* Staff & Roles Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
              Users &amp; Assigned Roles
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50/60 dark:bg-[#123263] text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">User</th>
                  <th className="py-2.5 px-4 font-medium">Role</th>
                  <th className="py-2.5 px-4 font-medium">Scope</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#123263]">
                {(adminData?.users || []).map((u: any) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900 dark:text-white">{u.full_name}</p>
                      <p className="text-slate-500 dark:text-slate-400">{u.email}</p>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">{u.role_name}</td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{u.scope}</td>
                    <td className="py-2.5 px-4 text-[#2563EB] dark:text-[#60A5FA] font-medium">{u.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
              Approval Workflows Queue
            </h4>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#123263] text-xs max-h-72 overflow-y-auto">
            {(adminData?.approvals || []).map((a: any) => (
              <div key={a.id} className="p-3.5 space-y-1">
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-900 dark:text-white">{a.title}</span>
                  <span className="text-slate-600 dark:text-slate-300 font-medium">{a.status}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400">{a.summary}</p>
                <p className="text-slate-400">
                  Required: {a.required_role} · Requested by {a.requested_by}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Immutable Audit Trail */}
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
            Immutable System Audit Log
          </h4>
        </div>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50/60 dark:bg-[#123263] text-slate-500 dark:text-slate-400">
                <th className="py-2 px-4 font-medium">Timestamp</th>
                <th className="py-2 px-4 font-medium">Actor</th>
                <th className="py-2 px-4 font-medium">Role</th>
                <th className="py-2 px-4 font-medium">Action</th>
                <th className="py-2 px-4 font-medium">Resource</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#123263]">
              {(adminData?.auditLogs || []).map((log: any) => (
                <tr key={log.id}>
                  <td className="py-2 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">{log.created_at}</td>
                  <td className="py-2 px-4 text-slate-800 dark:text-slate-200">{log.actor_email}</td>
                  <td className="py-2 px-4 text-slate-600 dark:text-slate-300">{log.actor_role}</td>
                  <td className="py-2 px-4 font-mono font-medium text-slate-900 dark:text-white">{log.action}</td>
                  <td className="py-2 px-4 font-mono text-slate-600 dark:text-slate-300">
                    {log.resource_type}:{log.resource_id}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showNewUser && (
        <div className="fixed inset-0 bg-[#041028]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Provision Internal Staff Account
              </h3>
              <button onClick={() => setShowNewUser(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateStaff} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                <input
                  required
                  value={userForm.fullName}
                  onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={userForm.email}
                  onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">RBAC Role</label>
                <select
                  value={userForm.roleId}
                  onChange={(e) => setUserForm({ ...userForm, roleId: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                >
                  {(adminData?.roles || [])
                    .filter((r: any) => r.scope === 'internal')
                    .map((r: any) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={userForm.password}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewUser(false)}
                  className="px-4 py-2 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8]">
                  Create Staff User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
