import React, { useEffect, useState } from 'react';
import { listCustomersSummary } from '../../lib/firestoreStore';
import { parseUserFriendlyError } from '../../lib/firebase';
import { EmptyState, ErrorNotice, StatusLabel, formatEtb, type HwStatus } from './shared';
import { ArrowRight } from 'lucide-react';

interface HwCustomersProps {
  onGoToOrders: () => void;
}

export const HwCustomers: React.FC<HwCustomersProps> = ({ onGoToOrders }) => {
  const [customers, setCustomers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const list = await listCustomersSummary();
        setCustomers(list || []);
      } catch (err) {
        setError(parseUserFriendlyError(err, 'Could not load customers. Refresh the page and try again.'));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const filtered = customers.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Customers</h1>
          <p className="text-sm text-slate-600 mt-1">
            Ethiopian organizations, their active packages, and payment status.
          </p>
        </div>
        <button
          onClick={onGoToOrders}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          View orders
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />

      <div className="max-w-sm">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer name..."
          className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm focus:outline-none focus:border-[#2563EB]"
        />
      </div>

      {loading ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={customers.length === 0 ? 'No customers yet' : 'No customers match'}
          description={
            customers.length === 0
              ? 'Customer organizations appear here once loaded or added to the cloud database.'
              : 'Try clearing the search box to see every registered customer.'
          }
          actionLabel={customers.length === 0 ? undefined : 'Clear search'}
          onAction={customers.length === 0 ? undefined : () => setSearch('')}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Customer</th>
                  <th className="px-5 py-3.5 font-semibold">Active packages</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Amount due</th>
                  <th className="px-5 py-3.5 font-semibold">Payment status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{c.country}</p>
                    </td>
                    <td className="px-5 py-4 text-slate-700">
                      {!c.activePackages || c.activePackages.length === 0 ? (
                        <span className="text-slate-400">No active packages</span>
                      ) : (
                        c.activePackages.join(' · ')
                      )}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums font-medium text-slate-900">
                      {c.amountDueEtb > 0 ? formatEtb(c.amountDueEtb) : 'ETB 0'}
                    </td>
                    <td className="px-5 py-4">
                      <StatusLabel status={c.paymentStatus as HwStatus} customWord={c.paymentLabel} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
