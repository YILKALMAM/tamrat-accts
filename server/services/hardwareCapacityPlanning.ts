import type Database from 'better-sqlite3';

export type CapacityResourceType = 'cpu' | 'ram' | 'storage' | 'connectivity';

export interface HardwareCapacityForecast {
  horizon: '7d' | '30d' | '90d';
  asOf: string;
  resources: Array<{
    resourceType: CapacityResourceType;
    label: string;
    unit: string;
    capacity: number;
    used: number;
    utilizationPct: number;
    forecastUsed: number;
    forecastUtilizationPct: number;
    projectedShortfall: number;
    status: 'green' | 'yellow' | 'red';
  }>;
  recommendations: Array<{
    priority: 'high' | 'medium' | 'low';
    resourceType: CapacityResourceType;
    action: string;
    quantity: number;
    estimatedMonthlyEtb: number;
  }>;
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function getTelemetryForecast(
  db: Database.Database,
  resourceType: CapacityResourceType,
  horizonDays: number
): { capacity: number; used: number; utilizationPct: number; forecastUsed: number; forecastUtilizationPct: number } | null {
  const table = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'subscription_resource_usage_daily'")
    .get();
  if (!table) return null;

  const latestRows = db.prepare(`
    SELECT ru.resource_capacity, ru.utilization_pct
    FROM subscription_resource_usage_daily ru
    JOIN subscriptions s ON s.id = ru.subscription_id
    WHERE ru.resource_type = ?
      AND s.status IN ('active', 'past_due')
      AND ru.usage_date = (
        SELECT MAX(latest.usage_date)
        FROM subscription_resource_usage_daily latest
        WHERE latest.subscription_id = ru.subscription_id
          AND latest.resource_type = ru.resource_type
      )
  `).all(resourceType) as Array<{ resource_capacity: number; utilization_pct: number }>;
  if (latestRows.length === 0) return null;

  const capacity = latestRows.reduce((total, row) => total + Number(row.resource_capacity), 0);
  if (capacity <= 0) return null;
  const utilizationPct = latestRows.reduce(
    (total, row) => total + Number(row.resource_capacity) * Number(row.utilization_pct),
    0
  ) / capacity;
  const latestDate = db.prepare(`
    SELECT MAX(usage_date) as usage_date
    FROM subscription_resource_usage_daily
    WHERE resource_type = ?
  `).get(resourceType) as { usage_date: string | null };
  if (!latestDate.usage_date) return null;

  const dailyRows = db.prepare(`
    SELECT ru.usage_date as day,
           SUM(ru.resource_capacity * ru.utilization_pct) / SUM(ru.resource_capacity) as utilization_pct
    FROM subscription_resource_usage_daily ru
    JOIN subscriptions s ON s.id = ru.subscription_id
    WHERE ru.resource_type = ?
      AND s.status IN ('active', 'past_due')
      AND ru.usage_date >= date(?, '-28 days')
    GROUP BY ru.usage_date
    ORDER BY ru.usage_date
  `).all(resourceType, latestDate.usage_date) as Array<{ day: string; utilization_pct: number }>;

  const latestTimestamp = Date.parse(`${latestDate.usage_date}T00:00:00Z`);
  const recentRows = dailyRows.filter((row) =>
    (latestTimestamp - Date.parse(`${row.day}T00:00:00Z`)) / 86400_000 < 14
  );
  const priorRows = dailyRows.filter((row) => {
    const daysAgo = (latestTimestamp - Date.parse(`${row.day}T00:00:00Z`)) / 86400_000;
    return daysAgo >= 14 && daysAgo < 28;
  });
  const recentAverage = recentRows.length > 0
    ? recentRows.reduce((total, row) => total + Number(row.utilization_pct), 0) / recentRows.length
    : utilizationPct;
  const priorAverage = priorRows.length > 0
    ? priorRows.reduce((total, row) => total + Number(row.utilization_pct), 0) / priorRows.length
    : recentAverage;
  const dailyGrowthPoints = Math.max(-0.75, Math.min(0.75, (recentAverage - priorAverage) / 14));
  const forecastUtilizationPct = Math.max(0, Math.min(100, utilizationPct + dailyGrowthPoints * horizonDays));
  return {
    capacity,
    used: capacity * utilizationPct / 100,
    utilizationPct,
    forecastUsed: capacity * forecastUtilizationPct / 100,
    forecastUtilizationPct,
  };
}

export function generateHardwareCapacityForecast(
  db: Database.Database,
  horizon: '7d' | '30d' | '90d' = '30d'
): HardwareCapacityForecast {
  const clusters = db.prepare('SELECT * FROM gpu_resources').all() as Array<{
    cpu_capacity_cores: number;
    ram_capacity_gb: number;
    storage_capacity_tb: number;
    storage_available_tb: number;
    cpu_utilization_pct: number;
    ram_utilization_pct: number;
    storage_utilization_pct: number;
    network_capacity_gbps: number;
    network_used_gbps: number;
  }>;

  const usageRows = db.prepare(`
    SELECT date(created_at) as day, SUM(input_tokens + output_tokens) as tokens
    FROM api_usage_events
    WHERE created_at >= datetime('now', '-30 days')
    GROUP BY date(created_at)
    ORDER BY day ASC
  `).all() as Array<{ day: string; tokens: number }>;

  let growthRate = 0.004;
  if (usageRows.length >= 14) {
    const recent = usageRows.slice(-7).reduce((sum, r) => sum + r.tokens, 0) / 7;
    const prior = usageRows.slice(-14, -7).reduce((sum, r) => sum + r.tokens, 0) / 7;
    if (prior > 0) growthRate = Math.max(-0.02, Math.min(0.035, (recent - prior) / prior / 7));
  }

  const horizonDays = horizon === '7d' ? 7 : horizon === '30d' ? 30 : 90;
  const trendMultiplier = Math.pow(1 + growthRate, horizonDays);
  const sum = (field: string) =>
    clusters.reduce((total, row) => total + Number((row as unknown as Record<string, number>)[field] || 0), 0);
  const weightedUtilization = (field: string) => {
    if (clusters.length === 0) return 0;
    const average = clusters.reduce((total, row) => {
      const util = Number((row as unknown as Record<string, number>)[field] || 0);
      return total + util;
    }, 0) / clusters.length;
    return Math.max(0, Math.min(100, average));
  };

  const cpuCapacity = sum('cpu_capacity_cores');
  const ramCapacity = sum('ram_capacity_gb');
  const storageCapacity = sum('storage_capacity_tb');
  const networkCapacity = sum('network_capacity_gbps');
  const cpuUsed = cpuCapacity * weightedUtilization('cpu_utilization_pct') / 100;
  const ramUsed = ramCapacity * weightedUtilization('ram_utilization_pct') / 100;
  const storageUsed = storageCapacity * weightedUtilization('storage_utilization_pct') / 100;
  const networkUsed = sum('network_used_gbps');

  const resources: HardwareCapacityForecast['resources'] = [
    { resourceType: 'cpu', label: 'CPU', unit: 'cores', capacity: cpuCapacity, used: cpuUsed, utilizationPct: cpuCapacity ? cpuUsed / cpuCapacity * 100 : 0, forecastUsed: cpuUsed * trendMultiplier, forecastUtilizationPct: cpuCapacity ? cpuUsed * trendMultiplier / cpuCapacity * 100 : 0, projectedShortfall: 0, status: 'green' },
    { resourceType: 'ram', label: 'RAM', unit: 'GB', capacity: ramCapacity, used: ramUsed, utilizationPct: ramCapacity ? ramUsed / ramCapacity * 100 : 0, forecastUsed: ramUsed * trendMultiplier, forecastUtilizationPct: ramCapacity ? ramUsed * trendMultiplier / ramCapacity * 100 : 0, projectedShortfall: 0, status: 'green' },
    { resourceType: 'storage', label: 'Storage', unit: 'TB', capacity: storageCapacity, used: storageUsed, utilizationPct: storageCapacity ? storageUsed / storageCapacity * 100 : 0, forecastUsed: storageUsed * Math.pow(1 + growthRate * 1.25, horizonDays), forecastUtilizationPct: storageCapacity ? storageUsed * Math.pow(1 + growthRate * 1.25, horizonDays) / storageCapacity * 100 : 0, projectedShortfall: 0, status: 'green' },
    { resourceType: 'connectivity', label: 'Connectivity', unit: 'Gbps', capacity: networkCapacity, used: networkUsed, utilizationPct: networkCapacity ? networkUsed / networkCapacity * 100 : 0, forecastUsed: networkUsed * trendMultiplier, forecastUtilizationPct: networkCapacity ? networkUsed * trendMultiplier / networkCapacity * 100 : 0, projectedShortfall: 0, status: 'green' },
  ];

  for (const resource of resources) {
    const telemetry = getTelemetryForecast(db, resource.resourceType, horizonDays);
    if (telemetry) {
      resource.capacity = telemetry.capacity;
      resource.used = telemetry.used;
      resource.utilizationPct = telemetry.utilizationPct;
      resource.forecastUsed = telemetry.forecastUsed;
      resource.forecastUtilizationPct = telemetry.forecastUtilizationPct;
    }
  }

  const recommendations: HardwareCapacityForecast['recommendations'] = [];
  for (const resource of resources) {
    const forecast = resource.forecastUtilizationPct;
    if (forecast >= 90) resource.status = 'red';
    else if (forecast >= 75) resource.status = 'yellow';
    resource.projectedShortfall = Math.max(0, resource.forecastUsed - resource.capacity);
    if (resource.projectedShortfall > 0) {
      const quantity = resource.resourceType === 'storage'
        ? resource.projectedShortfall * 1.2
        : resource.projectedShortfall;
      const monthlyRate =
        resource.resourceType === 'cpu' ? 18 * 30 :
        resource.resourceType === 'ram' ? 0.04 * 720 :
        resource.resourceType === 'storage' ? 18 :
        45;
      recommendations.push({
        priority: forecast >= 90 ? 'high' : 'medium',
        resourceType: resource.resourceType,
        action: `Expand ${resource.label.toLowerCase()} capacity`,
        quantity: round(quantity),
        estimatedMonthlyEtb: round(quantity * monthlyRate),
      });
    }
  }

  return {
    horizon,
    asOf: new Date().toISOString(),
    resources: resources.map((resource) => ({
      ...resource,
      capacity: round(resource.capacity),
      used: round(resource.used),
      utilizationPct: round(resource.utilizationPct),
      forecastUsed: round(resource.forecastUsed),
      forecastUtilizationPct: round(resource.forecastUtilizationPct),
      projectedShortfall: round(resource.projectedShortfall),
    })),
    recommendations,
  };
}
