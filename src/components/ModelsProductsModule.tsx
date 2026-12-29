import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { apiFetch, formatCurrency, formatTokens } from '../lib/api';

interface ModelsProductsModuleProps {
  mode: 'models' | 'products';
  subView?: string;
}

export const ModelsProductsModule: React.FC<ModelsProductsModuleProps> = ({ mode, subView }) => {
  const [providers, setProviders] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [showAddModel, setShowAddModel] = useState(false);
  const [showAddProduct, setShowAddProduct] = useState(false);

  const [modelForm, setModelForm] = useState({
    providerId: 'prov_anthropic',
    name: '',
    version: '2026-04',
    serviceCategory: 'LLM / Agentic Reasoning',
    contextWindow: '200000',
    wholesaleInputPer1M: '2.00',
    wholesaleOutputPer1M: '8.00',
    retailInputPer1M: '3.20',
    retailOutputPer1M: '12.50',
  });

  const [prodForm, setProdForm] = useState({
    name: '',
    category: 'Monthly Subscription',
    billingModel: 'monthly_subscription',
    monthlyFeeUsd: '2990',
    includedTokens: '250000000',
    includedGpuHours: '80',
    discountPct: '10',
    description: '',
  });

  const load = async () => {
    const [mRes, pRes] = await Promise.all([apiFetch('/models'), apiFetch('/products')]);
    setProviders(mRes.providers);
    setModels(mRes.models);
    setProducts(pRes.products);
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (subView === 'model_config') {
      // keep ready for configuration view
    }
  }, [subView]);

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/models', { method: 'POST', body: JSON.stringify(modelForm) });
    setShowAddModel(false);
    setModelForm({ ...modelForm, name: '' });
    load();
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/products', { method: 'POST', body: JSON.stringify(prodForm) });
    setShowAddProduct(false);
    setProdForm({ ...prodForm, name: '', description: '' });
    load();
  };

  if (mode === 'models') {
    const subtitleByView: Record<string, string> = {
      model_marketplace: 'Live foundation model catalog, retail rates, and commercial consumption metrics',
      model_providers: 'Upstream AI providers, operational SLAs, and regional failover posture',
      model_config: 'Configure model context windows, wholesale obligations, and retail tariffs',
      model_performance: 'End-to-end latency benchmarks, realized margins, and token throughput',
      model_routing: 'Active provider routing matrix with automated SLA failover priorities',
    };

    return (
      <div className="space-y-6">
        {/* Providers Strip */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {providers.map((p) => (
            <div
              key={p.id}
              className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-4"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</p>
                <span className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA]">{p.status}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {p.region} · SLA {p.sla_uptime_pct}%
              </p>
            </div>
          ))}
        </div>

        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#D4D8E0] dark:border-[#1B417D] flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                AI Model Catalog &amp; Wholesale Margin Matrix
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {(subView && subtitleByView[subView]) ||
                  'Live wholesale provider rates vs. published retail tariffs per 1M units'}
              </p>
            </div>
            <button
              onClick={() => setShowAddModel(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Configure AI Model
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50/60 dark:bg-[#123263] text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Model · Provider</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">Wholesale In / Out</th>
                  <th className="py-3 px-4 font-medium text-right">Retail In / Out</th>
                  <th className="py-3 px-4 font-medium text-right">Margin %</th>
                  <th className="py-3 px-4 font-medium text-right">Volume (45d)</th>
                  <th className="py-3 px-4 font-medium text-right">Realized Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#123263]">
                {models.map((m) => {
                  const marginPct =
                    m.retail_output_per_1m > 0
                      ? (((m.retail_output_per_1m - m.wholesale_output_per_1m) / m.retail_output_per_1m) * 100).toFixed(1)
                      : '0.0';
                  return (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-[#123263]">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-white">{m.name}</p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {m.provider_name} · v{m.version} · {m.avg_latency_ms}ms
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{m.service_category}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        ${m.wholesale_input_per_1m.toFixed(2)} / ${m.wholesale_output_per_1m.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                        ${m.retail_input_per_1m.toFixed(2)} / ${m.retail_output_per_1m.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2563EB] dark:text-[#60A5FA] font-medium">
                        {marginPct}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatTokens(m.tokens_30d)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        {formatCurrency(m.margin_30d)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {showAddModel && (
          <div className="fixed inset-0 bg-[#041028]/70 z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl max-w-lg w-full p-6">
              <div className="flex items-center justify-between pb-3 border-b border-[#D4D8E0] dark:border-[#1B417D]">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Configure AI Model &amp; Wholesale Cost
                </h3>
                <button onClick={() => setShowAddModel(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleAddModel} className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Provider</label>
                    <select
                      value={modelForm.providerId}
                      onChange={(e) => setModelForm({ ...modelForm, providerId: e.target.value })}
                      className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                    >
                      {providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Model Name</label>
                    <input
                      required
                      value={modelForm.name}
                      onChange={(e) => setModelForm({ ...modelForm, name: e.target.value })}
                      placeholder="Claude Haiku 4.5"
                      className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Wholesale In (ETB/1M)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={modelForm.wholesaleInputPer1M}
                      onChange={(e) => setModelForm({ ...modelForm, wholesaleInputPer1M: e.target.value })}
                      className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Wholesale Out (ETB/1M)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={modelForm.wholesaleOutputPer1M}
                      onChange={(e) => setModelForm({ ...modelForm, wholesaleOutputPer1M: e.target.value })}
                      className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Retail In (ETB/1M)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={modelForm.retailInputPer1M}
                      onChange={(e) => setModelForm({ ...modelForm, retailInputPer1M: e.target.value })}
                      className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Retail Out (ETB/1M)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={modelForm.retailOutputPer1M}
                      onChange={(e) => setModelForm({ ...modelForm, retailOutputPer1M: e.target.value })}
                      className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                    />
                  </div>
                </div>
                <div className="pt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModel(false)}
                    className="px-4 py-2 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg text-slate-700 dark:text-slate-200"
                  >
                    Cancel
                  </button>
                  <button type="submit" className="px-4 py-2 bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8]">
                    Save Model
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl px-5 py-4 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Commercial Product Catalog &amp; Pricing Plans
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Subscriptions, prepaid token bundles, dedicated GPU pods, and enterprise contracts
          </p>
        </div>
        <button
          onClick={() => setShowAddProduct(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Product Package
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {products.map((p) => (
          <div
            key={p.id}
            className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 flex flex-col justify-between"
          >
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {p.category} · {p.billing_model.replace(/_/g, ' ')}
              </p>
              <h4 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">{p.name}</h4>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatCurrency(p.monthly_fee_usd)}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> / mo</span>
              </p>
              <p className="mt-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{p.description}</p>
            </div>
            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-[#123263] space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Included Tokens</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {p.included_tokens > 0 ? formatTokens(p.included_tokens) : 'Metered PAYG'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Included GPU Hours</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-white">{p.included_gpu_hours} hrs</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Volume Discount</span>
                <span className="font-mono tabular-nums text-[#2563EB] dark:text-[#60A5FA]">{p.discount_pct}%</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {showAddProduct && (
        <div className="fixed inset-0 bg-[#041028]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Create Commercial Product</h3>
              <button onClick={() => setShowAddProduct(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddProduct} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Product Name</label>
                <input
                  required
                  value={prodForm.name}
                  onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                  placeholder="Scale Pro 250M"
                  className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Billing Model</label>
                  <select
                    value={prodForm.billingModel}
                    onChange={(e) => setProdForm({ ...prodForm, billingModel: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                  >
                    <option value="monthly_subscription">Monthly Subscription</option>
                    <option value="annual_subscription">Annual Subscription</option>
                    <option value="prepaid_bundle">Prepaid Token Bundle</option>
                    <option value="reserved_capacity">Reserved Capacity</option>
                    <option value="dedicated_infra">Dedicated Infra</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Monthly Fee (ETB)</label>
                  <input
                    type="number"
                    value={prodForm.monthlyFeeUsd}
                    onChange={(e) => setProdForm({ ...prodForm, monthlyFeeUsd: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Included Tokens</label>
                  <input
                    type="number"
                    value={prodForm.includedTokens}
                    onChange={(e) => setProdForm({ ...prodForm, includedTokens: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Included GPU Hours</label>
                  <input
                    type="number"
                    value={prodForm.includedGpuHours}
                    onChange={(e) => setProdForm({ ...prodForm, includedGpuHours: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={prodForm.description}
                  onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddProduct(false)}
                  className="px-4 py-2 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8]">
                  Create Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
