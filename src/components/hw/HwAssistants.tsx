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
import { parseUserFriendlyError } from '../../lib/firebase';
import { ConfirmModal, EmptyState, ErrorNotice, StatusLabel, SuccessNotice, formatEtb, type HwStatus } from './shared';
import { Play, Square, X } from 'lucide-react';

async function runLiveCheckForAssistant(key: string): Promise<string> {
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
  const problemSrvs = srvList.filter((s: any) => s.status === 'problem').map((s: any) => s.name);
  const warningSrvs = srvList.filter((s: any) => s.status === 'warning').map((s: any) => s.name);
  const openAlerts = alerts || [];
  const ordList = orders || [];
  const activeOrders = ordList.filter((o: any) => o.step === 'active').length;
  const waitingOrders = ordList.filter((o: any) => ['ordered', 'checked', 'approved', 'setup'].includes(o.step)).length;
  const dueEtb = billing?.summary?.totalDueEtb || 0;
  const paidEtb = billing?.summary?.totalPaidEtb || 0;
  const openTickets = (support?.tickets || []).filter((t: any) => t.status !== 'resolved').length;

  switch (key) {
    case 'hardware_orchestration':
      return `${running.length} of ${srvList.length} servers running. ${openAlerts.length} alert(s) open.` +
        (problemSrvs.length ? ` Problem on: ${problemSrvs.join(', ')}.` : '') +
        (warningSrvs.length ? ` Warning on: ${warningSrvs.join(', ')}.` : '') +
        (!problemSrvs.length && !warningSrvs.length && running.length > 0 ? ' All running servers look good.' : '');
    case 'business_intelligence':
      return `${paidEtb > 0 ? formatEtb(paidEtb) : 'ETB 0'} collected, ${formatEtb(dueEtb)} due across ${billing?.summary?.totalInvoices || 0} invoice(s). ${activeOrders} active order(s), ${waitingOrders} waiting.`;
    case 'customer_intelligence': {
      const dueCustomers = (customers || []).filter((c: any) => c.amountDueEtb > 0);
      return `${(customers || []).length} customer(s) tracked. ${dueCustomers.length} with open balances.`;
    }
    case 'commercial_optimization':
      return `${(packages || []).length} active package(s) configured across Compute, Storage, Connectivity, and Bundles.`;
    case 'customer_support_rag':
      return `${(support?.articles || []).length} help article(s) indexed and ${openTickets} open support ticket(s).`;
    case 'security_fraud':
      return `Google Sign-In verification active. ${openTickets} ticket(s) waiting and ${openAlerts.length} server alert(s) open.`;
    case 'ai_infrastructure':
      return `${srvList.filter((s: any) => !s.isRunning).length} standby/stopped server(s) ready for backup or expansion.`;
    default:
      return `Summary: ${running.length}/${srvList.length} servers running, ${activeOrders} active orders, ${openAlerts.length} alerts, ${openTickets} open tickets, ${formatEtb(dueEtb)} due.`;
  }
}

export const HwAssistants: React.FC = () => {
  const [assistants, setAssistants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stopTarget, setStopTarget] = useState<any | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [runTarget, setRunTarget] = useState<any | null>(null);
  const [runQuestion, setRunQuestion] = useState('');
  const [runResult, setRunResult] = useState<string | null>(null);
  const [runningCheck, setRunningCheck] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listAssistants();
      setAssistants(
        (list || []).map((a: any) => ({
          ...a,
          status: a.isRunning ? 'good' : 'no_data',
          statusLabel: a.isRunning ? 'Running' : 'Paused',
        }))
      );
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
      await toggleAssistant(a.key, true);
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
      await toggleAssistant(stopTarget.key, false);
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

  const handleRunCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!runTarget) return;
    setRunningCheck(true);
    setRunResult(null);
    setError(null);
    try {
      const summary = await runLiveCheckForAssistant(runTarget.key);
      await recordAssistantSummary(runTarget.key, summary);
      setRunResult(summary);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'The assistant could not complete this check. Try again in a moment.'));
    } finally {
      setRunningCheck(false);
    }
  };

  const openQuickCheck = () => {
    const preferred = assistants.find((a) => a.key === 'hardware_orchestration') || assistants[0];
    if (preferred) {
      setRunTarget(preferred);
      setRunQuestion('Check CPU, RAM, storage, and network health across our active servers.');
      setRunResult(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">AI Assistants</h1>
          <p className="text-sm text-slate-600 mt-1">
            See what each assistant does, whether it is running, and its latest live check.
          </p>
        </div>
        <button
          onClick={openQuickCheck}
          disabled={assistants.length === 0}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          Run a quick check
        </button>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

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
                placeholder="Optional note for this check..."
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
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
                {runResult}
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
    </div>
  );
};
