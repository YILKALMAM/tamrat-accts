import React, { useEffect, useState } from 'react';
import { Copy, FileText, KeyRound, Mail, Plus, RotateCw, ShieldOff, X, Zap } from 'lucide-react';
import { apiFetch, formatCurrency, formatCurrencyExact, formatTokens } from '../lib/api';
import { InvoiceReceiptModal, InvoiceReceiptPayload } from './InvoiceReceiptModal';

interface KeysAndBillingModuleProps {
  mode: 'keys' | 'subscriptions' | 'billing';
  subView?: string;
}

export const KeysAndBillingModule: React.FC<KeysAndBillingModuleProps> = ({ mode }) => {
  const [keys, setKeys] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [billingData, setBillingData] = useState<any>(null);

  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [showNewKey, setShowNewKey] = useState(false);
  const [keyForm, setKeyForm] = useState({
    customerId: 'cust_meridian',
    name: '',
    rpmLimit: '1200',
    monthlyTokenQuota: '150000000',
    monthlySpendLimitUsd: '8000',
  });

  const [simForm, setSimForm] = useState({
    customerId: 'cust_meridian',
    modelId: 'mod_claude_sonnet',
    inputTokens: '125000',
    outputTokens: '42000',
    cachedTokens: '25000',
    idempotencyKey: `idem_${Date.now()}`,
  });
  const [simResult, setSimResult] = useState<any>(null);

  const [invCustomerId, setInvCustomerId] = useState('cust_meridian');
  const [applyCredits, setApplyCredits] = useState(true);
  const [creditAmount, setCreditAmount] = useState('2500');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [generatingInvoice, setGeneratingInvoice] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<InvoiceReceiptPayload | null>(null);
  const [openEmailByDefault, setOpenEmailByDefault] = useState(false);

  const load = async () => {
    const [kRes, cRes, mRes, bRes] = await Promise.all([
      apiFetch('/keys').catch(() => ({ keys: [] })),
      apiFetch('/customers'),
      apiFetch('/models').catch(() => ({ models: [] })),
      apiFetch('/billing/overview'),
    ]);
    setKeys(kRes.keys || []);
    setCustomers(cRes.customers || []);
    setModels(mRes.models || []);
    setBillingData(bRes);
  };

  useEffect(() => {
    load();
  }, [mode]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/keys', { method: 'POST', body: JSON.stringify(keyForm) });
    setRevealedSecret(res.plaintextKeyOnce);
    setShowNewKey(false);
    setKeyForm({ ...keyForm, name: '' });
    load();
  };

  const handleRotateKey = async (id: string) => {
    const res = await apiFetch(`/keys/${id}/rotate`, { method: 'POST' });
    setRevealedSecret(res.plaintextKeyOnce);
    load();
  };

  const handleRevokeKey = async (id: string) => {
    await apiFetch(`/keys/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'revoked' }) });
    load();
  };

  const handleIngestUsage = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchingKey = keys.find((k) => k.customer_id === simForm.customerId && k.status === 'active');
    const res = await apiFetch('/usage/ingest', {
      method: 'POST',
      body: JSON.stringify({
        ...simForm,
        apiKeyId: matchingKey?.id || null,
        inputTokens: Number(simForm.inputTokens),
        outputTokens: Number(simForm.outputTokens),
        cachedTokens: Number(simForm.cachedTokens),
      }),
    });
    setSimResult(res);
    load();
  };

  const openInvoiceReceipt = async (invoiceId: string, showEmail = false) => {
    const res = await apiFetch(`/billing/invoices/${invoiceId}`);
    if (res?.receipt) {
      setOpenEmailByDefault(showEmail);
      setActiveReceipt(res.receipt);
    }
  };

  const handleGenerateInvoice = async () => {
    setGeneratingInvoice(true);
    try {
      const res = await apiFetch('/billing/invoices/generate', {
        method: 'POST',
        body: JSON.stringify({ customerId: invCustomerId, applyAvailableCredits: applyCredits }),
      });
      setStatusMsg(`Generated invoice ${res.invoice.invoice_number} for ${formatCurrencyExact(res.invoice.total_usd)}`);
      if (res.receipt) {
        setOpenEmailByDefault(false);
        setActiveReceipt(res.receipt);
      } else if (res.invoice?.id) {
        await openInvoiceReceipt(res.invoice.id, false);
      }
      load();
    } catch (err: any) {
      setStatusMsg(`Failed to generate invoice: ${err?.message || 'Unexpected error'}`);
    } finally {
      setGeneratingInvoice(false);
    }
  };

  const handlePayInvoice = async (invoiceId: string) => {
    await apiFetch(`/billing/invoices/${invoiceId}/pay`, { method: 'POST', body: JSON.stringify({ method: 'Corporate Wire' }) });
    setStatusMsg('Payment recorded and subscription reconciled.');
    load();
  };

  const handleBuyCredits = async () => {
    await apiFetch('/billing/credits/purchase', {
      method: 'POST',
      body: JSON.stringify({ customerId: invCustomerId, amountUsd: Number(creditAmount) }),
    });
    setStatusMsg(`Credited ${formatCurrency(Number(creditAmount))} to customer prepaid wallet.`);
    load();
  };

  if (mode === 'keys') {
    return (
      <div className="space-y-6">
        {revealedSecret && (
          <div className="bg-[#0B2545] dark:bg-[#242046] text-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 border border-[#1E3A5F]">
            <div>
              <p className="text-xs font-semibold text-amber-300">
                One-Time Secret Display — Copy Now (Never Stored in Plaintext)
              </p>
              <p className="mt-1 font-mono text-sm break-all">{revealedSecret}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => navigator.clipboard?.writeText(revealedSecret)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white text-slate-900 rounded-lg"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Key
              </button>
              <button onClick={() => setRevealedSecret(null)} className="px-3 py-1.5 text-xs text-slate-300">
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Usage Ingestion Tester */}
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Idempotent API Usage Metering Tester
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Record token consumption with idempotency keys to verify deterministic pricing, wallet deduction, and duplicate protection
              </p>
            </div>
          </div>
          <form onSubmit={handleIngestUsage} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end text-xs">
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1">Customer</label>
              <select
                value={simForm.customerId}
                onChange={(e) => setSimForm({ ...simForm, customerId: e.target.value })}
                className="w-full px-2.5 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.organization_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1">AI Model</label>
              <select
                value={simForm.modelId}
                onChange={(e) => setSimForm({ ...simForm, modelId: e.target.value })}
                className="w-full px-2.5 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1">Input Tokens</label>
              <input
                type="number"
                value={simForm.inputTokens}
                onChange={(e) => setSimForm({ ...simForm, inputTokens: e.target.value })}
                className="w-full px-2.5 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1">Output Tokens</label>
              <input
                type="number"
                value={simForm.outputTokens}
                onChange={(e) => setSimForm({ ...simForm, outputTokens: e.target.value })}
                className="w-full px-2.5 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1">Idempotency Key</label>
              <input
                value={simForm.idempotencyKey}
                onChange={(e) => setSimForm({ ...simForm, idempotencyKey: e.target.value })}
                className="w-full px-2.5 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg font-mono"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-[#6355F6] text-white rounded-lg font-medium hover:bg-[#5143E0] whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5" />
                Ingest Event
              </button>
            </div>
          </form>
          {simResult && (
            <div className="mt-3 p-3 bg-slate-50 dark:bg-[#242046] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg text-xs flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {simResult.duplicate ? 'Duplicate Idempotency Key Prevented' : 'Usage Recorded & Billed'}
                </span>
                <span className="text-slate-400 mx-2">·</span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  Billed: {formatCurrencyExact(simResult.billedAmountUsd)} · Cost:{' '}
                  {formatCurrencyExact(simResult.wholesaleCostUsd)} · Margin:{' '}
                  {formatCurrencyExact(simResult.marginUsd)} · Wallet After:{' '}
                  {formatCurrencyExact(simResult.walletBalanceAfterUsd)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSimForm({ ...simForm, idempotencyKey: `idem_${Date.now()}` })}
                className="text-[#6355F6] dark:text-[#A8A0FC] underline font-medium"
              >
                New Idempotency Key
              </button>
            </div>
          )}
        </div>

        {/* API Keys Table */}
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E4F0] dark:border-[#2C2854] flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                API Keys &amp; Per-Key Profitability
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                SHA-256 hashed secrets, RPM/TPM rate limits, quotas, and real-time profit
              </p>
            </div>
            <button
              onClick={() => setShowNewKey(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#6355F6] rounded-lg hover:bg-[#5143E0] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Generate API Key
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/60 dark:bg-[#242046] text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Key Name · Prefix</th>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Limits</th>
                  <th className="py-3 px-4 font-medium text-right">Tokens Used</th>
                  <th className="py-3 px-4 font-medium text-right">Revenue · Profit</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                {keys.map((k) => (
                  <tr key={k.id} className="hover:bg-slate-50 dark:hover:bg-[#242046]">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                        {k.name}
                      </p>
                      <p className="font-mono text-slate-500 dark:text-slate-400 mt-0.5">{k.key_prefix}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-200">{k.organization_name}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {k.rpm_limit} RPM · {formatTokens(k.monthly_token_quota)}/mo
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatTokens(k.tokens_used)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span className="text-slate-900 dark:text-white">{formatCurrency(k.revenue_usd)}</span>
                      <span className="text-slate-400 mx-1">/</span>
                      <span className="text-[#6355F6] dark:text-[#A8A0FC]">{formatCurrency(k.profit_usd)}</span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          k.status === 'active'
                            ? 'text-[#6355F6] dark:text-[#A8A0FC] font-medium'
                            : k.status === 'throttled'
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                              : 'text-red-600 dark:text-red-400 font-medium'
                        }
                      >
                        {k.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        onClick={() => handleRotateKey(k.id)}
                        className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white font-medium"
                      >
                        <RotateCw className="w-3 h-3" />
                        Rotate
                      </button>
                      {k.status !== 'revoked' && (
                        <button
                          onClick={() => handleRevokeKey(k.id)}
                          className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 font-medium"
                        >
                          <ShieldOff className="w-3 h-3" />
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {showNewKey && (
          <div className="fixed inset-0 bg-[#121028]/70 z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl max-w-md w-full p-6">
              <div className="flex items-center justify-between pb-3 border-b border-[#E6E4F0] dark:border-[#2C2854]">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">Generate Scoped API Key</h3>
                <button onClick={() => setShowNewKey(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleCreateKey} className="mt-4 space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Customer Organization</label>
                  <select
                    value={keyForm.customerId}
                    onChange={(e) => setKeyForm({ ...keyForm, customerId: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#363169] rounded-lg"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.organization_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Key Label</label>
                  <input
                    required
                    value={keyForm.name}
                    onChange={(e) => setKeyForm({ ...keyForm, name: e.target.value })}
                    placeholder="Production Inference Cluster"
                    className="w-full px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#363169] rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">RPM Limit</label>
                    <input
                      type="number"
                      value={keyForm.rpmLimit}
                      onChange={(e) => setKeyForm({ ...keyForm, rpmLimit: e.target.value })}
                      className="w-full px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#363169] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Monthly Spend Cap (ETB)</label>
                    <input
                      type="number"
                      value={keyForm.monthlySpendLimitUsd}
                      onChange={(e) => setKeyForm({ ...keyForm, monthlySpendLimitUsd: e.target.value })}
                      className="w-full px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#363169] rounded-lg font-mono"
                    />
                  </div>
                </div>
                <div className="pt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewKey(false)}
                    className="px-4 py-2 border border-[#C4CAD4] dark:border-[#363169] rounded-lg text-slate-700 dark:text-slate-200"
                  >
                    Cancel
                  </button>
                  <button type="submit" className="px-4 py-2 bg-[#6355F6] text-white rounded-lg hover:bg-[#5143E0]">
                    Create Secret Key
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'subscriptions') {
    return (
      <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6E4F0] dark:border-[#2C2854]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Active Customer Subscriptions &amp; Commitments
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Recurring monthly/annual plans, token allocations, and renewal dates
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/60 dark:bg-[#242046] text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Organization</th>
                <th className="py-3 px-4 font-medium">Subscription Package</th>
                <th className="py-3 px-4 font-medium">Cycle</th>
                <th className="py-3 px-4 font-medium text-right">Committed Tokens</th>
                <th className="py-3 px-4 font-medium text-right">MRR</th>
                <th className="py-3 px-4 font-medium">Renews</th>
                <th className="py-3 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
              {(billingData?.subscriptions || []).map((s: any) => (
                <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-[#242046]">
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{s.organization_name}</td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-200">{s.product_name}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{s.billing_cycle}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {s.committed_tokens > 0 ? formatTokens(s.committed_tokens) : `${s.committed_gpu_hours} GPU hrs`}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {formatCurrency(s.monthly_recurring_usd)}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">{s.renews_at}</td>
                  <td className="py-3 px-4">
                    <span
                      className={
                        s.status === 'active'
                          ? 'text-[#6355F6] dark:text-[#A8A0FC] font-medium'
                          : 'text-red-600 dark:text-red-400 font-semibold'
                      }
                    >
                      {s.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Billing & Revenue Management
  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="p-3.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl text-xs text-blue-800 dark:text-blue-200 font-medium flex justify-between">
          <span>{statusMsg}</span>
          <button onClick={() => setStatusMsg(null)}>Dismiss</button>
        </div>
      )}

      {/* Deterministic Billing Action Bar */}
      <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Deterministic Invoice Generator</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Aggregates metered usage, contract discounts, taxes, and prepaid credits deterministically
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <select
              value={invCustomerId}
              onChange={(e) => setInvCustomerId(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.organization_name}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={applyCredits}
                onChange={(e) => setApplyCredits(e.target.checked)}
                className="rounded border-[#C4CAD4]"
              />
              Auto-apply prepaid credits
            </label>
            <button
              onClick={handleGenerateInvoice}
              disabled={generatingInvoice}
              className="px-4 py-2 bg-[#6355F6] text-white font-medium rounded-lg hover:bg-[#5143E0] disabled:opacity-60"
            >
              {generatingInvoice ? 'Generating...' : 'Generate Invoice'}
            </button>
          </div>
        </div>

        <div className="lg:border-l lg:border-[#E6E4F0] dark:lg:border-[#2C2854] lg:pl-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Allocate Prepaid Token Credits</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Post prepaid balance top-up to selected customer wallet
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <input
              type="number"
              value={creditAmount}
              onChange={(e) => setCreditAmount(e.target.value)}
              className="w-36 px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg font-mono"
            />
            <button
              onClick={handleBuyCredits}
              className="px-4 py-2 border border-[#C4CAD4] dark:border-[#363169] text-slate-800 dark:text-slate-200 font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-[#242046]"
            >
              Credit Customer Wallet
            </button>
          </div>
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6E4F0] dark:border-[#2C2854]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Customer Invoices &amp; Reconciliation Ledger
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/60 dark:bg-[#242046] text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Invoice #</th>
                <th className="py-3 px-4 font-medium">Customer</th>
                <th className="py-3 px-4 font-medium text-right">Subtotal</th>
                <th className="py-3 px-4 font-medium text-right">Discount · Tax</th>
                <th className="py-3 px-4 font-medium text-right">Credits Applied</th>
                <th className="py-3 px-4 font-medium text-right">Total Due</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
              {(billingData?.invoices || []).map((inv: any) => (
                <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-[#242046]">
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => openInvoiceReceipt(inv.id, false)}
                      className="font-mono font-semibold text-[#6355F6] dark:text-[#A8A0FC] hover:underline"
                    >
                      {inv.invoice_number}
                    </button>
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-200">{inv.organization_name}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatCurrencyExact(inv.subtotal_usd)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    -{formatCurrencyExact(inv.discount_usd)} / +{formatCurrencyExact(inv.tax_usd)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#6355F6] dark:text-[#A8A0FC]">
                    {formatCurrencyExact(inv.credits_applied_usd)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {formatCurrencyExact(inv.total_usd)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={
                        inv.status === 'paid'
                          ? 'text-[#6355F6] dark:text-[#A8A0FC] font-medium'
                          : inv.status === 'overdue'
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : 'text-amber-600 dark:text-amber-400 font-medium'
                      }
                    >
                      {inv.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openInvoiceReceipt(inv.id, false)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#C4CAD4] dark:border-[#363169] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#242046]"
                        title="View printable receipt"
                      >
                        <FileText className="w-3 h-3" />
                        Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => openInvoiceReceipt(inv.id, true)}
                        className="inline-flex items-center justify-center p-1 rounded border border-[#C4CAD4] dark:border-[#363169] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#242046]"
                        title="Email invoice receipt"
                      >
                        <Mail className="w-3 h-3" />
                      </button>
                      {inv.status !== 'paid' ? (
                        <button
                          type="button"
                          onClick={() => handlePayInvoice(inv.id)}
                          className="px-2.5 py-1 bg-[#6355F6] text-white rounded font-medium hover:bg-[#5143E0]"
                        >
                          Mark Paid
                        </button>
                      ) : (
                        <span className="text-slate-400 px-1">Settled</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Wallets & Recent Ledger Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6E4F0] dark:border-[#2C2854]">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
              Customer Prepaid Wallets
            </h4>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#242046] text-xs">
            {(billingData?.wallets || []).map((w: any) => (
              <div key={w.customer_id} className="px-5 py-3 flex items-center justify-between">
                <span className="font-medium text-slate-800 dark:text-slate-200">{w.organization_name}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatCurrencyExact(w.prepaid_balance_usd)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6E4F0] dark:border-[#2C2854]">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
              Recent Credit Ledger Entries
            </h4>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#242046] text-xs max-h-80 overflow-y-auto">
            {(billingData?.transactions || []).slice(0, 12).map((t: any) => (
              <div key={t.id} className="px-5 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-800 dark:text-slate-200">{t.organization_name}</p>
                  <p className="text-slate-500 dark:text-slate-400">{t.description}</p>
                </div>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    t.amount_usd >= 0 ? 'text-[#6355F6] dark:text-[#A8A0FC]' : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {t.amount_usd >= 0 ? '+' : ''}
                  {formatCurrencyExact(t.amount_usd)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <InvoiceReceiptModal
        receipt={activeReceipt}
        initialShowEmail={openEmailByDefault}
        onClose={() => setActiveReceipt(null)}
        onReceiptUpdated={(updated) => setActiveReceipt(updated)}
        onMarkPaid={handlePayInvoice}
      />
    </div>
  );
};
