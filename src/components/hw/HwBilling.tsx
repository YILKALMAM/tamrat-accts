import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { InvoiceReceiptModal, type InvoiceReceiptPayload } from '../InvoiceReceiptModal';
import { EmptyState, ErrorNotice, StatusLabel, SuccessNotice, formatEtbExact, type HwStatus } from './shared';
import { Printer, CreditCard, ArrowRight } from 'lucide-react';

interface HwBillingProps {
  role: 'admin' | 'customer';
  onGoToOrders: () => void;
}

export const HwBilling: React.FC<HwBillingProps> = ({ role, onGoToOrders }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<InvoiceReceiptPayload | null>(null);
  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [payMethod, setPayMethod] = useState('Bank Transfer (CBE)');
  const [payRef, setPayRef] = useState('');
  const [paying, setPaying] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/hw/billing');
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Could not load billing details. Refresh the page and try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openReceipt = async (invoiceId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ receipt: InvoiceReceiptPayload }>(`/billing/invoices/${invoiceId}`);
      setReceipt(res.receipt);
    } catch (err: any) {
      setError(err?.message || 'Could not open this invoice receipt.');
    }
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setPaying(true);
    setError(null);
    try {
      await apiFetch(`/hw/billing/${payTarget.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ method: payMethod, referenceCode: payRef || undefined }),
      });
      setNotice(`Payment recorded for ${payTarget.invoiceNumber}.`);
      setPayTarget(null);
      setPayRef('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not record payment. Check the invoice and try again.');
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            {role === 'admin' ? 'Billing' : 'Bills'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            All invoices, amounts due, and payment history in Ethiopian Birr (ETB) with 15% VAT.
          </p>
        </div>
        <button
          onClick={onGoToOrders}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          Go to orders
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

      {loading || !data ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <p className="text-sm font-semibold text-slate-600">Amount due</p>
              <p className="text-3xl font-semibold text-slate-900 mt-2 tabular-nums">
                {formatEtbExact(data.summary.totalDueEtb)}
              </p>
              <div className="mt-2">
                <StatusLabel
                  status={data.summary.overdueCount > 0 ? 'problem' : data.summary.totalDueEtb > 0 ? 'warning' : 'good'}
                  customWord={
                    data.summary.overdueCount > 0
                      ? `${data.summary.overdueCount} overdue`
                      : data.summary.totalDueEtb > 0
                        ? 'Payment waiting'
                        : 'All paid'
                  }
                />
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <p className="text-sm font-semibold text-slate-600">Total paid</p>
              <p className="text-3xl font-semibold text-slate-900 mt-2 tabular-nums">
                {formatEtbExact(data.summary.totalPaidEtb)}
              </p>
              <p className="text-xs text-slate-500 mt-2">Recorded payments</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <p className="text-sm font-semibold text-slate-600">Invoices</p>
              <p className="text-3xl font-semibold text-slate-900 mt-2 tabular-nums">
                {data.summary.totalInvoices}
              </p>
              <p className="text-xs text-slate-500 mt-2">Includes printable receipts</p>
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h2 className="text-lg font-semibold text-slate-900">Invoices</h2>
            </div>
            {data.invoices.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No invoices yet"
                  description="Invoices appear here after an active order is billed."
                  actionLabel="Open orders"
                  onAction={onGoToOrders}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                    <tr>
                      <th className="px-5 py-3.5 font-semibold">Invoice</th>
                      {role === 'admin' && <th className="px-5 py-3.5 font-semibold">Customer</th>}
                      <th className="px-5 py-3.5 font-semibold">Description</th>
                      <th className="px-5 py-3.5 font-semibold text-right">Total (ETB)</th>
                      <th className="px-5 py-3.5 font-semibold text-right">Due (ETB)</th>
                      <th className="px-5 py-3.5 font-semibold">Status</th>
                      <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.invoices.map((inv: any) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="px-5 py-4 font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {inv.invoiceNumber}
                        </td>
                        {role === 'admin' && <td className="px-5 py-4 text-slate-700">{inv.customerName}</td>}
                        <td className="px-5 py-4 text-slate-600">{inv.description}</td>
                        <td className="px-5 py-4 text-right tabular-nums text-slate-900 font-medium whitespace-nowrap">
                          {formatEtbExact(inv.totalEtb)}
                        </td>
                        <td className="px-5 py-4 text-right tabular-nums text-slate-700 whitespace-nowrap">
                          {formatEtbExact(inv.dueEtb)}
                        </td>
                        <td className="px-5 py-4">
                          <StatusLabel status={inv.status as HwStatus} customWord={inv.statusLabel} />
                        </td>
                        <td className="px-5 py-4 text-right whitespace-nowrap space-x-2">
                          <button
                            onClick={() => openReceipt(inv.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Receipt
                          </button>
                          {inv.dueEtb > 0.01 && (
                            <button
                              onClick={() => setPayTarget(inv)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              {role === 'admin' ? 'Mark paid' : 'Pay'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h2 className="text-lg font-semibold text-slate-900">Payment history</h2>
            </div>
            {data.payments.length === 0 ? (
              <p className="p-6 text-sm text-slate-600">No payments have been recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Reference</th>
                      <th className="px-5 py-3 font-semibold">Invoice</th>
                      {role === 'admin' && <th className="px-5 py-3 font-semibold">Customer</th>}
                      <th className="px-5 py-3 font-semibold">Method</th>
                      <th className="px-5 py-3 font-semibold text-right">Amount</th>
                      <th className="px-5 py-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.payments.map((p: any) => (
                      <tr key={p.id}>
                        <td className="px-5 py-3.5 tabular-nums text-slate-700">{p.referenceCode}</td>
                        <td className="px-5 py-3.5 tabular-nums text-slate-900 font-medium">{p.invoiceNumber}</td>
                        {role === 'admin' && <td className="px-5 py-3.5 text-slate-700">{p.customerName}</td>}
                        <td className="px-5 py-3.5 text-slate-600">{p.method}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums font-medium text-slate-900">
                          {formatEtbExact(p.amountEtb)}
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusLabel status={p.status as HwStatus} customWord={p.statusLabel} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {payTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handlePaySubmit} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="text-xl font-semibold text-slate-900">Record payment</h3>
            <p className="text-sm text-slate-600">
              Invoice <strong className="tabular-nums">{payTarget.invoiceNumber}</strong> — Amount due:{' '}
              <strong className="tabular-nums">{formatEtbExact(payTarget.dueEtb)}</strong>
            </p>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Payment method</span>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 bg-white"
              >
                <option>Bank Transfer (CBE)</option>
                <option>Telebirr Business</option>
                <option>Bank Transfer (Awash / Dashen)</option>
                <option>Corporate Card</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Reference number (optional)</span>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g. CBE-984210"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5"
              />
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={paying}
                className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-50"
              >
                {paying ? 'Saving...' : 'Confirm payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      <InvoiceReceiptModal
        receipt={receipt}
        onClose={() => setReceipt(null)}
        onReceiptUpdated={(next) => setReceipt(next)}
        onMarkPaid={async (invoiceId) => {
          await apiFetch(`/hw/billing/${invoiceId}/pay`, { method: 'POST', body: JSON.stringify({}) });
          await load();
        }}
      />
    </div>
  );
};
