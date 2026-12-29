import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import {
  EmptyState,
  ErrorNotice,
  ExampleLabel,
  OrderProgressSteps,
  StatusLabel,
  SuccessNotice,
  UsageBar,
  formatBandwidth,
  formatEtb,
  formatStorage,
  type HwStatus,
} from './shared';
import { Cpu, MemoryStick, HardDrive, Network, ArrowRight, Check } from 'lucide-react';

interface HwHomeProps {
  role: 'admin' | 'customer';
  onNavigate: (page: string) => void;
}

export const HwHome: React.FC<HwHomeProps> = ({ role, onNavigate }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/hw/dashboard');
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Could not load Home. Refresh the page and try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleResolve = async (alertId: string) => {
    setError(null);
    try {
      await apiFetch(`/hw/alerts/${alertId}/resolve`, { method: 'POST' });
      setNotice('Alert marked as done.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not update the alert. Try again.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-9 w-48 bg-slate-200 rounded-lg" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="h-56 bg-white border border-slate-200 rounded-xl" />
      </div>
    );
  }

  if (!data) {
    return <ErrorNotice message={error || 'No Home data is available yet. Refresh the page to try again.'} />;
  }

  // CUSTOMER HOME
  if (role === 'customer' || data.role === 'customer') {
    const r = data.resources || { vcpu: 0, ramGb: 0, storageGb: 0, bandwidthMbps: 0 };
    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Home</h1>
            <p className="text-sm text-slate-600 mt-1">
              Welcome, {data.customerName}. Here is what your account is using right now.
            </p>
          </div>
          <button
            onClick={() => onNavigate('buy_packages')}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            Buy a package
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <ErrorNotice message={error} onDismiss={() => setError(null)} />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { label: 'CPU', val: `${r.vcpu} vCPU`, note: 'Assigned to you', icon: Cpu },
            { label: 'RAM', val: `${r.ramGb} GB`, note: 'Memory ready to use', icon: MemoryStick },
            { label: 'Storage', val: formatStorage(r.storageGb), note: 'Disk space', icon: HardDrive },
            { label: 'Network', val: formatBandwidth(r.bandwidthMbps), note: 'Link speed', icon: Network },
          ].map((c) => {
            const Icon = c.icon;
            return (
              <div key={c.label} className="bg-white border border-slate-200 rounded-xl p-6">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-600">{c.label}</span>
                  <Icon className="w-5 h-5 text-slate-400" />
                </div>
                <p className="text-3xl font-semibold text-slate-900 mt-4 tabular-nums">{c.val}</p>
                <p className="text-xs text-slate-500 mt-2">{c.note}</p>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-lg font-semibold text-slate-900">Bills summary</h2>
            <p className="text-3xl font-semibold text-slate-900 mt-3 tabular-nums">
              {formatEtb(data.amountDueEtb)}
            </p>
            <div className="mt-2 flex items-center gap-2 text-sm text-slate-600">
              <span>Amount due ·</span>
              <StatusLabel
                status={(data.paymentStatus || 'no_data') as HwStatus}
                customWord={
                  data.paymentStatus === 'problem'
                    ? 'Overdue'
                    : data.paymentStatus === 'warning'
                      ? 'Payment due'
                      : data.paymentStatus === 'good'
                        ? 'Paid up'
                        : 'No bills yet'
                }
              />
            </div>
            <button
              onClick={() => onNavigate('bills')}
              className="mt-5 text-sm font-semibold text-slate-800 hover:text-slate-900 underline underline-offset-4"
            >
              Open bills
            </button>
          </div>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-900">Recent orders</h2>
              <button
                onClick={() => onNavigate('my_resources')}
                className="text-sm font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-4"
              >
                View all
              </button>
            </div>
            {(!data.recentOrders || data.recentOrders.length === 0) ? (
              <EmptyState
                title="No orders yet"
                description="Choose a Compute, Storage, Connectivity, or Bundle package to get started."
                actionLabel="Browse packages"
                onAction={() => onNavigate('buy_packages')}
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentOrders.map((o: any) => (
                  <div key={o.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {o.packageName}{' '}
                        {o.isExample && <span className="text-xs font-normal text-slate-500 ml-1">· Example</span>}
                      </p>
                      <div className="mt-1">
                        <OrderProgressSteps step={o.step} />
                      </div>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 tabular-nums shrink-0">{formatEtb(o.priceEtb)}/mo</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ADMIN HOME
  const cards = [
    { ...data.cards.cpu, icon: Cpu, usedText: `${data.cards.cpu.used} vCPU used`, freeText: `${data.cards.cpu.free} vCPU free` },
    { ...data.cards.ram, icon: MemoryStick, usedText: `${data.cards.ram.used} GB used`, freeText: `${data.cards.ram.free} GB free` },
    {
      ...data.cards.storage,
      icon: HardDrive,
      usedText: `${formatStorage(data.cards.storage.used)} used`,
      freeText: `${formatStorage(data.cards.storage.free)} free`,
    },
    {
      ...data.cards.network,
      icon: Network,
      usedText: `${formatBandwidth(data.cards.network.used)} used`,
      freeText: `${formatBandwidth(data.cards.network.free)} free`,
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Home</h1>
          <p className="text-sm text-slate-600 mt-1">
            {data.runningServerCount} of {data.serverCount} servers running · {data.summary?.activeOrders || 0} active orders ·{' '}
            {formatEtb(data.summary?.collectedEtb || 0)} collected
            {data.hasExampleData && <span className="ml-2 text-slate-500">· Example</span>}
          </p>
        </div>
        <button
          onClick={() => onNavigate('packages')}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          Manage packages
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

      {/* Four large resource cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-base font-semibold text-slate-800">{c.label}</span>
                <Icon className="w-5 h-5 text-slate-400" />
              </div>

              <div className="mt-5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-3xl font-semibold text-slate-900 tabular-nums">
                    {c.pct === null ? '—' : `${c.pct}%`}
                  </span>
                  <StatusLabel status={c.status as HwStatus} />
                </div>
                <div className="mt-3">
                  <UsageBar pct={c.pct} status={c.status as HwStatus} />
                </div>
                <div className="mt-4 space-y-1 text-sm tabular-nums">
                  <p className="text-slate-900 font-medium">{c.usedText}</p>
                  <p className="text-slate-500">{c.freeText}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Needs attention & Recent orders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-slate-900">Needs attention</h2>
            <button
              onClick={() => onNavigate('servers')}
              className="text-sm font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-4"
            >
              Open servers
            </button>
          </div>
          {(!data.alerts || data.alerts.length === 0) ? (
            <div className="py-8 text-center">
              <StatusLabel status="good" customWord="Good · Nothing needs attention" size="md" />
              <p className="text-sm text-slate-500 mt-2">All servers are healthy and within normal limits.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.alerts.map((a: any) => (
                <div key={a.id} className="py-4 first:pt-1 last:pb-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <StatusLabel status={a.severity as HwStatus} />
                    <ExampleLabel show={a.isExample} />
                  </div>
                  <p className="text-sm font-semibold text-slate-900">{a.title}</p>
                  <p className="text-sm text-slate-600 leading-relaxed">{a.description}</p>
                  <button
                    onClick={() => handleResolve(a.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-4"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Mark as done
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-slate-900">Recent orders</h2>
            <button
              onClick={() => onNavigate('orders')}
              className="text-sm font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-4"
            >
              View all orders
            </button>
          </div>
          {(!data.recentOrders || data.recentOrders.length === 0) ? (
            <EmptyState
              title="No orders yet"
              description="When customers choose a hardware package, their orders appear here so you can check space and approve them."
              actionLabel="Go to Packages"
              onAction={() => onNavigate('packages')}
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentOrders.map((o: any) => (
                <div key={o.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {o.customerName}
                      <span className="font-normal text-slate-500"> · {o.packageName}</span>
                      {o.isExample && <span className="text-xs font-normal text-slate-400"> · Example</span>}
                    </p>
                    <div className="mt-1">
                      <OrderProgressSteps step={o.step} />
                    </div>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <p className="text-sm font-semibold text-slate-900 tabular-nums">{formatEtb(o.priceEtb)}/mo</p>
                    <p className="text-xs text-slate-500 tabular-nums">{o.orderNumber}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
