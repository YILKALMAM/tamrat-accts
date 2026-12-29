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
      const res = await apiFetch('/infrastructure');
      setClusters(res.clusters);
    }
  };

  useEffect(() => {
    load();
  }, [mode]);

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

  if (mode === 'intelligence') {
    const atRiskRev = churnList
      .filter((c) => c.riskLevel === 'High risk' || c.riskLevel === 'Critical risk')
      .reduce((s, c) => s + c.revenueAtRiskUsd, 0);

    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              AI Churn Prediction &amp; Automated Retention Agent
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ML risk scoring across consumption velocity, payment defaults, support friction, and product adoption. Retention emails require human approval.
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
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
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
              className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.category} · Health {item.healthScore}/100 · Window {item.predictedWindowDays} days
                  </p>
                  <h4 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">{item.organizationName}</h4>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  <div className="text-right">
                    <span
                      className={`font-semibold ${
                        item.riskLevel === 'Critical risk' || item.riskLevel === 'High risk'
                          ? 'text-red-600 dark:text-red-400'
                          : item.riskLevel === 'Medium risk'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-[#2563EB] dark:text-[#60A5FA]'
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] text-white rounded-lg font-medium hover:bg-[#1D4ED8] disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {draftLoadingId === item.customerId ? 'Drafting...' : 'Draft Retention Email'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="p-3 bg-slate-50 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
                  <p className="font-semibold text-slate-800 dark:text-white mb-1">Detected Risk Indicators</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                    {item.riskFactors.map((f: string, idx: number) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg">
                  <p className="font-semibold text-slate-800 dark:text-white mb-1">Recommended Retention Intervention</p>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{item.recommendedIntervention}</p>
                </div>
              </div>

              {item.retentionDraftEmail && (
                <div className="p-4 border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg bg-white dark:bg-[#071836] space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      AI Account Manager Draft · Approval Status: {item.retentionStatus.replace(/_/g, ' ')}
                    </span>
                    {item.retentionStatus === 'pending_approval' && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleApproveRetention(item.customerId, 'approve')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#2563EB] text-white rounded font-medium hover:bg-[#1D4ED8]"
                        >
                          <Check className="w-3 h-3" />
                          Approve &amp; Queue Send
                        </button>
                        <button
                          onClick={() => handleApproveRetention(item.customerId, 'dismiss')}
                          className="px-2.5 py-1 border border-[#D4D8E0] dark:border-[#204D94] text-slate-600 dark:text-slate-300 rounded"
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
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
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
              className="px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#D4D8E0] dark:border-[#204D94] rounded-lg"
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
              className="px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#D4D8E0] dark:border-[#204D94] rounded-lg"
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
              className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-3"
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
                <div className="p-3.5 bg-slate-50 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {a.llm_explanation}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#123263] text-xs">
                <span className="text-slate-600 dark:text-slate-300">
                  Status: <strong className="text-slate-900 dark:text-white">{a.status}</strong> · Recommended: {a.recommended_action}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleInvestigate(a.id)}
                    disabled={fraudBusyId === a.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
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
                        className="px-2.5 py-1.5 border border-[#D4D8E0] dark:border-[#204D94] text-slate-600 dark:text-slate-300 rounded-lg"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                  {a.status === 'mitigated' && (
                    <button
                      onClick={() => handleFraudAction(a.id, 'rollback')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#C4CAD4] dark:border-[#204D94] text-slate-800 dark:text-slate-200 rounded-lg font-medium hover:bg-slate-50 dark:hover:bg-[#123263]"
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
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl px-5 py-4 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Multi-Cloud &amp; Dedicated GPU Fleet Management
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time compute utilization, VRAM saturation, deployed model pools, and unit economics across public, hybrid, and on-premises clusters
          </p>
        </div>
        <button
          onClick={() => setShowAddCluster(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#2563EB] text-white text-xs font-medium rounded-lg hover:bg-[#1D4ED8] shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Provision GPU Pool
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {clusters.map((g) => (
          <div
            key={g.id}
            className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-4"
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
                      : 'text-[#2563EB] dark:text-[#60A5FA]'
                }`}
              >
                {g.status.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-[#123263] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-3">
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

            <div className="pt-3 border-t border-slate-100 dark:border-[#123263] flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Cost <strong className="font-mono text-slate-900 dark:text-white">ETB {g.hourly_cost_usd.toFixed(2)}/hr</strong> · Retail{' '}
                <strong className="font-mono text-[#2563EB] dark:text-[#60A5FA]">ETB {g.hourly_retail_usd.toFixed(2)}/hr</strong>
              </span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {g.compute_hours_30d.toLocaleString()} hrs (30d)
              </span>
            </div>
          </div>
        ))}
      </div>

      {showAddCluster && (
        <div className="fixed inset-0 bg-[#041028]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#D4D8E0] dark:border-[#1B417D]">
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
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Environment</label>
                  <select
                    value={clusterForm.environmentType}
                    onChange={(e) => setClusterForm({ ...clusterForm, environmentType: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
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
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">GPU Count</label>
                  <input
                    type="number"
                    value={clusterForm.gpuQuantity}
                    onChange={(e) => setClusterForm({ ...clusterForm, gpuQuantity: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCluster(false)}
                  className="px-4 py-2 border border-[#C4CAD4] dark:border-[#204D94] rounded-lg text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8]">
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
