import type Database from 'better-sqlite3';
import { createId } from '../security/crypto';
import { createNotification, recordAuditEvent } from './audit';
import type { AuthContext } from '../middleware/auth';

export type CoreResourceType = 'cpu' | 'ram' | 'storage' | 'connectivity';
export type BillingCycle = 'monthly' | 'annual';

export const DEFAULT_QUOTE_TTL_HOURS = 48;
export const DEFAULT_RESERVATION_TTL_HOURS = 48;
export const DEFAULT_RESERVATION_TTL_MINUTES = DEFAULT_RESERVATION_TTL_HOURS * 60;
export const DEFAULT_VAT_RATE_PCT = 15.0;

export class CommerceError extends Error {
  statusCode: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(statusCode: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function roundMoney(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function roundQty(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function makeOrderNumber(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${datePart}-${rand}`;
}

export function getQuoteTtlHours(): number {
  const n = Number(process.env.QUOTE_TTL_HOURS);
  return Number.isFinite(n) && n >= 1 && n <= 720 ? Math.round(n) : DEFAULT_QUOTE_TTL_HOURS;
}

export function getReservationTtlMinutes(): number {
  const hours = Number(process.env.RESERVATION_TTL_HOURS);
  if (Number.isFinite(hours) && hours >= 1 && hours <= 720) {
    return Math.round(hours * 60);
  }
  const mins = Number(process.env.RESERVATION_TTL_MINUTES);
  if (Number.isFinite(mins) && mins >= 5 && mins <= 720 * 60) {
    return Math.round(mins);
  }
  return DEFAULT_RESERVATION_TTL_MINUTES;
}

/**
 * Seeds default sample pricing rules for the 5 core packages idempotently.
 * Prices are explicitly marked is_sample_data = 1 until updated by an admin.
 */
export function ensureCoreCatalogDefaults(db: Database.Database): void {
  const defaults: Array<{
    productId: string;
    cpu: number;
    ram: number;
    storage: number;
    connectivity: number;
    fallbackPrice: number;
  }> = [
    { productId: 'prod_et_pkg01', cpu: 4, ram: 8, storage: 0, connectivity: 0, fallbackPrice: 4500 },
    { productId: 'prod_et_pkg02', cpu: 16, ram: 64, storage: 0, connectivity: 0, fallbackPrice: 18000 },
    { productId: 'prod_et_pkg04', cpu: 0, ram: 0, storage: 1, connectivity: 0, fallbackPrice: 2200 },
    { productId: 'prod_et_pkg05', cpu: 0, ram: 0, storage: 10, connectivity: 0, fallbackPrice: 18500 },
    { productId: 'prod_et_pkg06', cpu: 0, ram: 0, storage: 0, connectivity: 100, fallbackPrice: 12000 },
  ];

  const findProduct = db.prepare('SELECT id, monthly_fee_usd FROM products WHERE id = ?');
  const upsertRule = db.prepare(
    `INSERT OR IGNORE INTO package_pricing_rules (
      product_id, cpu_cores, ram_gb, storage_tb, connectivity_mbps,
      unit_price_etb, vat_rate_pct, is_sample_data, is_orderable
    ) VALUES (?, ?, ?, ?, ?, ?, 15.0, 1, 1)`
  );

  for (const item of defaults) {
    const prod = findProduct.get(item.productId) as { id: string; monthly_fee_usd: number } | undefined;
    if (!prod) continue;
    const price = Number(prod.monthly_fee_usd) > 0 ? Number(prod.monthly_fee_usd) : item.fallbackPrice;
    upsertRule.run(
      item.productId,
      item.cpu,
      item.ram,
      item.storage,
      item.connectivity,
      roundMoney(price)
    );
  }
}

/**
 * Releases expired quotes and expired reservations (marking linked pending orders expired).
 * Must be called inside transactions before checking capacity or approving orders.
 */
export function expireStaleQuotesAndReservations(
  db: Database.Database,
  nowIso: string = new Date().toISOString()
): { expiredQuotes: number; expiredReservations: number; expiredOrders: number } {
  const quoteInfo = db
    .prepare(
      `UPDATE quotes
       SET status = 'expired'
       WHERE status = 'active' AND expires_at <= ?`
    )
    .run(nowIso);

  const staleOrderIds = db
    .prepare(
      `SELECT DISTINCT order_id
       FROM capacity_reservations
       WHERE status = 'active' AND expires_at <= ?
         AND NOT EXISTS (
           SELECT 1 FROM order_payments op
           WHERE op.order_id = capacity_reservations.order_id
             AND op.status = 'succeeded'
             AND op.receipt_review_status = 'pending'
         )`
    )
    .all(nowIso) as Array<{ order_id: string }>;

  const resInfo = db
    .prepare(
      `UPDATE capacity_reservations
       SET status = 'expired', released_at = ?, release_reason = 'reservation_expired'
       WHERE status = 'active' AND expires_at <= ?
         AND NOT EXISTS (
           SELECT 1 FROM order_payments op
           WHERE op.order_id = capacity_reservations.order_id
             AND op.status = 'succeeded'
             AND op.receipt_review_status = 'pending'
         )`
    )
    .run(nowIso, nowIso);

  let expiredOrders = 0;
  for (const row of staleOrderIds) {
    const ordInfo = db
      .prepare(
        `UPDATE orders
         SET status = 'expired', updated_at = ?
         WHERE id = ? AND status = 'pending_approval'`
      )
      .run(nowIso, row.order_id);
    if (ordInfo.changes > 0) {
      expiredOrders += 1;
      recordAuditEvent(db, {
        actorEmail: 'system@aacts.et',
        actorRole: 'System Scheduler',
        action: 'ORDER_RESERVATION_EXPIRED',
        resourceType: 'order',
        resourceId: row.order_id,
        details: { expiredAt: nowIso },
      });
    }
  }

  return {
    expiredQuotes: quoteInfo.changes,
    expiredReservations: resInfo.changes,
    expiredOrders,
  };
}

export interface CapacityPoolAvailability {
  id: string;
  resourceType: CoreResourceType;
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

export function getCapacityPoolsAvailability(
  db: Database.Database,
  options: { nowIso?: string; excludeOrderId?: string } = {}
): CapacityPoolAvailability[] {
  const nowIso = options.nowIso || new Date().toISOString();
  const pools = db
    .prepare('SELECT * FROM resource_capacity_pools ORDER BY id ASC')
    .all() as Array<{
    id: string;
    resource_type: CoreResourceType;
    label: string;
    unit: string;
    total_capacity: number;
    committed_capacity: number;
    is_sample_data: number;
    updated_by_email: string | null;
    updated_at: string;
  }>;

  const reservedStmt = options.excludeOrderId
    ? db.prepare(
        `SELECT COALESCE(SUM(quantity), 0) as total
         FROM capacity_reservations
         WHERE resource_type = ? AND status = 'active' AND expires_at > ? AND order_id != ?`
      )
    : db.prepare(
        `SELECT COALESCE(SUM(quantity), 0) as total
         FROM capacity_reservations
         WHERE resource_type = ? AND status = 'active' AND expires_at > ?`
      );

  return pools.map((p) => {
    const reservedRow = (
      options.excludeOrderId
        ? reservedStmt.get(p.resource_type, nowIso, options.excludeOrderId)
        : reservedStmt.get(p.resource_type, nowIso)
    ) as { total: number };
    const total = roundQty(Number(p.total_capacity));
    const committed = roundQty(Number(p.committed_capacity));
    const reserved = roundQty(Number(reservedRow?.total || 0));
    const available = roundQty(Math.max(0, total - committed - reserved));

    return {
      id: p.id,
      resourceType: p.resource_type,
      label: p.label,
      unit: p.unit,
      totalCapacity: total,
      committedCapacity: committed,
      reservedCapacity: reserved,
      availableCapacity: available,
      isSampleData: p.is_sample_data === 1,
      updatedByEmail: p.updated_by_email,
      updatedAt: p.updated_at,
    };
  });
}

function getPricingForCalculation(
  db: Database.Database,
  productId: string,
  quantity: number,
  billingCycle: BillingCycle
) {
  const row = db
    .prepare(
      `SELECT r.*, p.name as product_name, p.category, p.description
       FROM package_pricing_rules r
       JOIN products p ON p.id = r.product_id
       WHERE r.product_id = ?`
    )
    .get(productId) as any;

  if (!row) {
    throw new CommerceError(404, 'PACKAGE_NOT_FOUND', 'Requested infrastructure package was not found.');
  }
  if (!row.is_orderable) {
    throw new CommerceError(400, 'PACKAGE_NOT_ORDERABLE', 'This package is not currently available for ordering.');
  }

  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty) || qty < 1 || qty > 100) {
    throw new CommerceError(400, 'INVALID_QUANTITY', 'Quantity must be an integer between 1 and 100.');
  }

  const cycle: BillingCycle = billingCycle === 'annual' ? 'annual' : 'monthly';
  const months = cycle === 'annual' ? 12 : 1;
  const unitPriceEtb = roundMoney(Number(row.unit_price_etb));
  const vatRatePct = roundMoney(Number(row.vat_rate_pct ?? DEFAULT_VAT_RATE_PCT));
  const subtotalEtb = roundMoney(unitPriceEtb * qty * months);
  const vatAmountEtb = roundMoney((subtotalEtb * vatRatePct) / 100);
  const totalEtb = roundMoney(subtotalEtb + vatAmountEtb);

  const requiredResources: Array<{ resourceType: CoreResourceType; quantity: number }> = [];
  if (Number(row.cpu_cores) > 0) requiredResources.push({ resourceType: 'cpu', quantity: roundQty(Number(row.cpu_cores) * qty) });
  if (Number(row.ram_gb) > 0) requiredResources.push({ resourceType: 'ram', quantity: roundQty(Number(row.ram_gb) * qty) });
  if (Number(row.storage_tb) > 0) requiredResources.push({ resourceType: 'storage', quantity: roundQty(Number(row.storage_tb) * qty) });
  if (Number(row.connectivity_mbps) > 0) requiredResources.push({ resourceType: 'connectivity', quantity: roundQty(Number(row.connectivity_mbps) * qty) });

  return {
    productId: row.product_id as string,
    productName: row.product_name as string,
    category: row.category as string,
    quantity: qty,
    billingCycle: cycle,
    months,
    unitPriceEtb,
    subtotalEtb,
    vatRatePct,
    vatAmountEtb,
    totalEtb,
    priceIsSampleData: row.is_sample_data === 1,
    requiredResources,
    cpuCores: roundQty(Number(row.cpu_cores) * qty),
    ramGb: roundQty(Number(row.ram_gb) * qty),
    storageTb: roundQty(Number(row.storage_tb) * qty),
    connectivityMbps: roundQty(Number(row.connectivity_mbps) * qty),
  };
}

function assertCapacityAvailable(
  pools: CapacityPoolAvailability[],
  required: Array<{ resourceType: CoreResourceType; quantity: number }>
): void {
  const byType = new Map(pools.map((p) => [p.resourceType, p]));
  for (const req of required) {
    const pool = byType.get(req.resourceType);
    if (!pool || pool.availableCapacity + 1e-6 < req.quantity) {
      throw new CommerceError(
        409,
        'INSUFFICIENT_CAPACITY',
        `Insufficient ${pool?.label || req.resourceType}: requested ${req.quantity} ${pool?.unit || ''}, available ${pool?.availableCapacity ?? 0} ${pool?.unit || ''}.`,
        {
          resourceType: req.resourceType,
          requested: req.quantity,
          available: pool?.availableCapacity ?? 0,
          unit: pool?.unit || '',
        }
      );
    }
  }
}

export function getCatalogOverview(db: Database.Database, options: { nowIso?: string } = {}) {
  ensureCoreCatalogDefaults(db);
  const nowIso = options.nowIso || new Date().toISOString();
  expireStaleQuotesAndReservations(db, nowIso);

  const pools = getCapacityPoolsAvailability(db, { nowIso });
  const byType = new Map(pools.map((p) => [p.resourceType, p]));

  const rows = db
    .prepare(
      `SELECT r.*, p.name, p.category, p.description
       FROM package_pricing_rules r
       JOIN products p ON p.id = r.product_id
       ORDER BY r.unit_price_etb ASC`
    )
    .all() as any[];

  const packages = rows.map((row) => {
    const unitPriceEtb = roundMoney(Number(row.unit_price_etb));
    const vatRatePct = roundMoney(Number(row.vat_rate_pct ?? DEFAULT_VAT_RATE_PCT));
    const monthlyVatEtb = roundMoney((unitPriceEtb * vatRatePct) / 100);
    const monthlyTotalEtb = roundMoney(unitPriceEtb + monthlyVatEtb);

    const maxCounts: number[] = [];
    if (Number(row.cpu_cores) > 0) {
      maxCounts.push(Math.floor((byType.get('cpu')?.availableCapacity || 0) / Number(row.cpu_cores)));
    }
    if (Number(row.ram_gb) > 0) {
      maxCounts.push(Math.floor((byType.get('ram')?.availableCapacity || 0) / Number(row.ram_gb)));
    }
    if (Number(row.storage_tb) > 0) {
      maxCounts.push(Math.floor((byType.get('storage')?.availableCapacity || 0) / Number(row.storage_tb)));
    }
    if (Number(row.connectivity_mbps) > 0) {
      maxCounts.push(Math.floor((byType.get('connectivity')?.availableCapacity || 0) / Number(row.connectivity_mbps)));
    }
    const maxOrderableUnits = maxCounts.length > 0 ? Math.max(0, Math.min(...maxCounts)) : 0;

    return {
      productId: row.product_id,
      name: row.name,
      category: row.category,
      description: row.description,
      cpuCores: Number(row.cpu_cores),
      ramGb: Number(row.ram_gb),
      storageTb: Number(row.storage_tb),
      connectivityMbps: Number(row.connectivity_mbps),
      unitPriceEtb,
      vatRatePct,
      monthlyVatEtb,
      monthlyTotalEtb,
      isOrderable: row.is_orderable === 1,
      isSampleData: row.is_sample_data === 1,
      maxOrderableUnits,
      updatedByEmail: row.updated_by_email,
      updatedAt: row.updated_at,
    };
  });

  const hasSamplePricing = packages.some((p) => p.isSampleData);
  const hasSampleCapacity = pools.some((p) => p.isSampleData);

  return {
    currency: 'ETB',
    vatRatePct: DEFAULT_VAT_RATE_PCT,
    quoteTtlHours: getQuoteTtlHours(),
    reservationTtlMinutes: getReservationTtlMinutes(),
    packages,
    capacityPools: pools,
    dataLabels: {
      hasSamplePricing,
      hasSampleCapacity,
      note:
        hasSamplePricing || hasSampleCapacity
          ? 'Items marked "Sample" use seeded placeholder figures until an administrator updates them.'
          : 'All pricing and capacity pool totals have been confirmed by an administrator.',
    },
  };
}

export function createCustomerQuote(
  db: Database.Database,
  input: {
    customerId: string;
    productId: string;
    quantity: number;
    billingCycle?: BillingCycle;
    notes?: string;
    expiresInHours?: number;
    auth: AuthContext;
    ipAddress?: string;
    nowIso?: string;
  }
) {
  ensureCoreCatalogDefaults(db);
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ttlHours =
    Number.isFinite(input.expiresInHours) && Number(input.expiresInHours) > 0
      ? Number(input.expiresInHours)
      : getQuoteTtlHours();
  const expiresAt = new Date(nowMs + ttlHours * 3600_000).toISOString();

  const tx = db.transaction(() => {
    expireStaleQuotesAndReservations(db, nowIso);
    const calc = getPricingForCalculation(
      db,
      input.productId,
      input.quantity,
      input.billingCycle === 'annual' ? 'annual' : 'monthly'
    );

    const pools = getCapacityPoolsAvailability(db, { nowIso });
    assertCapacityAvailable(pools, calc.requiredResources);

    const quoteId = createId('quo');
    const quoteNumber = makeOrderNumber('QT');

    db.prepare(
      `INSERT INTO quotes (
        id, quote_number, customer_id, created_by_user_id, product_id, quantity,
        billing_cycle, months, unit_price_etb, subtotal_etb, vat_rate_pct, vat_amount_etb, total_etb,
        cpu_cores, ram_gb, storage_tb, connectivity_mbps, price_is_sample_data,
        status, expires_at, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run(
      quoteId,
      quoteNumber,
      input.customerId,
      input.auth.userId,
      calc.productId,
      calc.quantity,
      calc.billingCycle,
      calc.months,
      calc.unitPriceEtb,
      calc.subtotalEtb,
      calc.vatRatePct,
      calc.vatAmountEtb,
      calc.totalEtb,
      calc.cpuCores,
      calc.ramGb,
      calc.storageTb,
      calc.connectivityMbps,
      calc.priceIsSampleData ? 1 : 0,
      expiresAt,
      input.notes ? String(input.notes).trim().slice(0, 500) : null
    );

    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'QUOTE_CREATED',
      resourceType: 'quote',
      resourceId: quoteId,
      details: {
        quoteNumber,
        customerId: input.customerId,
        productId: calc.productId,
        quantity: calc.quantity,
        subtotalEtb: calc.subtotalEtb,
        vatAmountEtb: calc.vatAmountEtb,
        totalEtb: calc.totalEtb,
        expiresAt,
      },
      ipAddress: input.ipAddress,
    });

    return db.prepare('SELECT q.*, p.name as product_name FROM quotes q JOIN products p ON p.id = q.product_id WHERE q.id = ?').get(quoteId);
  });

  return tx.immediate();
}

export function createCustomerOrder(
  db: Database.Database,
  input: {
    customerId: string;
    quoteId?: string;
    productId?: string;
    quantity?: number;
    billingCycle?: BillingCycle;
    idempotencyKey: string;
    auth: AuthContext;
    ipAddress?: string;
    reservationTtlMinutes?: number;
    nowIso?: string;
  }
) {
  ensureCoreCatalogDefaults(db);
  const idemKey = String(input.idempotencyKey || '').trim().slice(0, 128);
  if (!idemKey) {
    throw new CommerceError(
      400,
      'IDEMPOTENCY_KEY_REQUIRED',
      'An idempotency key is required to prevent duplicate orders.'
    );
  }

  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const resTtlMin =
    Number.isFinite(input.reservationTtlMinutes) && Number(input.reservationTtlMinutes) > 0
      ? Number(input.reservationTtlMinutes)
      : getReservationTtlMinutes();
  const reservationExpiresAt = new Date(nowMs + resTtlMin * 60_000).toISOString();

  const tx = db.transaction((): any => {
    expireStaleQuotesAndReservations(db, nowIso);

    // 1. Idempotency check FIRST inside BEGIN IMMEDIATE
    const existingOrder = db
      .prepare(
        `SELECT o.*, p.name as product_name,
                op.provider as payment_provider, op.status as payment_status,
                op.receipt_review_status, op.amount_etb as payment_amount_etb,
                op.payment_reference, op.receipt_number, op.paid_at,
                op.reviewed_by_email as payment_reviewed_by_email,
                op.reviewed_at as payment_reviewed_at
         FROM orders o
         JOIN products p ON p.id = o.product_id
         LEFT JOIN order_payments op ON op.order_id = o.id
         WHERE o.customer_id = ? AND o.idempotency_key = ?`
      )
      .get(input.customerId, idemKey) as any;

    if (existingOrder) {
      const reservations = db
        .prepare('SELECT * FROM capacity_reservations WHERE order_id = ? ORDER BY resource_type ASC')
        .all(existingOrder.id);
      return { duplicate: true, order: existingOrder, reservations };
    }

    let productId = String(input.productId || '');
    let quantity = Number(input.quantity || 1);
    let billingCycle: BillingCycle = input.billingCycle === 'annual' ? 'annual' : 'monthly';
    let quoteRow: any = null;

    if (input.quoteId) {
      quoteRow = db.prepare('SELECT * FROM quotes WHERE id = ?').get(input.quoteId) as any;
      if (!quoteRow || quoteRow.customer_id !== input.customerId) {
        return {
          __commerceError: new CommerceError(404, 'QUOTE_NOT_FOUND', 'Resource not found.'),
        };
      }
      if (quoteRow.status === 'expired' || quoteRow.expires_at <= nowIso) {
        db.prepare("UPDATE quotes SET status = 'expired' WHERE id = ?").run(quoteRow.id);
        return {
          __commerceError: new CommerceError(
            409,
            'QUOTE_EXPIRED',
            'This quote has expired. Please request a new quote with current pricing.'
          ),
        };
      }
      if (quoteRow.status !== 'active') {
        return {
          __commerceError: new CommerceError(
            409,
            'QUOTE_NOT_ACTIVE',
            `This quote can no longer be converted (status: ${quoteRow.status}).`
          ),
        };
      }
      productId = quoteRow.product_id;
      quantity = quoteRow.quantity;
      billingCycle = quoteRow.billing_cycle;
    }

    // 2. ALWAYS recalculate price & 15% VAT on server from current admin pricing rules
    const calc = getPricingForCalculation(db, productId, quantity, billingCycle);
    const quoteTotalAtCreation = quoteRow ? roundMoney(Number(quoteRow.total_etb)) : null;
    const priceRecalculated =
      quoteTotalAtCreation !== null && Math.abs(quoteTotalAtCreation - calc.totalEtb) > 0.009 ? 1 : 0;

    // 3. Atomic capacity check inside BEGIN IMMEDIATE — impossible to double-sell
    const pools = getCapacityPoolsAvailability(db, { nowIso });
    assertCapacityAvailable(pools, calc.requiredResources);

    const orderId = createId('ord');
    const orderNumber = makeOrderNumber('ORD');
    const paymentId = createId('pay');

    db.prepare(
      `INSERT INTO orders (
        id, order_number, customer_id, quote_id, product_id, quantity,
        billing_cycle, months, unit_price_etb, subtotal_etb, vat_rate_pct, vat_amount_etb, total_etb,
        quote_total_at_creation_etb, price_recalculated, price_is_sample_data,
        status, idempotency_key, created_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?, ?, ?)`
    ).run(
      orderId,
      orderNumber,
      input.customerId,
      quoteRow ? quoteRow.id : null,
      calc.productId,
      calc.quantity,
      calc.billingCycle,
      calc.months,
      calc.unitPriceEtb,
      calc.subtotalEtb,
      calc.vatRatePct,
      calc.vatAmountEtb,
      calc.totalEtb,
      quoteTotalAtCreation,
      priceRecalculated,
      calc.priceIsSampleData ? 1 : 0,
      idemKey,
      input.auth.userId,
      nowIso,
      nowIso
    );

    db.prepare(
      `INSERT INTO order_payments (
        id, order_id, provider, status, receipt_review_status, amount_etb, currency, created_at, updated_at
      ) VALUES (?, ?, 'mock', 'awaiting_payment', 'not_submitted', ?, 'ETB', ?, ?)`
    ).run(paymentId, orderId, calc.totalEtb, nowIso, nowIso);

    const insertRes = db.prepare(
      `INSERT INTO capacity_reservations (
        id, order_id, customer_id, resource_type, quantity, status, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`
    );
    const createdReservations: any[] = [];
    for (const req of calc.requiredResources) {
      const resId = createId('rsv');
      insertRes.run(resId, orderId, input.customerId, req.resourceType, req.quantity, reservationExpiresAt, nowIso);
      createdReservations.push(db.prepare('SELECT * FROM capacity_reservations WHERE id = ?').get(resId));
    }

    if (quoteRow) {
      db.prepare("UPDATE quotes SET status = 'converted' WHERE id = ?").run(quoteRow.id);
    }

    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'ORDER_CREATED_AWAITING_PAYMENT',
      resourceType: 'order',
      resourceId: orderId,
      details: {
        orderNumber,
        customerId: input.customerId,
        quoteId: quoteRow?.id ?? null,
        productId: calc.productId,
        quantity: calc.quantity,
        subtotalEtb: calc.subtotalEtb,
        vatAmountEtb: calc.vatAmountEtb,
        totalEtb: calc.totalEtb,
        priceRecalculated: priceRecalculated === 1,
        reservationExpiresAt,
      },
      ipAddress: input.ipAddress,
    });

    createNotification(db, {
      customerId: input.customerId,
      alertType: 'order_awaiting_payment',
      severity: 'info',
      title: `Order Ready for Checkout: ${orderNumber}`,
      message: `${calc.productName} ×${calc.quantity} (${calc.totalEtb.toFixed(2)} ETB incl. ${calc.vatRatePct}% VAT). Complete the clearly labeled test checkout to submit the receipt for admin review. Capacity is reserved until ${reservationExpiresAt}.`,
    });

    const order = db
      .prepare('SELECT o.*, p.name as product_name FROM orders o JOIN products p ON p.id = o.product_id WHERE o.id = ?')
      .get(orderId);

    const payment = db.prepare('SELECT * FROM order_payments WHERE order_id = ?').get(orderId);
    return { duplicate: false, order, payment, reservations: createdReservations };
  });

  const outcome = tx.immediate();
  if (outcome?.__commerceError) {
    throw outcome.__commerceError;
  }
  return outcome;
}

export function completeMockOrderPayment(
  db: Database.Database,
  input: { orderId: string; customerId: string; auth: AuthContext; ipAddress?: string; nowIso?: string }
) {
  if (process.env.NODE_ENV === 'production') {
    throw new CommerceError(403, 'MOCK_PAYMENT_DISABLED', 'Test checkout is disabled in production.');
  }

  const nowIso = input.nowIso || new Date().toISOString();
  const tx = db.transaction((): any => {
    expireStaleQuotesAndReservations(db, nowIso);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(input.orderId) as any;
    if (!order || order.customer_id !== input.customerId) {
      throw new CommerceError(404, 'ORDER_NOT_FOUND', 'Resource not found.');
    }

    const payment = db.prepare('SELECT * FROM order_payments WHERE order_id = ?').get(order.id) as any;
    if (!payment || payment.provider !== 'mock') {
      throw new CommerceError(409, 'MOCK_PAYMENT_UNAVAILABLE', 'This order does not support test checkout.');
    }
    if (payment.status === 'succeeded' && payment.receipt_review_status !== 'rejected') {
      return { duplicate: true, order, payment };
    }
    if (order.status !== 'pending_approval' || payment.status !== 'awaiting_payment') {
      throw new CommerceError(409, 'ORDER_NOT_PAYABLE', 'This order is no longer awaiting payment.');
    }

    const activeReservation = db
      .prepare("SELECT 1 FROM capacity_reservations WHERE order_id = ? AND status = 'active' LIMIT 1")
      .get(order.id);
    if (!activeReservation) {
      throw new CommerceError(409, 'RESERVATION_EXPIRED', 'The capacity reservation expired. Create a new order.');
    }

    const currentPrice = getPricingForCalculation(db, order.product_id, order.quantity, order.billing_cycle);
    if (
      Math.abs(Number(order.total_etb) - currentPrice.totalEtb) > 0.009 ||
      Math.abs(Number(payment.amount_etb) - Number(order.total_etb)) > 0.009
    ) {
      throw new CommerceError(
        409,
        'PRICE_CHANGED',
        'Package pricing changed before checkout. Cancel this order and create a new order at the current price.',
        { orderTotalEtb: Number(order.total_etb), currentTotalEtb: currentPrice.totalEtb }
      );
    }

    const paymentReference = makeOrderNumber('TESTPAY');
    const receiptNumber = makeOrderNumber('RCP');
    db.prepare(
      `UPDATE order_payments
       SET status = 'succeeded', receipt_review_status = 'pending',
           payment_reference = ?, receipt_number = ?, paid_at = ?, updated_at = ?
       WHERE order_id = ?`
    ).run(paymentReference, receiptNumber, nowIso, nowIso, order.id);

    createNotification(db, {
      customerId: input.customerId,
      alertType: 'payment_receipt_pending_review',
      severity: 'info',
      title: `Test receipt submitted: ${receiptNumber}`,
      message: `No money was charged. Your test receipt for order ${order.order_number} is waiting for administrator review.`,
    });
    const customer = db
      .prepare('SELECT organization_name FROM customers WHERE id = ?')
      .get(input.customerId) as { organization_name: string } | undefined;
    const adminAlertId = createNotification(db, {
      customerId: null,
      alertType: 'admin_receipt_review',
      severity: 'warning',
      title: `Receipt Review Required: ${order.order_number}`,
      message: `${customer?.organization_name || input.customerId} submitted test receipt ${receiptNumber} for ${Number(order.total_etb).toFixed(2)} ETB. No money was charged.`,
    });
    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'MOCK_ORDER_PAYMENT_SUCCEEDED',
      resourceType: 'order_payment',
      resourceId: payment.id,
      details: {
        orderId: order.id,
        orderNumber: order.order_number,
        receiptNumber,
        paymentReference,
        amountEtb: Number(order.total_etb),
        adminNotificationId: adminAlertId,
      },
      ipAddress: input.ipAddress,
    });
    return {
      duplicate: false,
      order,
      payment: db.prepare('SELECT * FROM order_payments WHERE order_id = ?').get(order.id),
    };
  });
  return tx.immediate();
}

export function cancelCustomerOrder(
  db: Database.Database,
  input: {
    orderId: string;
    customerId: string;
    reason?: string;
    auth: AuthContext;
    ipAddress?: string;
    nowIso?: string;
  }
) {
  const nowIso = input.nowIso || new Date().toISOString();
  const tx = db.transaction(() => {
    expireStaleQuotesAndReservations(db, nowIso);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(input.orderId) as any;
    if (!order || order.customer_id !== input.customerId) {
      throw new CommerceError(404, 'ORDER_NOT_FOUND', 'Resource not found.');
    }
    if (order.status !== 'pending_approval') {
      throw new CommerceError(
        409,
        'ORDER_CANNOT_CANCEL',
        `Only pending orders can be cancelled (current status: ${order.status}).`
      );
    }
    const payment = db.prepare('SELECT * FROM order_payments WHERE order_id = ?').get(order.id) as any;
    if (payment?.status === 'succeeded' && payment.receipt_review_status === 'pending') {
      throw new CommerceError(
        409,
        'RECEIPT_UNDER_REVIEW',
        'This order has a submitted receipt and cannot be cancelled while an administrator reviews it.'
      );
    }

    db.prepare(
      `UPDATE capacity_reservations
       SET status = 'released', released_at = ?, release_reason = 'customer_cancelled'
       WHERE order_id = ? AND status = 'active'`
    ).run(nowIso, order.id);

    db.prepare("UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ?").run(nowIso, order.id);
    db.prepare(
      `UPDATE order_payments
       SET status = 'not_required', receipt_review_status = 'not_applicable', updated_at = ?
       WHERE order_id = ? AND status = 'awaiting_payment'`
    ).run(nowIso, order.id);

    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'ORDER_CANCELLED_RESERVATION_RELEASED',
      resourceType: 'order',
      resourceId: order.id,
      details: { orderNumber: order.order_number, reason: input.reason || 'Customer requested cancellation' },
      ipAddress: input.ipAddress,
    });

    return {
      order: db.prepare('SELECT o.*, p.name as product_name FROM orders o JOIN products p ON p.id = o.product_id WHERE o.id = ?').get(order.id),
      reservations: db.prepare('SELECT * FROM capacity_reservations WHERE order_id = ?').all(order.id),
    };
  });

  return tx.immediate();
}

export function reviewAdminOrder(
  db: Database.Database,
  input: {
    orderId: string;
    decision: 'approve' | 'reject';
    notes?: string;
    auth: AuthContext;
    ipAddress?: string;
    nowIso?: string;
  }
) {
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const tx = db.transaction((): any => {
    expireStaleQuotesAndReservations(db, nowIso);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(input.orderId) as any;
    if (!order) {
      return { __commerceError: new CommerceError(404, 'ORDER_NOT_FOUND', 'Order not found.') };
    }
    if (order.status === 'expired') {
      return {
        __commerceError: new CommerceError(
          409,
          'RESERVATION_EXPIRED',
          'This order reservation has expired and cannot be approved.'
        ),
      };
    }
    if (order.status !== 'pending_approval') {
      return {
        __commerceError: new CommerceError(
          409,
          'ORDER_NOT_PENDING',
          `Order is already ${order.status} and cannot be reviewed again.`
        ),
      };
    }
    const payment = db.prepare('SELECT * FROM order_payments WHERE order_id = ?').get(order.id) as any;
    if (!payment || payment.status !== 'succeeded' || payment.receipt_review_status !== 'pending') {
      return {
        __commerceError: new CommerceError(
          409,
          'PAYMENT_RECEIPT_REQUIRED',
          'An order can only be released after its test payment receipt has been submitted for review.'
        ),
      };
    }

    const notes = String(input.notes || '').trim().slice(0, 1000);

    if (input.decision === 'reject') {
      db.prepare(
        `UPDATE capacity_reservations
         SET status = 'released', released_at = ?, release_reason = 'admin_rejected'
         WHERE order_id = ? AND status = 'active'`
      ).run(nowIso, order.id);

      db.prepare(
        `UPDATE orders
         SET status = 'rejected',
             reviewed_by_user_id = ?,
             reviewed_by_email = ?,
             reviewed_by_role = ?,
             review_notes = ?,
             reviewed_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(input.auth.userId, input.auth.email, input.auth.roleName, notes || null, nowIso, nowIso, order.id);
      db.prepare(
        `UPDATE order_payments
         SET receipt_review_status = 'rejected', reviewed_by_user_id = ?, reviewed_by_email = ?,
             reviewed_at = ?, review_notes = ?, updated_at = ?
         WHERE order_id = ?`
      ).run(input.auth.userId, input.auth.email, nowIso, notes || null, nowIso, order.id);

      recordAuditEvent(db, {
        actorUserId: input.auth.userId,
        actorEmail: input.auth.email,
        actorRole: input.auth.roleName,
        action: 'ORDER_REJECTED',
        resourceType: 'order',
        resourceId: order.id,
        details: { orderNumber: order.order_number, notes: notes || null },
        ipAddress: input.ipAddress,
      });

      createNotification(db, {
        customerId: order.customer_id,
        alertType: 'order_rejected',
        severity: 'warning',
        title: `Order Rejected: ${order.order_number}`,
        message: `Your simulated receipt was rejected. No money was charged, and no resources were allocated.${notes ? ` Note: ${notes}` : ''}`,
      });

      return {
        order: db.prepare('SELECT o.*, p.name as product_name FROM orders o JOIN products p ON p.id = o.product_id WHERE o.id = ?').get(order.id),
        reservations: db.prepare('SELECT * FROM capacity_reservations WHERE order_id = ?').all(order.id),
      };
    }

    // APPROVE path: recheck reservation validity, capacity, and current price
    const activeReservations = db
      .prepare("SELECT * FROM capacity_reservations WHERE order_id = ? AND status = 'active'")
      .all(order.id) as any[];

    if (activeReservations.length === 0) {
      throw new CommerceError(
        409,
        'RESERVATION_EXPIRED',
        'No active capacity reservation exists for this order.'
      );
    }

    // Recheck capacity excluding THIS order's own reservation
    const calc = getPricingForCalculation(db, order.product_id, order.quantity, order.billing_cycle);
    const pools = getCapacityPoolsAvailability(db, { nowIso, excludeOrderId: order.id });
    assertCapacityAvailable(pools, calc.requiredResources);

    // Recheck price against current admin pricing rules
    const priceChanged = Math.abs(Number(order.total_etb) - calc.totalEtb) > 0.009;
    const paymentAmountChanged = Math.abs(Number(payment.amount_etb) - calc.totalEtb) > 0.009;
    if (priceChanged || paymentAmountChanged) {
      throw new CommerceError(
        409,
        'PRICE_CHANGED',
        `Package pricing changed after test checkout (receipt: ${Number(payment.amount_etb).toFixed(2)} ETB, current: ${calc.totalEtb.toFixed(2)} ETB). Reject this receipt and ask the customer to create a new order.`,
        {
          orderTotalEtb: Number(order.total_etb),
          paymentAmountEtb: Number(payment.amount_etb),
          currentTotalEtb: calc.totalEtb,
          currentSubtotalEtb: calc.subtotalEtb,
          currentVatAmountEtb: calc.vatAmountEtb,
        }
      );
    }

    // Convert reservations & commit capacity atomically
    db.prepare(
      `UPDATE capacity_reservations
       SET status = 'converted', released_at = ?, release_reason = 'order_approved'
       WHERE order_id = ? AND status = 'active'`
    ).run(nowIso, order.id);

    const incPool = db.prepare(
      `UPDATE resource_capacity_pools
       SET committed_capacity = committed_capacity + ?, updated_at = ?
       WHERE resource_type = ?`
    );
    for (const req of calc.requiredResources) {
      incPool.run(req.quantity, nowIso, req.resourceType);
    }

    // Activate subscription
    const subId = createId('sub');
    const startedAt = nowIso.slice(0, 10);
    const renewDate = new Date(nowMs + (calc.months === 12 ? 365 : 30) * 86_400_000).toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO subscriptions (
        id, customer_id, product_id, billing_cycle, monthly_recurring_usd,
        committed_tokens, committed_gpu_hours, status, started_at, renews_at
      ) VALUES (?, ?, ?, ?, ?, 0, 0, 'active', ?, ?)`
    ).run(subId, order.customer_id, calc.productId, calc.billingCycle, roundMoney(calc.unitPriceEtb * calc.quantity), startedAt, renewDate);

    // Issue ETB invoice with 15% VAT
    const invId = createId('inv');
    const invNumber = makeOrderNumber('INV');
    const dueAt = new Date(nowMs + 14 * 86_400_000).toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO invoices (
        id, invoice_number, customer_id, billing_period_start, billing_period_end,
        currency, subtotal_usd, tax_usd, total_usd, status, issued_at, due_at
      ) VALUES (?, ?, ?, ?, ?, 'ETB', ?, ?, ?, 'issued', ?, ?)`
    ).run(invId, invNumber, order.customer_id, startedAt, renewDate, calc.subtotalEtb, calc.vatAmountEtb, calc.totalEtb, startedAt, dueAt);

    db.prepare(
      `UPDATE orders
       SET status = 'approved',
           unit_price_etb = ?,
           subtotal_etb = ?,
           vat_rate_pct = ?,
           vat_amount_etb = ?,
           total_etb = ?,
           price_recalculated = CASE WHEN ? = 1 THEN 1 ELSE price_recalculated END,
           reviewed_by_user_id = ?,
           reviewed_by_email = ?,
           reviewed_by_role = ?,
           review_notes = ?,
           reviewed_at = ?,
           activated_subscription_id = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      calc.unitPriceEtb,
      calc.subtotalEtb,
      calc.vatRatePct,
      calc.vatAmountEtb,
      calc.totalEtb,
      priceChanged ? 1 : 0,
      input.auth.userId,
      input.auth.email,
      input.auth.roleName,
      notes || null,
      nowIso,
      subId,
      nowIso,
      order.id
    );
    db.prepare(
      `UPDATE order_payments
       SET receipt_review_status = 'approved', reviewed_by_user_id = ?, reviewed_by_email = ?,
           reviewed_at = ?, review_notes = ?, updated_at = ?
       WHERE order_id = ?`
    ).run(input.auth.userId, input.auth.email, nowIso, notes || null, nowIso, order.id);

    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'ORDER_APPROVED',
      resourceType: 'order',
      resourceId: order.id,
      details: {
        orderNumber: order.order_number,
        subscriptionId: subId,
        invoiceNumber: invNumber,
        subtotalEtb: calc.subtotalEtb,
        vatAmountEtb: calc.vatAmountEtb,
        totalEtb: calc.totalEtb,
        priceRecalculatedAtApproval: priceChanged,
        notes: notes || null,
      },
      ipAddress: input.ipAddress,
    });

    createNotification(db, {
      customerId: order.customer_id,
      alertType: 'order_approved',
      severity: 'info',
      title: `Order Approved & Activated: ${order.order_number}`,
      message: `${calc.productName} ×${calc.quantity} is now allocated in ACCTS until ${renewDate}. Invoice ${invNumber} issued (${calc.totalEtb.toFixed(2)} ETB incl. ${calc.vatRatePct}% VAT).`,
    });

    return {
      order: db.prepare('SELECT o.*, p.name as product_name FROM orders o JOIN products p ON p.id = o.product_id WHERE o.id = ?').get(order.id),
      reservations: db.prepare('SELECT * FROM capacity_reservations WHERE order_id = ?').all(order.id),
      subscriptionId: subId,
      invoiceId: invId,
      invoiceNumber: invNumber,
    };
  });

  const outcome = tx.immediate();
  if (outcome?.__commerceError) {
    throw outcome.__commerceError;
  }
  return outcome;
}

export function updateAdminPackagePricing(
  db: Database.Database,
  input: {
    productId: string;
    unitPriceEtb?: number;
    vatRatePct?: number;
    isOrderable?: boolean;
    cpuCores?: number;
    ramGb?: number;
    storageTb?: number;
    connectivityMbps?: number;
    auth: AuthContext;
    ipAddress?: string;
  }
) {
  ensureCoreCatalogDefaults(db);
  const existing = db.prepare('SELECT * FROM package_pricing_rules WHERE product_id = ?').get(input.productId) as any;
  if (!existing) {
    throw new CommerceError(404, 'PACKAGE_NOT_FOUND', 'Package pricing rule not found.');
  }

  const nextPrice = input.unitPriceEtb !== undefined ? roundMoney(Number(input.unitPriceEtb)) : Number(existing.unit_price_etb);
  const nextVat = input.vatRatePct !== undefined ? roundMoney(Number(input.vatRatePct)) : Number(existing.vat_rate_pct);
  const nextOrderable = input.isOrderable !== undefined ? (input.isOrderable ? 1 : 0) : existing.is_orderable;
  const nextCpu = input.cpuCores !== undefined ? roundQty(Number(input.cpuCores)) : Number(existing.cpu_cores);
  const nextRam = input.ramGb !== undefined ? roundQty(Number(input.ramGb)) : Number(existing.ram_gb);
  const nextStorage = input.storageTb !== undefined ? roundQty(Number(input.storageTb)) : Number(existing.storage_tb);
  const nextConn = input.connectivityMbps !== undefined ? roundQty(Number(input.connectivityMbps)) : Number(existing.connectivity_mbps);

  if (!Number.isFinite(nextPrice) || nextPrice < 0) {
    throw new CommerceError(400, 'INVALID_PRICE', 'Price must be a non-negative number.');
  }
  if (!Number.isFinite(nextVat) || nextVat < 0 || nextVat > 100) {
    throw new CommerceError(400, 'INVALID_VAT', 'VAT rate must be between 0% and 100%.');
  }

  db.prepare(
    `UPDATE package_pricing_rules
     SET unit_price_etb = ?, vat_rate_pct = ?, is_orderable = ?,
         cpu_cores = ?, ram_gb = ?, storage_tb = ?, connectivity_mbps = ?,
         is_sample_data = 0, updated_by_email = ?, updated_at = datetime('now')
     WHERE product_id = ?`
  ).run(nextPrice, nextVat, nextOrderable, nextCpu, nextRam, nextStorage, nextConn, input.auth.email, input.productId);

  recordAuditEvent(db, {
    actorUserId: input.auth.userId,
    actorEmail: input.auth.email,
    actorRole: input.auth.roleName,
    action: 'CATALOG_PRICE_UPDATED',
    resourceType: 'package_pricing',
    resourceId: input.productId,
    details: {
      previousPriceEtb: Number(existing.unit_price_etb),
      newPriceEtb: nextPrice,
      vatRatePct: nextVat,
      isOrderable: nextOrderable === 1,
    },
    ipAddress: input.ipAddress,
  });

  return db.prepare('SELECT r.*, p.name FROM package_pricing_rules r JOIN products p ON p.id = r.product_id WHERE r.product_id = ?').get(input.productId);
}

export function updateAdminCapacityPool(
  db: Database.Database,
  input: {
    resourceType: CoreResourceType;
    totalCapacity: number;
    auth: AuthContext;
    ipAddress?: string;
    nowIso?: string;
  }
) {
  const nowIso = input.nowIso || new Date().toISOString();
  const nextTotal = roundQty(Number(input.totalCapacity));
  if (!Number.isFinite(nextTotal) || nextTotal < 0) {
    throw new CommerceError(400, 'INVALID_CAPACITY', 'Total capacity must be a non-negative number.');
  }

  const tx = db.transaction(() => {
    expireStaleQuotesAndReservations(db, nowIso);
    const pool = getCapacityPoolsAvailability(db, { nowIso }).find((p) => p.resourceType === input.resourceType);
    if (!pool) {
      throw new CommerceError(404, 'POOL_NOT_FOUND', 'Capacity pool not found.');
    }
    const minRequired = roundQty(pool.committedCapacity + pool.reservedCapacity);
    if (nextTotal + 1e-6 < minRequired) {
      throw new CommerceError(
        409,
        'POOL_BELOW_ALLOCATED',
        `Cannot lower ${pool.label} below ${minRequired} ${pool.unit} (committed: ${pool.committedCapacity}, reserved: ${pool.reservedCapacity}).`
      );
    }

    db.prepare(
      `UPDATE resource_capacity_pools
       SET total_capacity = ?, is_sample_data = 0, updated_by_email = ?, updated_at = ?
       WHERE resource_type = ?`
    ).run(nextTotal, input.auth.email, nowIso, input.resourceType);

    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'CAPACITY_POOL_UPDATED',
      resourceType: 'capacity_pool',
      resourceId: pool.id,
      details: {
        resourceType: input.resourceType,
        previousTotal: pool.totalCapacity,
        newTotal: nextTotal,
        unit: pool.unit,
      },
      ipAddress: input.ipAddress,
    });

    return getCapacityPoolsAvailability(db, { nowIso }).find((p) => p.resourceType === input.resourceType);
  });

  return tx.immediate();
}

export function listCustomerCommerceRecords(db: Database.Database, customerId: string, nowIso?: string) {
  ensureCoreCatalogDefaults(db);
  const ts = nowIso || new Date().toISOString();
  expireStaleQuotesAndReservations(db, ts);

  const quotes = db
    .prepare(
      `SELECT q.*, p.name as product_name
       FROM quotes q JOIN products p ON p.id = q.product_id
       WHERE q.customer_id = ?
       ORDER BY q.created_at DESC`
    )
    .all(customerId);

  const orders = db
    .prepare(
      `SELECT o.*, p.name as product_name
       , op.provider as payment_provider, op.status as payment_status,
         op.receipt_review_status, op.amount_etb as payment_amount_etb,
         op.payment_reference, op.receipt_number, op.paid_at
       FROM orders o JOIN products p ON p.id = o.product_id
       LEFT JOIN order_payments op ON op.order_id = o.id
       WHERE o.customer_id = ?
       ORDER BY o.created_at DESC`
    )
    .all(customerId) as any[];

  const reservations = db
    .prepare('SELECT * FROM capacity_reservations WHERE customer_id = ? ORDER BY created_at DESC')
    .all(customerId) as any[];

  const resByOrder = new Map<string, any[]>();
  for (const r of reservations) {
    const arr = resByOrder.get(r.order_id) || [];
    arr.push(r);
    resByOrder.set(r.order_id, arr);
  }

  return {
    quotes,
    orders: orders.map((o) => ({ ...o, reservations: resByOrder.get(o.id) || [] })),
  };
}

export function listAdminOrdersQueue(db: Database.Database, statusFilter = 'pending_approval', nowIso?: string) {
  ensureCoreCatalogDefaults(db);
  const ts = nowIso || new Date().toISOString();
  expireStaleQuotesAndReservations(db, ts);

  const where =
    statusFilter === 'all'
      ? ''
      : statusFilter === 'pending_approval'
        ? `WHERE o.status = 'pending_approval'
           AND op.status = 'succeeded' AND op.receipt_review_status = 'pending'`
        : `WHERE o.status = ?`;

  const orders = (
    statusFilter === 'all'
      ? db
          .prepare(
            `SELECT o.*, p.name as product_name, c.organization_name, c.contact_email,
                    op.provider as payment_provider, op.status as payment_status,
                    op.receipt_review_status, op.amount_etb as payment_amount_etb,
                    op.payment_reference, op.receipt_number, op.paid_at,
                    op.reviewed_by_email as payment_reviewed_by_email,
                    op.reviewed_at as payment_reviewed_at, op.review_notes as payment_review_notes
             FROM orders o
             JOIN products p ON p.id = o.product_id
             JOIN customers c ON c.id = o.customer_id
             LEFT JOIN order_payments op ON op.order_id = o.id
             ORDER BY o.created_at DESC`
          )
          .all()
      : db
          .prepare(
            `SELECT o.*, p.name as product_name, c.organization_name, c.contact_email,
                    op.provider as payment_provider, op.status as payment_status,
                    op.receipt_review_status, op.amount_etb as payment_amount_etb,
                    op.payment_reference, op.receipt_number, op.paid_at,
                    op.reviewed_by_email as payment_reviewed_by_email,
                    op.reviewed_at as payment_reviewed_at, op.review_notes as payment_review_notes
             FROM orders o
             JOIN products p ON p.id = o.product_id
             JOIN customers c ON c.id = o.customer_id
             LEFT JOIN order_payments op ON op.order_id = o.id
             ${where}
             ORDER BY o.created_at DESC`
          )
          .all(...(statusFilter === 'pending_approval' ? [] : [statusFilter]))
  ) as any[];

  const resStmt = db.prepare('SELECT * FROM capacity_reservations WHERE order_id = ? ORDER BY resource_type ASC');
  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN o.status = 'pending_approval'
                   AND op.status = 'succeeded' AND op.receipt_review_status = 'pending'
                  THEN 1 ELSE 0 END) as pending_count,
         SUM(CASE WHEN o.status = 'approved' THEN 1 ELSE 0 END) as approved_count,
         SUM(CASE WHEN o.status = 'rejected' THEN 1 ELSE 0 END) as rejected_count,
         SUM(CASE WHEN o.status = 'expired' THEN 1 ELSE 0 END) as expired_count
       FROM orders o LEFT JOIN order_payments op ON op.order_id = o.id`
    )
    .get() as any;

  return {
    orders: orders.map((o) => ({ ...o, reservations: resStmt.all(o.id) })),
    counts: {
      pending: Number(counts?.pending_count || 0),
      approved: Number(counts?.approved_count || 0),
      rejected: Number(counts?.rejected_count || 0),
      expired: Number(counts?.expired_count || 0),
    },
    capacityPools: getCapacityPoolsAvailability(db, { nowIso: ts }),
  };
}
