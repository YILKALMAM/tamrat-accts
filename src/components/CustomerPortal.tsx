import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Cpu,
  CreditCard,
  FileText,
  HardDrive,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  MemoryStick,
  MessageSquare,
  Network,
  Send,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import { apiFetch, formatCurrencyExact } from '../lib/api';
import { InvoiceReceiptModal, InvoiceReceiptPayload } from './InvoiceReceiptModal';

type PortalTab = 'overview' | 'catalog' | 'sales' | 'billing' | 'security' | 'support';
type ResourceType = 'cpu' | 'ram' | 'storage' | 'connectivity';

interface ResourceForecast {
  status: 'projected' | 'insufficient_history' | 'stable_or_declining' | 'exhausted' | 'no_active_quota';
  historyDays: number;
  minimumHistoryDays: number;
  dailyGrowthPct: number | null;
  daysUntilFull: number | null;
  estimatedRunOutDate: string | null;
  message: string;
}

interface ResourceCardData {
  resourceType: ResourceType;
  label: string;
  unit: string;
  purchased: number;
  expiredPurchased: number;
  allocated: number;
  used: number;
  remaining: number;
  overage: number;
  utilizationPct: number;
  expiryDate: string | null;
  isExpired: boolean;
  expiredSubscriptionCount: number;
  activeSubscriptionCount: number;
  alertLevel: 'none' | 'zero_usage' | 'healthy' | 'warning' | 'critical' | 'over_quota' | 'expired';
  alertMessage: string | null;
  forecast: ResourceForecast;
  history: Array<{ date: string; used: number; capacity: number; utilizationPct: number }>;
  lastUpdatedDate: string | null;
}

interface ResourceDashboardResponse {
  customer: {
    id: string;
    organizationName: string;
    currency: string;
    taxRatePct: number;
    status: string;
    accountVerificationStatus: string;
  };
  asOfDate: string;
  windowDays: number;
  dataSource: {
    mode: 'sample_data';
    label: string;
    sourceTable: string;
    isLive: false;
    note: string;
  };
  resources: ResourceCardData[];
  alerts: Array<{
    resourceType: ResourceType;
    level: 'warning' | 'critical' | 'over_quota' | 'expired';
    title: string;
    message: string;
  }>;
  subscriptions: Array<{
    id: string;
    productId: string;
    productName: string;
    category: string;
    status: string;
    billingCycle: string;
    monthlyPriceEtb: number;
    startedAt: string;
    renewsAt: string;
    isExpired: boolean;
    quantityMultiplier: number;
    resourcesSummary: string;
  }>;
  expiredSubscriptions: Array<{ id: string; productName: string; renewsAt: string }>;
  summary: {
    activeSubscriptions: number;
    expiredSubscriptions: number;
    warningAlerts: number;
    criticalAlerts: number;
    overQuotaCount: number;
    hasUsageData: boolean;
  };
}

interface CatalogPackageItem {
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
}

interface CatalogResponse {
  currency: string;
  vatRatePct: number;
  quoteTtlHours: number;
  reservationTtlMinutes: number;
  packages: CatalogPackageItem[];
  capacityPools: Array<{
    resourceType: ResourceType;
    label: string;
    unit: string;
    availableCapacity: number;
    isSampleData: boolean;
  }>;
  dataLabels: {
    hasSamplePricing: boolean;
    hasSampleCapacity: boolean;
    note: string;
  };
}

interface CommerceOverviewResponse {
  quotes: Array<{
    id: string;
    quote_number: string;
    product_id: string;
    product_name: string;
    quantity: number;
    billing_cycle: 'monthly' | 'annual';
    months: number;
    subtotal_etb: number;
    vat_rate_pct: number;
    vat_amount_etb: number;
    total_etb: number;
    price_is_sample_data: number;
    status: string;
    expires_at: string;
  }>;
  orders: Array<{
    id: string;
    order_number: string;
    product_name: string;
    quantity: number;
    billing_cycle: 'monthly' | 'annual';
    months: number;
    subtotal_etb: number;
    vat_rate_pct: number;
    vat_amount_etb: number;
    total_etb: number;
    quote_total_at_creation_etb: number | null;
    price_recalculated: number;
    price_is_sample_data: number;
    status: string;
    payment_provider: string | null;
    payment_status: string | null;
    receipt_review_status: string | null;
    payment_amount_etb: number | null;
    payment_reference: string | null;
    receipt_number: string | null;
    paid_at: string | null;
    review_notes: string | null;
    reservations: Array<{
      id: string;
      resource_type: ResourceType;
      quantity: number;
      status: string;
      expires_at: string;
    }>;
  }>;
}

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function formatPackageSpecs(pkg: CatalogPackageItem): string {
  const parts: string[] = [];
  if (pkg.cpuCores > 0) parts.push(`${pkg.cpuCores} vCPU cores`);
  if (pkg.ramGb > 0) parts.push(`${pkg.ramGb} GB RAM`);
  if (pkg.storageTb > 0) parts.push(`${pkg.storageTb} TB storage`);
  if (pkg.connectivityMbps > 0) parts.push(`${pkg.connectivityMbps} Mbps connectivity`);
  return parts.join(' · ') || 'Infrastructure package';
}

function formatResourceUnit(type: ResourceType): string {
  if (type === 'cpu') return 'vCPU cores';
  if (type === 'ram') return 'GB';
  if (type === 'storage') return 'TB';
  return 'Mbps';
}

interface CustomerPortalProps {
  customerId?: string | null;
  isInternalPreview?: boolean;
  availableCustomers?: Array<{ id: string; organization_name: string }>;
  onChangePreviewCustomer?: (id: string) => void;
  initialTab?: PortalTab;
}

function formatNumber(n: number, maxDecimals = 2): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString(undefined, { maximumFractionDigits: maxDecimals });
}

function getAlertText(level: ResourceCardData['alertLevel']): { label: string; colorClass: string; barClass: string } {
  switch (level) {
    case 'over_quota':
      return {
        label: 'Over quota',
        colorClass: 'text-red-700 dark:text-red-300',
        barClass: 'bg-red-600',
      };
    case 'critical':
      return {
        label: 'Critical (>=95%)',
        colorClass: 'text-red-700 dark:text-red-300',
        barClass: 'bg-red-600',
      };
    case 'warning':
      return {
        label: 'Warning (>=80%)',
        colorClass: 'text-amber-700 dark:text-amber-300',
        barClass: 'bg-amber-500',
      };
    case 'expired':
      return {
        label: 'Expired subscription',
        colorClass: 'text-red-700 dark:text-red-300',
        barClass: 'bg-slate-400',
      };
    case 'zero_usage':
      return {
        label: 'No usage recorded',
        colorClass: 'text-slate-600 dark:text-slate-300',
        barClass: 'bg-slate-300 dark:bg-slate-600',
      };
    case 'healthy':
      return {
        label: 'Within quota',
        colorClass: 'text-emerald-700 dark:text-emerald-300',
        barClass: 'bg-[#6355F6]',
      };
    default:
      return {
        label: 'Not provisioned',
        colorClass: 'text-slate-500 dark:text-slate-400',
        barClass: 'bg-slate-300 dark:bg-slate-600',
      };
  }
}

const RESOURCE_ICON: Record<ResourceType, React.FC<{ className?: string }>> = {
  cpu: Cpu,
  ram: MemoryStick,
  storage: HardDrive,
  connectivity: Network,
};

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  customerId,
  isInternalPreview,
  availableCustomers,
  onChangePreviewCustomer,
  initialTab = 'overview',
}) => {
  const [tab, setTab] = useState<PortalTab>(initialTab);
  const [portalData, setPortalData] = useState<any>(null);
  const [resourcesData, setResourcesData] = useState<ResourceDashboardResponse | null>(null);
  const [windowDays, setWindowDays] = useState<7 | 30 | 90 | 180>(30);
  const [selectedResource, setSelectedResource] = useState<ResourceType>('cpu');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<InvoiceReceiptPayload | null>(null);

  // Tenant-Isolated Support Chat
  const [supQuestion, setSupQuestion] = useState('');
  const [supMessages, setSupMessages] = useState<Array<{ role: string; text: string; sources?: string[] }>>([]);
  const [supBusy, setSupBusy] = useState(false);

  // Ticket Form
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');

  // Customer MFA
  const [mfaStatus, setMfaStatus] = useState<any>(null);
  const [mfaEnroll, setMfaEnroll] = useState<{ secret: string; otpauthUri: string; backupCodes: string[] } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [secNotice, setSecNotice] = useState<string | null>(null);

  const [catalogData, setCatalogData] = useState<CatalogResponse | null>(null);
  const [commerceData, setCommerceData] = useState<CommerceOverviewResponse | null>(null);
  const [pkgConfig, setPkgConfig] = useState<
    Record<string, { quantity: number; billingCycle: 'monthly' | 'annual'; idempotencyKey: string }>
  >({});
  const [quoteOrderKeys, setQuoteOrderKeys] = useState<Record<string, string>>({});
  const [commerceBusy, setCommerceBusy] = useState<string | null>(null);
  const [commerceNotice, setCommerceNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmPackage, setConfirmPackage] = useState<CatalogPackageItem | null>(null);
  const [checkoutOrderId, setCheckoutOrderId] = useState<string | null>(null);

  // Sales Agent (English / Amharic / Afaan Oromo via existing Orchestrator)
  const [salesLang, setSalesLang] = useState<'en' | 'am' | 'om'>('en');
  const [salesSessionId, setSalesSessionId] = useState<string>(() => makeIdempotencyKey('salses'));
  const [salesInput, setSalesInput] = useState('');
  const [salesBusy, setSalesBusy] = useState(false);
  const [salesTurns, setSalesTurns] = useState<
    Array<{
      id: string;
      role: 'user' | 'assistant';
      text: string;
      language?: 'en' | 'am' | 'om';
      providerMode?: string;
      collaboratedAgents?: string[];
      draftQuote?: any | null;
      handover?: { required: boolean; reason: string | null; handoverId: string | null } | null;
      confirmedOrderNumber?: string;
      confirmedOrderId?: string;
    }>
  >([]);
  const [salesConfirmKeys, setSalesConfirmKeys] = useState<Record<string, string>>({});

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const targetCustomerParam = customerId ? `customerId=${encodeURIComponent(customerId)}` : '';
  const overviewQuery = targetCustomerParam ? `?${targetCustomerParam}` : '';
  const resourcesQuery = `?${[targetCustomerParam, `days=${windowDays}`].filter(Boolean).join('&')}`;

  const portalNavigation: Array<{ id: PortalTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'overview', label: 'Resources', icon: LayoutDashboard },
    { id: 'catalog', label: 'Catalog & Orders', icon: ShoppingBag },
    { id: 'sales', label: 'Sales Agent', icon: MessageSquare },
    { id: 'billing', label: 'Invoices', icon: CreditCard },
    { id: 'security', label: 'Security', icon: ShieldCheck },
    { id: 'support', label: 'Support', icon: LifeBuoy },
  ];

  const load = async () => {
    setLoadError(null);
    try {
      const [ov, resData, catData, commData, mfa] = await Promise.all([
        apiFetch<any>(`/portal/overview${overviewQuery}`),
        apiFetch<ResourceDashboardResponse>(`/portal/resources${resourcesQuery}`),
        apiFetch<CatalogResponse>('/catalog'),
        apiFetch<CommerceOverviewResponse>(`/commerce/overview${overviewQuery}`),
        apiFetch('/auth/mfa/status').catch(() => null),
      ]);
      setPortalData(ov);
      setResourcesData(resData);
      setCatalogData(catData);
      setCommerceData(commData);
      if (mfa) setMfaStatus(mfa);
      // Select first resource with history if current selection has none
      if (resData?.resources?.length) {
        const currentHasHistory = resData.resources.find((r) => r.resourceType === selectedResource)?.history.length;
        if (!currentHasHistory) {
          const withHistory = resData.resources.find((r) => r.history.length > 0);
          if (withHistory) setSelectedResource(withHistory.resourceType);
        }
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load customer portal data.');
    }
  };

  useEffect(() => {
    load();
  }, [customerId, windowDays]);

  const getPkgState = (productId: string) =>
    pkgConfig[productId] || {
      quantity: 1,
      billingCycle: 'monthly' as const,
      idempotencyKey: makeIdempotencyKey(`ord_${productId}`),
    };

  const updatePkgState = (
    productId: string,
    patch: Partial<{ quantity: number; billingCycle: 'monthly' | 'annual' }>
  ) => {
    setPkgConfig((prev) => {
      const cur = prev[productId] || {
        quantity: 1,
        billingCycle: 'monthly' as const,
        idempotencyKey: makeIdempotencyKey(`ord_${productId}`),
      };
      return {
        ...prev,
        [productId]: {
          ...cur,
          ...patch,
          idempotencyKey: makeIdempotencyKey(`ord_${productId}`),
        },
      };
    });
  };

  const handleRequestQuote = async (pkg: CatalogPackageItem) => {
    if (!portalData) return;
    const state = getPkgState(pkg.productId);
    setCommerceNotice(null);
    setCommerceBusy(`quote_${pkg.productId}`);
    try {
      const res = await apiFetch<{ quote: any }>('/quotes', {
        method: 'POST',
        body: JSON.stringify({
          customerId: portalData.customer.id,
          productId: pkg.productId,
          quantity: state.quantity,
          billingCycle: state.billingCycle,
        }),
      });
      setCommerceNotice({
        type: 'ok',
        text: `Quote ${res.quote.quote_number} created (${formatCurrencyExact(res.quote.total_etb)} incl. ${res.quote.vat_rate_pct}% VAT). Valid until ${res.quote.expires_at}.`,
      });
      await load();
    } catch (err: any) {
      setCommerceNotice({ type: 'err', text: err?.message || 'Unable to create quote.' });
    } finally {
      setCommerceBusy(null);
    }
  };

  const handlePlaceDirectOrder = async (pkg: CatalogPackageItem) => {
    if (!portalData) return;
    const state = getPkgState(pkg.productId);
    setCommerceNotice(null);
    setCommerceBusy(`order_${pkg.productId}`);
    try {
      const res = await apiFetch<{ duplicate: boolean; order: any }>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerId: portalData.customer.id,
          productId: pkg.productId,
          quantity: state.quantity,
          billingCycle: state.billingCycle,
          idempotencyKey: state.idempotencyKey,
        }),
      });
      setPkgConfig((prev) => ({
        ...prev,
        [pkg.productId]: {
          ...state,
          idempotencyKey: makeIdempotencyKey(`ord_${pkg.productId}`),
        },
      }));
      setCommerceNotice({
        type: 'ok',
        text: res.duplicate
          ? `Order ${res.order.order_number} is ready for test checkout.`
          : `Order ${res.order.order_number} confirmed (${formatCurrencyExact(res.order.total_etb)} incl. ${res.order.vat_rate_pct}% VAT). Continue to the clearly labeled test checkout; no money will be charged.`,
      });
      setCheckoutOrderId(res.order.id);
      setConfirmPackage(null);
      await load();
    } catch (err: any) {
      setCommerceNotice({ type: 'err', text: err?.message || 'Unable to submit order.' });
    } finally {
      setCommerceBusy(null);
    }
  };

  const handleConvertQuote = async (quoteId: string) => {
    if (!portalData) return;
    const key = quoteOrderKeys[quoteId] || makeIdempotencyKey(`qord_${quoteId}`);
    if (!quoteOrderKeys[quoteId]) {
      setQuoteOrderKeys((prev) => ({ ...prev, [quoteId]: key }));
    }
    setCommerceNotice(null);
    setCommerceBusy(`convert_${quoteId}`);
    try {
      const res = await apiFetch<{ duplicate: boolean; order: any }>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerId: portalData.customer.id,
          quoteId,
          idempotencyKey: key,
        }),
      });
      const recalcNote = res.order?.price_recalculated
        ? ' Note: Price was recalculated to the current server rate.'
        : '';
      setCommerceNotice({
        type: 'ok',
        text: res.duplicate
          ? `Order ${res.order.order_number} is ready for test checkout.`
          : `Order ${res.order.order_number} confirmed from quote (${formatCurrencyExact(res.order.total_etb)} incl. ${res.order.vat_rate_pct}% VAT).${recalcNote} Continue to the clearly labeled test checkout.`,
      });
      setCheckoutOrderId(res.order.id);
      await load();
    } catch (err: any) {
      setCommerceNotice({ type: 'err', text: err?.message || 'Unable to convert quote to order.' });
    } finally {
      setCommerceBusy(null);
    }
  };

  const handleCancelOrder = async (orderId: string, orderNumber: string) => {
    setCommerceNotice(null);
    setCommerceBusy(`cancel_${orderId}`);
    try {
      await apiFetch(`/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by customer in portal' }),
      });
      setCommerceNotice({
        type: 'ok',
        text: `Order ${orderNumber} cancelled and reserved capacity released.`,
      });
      await load();
    } catch (err: any) {
      setCommerceNotice({ type: 'err', text: err?.message || 'Unable to cancel order.' });
    } finally {
      setCommerceBusy(null);
    }
  };

  const handleSendSalesMessage = async (e?: React.FormEvent, preset?: string) => {
    e?.preventDefault();
    const text = (preset ?? salesInput).trim();
    if (!text || !portalData) return;
    if (!preset) setSalesInput('');
    setSalesTurns((prev) => [...prev, { id: makeIdempotencyKey('u'), role: 'user', text, language: salesLang }]);
    setSalesBusy(true);
    try {
      const res = await apiFetch<any>('/sales-agent/chat', {
        method: 'POST',
        body: JSON.stringify({
          customerId: portalData.customer.id,
          sessionId: salesSessionId,
          language: salesLang,
          message: text,
        }),
      });
      if (res.sessionId && res.sessionId !== salesSessionId) setSalesSessionId(res.sessionId);
      setSalesTurns((prev) => [
        ...prev,
        {
          id: res.messageId || makeIdempotencyKey('a'),
          role: 'assistant',
          text: res.reply,
          language: res.language,
          providerMode: res.providerMode,
          collaboratedAgents: res.orchestrator?.collaboratedAgents || [],
          draftQuote: res.draftQuote || null,
          handover: res.handover || null,
        },
      ]);
      if (res.draftQuote) await load();
    } catch (err: any) {
      setSalesTurns((prev) => [
        ...prev,
        {
          id: makeIdempotencyKey('err'),
          role: 'assistant',
          text:
            err?.message ||
            'The Sales Agent is temporarily unavailable. You can still browse packages and place orders directly in Catalog & Orders.',
          providerMode: 'deterministic_failover',
        },
      ]);
    } finally {
      setSalesBusy(false);
    }
  };

  const handleConfirmSalesQuote = async (turnId: string, quoteId: string) => {
    if (!portalData) return;
    const key = salesConfirmKeys[quoteId] || makeIdempotencyKey(`scnf_${quoteId}`);
    if (!salesConfirmKeys[quoteId]) {
      setSalesConfirmKeys((prev) => ({ ...prev, [quoteId]: key }));
    }
    setSalesBusy(true);
    try {
      const res = await apiFetch<{ duplicate: boolean; order: any }>('/sales-agent/confirm-order', {
        method: 'POST',
        body: JSON.stringify({
          customerId: portalData.customer.id,
          quoteId,
          confirmed: true,
          idempotencyKey: key,
        }),
      });
      setSalesTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                confirmedOrderNumber: res.order?.order_number || 'Submitted',
                confirmedOrderId: res.order?.id,
              }
            : t
        )
      );
      setCommerceNotice({
        type: 'ok',
        text: `Order ${res.order?.order_number} confirmed. Continue to the clearly labeled test checkout; no money will be charged.`,
      });
      setCheckoutOrderId(res.order?.id || null);
      await load();
    } catch (err: any) {
      setSalesTurns((prev) => [
        ...prev,
        { id: makeIdempotencyKey('e'), role: 'assistant', text: err?.message || 'Unable to confirm order.' },
      ]);
    } finally {
      setSalesBusy(false);
    }
  };

  const handleMockCheckout = async (orderId: string, orderNumber: string) => {
    setCommerceNotice(null);
    setCommerceBusy(`pay_${orderId}`);
    try {
      const result = await apiFetch<{ payment: { receipt_number: string } }>(
        `/orders/${encodeURIComponent(orderId)}/mock-payment`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setCommerceNotice({
        type: 'ok',
        text: `Test checkout complete for ${orderNumber}; no money was charged. Receipt ${result.payment.receipt_number} is waiting for admin review.`,
      });
      await load();
    } catch (err: any) {
      setCommerceNotice({ type: 'err', text: err?.message || 'Unable to complete test checkout.' });
    } finally {
      setCommerceBusy(null);
    }
  };

  const handlePayInvoice = async (invoiceId: string) => {
    await apiFetch(`/billing/invoices/${invoiceId}/pay`, {
      method: 'POST',
      body: JSON.stringify({ method: 'Portal Transfer' }),
    });
    load();
  };

  const handleOpenReceipt = async (invoiceId: string) => {
    const res = await apiFetch<any>(`/billing/invoices/${invoiceId}`);
    if (res?.receipt) setActiveReceipt(res.receipt);
  };

  const handleAskSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supQuestion.trim() || !portalData) return;
    const q = supQuestion;
    setSupMessages((prev) => [...prev, { role: 'user', text: q }]);
    setSupQuestion('');
    setSupBusy(true);
    try {
      const res = await apiFetch<any>('/agents/support', {
        method: 'POST',
        body: JSON.stringify({ customerId: portalData.customer.id, question: q }),
      });
      setSupMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          sources: res.sources,
        },
      ]);
      load();
    } catch (err: any) {
      setSupMessages((prev) => [
        ...prev,
        { role: 'assistant', text: err?.message || 'Support assistant is temporarily unavailable. Please open a ticket.' },
      ]);
    } finally {
      setSupBusy(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portalData) return;
    await apiFetch('/support/tickets', {
      method: 'POST',
      body: JSON.stringify({
        customerId: portalData.customer.id,
        subject: ticketSubject,
        description: ticketDesc,
        priority: 'medium',
      }),
    });
    setTicketSubject('');
    setTicketDesc('');
    load();
  };

  const handlePortalMfaEnroll = async () => {
    setSecNotice(null);
    const res = await apiFetch<any>('/auth/mfa/enroll', { method: 'POST' });
    setMfaEnroll(res);
    setMfaCode('');
  };

  const handlePortalMfaActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecNotice(null);
    try {
      await apiFetch('/auth/mfa/activate', { method: 'POST', body: JSON.stringify({ code: mfaCode }) });
      setMfaEnroll(null);
      setMfaCode('');
      setSecNotice('Authenticator app multi-factor protection activated.');
      load();
    } catch (err: any) {
      setSecNotice(err?.message || 'Invalid verification code.');
    }
  };

  if (loadError) {
    return (
      <div className="bg-white dark:bg-[#1B1836] border border-red-200 dark:border-red-800/60 rounded-xl p-6 text-sm text-red-700 dark:text-red-300">
        {loadError}
      </div>
    );
  }

  if (!portalData || !resourcesData) {
    return (
      <div className="space-y-4">
        <div className="h-20 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-44 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const activeChartResource =
    resourcesData.resources.find((r) => r.resourceType === selectedResource) || resourcesData.resources[0];
  const checkoutOrder = commerceData?.orders.find((order) => order.id === checkoutOrderId) ?? null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)] gap-5 items-start">
      <aside className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-3 lg:sticky lg:top-4">
        <div className="px-3 py-3 border-b border-[#E5E7EB] dark:border-[#2C2854]">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {isInternalPreview ? 'Staff Preview' : 'Customer Portal'}
          </p>
          <p
            className="mt-1 text-sm font-semibold text-slate-900 dark:text-white truncate"
            title={resourcesData.customer.organizationName}
          >
            {resourcesData.customer.organizationName}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {resourcesData.customer.currency} · VAT {resourcesData.customer.taxRatePct}%
          </p>
        </div>

        <nav aria-label="Customer portal" className="mt-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1">
          {portalNavigation.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-[#242046] text-[#5143E0] dark:text-blue-200'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#242046]/70'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#6355F6] dark:text-blue-300' : 'text-slate-400'}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="min-w-0 space-y-5">
        <header className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AACTS AI Solutions · {isInternalPreview ? 'Staff Portal Preview' : 'Self-Service Portal'}
            </p>
            <h2 className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-white">
              {tab === 'overview'
                ? 'Infrastructure Resource Dashboard'
                : tab === 'catalog'
                  ? 'Catalog, Quotes & Orders'
                  : tab === 'sales'
                    ? 'AACTS Sales Agent'
                    : tab === 'billing'
                      ? 'Invoices & Payment Status'
                      : tab === 'security'
                        ? 'Account Security'
                        : 'Support & Tickets'}
            </h2>
          </div>

          {isInternalPreview && availableCustomers && onChangePreviewCustomer && (
            <select
              value={resourcesData.customer.id}
              onChange={(e) => onChangePreviewCustomer(e.target.value)}
              aria-label="Select customer for portal preview"
              className="px-3 py-2 text-xs border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-slate-50 dark:bg-[#14122B] text-slate-900 dark:text-slate-100"
            >
              {availableCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  Preview: {c.organization_name}
                </option>
              ))}
            </select>
          )}
        </header>

        {tab === 'overview' && (
          <div className="space-y-5">
            {/* Explicit Data Source Notice */}
            <div className="bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 rounded-xl px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold">{resourcesData.dataSource.label}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>{resourcesData.dataSource.note}</span>
              </div>
              <span className="font-mono text-[11px] text-amber-800/80 dark:text-amber-300/80 whitespace-nowrap">
                Source: {resourcesData.dataSource.sourceTable}
              </span>
            </div>

            {/* Active 80% / 95% / Over-quota / Expired Alerts */}
            {resourcesData.alerts.length > 0 && (
              <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Capacity &amp; Subscription Alerts ({resourcesData.alerts.length})</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-[#183B73]">
                  {resourcesData.alerts.map((alert, idx) => (
                    <div key={`${alert.resourceType}-${idx}`} className="py-2 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span
                        className={
                          alert.level === 'warning'
                            ? 'font-medium text-amber-700 dark:text-amber-300'
                            : 'font-medium text-red-700 dark:text-red-300'
                        }
                      >
                        {alert.title}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">{alert.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 4 Core Resource Cards: CPU, RAM, Storage, Connectivity */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {resourcesData.resources.map((res) => {
                const Icon = RESOURCE_ICON[res.resourceType];
                const alertMeta = getAlertText(res.alertLevel);
                const clampedWidth = Math.max(0, Math.min(100, res.utilizationPct));
                const isSelected = activeChartResource?.resourceType === res.resourceType;

                return (
                  <div
                    key={res.resourceType}
                    onClick={() => setSelectedResource(res.resourceType)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedResource(res.resourceType);
                      }
                    }}
                    className={`bg-white dark:bg-[#1B1836] border rounded-xl p-5 cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#6355F6] dark:border-[#A8A0FC]'
                        : 'border-[#E6E4F0] dark:border-[#2C2854] hover:border-slate-300 dark:hover:border-[#2B5FA8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4 text-[#6355F6] dark:text-[#A8A0FC] shrink-0" />
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{res.label}</h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {resourcesData.dataSource.label} · {res.unit}
                          </p>
                        </div>
                      </div>
                      <span className={`text-xs font-medium whitespace-nowrap ${alertMeta.colorClass}`}>
                        {alertMeta.label}
                      </span>
                    </div>

                    <div className="mt-4 flex items-baseline justify-between gap-2">
                      <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatNumber(res.utilizationPct, 1)}%
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatNumber(res.used)} / {formatNumber(res.purchased > 0 ? res.purchased : res.allocated)} {res.unit}
                      </p>
                    </div>

                    <div className="mt-2 h-2 w-full bg-slate-100 dark:bg-[#14122B] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${alertMeta.barClass}`}
                        style={{ width: `${clampedWidth}%` }}
                      />
                    </div>

                    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-xs pt-3 border-t border-slate-100 dark:border-[#183B73]">
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500 dark:text-slate-400">Purchased</dt>
                        <dd className="font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatNumber(res.purchased)} {res.unit}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500 dark:text-slate-400">Allocated</dt>
                        <dd className="font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatNumber(res.allocated)} {res.unit}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500 dark:text-slate-400">Used</dt>
                        <dd className="font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatNumber(res.used)} {res.unit}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500 dark:text-slate-400">
                          {res.overage > 0 ? 'Over quota' : 'Remaining'}
                        </dt>
                        <dd
                          className={`font-mono tabular-nums ${
                            res.overage > 0
                              ? 'text-red-700 dark:text-red-300 font-semibold'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {res.overage > 0 ? `+${formatNumber(res.overage)}` : formatNumber(res.remaining)} {res.unit}
                        </dd>
                      </div>
                      <div className="col-span-2 flex justify-between gap-2 pt-1">
                        <dt className="text-slate-500 dark:text-slate-400">
                          {res.isExpired ? 'Expired on' : 'Expiry / renewal date'}
                        </dt>
                        <dd
                          className={`font-mono tabular-nums ${
                            res.isExpired ? 'text-red-700 dark:text-red-300 font-medium' : 'text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {res.expiryDate || 'No active subscription'}
                        </dd>
                      </div>
                    </dl>

                    <p className="mt-3 pt-2.5 border-t border-slate-100 dark:border-[#183B73] text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">Forecast:</span>{' '}
                      {res.forecast.message}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Usage History Chart with 80% & 95% Threshold Lines */}
            <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {activeChartResource.label} Usage History ({activeChartResource.unit})
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {resourcesData.dataSource.label} · Threshold guides shown at 80% (warning) and 95% (critical)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#14122B] rounded-lg">
                    {resourcesData.resources.map((r) => (
                      <button
                        key={r.resourceType}
                        type="button"
                        onClick={() => setSelectedResource(r.resourceType)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          selectedResource === r.resourceType
                            ? 'bg-white dark:bg-[#6355F6] text-[#0068B7] dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#14122B] rounded-lg">
                    {([7, 30, 90, 180] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setWindowDays(d)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap font-mono ${
                          windowDays === d
                            ? 'bg-white dark:bg-[#6355F6] text-[#0068B7] dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {activeChartResource.history.length === 0 ? (
                <div className="h-56 flex flex-col items-center justify-center text-center border border-dashed border-[#E6E4F0] dark:border-[#2C2854] rounded-lg px-4">
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    No {activeChartResource.label} usage history recorded yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md">
                    Once telemetry is collected for this subscription, daily utilization and a run-out forecast (requiring at least 14 days of history) will appear here.
                  </p>
                </div>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activeChartResource.history}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" strokeOpacity={0.2} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickFormatter={(v) => String(v).slice(5)}
                      />
                      <YAxis
                        domain={[0, (max: number) => Math.max(100, Math.ceil(max / 10) * 10)]}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#14122B',
                          borderColor: '#2C2854',
                          borderRadius: '8px',
                          color: '#F8FAFC',
                          fontSize: '12px',
                        }}
                        formatter={(val: any, _name: any, item: any) => {
                          const pt = item?.payload;
                          return [
                            `${val}% (${formatNumber(pt?.used ?? 0)} / ${formatNumber(pt?.capacity ?? 0)} ${activeChartResource.unit}) · Sample data`,
                            activeChartResource.label,
                          ];
                        }}
                      />
                      <ReferenceLine
                        y={80}
                        stroke="#D97706"
                        strokeDasharray="4 4"
                        label={{ value: '80% warning', position: 'insideTopRight', fill: '#D97706', fontSize: 10 }}
                      />
                      <ReferenceLine
                        y={95}
                        stroke="#DC2626"
                        strokeDasharray="4 4"
                        label={{ value: '95% critical', position: 'insideTopRight', fill: '#DC2626', fontSize: 10 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="utilizationPct"
                        name={`${activeChartResource.label} (%)`}
                        stroke="#6355F6"
                        fill="#7A6FF8"
                        fillOpacity={0.22}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Subscriptions Table (Active & Expired) */}
            <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Subscriptions &amp; Renewal Dates
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {resourcesData.summary.activeSubscriptions} active · {resourcesData.summary.expiredSubscriptions} expired
                </span>
              </div>
              {resourcesData.subscriptions.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No infrastructure package subscriptions are assigned to this account yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#14122B] text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-4 font-medium">Package</th>
                        <th className="py-2.5 px-4 font-medium">Capacity Included</th>
                        <th className="py-2.5 px-4 font-medium text-right">Monthly Price</th>
                        <th className="py-2.5 px-4 font-medium">Status</th>
                        <th className="py-2.5 px-4 font-medium text-right">Expiry / Renewal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                      {resourcesData.subscriptions.map((sub) => (
                        <tr key={sub.id} className="hover:bg-slate-50/70 dark:hover:bg-[#242046]/40">
                          <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                            {sub.productName}
                            {sub.quantityMultiplier > 1 && (
                              <span className="ml-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                ×{sub.quantityMultiplier}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {sub.resourcesSummary}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrencyExact(sub.monthlyPriceEtb)}
                          </td>
                          <td className="py-2.5 px-4 font-medium">
                            <span
                              className={
                                sub.isExpired
                                  ? 'text-red-700 dark:text-red-300'
                                  : 'text-emerald-700 dark:text-emerald-300'
                              }
                            >
                              {sub.isExpired ? 'Expired' : sub.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {sub.renewsAt}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'catalog' && catalogData && commerceData && (
          <div className="space-y-5">
            {(catalogData.dataLabels.hasSamplePricing || catalogData.dataLabels.hasSampleCapacity) && (
              <div className="bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 rounded-xl px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">Sample catalog data</span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>{catalogData.dataLabels.note}</span>
                </div>
                <span className="text-[11px] font-mono tabular-nums whitespace-nowrap">
                  Quotes valid {catalogData.quoteTtlHours}h · Holds {catalogData.reservationTtlMinutes}m
                </span>
              </div>
            )}

            <section className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-3xl">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6355F6] dark:text-[#A8A0FC]">
                  Guided buying
                </p>
                <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                  Choose for your workload and see the price before you order
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Compare existing ACCTS packages, set quantity and billing term, then review the estimate with VAT.
                  Confirm your selection, complete test checkout, and wait for an administrator to review the receipt and release your resources.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSalesInput('Recommend an existing ACCTS package for my workload and explain the current price.');
                  setTab('sales');
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-[#6355F6] hover:bg-[#5143E0] text-white rounded-lg text-xs font-medium whitespace-nowrap"
              >
                <MessageSquare className="w-4 h-4" />
                Get a package recommendation
              </button>
            </section>

            {commerceNotice && (
              <div
                className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-4 ${
                  commerceNotice.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
                }`}
              >
                <span>{commerceNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setCommerceNotice(null)}
                  className="underline whitespace-nowrap shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {confirmPackage && (
              <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/25 p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Confirm your package</h3>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  {confirmPackage.name} · {formatPackageSpecs(confirmPackage)} · Quantity{' '}
                  {getPkgState(confirmPackage.productId).quantity} ·{' '}
                  {getPkgState(confirmPackage.productId).billingCycle}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Confirming creates an order and temporarily reserves ACCTS capacity. The server will confirm the final price and VAT before you continue to test checkout. No money is charged in this test flow.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={commerceBusy === `order_${confirmPackage.productId}`}
                    onClick={() => handlePlaceDirectOrder(confirmPackage)}
                    className="px-3.5 py-2 bg-[#6355F6] hover:bg-[#5143E0] text-white rounded-lg text-xs font-medium disabled:opacity-50"
                  >
                    {commerceBusy === `order_${confirmPackage.productId}` ? 'Confirming...' : 'Confirm and continue to checkout'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(commerceBusy)}
                    onClick={() => setConfirmPackage(null)}
                    className="px-3.5 py-2 border border-[#E6E4F0] dark:border-[#363169] text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {checkoutOrder && (
              <section className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-white dark:bg-[#1B1836] p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                      Test checkout · no real money
                    </p>
                    <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                      Order {checkoutOrder.order_number}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      {checkoutOrder.product_name} × {checkoutOrder.quantity} · {formatCurrencyExact(checkoutOrder.total_etb)} incl. VAT
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {checkoutOrder.payment_status === 'awaiting_payment'
                      ? 'Awaiting test checkout'
                      : checkoutOrder.receipt_review_status === 'pending'
                        ? 'Receipt pending admin review'
                        : checkoutOrder.receipt_review_status === 'approved' || checkoutOrder.status === 'approved'
                          ? 'Resources released'
                          : checkoutOrder.receipt_review_status === 'rejected'
                            ? 'Receipt rejected'
                          : 'Checkout unavailable'}
                  </span>
                </div>
                {checkoutOrder.payment_status === 'awaiting_payment' ? (
                  <button
                    type="button"
                    disabled={commerceBusy === `pay_${checkoutOrder.id}`}
                    onClick={() => handleMockCheckout(checkoutOrder.id, checkoutOrder.order_number)}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium disabled:opacity-50"
                  >
                    <CreditCard className="w-4 h-4" />
                    {commerceBusy === `pay_${checkoutOrder.id}` ? 'Submitting test receipt...' : 'Complete test payment (no money charged)'}
                  </button>
                ) : checkoutOrder.receipt_review_status === 'pending' ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Receipt {checkoutOrder.receipt_number || '—'} is with the administrator. After approval, your ACCTS allocation will appear in Resources and the account email will receive a portal link.
                  </p>
                ) : checkoutOrder.receipt_review_status === 'approved' || checkoutOrder.status === 'approved' ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">
                    Your ACCTS allocation is active and visible in the Resources tab.
                  </p>
                ) : checkoutOrder.receipt_review_status === 'rejected' ? (
                  <p className="text-xs text-red-700 dark:text-red-300">
                    The simulated receipt was rejected. No money was charged and no resources were allocated. Place a new order to try again.
                  </p>
                ) : (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    This older or closed order cannot use test checkout. Place a new order to continue.
                  </p>
                )}
              </section>
            )}

            {/* Core Infrastructure Package Catalog */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {catalogData.packages.map((pkg) => {
                const st = getPkgState(pkg.productId);
                const months = st.billingCycle === 'annual' ? 12 : 1;
                const estSubtotal = pkg.unitPriceEtb * st.quantity * months;
                const estVat = (estSubtotal * pkg.vatRatePct) / 100;
                const estTotal = estSubtotal + estVat;
                const outOfStock = !pkg.isOrderable || pkg.maxOrderableUnits < 1;
                const isBusyQuote = commerceBusy === `quote_${pkg.productId}`;
                const isBusyOrder = commerceBusy === `order_${pkg.productId}`;

                return (
                  <div
                    key={pkg.productId}
                    className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{pkg.name}</h3>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                            {formatPackageSpecs(pkg)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-medium whitespace-nowrap ${
                            outOfStock
                              ? 'text-red-700 dark:text-red-300'
                              : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {!pkg.isOrderable
                            ? 'Unavailable'
                            : pkg.maxOrderableUnits < 1
                              ? 'Out of capacity'
                              : `${pkg.maxOrderableUnits} available`}
                        </span>
                      </div>

                      {pkg.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">{pkg.description}</p>
                      )}

                      <div className="pt-2 border-t border-slate-100 dark:border-[#183B73] text-xs space-y-1 font-mono tabular-nums">
                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                          <span className="font-sans">
                            Price ({st.billingCycle}, {months} mo)
                            {pkg.isSampleData && (
                              <span className="ml-1.5 text-amber-700 dark:text-amber-300 font-medium">Sample</span>
                            )}
                          </span>
                          <span>{formatCurrencyExact(estSubtotal)}</span>
                        </div>
                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                          <span className="font-sans">VAT ({pkg.vatRatePct}%)</span>
                          <span>{formatCurrencyExact(estVat)}</span>
                        </div>
                        <div className="flex justify-between gap-2 font-semibold text-slate-900 dark:text-white pt-1">
                          <span className="font-sans">Total (server-verified)</span>
                          <span>{formatCurrencyExact(estTotal)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#183B73]">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <label className="block">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Quantity</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={st.quantity}
                            onChange={(e) =>
                              updatePkgState(pkg.productId, {
                                quantity: Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))),
                              })
                            }
                            className="w-full px-2.5 py-1.5 border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-slate-50 dark:bg-[#14122B] font-mono tabular-nums text-slate-900 dark:text-slate-100"
                          />
                        </label>
                        <label className="block">
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">Billing cycle</span>
                          <select
                            value={st.billingCycle}
                            onChange={(e) =>
                              updatePkgState(pkg.productId, {
                                billingCycle: e.target.value === 'annual' ? 'annual' : 'monthly',
                              })
                            }
                            className="w-full px-2.5 py-1.5 border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-slate-50 dark:bg-[#14122B] text-slate-900 dark:text-slate-100"
                          >
                            <option value="monthly">Monthly (1 mo)</option>
                            <option value="annual">Annual (12 mo)</option>
                          </select>
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={outOfStock || isBusyQuote || isBusyOrder}
                          onClick={() => handleRequestQuote(pkg)}
                          className="flex-1 px-3 py-2 border border-[#E6E4F0] dark:border-[#363169] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046] rounded-lg text-xs font-medium disabled:opacity-50"
                        >
                          {isBusyQuote ? 'Creating...' : 'Request Quote'}
                        </button>
                        <button
                          type="button"
                          disabled={outOfStock || isBusyQuote || isBusyOrder}
                          onClick={() => setConfirmPackage(pkg)}
                          className="flex-1 px-3 py-2 bg-[#6355F6] hover:bg-[#5143E0] text-white rounded-lg text-xs font-medium disabled:opacity-50"
                        >
                          {isBusyOrder ? 'Confirming...' : 'Review & Confirm'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* My Quotes */}
            <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">My Quotes</h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Converting a quote confirms the order and opens the test checkout.
                </span>
              </div>
              {commerceData.quotes.length === 0 ? (
                <p className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No quotes requested yet. Choose a package above to generate an expiring quote with 15% VAT.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#14122B] text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-4 font-medium">Quote #</th>
                        <th className="py-2.5 px-4 font-medium">Package</th>
                        <th className="py-2.5 px-4 font-medium text-right">Total Incl. VAT</th>
                        <th className="py-2.5 px-4 font-medium">Expires</th>
                        <th className="py-2.5 px-4 font-medium">Status</th>
                        <th className="py-2.5 px-4 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                      {commerceData.quotes.map((q) => (
                        <tr key={q.id}>
                          <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-white">
                            {q.quote_number}
                          </td>
                          <td className="py-2.5 px-4">
                            {q.product_name} × {q.quantity} ({q.billing_cycle})
                            {q.price_is_sample_data === 1 && (
                              <span className="ml-1.5 text-amber-700 dark:text-amber-300 font-medium">Sample</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrencyExact(q.total_etb)}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {q.expires_at}
                          </td>
                          <td className="py-2.5 px-4 font-medium">{q.status}</td>
                          <td className="py-2.5 px-4 text-right">
                            {q.status === 'active' ? (
                              <button
                                type="button"
                                disabled={commerceBusy === `convert_${q.id}`}
                                onClick={() => handleConvertQuote(q.id)}
                                className="px-2.5 py-1 bg-[#6355F6] hover:bg-[#5143E0] text-white rounded font-medium disabled:opacity-50"
                              >
                                {commerceBusy === `convert_${q.id}` ? 'Confirming...' : 'Confirm & Continue to Checkout'}
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* My Orders & Reservations */}
            <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  My Orders &amp; Capacity Reservations
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Complete the test checkout first; an administrator then reviews the receipt and releases your ACCTS resources.
                </span>
              </div>
              {commerceData.orders.length === 0 ? (
                <p className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No orders submitted yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#14122B] text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-4 font-medium">Order #</th>
                        <th className="py-2.5 px-4 font-medium">Package</th>
                        <th className="py-2.5 px-4 font-medium text-right">Total Incl. VAT</th>
                        <th className="py-2.5 px-4 font-medium">Reservation</th>
                        <th className="py-2.5 px-4 font-medium">Order / payment status</th>
                        <th className="py-2.5 px-4 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                      {commerceData.orders.map((ord) => {
                        const resText = ord.reservations
                          .map((r) => `${r.quantity} ${formatResourceUnit(r.resource_type)} (${r.status})`)
                          .join(', ');
                        const activeExp = ord.reservations.find((r) => r.status === 'active')?.expires_at;
                        return (
                          <tr key={ord.id}>
                            <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-white">
                              {ord.order_number}
                            </td>
                            <td className="py-2.5 px-4">
                              <div>
                                {ord.product_name} × {ord.quantity} ({ord.billing_cycle})
                              </div>
                              {ord.price_recalculated === 1 && (
                                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                                  Recalculated at current server price
                                  {ord.quote_total_at_creation_etb !== null
                                    ? ` (was ${formatCurrencyExact(ord.quote_total_at_creation_etb)})`
                                    : ''}
                                </div>
                              )}
                              {ord.review_notes && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Admin note: {ord.review_notes}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                              {formatCurrencyExact(ord.total_etb)}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                              <div>{resText || '—'}</div>
                              {activeExp && <div>Expires {activeExp}</div>}
                            </td>
                            <td className="py-2.5 px-4 font-medium">
                              <div>{ord.status === 'approved' ? 'Resources released' : ord.status.replace('_', ' ')}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {ord.payment_status === 'awaiting_payment'
                                  ? 'Awaiting test checkout'
                                  : ord.receipt_review_status === 'pending'
                                    ? 'Receipt pending admin review'
                                    : ord.receipt_review_status === 'approved'
                                      ? 'Receipt approved'
                                      : ord.receipt_review_status === 'rejected'
                                        ? 'Receipt rejected'
                                      : ord.payment_status === 'legacy_unverified'
                                        ? 'Legacy order · checkout unavailable'
                                        : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              {ord.status === 'pending_approval' && ord.payment_status === 'awaiting_payment' ? (
                                <div className="flex flex-col items-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setCheckoutOrderId(ord.id)}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded"
                                  >
                                    Continue to test checkout
                                  </button>
                                  <button
                                    type="button"
                                    disabled={commerceBusy === `cancel_${ord.id}`}
                                    onClick={() => handleCancelOrder(ord.id, ord.order_number)}
                                    className="px-2.5 py-1 border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 rounded hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                                  >
                                    Cancel Order
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'sales' && (
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl flex flex-col min-h-[540px]">
            <div className="px-5 py-3.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Sales Agent (English · አማርኛ · Afaan Oromo)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recommends CPU, RAM, storage, and connectivity packages with server-calculated ETB + 15% VAT quotes. Orders submit only after your confirmation.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#14122B] rounded-lg">
                {([
                  { id: 'en', label: 'English' },
                  { id: 'am', label: 'አማርኛ' },
                  { id: 'om', label: 'Afaan Oromo' },
                ] as const).map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSalesLang(l.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      salesLang === l.id
                        ? 'bg-white dark:bg-[#6355F6] text-[#0068B7] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {salesTurns.length === 0 && (
                <div className="space-y-3">
                  <p className="text-slate-500 dark:text-slate-400">
                    Describe your workload to get a recommendation from the existing ACCTS catalog. The assistant checks current capacity and server pricing, explains the estimate with VAT, and can prepare a quote. Custom discounts and unclear requests go to a person.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      salesLang === 'am'
                        ? 'ለቢዝነስ ሰርቨር 16 vCPU 64GB ዋጋ ግምት ስጠኝ'
                        : salesLang === 'om'
                          ? 'Paakeejii kuusaa 1TB koteeshinii naaf qopheessi'
                          : 'Recommend a compute package and draft a quote',
                      salesLang === 'am'
                        ? '100 Mbps ኢንተርኔት ዋጋ ስንት ነው?'
                        : salesLang === 'om'
                          ? 'Gatiin interneetii 100 Mbps meeqa?'
                          : 'Quote 1x Connectivity 100 Mbps monthly',
                      salesLang === 'am'
                        ? 'የቅናሽ ዋጋ እፈልጋለሁ'
                        : salesLang === 'om'
                          ? 'Hir\'ifama gatii barbaada'
                          : 'Can I get a 20% discount?',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleSendSalesMessage(undefined, preset)}
                        className="px-3 py-1.5 rounded-lg border border-[#E6E4F0] dark:border-[#363169] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {salesTurns.map((t) => (
                <div key={t.id} className={t.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 space-y-2 ${
                      t.role === 'user'
                        ? 'bg-[#6355F6] text-white'
                        : 'bg-slate-50 dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <p className="whitespace-pre-wrap leading-relaxed">{t.text}</p>

                    {t.draftQuote && (
                      <div className="mt-2 p-3 rounded-lg bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums text-[11px]">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {t.draftQuote.quote_number}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            Expires {t.draftQuote.expires_at}
                          </span>
                        </div>
                        <div className="flex flex-wrap justify-between gap-2 font-mono tabular-nums text-xs">
                          <span className="font-sans text-slate-600 dark:text-slate-300">
                            {t.draftQuote.product_name} × {t.draftQuote.quantity} ({t.draftQuote.billing_cycle})
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {formatCurrencyExact(t.draftQuote.total_etb)} incl. {t.draftQuote.vat_rate_pct}% VAT
                          </span>
                        </div>
                        {t.confirmedOrderNumber ? (
                          <div className="space-y-2">
                            <p className="text-emerald-700 dark:text-emerald-300 font-medium">
                              Order {t.confirmedOrderNumber} confirmed.
                            </p>
                            {t.confirmedOrderId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCheckoutOrderId(t.confirmedOrderId!);
                                  setTab('catalog');
                                }}
                                className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium"
                              >
                                Continue to test checkout (no money charged)
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={salesBusy}
                            onClick={() => handleConfirmSalesQuote(t.id, t.draftQuote.id)}
                            className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium disabled:opacity-50"
                          >
                            {salesLang === 'am'
                              ? 'አረጋግጥና ትዕዛዝ ላክ'
                              : salesLang === 'om'
                                ? 'Mirkaneessiitii Ajaji'
                                : 'Confirm & Continue to Test Checkout'}
                          </button>
                        )}
                      </div>
                    )}

                    {t.handover?.required && t.handover.handoverId && (
                      <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        Handed over to a human specialist · Ref: {t.handover.handoverId}
                      </p>
                    )}

                    {t.collaboratedAgents && t.collaboratedAgents.length > 0 && (
                      <p className="text-[10px] font-mono text-slate-400">
                        Coordinated: {t.collaboratedAgents.join(' → ')}
                      </p>
                    )}
                  </div>
                </div>
              ))}
              {salesBusy && (
                <p className="text-xs text-slate-500 dark:text-slate-400">Checking live capacity and pricing...</p>
              )}
            </div>

            <form
              onSubmit={(e) => handleSendSalesMessage(e)}
              className="p-3.5 border-t border-[#E6E4F0] dark:border-[#2C2854] flex items-center gap-2"
            >
              <input
                value={salesInput}
                onChange={(e) => setSalesInput(e.target.value)}
                placeholder={
                  salesLang === 'am'
                    ? 'ስለ ሲፒዩ፣ ራም፣ ማከማቻ ወይም ኢንተርኔት ይጠይቁ...'
                    : salesLang === 'om'
                      ? 'Waa\'ee CPU, RAM, kuusaa ykn interneetii gaafadhaa...'
                      : 'Ask about CPU, RAM, storage, connectivity, or request a quote...'
                }
                className="flex-1 px-3 py-2 text-xs border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-white dark:bg-[#14122B] text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={salesBusy || !salesInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#6355F6] hover:bg-[#5143E0] text-white rounded-lg text-xs font-medium disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        )}

        {tab === 'billing' && (
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Organization Invoices
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                All historical billing records are preserved.
              </span>
            </div>
            {(portalData.invoices || []).length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No invoices have been issued for this account yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#14122B] text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4 font-medium">Invoice #</th>
                      <th className="py-2.5 px-4 font-medium">Due Date</th>
                      <th className="py-2.5 px-4 font-medium text-right">Total</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#183B73] text-slate-700 dark:text-slate-300">
                    {portalData.invoices.map((inv: any) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-white">
                          {inv.invoice_number}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {inv.due_at}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrencyExact(inv.total_usd)}
                        </td>
                        <td className="py-2.5 px-4 font-medium">{inv.status}</td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenReceipt(inv.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#C4CAD4] dark:border-[#363169] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#242046]"
                            >
                              <FileText className="w-3 h-3" />
                              Receipt
                            </button>
                            {inv.status !== 'paid' && (
                              <button
                                type="button"
                                onClick={() => handlePayInvoice(inv.id)}
                                className="px-2.5 py-1 bg-[#6355F6] text-white rounded hover:bg-[#5143E0]"
                              >
                                Mark Paid
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'support' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl flex flex-col h-[460px]">
              <div className="px-5 py-3.5 border-b border-[#E6E4F0] dark:border-[#2C2854]">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Support Chat
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Answers strictly using your organization account data and public documentation
                </p>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
                {supMessages.length === 0 && (
                  <p className="text-slate-500 dark:text-slate-400">
                    Ask a question about your invoices, CPU/RAM/storage/connectivity quota, or account status.
                  </p>
                )}
                {supMessages.map((m, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-lg ${
                      m.role === 'user'
                        ? 'bg-[#6355F6] text-white ml-8'
                        : 'bg-slate-50 dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] text-slate-800 dark:text-slate-200 mr-6'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{m.text}</div>
                    {m.sources && m.sources.length > 0 && (
                      <p className={`mt-1 ${m.role === 'user' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                        Sources: {m.sources.join(' · ')}
                      </p>
                    )}
                  </div>
                ))}
                {supBusy && <p className="text-xs text-slate-500 dark:text-slate-400">Checking knowledge base...</p>}
              </div>
              <form onSubmit={handleAskSupport} className="p-3 border-t border-[#E6E4F0] dark:border-[#2C2854] flex gap-2">
                <input
                  value={supQuestion}
                  onChange={(e) => setSupQuestion(e.target.value)}
                  placeholder="Ask about your resources, invoices, or renewal dates..."
                  className="flex-1 px-3 py-2 text-xs border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-white dark:bg-[#14122B] text-slate-900 dark:text-slate-100"
                />
                <button type="submit" className="px-3.5 py-2 bg-[#6355F6] text-white rounded-lg text-xs hover:bg-[#5143E0]">
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Submit Support Ticket</h3>
              <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
                <input
                  required
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Ticket subject"
                  className="w-full px-3 py-2 border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-white dark:bg-[#14122B] text-slate-900 dark:text-slate-100"
                />
                <textarea
                  required
                  rows={3}
                  value={ticketDesc}
                  onChange={(e) => setTicketDesc(e.target.value)}
                  placeholder="Describe your infrastructure or billing request..."
                  className="w-full px-3 py-2 border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-white dark:bg-[#14122B] text-slate-900 dark:text-slate-100"
                />
                <button type="submit" className="w-full py-2 bg-[#6355F6] text-white rounded-lg font-medium hover:bg-[#5143E0]">
                  Submit Ticket
                </button>
              </form>
              <div className="pt-3 border-t border-[#E6E4F0] dark:border-[#2C2854] space-y-2 text-xs">
                {(portalData.tickets || []).length === 0 ? (
                  <p className="text-slate-500 dark:text-slate-400">No support tickets submitted yet.</p>
                ) : (
                  portalData.tickets.map((t: any) => (
                    <div key={t.id} className="flex justify-between gap-2">
                      <span className="text-slate-800 dark:text-slate-200 truncate">{t.subject}</span>
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">{t.status}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'security' && (
          <div className="space-y-5">
            {secNotice && (
              <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-lg text-xs text-blue-800 dark:text-blue-200">
                {secNotice}
              </div>
            )}

            <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-xl p-5 space-y-4 max-w-2xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Multi-Factor Authentication (Authenticator App)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Add a 6-digit verification code check when signing into your organization account.
                  </p>
                </div>
                <Lock className="w-4 h-4 text-[#6355F6] dark:text-[#A8A0FC] shrink-0" />
              </div>

              <div className="p-3 bg-slate-50 dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg text-xs flex items-center justify-between text-slate-700 dark:text-slate-300">
                <span>
                  Status:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {mfaStatus?.mfaEnabled ? 'Enabled' : 'Not enrolled'}
                  </strong>
                </span>
                {!mfaStatus?.mfaEnabled && !mfaEnroll && (
                  <button
                    type="button"
                    onClick={handlePortalMfaEnroll}
                    className="px-3 py-1.5 bg-[#6355F6] text-white rounded-md font-medium hover:bg-[#5143E0]"
                  >
                    Enroll Authenticator
                  </button>
                )}
              </div>

              {mfaEnroll && (
                <form
                  onSubmit={handlePortalMfaActivate}
                  className="space-y-3 text-xs border-t border-[#E6E4F0] dark:border-[#2C2854] pt-3"
                >
                  <div>
                    <p className="font-medium text-slate-700 dark:text-slate-300">Authenticator Setup Secret</p>
                    <p className="font-mono bg-slate-100 dark:bg-[#14122B] text-slate-900 dark:text-slate-100 p-2 rounded mt-1 break-all">
                      {mfaEnroll.secret}
                    </p>
                  </div>
                  <div>
                    <p className="font-medium text-slate-700 dark:text-slate-300">One-Time Backup Codes</p>
                    <p className="font-mono text-[11px] bg-slate-100 dark:bg-[#14122B] text-slate-900 dark:text-slate-100 p-2 rounded mt-1">
                      {mfaEnroll.backupCodes.join('  ')}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      required
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="Enter 6-digit code"
                      className="flex-1 px-3 py-2 border border-[#E6E4F0] dark:border-[#363169] rounded-lg bg-white dark:bg-[#14122B] text-slate-900 dark:text-slate-100 font-mono"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#6355F6] text-white rounded-lg font-medium hover:bg-[#5143E0]"
                    >
                      Activate
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        <InvoiceReceiptModal
          receipt={activeReceipt}
          onClose={() => setActiveReceipt(null)}
          onReceiptUpdated={(updated) => setActiveReceipt(updated)}
          onMarkPaid={handlePayInvoice}
        />
      </div>
    </div>
  );
};
