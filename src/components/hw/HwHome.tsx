import React, { useEffect, useState } from 'react';
import {
  getBillingSummary,
  isExampleDataSeeded,
  listAlerts,
  listOrders,
  listServers,
  resolveAlert,
  seedExampleHardwareData,
  statusFromPct,
} from '../../lib/firestoreStore';
import { parseUserFriendlyError } from '../../lib/firebase';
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
  uid: string;
  role: 'admin' | 'customer';
  displayName: string;
  onNavigate: (page: string) => void;
}

function safePct(used: number, total: number): number | null {
  if (!total || total <= 0) return null;
  return Math.min(100, Math.round((used / total) * 100));
}

export const HwHome: React.FC<HwHomeProps> = ({ uid, role, displayName, onNavigate }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      if (role === 'customer') {
        const [orders, billing] = await Promise.all([
          listOrders(uid, 'customer'),
          getBillingSummary(uid, 'customer'),
        ]);
        const activeOrReserved = (orders || []).filter((o: any) => o.step !== 'released');
        const resources = activeOrReserved.reduce(
          (acc: any, o: any) => ({
            vcpu: acc.vcpu + Number(o.vcpuAllocated || 0),
            ramGb: acc.ramGb + Number(o.ramGbAllocated || 0),
            storageGb: acc.storageGb + Number(o.storageGbAllocated || 0),
            bandwidthMbps: acc.bandwidthMbps + Number(o.bandwidthMbpsAllocated || 0),
          }),
          { vcpu: 0, ramGb: 0, storageGb: 0, bandwidthMbps: 0 }
        );
        const due = billing?.summary?.totalDueEtb || 0;
        const overdue = billing?.summary?.overdueCount || 0;
        const invCount = billing?.summary?.totalInvoices || 0;
        const paymentStatus: HwStatus = overdue > 0 ? 'problem' : due > 0 ? 'warning' : invCount > 0 ? 'good' : 'no_data';
        setData({
          role: 'customer',
          customerName: displayName,
          resources,
          amountDueEtb: due,
          paymentStatus,
          recentOrders: (orders || []).slice(0, 5),
        });
        return;
      }

      const [servers, alerts, orders, billing, seeded] = await Promise.all([
        listServers(),
        listAlerts(),
        listOrders(uid, 'admin'),
        getBillingSummary(uid, 'admin'),
        isExampleDataSeeded(),
      ]);

      const srvList = servers || [];
      const running = srvList.filter((s: any) => Boolean(s.isRunning));
      const totals = running.reduce(
        (acc: any, s: any) => ({
          totalVcpu: acc.totalVcpu + Number(s.totalVcpu || 0),
          usedVcpu: acc.usedVcpu + Number(s.usedVcpu || 0),
          totalRam: acc.totalRam + Number(s.totalRamGb || 0),
          usedRam: acc.usedRam + Number(s.usedRamGb || 0),
          totalStorage: acc.totalStorage + Number(s.totalStorageGb || 0),
          usedStorage: acc.usedStorage + Number(s.usedStorageGb || 0),
          totalBw: acc.totalBw + Number(s.totalBandwidthMbps || 0),
          usedBw: acc.usedBw + Number(s.usedBandwidthMbps || 0),
        }),
        { totalVcpu: 0, usedVcpu: 0, totalRam: 0, usedRam: 0, totalStorage: 0, usedStorage: 0, totalBw: 0, usedBw: 0 }
      );

      const cpuPct = safePct(totals.usedVcpu, totals.totalVcpu);
      const ramPct = safePct(totals.usedRam, totals.totalRam);
      const storagePct = safePct(totals.usedStorage, totals.totalStorage);
      const networkPct = safePct(totals.usedBw, totals.totalBw);

      const ordList = orders || [];
      setData({
        role: 'admin',
        serverCount: srvList.length,
        runningServerCount: running.length,
        seeded,
        hasExampleData: srvList.some((s: any) => s.isExample) || (alerts || []).some((a: any) => a.isExample),
        summary: {
          activeOrders: ordList.filter((o: any) => o.step === 'active').length,
          collectedEtb: billing?.summary?.totalPaidEtb || 0,
        },
        cards: {
          cpu: { label: 'CPU', pct: cpuPct, used: totals.usedVcpu, free: Math.max(0, totals.totalVcpu - totals.usedVcpu), status: statusFromPct(cpuPct) },
          ram: { label: 'RAM', pct: ramPct, used: totals.usedRam, free: Math.max(0, totals.totalRam - totals.usedRam), status: statusFromPct(ramPct) },
          storage: { label: 'Storage', pct: storagePct, used: totals.usedStorage, free: Math.max(0, totals.totalStorage - totals.usedStorage), status: statusFromPct(storagePct) },
          network: { label: 'Network', pct: networkPct, used: totals.usedBw, free: Math.max(0, totals.totalBw - totals.usedBw), status: statusFromPct(networkPct) },
        },
        alerts: alerts || [],
        recentOrders: ordList.slice(0, 6),
      });
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not load Home. Refresh the page and try again.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [uid, role]);

  const handleResolve = async (alertId: string) => {
    setError(null);
    try {
      await resolveAlert(alertId);
      setNotice('Alert marked as done.');
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not update the alert. Try again.'));
    }
  };

  const handleLoadExample = async () => {
    setSeeding(true);
    setError(null);
    try {
      const res = await seedExampleHardwareData(uid);
      if (res && res.added > 0) {
        setNotice(`Added ${res.added} Ethiopian-standard demo record(s) (labelled Example) across servers, packages, orders, ETB invoices, payments, tickets, and help guides.`);
      } else {
        setNotice('All Ethiopian-standard demo records are already loaded.');
      }
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not load example data. Make sure you are signed in as an administrator.'));
    } finally {
      setSeeding(false);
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
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {data.serverCount > 0 && (
            <button
              onClick={handleLoadExample}
              disabled={seeding}
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold whitespace-nowrap disabled:opacity-50"
            >
              {seeding ? 'Loading...' : 'Add Ethiopian demo data'}
            </button>
          )}
          <button
            onClick={() => onNavigate('packages')}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap"
          >
            Manage packages
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

      {data.serverCount === 0 && (
        <EmptyState
          title="Your cloud database is ready"
          description="Load Ethiopian-standard demo data (labelled Example) across Bole, Kazanchis, Adama, Hawassa, Mekelle, and Bahir Dar data centers—complete with ETB packages, 15% VAT invoices, CBE/Telebirr payments, orders at every step, tickets, help guides, and charts."
          actionLabel={seeding ? 'Loading Ethiopian demo data...' : 'Load Ethiopian demo data'}
          onAction={handleLoadExample}
        />
      )}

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
