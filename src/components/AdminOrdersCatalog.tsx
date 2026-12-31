import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Package,
  RefreshCw,
  Save,
  Server,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import { apiFetch, apiFetchBlob } from '../lib/api';

type AdminTab = 'orders' | 'pricing' | 'pools' | 'handovers' | 'sizing' | 'payments' | 'activations';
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

interface NeedsSizingRule {
  cpu_cores_per_concurrent_user: number;
  ram_gb_per_concurrent_user: number;
  storage_growth_years: number;
  storage_buffer_pct: number;
  connectivity_mbps_per_concurrent_user: number;
  critical_downtime_buffer_pct: number;
  starter_multiplier: number;
  recommended_multiplier: number;
  growth_multiplier: number;
  video_connectivity_multiplier: number;
  ai_compute_multiplier: number;
  database_ram_multiplier: number;
  backup_storage_multiplier: number;
  is_sample_data: number;
  updated_by_email: string | null;
  updated_at: string;
}

interface AdminPaymentMethod {
  id: string;
  methodCode: string;
  displayName: string;
  methodType: 'mobile_wallet' | 'bank_transfer' | 'gateway';
  enabled: boolean;
  accountName: string;
  accountIdentifier: string;
  branchName: string;
  instructions: string;
  requiresProviderApi: boolean;
  updatedByEmail: string | null;
  updatedAt: string;
}

type PaymentQueueFilter = 'under_review' | 'late' | 'confirmed' | 'rejected' | 'all';

interface AdminPaymentSubmission {
  id: string;
  checkoutId: string;
  methodCode: string;
  transactionNumber: string;
  amountEtb: number;
  paymentReference: string;
  receivingAccountIdentifier: string;
  transferDate: string;
  status: string;
  overpaymentResolution: 'manual_refund' | 'manual_credit' | null;
  reviewNote: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  submittedAt: string;
  organizationName: string;
  contactEmail: string;
  checkoutNumber: string;
  invoiceNumber: string;
  invoiceTotalEtb: number;
  dueAt: string;
  receiptMimeType: string;
  receiptSizeBytes: number;
}

interface ActivationEligibleCheckout {
  id: string;
  checkout_number: string;
  customer_id: string;
  status: string;
  total_etb: number;
  updated_at: string;
  proforma_number: string;
  invoice_total_etb: number;
  organization_name: string;
  contact_email: string;
}

interface ProvisioningTaskRow {
  id: string;
  task_number: string;
  checkout_id: string;
  customer_id: string;
  status: string;
  created_at: string;
  checkout_number: string;
  total_etb: number;
  final_invoice_number: string;
  organization_name: string;
  contact_email: string;
}

type PaymentMethodDraft = Pick<
  AdminPaymentMethod,
  'enabled' | 'accountName' | 'accountIdentifier' | 'branchName' | 'instructions'
>;

const NEEDS_RULE_FIELDS: Array<{ key: keyof Omit<NeedsSizingRule, 'is_sample_data' | 'updated_by_email' | 'updated_at'>; label: string; step: string; min: number; max: number }> = [
  { key: 'cpu_cores_per_concurrent_user', label: 'vCPU per simultaneous user', step: '0.01', min: 0.01, max: 32 },
  { key: 'ram_gb_per_concurrent_user', label: 'RAM GB per simultaneous user', step: '0.05', min: 0.05, max: 256 },
  { key: 'storage_growth_years', label: 'Years of storage growth to plan for', step: '1', min: 1, max: 10 },
  { key: 'storage_buffer_pct', label: 'Storage safety buffer (%)', step: '1', min: 0, max: 500 },
  { key: 'connectivity_mbps_per_concurrent_user', label: 'Mbps per simultaneous user', step: '0.05', min: 0.05, max: 1000 },
  { key: 'critical_downtime_buffer_pct', label: 'High-criticality capacity buffer (%)', step: '1', min: 0, max: 500 },
  { key: 'starter_multiplier', label: 'Starter capacity multiplier', step: '0.1', min: 0.1, max: 10 },
  { key: 'recommended_multiplier', label: 'Recommended capacity multiplier', step: '0.1', min: 0.1, max: 10 },
  { key: 'growth_multiplier', label: 'Growth capacity multiplier', step: '0.1', min: 0.1, max: 10 },
  { key: 'video_connectivity_multiplier', label: 'Video connectivity multiplier', step: '0.1', min: 0.1, max: 10 },
  { key: 'ai_compute_multiplier', label: 'AI workload CPU multiplier', step: '0.1', min: 0.1, max: 10 },
  { key: 'database_ram_multiplier', label: 'Database RAM multiplier', step: '0.1', min: 0.1, max: 10 },
  { key: 'backup_storage_multiplier', label: 'File backup storage multiplier', step: '0.1', min: 0.1, max: 10 },
];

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
  const [sizingRules, setSizingRules] = useState<NeedsSizingRule | null>(null);
  const [sizingDraft, setSizingDraft] = useState<Record<string, string>>({});
  const [paymentMethods, setPaymentMethods] = useState<AdminPaymentMethod[]>([]);
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentMethodDraft>>({});
  const [paymentAccessDenied, setPaymentAccessDenied] = useState(false);
  const [paymentQueue, setPaymentQueue] = useState<AdminPaymentSubmission[]>([]);
  const [paymentQueueFilter, setPaymentQueueFilter] = useState<PaymentQueueFilter>('under_review');
  const [paymentQueueError, setPaymentQueueError] = useState<string | null>(null);
  const [paymentReviewNotes, setPaymentReviewNotes] = useState<Record<string, string>>({});
  const [overpaymentResolutions, setOverpaymentResolutions] = useState<Record<string, 'manual_refund' | 'manual_credit' | ''>>({});
  const [activationEligible, setActivationEligible] = useState<ActivationEligibleCheckout[]>([]);
  const [provisioningTasks, setProvisioningTasks] = useState<ProvisioningTaskRow[]>([]);
  const [activationError, setActivationError] = useState<string | null>(null);
  const [activationAccessDenied, setActivationAccessDenied] = useState(false);
  const [activationNotes, setActivationNotes] = useState<Record<string, string>>({});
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
      const [ordRes, catRes, hndRes, sizingRes, paymentRes] = await Promise.all([
        apiFetch<any>(`/admin/orders?status=${encodeURIComponent(targetFilter)}`),
        apiFetch<any>('/catalog'),
        apiFetch<any>('/admin/sales-handovers?status=open').catch(() => ({ handoffs: [] })),
        apiFetch<{ rules: NeedsSizingRule }>('/admin/customer-needs/sizing-rules'),
        apiFetch<{ methods: AdminPaymentMethod[] }>('/admin/payment-methods')
          .then((result) => ({ ...result, accessDenied: false }))
          .catch((err: any) => {
            if (err?.status === 403) return { methods: [], accessDenied: true };
            throw err;
          }),
      ]);

      setOrders(ordRes.orders || []);
      setCounts(ordRes.counts || { pending: 0, approved: 0, rejected: 0, expired: 0 });
      setHandovers(hndRes.handoffs || []);
      setSizingRules(sizingRes.rules);
      setSizingDraft(
        Object.fromEntries(NEEDS_RULE_FIELDS.map(({ key }) => [key, String(sizingRes.rules[key])]))
      );
      setPaymentMethods(paymentRes.methods);
      setPaymentAccessDenied(paymentRes.accessDenied);
      setPaymentDrafts(
        Object.fromEntries(
          paymentRes.methods.map((method) => [
            method.methodCode,
            {
              enabled: method.enabled,
              accountName: method.accountName,
              accountIdentifier: method.accountIdentifier,
              branchName: method.branchName,
              instructions: method.instructions,
            },
          ])
        )
      );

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

  useEffect(() => {
    if (tab !== 'payments' || paymentAccessDenied) return;
    let active = true;
    setPaymentQueueError(null);
    apiFetch<{ payments: AdminPaymentSubmission[] }>(
      `/admin/commerce/payments?status=${encodeURIComponent(paymentQueueFilter)}`
    )
      .then((result) => {
        if (active) setPaymentQueue(result.payments);
      })
      .catch((err: any) => {
        if (active) setPaymentQueueError(err?.message || 'Unable to load payment review queue.');
      });
    return () => {
      active = false;
    };
  }, [tab, paymentQueueFilter, paymentAccessDenied]);

  useEffect(() => {
    if (tab !== 'activations') return;
    let active = true;
    setActivationError(null);
    apiFetch<{ eligibleCheckouts: ActivationEligibleCheckout[]; tasks: ProvisioningTaskRow[] }>(
      '/admin/commerce/activation-queue'
    )
      .then((result) => {
        if (!active) return;
        setActivationAccessDenied(false);
        setActivationEligible(result.eligibleCheckouts);
        setProvisioningTasks(result.tasks);
      })
      .catch((err: any) => {
        if (active) {
          setActivationAccessDenied(err?.status === 403);
          setActivationError(err?.message || 'Unable to load activation queue.');
        }
      });
    return () => {
      active = false;
    };
  }, [tab]);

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

  const handleSaveSizingRules = async () => {
    setBanner(null);
    setBusyKey('needs_sizing_rules');
    try {
      const body = Object.fromEntries(
        NEEDS_RULE_FIELDS.map(({ key }) => [key, Number(sizingDraft[key])])
      );
      const result = await apiFetch<{ rules: NeedsSizingRule }>('/admin/customer-needs/sizing-rules', {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setSizingRules(result.rules);
      setSizingDraft(Object.fromEntries(NEEDS_RULE_FIELDS.map(({ key }) => [key, String(result.rules[key])])));
      setBanner({
        type: 'ok',
        text: result.rules.is_sample_data
          ? 'Sample sizing rules updated. They remain labeled SAMPLE until a Super Administrator confirms them.'
          : 'Confirmed sizing rules updated. The change is recorded in the audit log.',
      });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Unable to save customer sizing rules.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmSizingRules = async () => {
    if (!window.confirm('Confirm these sample sizing rules for customer recommendations?')) return;
    setBanner(null);
    setBusyKey('confirm_needs_sizing_rules');
    try {
      const result = await apiFetch<{ rules: NeedsSizingRule }>('/admin/customer-needs/sizing-rules/confirm', {
        method: 'POST',
      });
      setSizingRules(result.rules);
      setBanner({ type: 'ok', text: 'Customer sizing rules confirmed. The SAMPLE label has been removed.' });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Unable to confirm customer sizing rules.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePaymentMethod = async (method: AdminPaymentMethod) => {
    const draft = paymentDrafts[method.methodCode];
    if (!draft) return;
    setBanner(null);
    setBusyKey(`payment_${method.methodCode}`);
    try {
      const result = await apiFetch<{ method: AdminPaymentMethod }>(
        `/admin/payment-methods/${encodeURIComponent(method.methodCode)}`,
        { method: 'PATCH', body: JSON.stringify(draft) }
      );
      setPaymentMethods((current) =>
        current.map((item) => item.methodCode === method.methodCode ? result.method : item)
      );
      setPaymentDrafts((current) => ({
        ...current,
        [method.methodCode]: {
          enabled: result.method.enabled,
          accountName: result.method.accountName,
          accountIdentifier: result.method.accountIdentifier,
          branchName: result.method.branchName,
          instructions: result.method.instructions,
        },
      }));
      setBanner({
        type: 'ok',
        text: `${method.displayName} payment settings saved. Customer-visible account details are recorded in the audit log.`,
      });
      onChanged?.();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || `Unable to save ${method.displayName} settings.` });
    } finally {
      setBusyKey(null);
    }
  };

  const handleReviewPayment = async (payment: AdminPaymentSubmission, decision: 'confirm' | 'reject') => {
    const reviewNote = (paymentReviewNotes[payment.id] || '').trim();
    if (decision === 'reject' && !reviewNote) {
      setPaymentQueueError('Enter a reason before rejecting a receipt.');
      return;
    }
    setPaymentQueueError(null);
    setBusyKey(`review_payment_${payment.id}`);
    try {
      await apiFetch(`/admin/commerce/payments/${encodeURIComponent(payment.id)}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewNote,
          overpaymentResolution: overpaymentResolutions[payment.id] || undefined,
        }),
      });
      setPaymentReviewNotes((current) => ({ ...current, [payment.id]: '' }));
      setOverpaymentResolutions((current) => ({ ...current, [payment.id]: '' }));
      setBanner({
        type: 'ok',
        text: decision === 'confirm'
          ? 'Payment confirmed by finance. Checkout is eligible for the separate activation step only after capacity is rechecked.'
          : 'Receipt rejected with a finance reason. The customer has been notified.',
      });
      const result = await apiFetch<{ payments: AdminPaymentSubmission[] }>(
        `/admin/commerce/payments?status=${encodeURIComponent(paymentQueueFilter)}`
      );
      setPaymentQueue(result.payments);
      onChanged?.();
    } catch (err: any) {
      setPaymentQueueError(err?.message || 'Unable to review this payment submission.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadReceipt = async (payment: AdminPaymentSubmission) => {
    setPaymentQueueError(null);
    setBusyKey(`receipt_${payment.id}`);
    try {
      const blob = await apiFetchBlob(`/admin/commerce/payments/${encodeURIComponent(payment.id)}/receipt`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `payment-receipt-${payment.id}.${payment.receiptMimeType === 'application/pdf' ? 'pdf' : payment.receiptMimeType === 'image/jpeg' ? 'jpg' : 'png'}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setPaymentQueueError(err?.message || 'Unable to download the private receipt.');
    } finally {
      setBusyKey(null);
    }
  };

  const refreshActivationQueue = async () => {
    const result = await apiFetch<{ eligibleCheckouts: ActivationEligibleCheckout[]; tasks: ProvisioningTaskRow[] }>(
      '/admin/commerce/activation-queue'
    );
    setActivationEligible(result.eligibleCheckouts);
    setProvisioningTasks(result.tasks);
  };

  const handleReleaseCheckoutCapacity = async (checkout: ActivationEligibleCheckout) => {
    setActivationError(null);
    setBusyKey(`activate_${checkout.id}`);
    try {
      const result = await apiFetch<{ duplicate: boolean; provisioningTask: { taskNumber: string } }>(
        `/admin/commerce/checkouts/${encodeURIComponent(checkout.id)}/activate`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setBanner({
        type: 'ok',
        text: result.duplicate
          ? `Checkout ${checkout.checkout_number} already has an activation task.`
          : `Capacity released and activation task ${result.provisioningTask.taskNumber} created. Customer remains in Activating until staff complete the task.`,
      });
      await refreshActivationQueue();
      onChanged?.();
    } catch (err: any) {
      setActivationError(err?.message || 'Unable to release capacity or create an activation task.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleProvisioningTaskAction = async (task: ProvisioningTaskRow, action: 'start' | 'complete') => {
    const completionNote = (activationNotes[task.id] || '').trim();
    if (action === 'complete' && !completionNote) {
      setActivationError('Enter a staff completion note before completing the activation task.');
      return;
    }
    setActivationError(null);
    setBusyKey(`task_${task.id}`);
    try {
      await apiFetch(`/admin/commerce/activation-tasks/${encodeURIComponent(task.id)}/${action}`, {
        method: 'POST',
        body: JSON.stringify(action === 'complete' ? { completionNote } : {}),
      });
      if (action === 'complete') {
        setActivationNotes((current) => ({ ...current, [task.id]: '' }));
        setBanner({ type: 'ok', text: `Activation task ${task.task_number} completed and the customer was notified.` });
      }
      await refreshActivationQueue();
      onChanged?.();
    } catch (err: any) {
      setActivationError(err?.message || 'Unable to update the activation task.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Orders, Package Pricing &amp; Capacity Pools
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Review pending customer orders, manage ETB pricing rules (with 15% VAT), and set real datacenter capacity pool limits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#14122B] rounded-lg">
            {([
              { id: 'orders', label: `Order Approvals (${counts.pending})`, icon: ShoppingBag },
              { id: 'handovers', label: `Handovers (${handovers.length})`, icon: AlertTriangle },
              { id: 'pricing', label: 'Package Pricing', icon: Package },
              { id: 'pools', label: 'Capacity Pools', icon: Server },
              { id: 'sizing', label: 'Needs Sizing Rules', icon: AlertTriangle },
              { id: 'payments', label: 'Payment Methods', icon: CreditCard },
              { id: 'activations', label: 'Activation', icon: CheckCircle2 },
            ] as const).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === id
                    ? 'bg-white dark:bg-[#6355F6] text-[#0068B7] dark:text-white shadow-sm'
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046] whitespace-nowrap"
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
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#14122B] rounded-lg w-fit">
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
                    ? 'bg-white dark:bg-[#6355F6] text-[#0068B7] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 bg-slate-100 dark:bg-[#14122B] rounded animate-pulse" />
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
                            className="w-full px-3 py-2 text-xs border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-slate-50 dark:bg-[#14122B] text-slate-900 dark:text-slate-100"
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
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#14122B] text-slate-500 dark:text-slate-400">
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
                              className="w-full px-2 py-1 border border-[#E6E4F0] dark:border-[#363169] rounded bg-slate-50 dark:bg-[#14122B] font-mono tabular-nums text-xs"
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
                              className="w-full px-2 py-1 border border-[#E6E4F0] dark:border-[#363169] rounded bg-slate-50 dark:bg-[#14122B] font-mono tabular-nums text-xs"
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
                              className="w-full px-2 py-1 border border-[#E6E4F0] dark:border-[#363169] rounded bg-slate-50 dark:bg-[#14122B] font-mono tabular-nums text-xs"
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
                              className="w-full px-2 py-1 border border-[#E6E4F0] dark:border-[#363169] rounded bg-slate-50 dark:bg-[#14122B] font-mono tabular-nums text-xs"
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
                          className="w-28 px-2.5 py-1.5 text-right border border-[#E6E4F0] dark:border-[#363169] rounded bg-slate-50 dark:bg-[#14122B] font-mono tabular-nums"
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
                          className="w-16 px-2 py-1.5 text-right border border-[#E6E4F0] dark:border-[#363169] rounded bg-slate-50 dark:bg-[#14122B] font-mono tabular-nums"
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
                          className="w-4 h-4 accent-[#6355F6]"
                        />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSavePackage(pkg.productId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#6355F6] hover:bg-[#5143E0] text-white rounded-lg text-xs font-medium disabled:opacity-50"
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
                className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 space-y-4"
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

                <div className="h-2 w-full bg-slate-100 dark:bg-[#14122B] rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${utilizationPct >= 95 ? 'bg-red-600' : utilizationPct >= 80 ? 'bg-amber-500' : 'bg-[#6355F6]'}`}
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
                      className="w-full px-3 py-1.5 border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-slate-50 dark:bg-[#14122B] font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSavePool(pool)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#6355F6] hover:bg-[#5143E0] text-white rounded-lg text-xs font-medium disabled:opacity-50 whitespace-nowrap"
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

      {tab === 'sizing' && (
        <div className="space-y-4 rounded-xl border border-[#E6E4F0] bg-white p-5 dark:border-[#2C2854] dark:bg-[#1B1836]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Customer Needs Sizing Rules</h3>
              <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">
                These editable rules estimate required resource capacity from survey answers. Package prices and live availability still come from the approved catalog and capacity pools.
              </p>
            </div>
            {sizingRules?.is_sample_data ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">SAMPLE · unconfirmed</span>
            ) : (
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">Confirmed by {sizingRules?.updated_by_email || 'admin'}</span>
            )}
          </div>
          {sizingRules?.is_sample_data === 1 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              Recommendations clearly identify these as sample estimates. Saving edits does not confirm them. Only a Super Administrator can confirm the rules.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {NEEDS_RULE_FIELDS.map(({ key, label, step, min, max }) => (
              <label key={key} className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {label}
                <input
                  type="number"
                  min={min}
                  max={max}
                  step={step}
                  value={sizingDraft[key] ?? ''}
                  onChange={(event) => setSizingDraft((current) => ({ ...current, [key]: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#E6E4F0] bg-slate-50 px-3 py-2 font-mono tabular-nums text-slate-900 dark:border-[#363169] dark:bg-[#14122B] dark:text-white"
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-[#2C2854]">
            <button
              type="button"
              disabled={busyKey !== null || !sizingRules}
              onClick={handleSaveSizingRules}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6355F6] px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save sizing rules
            </button>
            {sizingRules?.is_sample_data === 1 && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={handleConfirmSizingRules}
                className="rounded-lg border border-amber-300 px-4 py-2 text-xs font-medium text-amber-800 disabled:opacity-50 dark:border-amber-800 dark:text-amber-200"
              >
                Confirm rules (Super Administrator)
              </button>
            )}
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            Receipt images and PDFs are untrusted evidence. Only finance staff can review them; an upload never marks an invoice paid. Confirmed payments still require a separate capacity recheck and activation.
          </div>
          {paymentAccessDenied ? (
            <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
              Payment settings and receipt review are limited to the Super Administrator, Chief Financial Officer, and Finance Officer roles.
            </p>
          ) : (
            <>
          <section className="overflow-hidden rounded-xl border border-[#E6E4F0] bg-white dark:border-[#2C2854] dark:bg-[#1B1836]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E4F0] p-4 dark:border-[#2C2854]">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Receipt review queue</h3>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Late payments cannot activate an expired checkout in this flow.</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {([
                  ['under_review', 'Under review'],
                  ['late', 'Late'],
                  ['confirmed', 'Confirmed'],
                  ['rejected', 'Rejected'],
                  ['all', 'All'],
                ] as Array<[PaymentQueueFilter, string]>).map(([status, label]) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setPaymentQueueFilter(status)}
                    className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
                      paymentQueueFilter === status
                        ? 'bg-[#6355F6] text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-[#14122B] dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {paymentQueueError && (
              <p role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
                {paymentQueueError}
              </p>
            )}
            {paymentQueue.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">No payment submissions in this queue.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#2C2854]">
                {paymentQueue.map((payment) => {
                  const isBusy = busyKey === `review_payment_${payment.id}` || busyKey === `receipt_${payment.id}`;
                  const canDecide = payment.status === 'under_review' || payment.status === 'late';
                  return (
                    <article key={payment.id} className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 text-xs">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {payment.organizationName} · {payment.contactEmail}
                          </p>
                          <p className="font-mono text-slate-600 dark:text-slate-300">
                            {payment.checkoutNumber} · Invoice {payment.invoiceNumber} · {payment.status.replace(/_/g, ' ')}
                          </p>
                          <p>
                            Submitted {payment.submittedAt} · {payment.methodCode} · transaction <strong className="font-mono">{payment.transactionNumber}</strong>
                          </p>
                          <p>
                            Transfer date {payment.transferDate} · claimed receiving account <strong className="font-mono">{payment.receivingAccountIdentifier}</strong>
                          </p>
                          <p className="break-all">
                            Payment reference <strong className="font-mono">{payment.paymentReference}</strong>
                          </p>
                          <p className="tabular-nums">
                            Submitted {formatEtb(payment.amountEtb)} · Invoice total {formatEtb(payment.invoiceTotalEtb)}
                            {payment.overpaymentResolution ? ` · resolution: ${payment.overpaymentResolution.replace(/_/g, ' ')}` : ''}
                          </p>
                          {payment.reviewNote && <p className="text-slate-500 dark:text-slate-400">Finance note: {payment.reviewNote}</p>}
                          {payment.status === 'late' && (
                            <p className="font-medium text-amber-700 dark:text-amber-300">
                              This payment arrived after its hold expired. Reject it with a reason and handle re-reservation or refund outside this flow.
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDownloadReceipt(payment)}
                          className="rounded-lg border border-[#E6E4F0] px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-50 dark:border-[#363169] dark:text-slate-200"
                        >
                          {busyKey === `receipt_${payment.id}` ? 'Loading receipt…' : `Download receipt (${Math.ceil(payment.receiptSizeBytes / 1024)} KB)`}
                        </button>
                      </div>
                      {canDecide && (
                        <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                          <div className="space-y-2">
                            <input
                              value={paymentReviewNotes[payment.id] || ''}
                              maxLength={1000}
                              onChange={(event) => setPaymentReviewNotes((current) => ({ ...current, [payment.id]: event.target.value }))}
                              placeholder={payment.status === 'late' ? 'Required: explain late-payment handling' : 'Finance note; required when rejecting or resolving an overpayment'}
                              aria-label={`Finance review note for transaction ${payment.transactionNumber}`}
                              className="w-full rounded-lg border border-[#E6E4F0] bg-slate-50 px-3 py-2 text-xs dark:border-[#363169] dark:bg-[#14122B]"
                            />
                            {payment.status === 'under_review' && (
                              <select
                                value={overpaymentResolutions[payment.id] || ''}
                                onChange={(event) => setOverpaymentResolutions((current) => ({
                                  ...current,
                                  [payment.id]: event.target.value as 'manual_refund' | 'manual_credit' | '',
                                }))}
                                aria-label={`Overpayment resolution for transaction ${payment.transactionNumber}`}
                                className="w-full rounded-lg border border-[#E6E4F0] bg-slate-50 px-3 py-2 text-xs dark:border-[#363169] dark:bg-[#14122B]"
                              >
                                <option value="">No overpayment resolution</option>
                                <option value="manual_refund">Finance-approved manual refund</option>
                                <option value="manual_credit">Finance-approved manual credit</option>
                              </select>
                            )}
                          </div>
                          {payment.status === 'under_review' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReviewPayment(payment, 'confirm')}
                              className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                            >
                              Confirm payment
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReviewPayment(payment, 'reject')}
                            className="rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                          >
                            Reject with reason
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          <div className="grid gap-4 lg:grid-cols-2">
            {paymentMethods.map((method) => {
              const draft = paymentDrafts[method.methodCode];
              if (!draft) return null;
              const isBusy = busyKey === `payment_${method.methodCode}`;
              return (
                <section
                  key={method.methodCode}
                  className="space-y-4 rounded-xl border border-[#E6E4F0] bg-white p-5 dark:border-[#2C2854] dark:bg-[#1B1836]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{method.displayName}</h3>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {method.methodType === 'mobile_wallet'
                          ? 'Mobile wallet · finance review'
                          : method.methodType === 'bank_transfer'
                            ? 'Bank transfer · finance review'
                            : 'Payment gateway'}
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={draft.enabled}
                        disabled={method.requiresProviderApi}
                        onChange={(event) =>
                          setPaymentDrafts((current) => ({
                            ...current,
                            [method.methodCode]: { ...current[method.methodCode], enabled: event.target.checked },
                          }))
                        }
                        aria-label={`Enable ${method.displayName}`}
                        className="h-4 w-4 accent-[#6355F6] disabled:opacity-50"
                      />
                      {draft.enabled ? 'Enabled' : 'Disabled'}
                    </label>
                  </div>

                  {method.requiresProviderApi && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                      This gateway stays disabled until an official provider API and merchant access are configured. No API is assumed or called.
                    </p>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Official account holder
                      <input
                        value={draft.accountName}
                        maxLength={160}
                        onChange={(event) =>
                          setPaymentDrafts((current) => ({
                            ...current,
                            [method.methodCode]: { ...current[method.methodCode], accountName: event.target.value },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#E6E4F0] bg-slate-50 px-3 py-2 text-slate-900 dark:border-[#363169] dark:bg-[#14122B] dark:text-white"
                      />
                    </label>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Account number or wallet ID
                      <input
                        value={draft.accountIdentifier}
                        maxLength={160}
                        onChange={(event) =>
                          setPaymentDrafts((current) => ({
                            ...current,
                            [method.methodCode]: { ...current[method.methodCode], accountIdentifier: event.target.value },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#E6E4F0] bg-slate-50 px-3 py-2 text-slate-900 dark:border-[#363169] dark:bg-[#14122B] dark:text-white"
                      />
                    </label>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Branch (optional)
                      <input
                        value={draft.branchName}
                        maxLength={120}
                        onChange={(event) =>
                          setPaymentDrafts((current) => ({
                            ...current,
                            [method.methodCode]: { ...current[method.methodCode], branchName: event.target.value },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#E6E4F0] bg-slate-50 px-3 py-2 text-slate-900 dark:border-[#363169] dark:bg-[#14122B] dark:text-white"
                      />
                    </label>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300 sm:col-span-2">
                      Customer instructions (optional)
                      <textarea
                        value={draft.instructions}
                        maxLength={1000}
                        rows={3}
                        onChange={(event) =>
                          setPaymentDrafts((current) => ({
                            ...current,
                            [method.methodCode]: { ...current[method.methodCode], instructions: event.target.value },
                          }))
                        }
                        className="mt-1 w-full resize-y rounded-lg border border-[#E6E4F0] bg-slate-50 px-3 py-2 text-slate-900 dark:border-[#363169] dark:bg-[#14122B] dark:text-white"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-[#2C2854]">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {method.updatedByEmail ? `Last updated by ${method.updatedByEmail}` : 'Not configured'}
                    </p>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSavePaymentMethod(method)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#6355F6] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save method
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
            </>
          )}
        </div>
      )}

      {tab === 'activations' && (
        activationAccessDenied ? (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
            Activation tasks are limited to finance staff and Infrastructure Administrators.
          </p>
        ) : (
          <div className="space-y-4">
            {activationError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
                {activationError}
              </p>
            )}
            <section className="overflow-hidden rounded-xl border border-[#E6E4F0] bg-white dark:border-[#2C2854] dark:bg-[#1B1836]">
              <div className="border-b border-[#E6E4F0] p-4 dark:border-[#2C2854]">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Paid checkouts ready for capacity release</h3>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Starting activation rechecks capacity, converts held units to committed capacity, and issues the paid ETB final invoice once.
                </p>
              </div>
              {activationEligible.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">No fully paid checkouts are waiting for capacity release.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#2C2854]">
                  {activationEligible.map((checkout) => (
                    <div key={checkout.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="space-y-1 text-xs">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {checkout.checkout_number} · {checkout.organization_name} ({checkout.contact_email})
                        </p>
                        <p>Proforma {checkout.proforma_number} · Paid: {formatEtb(checkout.invoice_total_etb)}</p>
                      </div>
                      <button
                        type="button"
                        disabled={busyKey === `activate_${checkout.id}`}
                        onClick={() => void handleReleaseCheckoutCapacity(checkout)}
                        className="rounded-lg bg-[#6355F6] px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                      >
                        {busyKey === `activate_${checkout.id}` ? 'Rechecking capacity…' : 'Recheck & queue activation'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="overflow-hidden rounded-xl border border-[#E6E4F0] bg-white dark:border-[#2C2854] dark:bg-[#1B1836]">
              <div className="border-b border-[#E6E4F0] p-4 dark:border-[#2C2854]">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Manual provisioning tasks</h3>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  The customer sees Activating until an authorized staff member records completion.
                </p>
              </div>
              {provisioningTasks.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">No open activation tasks.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#2C2854]">
                  {provisioningTasks.map((task) => (
                    <div key={task.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1 text-xs">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {task.task_number} · {task.checkout_number} · {task.organization_name} ({task.contact_email})
                        </p>
                        <p>Final invoice {task.final_invoice_number} · {formatEtb(task.total_etb)} · {task.status.replace(/_/g, ' ')}</p>
                      </div>
                      <div className="flex flex-col gap-2 sm:w-96 sm:flex-row">
                        {task.status === 'open' && (
                          <button
                            type="button"
                            disabled={busyKey === `task_${task.id}`}
                            onClick={() => void handleProvisioningTaskAction(task, 'start')}
                            className="rounded-lg border border-[#E6E4F0] px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-50 dark:border-[#363169] dark:text-slate-200"
                          >
                            Start task
                          </button>
                        )}
                        <input
                          value={activationNotes[task.id] || ''}
                          maxLength={1000}
                          onChange={(event) => setActivationNotes((current) => ({ ...current, [task.id]: event.target.value }))}
                          placeholder="Required completion note"
                          aria-label={`Completion note for ${task.task_number}`}
                          className="min-w-0 flex-1 rounded-lg border border-[#E6E4F0] bg-slate-50 px-3 py-2 text-xs dark:border-[#363169] dark:bg-[#14122B]"
                        />
                        <button
                          type="button"
                          disabled={busyKey === `task_${task.id}`}
                          onClick={() => void handleProvisioningTaskAction(task, 'complete')}
                          className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                        >
                          Complete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )
      )}

      {tab === 'handovers' && (
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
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
