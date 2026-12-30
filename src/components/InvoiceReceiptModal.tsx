import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Mail,
  Printer,
  Send,
  X,
} from 'lucide-react';
import { apiFetch, formatCurrencyExact } from '../lib/api';

export interface InvoiceReceiptPayload {
  invoice: any;
  customer: {
    id: string;
    organization_name: string;
    category: string;
    country: string;
    contact_name: string;
    contact_email: string;
    tax_rate_pct: number;
    currency: string;
  } | null;
  items: any[];
  payments: any[];
  emailLogs: any[];
  emailDeliveryConfigured: boolean;
}

interface InvoiceReceiptModalProps {
  receipt: InvoiceReceiptPayload | null;
  onClose: () => void;
  onReceiptUpdated?: (receipt: InvoiceReceiptPayload) => void;
  onMarkPaid?: (invoiceId: string) => Promise<void> | void;
  initialShowEmail?: boolean;
}

function buildPlainText(receipt: InvoiceReceiptPayload): string {
  const inv = receipt.invoice;
  const cust = receipt.customer;
  const balanceDue = Math.max(0, Number((inv.total_usd - inv.amount_paid_usd).toFixed(2)));
  const lines = [
    'STRATUM AI CLOUD — INVOICE RECEIPT',
    `Invoice #: ${inv.invoice_number}`,
    `Status: ${String(inv.status || '').toUpperCase()}`,
    `Customer: ${cust?.organization_name || inv.customer_id}`,
    `Billing Period: ${inv.billing_period_start} to ${inv.billing_period_end}`,
    `Issued: ${inv.issued_at}`,
    `Due Date: ${inv.due_at}`,
    '',
    'LINE ITEMS:',
  ];
  if (receipt.items.length === 0) {
    lines.push('  No itemized charges recorded for this period.');
  } else {
    for (const item of receipt.items) {
      lines.push(
        `  - ${item.description} (${item.category}): ${item.quantity} x ${formatCurrencyExact(item.unit_price_usd)} = ${formatCurrencyExact(item.amount_usd)}`
      );
    }
  }
  lines.push(
    '',
    `Subtotal: ${formatCurrencyExact(inv.subtotal_usd)}`,
    `Discount: -${formatCurrencyExact(inv.discount_usd)}`,
    `Tax (${cust?.tax_rate_pct ?? 0}%): +${formatCurrencyExact(inv.tax_usd)}`,
    `Credits Applied: -${formatCurrencyExact(inv.credits_applied_usd)}`,
    `Total: ${formatCurrencyExact(inv.total_usd)}`,
    `Amount Paid: ${formatCurrencyExact(inv.amount_paid_usd)}`,
    `Balance Due: ${formatCurrencyExact(balanceDue)}`
  );
  return lines.join('\n');
}

export const InvoiceReceiptModal: React.FC<InvoiceReceiptModalProps> = ({
  receipt,
  onClose,
  onReceiptUpdated,
  onMarkPaid,
  initialShowEmail = false,
}) => {
  const [showEmailPanel, setShowEmailPanel] = useState(initialShowEmail);
  const [toEmail, setToEmail] = useState('');
  const [ccEmail, setCcEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [copied, setCopied] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailFeedback, setEmailFeedback] = useState<{
    status: 'sent' | 'logged' | 'failed';
    deliveryMode: 'resend' | 'mailto_handoff';
    mailtoUrl?: string;
    plainText?: string;
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!receipt) return;
    setToEmail(receipt.customer?.contact_email || '');
    setCcEmail('');
    setSubject(
      `Invoice Receipt ${receipt.invoice.invoice_number} — ${receipt.customer?.organization_name || 'ACCTS'}`
    );
    setMessage(
      `Hello,\n\nPlease find attached the invoice receipt for ${receipt.customer?.organization_name || 'your account'} (${receipt.invoice.billing_period_start} to ${receipt.invoice.billing_period_end}).`
    );
    setEmailError(null);
    setEmailFeedback(null);
    setShowEmailPanel(initialShowEmail);
  }, [receipt?.invoice?.id, initialShowEmail]);

  useEffect(() => {
    if (!receipt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receipt, onClose]);

  if (!receipt) return null;

  const inv = receipt.invoice;
  const cust = receipt.customer;
  const balanceDue = Math.max(0, Number((inv.total_usd - inv.amount_paid_usd).toFixed(2)));
  const isPaid = inv.status === 'paid';

  const handlePrintPdf = () => {
    const cleanup = () => {
      document.body.classList.remove('printing-invoice-receipt');
      window.removeEventListener('afterprint', cleanup);
    };
    document.body.classList.add('printing-invoice-receipt');
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 1200);
    }, 60);
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainText(receipt));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setEmailFeedback(null);
    if (!toEmail.trim()) {
      setEmailError('Please enter at least one recipient email address.');
      return;
    }
    setSending(true);
    try {
      const res = await apiFetch(`/billing/invoices/${inv.id}/email`, {
        method: 'POST',
        body: JSON.stringify({
          to: toEmail.trim(),
          cc: ccEmail.trim() || undefined,
          subject: subject.trim() || undefined,
          message: message.trim() || undefined,
        }),
      });
      if (res.receipt && onReceiptUpdated) {
        onReceiptUpdated(res.receipt);
      }
      if (res.status === 'sent') {
        setEmailFeedback({
          status: 'sent',
          deliveryMode: 'resend',
          text: `Invoice receipt emailed directly to ${toEmail.trim()}.`,
        });
      } else {
        setEmailFeedback({
          status: 'logged',
          deliveryMode: 'mailto_handoff',
          mailtoUrl: res.mailtoUrl,
          plainText: res.plainText,
          text:
            'No server mail provider (RESEND_API_KEY) is configured yet. Dispatch has been logged — click "Open in Email App" below to send this receipt directly from your email client.',
        });
      }
    } catch (err: any) {
      setEmailError(err?.message || 'Unable to process email request.');
    } finally {
      setSending(false);
    }
  };

  const handleMarkPaidClick = async () => {
    if (!onMarkPaid) return;
    setMarkingPaid(true);
    try {
      await onMarkPaid(inv.id);
      const refreshed = await apiFetch(`/billing/invoices/${inv.id}`);
      if (refreshed?.receipt && onReceiptUpdated) {
        onReceiptUpdated(refreshed.receipt);
      }
    } finally {
      setMarkingPaid(false);
    }
  };

  const statusTone = isPaid
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : inv.status === 'overdue'
      ? 'bg-red-50 text-red-700 border-red-200'
      : 'bg-amber-50 text-amber-700 border-amber-200';

  return createPortal(
    <div
      id="invoice-receipt-print-portal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121028]/70 backdrop-blur-[2px] p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Invoice Receipt ${inv.invoice_number}`}
    >
      <div className="receipt-modal-shell bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Modal Action Bar */}
        <div className="no-print px-4 sm:px-5 py-3 border-b border-[#E6E4F0] dark:border-[#2C2854] bg-[#F5F4FC] dark:bg-[#131129] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              Invoice Receipt · <span className="font-mono">{inv.invoice_number}</span>
            </h3>
            <span
              className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded border ${statusTone}`}
            >
              {inv.status}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#C4CAD4] dark:border-[#363169] bg-white dark:bg-[#1B1836] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>

            <button
              type="button"
              onClick={() => setShowEmailPanel((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                showEmailPanel
                  ? 'bg-[#0B2545] border-[#0B2545] text-white'
                  : 'border-[#C4CAD4] dark:border-[#363169] bg-white dark:bg-[#1B1836] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#242046]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              Email Invoice
            </button>

            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#6355F6] hover:bg-[#5143E0] text-white"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice receipt"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-[#242046]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="receipt-scroll-area flex-1 overflow-y-auto p-4 sm:p-6 bg-[#ECEBF7] dark:bg-[#0D0C1D] space-y-4">
          {/* Email Composer (Hidden on Print) */}
          {showEmailPanel && (
            <div className="no-print bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-4 sm:p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[#E6E4F0] dark:border-[#2C2854]">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
                    Send Invoice Receipt by Email
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {receipt.emailDeliveryConfigured
                      ? 'Direct server email delivery is active. Enter any recipient(s), separated by commas.'
                      : 'Enter any recipient(s). Server mail key is not set, so we will log the request and prepare a ready-to-send email.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEmailPanel(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                >
                  Hide
                </button>
              </div>

              <form onSubmit={handleSendEmail} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      To (recipient email) *
                    </label>
                    <input
                      type="text"
                      required
                      value={toEmail}
                      onChange={(e) => setToEmail(e.target.value)}
                      placeholder="billing@company.com, finance@company.com"
                      className="w-full px-3 py-2 rounded-lg border border-[#C4CAD4] dark:border-[#363169] bg-white dark:bg-[#14122B] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6355F6]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      CC (optional)
                    </label>
                    <input
                      type="text"
                      value={ccEmail}
                      onChange={(e) => setCcEmail(e.target.value)}
                      placeholder="accounts@company.com"
                      className="w-full px-3 py-2 rounded-lg border border-[#C4CAD4] dark:border-[#363169] bg-white dark:bg-[#14122B] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6355F6]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Subject</label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#C4CAD4] dark:border-[#363169] bg-white dark:bg-[#14122B] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6355F6]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Personal Note (optional)
                  </label>
                  <textarea
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#C4CAD4] dark:border-[#363169] bg-white dark:bg-[#14122B] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6355F6]"
                  />
                </div>

                {emailError && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{emailError}</span>
                  </div>
                )}

                {emailFeedback && (
                  <div
                    className={`p-3 rounded-lg border space-y-2 ${
                      emailFeedback.status === 'sent'
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                        : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{emailFeedback.text}</span>
                    </div>
                    {emailFeedback.mailtoUrl && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a
                          href={emailFeedback.mailtoUrl}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6355F6] hover:bg-[#5143E0] text-white font-medium"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open in Email App
                        </a>
                        <button
                          type="button"
                          onClick={handleCopySummary}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C4CAD4] dark:border-[#363169] bg-white dark:bg-[#1B1836] text-slate-800 dark:text-slate-100 font-medium"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy Receipt Text
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={sending}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6355F6] hover:bg-[#5143E0] disabled:opacity-60 text-white font-medium"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sending
                      ? 'Preparing...'
                      : receipt.emailDeliveryConfigured
                        ? 'Send Email Receipt'
                        : 'Prepare & Log Email'}
                  </button>
                </div>
              </form>

              {receipt.emailLogs.length > 0 && (
                <div className="mt-4 pt-3 border-t border-[#E6E4F0] dark:border-[#2C2854]">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                    Recent Dispatch History
                  </p>
                  <div className="space-y-1.5 max-h-28 overflow-y-auto text-[11px]">
                    {receipt.emailLogs.map((log: any) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between gap-3 py-1 px-2 rounded bg-slate-50 dark:bg-[#131129]"
                      >
                        <span className="text-slate-700 dark:text-slate-200 truncate">
                          {log.recipient_email}
                          {log.cc_email ? ` (CC: ${log.cc_email})` : ''}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                          {log.status} · {log.created_at}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Printable Paper Receipt Sheet (Always White for PDF Fidelity) */}
          <div className="receipt-paper bg-white text-[#18162B] border border-[#E6E4F0] rounded-xl shadow-sm p-6 sm:p-8 max-w-3xl mx-auto">
            {/* Brand & Invoice Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b-2 border-[#0B2545]">
              <div>
                <div className="flex items-center gap-2">
                  <div className="px-2 h-7 rounded-md bg-[#0B2545] text-white flex items-center justify-center font-bold text-[11px] tracking-tight">
                    ACCTS
                  </div>
                  <span className="text-lg font-bold tracking-tight text-[#0B2545]">ACCTS</span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Enterprise AI Services &amp; Token Commerce Platform
                </p>
                <p className="text-[11px] text-slate-500">billing@stratum.cloud</p>
              </div>

              <div className="text-left sm:text-right">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  Official Invoice Receipt
                </p>
                <p className="text-xl font-bold font-mono text-[#0B2545] mt-0.5">{inv.invoice_number}</p>
                <span
                  className={`inline-block mt-1 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded border ${statusTone}`}
                >
                  {inv.status}
                </span>
              </div>
            </div>

            {/* Billing Parties & Period Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-5 border-b border-slate-200 text-xs">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Billed To
                </p>
                <p className="text-sm font-semibold text-slate-900">
                  {cust?.organization_name || inv.customer_id}
                </p>
                {cust?.contact_name && <p className="text-slate-700 mt-0.5">{cust.contact_name}</p>}
                {cust?.contact_email && <p className="text-slate-600">{cust.contact_email}</p>}
                <p className="text-slate-500 mt-0.5">
                  {[cust?.category, cust?.country].filter(Boolean).join(' · ')}
                </p>
              </div>

              <div className="sm:text-right space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Receipt Details
                </p>
                <p>
                  <span className="text-slate-500">Issued:</span>{' '}
                  <span className="font-mono font-medium text-slate-900">{inv.issued_at}</span>
                </p>
                <p>
                  <span className="text-slate-500">Due Date:</span>{' '}
                  <span className="font-mono font-medium text-slate-900">{inv.due_at}</span>
                </p>
                <p>
                  <span className="text-slate-500">Billing Period:</span>{' '}
                  <span className="font-mono font-medium text-slate-900">
                    {inv.billing_period_start} — {inv.billing_period_end}
                  </span>
                </p>
                <p>
                  <span className="text-slate-500">Currency:</span>{' '}
                  <span className="font-mono font-medium text-slate-900">{inv.currency || 'ETB'}</span>
                </p>
              </div>
            </div>

            {/* Line Items */}
            <div className="py-5">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-300 text-[10px] uppercase tracking-wider text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-3 font-semibold">Description</th>
                    <th className="py-2.5 px-3 font-semibold">Category</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Qty</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Unit Price</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {receipt.items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 px-3 text-slate-500 italic text-center">
                        No billable subscription or metered token usage recorded during this period.
                      </td>
                    </tr>
                  ) : (
                    receipt.items.map((item: any) => (
                      <tr key={item.id}>
                        <td className="py-3 px-3 font-medium text-slate-900">{item.description}</td>
                        <td className="py-3 px-3 text-slate-600">{item.category}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {item.quantity}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatCurrencyExact(item.unit_price_usd)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatCurrencyExact(item.amount_usd)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Totals Breakdown */}
            <div className="flex justify-end pt-2 border-t border-slate-200">
              <div className="w-full sm:w-80 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatCurrencyExact(inv.subtotal_usd)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Contract Discount</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    -{formatCurrencyExact(inv.discount_usd)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tax ({cust?.tax_rate_pct ?? 0}%)</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    +{formatCurrencyExact(inv.tax_usd)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Prepaid Credits Applied</span>
                  <span className="font-mono tabular-nums text-[#6355F6]">
                    -{formatCurrencyExact(inv.credits_applied_usd)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 mt-2 border-t-2 border-[#0B2545] text-sm font-bold text-[#0B2545]">
                  <span>Total Invoice</span>
                  <span className="font-mono tabular-nums">{formatCurrencyExact(inv.total_usd)}</span>
                </div>
                <div className="flex justify-between pt-1">
                  <span className="text-slate-600">Amount Paid</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {formatCurrencyExact(inv.amount_paid_usd)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 mt-1">
                  <span className="text-[#0B2545]">Balance Due</span>
                  <span className="font-mono tabular-nums text-[#6355F6]">
                    {formatCurrencyExact(balanceDue)}
                  </span>
                </div>
              </div>
            </div>

            {/* Payment Records */}
            {receipt.payments.length > 0 && (
              <div className="mt-6 pt-4 border-t border-slate-200 text-xs">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Recorded Payments
                </p>
                <div className="space-y-1.5">
                  {receipt.payments.map((p: any) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded bg-slate-50 border border-slate-200"
                    >
                      <span className="font-mono font-medium text-slate-900">{p.reference_code}</span>
                      <span className="text-slate-600">{p.method}</span>
                      <span className="font-mono text-slate-500">{p.paid_at}</span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-700">
                        {formatCurrencyExact(p.amount_usd)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="mt-7 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
              <span>
                Deterministically computed from metered API usage, active contracts, tax rates, and wallet ledger.
              </span>
              <span className="font-mono">REF: {inv.id}</span>
            </div>
          </div>
        </div>

        {/* Bottom Action Footer (Hidden on Print) */}
        <div className="no-print px-4 sm:px-5 py-3 border-t border-[#E6E4F0] dark:border-[#2C2854] bg-[#F5F4FC] dark:bg-[#131129] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            Tip: In Print preview, choose <strong>Save as PDF</strong> as the destination to download a PDF receipt.
          </span>
          <div className="flex items-center gap-2">
            {!isPaid && onMarkPaid && (
              <button
                type="button"
                disabled={markingPaid}
                onClick={handleMarkPaidClick}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-medium"
              >
                {markingPaid ? 'Updating...' : 'Mark Paid'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-[#C4CAD4] dark:border-[#363169] bg-white dark:bg-[#1B1836] text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 dark:hover:bg-[#242046]"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
