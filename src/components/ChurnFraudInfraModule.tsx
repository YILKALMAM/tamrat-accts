import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Plus, RefreshCw, RotateCcw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';

interface ChurnFraudInfraModuleProps {
  mode: 'intelligence' | 'fraud' | 'infrastructure';
  subView?: string;
}

export const ChurnFraudInfraModule: React.FC<ChurnFraudInfraModuleProps> = ({ mode }) => {
  const [churnList, setChurnList] = useState<any[]>([]);
  const [draftLoadingId, setDraftLoadingId] = useState<string | null>(null);
  const [churnError, setChurnError] = useState<string | null>(null);

  const [fraudData, setFraudData] = useState<any>(null);
  const [customers, setCustomers] = useState<any[]>([]);
  const [simCustomerId, setSimCustomerId] = useState('cust_halcyon');
  const [simScenario, setSimScenario] = useState('scraping');
  const [fraudBusyId, setFraudBusyId] = useState<string | null>(null);
  const [fraudError, setFraudError] = useState<string | null>(null);

  const [clusters, setClusters] = useState<any[]>([]);
  const [capacityForecast, setCapacityForecast] = useState<any>(null);
  const [resourceOrders, setResourceOrders] = useState<any[]>([]);
  const [horizon, setHorizon] = useState<'7d' | '30d' | '90d'>('30d');
  const [showCreateOrder, setShowCreateOrder] = useState(false);
  const [orderForm, setOrderForm] = useState({
    customerId: 'cust_meridian',
    resourceType: 'cpu',
    quantity: '32',
    unit: 'cores',
    monthlyAmountEtb: '17280',
    region: 'us-east-1',
    notes: '',
  });
  const [showAddCluster, setShowAddCluster] = useState(false);
  const [clusterForm, setClusterForm] = useState({
    cloudProvider: 'CoreWeave',
    environmentType: 'Dedicated GPU',
    region: 'us-west-2',
    gpuType: 'NVIDIA H200 141GB',
    gpuQuantity: '16',
    hourlyCostUsd: '3.20',
    hourlyRetailUsd: '5.35',
  });

  const load = async () => {
    if (mode === 'intelligence') {
      const res = await apiFetch('/churn');
      setChurnList(res.predictions);
    } else if (mode === 'fraud') {
      const [fRes, cRes] = await Promise.all([apiFetch('/fraud/overview'), apiFetch('/customers')]);
      setFraudData(fRes);
      setCustomers(cRes.customers);
    } else {
      const [res, cRes] = await Promise.all([apiFetch('/infrastructure'), apiFetch('/customers')]);
      setClusters(res.clusters);
      setCapacityForecast(res.forecasts?.[horizon] || null);
      setResourceOrders(res.orders || []);
      setCustomers(cRes.customers || []);
    }
  };

  useEffect(() => {
    load();
  }, [mode, horizon]);

  const handleDraftRetention = async (customerId: string) => {
    setDraftLoadingId(customerId);
    setChurnError(null);
    try {
      await apiFetch(`/churn/${customerId}/draft-retention`, { method: 'POST' });
      await load();
    } catch (err: any) {
      setChurnError(err?.message || 'Unable to generate retention draft');
    } finally {
      setDraftLoadingId(null);
    }
  };

  const handleApproveRetention = async (customerId: string, action: 'approve' | 'dismiss') => {
    await apiFetch(`/churn/${customerId}/approve-retention`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    load();
  };

  const handleSimulateFraud = async () => {
    setFraudError(null);
    await apiFetch('/fraud/simulate', {
      method: 'POST',
      body: JSON.stringify({ customerId: simCustomerId, scenarioType: simScenario }),
    });
    load();
  };

  const handleFraudAction = async (alertId: string, action: 'throttle' | 'suspend' | 'revoke' | 'rollback' | 'dismiss') => {
    setFraudError(null);
    try {
      await apiFetch(`/fraud/alerts/${alertId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      load();
    } catch (err: any) {
      setFraudError(err?.message || 'Fraud policy action failed');
    }
  };

  const handleInvestigate = async (alertId: string) => {
    setFraudBusyId(alertId);
    setFraudError(null);
    try {
      await apiFetch(`/fraud/alerts/${alertId}/investigate`, { method: 'POST' });
      await load();
    } catch (err: any) {
      setFraudError(err?.message || 'LLM investigation failed');
    } finally {
      setFraudBusyId(null);
    }
  };

  const handleAddCluster = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/infrastructure/clusters', { method: 'POST', body: JSON.stringify(clusterForm) });
    setShowAddCluster(false);
    load();
  };

  const handleCreateResourceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/infrastructure/orders', { method: 'POST', body: JSON.stringify(orderForm) });
    setShowCreateOrder(false);
    load();
  };

  const handleResourceOrderAction = async (orderId: string, action: 'approve' | 'reject' | 'provision') => {
    await apiFetch(`/infrastructure/orders/${orderId}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    load();
  };

  if (mode === 'intelligence') {
    const atRiskRev = churnList
      .filter((c) => c.riskLevel === 'High risk' || c.riskLevel === 'Critical risk')
      .reduce((s, c) => s + c.revenueAtRiskUsd, 0);

    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Backend Churn &amp; Customer Intelligence
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Backend risk scoring across live usage, payment history, support friction, and product adoption. Sparse evidence is labeled; retention offers require human approval.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Revenue at High/Critical Risk</span>
              <span className="font-mono tabular-nums text-base font-semibold text-red-600 dark:text-red-400">
                {formatCurrency(atRiskRev)}
              </span>
            </div>
            <button
              onClick={load}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E6E4F0] dark:border-[#363169] rounded-lg font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recompute Scores
            </button>
          </div>
        </div>

        {churnError && (
          <div className="p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-700 dark:text-red-300 font-medium">
            {churnError}
          </div>
        )}

        <div className="space-y-4">
          {churnList.map((item) => (
            <div
              key={item.id}
              className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Segment: {item.segment} · Health {item.healthScore}/100 · Window {item.predictedWindowDays} days
                  </p>
                  <h4 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">{item.organizationName}</h4>
                  <p className={`mt-1 text-[11px] ${item.dataSufficiency === 'sufficient' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                    {item.dataSufficiency === 'sufficient'
                      ? `Evidence: sufficient (${item.liveUsageDays} live usage days in the last 28 days)`
                      : `Evidence: limited (${item.liveUsageDays} live usage days in the last 28 days); risk score is directional`}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  <div className="text-right">
                    <span
                      className={`font-semibold ${
                        item.riskLevel === 'Critical risk' || item.riskLevel === 'High risk'
                          ? 'text-red-600 dark:text-red-400'
                          : item.riskLevel === 'Medium risk'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-[#6355F6] dark:text-[#A8A0FC]'
                      }`}
                    >
                      {item.riskLevel} ({Math.round(item.churnProbability * 100)}%)
                    </span>
                    <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      At Risk: {formatCurrency(item.revenueAtRiskUsd)}
                    </p>
                  </div>
                  <button
                    onClick={() => handleDraftRetention(item.customerId)}
                    disabled={draftLoadingId === item.customerId}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#6355F6] text-white rounded-lg font-medium hover:bg-[#5143E0] disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {draftLoadingId === item.customerId ? 'Drafting...' : 'Draft Retention Email'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="p-3 bg-slate-50 dark:bg-[#242046] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg">
                  <p className="font-semibold text-slate-800 dark:text-white mb-1">Realized lifetime value</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    USD {Number(item.lifetimeValue.realizedPaidUsd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    {' · '}ETB {Number(item.lifetimeValue.realizedPaidEtb).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    {' · '}{item.lifetimeValue.paidInvoiceCount} paid invoice(s)
                  </p>
                  {item.lifetimeValue.dataSufficiency === 'limited' && (
                    <p className="mt-1 text-amber-700 dark:text-amber-300">No paid invoice history; lifetime value is incomplete.</p>
                  )}
                </div>
                <div className="p-3 bg-slate-50 dark:bg-[#242046] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg">
                  <p className="font-semibold text-slate-800 dark:text-white mb-1">Detected Risk Indicators</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                    {item.riskFactors.map((f: string, idx: number) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-[#242046] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg">
                  <p className="font-semibold text-slate-800 dark:text-white mb-1">Recommended Retention Intervention</p>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{item.recommendedIntervention}</p>
                </div>
              </div>

              {item.retentionDraftEmail && (
                <div className="p-4 border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg bg-white dark:bg-[#14122B] space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      AI Account Manager Draft · Approval Status: {item.retentionStatus.replace(/_/g, ' ')}
                    </span>
                    {item.retentionStatus === 'pending_approval' && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleApproveRetention(item.customerId, 'approve')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#6355F6] text-white rounded font-medium hover:bg-[#5143E0]"
                        >
                          <Check className="w-3 h-3" />
                          Approve &amp; Queue Send
                        </button>
                        <button
                          onClick={() => handleApproveRetention(item.customerId, 'dismiss')}
                          className="px-2.5 py-1 border border-[#E6E4F0] dark:border-[#363169] text-slate-600 dark:text-slate-300 rounded"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                  <pre className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap font-sans leading-relaxed">
                    {item.retentionDraftEmail}
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'fraud') {
    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Real-Time Fraud, Abuse &amp; Revenue Leakage Center
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Statistical Z-score &amp; multi-feature outlier detection with policy-gated key throttling, suspension, and emergency rollback
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={simCustomerId}
              onChange={(e) => setSimCustomerId(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.organization_name}
                </option>
              ))}
            </select>
            <select
              value={simScenario}
              onChange={(e) => setSimScenario(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#E6E4F0] dark:border-[#363169] rounded-lg"
            >
              <option value="scraping">Automated Scraping + Geo Anomaly</option>
              <option value="credential_stuffing">Credential Stuffing + Burst</option>
            </select>
            <button
              onClick={handleSimulateFraud}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-red-600 text-white font-medium rounded-lg hover:bg-red-700"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Simulate Suspicious API Traffic
            </button>
          </div>
        </div>

        {fraudError && (
          <div className="p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-700 dark:text-red-300 font-medium">
            {fraudError}
          </div>
        )}

        <div className="space-y-4">
          {(fraudData?.alerts || []).map((a: any) => (
            <div
              key={a.id}
              className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {a.organization_name} · Key <span className="font-mono">{a.key_prefix || 'N/A'}</span> ({a.key_status || 'n/a'}) · IP{' '}
                    <span className="font-mono">{a.source_ip}</span> · {a.created_at}
                  </p>
                  <h4 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                    {a.scenario}
                  </h4>
                </div>
                <div className="text-right font-mono tabular-nums text-xs">
                  <span
                    className={`font-bold text-sm ${
                      a.risk_score >= 80
                        ? 'text-red-600 dark:text-red-400'
                        : a.risk_score >= 60
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    Risk {a.risk_score}/100 ({a.severity})
                  </span>
                  <p className="text-slate-600 dark:text-slate-400">
                    Exposure {formatCurrency(a.estimated_exposure_usd)} · Conf {a.confidence_pct}%
                  </p>
                </div>
              </div>

              {a.llm_explanation && (
                <div className="p-3.5 bg-slate-50 dark:bg-[#242046] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {a.llm_explanation}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#242046] text-xs">
                <span className="text-slate-600 dark:text-slate-300">
                  Status: <strong className="text-slate-900 dark:text-white">{a.status}</strong> · Recommended: {a.recommended_action}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleInvestigate(a.id)}
                    disabled={fraudBusyId === a.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E6E4F0] dark:border-[#363169] rounded-lg font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
                  >
                    <Sparkles className="w-3 h-3" />
                    {fraudBusyId === a.id ? 'Analyzing...' : 'AI Investigation Brief'}
                  </button>
                  {a.status === 'open' && (
                    <>
                      <button
                        onClick={() => handleFraudAction(a.id, 'throttle')}
                        className="px-2.5 py-1.5 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700"
                      >
                        Throttle Key
                      </button>
                      <button
                        onClick={() => handleFraudAction(a.id, 'suspend')}
                        className="px-2.5 py-1.5 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700"
                      >
                        Suspend Key
                      </button>
                      <button
                        onClick={() => handleFraudAction(a.id, 'dismiss')}
                        className="px-2.5 py-1.5 border border-[#E6E4F0] dark:border-[#363169] text-slate-600 dark:text-slate-300 rounded-lg"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                  {a.status === 'mitigated' && (
                    <button
                      onClick={() => handleFraudAction(a.id, 'rollback')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#C4CAD4] dark:border-[#363169] text-slate-800 dark:text-slate-200 rounded-lg font-medium hover:bg-slate-50 dark:hover:bg-[#242046]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Emergency Rollback
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // GPU & Cloud Infrastructure Capacity Management
  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl px-5 py-4 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Intelligent Cloud &amp; Hardware Resource Management
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Forecast and sell CPU, RAM, storage, connectivity, GPU, and dedicated capacity across public, private, hybrid, and on-premises pools
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => setShowCreateOrder(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#6355F6] text-[#6355F6] text-xs font-medium rounded-lg hover:bg-blue-50 dark:hover:bg-[#242046]"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Resource Order
          </button>
          <button
            onClick={() => setShowAddCluster(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#6355F6] text-white text-xs font-medium rounded-lg hover:bg-[#5143E0]"
          >
            <Plus className="w-3.5 h-3.5" />
            Provision Pool
          </button>
        </div>
      </div>

      {capacityForecast && (
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Demand Forecast &amp; Capacity Headroom</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Deterministic utilization trend based on current telemetry and 30-day usage growth</p>
            </div>
            <div className="flex rounded-lg border border-[#E6E4F0] dark:border-[#363169] p-1">
              {(['7d', '30d', '90d'] as const).map((value) => (
                <button
                  key={value}
                  onClick={() => setHorizon(value)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium ${horizon === value ? 'bg-[#6355F6] text-white' : 'text-slate-600 dark:text-slate-300'}`}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {capacityForecast.resources.map((resource: any) => (
              <div key={resource.resourceType} className="rounded-lg border border-[#E6E4F0] dark:border-[#363169] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{resource.label}</span>
                  <span className={`text-[10px] font-bold uppercase ${resource.status === 'red' ? 'text-red-600' : resource.status === 'yellow' ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {resource.status}
                  </span>
                </div>
                <p className="mt-2 text-lg font-semibold text-slate-900 dark:text-white">
                  {resource.forecastUtilizationPct.toFixed(1)}%
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {resource.forecastUsed.toLocaleString()} / {resource.capacity.toLocaleString()} {resource.unit}
                </p>
              </div>
            ))}
          </div>
          {capacityForecast.recommendations.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {capacityForecast.recommendations.map((item: any) => (
                <div key={item.resourceType} className="flex items-center justify-between rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 px-3 py-2 text-xs">
                  <span className="text-amber-800 dark:text-amber-300">{item.action}: +{item.quantity.toLocaleString()} {item.resourceType === 'connectivity' ? 'Gbps' : item.resourceType === 'storage' ? 'TB' : item.resourceType === 'ram' ? 'GB' : 'cores'}</span>
                  <strong className="text-slate-800 dark:text-slate-200">ETB {item.estimatedMonthlyEtb.toLocaleString()}/mo</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {clusters.map((g) => (
          <div
            key={g.id}
            className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {g.cloud_provider} · {g.environment_type} · {g.region}
                </p>
                <h4 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-white">{g.gpu_type}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {g.infra_account} · {g.commitment_type}
                </p>
              </div>
              <span
                className={`text-xs font-semibold ${
                  g.status === 'saturated'
                    ? 'text-red-600 dark:text-red-400'
                    : g.status === 'high_load'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-[#6355F6] dark:text-[#A8A0FC]'
                }`}
              >
                {g.status.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-[#242046] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">GPUs (Free / Total)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {g.available_gpus} / {g.gpu_quantity}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">GPU / VRAM Util</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {g.gpu_utilization_pct}% / {g.memory_utilization_pct}%
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Throughput</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {g.inference_throughput_tps.toLocaleString()} tok/s
                </span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              <div>
                CPU: <span className="font-mono text-slate-900 dark:text-white">{g.cpu_utilization_pct}%</span>
              </div>
              <div>
                RAM: <span className="font-mono text-slate-900 dark:text-white">{g.ram_utilization_pct}%</span>
              </div>
              <div>
                Disk: <span className="font-mono text-slate-900 dark:text-white">{g.storage_utilization_pct}%</span>
              </div>
              <div>
                Net: <span className="font-mono text-slate-900 dark:text-white">{g.network_bandwidth_gbps} Gbps</span>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-[#242046] flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Cost <strong className="font-mono text-slate-900 dark:text-white">ETB {g.hourly_cost_usd.toFixed(2)}/hr</strong> · Retail{' '}
                <strong className="font-mono text-[#6355F6] dark:text-[#A8A0FC]">ETB {g.hourly_retail_usd.toFixed(2)}/hr</strong>
              </span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {g.compute_hours_30d.toLocaleString()} hrs (30d)
              </span>
            </div>
          </div>
        ))}
      </div>

      {resourceOrders.length > 0 && (
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Hardware Resource Sales &amp; Orders</h3>
          <div className="space-y-2">
            {resourceOrders.map((order: any) => (
              <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E6E4F0] dark:border-[#363169] px-3 py-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">{order.organization_name || order.customer_id}</span>
                  <span className="ml-2 text-slate-500 dark:text-slate-400 uppercase">{order.resource_type}: {order.quantity} {order.unit}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-slate-700 dark:text-slate-300">ETB {Number(order.monthly_amount_etb).toLocaleString()}/mo</span>
                  <span className="rounded-full bg-slate-100 dark:bg-[#242046] px-2 py-1 text-[10px] font-semibold">{order.status}</span>
                  {order.status === 'pending_approval' && (
                    <>
                      <button onClick={() => handleResourceOrderAction(order.id, 'approve')} className="px-2 py-1 rounded bg-emerald-600 text-white">Approve</button>
                      <button onClick={() => handleResourceOrderAction(order.id, 'reject')} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-600">Reject</button>
                    </>
                  )}
                  {order.status === 'approved' && (
                    <button onClick={() => handleResourceOrderAction(order.id, 'provision')} className="px-2 py-1 rounded bg-[#6355F6] text-white">Provision</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showCreateOrder && (
        <div className="fixed inset-0 bg-[#121028]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#E6E4F0] dark:border-[#2C2854]">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Create Hardware Resource Order</h3>
              <button onClick={() => setShowCreateOrder(false)} className="text-slate-400"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateResourceOrder} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Customer</label>
                <select value={orderForm.customerId} onChange={(e) => setOrderForm({ ...orderForm, customerId: e.target.value })} className="w-full px-3 py-2 border rounded-lg dark:bg-[#14122B]">
                  {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.organization_name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Resource</label>
                  <select value={orderForm.resourceType} onChange={(e) => setOrderForm({ ...orderForm, resourceType: e.target.value, unit: e.target.value === 'storage' ? 'TB' : e.target.value === 'ram' ? 'GB' : e.target.value === 'connectivity' ? 'Gbps' : 'cores' })} className="w-full px-3 py-2 border rounded-lg dark:bg-[#14122B]">
                    <option value="cpu">CPU</option>
                    <option value="ram">RAM</option>
                    <option value="storage">Storage</option>
                    <option value="connectivity">Connectivity</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Quantity ({orderForm.unit})</label>
                  <input type="number" required value={orderForm.quantity} onChange={(e) => setOrderForm({ ...orderForm, quantity: e.target.value })} className="w-full px-3 py-2 border rounded-lg dark:bg-[#14122B] font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Monthly Amount (ETB)</label>
                  <input type="number" required value={orderForm.monthlyAmountEtb} onChange={(e) => setOrderForm({ ...orderForm, monthlyAmountEtb: e.target.value })} className="w-full px-3 py-2 border rounded-lg dark:bg-[#14122B] font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Region</label>
                  <input value={orderForm.region} onChange={(e) => setOrderForm({ ...orderForm, region: e.target.value })} className="w-full px-3 py-2 border rounded-lg dark:bg-[#14122B]" />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Notes</label>
                <textarea value={orderForm.notes} onChange={(e) => setOrderForm({ ...orderForm, notes: e.target.value })} className="w-full px-3 py-2 border rounded-lg dark:bg-[#14122B]" rows={2} />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowCreateOrder(false)} className="px-4 py-2 border rounded-lg">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-[#6355F6] text-white rounded-lg">Submit for Approval</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAddCluster && (
        <div className="fixed inset-0 bg-[#121028]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#E6E4F0] dark:border-[#2C2854]">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Provision GPU Capacity Pool</h3>
              <button onClick={() => setShowAddCluster(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddCluster} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Provider</label>
                  <input
                    required
                    value={clusterForm.cloudProvider}
                    onChange={(e) => setClusterForm({ ...clusterForm, cloudProvider: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#363169] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Environment</label>
                  <select
                    value={clusterForm.environmentType}
                    onChange={(e) => setClusterForm({ ...clusterForm, environmentType: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#363169] rounded-lg"
                  >
                    <option value="Dedicated GPU">Dedicated GPU</option>
                    <option value="Public Cloud">Public Cloud</option>
                    <option value="Private Cloud">Private Cloud</option>
                    <option value="On-Premises">On-Premises</option>
                    <option value="Hybrid Cloud">Hybrid Cloud</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">GPU Hardware</label>
                  <input
                    required
                    value={clusterForm.gpuType}
                    onChange={(e) => setClusterForm({ ...clusterForm, gpuType: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#363169] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">GPU Count</label>
                  <input
                    type="number"
                    value={clusterForm.gpuQuantity}
                    onChange={(e) => setClusterForm({ ...clusterForm, gpuQuantity: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#14122B] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#363169] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCluster(false)}
                  className="px-4 py-2 border border-[#C4CAD4] dark:border-[#363169] rounded-lg text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-[#6355F6] text-white rounded-lg hover:bg-[#5143E0]">
                  Provision Pool
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
