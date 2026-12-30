import React, { useEffect, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Boxes, Copy, CreditCard, FileText, KeyRound, LayoutDashboard, LifeBuoy, Lock, Play, Plus, Send, ShieldCheck } from 'lucide-react';
import { apiFetch, formatCurrencyExact, formatTokens } from '../lib/api';
import { InvoiceReceiptModal, InvoiceReceiptPayload } from './InvoiceReceiptModal';

interface CustomerPortalProps {
  customerId?: string | null;
  isInternalPreview?: boolean;
  availableCustomers?: Array<{ id: string; organization_name: string }>;
  onChangePreviewCustomer?: (id: string) => void;
  initialTab?: 'overview' | 'models' | 'keys' | 'playground' | 'billing' | 'support' | 'security';
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  customerId,
  isInternalPreview,
  availableCustomers,
  onChangePreviewCustomer,
  initialTab = 'overview',
}) => {
  const [tab, setTab] = useState<'overview' | 'models' | 'keys' | 'playground' | 'billing' | 'support' | 'security'>(initialTab);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [topUpUsd, setTopUpUsd] = useState('500');
  const [activeReceipt, setActiveReceipt] = useState<InvoiceReceiptPayload | null>(null);

  // Playground
  const [pgModelId, setPgModelId] = useState('mod_gemini_hydrogen');
  const [pgPrompt, setPgPrompt] = useState('Summarize the top 3 security best practices for enterprise LLM API keys.');
  const [pgUseRag, setPgUseRag] = useState(true);
  const [pgSourceScope, setPgSourceScope] = useState<'all' | 'internal' | 'external'>('all');
  const [pgApiKey, setPgApiKey] = useState('');
  const [pgOutput, setPgOutput] = useState<any>(null);
  const [pgBusy, setPgBusy] = useState(false);
  const [pgError, setPgError] = useState<string | null>(null);

  // Tenant-Isolated RAG Support
  const [supQuestion, setSupQuestion] = useState('');
  const [supMessages, setSupMessages] = useState<Array<{ role: string; text: string; sources?: string[]; metering?: any; securityContext?: any }>>([]);
  const [supBusy, setSupBusy] = useState(false);

  // Ticket Form
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');

  // Customer Security & MFA
  const [secData, setSecData] = useState<any>(null);
  const [mfaStatus, setMfaStatus] = useState<any>(null);
  const [mfaEnroll, setMfaEnroll] = useState<{ secret: string; otpauthUri: string; backupCodes: string[] } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [verifyKeyInput, setVerifyKeyInput] = useState('');
  const [verifyKeyRes, setVerifyKeyRes] = useState<any>(null);
  const [secNotice, setSecNotice] = useState<string | null>(null);

  const targetCustomerParam = customerId ? `?customerId=${encodeURIComponent(customerId)}` : '';
  const portalNavigation = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'models', label: 'Models', icon: Boxes },
    { id: 'keys', label: 'API Keys', icon: KeyRound },
    { id: 'playground', label: 'Playground', icon: Play },
    { id: 'billing', label: 'Billing', icon: CreditCard },
    { id: 'security', label: 'Security', icon: ShieldCheck },
    { id: 'support', label: 'Support', icon: LifeBuoy },
  ] as const;

  const load = async () => {
    const res = await apiFetch(`/portal/overview${targetCustomerParam}`);
    setData(res);
    const [sec, mfa] = await Promise.all([
      apiFetch(`/security/overview${targetCustomerParam}`).catch(() => null),
      apiFetch('/auth/mfa/status').catch(() => null),
    ]);
    if (sec) setSecData(sec);
    if (mfa) setMfaStatus(mfa);
  };

  useEffect(() => {
    load();
  }, [customerId]);

  if (!data) {
    return (
      <div className="h-72 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl animate-pulse" />
    );
  }

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<any>('/keys', {
      method: 'POST',
      body: JSON.stringify({ customerId: data.customer.id, name: newKeyName || 'Portal Key' }),
    });
    setRevealedKey(res.plaintextKeyOnce);
    setNewKeyName('');
    load();
  };

  const handleTopUp = async () => {
    await apiFetch('/billing/credits/purchase', {
      method: 'POST',
      body: JSON.stringify({ customerId: data.customer.id, amountUsd: Number(topUpUsd) }),
    });
    load();
  };

  const handleSubscribe = async (productId: string) => {
    await apiFetch('/subscriptions/change', {
      method: 'POST',
      body: JSON.stringify({ customerId: data.customer.id, productId, billingCycle: 'monthly' }),
    });
    load();
  };

  const handlePayInvoice = async (invoiceId: string) => {
    await apiFetch(`/billing/invoices/${invoiceId}/pay`, { method: 'POST', body: JSON.stringify({ method: 'Portal Card' }) });
    load();
  };

  const handleOpenReceipt = async (invoiceId: string) => {
    const res = await apiFetch(`/billing/invoices/${invoiceId}`);
    if (res?.receipt) setActiveReceipt(res.receipt);
  };

  const handleRunPlayground = async (e: React.FormEvent) => {
    e.preventDefault();
    setPgBusy(true);
    setPgError(null);
    try {
      const headers: Record<string, string> = {};
      if (pgApiKey.trim()) headers['x-api-key'] = pgApiKey.trim();
      const res = await apiFetch('/gateway/playground', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerId: data.customer.id,
          modelId: pgModelId,
          prompt: pgPrompt,
          useRag: pgUseRag,
          sourceScope: pgSourceScope,
          simulatePrimaryFailure: false,
        }),
      });
      setPgOutput(res);
      load();
    } catch (err: any) {
      setPgError(err?.message || 'Playground call failed');
    } finally {
      setPgBusy(false);
    }
  };

  const handleAskSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supQuestion.trim()) return;
    const q = supQuestion;
    setSupMessages((prev) => [...prev, { role: 'user', text: q }]);
    setSupQuestion('');
    setSupBusy(true);
    try {
      const res = await apiFetch<any>('/agents/support', {
        method: 'POST',
        body: JSON.stringify({ customerId: data.customer.id, question: q }),
      });
      setSupMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          sources: res.sources,
          metering: res.metering,
          securityContext: res.securityContext,
        },
      ]);
      load();
    } catch (err: any) {
      setSupMessages((prev) => [...prev, { role: 'assistant', text: err?.message || 'Assistant error' }]);
    } finally {
      setSupBusy(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/support/tickets', {
      method: 'POST',
      body: JSON.stringify({
        customerId: data.customer.id,
        subject: ticketSubject,
        description: ticketDesc,
        priority: 'medium',
      }),
    });
    setTicketSubject('');
    setTicketDesc('');
    load();
  };

  const handlePortalMfaEnroll = async () => {
    setSecNotice(null);
    const res = await apiFetch<any>('/auth/mfa/enroll', { method: 'POST' });
    setMfaEnroll(res);
    setMfaCode('');
  };

  const handlePortalMfaActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecNotice(null);
    try {
      await apiFetch('/auth/mfa/activate', { method: 'POST', body: JSON.stringify({ code: mfaCode }) });
      setMfaEnroll(null);
      setMfaCode('');
      setSecNotice('TOTP Multi-Factor Authentication activated.');
      load();
    } catch (err: any) {
      setSecNotice(err?.message || 'Invalid MFA code.');
    }
  };

  const handlePortalVerifyKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecNotice(null);
    try {
      const res = await apiFetch('/security/verify-key', {
        method: 'POST',
        body: JSON.stringify({ rawApiKey: verifyKeyInput, customerId: data.customer.id }),
      });
      setVerifyKeyRes(res);
    } catch (err: any) {
      setVerifyKeyRes({ verified: false, reason: err?.message || 'Key verification denied.' });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)] gap-5 items-start">
      <aside className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-3 lg:sticky lg:top-4">
        <div className="px-3 py-3 border-b border-[#E5E7EB] dark:border-[#1B417D]">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isInternalPreview ? 'Portal Preview' : 'Customer Workspace'}
          </p>
          <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white truncate" title={data.customer.organization_name}>
            {data.customer.organization_name}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {data.customer.category} · {data.customer.currency}
          </p>
        </div>
        <p className="px-3 pt-4 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Workspace
        </p>
        <nav aria-label="Customer portal" className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1">
          {portalNavigation.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-xs font-medium transition-colors ${
                  active
                    ? 'bg-blue-50 dark:bg-[#123263] text-[#1D4ED8] dark:text-blue-200'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#123263]/70'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#2563EB] dark:text-blue-300' : 'text-slate-400'}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="min-w-0 space-y-5">
        <header className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isInternalPreview ? 'Staff Customer Portal Preview' : 'Self-Service Customer Portal'}
            </p>
            <h2 className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-white">
              {portalNavigation.find((item) => item.id === tab)?.label}
            </h2>
          </div>
          {isInternalPreview && availableCustomers && onChangePreviewCustomer && (
            <select
              value={data.customer.id}
              onChange={(e) => onChangePreviewCustomer(e.target.value)}
              aria-label="Select customer for portal preview"
              className="px-3 py-2 text-xs border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-slate-50 dark:bg-[#071836] text-slate-900 dark:text-slate-100"
            >
              {availableCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  Preview: {c.organization_name}
                </option>
              ))}
            </select>
          )}
        </header>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Available Prepaid Credits</p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatCurrencyExact(data.wallet?.prepaid_balance_usd)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Credit Limit {formatCurrencyExact(data.wallet?.credit_limit_usd)}
              </p>
            </div>
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Active Subscription Plan</p>
              <p className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-white">
                {data.subscription?.product_name || 'Pay-As-You-Go'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {formatCurrencyExact(data.subscription?.monthly_recurring_usd)}/mo · Renews {data.subscription?.renews_at}
              </p>
            </div>
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Active API Keys</p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {data.apiKeys.filter((k: any) => k.status === 'active').length}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Tenant-isolated credentials</p>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
              Daily Token Consumption &amp; Spend
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.usageSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" strokeOpacity={0.22} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={(v) => v.slice(5)} />
                  <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={(v) => formatTokens(v)} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#071836',
                      borderColor: '#1B417D',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                    formatter={(v: any) => [formatTokens(Number(v)), '']}
                  />
                  <Area
                    type="monotone"
                    dataKey="input_tokens"
                    name="Input Tokens"
                    stroke="#2563EB"
                    fill="#3B82F6"
                    fillOpacity={0.3}
                  />
                  <Area
                    type="monotone"
                    dataKey="output_tokens"
                    name="Output Tokens"
                    stroke="#60A5FA"
                    fill="#93C5FD"
                    fillOpacity={0.25}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {tab === 'models' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Available AI Models &amp; Published Pricing
              </h3>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50 dark:bg-[#071836] text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Model · Provider</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium text-right">Input / 1M</th>
                  <th className="py-2.5 px-4 font-medium text-right">Output / 1M</th>
                  <th className="py-2.5 px-4 font-medium text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                {data.models.map((m: any) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                      {m.name}{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">· {m.provider_name}</span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{m.service_category}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">ETB {m.retail_input_per_1m.toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">ETB {m.retail_output_per_1m.toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {m.avg_latency_ms}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {data.products.map((p: any) => (
              <div
                key={p.id}
                className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 flex flex-col justify-between"
              >
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</h4>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatCurrencyExact(p.monthly_fee_usd)}/mo
                  </p>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{p.description}</p>
                </div>
                <button
                  onClick={() => handleSubscribe(p.id)}
                  className="mt-4 w-full py-2 px-3 text-xs font-medium bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8]"
                >
                  {data.subscription?.product_id === p.id ? 'Current Active Plan' : 'Switch to Plan'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'keys' && (
        <div className="space-y-4">
          {revealedKey && (
            <div className="bg-[#0B2545] dark:bg-[#081C3D] border border-transparent dark:border-[#1B417D] text-white rounded-xl p-4 flex items-center justify-between text-xs">
              <div>
                <p className="text-amber-300 font-semibold">New API Key (Shown Once)</p>
                <p className="font-mono mt-1">{revealedKey}</p>
              </div>
              <button
                onClick={() => navigator.clipboard?.writeText(revealedKey)}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-white text-slate-900 rounded-lg font-medium"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy
              </button>
            </div>
          )}

          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5">
            <form onSubmit={handleCreateKey} className="flex flex-wrap gap-3 items-center text-xs mb-4">
              <input
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="New API key label (e.g. Staging Backend)"
                className="flex-1 min-w-60 px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2563EB] text-white font-medium rounded-lg hover:bg-[#1D4ED8]"
              >
                <Plus className="w-3.5 h-3.5" />
                Generate Key
              </button>
            </form>

            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] text-slate-500 dark:text-slate-400">
                  <th className="py-2 font-medium">Name</th>
                  <th className="py-2 font-medium">Prefix</th>
                  <th className="py-2 font-medium">Rate Limit</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                {data.apiKeys.map((k: any) => (
                  <tr key={k.id}>
                    <td className="py-2.5 font-medium text-slate-900 dark:text-white">{k.name}</td>
                    <td className="py-2.5 font-mono text-slate-600 dark:text-slate-300">{k.key_prefix}</td>
                    <td className="py-2.5 font-mono tabular-nums">{k.rpm_limit} RPM</td>
                    <td className="py-2.5 text-[#2563EB] dark:text-[#60A5FA] font-medium">{k.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'playground' && (
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                API Testing Playground (Secured &amp; RAG-Enabled)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Protected by API Key verification, threat screening, tenant isolation, token metering, failover control, and public RAG grounding
              </p>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/60 text-blue-800 dark:text-blue-200 rounded text-[11px] font-medium">
              <ShieldCheck className="w-3.5 h-3.5" />
              Security Layer Enforced
            </span>
          </div>
          <form onSubmit={handleRunPlayground} className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={pgModelId}
                onChange={(e) => setPgModelId(e.target.value)}
                className="px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100"
              >
                {data.models.map((m: any) => (
                  <option key={m.id} value={m.id}>
                    {m.name} (ETB {m.retail_input_per_1m}/ETB {m.retail_output_per_1m} per 1M)
                  </option>
                ))}
              </select>
              <input
                type="password"
                value={pgApiKey}
                onChange={(e) => setPgApiKey(e.target.value)}
                placeholder="Optional raw key (sk_strat_...)"
                className="px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100 font-mono w-56"
              />
              <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" checked={pgUseRag} onChange={(e) => setPgUseRag(e.target.checked)} />
                <span>Ground with RAG</span>
              </label>
              {pgUseRag && (
                <select
                  value={pgSourceScope}
                  onChange={(e) => setPgSourceScope(e.target.value as any)}
                  className="px-2.5 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100"
                >
                  <option value="all">Public Internal + External</option>
                  <option value="internal">Public Docs Only</option>
                  <option value="external">External Advisories</option>
                </select>
              )}
              <button
                type="submit"
                disabled={pgBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2563EB] text-white font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {pgBusy ? 'Executing...' : 'Run Inference'}
              </button>
            </div>
            <textarea
              rows={3}
              value={pgPrompt}
              onChange={(e) => setPgPrompt(e.target.value)}
              className="w-full p-3 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100 font-mono text-xs"
            />
          </form>
          {pgError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-lg text-xs text-red-700 dark:text-red-300">
              {pgError}
            </div>
          )}
          {pgOutput && (
            <div className="p-4 bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg space-y-2 text-xs">
              <div className="flex flex-wrap justify-between gap-2 text-slate-600 dark:text-slate-400 font-mono">
                <span>
                  Latency: {pgOutput.latencyMs}ms · Tokens: {pgOutput.inputTokens} in / {pgOutput.outputTokens} out · Model:{' '}
                  {pgOutput.metering?.executedModel || pgOutput.routedModelId}
                </span>
                <span>
                  Charge: {formatCurrencyExact(pgOutput.billedAmountUsd)} · Balance:{' '}
                  {formatCurrencyExact(pgOutput.walletBalanceAfterUsd)}
                </span>
              </div>
              {pgOutput.securityContext && (
                <div className="flex flex-wrap gap-2 text-[11px]">
                  <span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/60 text-blue-800 dark:text-blue-200 rounded">
                    Key Mode: {pgOutput.securityContext.apiKeyMode}
                  </span>
                  <span className="px-2 py-0.5 bg-slate-100 dark:bg-[#123263] border border-slate-200 dark:border-[#204D94] text-slate-700 dark:text-slate-300 rounded">
                    Tenant: {pgOutput.securityContext.tenantCustomerId}
                  </span>
                  {pgOutput.metering?.failoverTriggered && (
                    <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 rounded font-medium">
                      Failover Recovered
                    </span>
                  )}
                </div>
              )}
              <div className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed pt-2 border-t border-[#D4D8E0] dark:border-[#1B417D]">
                {pgOutput.output}
              </div>
              {pgOutput.ragSources && pgOutput.ragSources.length > 0 && (
                <p className="pt-2 border-t border-[#D4D8E0] dark:border-[#1B417D] text-[11px] text-slate-500 dark:text-slate-400">
                  RAG Grounding: {pgOutput.ragSources.join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'billing' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Purchase Prepaid Token Credits</h3>
              <p className="text-slate-500 dark:text-slate-400">
                Current Balance: {formatCurrencyExact(data.wallet?.prepaid_balance_usd)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={topUpUsd}
                onChange={(e) => setTopUpUsd(e.target.value)}
                className="w-32 px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100 font-mono"
              />
              <button
                onClick={handleTopUp}
                className="px-4 py-2 bg-[#2563EB] text-white font-medium rounded-lg hover:bg-[#1D4ED8]"
              >
                Add Credits
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
                Organization Invoices
              </h4>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50 dark:bg-[#071836] text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Invoice #</th>
                  <th className="py-2.5 px-4 font-medium">Due Date</th>
                  <th className="py-2.5 px-4 font-medium text-right">Total</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                {data.invoices.map((inv: any) => (
                  <tr key={inv.id}>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-white">{inv.invoice_number}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400">{inv.due_at}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatCurrencyExact(inv.total_usd)}</td>
                    <td className="py-2.5 px-4 font-medium">{inv.status}</td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenReceipt(inv.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#C4CAD4] dark:border-[#204D94] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#123263]"
                        >
                          <FileText className="w-3 h-3" />
                          Receipt
                        </button>
                        {inv.status !== 'paid' && (
                          <button
                            onClick={() => handlePayInvoice(inv.id)}
                            className="px-2.5 py-1 bg-[#2563EB] text-white rounded hover:bg-[#1D4ED8]"
                          >
                            Pay Now
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'support' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl flex flex-col h-[460px]">
            <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                AI Support Assistant (Tenant-Isolated)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Answers strictly using your organization billing ledger and public docs
              </p>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {supMessages.map((m, i) => (
                <div
                  key={i}
                  className={`p-3 rounded-lg ${
                    m.role === 'user'
                      ? 'bg-[#2563EB] text-white ml-8'
                      : 'bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-800 dark:text-slate-200 mr-6'
                  }`}
                >
                  <div className="whitespace-pre-wrap">{m.text}</div>
                  {m.sources && (
                    <p className={`mt-1 ${m.role === 'user' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                      Sources: {m.sources.join(' · ')}
                    </p>
                  )}
                </div>
              ))}
              {supBusy && <p className="text-xs text-slate-500 dark:text-slate-400">Searching knowledge base...</p>}
            </div>
            <form onSubmit={handleAskSupport} className="p-3 border-t border-[#D4D8E0] dark:border-[#1B417D] flex gap-2">
              <input
                value={supQuestion}
                onChange={(e) => setSupQuestion(e.target.value)}
                placeholder="Ask about your balance, invoices, rate limits, or API setup..."
                className="flex-1 px-3 py-2 text-xs border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100"
              />
              <button type="submit" className="px-3.5 py-2 bg-[#2563EB] text-white rounded-lg text-xs hover:bg-[#1D4ED8]">
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Submit Support Ticket</h3>
            <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
              <input
                required
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                placeholder="Ticket subject"
                className="w-full px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100"
              />
              <textarea
                required
                rows={3}
                value={ticketDesc}
                onChange={(e) => setTicketDesc(e.target.value)}
                placeholder="Describe your technical or billing issue..."
                className="w-full px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100"
              />
              <button type="submit" className="w-full py-2 bg-[#2563EB] text-white rounded-lg font-medium hover:bg-[#1D4ED8]">
                Submit Ticket
              </button>
            </form>
            <div className="pt-3 border-t border-[#D4D8E0] dark:border-[#1B417D] space-y-2 text-xs">
              {data.tickets.map((t: any) => (
                <div key={t.id} className="flex justify-between">
                  <span className="text-slate-800 dark:text-slate-200 truncate max-w-48">{t.subject}</span>
                  <span className="text-slate-500 dark:text-slate-400">{t.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="space-y-5">
          {secNotice && (
            <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-lg text-xs text-blue-800 dark:text-blue-200">
              {secNotice}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Tenant MFA Card */}
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Multi-Factor Authentication (TOTP)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    AES-256-GCM encrypted secret &amp; single-use backup codes
                  </p>
                </div>
                <Lock className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
              </div>

              <div className="p-3 bg-slate-50 dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg text-xs flex items-center justify-between text-slate-700 dark:text-slate-300">
                <span>
                  Status:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {mfaStatus?.mfaEnabled ? 'Enabled' : 'Not Enrolled'}
                  </strong>
                </span>
                {!mfaStatus?.mfaEnabled && !mfaEnroll && (
                  <button
                    onClick={handlePortalMfaEnroll}
                    className="px-3 py-1.5 bg-[#2563EB] text-white rounded-md font-medium hover:bg-[#1D4ED8]"
                  >
                    Enroll Authenticator
                  </button>
                )}
              </div>

              {mfaEnroll && (
                <form
                  onSubmit={handlePortalMfaActivate}
                  className="space-y-3 text-xs border-t border-[#D4D8E0] dark:border-[#1B417D] pt-3"
                >
                  <div>
                    <p className="font-medium text-slate-700 dark:text-slate-300">Authenticator Setup Secret</p>
                    <p className="font-mono bg-slate-100 dark:bg-[#071836] text-slate-900 dark:text-slate-100 p-2 rounded mt-1 break-all">
                      {mfaEnroll.secret}
                    </p>
                  </div>
                  <div>
                    <p className="font-medium text-slate-700 dark:text-slate-300">One-Time Backup Codes</p>
                    <p className="font-mono text-[11px] bg-slate-100 dark:bg-[#071836] text-slate-900 dark:text-slate-100 p-2 rounded mt-1">
                      {mfaEnroll.backupCodes.join('  ')}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      required
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="Enter 6-digit TOTP code"
                      className="flex-1 px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100 font-mono"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#2563EB] text-white rounded-lg font-medium hover:bg-[#1D4ED8]"
                    >
                      Activate
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Tenant API Key Verification Card */}
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    API Key Verification &amp; Tenant Guard
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Verify key status, SHA-256 hash match, and tenant boundary
                  </p>
                </div>
                <KeyRound className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
              </div>

              <form onSubmit={handlePortalVerifyKey} className="flex gap-2 text-xs">
                <input
                  type="password"
                  value={verifyKeyInput}
                  onChange={(e) => setVerifyKeyInput(e.target.value)}
                  placeholder="Paste sk_strat_... key to test verification"
                  className="flex-1 px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-white dark:bg-[#071836] text-slate-900 dark:text-slate-100 font-mono"
                />
                <button type="submit" className="px-4 py-2 bg-[#2563EB] text-white rounded-lg font-medium hover:bg-[#1D4ED8]">
                  Verify Key
                </button>
              </form>

              {verifyKeyRes && (
                <div
                  className={`p-3 rounded-lg text-xs border ${
                    verifyKeyRes.verified
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/60 text-blue-800 dark:text-blue-200'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
                  }`}
                >
                  {verifyKeyRes.verified
                    ? `Verified (${verifyKeyRes.mode}) · Prefix ${verifyKeyRes.keyPrefix || 'Active Tenant Principal'}`
                    : verifyKeyRes.reason}
                </div>
              )}
            </div>
          </div>

          {/* Tenant-Isolated Agent Metering Ledger */}
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider">
                Tenant Agent Token Metering &amp; Failover History
              </h4>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {formatTokens(secData?.totals?.inputTokens || 0)} in / {formatTokens(secData?.totals?.outputTokens || 0)} out
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50 dark:bg-[#071836] text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-medium">Timestamp</th>
                    <th className="py-2.5 px-4 font-medium">Agent</th>
                    <th className="py-2.5 px-4 font-medium">Executed Model</th>
                    <th className="py-2.5 px-4 font-medium text-right">In / Out Tokens</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                  {(secData?.recentMetering || []).map((row: any) => (
                    <tr key={row.id}>
                      <td className="py-2 px-4 font-mono text-slate-500 dark:text-slate-400">{row.created_at}</td>
                      <td className="py-2 px-4 font-medium text-slate-900 dark:text-white">{row.agent_type}</td>
                      <td className="py-2 px-4 font-mono text-slate-700 dark:text-slate-300">
                        {row.executed_model}
                        {row.failover_triggered ? ' (failover)' : ''}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">
                        {row.input_tokens} / {row.output_tokens}
                      </td>
                      <td className="py-2 px-4 text-[#2563EB] dark:text-[#60A5FA] font-medium">{row.status}</td>
                    </tr>
                  ))}
                  {(!secData?.recentMetering || secData.recentMetering.length === 0) && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400 dark:text-slate-500">
                        Run a Playground or Support Assistant query to record tenant-scoped token metering events.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <InvoiceReceiptModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
        onReceiptUpdated={(updated) => setActiveReceipt(updated)}
        onMarkPaid={handlePayInvoice}
      />
      </div>
    </div>
  );
};
