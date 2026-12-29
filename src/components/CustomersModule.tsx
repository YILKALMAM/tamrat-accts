import React, { useEffect, useState } from 'react';
import { Plus, Search, X, ExternalLink } from 'lucide-react';
import { apiFetch, formatCurrency, formatTokens } from '../lib/api';

interface CustomersModuleProps {
  initialCustomerId?: string | null;
  subView?: 'directory' | 'profiles' | 'profitability';
  onOpenPortalPreview?: (customerId: string) => void;
}

export const CustomersModule: React.FC<CustomersModuleProps> = ({
  initialCustomerId,
  subView = 'directory',
  onOpenPortalPreview,
}) => {
  const [customers, setCustomers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(initialCustomerId || null);
  const [detail, setDetail] = useState<any>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState({
    organizationName: '',
    category: 'Enterprise',
    industry: 'Artificial Intelligence',
    country: 'Ethiopia',
    contactName: '',
    contactEmail: '',
    contractValueUsd: '60000',
    initialCreditUsd: '5000',
    productId: 'prod_enterprise',
  });

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const res = await apiFetch(
        `/customers?search=${encodeURIComponent(search)}&category=${encodeURIComponent(category)}`
      );
      setCustomers(res.customers);
      if (subView === 'profiles' && !selectedId && res.customers?.length > 0) {
        setSelectedId(res.customers[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, [search, category, subView]);

  useEffect(() => {
    if (initialCustomerId) setSelectedId(initialCustomerId);
  }, [initialCustomerId]);

  useEffect(() => {
    if (selectedId) {
      apiFetch(`/customers/${selectedId}`).then(setDetail).catch(() => setDetail(null));
    } else {
      setDetail(null);
    }
  }, [selectedId]);

  const handleOnboard = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/customers', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    setShowCreate(false);
    setForm({
      organizationName: '',
      category: 'Enterprise',
      industry: 'Artificial Intelligence',
      country: 'Ethiopia',
      contactName: '',
      contactEmail: '',
      contractValueUsd: '60000',
      initialCreditUsd: '5000',
      productId: 'prod_enterprise',
    });
    await loadCustomers();
    if (res.customer?.id) setSelectedId(res.customer.id);
  };

  const displayedCustomers =
    subView === 'profitability'
      ? [...customers].sort((a, b) => Number(b.contract_value_usd || 0) - Number(a.contract_value_usd || 0))
      : customers;

  return (
    <div className="space-y-5">
      {/* Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search organization, contact, industry..."
              className="pl-9 pr-3 py-1.5 text-xs bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg w-72 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#081C3D] rounded-lg">
            {['all', 'Enterprise', 'Institutional', 'SME', 'Developer'].map((seg) => (
              <button
                key={seg}
                onClick={() => setCategory(seg)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  category === seg
                    ? 'bg-white dark:bg-[#153A75] text-[#2563EB] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {seg === 'all' ? 'All Segments' : seg}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Onboard Customer
        </button>
      </div>

      {/* Customer Directory Table */}
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] text-xs text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-[#123263]">
                <th className="py-3 px-4 font-medium">Organization</th>
                <th className="py-3 px-4 font-medium">Segment · Country</th>
                <th className="py-3 px-4 font-medium">Plan</th>
                <th className="py-3 px-4 font-medium text-right">Tokens (45d)</th>
                <th className="py-3 px-4 font-medium text-right">Prepaid Credits</th>
                <th className="py-3 px-4 font-medium text-right">Contract Value</th>
                <th className="py-3 px-4 font-medium text-right">Health · Churn Risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#123263] text-xs">
              {loading && displayedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Loading customer intelligence...
                  </td>
                </tr>
              ) : (
                displayedCustomers.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedId(c.id)}
                    className={`hover:bg-slate-50 dark:hover:bg-[#123263] cursor-pointer transition-colors ${
                      selectedId === c.id ? 'bg-slate-50 dark:bg-[#123263]' : ''
                    }`}
                  >
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white">{c.organization_name}</p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {c.contact_name} · AM: {c.account_manager}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {c.category} · {c.country}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-200">{c.plan_name || 'Pay-As-You-Go'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatTokens(c.total_tokens_45d)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatCurrency(c.prepaid_balance_usd)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {formatCurrency(c.contract_value_usd)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      <span
                        className={
                          c.health_score >= 75
                            ? 'text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                            : c.health_score >= 55
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : 'text-red-600 dark:text-red-400 font-semibold'
                        }
                      >
                        {c.health_score}/100
                      </span>
                      <span className="text-slate-400 mx-1">·</span>
                      <span className="text-slate-600 dark:text-slate-300">{c.churn_risk_level}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 360-Degree Customer Intelligence Drawer */}
      {detail && (
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#D4D8E0] dark:border-[#1B417D]">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                360° Customer Intelligence · {detail.customer.id} · {detail.customer.industry} · {detail.customer.country}
              </p>
              <h3 className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">{detail.customer.organization_name}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Primary Contact: {detail.customer.contact_name} ({detail.customer.contact_email}) · Account Manager:{' '}
                {detail.customer.account_manager}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onOpenPortalPreview && (
                <button
                  onClick={() => onOpenPortalPreview(detail.customer.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] bg-[#E2E5EB] dark:bg-[#123263] rounded-lg hover:bg-[#D4D8E0]/70 dark:hover:bg-[#123263]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Customer Portal View
                </button>
              )}
              <button
                onClick={() => setSelectedId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg"
                aria-label="Close detail"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-4 border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
              <p className="text-xs text-slate-500 dark:text-slate-400">Composite Health Score</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {detail.customer.health_score} / 100
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Risk: {detail.customer.churn_risk_level} ({Math.round(detail.customer.churn_probability * 100)}%)
              </p>
            </div>
            <div className="p-4 border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
              <p className="text-xs text-slate-500 dark:text-slate-400">Prepaid Wallet Balance</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatCurrency(detail.wallet?.prepaid_balance_usd)}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Credit Limit {formatCurrency(detail.wallet?.credit_limit_usd)}
              </p>
            </div>
            <div className="p-4 border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
              <p className="text-xs text-slate-500 dark:text-slate-400">Product Adoption &amp; CSAT</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {detail.customer.product_adoption_pct}%
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">CSAT {detail.customer.csat_score} / 5.0</p>
            </div>
            <div className="p-4 border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
              <p className="text-xs text-slate-500 dark:text-slate-400">Active Contracts &amp; Keys</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {detail.apiKeys.length} Keys
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {detail.contracts.length > 0 ? detail.contracts[0].contract_code : 'Standard Terms'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div>
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider mb-3">
                Consumption by AI Model
              </h4>
              <table className="w-full text-left border-collapse text-xs border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#123263] border-b border-[#D4D8E0] dark:border-[#1B417D] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 font-medium">Model</th>
                    <th className="py-2 px-3 font-medium text-right">Tokens</th>
                    <th className="py-2 px-3 font-medium text-right">Billed</th>
                    <th className="py-2 px-3 font-medium text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#123263]">
                  {detail.modelBreakdown.map((m: any) => (
                    <tr key={m.model_name}>
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">{m.model_name}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatTokens(m.tokens)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatCurrency(m.revenue_usd)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                        {formatCurrency(m.margin_usd)}
                      </td>
                    </tr>
                  ))}
                  {detail.modelBreakdown.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-4 text-center text-slate-500 dark:text-slate-400">
                        No usage events recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-900 dark:text-white uppercase tracking-wider mb-3">
                Invoices &amp; Support History
              </h4>
              <div className="space-y-2 text-xs">
                {detail.invoices.slice(0, 3).map((inv: any) => (
                  <div key={inv.id} className="flex items-center justify-between p-2.5 border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
                    <div>
                      <span className="font-mono font-medium text-slate-900 dark:text-white">{inv.invoice_number}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-600 dark:text-slate-300">Due {inv.due_at}</span>
                    </div>
                    <div className="font-mono tabular-nums">
                      <span className="text-slate-900 dark:text-white font-medium">{formatCurrency(inv.total_usd)}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className={inv.status === 'paid' ? 'text-[#2563EB] dark:text-[#60A5FA]' : 'text-red-600 dark:text-red-400 font-semibold'}>
                        {inv.status}
                      </span>
                    </div>
                  </div>
                ))}
                {detail.tickets.slice(0, 2).map((t: any) => (
                  <div key={t.id} className="flex items-center justify-between p-2.5 border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
                    <span className="text-slate-800 dark:text-slate-200 font-medium truncate max-w-xs">{t.subject}</span>
                    <span className="text-slate-500 dark:text-slate-400">{t.priority} · {t.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Onboard Customer Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-[#041028]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Onboard Commercial Customer</h3>
              <button onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleOnboard} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Organization Name</label>
                <input
                  required
                  value={form.organizationName}
                  onChange={(e) => setForm({ ...form, organizationName: e.target.value })}
                  placeholder="Vanguard Quantitative AI"
                  className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Segment</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                  >
                    <option value="Enterprise">Enterprise</option>
                    <option value="Institutional">Institutional</option>
                    <option value="SME">SME</option>
                    <option value="Developer">Developer</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Subscription Tier</label>
                  <select
                    value={form.productId}
                    onChange={(e) => setForm({ ...form, productId: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                  >
                    <option value="prod_payg">Pay-As-You-Go Developer</option>
                    <option value="prod_growth">Growth AI SaaS Tier</option>
                    <option value="prod_enterprise">Enterprise Dedicated Scale</option>
                    <option value="prod_gpu_cluster">Reserved H100 Pod</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Contact Person</label>
                  <input
                    required
                    value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                    placeholder="Jordan Vance"
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Contact Email</label>
                  <input
                    type="email"
                    required
                    value={form.contactEmail}
                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                    placeholder="jordan@vanguard.example"
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Annual Contract Value (ETB)</label>
                  <input
                    type="number"
                    value={form.contractValueUsd}
                    onChange={(e) => setForm({ ...form, contractValueUsd: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Initial Prepaid Credits (ETB)</label>
                  <input
                    type="number"
                    value={form.initialCreditUsd}
                    onChange={(e) => setForm({ ...form, initialCreditUsd: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8]">
                  Onboard Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
