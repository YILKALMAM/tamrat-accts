import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { ConfirmModal, EmptyState, ErrorNotice, StatusLabel, SuccessNotice, type HwStatus } from './shared';
import { Play, Square, X } from 'lucide-react';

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
      const res = await apiFetch('/hw/assistants');
      setAssistants(res.assistants || []);
    } catch (err: any) {
      setError(err?.message || 'Could not load AI Assistants. Refresh the page and try again.');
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
      await apiFetch(`/hw/assistants/${a.key}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ running: true }),
      });
      setNotice(`${a.name} is now running.`);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not start this assistant.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmStop = async () => {
    if (!stopTarget) return;
    setBusyKey(stopTarget.key);
    setError(null);
    try {
      await apiFetch(`/hw/assistants/${stopTarget.key}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ running: false }),
      });
      setNotice(`${stopTarget.name} is now paused.`);
      setStopTarget(null);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not pause this assistant.');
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
      const res = await apiFetch(`/hw/assistants/${runTarget.key}/run`, {
        method: 'POST',
        body: JSON.stringify({ question: runQuestion }),
      });
      const out = res.result?.response || res.result?.summary || res.result?.answer || res.result?.standardizedReportMarkdown || 'Check finished successfully.';
      setRunResult(typeof out === 'string' ? out : JSON.stringify(out, null, 2));
      await load();
    } catch (err: any) {
      setError(err?.message || 'The assistant could not complete this check. Try again in a moment.');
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
            See what each assistant does, whether it is running, and its recent actions.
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
        <EmptyState title="No assistants found" description="Refresh the page to reload your assistant list." />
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
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Recent actions</p>
                  {a.recentActions.length === 0 ? (
                    <p className="text-xs text-slate-500 mt-2">No actions recorded yet.</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {a.recentActions.slice(0, 3).map((act: any, idx: number) => (
                        <li key={act.id || idx} className="text-xs text-slate-700 flex items-start justify-between gap-3">
                          <span className="line-clamp-2">{act.summary}</span>
                          <span className="text-slate-400 whitespace-nowrap shrink-0">{act.statusLabel}</span>
                        </li>
                      ))}
                    </ul>
                  )}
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
                placeholder="Write what you would like this assistant to check..."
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
