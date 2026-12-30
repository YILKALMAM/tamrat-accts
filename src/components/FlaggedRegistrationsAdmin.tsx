import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';

type FilterKey = 'flagged' | 'pending' | 'reviewed' | 'all';

interface RegistrationRow {
  customer_id: string;
  organization_name: string;
  industry: string;
  country: string;
  contact_name: string;
  contact_email: string;
  phone: string | null;
  preferred_language: string;
  verification_channel: string;
  email_verified_at: string | null;
  phone_verified_at: string | null;
  account_verification_status: string;
  customer_status: string;
  registered_at: string;
  user_id: string | null;
  user_status: string | null;
  risk_score: number | null;
  risk_summary: string | null;
  source_ip: string | null;
  last_decision: string | null;
  last_reviewer_email: string | null;
  last_review_notes: string | null;
  last_decided_at: string | null;
}

interface ReviewDecisionRow {
  id: string;
  customer_id: string;
  organization_name: string;
  contact_email: string;
  decision: 'approved' | 'rejected';
  previous_verification_status: string;
  reviewer_email: string;
  reviewer_role: string;
  notes: string | null;
  decided_at: string;
}

export const FlaggedRegistrationsAdmin: React.FC<{ onReviewed?: () => void }> = ({ onReviewed }) => {
  const [filter, setFilter] = useState<FilterKey>('flagged');
  const [rows, setRows] = useState<RegistrationRow[]>([]);
  const [counts, setCounts] = useState<{ flagged: number; pending: number; reviewed: number }>({
    flagged: 0,
    pending: 0,
    reviewed: 0,
  });
  const [decisions, setDecisions] = useState<ReviewDecisionRow[]>([]);
  const [notesByCustomer, setNotesByCustomer] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = async (targetFilter: FilterKey = filter) => {
    setLoading(true);
    try {
      const res = await apiFetch<any>(`/admin/registrations/flagged?status=${encodeURIComponent(targetFilter)}`);
      setRows(res.registrations || []);
      setCounts(res.counts || { flagged: 0, pending: 0, reviewed: 0 });
      setDecisions(res.recentDecisions || []);
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Unable to load registration review queue.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(filter);
  }, [filter]);

  const handleDecision = async (customerId: string, decision: 'approve' | 'reject') => {
    setBanner(null);
    setBusyId(customerId);
    try {
      const notes = (notesByCustomer[customerId] || '').trim();
      const res = await apiFetch<any>(`/admin/registrations/${encodeURIComponent(customerId)}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, notes }),
      });
      setBanner({
        type: 'ok',
        text: `${res.message} Recorded in the audit log.`,
      });
      setNotesByCustomer((prev) => {
        const next = { ...prev };
        delete next[customerId];
        return next;
      });
      await load(filter);
      onReviewed?.();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Could not record review decision.' });
    } finally {
      setBusyId(null);
    }
  };

  const langLabel = (code: string) => (code === 'am' ? 'Amharic' : code === 'om' ? 'Afaan Oromo' : 'English');

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Registration Security Review
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Approve or reject flagged self-service sign-ups. Every decision is saved with reviewer details in the audit log.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#071836] rounded-lg">
            {([
              { id: 'flagged', label: `Flagged (${counts.flagged})` },
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'reviewed', label: `Reviewed (${counts.reviewed})` },
              { id: 'all', label: 'All' },
            ] as Array<{ id: FilterKey; label: string }>).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === item.id
                    ? 'bg-white dark:bg-[#2563EB] text-[#0068B7] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => load(filter)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-4 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline whitespace-nowrap shrink-0">
            Dismiss
          </button>
        </div>
      )}

      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 bg-slate-100 dark:bg-[#071836] rounded animate-pulse" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <ShieldAlert className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-900 dark:text-white">No registrations in this queue</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {filter === 'flagged'
                ? 'Flagged sign-ups requiring manual security approval will appear here.'
                : 'Switch filter tabs to view other registration states.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-[#183B73]">
            {rows.map((row) => {
              const contactVerified = Boolean(row.email_verified_at || row.phone_verified_at);
              const isBusy = busyId === row.customer_id;
              return (
                <div key={row.customer_id} className="p-5 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="min-w-0 space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {row.organization_name}
                      </h4>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        · {row.contact_name}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        · {row.industry}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      <span>{row.contact_email}</span>
                      {row.phone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{row.phone}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">{langLabel(row.preferred_language)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">
                        Verification: {row.account_verification_status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">
                        Contact {contactVerified ? 'verified' : 'unverified'} ({row.verification_channel})
                      </span>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-slate-300">
                      <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                        Risk {row.risk_score ?? 0}/100
                      </span>
                      {row.risk_summary ? ` · ${row.risk_summary}` : ' · No automated risk flags recorded'}
                      {row.source_ip ? ` · IP ${row.source_ip}` : ''}
                    </p>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Registered {row.registered_at}
                      {row.last_decision
                        ? ` · Last decision: ${row.last_decision} by ${row.last_reviewer_email} (${row.last_decided_at})`
                        : ''}
                      {row.last_review_notes ? ` · Note: ${row.last_review_notes}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row lg:flex-col gap-2 lg:w-72 shrink-0">
                    <input
                      type="text"
                      value={notesByCustomer[row.customer_id] || ''}
                      onChange={(e) =>
                        setNotesByCustomer((prev) => ({ ...prev, [row.customer_id]: e.target.value }))
                      }
                      placeholder="Optional review note for audit log..."
                      aria-label={`Review note for ${row.organization_name}`}
                      className="w-full px-3 py-2 text-xs border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-slate-50 dark:bg-[#071836] text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(row.customer_id, 'approve')}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg disabled:opacity-50 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(row.customer_id, 'reject')}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg disabled:opacity-50 whitespace-nowrap"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recent Review Decisions
          </h4>
        </div>
        {decisions.length === 0 ? (
          <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
            No manual registration review decisions recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50 dark:bg-[#071836] text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Organization</th>
                  <th className="py-2.5 px-4 font-medium">Decision</th>
                  <th className="py-2.5 px-4 font-medium">Reviewer</th>
                  <th className="py-2.5 px-4 font-medium">Notes</th>
                  <th className="py-2.5 px-4 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                {decisions.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-[#123263]/40">
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                      {d.organization_name}
                      <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 font-normal">
                        {d.contact_email}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-medium">
                      <span
                        className={
                          d.decision === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-red-700 dark:text-red-300'
                        }
                      >
                        {d.decision === 'approved' ? 'Approved' : 'Rejected'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      {d.reviewer_email}
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {d.reviewer_role}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{d.notes || '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {d.decided_at}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
