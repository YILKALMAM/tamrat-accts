import type Database from 'better-sqlite3';
import type { AuthContext } from '../middleware/auth';
import { recordAuditEvent } from './audit';

type ResourceType = 'cpu' | 'ram' | 'storage' | 'connectivity';

const ALLOWED_UNITS: Record<ResourceType, Set<string>> = {
  cpu: new Set(['vcpu', 'core', 'cores']),
  ram: new Set(['gb', 'mb', 'tb']),
  storage: new Set(['tb', 'gb', 'pb']),
  connectivity: new Set(['mbps', 'gbps', 'kbps']),
};

export class ResourceUsageIngestionError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = 'ResourceUsageIngestionError';
  }
}

export function recordLiveResourceUsage(
  db: Database.Database,
  input: {
    customerId: unknown;
    subscriptionId: unknown;
    resourceType: unknown;
    resourceCapacity: unknown;
    unit: unknown;
    utilizationPct: unknown;
    usageDate: unknown;
    auth: AuthContext;
    ipAddress?: string;
    nowIso?: string;
  }
) {
  const customerId = typeof input.customerId === 'string' ? input.customerId.trim() : '';
  const subscriptionId = typeof input.subscriptionId === 'string' ? input.subscriptionId.trim() : '';
  const resourceType = input.resourceType as ResourceType;
  const unit = typeof input.unit === 'string' ? input.unit.trim() : '';
  const usageDate = typeof input.usageDate === 'string' ? input.usageDate : '';
  const capacity = Number(input.resourceCapacity);
  const utilizationPct = Number(input.utilizationPct);
  const nowIso = input.nowIso || new Date().toISOString();
  if (!customerId || !subscriptionId) {
    throw new ResourceUsageIngestionError('customerId and subscriptionId are required.', 400, 'IDENTIFIERS_REQUIRED');
  }
  if (!['cpu', 'ram', 'storage', 'connectivity'].includes(resourceType)) {
    throw new ResourceUsageIngestionError('Unsupported core resource type.', 400, 'INVALID_RESOURCE_TYPE');
  }
  if (!ALLOWED_UNITS[resourceType].has(unit.toLowerCase())) {
    throw new ResourceUsageIngestionError('Unit does not match the resource type.', 400, 'INVALID_RESOURCE_UNIT');
  }
  if (!Number.isFinite(capacity) || capacity <= 0 || capacity > 1_000_000_000) {
    throw new ResourceUsageIngestionError('Resource capacity must be positive and within range.', 400, 'INVALID_CAPACITY');
  }
  if (!Number.isFinite(utilizationPct) || utilizationPct < 0 || utilizationPct > 100) {
    throw new ResourceUsageIngestionError('utilizationPct must be between 0 and 100.', 400, 'INVALID_UTILIZATION');
  }
  const dateValue = Date.parse(`${usageDate}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(usageDate) ||
    !Number.isFinite(dateValue) ||
    new Date(dateValue).toISOString().slice(0, 10) !== usageDate ||
    usageDate > nowIso.slice(0, 10) ||
    dateValue < Date.parse(`${nowIso.slice(0, 10)}T00:00:00.000Z`) - 365 * 86_400_000
  ) {
    throw new ResourceUsageIngestionError('usageDate must be a valid date within the last 365 days.', 400, 'INVALID_USAGE_DATE');
  }
  const subscription = db.prepare(
    `SELECT id, customer_id, product_id FROM subscriptions
     WHERE id = ? AND customer_id = ? AND status IN ('active', 'past_due', 'trial')`
  ).get(subscriptionId, customerId) as { id: string; customer_id: string; product_id: string } | undefined;
  if (!subscription) {
    throw new ResourceUsageIngestionError('Active subscription not found for this customer.', 404, 'SUBSCRIPTION_NOT_FOUND');
  }

  db.prepare(
    `INSERT INTO subscription_resource_usage_daily (
       subscription_id, customer_id, package_id, resource_type, resource_capacity,
       unit, utilization_pct, usage_date, source_kind
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live')
     ON CONFLICT(subscription_id, resource_type, usage_date) DO UPDATE SET
       customer_id = excluded.customer_id,
       package_id = excluded.package_id,
       resource_capacity = excluded.resource_capacity,
       unit = excluded.unit,
       utilization_pct = excluded.utilization_pct,
       source_kind = 'live'`
  ).run(
    subscription.id,
    customerId,
    subscription.product_id,
    resourceType,
    capacity,
    unit,
    utilizationPct,
    usageDate
  );
  recordAuditEvent(db, {
    actorUserId: input.auth.userId,
    actorEmail: input.auth.email,
    actorRole: input.auth.roleName,
    action: 'LIVE_RESOURCE_USAGE_RECORDED',
    resourceType: 'subscription_resource_usage',
    resourceId: `${subscription.id}:${resourceType}:${usageDate}`,
    details: {
      customerId,
      subscriptionId,
      resourceType,
      resourceCapacity: capacity,
      unit,
      utilizationPct,
      usageDate,
    },
    ipAddress: input.ipAddress,
  });
  return {
    customerId,
    subscriptionId,
    resourceType,
    resourceCapacity: capacity,
    unit,
    utilizationPct,
    usageDate,
    source: 'live' as const,
  };
}
