import type Database from 'better-sqlite3';

export type CoreResourceType = 'cpu' | 'ram' | 'storage' | 'connectivity';
export type ResourceAlertLevel =
  | 'none'
  | 'zero_usage'
  | 'healthy'
  | 'warning'
  | 'critical'
  | 'over_quota'
  | 'expired';

export interface ResourceHistoryPoint {
  date: string;
  used: number;
  capacity: number;
  utilizationPct: number;
}

export interface ResourceForecast {
  status:
    | 'projected'
    | 'insufficient_history'
    | 'stable_or_declining'
    | 'exhausted'
    | 'no_active_quota';
  historyDays: number;
  minimumHistoryDays: number;
  dailyGrowthPct: number | null;
  daysUntilFull: number | null;
  estimatedRunOutDate: string | null;
  message: string;
}

export interface CustomerResourceSummary {
  resourceType: CoreResourceType;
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
  alertLevel: ResourceAlertLevel;
  alertMessage: string | null;
  forecast: ResourceForecast;
  history: ResourceHistoryPoint[];
  weeklyUsed: number;
  monthlyUsed: number;
  recommendation: {
    direction: 'upgrade' | 'downgrade' | 'maintain' | 'insufficient_data' | 'no_active_quota';
    reason: string;
  };
  lastUpdatedDate: string | null;
}

export interface SubscriptionOverviewRow {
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
}

export interface CustomerResourceDashboardPayload {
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
    mode: 'sample_data' | 'live_data' | 'no_data';
    label: string;
    sourceTable: string;
    isLive: boolean;
    note: string;
  };
  resources: CustomerResourceSummary[];
  alerts: Array<{
    resourceType: CoreResourceType;
    level: 'warning' | 'critical' | 'over_quota' | 'expired';
    title: string;
    message: string;
  }>;
  subscriptions: SubscriptionOverviewRow[];
  expiredSubscriptions: SubscriptionOverviewRow[];
  summary: {
    activeSubscriptions: number;
    expiredSubscriptions: number;
    warningAlerts: number;
    criticalAlerts: number;
    overQuotaCount: number;
    hasUsageData: boolean;
  };
}

const MINIMUM_FORECAST_HISTORY_DAYS = 14;
const MIN_POSITIVE_SLOPE_PCT_PER_DAY = 0.05;

const RESOURCE_META: Record<CoreResourceType, { label: string; displayUnit: string }> = {
  cpu: { label: 'CPU', displayUnit: 'vCPU cores' },
  ram: { label: 'RAM', displayUnit: 'GB' },
  storage: { label: 'Storage', displayUnit: 'TB' },
  connectivity: { label: 'Connectivity', displayUnit: 'Mbps' },
};

function round(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function normalizeUnitValue(resourceType: CoreResourceType, value: number, rawUnit: string): number {
  const num = Number(value || 0);
  if (!Number.isFinite(num) || num < 0) return 0;
  const unit = String(rawUnit || '').trim().toLowerCase();

  if (resourceType === 'connectivity') {
    if (unit === 'gbps') return num * 1000;
    if (unit === 'kbps') return num / 1000;
    return num; // Mbps
  }
  if (resourceType === 'storage') {
    if (unit === 'gb') return num / 1000;
    if (unit === 'pb') return num * 1000;
    return num; // TB
  }
  if (resourceType === 'ram') {
    if (unit === 'tb') return num * 1024;
    if (unit === 'mb') return num / 1024;
    return num; // GB
  }
  return num; // vCPU cores
}

/**
 * Extracts per-unit core resource capacities from a catalog product definition.
 * Does NOT include token packages (prod_payg) or non-core types unless they list CPU/RAM/storage/connectivity.
 */
function parsePackageResources(product: {
  id: string;
  name: string;
  category: string;
}): Partial<Record<CoreResourceType, number>> {
  const id = String(product.id || '').toLowerCase();
  const name = String(product.name || '');

  if (id === 'prod_et_pkg01') return { cpu: 4, ram: 8 };
  if (id === 'prod_et_pkg02') return { cpu: 16, ram: 64 };
  if (id === 'prod_et_pkg04') return { storage: 1 };
  if (id === 'prod_et_pkg05') return { storage: 10 };
  if (id === 'prod_et_pkg06') return { connectivity: 100 };

  const out: Partial<Record<CoreResourceType, number>> = {};
  const cpuMatch = name.match(/(\d+(?:\.\d+)?)\s*(?:v?cpu|cores?)/i);
  if (cpuMatch) out.cpu = Number(cpuMatch[1]);

  const ramMatch = name.match(/(\d+(?:\.\d+)?)\s*GB\s*(?:RAM)?/i);
  if (ramMatch && !/storage/i.test(product.category || '')) out.ram = Number(ramMatch[1]);

  const storageTbMatch = name.match(/(\d+(?:\.\d+)?)\s*TB/i);
  if (storageTbMatch) out.storage = Number(storageTbMatch[1]);
  else if (/storage/i.test(product.category || '')) {
    const storageGbMatch = name.match(/(\d+(?:\.\d+)?)\s*GB/i);
    if (storageGbMatch) out.storage = Number(storageGbMatch[1]) / 1000;
  }

  const mbpsMatch = name.match(/(\d+(?:\.\d+)?)\s*Mbps/i);
  if (mbpsMatch) out.connectivity = Number(mbpsMatch[1]);
  else {
    const gbpsMatch = name.match(/(\d+(?:\.\d+)?)\s*Gbps/i);
    if (gbpsMatch) out.connectivity = Number(gbpsMatch[1]) * 1000;
  }

  return out;
}

function formatResourcesSummary(
  parsed: Partial<Record<CoreResourceType, number>>,
  multiplier: number
): string {
  const parts: string[] = [];
  if (parsed.cpu) parts.push(`${round(parsed.cpu * multiplier, 2)} vCPU cores`);
  if (parsed.ram) parts.push(`${round(parsed.ram * multiplier, 2)} GB RAM`);
  if (parsed.storage) parts.push(`${round(parsed.storage * multiplier, 2)} TB storage`);
  if (parsed.connectivity) parts.push(`${round(parsed.connectivity * multiplier, 2)} Mbps`);
  return parts.length > 0 ? parts.join(' · ') : 'Non-core / legacy item';
}

function computeRunOutForecast(params: {
  history: ResourceHistoryPoint[];
  purchased: number;
  used: number;
  utilizationPct: number;
  asOfDate: string;
  isLive: boolean;
}): ResourceForecast {
  const { history, purchased, used, utilizationPct, asOfDate, isLive } = params;
  const historyDays = history.length;

  if (purchased <= 0) {
    return {
      status: 'no_active_quota',
      historyDays,
      minimumHistoryDays: MINIMUM_FORECAST_HISTORY_DAYS,
      dailyGrowthPct: null,
      daysUntilFull: null,
      estimatedRunOutDate: null,
      message: 'No active purchased quota for this resource.',
    };
  }

  if (used >= purchased || utilizationPct >= 100) {
    return {
      status: 'exhausted',
      historyDays,
      minimumHistoryDays: MINIMUM_FORECAST_HISTORY_DAYS,
      dailyGrowthPct: null,
      daysUntilFull: 0,
      estimatedRunOutDate: asOfDate,
      message: 'Quota already reached or exceeded. Upgrade recommended.',
    };
  }

  if (historyDays < MINIMUM_FORECAST_HISTORY_DAYS) {
    return {
      status: 'insufficient_history',
      historyDays,
      minimumHistoryDays: MINIMUM_FORECAST_HISTORY_DAYS,
      dailyGrowthPct: null,
      daysUntilFull: null,
      estimatedRunOutDate: null,
      message: `Not enough usage history to estimate a run-out date (${historyDays} of ${MINIMUM_FORECAST_HISTORY_DAYS} daily data points recorded).`,
    };
  }

  // Ordinary least-squares regression on utilizationPct vs day index over the latest up to 30 points
  const sample = history.slice(-30);
  const n = sample.length;
  const t0 = Date.parse(`${sample[0].date}T00:00:00Z`);
  const xs = sample.map((p) => (Date.parse(`${p.date}T00:00:00Z`) - t0) / 86_400_000);
  const ys = sample.map((p) => (purchased > 0 ? (p.used / purchased) * 100 : p.utilizationPct));

  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;

  let cov = 0;
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    cov += dx * (ys[i] - meanY);
    variance += dx * dx;
  }

  const slope = variance > 0 ? cov / variance : 0;

  if (!Number.isFinite(slope) || slope <= MIN_POSITIVE_SLOPE_PCT_PER_DAY) {
    return {
      status: 'stable_or_declining',
      historyDays,
      minimumHistoryDays: MINIMUM_FORECAST_HISTORY_DAYS,
      dailyGrowthPct: round(slope, 3),
      daysUntilFull: null,
      estimatedRunOutDate: null,
      message: `Recent ${isLive ? 'live' : 'sample'} trend is flat or declining; no run-out date projected.`,
    };
  }

  const remainingPct = Math.max(0, 100 - utilizationPct);
  const daysUntilFull = Math.max(1, Math.ceil(remainingPct / slope));
  const lastDateMs = Date.parse(`${asOfDate}T00:00:00Z`);
  const runOutDate = new Date(lastDateMs + daysUntilFull * 86_400_000).toISOString().slice(0, 10);

  return {
    status: 'projected',
    historyDays,
    minimumHistoryDays: MINIMUM_FORECAST_HISTORY_DAYS,
    dailyGrowthPct: round(slope, 3),
    daysUntilFull,
    estimatedRunOutDate: runOutDate,
    message: `At ~+${round(slope, 2)}%/day (${isLive ? 'live' : 'sample'} trend), estimated to reach 100% in ~${daysUntilFull} day(s) (${runOutDate}).`,
  };
}

export function getCustomerResourceDashboard(
  db: Database.Database,
  customerId: string,
  options: { windowDays?: number; todayIso?: string } = {}
): CustomerResourceDashboardPayload | null {
  const customer = db
    .prepare(
      `SELECT id, organization_name, currency, tax_rate_pct, status, account_verification_status
       FROM customers
       WHERE id = ?`
    )
    .get(customerId) as
    | {
        id: string;
        organization_name: string;
        currency: string;
        tax_rate_pct: number;
        status: string;
        account_verification_status: string;
      }
    | undefined;

  if (!customer) return null;

  const rawWindow = Number(options.windowDays || 30);
  const windowDays = rawWindow === 7 || rawWindow === 90 || rawWindow === 180 ? rawWindow : 30;
  const asOfDate = options.todayIso && /^\d{4}-\d{2}-\d{2}$/.test(options.todayIso)
    ? options.todayIso
    : new Date().toISOString().slice(0, 10);

  const subRows = db
    .prepare(
      `SELECT s.id, s.product_id, s.billing_cycle, s.monthly_recurring_usd, s.status,
              s.started_at, s.renews_at,
              p.name as product_name, p.category as product_category, p.monthly_fee_usd
       FROM subscriptions s
       JOIN products p ON p.id = s.product_id
       WHERE s.customer_id = ?
       ORDER BY s.renews_at ASC, s.id ASC`
    )
    .all(customerId) as Array<{
    id: string;
    product_id: string;
    billing_cycle: string;
    monthly_recurring_usd: number;
    status: string;
    started_at: string;
    renews_at: string;
    product_name: string;
    product_category: string;
    monthly_fee_usd: number;
  }>;

  const subscriptions: SubscriptionOverviewRow[] = [];
  const activePurchasedByType: Record<CoreResourceType, number> = { cpu: 0, ram: 0, storage: 0, connectivity: 0 };
  const expiredPurchasedByType: Record<CoreResourceType, number> = { cpu: 0, ram: 0, storage: 0, connectivity: 0 };
  const activeSubIdsByType: Record<CoreResourceType, Set<string>> = {
    cpu: new Set(),
    ram: new Set(),
    storage: new Set(),
    connectivity: new Set(),
  };
  const expiredSubIdsByType: Record<CoreResourceType, Set<string>> = {
    cpu: new Set(),
    ram: new Set(),
    storage: new Set(),
    connectivity: new Set(),
  };
  const activeExpiryByType: Record<CoreResourceType, string[]> = { cpu: [], ram: [], storage: [], connectivity: [] };
  const expiredExpiryByType: Record<CoreResourceType, string[]> = { cpu: [], ram: [], storage: [], connectivity: [] };

  for (const row of subRows) {
    // Legacy token API subscriptions are excluded from core hardware resource quotas
    const isTokenProduct =
      row.product_id === 'prod_payg' ||
      /token/i.test(row.product_category || '');

    const parsed = isTokenProduct
      ? {}
      : parsePackageResources({
          id: row.product_id,
          name: row.product_name,
          category: row.product_category,
        });

    const baseFee = Number(row.monthly_fee_usd || 0);
    const recurring = Number(row.monthly_recurring_usd || 0);
    const quantityMultiplier = baseFee > 0 && recurring > 0 ? Math.max(1, Math.round(recurring / baseFee)) : 1;
    const isExpired =
      row.status === 'cancelled' ||
      (Boolean(row.renews_at) && row.renews_at.slice(0, 10) < asOfDate);

    if (!isTokenProduct) {
      subscriptions.push({
        id: row.id,
        productId: row.product_id,
        productName: row.product_name,
        category: row.product_category,
        status: isExpired && row.status !== 'cancelled' ? 'expired' : row.status,
        billingCycle: row.billing_cycle,
        monthlyPriceEtb: round(recurring, 2),
        startedAt: row.started_at,
        renewsAt: row.renews_at,
        isExpired,
        quantityMultiplier,
        resourcesSummary: formatResourcesSummary(parsed, quantityMultiplier),
      });

      for (const rType of ['cpu', 'ram', 'storage', 'connectivity'] as CoreResourceType[]) {
        const cap = parsed[rType];
        if (!cap || cap <= 0) continue;
        const totalCap = cap * quantityMultiplier;
        if (isExpired) {
          expiredPurchasedByType[rType] += totalCap;
          expiredSubIdsByType[rType].add(row.id);
          if (row.renews_at) expiredExpiryByType[rType].push(row.renews_at.slice(0, 10));
        } else if (row.status === 'active' || row.status === 'past_due' || row.status === 'trial') {
          activePurchasedByType[rType] += totalCap;
          activeSubIdsByType[rType].add(row.id);
          if (row.renews_at) activeExpiryByType[rType].push(row.renews_at.slice(0, 10));
        }
      }
    }
  }

  // Pull daily resource telemetry for core 4 types
  const liveUsageCount = (db.prepare(
    "SELECT COUNT(*) AS count FROM subscription_resource_usage_daily WHERE customer_id = ? AND source_kind = 'live'"
  ).get(customerId) as { count: number }).count;
  const sampleUsageCount = (db.prepare(
    "SELECT COUNT(*) AS count FROM subscription_resource_usage_daily WHERE customer_id = ? AND source_kind = 'sample'"
  ).get(customerId) as { count: number }).count;
  const usageSourceKind = liveUsageCount > 0 ? 'live' : 'sample';
  const usageRows = db
    .prepare(
      `SELECT subscription_id, resource_type, resource_capacity, unit, utilization_pct, usage_date
       FROM subscription_resource_usage_daily
       WHERE customer_id = ?
         AND source_kind = ?
         AND usage_date >= date(?, '-180 days')
         AND resource_type IN ('cpu', 'ram', 'storage', 'connectivity')
       ORDER BY usage_date ASC, subscription_id ASC`
    )
    .all(customerId, usageSourceKind, asOfDate) as Array<{
    subscription_id: string;
    resource_type: CoreResourceType;
    resource_capacity: number;
    unit: string;
    utilization_pct: number;
    usage_date: string;
  }>;

  const groupedByType: Record<CoreResourceType, Map<string, { capacity: number; used: number }>> = {
    cpu: new Map(),
    ram: new Map(),
    storage: new Map(),
    connectivity: new Map(),
  };

  for (const row of usageRows) {
    const rType = row.resource_type;
    const capNorm = normalizeUnitValue(rType, row.resource_capacity, row.unit);
    const usedNorm = (capNorm * Number(row.utilization_pct || 0)) / 100;
    const dayKey = String(row.usage_date).slice(0, 10);
    const prev = groupedByType[rType].get(dayKey) || { capacity: 0, used: 0 };
    groupedByType[rType].set(dayKey, {
      capacity: prev.capacity + capNorm,
      used: prev.used + usedNorm,
    });
  }

  const alerts: CustomerResourceDashboardPayload['alerts'] = [];
  let hasUsageData = false;

  const resources: CustomerResourceSummary[] = (['cpu', 'ram', 'storage', 'connectivity'] as CoreResourceType[]).map(
    (resourceType) => {
      const meta = RESOURCE_META[resourceType];
      const purchased = round(activePurchasedByType[resourceType], 2);
      const expiredPurchased = round(expiredPurchasedByType[resourceType], 2);
      const activeSubscriptionCount = activeSubIdsByType[resourceType].size;
      const expiredSubscriptionCount = expiredSubIdsByType[resourceType].size;

      const sortedDays = Array.from(groupedByType[resourceType].entries()).sort((a, b) => a[0].localeCompare(b[0]));
      if (sortedDays.length > 0) hasUsageData = true;

      const allHistory: ResourceHistoryPoint[] = sortedDays.map(([date, agg]) => {
        const cap = round(agg.capacity, 2);
        const used = round(agg.used, 2);
        const pct = cap > 0 ? round((used / cap) * 100, 1) : 0;
        return { date, used, capacity: cap, utilizationPct: pct };
      });

      const windowedHistory = allHistory.slice(-windowDays);
      const latestPoint = allHistory.length > 0 ? allHistory[allHistory.length - 1] : null;
      const allocated = latestPoint ? latestPoint.capacity : 0;
      const used = latestPoint ? latestPoint.used : 0;

      // Determine effective quota basis for utilization and over-quota checks
      const quotaBasis = purchased > 0 ? purchased : allocated > 0 ? allocated : 0;
      const overage = quotaBasis > 0 && used > quotaBasis ? round(used - quotaBasis, 2) : 0;
      const remaining = quotaBasis > 0 ? round(Math.max(0, quotaBasis - used), 2) : 0;
      const utilizationPct = quotaBasis > 0 ? round((used / quotaBasis) * 100, 1) : 0;

      const activeExpiries = activeExpiryByType[resourceType].sort();
      const expiredExpiries = expiredExpiryByType[resourceType].sort();
      const isExpired = purchased === 0 && expiredPurchased > 0;
      const expiryDate = activeExpiries[0] || expiredExpiries[expiredExpiries.length - 1] || null;

      let alertLevel: ResourceAlertLevel = 'none';
      let alertMessage: string | null = null;

      if (isExpired) {
        alertLevel = 'expired';
        alertMessage = `Subscription expired on ${expiryDate || 'past date'}. Renew to restore active quota.`;
        alerts.push({
          resourceType,
          level: 'expired',
          title: `${meta.label} subscription expired`,
          message: alertMessage,
        });
      } else if (overage > 0 || utilizationPct > 100) {
        alertLevel = 'over_quota';
        alertMessage = `${meta.label} usage (${used} ${meta.displayUnit}) exceeds purchased quota (${quotaBasis} ${meta.displayUnit}) by ${overage} ${meta.displayUnit}.`;
        alerts.push({
          resourceType,
          level: 'over_quota',
          title: `${meta.label} over quota`,
          message: alertMessage,
        });
      } else if (quotaBasis > 0 && utilizationPct >= 95) {
        alertLevel = 'critical';
        alertMessage = `${meta.label} is at ${utilizationPct}% — above the 95% critical threshold.`;
        alerts.push({
          resourceType,
          level: 'critical',
          title: `${meta.label} critical usage (${utilizationPct}%)`,
          message: alertMessage,
        });
      } else if (quotaBasis > 0 && utilizationPct >= 80) {
        alertLevel = 'warning';
        alertMessage = `${meta.label} is at ${utilizationPct}% — above the 80% warning threshold.`;
        alerts.push({
          resourceType,
          level: 'warning',
          title: `${meta.label} approaching capacity (${utilizationPct}%)`,
          message: alertMessage,
        });
      } else if (purchased > 0 && used === 0) {
        alertLevel = 'zero_usage';
        alertMessage = `No usage recorded yet for this active ${meta.label} quota.`;
      } else if (quotaBasis > 0) {
        alertLevel = 'healthy';
      }

      const forecast = computeRunOutForecast({
        history: allHistory,
        purchased: quotaBasis,
        used,
        utilizationPct,
        asOfDate: latestPoint?.date || asOfDate,
        isLive: liveUsageCount > 0,
      });
      const recentWeek = allHistory.slice(-7);
      const recentMonth = allHistory.slice(-30);
      const recentLiveUsage =
        latestPoint !== null &&
        latestPoint.date >= new Date(Date.parse(`${asOfDate}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
      const weeklyUsed = round(recentWeek.reduce((sum, point) => sum + point.used, 0), 2);
      const monthlyUsed = round(recentMonth.reduce((sum, point) => sum + point.used, 0), 2);
      let recommendation: CustomerResourceSummary['recommendation'];
      if (purchased <= 0) {
        recommendation = {
          direction: 'no_active_quota',
          reason: 'No active purchased quota is available to compare against usage.',
        };
      } else if (liveUsageCount === 0 || allHistory.length < 30 || !recentLiveUsage) {
        recommendation = {
          direction: 'insufficient_data',
          reason: liveUsageCount === 0
            ? 'Package suggestions need at least 30 daily points of live usage; no live telemetry is recorded.'
            : !recentLiveUsage
              ? 'Package suggestions are paused because the latest live measurement is more than 7 days old.'
              : `Package suggestions need at least 30 daily points of live usage; ${allHistory.length} live daily points are recorded.`,
        };
      } else {
        const recent30 = allHistory.slice(-30);
        const averageUtilization =
          recent30.reduce((sum, point) => sum + point.utilizationPct, 0) / recent30.length;
        const peakUtilization = Math.max(...recent30.map((point) => point.utilizationPct));
        if (
          utilizationPct >= 85 ||
          averageUtilization >= 80 ||
          (forecast.status === 'projected' && forecast.daysUntilFull !== null && forecast.daysUntilFull <= 30)
        ) {
          recommendation = {
            direction: 'upgrade',
            reason: `Live usage averages ${round(averageUtilization, 1)}% over 30 days (peak ${round(peakUtilization, 1)}%); review a larger ${meta.label} package.`,
          };
        } else if (
          averageUtilization <= 25 &&
          peakUtilization <= 40 &&
          forecast.status === 'stable_or_declining'
        ) {
          recommendation = {
            direction: 'downgrade',
            reason: `Live usage averages ${round(averageUtilization, 1)}% over 30 days and remains below 40% at peak; review whether a smaller ${meta.label} package fits.`,
          };
        } else {
          recommendation = {
            direction: 'maintain',
            reason: 'Recent live usage supports the current package; no change is suggested.',
          };
        }
      }

      return {
        resourceType,
        label: meta.label,
        unit: meta.displayUnit,
        purchased,
        expiredPurchased,
        allocated,
        used,
        remaining,
        overage,
        utilizationPct,
        expiryDate,
        isExpired,
        expiredSubscriptionCount,
        activeSubscriptionCount,
        alertLevel,
        alertMessage,
        forecast,
        history: windowedHistory,
        weeklyUsed,
        monthlyUsed,
        recommendation,
        lastUpdatedDate: latestPoint?.date || null,
      };
    }
  );

  const expiredSubscriptions = subscriptions.filter((s) => s.isExpired);

  return {
    customer: {
      id: customer.id,
      organizationName: customer.organization_name,
      currency: customer.currency,
      taxRatePct: customer.tax_rate_pct,
      status: customer.status,
      accountVerificationStatus: customer.account_verification_status,
    },
    asOfDate,
    windowDays,
    dataSource: {
      mode: liveUsageCount > 0 ? 'live_data' : sampleUsageCount > 0 ? 'sample_data' : 'no_data',
      label: liveUsageCount > 0 ? 'Live usage data' : sampleUsageCount > 0 ? 'Sample data' : 'No usage data',
      sourceTable: 'subscription_resource_usage_daily',
      isLive: liveUsageCount > 0,
      note: liveUsageCount > 0
        ? 'Usage history and forecasts use live metering records. Package-change suggestions require at least 30 daily data points per resource.'
        : sampleUsageCount > 0
          ? 'Usage figures, history charts, and trend forecasts come from seeded sample telemetry. Package-change suggestions are disabled until live metering is recorded.'
          : 'No resource usage measurements are available yet. Forecasts and package-change suggestions need live metering data.',
    },
    resources,
    alerts,
    subscriptions,
    expiredSubscriptions,
    summary: {
      activeSubscriptions: subscriptions.filter((s) => !s.isExpired).length,
      expiredSubscriptions: expiredSubscriptions.length,
      warningAlerts: alerts.filter((a) => a.level === 'warning').length,
      criticalAlerts: alerts.filter((a) => a.level === 'critical' || a.level === 'over_quota').length,
      overQuotaCount: resources.filter((r) => r.alertLevel === 'over_quota').length,
      hasUsageData,
    },
  };
}
