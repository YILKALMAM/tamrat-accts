import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  RefreshCw,
  Save,
  Server,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

type AdminTab = 'orders' | 'pricing' | 'pools' | 'handovers';
type OrderFilter = 'pending_approval' | 'approved' | 'rejected' | 'expired' | 'all';

interface ReservationRow {
  id: string;
  order_id: string;
  resource_type: 'cpu' | 'ram' | 'storage' | 'connectivity';
  quantity: number;
  status: string;
  expires_at: string;
  released_at: string | null;
  release_reason: string | null;
}

interface AdminOrderRow {
  id: string;
  order_number: string;
  customer_id: string;
  organization_name: string;
  contact_email: string;
  product_id: string;
  product_name: string;
  quantity: number;
  billing_cycle: 'monthly' | 'annual';
  months: number;
  unit_price_etb: number;
  subtotal_etb: number;
  vat_rate_pct: number;
  vat_amount_etb: number;
  total_etb: number;
  quote_total_at_creation_etb: number | null;
  price_recalculated: number;
  price_is_sample_data: number;
  status: 'pending_approval' | 'approved' | 'rejected' | 'cancelled' | 'expired';
  review_notes: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string | null;
  created_at: string;
  reservations: ReservationRow[];
}

interface CatalogPackage {
  productId: string;
  name: string;
  category: string;
  description: string;
  cpuCores: number;
  ramGb: number;
  storageTb: number;
  connectivityMbps: number;
  unitPriceEtb: number;
  vatRatePct: number;
  monthlyVatEtb: number;
  monthlyTotalEtb: number;
  isOrderable: boolean;
  isSampleData: boolean;
  maxOrderableUnits: number;
  updatedByEmail: string | null;
  updatedAt: string;
}

interface CapacityPool {
  id: string;
  resourceType: 'cpu' | 'ram' | 'storage' | 'connectivity';
  label: string;
  unit: string;
  totalCapacity: number;
  committedCapacity: number;
  reservedCapacity: number;
  availableCapacity: number;
  isSampleData: boolean;
  updatedByEmail: string | null;
  updatedAt: string;
}

interface PriceChangePrompt {
  orderId: string;
  orderNumber: string;
  orderTotalEtb: number;
  currentTotalEtb: number;
  currentSubtotalEtb: number;
  currentVatAmountEtb: number;
  notes: string;
}

function formatEtb(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `ETB ${safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatUnit(type: string): string {
  switch (type) {
    case 'cpu':
      return 'vCPU cores';
    case 'ram':
      return 'GB';
    case 'storage':
      return 'TB';
    case 'connectivity':
      return 'Mbps';
    default:
      return 'units';
  }
}

function statusTextClass(status: AdminOrderRow['status']): string {
  switch (status) {
    case 'approved':
      return 'text-emerald-700 dark:text-emerald-300';
    case 'rejected':
    case 'expired':
      return 'text-red-700 dark:text-red-300';
    case 'cancelled':
      return 'text-slate-500 dark:text-slate-400';
    default:
      return 'text-amber-700 dark:text-amber-300';
  }
}

function statusLabel(status: AdminOrderRow['status']): string {
  switch (status) {
    case 'pending_approval':
      return 'Pending approval';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'expired':
      return 'Expired';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

export const AdminOrdersCatalog: React.FC<{ onChanged?: () => void }> = ({ onChanged }) => {
  const [tab, setTab] = useState<AdminTab>('orders');
  const [filter, setFilter] = useState<OrderFilter>('pending_approval');

  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, expired: 0 });
  const [packages, setPackages] = useState<CatalogPackage[]>([]);
  const [pools, setPools] = useState<CapacityPool[]>([]);
  const [handovers, setHandovers] = useState<any[]>([]);
  const [sampleNote, setSampleNote] = useState<string | null>(null);

  const [notesByOrder, setNotesByOrder] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<
    Record<
      string,
      {
        unitPriceEtb: string;
        vatRatePct: string;
        cpuCores: string;
        ramGb: string;
        storageTb: string;
        connectivityMbps: string;
        isOrderable: boolean;
      }
    >
  >({});
  const [poolDrafts, setPoolDrafts] = useState<Record<string, string>>({});
  const [pricePrompt, setPricePrompt] = useState<PriceChangePrompt | null>(null);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAll = async (targetFilter: OrderFilter = filter) => {
    setLoading(true);
    try {
      const [ordRes, catRes, hndRes] = await Promise.all([
        apiFetch<any>(`/admin/orders?status=${encodeURIComponent(targetFilter)}`),
        apiFetch<any>('/catalog'),
        apiFetch<any>('/admin/sales-handovers?status=open').catch(() => ({ handoffs: [] })),
      ]);

      setOrders(ordRes.orders || []);
      setCounts(ordRes.counts || { pending: 0, approved: 0, rejected: 0, expired: 0 });
      setHandovers(hndRes.handoffs || []);

      const catPkgs: CatalogPackage[] = catRes.packages || [];
      const catPools: CapacityPool[] = catRes.capacityPools || [];
      setPackages(catPkgs);
      setPools(catPools);
      setSampleNote(
        catRes.dataLabels?.hasSamplePricing || catRes.dataLabels?.hasSampleCapacity
          ? catRes.dataLabels.note
          : null
      );

      const nextPriceDrafts: typeof priceDrafts = {};
      for (const p of catPkgs) {
        nextPriceDrafts[p.productId] = {
          unitPriceEtb: String(p.unitPriceEtb),
          vatRatePct: String(p.vatRatePct),
          cpuCores: String(p.cpuCores),
          ramGb: String(p.ramGb),
          storageTb: String(p.storageTb),
          connectivityMbps: String(p.connectivityMbps),
          isOrderable: p.isOrderable,
        };
      }
      setPriceDrafts(nextPriceDrafts);

      const nextPoolDrafts: Record<string, string> = {};
      for (const pool of catPools) {
        nextPoolDrafts[pool.resourceType] = String(pool.totalCapacity);
      }
      setPoolDrafts(nextPoolDrafts);
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Unable to load orders and catalog data.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll(filter);
  }, [filter]);

  const handleReviewOrder = async (
    order: AdminOrderRow,
    decision: 'approve' | 'reject',
    acceptRecalculatedPrice = false
  ) => {
    setBanner(null);
    setBusyKey(order.id);
    const notes = (notesByOrder[order.id] || '').trim();
    try {
      const res = await apiFetch<any>(`/admin/orders/${encodeURIComponent(order.id)}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, notes, acceptRecalculatedPrice }),
      });
      setPricePrompt(null);
      setNotesByOrder((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      setBanner({
        type: 'ok',
        text:
          decision === 'approve'
            ? `Order ${order.order_number} approved and activated (${res.invoiceNumber ? `invoice ${res.invoiceNumber} issued` : 'subscription active'}). Audit event logged.`
            : `Order ${order.order_number} rejected and reserved capacity released. Audit event logged.`,
      });
      await loadAll(filter);
      onChanged?.();
    } catch (err: any) {
      if (err?.status === 409 && err?.data?.code === 'PRICE_CHANGED') {
        setPricePrompt({
          orderId: order.id,
          orderNumber: order.order_number,
          orderTotalEtb: Number(err.data.orderTotalEtb ?? order.total_etb),
          currentTotalEtb: Number(err.data.currentTotalEtb ?? order.total_etb),
          currentSubtotalEtb: Number(err.data.currentSubtotalEtb ?? order.subtotal_etb),
          currentVatAmountEtb: Number(err.data.currentVatAmountEtb ?? order.vat_amount_etb),
          notes,
        });
      } else {
        setBanner({ type: 'err', text: err?.message || 'Unable to process order review decision.' });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePackage = async (productId: string) => {
    const draft = priceDrafts[productId];
    if (!draft) return;
    setBanner(null);
    setBusyKey(`pkg_${productId}`);
    try {
      await apiFetch(`/admin/catalog/packages/${encodeURIComponent(productId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          unitPriceEtb: Number(draft.unitPriceEtb),
          vatRatePct: Number(draft.vatRatePct),
          cpuCores: Number(draft.cpuCores),
          ramGb: Number(draft.ramGb),
          storageTb: Number(draft.storageTb),
          connectivityMbps: Number(draft.connectivityMbps),
          isOrderable: draft.isOrderable,
        }),
      });
      setBanner({
        type: 'ok',
        text: 'Package pricing saved. Sample label cleared and change recorded in the audit log.',
      });
      await loadAll(filter);
      onChanged?.();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Could not update package pricing.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePool = async (pool: CapacityPool) => {
    const raw = poolDrafts[pool.resourceType];
    if (raw === undefined) return;
    setBanner(null);
    setBusyKey(`pool_${pool.resourceType}`);
    try {
      await apiFetch(`/admin/catalog/pools/${encodeURIComponent(pool.resourceType)}`, {
        method: 'PATCH',
        body: JSON.stringify({ totalCapacity: Number(raw) }),
      });
      setBanner({
        type: 'ok',
        text: `${pool.label} updated to ${Number(raw).toLocaleString()} ${pool.unit}. Sample label cleared and change recorded in the audit log.`,
      });
      await loadAll(filter);
      onChanged?.();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Could not update capacity pool total.' });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Orders, Package Pricing &amp; Capacity Pools
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Review pending customer orders, manage ETB pricing rules (with 15% VAT), and set real datacenter capacity pool limits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#071836] rounded-lg">
            {([
              { id: 'orders', label: `Order Approvals (${counts.pending})`, icon: ShoppingBag },
              { id: 'handovers', label: `Handovers (${handovers.length})`, icon: AlertTriangle },
              { id: 'pricing', label: 'Package Pricing', icon: Package },
              { id: 'pools', label: 'Capacity Pools', icon: Server },
            ] as const).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === id
                    ? 'bg-white dark:bg-[#2563EB] text-[#0068B7] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => loadAll(filter)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263] whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {sampleNote && (
        <div className="bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 rounded-xl px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            <strong>Sample data notice:</strong> {sampleNote} Saving a package price or pool total replaces the sample marker with your confirmed value.
          </span>
        </div>
      )}

      {banner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-4 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline whitespace-nowrap shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {pricePrompt && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-xl p-4 space-y-3 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-950 dark:text-amber-100">
                Price changed for order {pricePrompt.orderNumber}
              </p>
              <p className="mt-1 text-amber-900 dark:text-amber-200 tabular-nums">
                Order total at submission: <strong>{formatEtb(pricePrompt.orderTotalEtb)}</strong> · Current server total:{' '}
                <strong>{formatEtb(pricePrompt.currentTotalEtb)}</strong> (subtotal {formatEtb(pricePrompt.currentSubtotalEtb)} + VAT{' '}
                {formatEtb(pricePrompt.currentVatAmountEtb)}).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <button
              type="button"
              disabled={busyKey === pricePrompt.orderId}
              onClick={() => {
                const target = orders.find((o) => o.id === pricePrompt.orderId);
                if (target) handleReviewOrder(target, 'approve', true);
              }}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-medium disabled:opacity-50"
            >
              Confirm Approval at New Price
            </button>
            <button
              type="button"
              onClick={() => setPricePrompt(null)}
              className="px-3 py-1.5 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 rounded-lg font-medium hover:bg-amber-100/60 dark:hover:bg-amber-900/30"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {tab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#071836] rounded-lg w-fit">
            {([
              { id: 'pending_approval', label: `Pending (${counts.pending})` },
              { id: 'approved', label: `Approved (${counts.approved})` },
              { id: 'rejected', label: `Rejected (${counts.rejected})` },
              { id: 'expired', label: `Expired (${counts.expired})` },
              { id: 'all', label: 'All' },
            ] as Array<{ id: OrderFilter; label: string }>).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === item.id
                    ? 'bg-white dark:bg-[#2563EB] text-[#0068B7] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 bg-slate-100 dark:bg-[#071836] rounded animate-pulse" />
                ))}
              </div>
            ) : orders.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <ShoppingBag className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-900 dark:text-white">No orders in this queue</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Customer orders requiring admin approval will appear here with active capacity reservations.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-[#183B73]">
                {orders.map((order) => {
                  const isPending = order.status === 'pending_approval';
                  const isBusy = busyKey === order.id;
                  const activeRes = (order.reservations || []).filter((r) => r.status === 'active');
                  const firstExpiry = activeRes[0]?.expires_at || order.reservations?.[0]?.expires_at || null;
                  return (
                    <div key={order.id} className="p-5 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                      <div className="min-w-0 space-y-1.5 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                            {order.order_number}
                          </span>
                          <span className={`text-xs font-medium ${statusTextClass(order.status)}`}>
                            · {statusLabel(order.status)}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            · {order.organization_name} ({order.contact_email})
                          </span>
                        </div>

                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          {order.product_name} × {order.quantity}{' '}
                          <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                            ({order.billing_cycle}, {order.months} {order.months === 1 ? 'month' : 'months'})
                          </span>
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          <span>Subtotal: {formatEtb(order.subtotal_etb)}</span>
                          <span>VAT ({order.vat_rate_pct}%): {formatEtb(order.vat_amount_etb)}</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            Total: {formatEtb(order.total_etb)}
                          </span>
                          {order.price_is_sample_data === 1 && (
                            <span className="font-sans text-amber-700 dark:text-amber-300 font-medium">
                              Sample price
                            </span>
                          )}
                        </div>

                        {order.price_recalculated === 1 && (
                          <p className="text-xs text-amber-700 dark:text-amber-300">
                            Price recalculated at server rate
                            {order.quote_total_at_creation_etb !== null
                              ? ` (quote total was ${formatEtb(order.quote_total_at_creation_etb)})`
                              : ''}.
                          </p>
                        )}

                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          Reserved:{' '}
                          {order.reservations && order.reservations.length > 0
                            ? order.reservations
                                .map((r) => `${r.quantity} ${formatUnit(r.resource_type)} (${r.status})`)
                                .join(', ')
                            : 'none'}
                          {firstExpiry && ` · Reservation expires ${firstExpiry}`}
                        </p>

                        {order.reviewed_by_email && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Reviewed by {order.reviewed_by_email} on {order.reviewed_at}
                            {order.review_notes ? ` · Note: ${order.review_notes}` : ''}
                          </p>
                        )}
                      </div>

                      {isPending && (
                        <div className="flex flex-col sm:flex-row lg:flex-col gap-2 lg:w-72 shrink-0">
                          <input
                            type="text"
                            value={notesByOrder[order.id] || ''}
                            onChange={(e) =>
                              setNotesByOrder((prev) => ({ ...prev, [order.id]: e.target.value }))
                            }
                            placeholder="Optional decision note for audit log..."
                            aria-label={`Review note for order ${order.order_number}`}
                            className="w-full px-3 py-2 text-xs border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-slate-50 dark:bg-[#071836] text-slate-900 dark:text-slate-100"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleReviewOrder(order, 'approve')}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg disabled:opacity-50 whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleReviewOrder(order, 'reject')}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg disabled:opacity-50 whitespace-nowrap"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'pricing' && (
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D4D8E0] dark:border-[#1B417D] bg-slate-50 dark:bg-[#071836] text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Package</th>
                  <th className="py-3 px-3 font-medium">Specs (CPU / RAM / Storage / Conn.)</th>
                  <th className="py-3 px-3 font-medium text-right">Monthly Price (ETB)</th>
                  <th className="py-3 px-3 font-medium text-right">VAT (%)</th>
                  <th className="py-3 px-3 font-medium text-right">Total Incl. VAT</th>
                  <th className="py-3 px-3 font-medium text-center">Orderable</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                {packages.map((pkg) => {
                  const d = priceDrafts[pkg.productId];
                  if (!d) return null;
                  const unitNum = Number(d.unitPriceEtb) || 0;
                  const vatNum = Number(d.vatRatePct) || 0;
                  const previewTotal = unitNum * (1 + vatNum / 100);
                  const isBusy = busyKey === `pkg_${pkg.productId}`;
                  return (
                    <tr key={pkg.productId} className="align-top">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">{pkg.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {pkg.isSampleData ? (
                            <span className="text-amber-700 dark:text-amber-300 font-medium">Sample price</span>
                          ) : (
                            <span>Confirmed by {pkg.updatedByEmail || 'admin'}</span>
                          )}
                          {' · '}
                          <span className="font-mono tabular-nums">{pkg.maxOrderableUnits} avail.</span>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="grid grid-cols-4 gap-1.5 min-w-[230px]">
                          <label className="block">
                            <span className="text-[10px] text-slate-400">vCPU</span>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={d.cpuCores}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({
                                  ...prev,
                                  [pkg.productId]: { ...prev[pkg.productId], cpuCores: e.target.value },
                                }))
                              }
                              className="w-full px-2 py-1 border border-[#D4D8E0] dark:border-[#204D94] rounded bg-slate-50 dark:bg-[#071836] font-mono tabular-nums text-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-400">RAM GB</span>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={d.ramGb}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({
                                  ...prev,
                                  [pkg.productId]: { ...prev[pkg.productId], ramGb: e.target.value },
                                }))
                              }
                              className="w-full px-2 py-1 border border-[#D4D8E0] dark:border-[#204D94] rounded bg-slate-50 dark:bg-[#071836] font-mono tabular-nums text-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-400">TB</span>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={d.storageTb}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({
                                  ...prev,
                                  [pkg.productId]: { ...prev[pkg.productId], storageTb: e.target.value },
                                }))
                              }
                              className="w-full px-2 py-1 border border-[#D4D8E0] dark:border-[#204D94] rounded bg-slate-50 dark:bg-[#071836] font-mono tabular-nums text-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-400">Mbps</span>
                            <input
                              type="number"
                              min="0"
                              step="10"
                              value={d.connectivityMbps}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({
                                  ...prev,
                                  [pkg.productId]: { ...prev[pkg.productId], connectivityMbps: e.target.value },
                                }))
                              }
                              className="w-full px-2 py-1 border border-[#D4D8E0] dark:border-[#204D94] rounded bg-slate-50 dark:bg-[#071836] font-mono tabular-nums text-xs"
                            />
                          </label>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={d.unitPriceEtb}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [pkg.productId]: { ...prev[pkg.productId], unitPriceEtb: e.target.value },
                            }))
                          }
                          aria-label={`Unit price ETB for ${pkg.name}`}
                          className="w-28 px-2.5 py-1.5 text-right border border-[#D4D8E0] dark:border-[#204D94] rounded bg-slate-50 dark:bg-[#071836] font-mono tabular-nums"
                        />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={d.vatRatePct}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [pkg.productId]: { ...prev[pkg.productId], vatRatePct: e.target.value },
                            }))
                          }
                          aria-label={`VAT percent for ${pkg.name}`}
                          className="w-16 px-2 py-1.5 text-right border border-[#D4D8E0] dark:border-[#204D94] rounded bg-slate-50 dark:bg-[#071836] font-mono tabular-nums"
                        />
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {formatEtb(previewTotal)}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={d.isOrderable}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [pkg.productId]: { ...prev[pkg.productId], isOrderable: e.target.checked },
                            }))
                          }
                          aria-label={`${pkg.name} orderable`}
                          className="w-4 h-4 accent-[#2563EB]"
                        />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSavePackage(pkg.productId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg text-xs font-medium disabled:opacity-50"
                        >
                          <Save className="w-3.5 h-3.5" />
                          Save
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'pools' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pools.map((pool) => {
            const draft = poolDrafts[pool.resourceType] ?? String(pool.totalCapacity);
            const isBusy = busyKey === `pool_${pool.resourceType}`;
            const committedPlusReserved = pool.committedCapacity + pool.reservedCapacity;
            const utilizationPct =
              pool.totalCapacity > 0 ? Math.min(100, (committedPlusReserved / pool.totalCapacity) * 100) : 0;

            return (
              <div
                key={pool.id}
                className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{pool.label}</h4>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {pool.isSampleData ? (
                        <span className="text-amber-700 dark:text-amber-300 font-medium">Sample total</span>
                      ) : (
                        <span>Confirmed by {pool.updatedByEmail || 'admin'}</span>
                      )}{' '}
                      · Unit: {pool.unit}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-white">
                    {pool.availableCapacity.toLocaleString()} {pool.unit} free
                  </span>
                </div>

                <div className="h-2 w-full bg-slate-100 dark:bg-[#071836] rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${utilizationPct >= 95 ? 'bg-red-600' : utilizationPct >= 80 ? 'bg-amber-500' : 'bg-[#2563EB]'}`}
                    style={{ width: `${utilizationPct}%` }}
                  />
                </div>

                <dl className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-[#183B73]">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Committed</dt>
                    <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {pool.committedCapacity.toLocaleString()}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Reserved</dt>
                    <dd className="mt-0.5 font-mono tabular-nums font-medium text-amber-700 dark:text-amber-300">
                      {pool.reservedCapacity.toLocaleString()}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Available</dt>
                    <dd className="mt-0.5 font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-300">
                      {pool.availableCapacity.toLocaleString()}
                    </dd>
                  </div>
                </dl>

                <div className="flex items-end gap-2 pt-2 border-t border-slate-100 dark:border-[#183B73]">
                  <label className="flex-1 text-xs">
                    <span className="block text-slate-500 dark:text-slate-400 mb-1">
                      Total pool capacity ({pool.unit})
                    </span>
                    <input
                      type="number"
                      min={committedPlusReserved}
                      step="any"
                      value={draft}
                      onChange={(e) =>
                        setPoolDrafts((prev) => ({ ...prev, [pool.resourceType]: e.target.value }))
                      }
                      className="w-full px-3 py-1.5 border border-[#D4D8E0] dark:border-[#204D94] rounded-lg bg-slate-50 dark:bg-[#071836] font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSavePool(pool)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Total
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'handovers' && (
        <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden">
          {handovers.length === 0 ? (
            <p className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No open Sales Agent handovers right now. Discount, complaint, unclear, and escalated requests appear here.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#183B73]">
              {handovers.map((h) => (
                <div key={h.id} className="p-5 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">{h.id}</span>
                      <span className="text-amber-700 dark:text-amber-300 font-medium">
                        {String(h.reason).replace(/_/g, ' ')}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        · {h.organization_name} ({h.contact_email}) · {h.language}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">{h.created_at}</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200">{h.summary}</p>
                  <p className="text-slate-500 dark:text-slate-400 italic">“{h.customer_message}”</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
