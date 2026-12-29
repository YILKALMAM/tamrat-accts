import React, { useEffect, useState } from 'react';
import {
  advanceOrder,
  billOrder,
  listOrders,
  listPackages,
  releaseOrder,
  resizeOrder as resizeOrderTx,
  restartOrder,
  stopOrder,
} from '../../lib/firestoreStore';
import { parseUserFriendlyError } from '../../lib/firebase';
import {
  ConfirmModal,
  EmptyState,
  ErrorNotice,
  ExampleLabel,
  OrderProgressSteps,
  StatusLabel,
  SuccessNotice,
  formatBandwidth,
  formatEtb,
  formatStorage,
  type HwStatus,
} from './shared';
import { Plus, Receipt, Play, Square, Trash2, ArrowRightLeft } from 'lucide-react';

interface HwOrdersProps {
  uid: string;
  role: 'admin' | 'customer';
  onGoToPackages: () => void;
}

const NEXT_STEP_LABEL: Record<string, string> = {
  ordered: 'Check space',
  checked: 'Approve order',
  approved: 'Start set up',
  setup: 'Mark active',
};

export const HwOrders: React.FC<HwOrdersProps> = ({ uid, role, onGoToPackages }) => {
  const [orders, setOrders] = useState<any[]>([]);
  const [packages, setPackages] = useState<any[]>([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{ type: 'stop' | 'release'; order: any } | null>(null);
  const [resizeTarget, setResizeTarget] = useState<any | null>(null);
  const [resizePkgId, setResizePkgId] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordList, pkgList] = await Promise.all([listOrders(uid, role), listPackages(role)]);
      setOrders(ordList || []);
      setPackages(pkgList || []);
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not load orders. Refresh the page and try again.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [uid, role]);

  const handleAdvance = async (o: any) => {
    setBusyId(o.id);
    setError(null);
    setNotice(null);
    try {
      await advanceOrder(o.id, uid);
      setNotice(`Order ${o.orderNumber} moved forward.`);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not move this order forward.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRestart = async (o: any) => {
    setBusyId(o.id);
    setError(null);
    try {
      await restartOrder(o.id, uid);
      setNotice(`Order ${o.orderNumber} is active again.`);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not restart this order.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleBill = async (o: any) => {
    setBusyId(o.id);
    setError(null);
    try {
      const res = await billOrder(o);
      setNotice(`Created invoice ${res?.invoiceNumber} for ${formatEtb(res?.totalEtb)} (includes 15% VAT).`);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not create the bill.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirm = async () => {
    if (!confirmState) return;
    setBusyId(confirmState.order.id);
    setError(null);
    try {
      if (confirmState.type === 'stop') {
        await stopOrder(confirmState.order.id, uid);
        setNotice(`Order ${confirmState.order.orderNumber} was stopped. Its space is kept reserved until released.`);
      } else {
        await releaseOrder(confirmState.order.id, uid);
        setNotice(`Order ${confirmState.order.orderNumber} was released and its capacity was returned to the server.`);
      }
      setConfirmState(null);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not complete that action.'));
      setConfirmState(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleResizeSubmit = async () => {
    if (!resizeTarget || !resizePkgId) return;
    const nextPkg = packages.find((p) => p.id === resizePkgId);
    if (!nextPkg) return;
    setBusyId(resizeTarget.id);
    setError(null);
    try {
      await resizeOrderTx(resizeTarget.id, uid, nextPkg);
      setNotice(`Order ${resizeTarget.orderNumber} has been resized to ${nextPkg.name}.`);
      setResizeTarget(null);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not resize this order.'));
    } finally {
      setBusyId(null);
    }
  };

  const visible =
    filter === 'all'
      ? orders
      : filter === 'in_progress'
        ? orders.filter((o) => ['ordered', 'checked', 'approved', 'setup'].includes(o.step))
        : orders.filter((o) => o.step === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            {role === 'admin' ? 'Orders' : 'My Resources'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Every order moves through clear steps: Ordered &gt; Checked &gt; Approved &gt; Set up &gt; Active.
          </p>
        </div>
        <button
          onClick={onGoToPackages}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New order
        </button>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'all', label: 'All' },
          { key: 'in_progress', label: 'In progress' },
          { key: 'active', label: 'Active' },
          { key: 'stopped', label: 'Stopped' },
          { key: 'released', label: 'Released' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setFilter(t.key)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold ${
              filter === t.key ? 'bg-[#0F172A] text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-4 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-36 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          title="No orders to show here"
          description="Choose a hardware package to create an order and track its progress from Ordered to Active."
          actionLabel="Go to Packages"
          onAction={onGoToPackages}
        />
      ) : (
        <div className="space-y-4">
          {visible.map((o) => {
            const parts: string[] = [];
            if (o.vcpuAllocated > 0) parts.push(`${o.vcpuAllocated} vCPU`);
            if (o.ramGbAllocated > 0) parts.push(`${o.ramGbAllocated} GB RAM`);
            if (o.storageGbAllocated > 0) parts.push(formatStorage(o.storageGbAllocated));
            if (o.bandwidthMbpsAllocated > 0) parts.push(formatBandwidth(o.bandwidthMbpsAllocated));

            return (
              <div key={o.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5 text-sm">
                      <span className="font-semibold text-slate-900">{o.packageName}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-700">{o.customerName}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 tabular-nums">{o.orderNumber}</span>
                      <ExampleLabel show={o.isExample} />
                    </div>
                    <p className="text-xs text-slate-600 tabular-nums">
                      {parts.join(' · ')}
                      {o.serverName ? ` · Server: ${o.serverName}` : ' · Server not assigned yet'}
                    </p>
                    <div className="pt-1">
                      <OrderProgressSteps step={o.step} />
                    </div>
                    {o.capacityCheckNote && (
                      <p className="text-xs text-slate-500">{o.capacityCheckNote}</p>
                    )}
                    {o.rollbackNote && (
                      <p className="text-xs text-amber-800">{o.rollbackNote}</p>
                    )}
                  </div>

                  <div className="lg:text-right shrink-0 space-y-1">
                    <p className="text-xl font-semibold text-slate-900 tabular-nums">
                      {formatEtb(o.priceEtb)}
                      <span className="text-xs font-normal text-slate-500">/mo</span>
                    </p>
                    <StatusLabel
                      status={o.status as HwStatus}
                      customWord={
                        o.step === 'released'
                          ? 'Released'
                          : o.step === 'stopped'
                            ? 'Warning · Stopped'
                            : o.step === 'active'
                              ? 'Good · Active'
                              : 'Good · On track'
                      }
                    />
                  </div>
                </div>

                {role === 'admin' && o.step !== 'released' && (
                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
                    {NEXT_STEP_LABEL[o.step] && (
                      <button
                        disabled={busyId === o.id}
                        onClick={() => handleAdvance(o)}
                        className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
                      >
                        {NEXT_STEP_LABEL[o.step]}
                      </button>
                    )}
                    {o.step === 'stopped' && (
                      <button
                        disabled={busyId === o.id}
                        onClick={() => handleRestart(o)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Restart
                      </button>
                    )}
                    {(o.step === 'active' || o.step === 'stopped') && (
                      <button
                        disabled={busyId === o.id}
                        onClick={() => handleBill(o)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Create bill
                      </button>
                    )}
                    <button
                      disabled={busyId === o.id}
                      onClick={() => {
                        setResizeTarget(o);
                        setResizePkgId(o.packageId);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      Resize
                    </button>
                    {(o.step === 'active' || o.step === 'setup') && (
                      <button
                        disabled={busyId === o.id}
                        onClick={() => setConfirmState({ type: 'stop', order: o })}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-amber-200 bg-white hover:bg-amber-50 text-sm font-semibold text-amber-800"
                      >
                        <Square className="w-3.5 h-3.5" />
                        Stop
                      </button>
                    )}
                    <button
                      disabled={busyId === o.id}
                      onClick={() => setConfirmState({ type: 'release', order: o })}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-sm font-semibold text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Release
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Resize Modal */}
      {resizeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="text-xl font-semibold text-slate-900">Resize {resizeTarget.orderNumber}</h3>
            <p className="text-sm text-slate-600">
              Choose a new package. We will check that the server has enough free CPU, RAM, storage, and network before saving.
            </p>
            <select
              value={resizePkgId}
              onChange={(e) => setResizePkgId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 bg-white text-sm"
            >
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatEtb(p.priceEtb)}/mo
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-3 pt-2">
              <button onClick={() => setResizeTarget(null)} className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700">
                Cancel
              </button>
              <button
                onClick={handleResizeSubmit}
                disabled={busyId === resizeTarget.id}
                className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold"
              >
                Save new size
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmState)}
        description={
          confirmState?.type === 'stop'
            ? `Stopping ${confirmState?.order.orderNumber} will pause this customer's resource. Its space stays reserved so you can restart it later.`
            : `Releasing ${confirmState?.order.orderNumber} permanently ends this order and returns its CPU, RAM, storage, and network back to the server pool.`
        }
        confirmLabel={confirmState?.type === 'stop' ? 'Yes, stop order' : 'Yes, release order'}
        tone={confirmState?.type === 'stop' ? 'warning' : 'danger'}
        busy={Boolean(confirmState && busyId === confirmState.order.id)}
        onCancel={() => setConfirmState(null)}
        onConfirm={handleConfirm}
      />
    </div>
  );
};
