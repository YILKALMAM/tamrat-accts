import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import {
  ConfirmModal,
  EmptyState,
  ErrorNotice,
  ExampleLabel,
  StatusLabel,
  SuccessNotice,
  UsageBar,
  formatBandwidth,
  formatStorage,
  type HwStatus,
} from './shared';
import { ArrowLeft, Plus, Play, Square, Trash2, X } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

export const HwServers: React.FC = () => {
  const [servers, setServers] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    name: '',
    location: 'Addis Ababa · Bole Data Center',
    environment: 'production',
    totalVcpu: '32',
    totalRamGb: '128',
    totalStorageGb: '4000',
    totalBandwidthMbps: '5000',
  });
  const [saving, setSaving] = useState(false);
  const [confirmState, setConfirmState] = useState<{ type: 'stop' | 'delete'; server: any } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadList = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/hw/servers');
      setServers(res.servers || []);
    } catch (err: any) {
      setError(err?.message || 'Could not load servers. Refresh the page and try again.');
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (id: string) => {
    setError(null);
    try {
      const res = await apiFetch(`/hw/servers/${id}`);
      setDetail(res);
      setSelectedId(id);
    } catch (err: any) {
      setError(err?.message || 'Could not open server details.');
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  const handleAddServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/hw/servers', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          location: form.location,
          environment: form.environment,
          totalVcpu: Number(form.totalVcpu),
          totalRamGb: Number(form.totalRamGb),
          totalStorageGb: Number(form.totalStorageGb),
          totalBandwidthMbps: Number(form.totalBandwidthMbps),
        }),
      });
      setShowAdd(false);
      setForm({
        name: '',
        location: 'Addis Ababa · Bole Data Center',
        environment: 'production',
        totalVcpu: '32',
        totalRamGb: '128',
        totalStorageGb: '4000',
        totalBandwidthMbps: '5000',
      });
      setNotice('New server added.');
      await loadList();
    } catch (err: any) {
      setError(err?.message || 'Could not add the server.');
    } finally {
      setSaving(false);
    }
  };

  const handleStart = async (s: any) => {
    setError(null);
    try {
      await apiFetch(`/hw/servers/${s.id}/start`, { method: 'POST' });
      setNotice(`${s.name} is now running.`);
      await loadList();
      if (selectedId === s.id) await loadDetail(s.id);
    } catch (err: any) {
      setError(err?.message || 'Could not start the server.');
    }
  };

  const handleConfirm = async () => {
    if (!confirmState) return;
    setBusy(true);
    setError(null);
    try {
      if (confirmState.type === 'stop') {
        await apiFetch(`/hw/servers/${confirmState.server.id}/stop`, { method: 'POST' });
        setNotice(`${confirmState.server.name} has been stopped.`);
        await loadList();
        if (selectedId === confirmState.server.id) await loadDetail(confirmState.server.id);
      } else {
        await apiFetch(`/hw/servers/${confirmState.server.id}`, { method: 'DELETE' });
        setNotice(`${confirmState.server.name} has been deleted.`);
        setSelectedId(null);
        setDetail(null);
        await loadList();
      }
      setConfirmState(null);
    } catch (err: any) {
      setError(err?.message || 'Action failed. Check if any orders still use this server.');
      setConfirmState(null);
    } finally {
      setBusy(false);
    }
  };

  if (selectedId && detail) {
    const s = detail.server;
    const history = detail.history || [];
    const hasCharts = history.length > 0 && s.isRunning;

    return (
      <div className="space-y-6">
        <button
          onClick={() => {
            setSelectedId(null);
            setDetail(null);
          }}
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Servers
        </button>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-3xl font-semibold text-slate-900">{s.name}</h1>
              <StatusLabel status={s.status as HwStatus} size="md" />
              <ExampleLabel show={s.isExample} />
            </div>
            <p className="text-sm text-slate-600 mt-1">
              {s.location} · {s.isRunning ? 'Running' : 'Stopped'}
              {s.lastCheckedDual?.ethiopian ? ` · Last check ${s.lastCheckedDual.ethiopian}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {s.isRunning ? (
              <button
                onClick={() => setConfirmState({ type: 'stop', server: s })}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
              >
                <Square className="w-4 h-4" />
                Stop server
              </button>
            ) : (
              <button
                onClick={() => handleStart(s)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold"
              >
                <Play className="w-4 h-4" />
                Start server
              </button>
            )}
            <button
              onClick={() => setConfirmState({ type: 'delete', server: s })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-sm font-semibold text-red-700"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
          </div>
        </div>

        <ErrorNotice message={error} onDismiss={() => setError(null)} />
        <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { label: 'CPU', pct: s.cpuPct, used: `${s.usedVcpu} vCPU`, free: `${s.freeVcpu} vCPU free` },
            { label: 'RAM', pct: s.ramPct, used: `${s.usedRamGb} GB`, free: `${s.freeRamGb} GB free` },
            { label: 'Storage', pct: s.storagePct, used: formatStorage(s.usedStorageGb), free: `${formatStorage(s.freeStorageGb)} free` },
            {
              label: 'Network',
              pct: s.networkPct,
              used: formatBandwidth(s.usedBandwidthMbps),
              free: `${formatBandwidth(s.freeBandwidthMbps)} free`,
            },
          ].map((item) => {
            const st: HwStatus =
              item.pct === null ? 'no_data' : item.pct >= 90 ? 'problem' : item.pct >= 75 ? 'warning' : 'good';
            return (
              <div key={item.label} className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-700">{item.label}</span>
                  <StatusLabel status={st} />
                </div>
                <p className="text-2xl font-semibold text-slate-900 mt-3 tabular-nums">
                  {item.pct === null ? 'No data' : `${item.pct}%`}
                </p>
                <div className="mt-2.5">
                  <UsageBar pct={item.pct} status={st} />
                </div>
                <p className="text-xs text-slate-600 mt-3 tabular-nums">
                  {item.used} used · {item.free}
                </p>
              </div>
            );
          })}
        </div>

        {/* Simple charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {hasCharts ? (
            <>
              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-lg font-semibold text-slate-900 mb-4">CPU and RAM usage (%)</h2>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={history}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748B' }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#64748B' }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="cpuPct" name="CPU %" stroke="#2563EB" fill="#DBEAFE" strokeWidth={2} />
                      <Area type="monotone" dataKey="ramPct" name="RAM %" stroke="#0F172A" fill="#E2E8F0" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-lg font-semibold text-slate-900 mb-4">Storage and Network usage (%)</h2>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={history}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748B' }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#64748B' }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="storagePct" name="Storage %" stroke="#16A34A" fill="#DCFCE7" strokeWidth={2} />
                      <Area type="monotone" dataKey="networkPct" name="Network %" stroke="#D97706" fill="#FEF3C7" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          ) : (
            <div className="lg:col-span-2">
              <EmptyState
                title="No chart readings yet"
                description={
                  s.isRunning
                    ? 'Readings will appear here as this server reports CPU, RAM, storage, and network usage.'
                    : 'This server is currently stopped. Start the server to resume health checks and charts.'
                }
              />
            </div>
          )}
        </div>

        {/* Orders hosted on this server */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-lg font-semibold text-slate-900 mb-4">Customer orders on this server</h2>
          {detail.orders.length === 0 ? (
            <p className="text-sm text-slate-600">No active customer orders are using this server right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="pb-3 font-medium">Order</th>
                    <th className="pb-3 font-medium">Customer</th>
                    <th className="pb-3 font-medium">Package</th>
                    <th className="pb-3 font-medium">Step</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.orders.map((o: any) => (
                    <tr key={o.id}>
                      <td className="py-3 tabular-nums font-medium text-slate-900">{o.orderNumber}</td>
                      <td className="py-3 text-slate-700">{o.customerName}</td>
                      <td className="py-3 text-slate-700">{o.packageName}</td>
                      <td className="py-3 capitalize text-slate-700">{o.step}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <ConfirmModal
          open={Boolean(confirmState)}
          description={
            confirmState?.type === 'stop'
              ? `Stopping ${confirmState?.server.name} will pause monitoring and new orders cannot be placed on it until you start it again.`
              : `Deleting ${confirmState?.server.name} will permanently remove it from your server list. Servers with active orders cannot be deleted.`
          }
          confirmLabel={confirmState?.type === 'stop' ? 'Yes, stop server' : 'Yes, delete server'}
          tone={confirmState?.type === 'stop' ? 'warning' : 'danger'}
          busy={busy}
          onCancel={() => setConfirmState(null)}
          onConfirm={handleConfirm}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Servers</h1>
          <p className="text-sm text-slate-600 mt-1">Click any server to see its details and usage charts.</p>
        </div>
        <button
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add server
        </button>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

      {loading ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : servers.length === 0 ? (
        <EmptyState
          title="No servers added yet"
          description="Add your first server so you can check CPU, RAM, storage, and network space for customer orders."
          actionLabel="Add server"
          onAction={() => setShowAdd(true)}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Server</th>
                  <th className="px-5 py-3.5 font-semibold">Location</th>
                  <th className="px-5 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold text-right">CPU</th>
                  <th className="px-5 py-3.5 font-semibold text-right">RAM</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Storage</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Network</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {servers.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => loadDetail(s.id)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="px-5 py-4 font-semibold text-slate-900">
                      {s.name}
                      {s.isExample && <span className="text-xs font-normal text-slate-400 ml-2">Example</span>}
                    </td>
                    <td className="px-5 py-4 text-slate-600">{s.location}</td>
                    <td className="px-5 py-4">
                      <StatusLabel status={s.status as HwStatus} />
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums text-slate-800">
                      {s.cpuPct === null ? 'No data' : `${s.cpuPct}%`}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums text-slate-800">
                      {s.ramPct === null ? 'No data' : `${s.ramPct}%`}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums text-slate-800">
                      {s.storagePct === null ? 'No data' : `${s.storagePct}%`}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums text-slate-800">
                      {s.networkPct === null ? 'No data' : `${s.networkPct}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleAddServer}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold text-slate-900">Add a server</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <label className="sm:col-span-2 block">
                <span className="font-medium text-slate-700">Server name</span>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Mekelle Node-01"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#2563EB]"
                />
              </label>
              <label className="sm:col-span-2 block">
                <span className="font-medium text-slate-700">Location</span>
                <input
                  required
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#2563EB]"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Total CPU (vCPU)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.totalVcpu}
                  onChange={(e) => setForm({ ...form, totalVcpu: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Total RAM (GB)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.totalRamGb}
                  onChange={(e) => setForm({ ...form, totalRamGb: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Total Storage (GB)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.totalStorageGb}
                  onChange={(e) => setForm({ ...form, totalStorageGb: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Total Network (Mbps)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.totalBandwidthMbps}
                  onChange={(e) => setForm({ ...form, totalBandwidthMbps: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums"
                />
              </label>
            </div>
            <div className="pt-2 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save server'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
