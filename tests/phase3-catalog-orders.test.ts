import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import type Database from 'better-sqlite3';
import { initDatabase } from '../server/db/database';
import { seedDatabaseIfEmpty } from '../server/db/seed';
import { createApiRouter } from '../server/routes/api';
import { hashPassword } from '../server/security/crypto';
import { ensureCoreCatalogDefaults } from '../server/services/catalogOrders';

async function startTestServer(db: Database.Database) {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  async function request(
    path: string,
    opts: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}
  ) {
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const rawText = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
    return { status: res.status, rawText, json };
  }

  return {
    request,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function seedCorePackagesIfMissing(db: Database.Database) {
  const ins = db.prepare(
    `INSERT OR IGNORE INTO products (id, name, category, billing_model, monthly_fee_usd, included_tokens, included_gpu_hours, description, status)
     VALUES (?, ?, ?, 'monthly_subscription', ?, 0, 0, ?, 'active')`
  );
  ins.run('prod_et_pkg01', 'Compute Basic 4 vCPU 8GB', 'Cloud Compute', 4500, '4 vCPU 8GB');
  ins.run('prod_et_pkg02', 'Compute Business 16 vCPU 64GB', 'Cloud Compute', 18000, '16 vCPU 64GB');
  ins.run('prod_et_pkg04', 'Storage 1TB', 'Storage', 2200, '1TB Storage');
  ins.run('prod_et_pkg05', 'Storage 10TB', 'Storage', 18500, '10TB Storage');
  ins.run('prod_et_pkg06', 'Connectivity 100 Mbps', 'Connectivity', 12000, '100 Mbps Connectivity');
  ensureCoreCatalogDefaults(db);
}

describe('Phase 3: Catalog, Expiring Quotes, Approval-Gated Orders & Atomic Capacity Reservations', () => {
  let db: Database.Database;
  let srv: Awaited<ReturnType<typeof startTestServer>>;
  let adminToken: string;
  let custAToken: string;
  let custBToken: string;

  beforeEach(async () => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    seedCorePackagesIfMissing(db);
    srv = await startTestServer(db);

    const pwHash = hashPassword('Phase3Pass#2026');
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_p3_admin', 'org_stratum', NULL, 'admin@aacts.et', 'AACTS Admin', 'role_super_admin', ?, 0, 'active', datetime('now'))`
    ).run(pwHash);
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_p3_cust_a', 'org_stratum', 'cust_cobalt', 'a@cobalt.io', 'Cobalt User', 'role_cust_admin', ?, 0, 'active', datetime('now'))`
    ).run(pwHash);
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_p3_cust_b', 'org_stratum', 'cust_meridian', 'b@meridian.io', 'Meridian User', 'role_cust_admin', ?, 0, 'active', datetime('now'))`
    ).run(pwHash);

    const adminLogin = await srv.request('/auth/login', {
      body: { emailOrPhone: 'admin@aacts.et', password: 'Phase3Pass#2026' },
    });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.json.token;

    const aLogin = await srv.request('/auth/login', {
      body: { emailOrPhone: 'a@cobalt.io', password: 'Phase3Pass#2026' },
    });
    expect(aLogin.status).toBe(200);
    custAToken = aLogin.json.token;

    const bLogin = await srv.request('/auth/login', {
      body: { emailOrPhone: 'b@meridian.io', password: 'Phase3Pass#2026' },
    });
    expect(bLogin.status).toBe(200);
    custBToken = bLogin.json.token;
  });

  afterEach(async () => {
    await srv.close();
    db.close();
  });

  it('prevents double-selling when two customers order the last available unit simultaneously', async () => {
    // Limit Storage pool to exactly 1 TB so only one Storage 1TB package exists
    const poolUpdate = await srv.request('/admin/catalog/pools/storage', {
      method: 'PATCH',
      token: adminToken,
      body: { totalCapacity: 1 },
    });
    expect(poolUpdate.status).toBe(200);
    expect(poolUpdate.json.pool.isSampleData).toBe(false);
    expect(poolUpdate.json.pool.availableCapacity).toBe(1);

    const [resA, resB] = await Promise.all([
      srv.request('/orders', {
        token: custAToken,
        body: { productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'race-a-1' },
      }),
      srv.request('/orders', {
        token: custBToken,
        body: { productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'race-b-1' },
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((x, y) => x - y);
    expect(statuses).toEqual([201, 409]);

    const winner = resA.status === 201 ? resA : resB;
    const loser = resA.status === 409 ? resA : resB;
    expect(winner.json.order.status).toBe('pending_approval');
    expect(loser.json.code).toBe('INSUFFICIENT_CAPACITY');

    const totalOrders = (db.prepare('SELECT COUNT(*) as c FROM orders').get() as any).c;
    const activeReservations = (
      db.prepare("SELECT COUNT(*) as c FROM capacity_reservations WHERE status = 'active'").get() as any
    ).c;
    expect(totalOrders).toBe(1);
    expect(activeReservations).toBe(1);

    const cat = await srv.request('/catalog', { token: custAToken });
    expect(cat.status).toBe(200);
    const storagePkg = cat.json.packages.find((p: any) => p.productId === 'prod_et_pkg04');
    expect(storagePkg.maxOrderableUnits).toBe(0);
  });

  it('rejects expired quotes, recalculates prices on order conversion, and ignores client-supplied prices', async () => {
    // Initial sample quote for prod_et_pkg01 (4500 ETB + 15% VAT = 5175 ETB)
    const quoteRes = await srv.request('/quotes', {
      token: custAToken,
      body: {
        productId: 'prod_et_pkg01',
        quantity: 2,
        billingCycle: 'monthly',
        // Attempted client tampering (must be completely ignored)
        unitPriceEtb: 1,
        vatAmountEtb: 0,
        totalEtb: 2,
      },
    });
    expect(quoteRes.status).toBe(201);
    const q1 = quoteRes.json.quote;
    expect(q1.subtotal_etb).toBe(9000);
    expect(q1.vat_rate_pct).toBe(15);
    expect(q1.vat_amount_etb).toBe(1350);
    expect(q1.total_etb).toBe(10350);
    expect(q1.price_is_sample_data).toBe(1);

    // Admin updates package price (clears sample label)
    const priceUpd = await srv.request('/admin/catalog/packages/prod_et_pkg01', {
      method: 'PATCH',
      token: adminToken,
      body: { unitPriceEtb: 5000, vatRatePct: 15 },
    });
    expect(priceUpd.status).toBe(200);
    expect(priceUpd.json.package.is_sample_data).toBe(0);

    // Converting q1 recalculates to NEW server price (2 * 5000 = 10000 + 1500 VAT = 11500)
    const convRes = await srv.request('/orders', {
      token: custAToken,
      body: {
        quoteId: q1.id,
        idempotencyKey: 'conv-recalc-1',
        totalEtb: 10,
      },
    });
    expect(convRes.status).toBe(201);
    expect(convRes.json.order.subtotal_etb).toBe(10000);
    expect(convRes.json.order.vat_amount_etb).toBe(1500);
    expect(convRes.json.order.total_etb).toBe(11500);
    expect(convRes.json.order.price_recalculated).toBe(1);
    expect(convRes.json.order.quote_total_at_creation_etb).toBe(10350);
    expect(convRes.json.order.price_is_sample_data).toBe(0);

    // Create another quote and expire it in the DB
    const quote2 = await srv.request('/quotes', {
      token: custAToken,
      body: { productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly' },
    });
    expect(quote2.status).toBe(201);
    db.prepare('UPDATE quotes SET expires_at = ? WHERE id = ?').run(
      '2020-01-01T00:00:00.000Z',
      quote2.json.quote.id
    );

    const expRes = await srv.request('/orders', {
      token: custAToken,
      body: { quoteId: quote2.json.quote.id, idempotencyKey: 'conv-expired-1' },
    });
    expect(expRes.status).toBe(409);
    expect(expRes.json.code).toBe('QUOTE_EXPIRED');

    const qRow = db.prepare('SELECT status FROM quotes WHERE id = ?').get(quote2.json.quote.id) as any;
    expect(qRow.status).toBe('expired');
  });

  it('expires stale reservations to free capacity and releases reservations on cancel or admin reject', async () => {
    // Limit Storage pool to 1 TB
    await srv.request('/admin/catalog/pools/storage', {
      method: 'PATCH',
      token: adminToken,
      body: { totalCapacity: 1 },
    });

    // 1. Customer A orders last unit, then reservation expires
    const ord1 = await srv.request('/orders', {
      token: custAToken,
      body: { productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'exp-res-1' },
    });
    expect(ord1.status).toBe(201);
    db.prepare('UPDATE capacity_reservations SET expires_at = ? WHERE order_id = ?').run(
      '2020-01-01T00:00:00.000Z',
      ord1.json.order.id
    );

    // Admin trying to approve expired order fails with 409 RESERVATION_EXPIRED
    const adminExpTry = await srv.request(`/admin/orders/${ord1.json.order.id}/review`, {
      token: adminToken,
      body: { decision: 'approve' },
    });
    expect(adminExpTry.status).toBe(409);
    expect(adminExpTry.json.code).toBe('RESERVATION_EXPIRED');

    // Customer B can now order the freed 1 TB
    const ord2 = await srv.request('/orders', {
      token: custBToken,
      body: { productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'after-exp-1' },
    });
    expect(ord2.status).toBe(201);

    // 2. Customer B cancels -> capacity released immediately
    const cancelRes = await srv.request(`/orders/${ord2.json.order.id}/cancel`, {
      token: custBToken,
      body: { reason: 'No longer needed' },
    });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.json.order.status).toBe('cancelled');
    expect(cancelRes.json.reservations[0].status).toBe('released');
    expect(cancelRes.json.reservations[0].release_reason).toBe('customer_cancelled');

    // 3. Customer A re-orders -> Admin rejects -> capacity released immediately
    const ord3 = await srv.request('/orders', {
      token: custAToken,
      body: { productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'reject-flow-1' },
    });
    expect(ord3.status).toBe(201);
    const paidOrd3 = await srv.request(`/orders/${ord3.json.order.id}/mock-payment`, {
      token: custAToken,
      body: {},
    });
    expect(paidOrd3.status).toBe(200);
    const rejRes = await srv.request(`/admin/orders/${ord3.json.order.id}/review`, {
      token: adminToken,
      body: { decision: 'reject', notes: 'Pending billing verification' },
    });
    expect(rejRes.status).toBe(200);
    expect(rejRes.json.order.status).toBe('rejected');
    expect(rejRes.json.reservations[0].status).toBe('released');
    expect(rejRes.json.reservations[0].release_reason).toBe('admin_rejected');

    // Pool shows full 1 TB available again
    const cat = await srv.request('/catalog', { token: custAToken });
    const storagePool = cat.json.capacityPools.find((p: any) => p.resourceType === 'storage');
    expect(storagePool.availableCapacity).toBe(1);
    expect(storagePool.reservedCapacity).toBe(0);
  });

  it('requires test checkout before receipt review, isolates payment by customer, and deduplicates checkout', async () => {
    const created = await srv.request('/orders', {
      token: custAToken,
      body: { productId: 'prod_et_pkg01', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'payment-gate-1' },
    });
    expect(created.status).toBe(201);
    const unpaidQueue = await srv.request('/admin/orders?status=pending_approval', { token: adminToken });
    expect(unpaidQueue.json.orders.map((order: any) => order.id)).not.toContain(created.json.order.id);

    const unpaidReview = await srv.request(`/admin/orders/${created.json.order.id}/review`, {
      token: adminToken,
      body: { decision: 'approve' },
    });
    expect(unpaidReview.status).toBe(409);
    expect(unpaidReview.json.code).toBe('PAYMENT_RECEIPT_REQUIRED');

    const crossCustomerPayment = await srv.request(`/orders/${created.json.order.id}/mock-payment`, {
      token: custBToken,
      body: {},
    });
    expect(crossCustomerPayment.status).toBe(404);

    const firstCheckout = await srv.request(`/orders/${created.json.order.id}/mock-payment`, {
      token: custAToken,
      body: {},
    });
    const retryCheckout = await srv.request(`/orders/${created.json.order.id}/mock-payment`, {
      token: custAToken,
      body: {},
    });
    expect(firstCheckout.status).toBe(200);
    expect(firstCheckout.json.duplicate).toBe(false);
    expect(firstCheckout.json.payment.receipt_number).toMatch(/^RCP-/);
    expect(retryCheckout.status).toBe(200);
    expect(retryCheckout.json.duplicate).toBe(true);
    expect(retryCheckout.json.payment.receipt_number).toBe(firstCheckout.json.payment.receipt_number);
    const paidCancel = await srv.request(`/orders/${created.json.order.id}/cancel`, {
      token: custAToken,
      body: { reason: 'cancel during receipt review' },
    });
    expect(paidCancel.status).toBe(409);
    expect(paidCancel.json.code).toBe('RECEIPT_UNDER_REVIEW');

    const receiptQueue = await srv.request('/admin/orders?status=pending_approval', { token: adminToken });
    expect(receiptQueue.json.orders.map((order: any) => order.id)).toContain(created.json.order.id);
    const commerce = await srv.request('/commerce/overview', { token: custAToken });
    const paidOrder = commerce.json.orders.find((order: any) => order.id === created.json.order.id);
    expect(paidOrder.payment_status).toBe('succeeded');
    expect(paidOrder.receipt_review_status).toBe('pending');
  });

  it('deduplicates repeated sequential and concurrent order requests with the same idempotency key', async () => {
    const [r1, r2] = await Promise.all([
      srv.request('/orders', {
        token: custAToken,
        body: { productId: 'prod_et_pkg06', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'idem-same-key' },
      }),
      srv.request('/orders', {
        token: custAToken,
        body: { productId: 'prod_et_pkg06', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'idem-same-key' },
      }),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 201]);
    expect(r1.json.order.id).toBe(r2.json.order.id);
    expect([r1.json.duplicate, r2.json.duplicate].sort()).toEqual([false, true]);

    // Sequential retry also returns 200 duplicate: true with same ID
    const r3 = await srv.request('/orders', {
      token: custAToken,
      headers: { 'Idempotency-Key': 'idem-same-key' },
      body: { productId: 'prod_et_pkg06', quantity: 1, billingCycle: 'monthly' },
    });
    expect(r3.status).toBe(200);
    expect(r3.json.duplicate).toBe(true);
    expect(r3.json.order.id).toBe(r1.json.order.id);

    expect((db.prepare('SELECT COUNT(*) as c FROM orders').get() as any).c).toBe(1);
    expect((db.prepare('SELECT COUNT(*) as c FROM capacity_reservations').get() as any).c).toBe(1);
  });

  it('enforces HTTP 404 + security logging on cross-customer access and HTTP 403 on customer admin attempts', async () => {
    // Customer B creates a valid quote and order
    const quoteB = await srv.request('/quotes', {
      token: custBToken,
      body: { productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly' },
    });
    const orderB = await srv.request('/orders', {
      token: custBToken,
      body: { productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly', idempotencyKey: 'cust-b-own' },
    });
    expect(quoteB.status).toBe(201);
    expect(orderB.status).toBe(201);

    const threatsBefore = (
      db.prepare("SELECT COUNT(*) as c FROM security_threat_events WHERE threat_type = 'cross_tenant_access'").get() as any
    ).c;

    // Customer A attempts cross-tenant operations (all must return 404 + log security event)
    const x1 = await srv.request('/commerce/overview?customerId=cust_meridian', { token: custAToken });
    const x2 = await srv.request('/quotes', {
      token: custAToken,
      body: { customerId: 'cust_meridian', productId: 'prod_et_pkg04', quantity: 1 },
    });
    const x3 = await srv.request('/orders', {
      token: custAToken,
      body: { customerId: 'cust_meridian', productId: 'prod_et_pkg04', quantity: 1, idempotencyKey: 'x-atk-1' },
    });
    const x4 = await srv.request('/orders', {
      token: custAToken,
      body: { quoteId: quoteB.json.quote.id, idempotencyKey: 'x-atk-2' },
    });
    const x5 = await srv.request(`/orders/${orderB.json.order.id}/cancel`, {
      token: custAToken,
      body: { reason: 'unauthorized cancel' },
    });

    for (const resp of [x1, x2, x3, x4, x5]) {
      expect(resp.status).toBe(404);
      expect(resp.json.error).toBe('Resource not found.');
    }

    const threatsAfter = (
      db.prepare("SELECT COUNT(*) as c FROM security_threat_events WHERE threat_type = 'cross_tenant_access'").get() as any
    ).c;
    expect(threatsAfter - threatsBefore).toBe(5);

    // Customer attempting admin endpoints must receive HTTP 403
    const a1 = await srv.request('/admin/orders', { token: custAToken });
    const a2 = await srv.request(`/admin/orders/${orderB.json.order.id}/review`, {
      token: custAToken,
      body: { decision: 'approve' },
    });
    const a3 = await srv.request('/admin/catalog/packages/prod_et_pkg04', {
      method: 'PATCH',
      token: custAToken,
      body: { unitPriceEtb: 1 },
    });
    const a4 = await srv.request('/admin/catalog/pools/storage', {
      method: 'PATCH',
      token: custAToken,
      body: { totalCapacity: 9999 },
    });

    for (const resp of [a1, a2, a3, a4]) {
      expect(resp.status).toBe(403);
    }
  });

  it('rechecks price and capacity at admin approval, refuses lowering pool below allocated, and activates subscription + VAT invoice', async () => {
    const orderRes = await srv.request('/orders', {
      token: custAToken,
      body: { productId: 'prod_et_pkg06', quantity: 2, billingCycle: 'monthly', idempotencyKey: 'approve-flow-1' },
    });
    expect(orderRes.status).toBe(201);
    const ordId = orderRes.json.order.id;

    const unpaidReview = await srv.request(`/admin/orders/${ordId}/review`, {
      token: adminToken,
      body: { decision: 'approve' },
    });
    expect(unpaidReview.status).toBe(409);
    expect(unpaidReview.json.code).toBe('PAYMENT_RECEIPT_REQUIRED');

    const checkout = await srv.request(`/orders/${ordId}/mock-payment`, {
      token: custAToken,
      body: {},
    });
    expect(checkout.status).toBe(200);

    // Cannot lower connectivity pool below reserved 200 Mbps
    const lowPool = await srv.request('/admin/catalog/pools/connectivity', {
      method: 'PATCH',
      token: adminToken,
      body: { totalCapacity: 100 },
    });
    expect(lowPool.status).toBe(409);
    expect(lowPool.json.code).toBe('POOL_BELOW_ALLOCATED');

    // Raise price between order submission and admin approval -> triggers 409 PRICE_CHANGED
    const updPrice = await srv.request('/admin/catalog/packages/prod_et_pkg06', {
      method: 'PATCH',
      token: adminToken,
      body: { unitPriceEtb: 15000, vatRatePct: 15 },
    });
    expect(updPrice.status).toBe(200);

    const blockedApprove = await srv.request(`/admin/orders/${ordId}/review`, {
      token: adminToken,
      body: { decision: 'approve' },
    });
    expect(blockedApprove.status).toBe(409);
    expect(blockedApprove.json.code).toBe('PRICE_CHANGED');
    expect(blockedApprove.json.currentTotalEtb).toBe(34500); // 2 * 15000 * 1.15

    // A changed total cannot be released against a receipt for the old amount.
    const rejected = await srv.request(`/admin/orders/${ordId}/review`, {
      token: adminToken,
      body: { decision: 'reject', notes: 'Price changed after test checkout; customer must reorder.' },
    });
    expect(rejected.status).toBe(200);
    expect(rejected.json.order.status).toBe('rejected');
    expect(rejected.json.reservations[0].status).toBe('released');

    const replacementOrder = await srv.request('/orders', {
      token: custAToken,
      body: { productId: 'prod_et_pkg06', quantity: 2, billingCycle: 'monthly', idempotencyKey: 'approve-flow-new-price' },
    });
    expect(replacementOrder.status).toBe(201);
    const replacementCheckout = await srv.request(`/orders/${replacementOrder.json.order.id}/mock-payment`, {
      token: custAToken,
      body: {},
    });
    expect(replacementCheckout.status).toBe(200);
    const approved = await srv.request(`/admin/orders/${replacementOrder.json.order.id}/review`, {
      token: adminToken,
      body: { decision: 'approve', notes: 'Receipt verified; release ACCTS allocation.' },
    });
    expect(approved.status).toBe(200);
    expect(approved.json.order.status).toBe('approved');
    expect(approved.json.order.total_etb).toBe(34500);
    expect(approved.json.reservations[0].status).toBe('converted');
    const paymentRow = db.prepare('SELECT receipt_review_status FROM order_payments WHERE order_id = ?')
      .get(replacementOrder.json.order.id) as any;
    expect(paymentRow.receipt_review_status).toBe('approved');

    const sub = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(approved.json.subscriptionId) as any;
    expect(sub.status).toBe('active');
    expect(sub.product_id).toBe('prod_et_pkg06');

    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(approved.json.invoiceId) as any;
    expect(inv.subtotal_usd).toBe(30000);
    expect(inv.tax_usd).toBe(4500);
    expect(inv.total_usd).toBe(34500);
    expect(inv.status).toBe('issued');

    const pool = db.prepare("SELECT committed_capacity FROM resource_capacity_pools WHERE resource_type = 'connectivity'").get() as any;
    expect(pool.committed_capacity).toBe(200);

    const audit = db
      .prepare("SELECT COUNT(*) as c FROM audit_events WHERE action = 'ORDER_APPROVED' AND resource_id = ?")
      .get(replacementOrder.json.order.id) as any;
    expect(audit.c).toBe(1);

    const resourceView = await srv.request('/portal/resources?days=30', { token: custAToken });
    expect(resourceView.status).toBe(200);
    expect(resourceView.json.subscriptions.some((item: any) => item.id === approved.json.subscriptionId)).toBe(true);
  });

  it('previews and confirms a multi-package checkout with an itemized ETB proforma and no activation', async () => {
    const invoiceCountBefore = (db.prepare('SELECT COUNT(*) as c FROM invoices').get() as any).c;
    const subscriptionsBefore = (db.prepare('SELECT COUNT(*) as c FROM subscriptions').get() as any).c;
    const previewInput = {
      customerId: 'cust_cobalt',
      items: [
        { productId: 'prod_et_pkg01', quantity: 1, billingCycle: 'monthly' },
        { productId: 'prod_et_pkg04', quantity: 2, billingCycle: 'monthly' },
      ],
    };
    const preview = await srv.request('/commerce/checkout-preview', { token: custAToken, body: previewInput });
    expect(preview.status).toBe(200);
    expect(preview.json.capacityAvailable).toBe(true);
    expect(preview.json.items).toHaveLength(2);
    expect(preview.json.subtotalEtb).toBe(8900);
    expect(preview.json.vatRatePct).toBe(15);
    expect(preview.json.vatAmountEtb).toBe(1335);
    expect(preview.json.totalEtb).toBe(10235);
    expect((db.prepare('SELECT COUNT(*) as c FROM capacity_reservations').get() as any).c).toBe(0);

    const requestBody = {
      ...previewInput,
      idempotencyKey: 'checkout-multi-package-1',
      expectedTotalEtb: preview.json.totalEtb,
    };
    const staleSummary = await srv.request('/commerce/checkouts', {
      token: custAToken,
      body: { ...requestBody, idempotencyKey: 'checkout-stale-price-1', expectedTotalEtb: 1 },
    });
    expect(staleSummary.status).toBe(409);
    expect(staleSummary.json.code).toBe('CHECKOUT_CHANGED');
    expect((db.prepare('SELECT COUNT(*) as c FROM customer_checkouts').get() as any).c).toBe(0);

    const created = await srv.request('/commerce/checkouts', { token: custAToken, body: requestBody });
    expect(created.status).toBe(201);
    const checkout = created.json.checkout;
    expect(checkout.status).toBe('awaiting_payment');
    expect(checkout.items).toHaveLength(2);
    expect(checkout.proformaInvoice.currency).toBe('ETB');
    expect(checkout.proformaInvoice.subtotalEtb).toBe(8900);
    expect(checkout.proformaInvoice.vatRatePct).toBe(15);
    expect(checkout.proformaInvoice.vatAmountEtb).toBe(1335);
    expect(checkout.proformaInvoice.totalEtb).toBe(10235);
    expect(checkout.proformaInvoice.paymentReference).toMatch(/^PAY-[A-F0-9]+$/);
    expect(checkout.proformaInvoice.dueAt).toBe(checkout.hold_expires_at);
    expect(checkout.items.flatMap((item: any) => item.reservations)).toHaveLength(3);

    const invoiceCountAfter = (db.prepare('SELECT COUNT(*) as c FROM invoices').get() as any).c;
    const subscriptionsAfter = (db.prepare('SELECT COUNT(*) as c FROM subscriptions').get() as any).c;
    expect(invoiceCountAfter).toBe(invoiceCountBefore);
    expect(subscriptionsAfter).toBe(subscriptionsBefore);

    const duplicate = await srv.request('/commerce/checkouts', { token: custAToken, body: requestBody });
    expect(duplicate.status).toBe(200);
    expect(duplicate.json.duplicate).toBe(true);
    expect(duplicate.json.checkout.id).toBe(checkout.id);
    expect((db.prepare('SELECT COUNT(*) as c FROM customer_checkouts').get() as any).c).toBe(1);

    const blockedApproval = await srv.request(`/admin/orders/${checkout.items[0].order_id}/review`, {
      token: adminToken,
      body: { decision: 'approve' },
    });
    expect(blockedApproval.status).toBe(409);
    expect(blockedApproval.json.code).toBe('CHECKOUT_PAYMENT_REQUIRED');

    const blockedMockPayment = await srv.request(`/orders/${checkout.items[0].order_id}/mock-payment`, {
      token: custAToken,
      method: 'POST',
    });
    expect(blockedMockPayment.status).toBe(409);
    expect(blockedMockPayment.json.code).toBe('MOCK_PAYMENT_UNAVAILABLE');

    const crossTenant = await srv.request('/commerce/overview?customerId=cust_cobalt', { token: custBToken });
    expect(crossTenant.status).toBe(404);
  });

  it('cancels the whole checkout atomically and expires the proforma with its capacity hold', async () => {
    const body = {
      customerId: 'cust_cobalt',
      items: [{ productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly' }],
    };
    const first = await srv.request('/commerce/checkout-preview', { token: custAToken, body });
    const created = await srv.request('/commerce/checkouts', {
      token: custAToken,
      body: { ...body, idempotencyKey: 'checkout-cancel-1', expectedTotalEtb: first.json.totalEtb },
    });
    expect(created.status).toBe(201);
    const checkoutId = created.json.checkout.id;
    const orderId = created.json.checkout.items[0].order_id;

    const cancelled = await srv.request(`/commerce/checkouts/${checkoutId}/cancel`, {
      token: custAToken,
      method: 'POST',
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.json.checkout.status).toBe('cancelled');
    expect(cancelled.json.checkout.proformaInvoice.status).toBe('void');
    expect((db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId) as any).status).toBe('cancelled');
    expect((db.prepare('SELECT status FROM capacity_reservations WHERE order_id = ?').get(orderId) as any).status).toBe('released');

    const secondPreview = await srv.request('/commerce/checkout-preview', { token: custAToken, body });
    const second = await srv.request('/commerce/checkouts', {
      token: custAToken,
      body: { ...body, idempotencyKey: 'checkout-expire-1', expectedTotalEtb: secondPreview.json.totalEtb },
    });
    const expiringId = second.json.checkout.id;
    expect(second.json.checkout.proformaInvoice.paymentReference).not.toBe(
      created.json.checkout.proformaInvoice.paymentReference
    );
    db.prepare('UPDATE customer_checkouts SET hold_expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', expiringId);
    db.prepare('UPDATE customer_proforma_invoices SET due_at = ? WHERE checkout_id = ?').run('2020-01-01T00:00:00.000Z', expiringId);
    db.prepare(
      `UPDATE capacity_reservations SET expires_at = ?
       WHERE order_id IN (SELECT order_id FROM customer_checkout_items WHERE checkout_id = ?)`
    ).run('2020-01-01T00:00:00.000Z', expiringId);

    const overview = await srv.request('/commerce/overview', { token: custAToken });
    const expired = overview.json.checkouts.find((item: any) => item.id === expiringId);
    expect(expired.status).toBe('expired');
    expect(expired.proformaInvoice.status).toBe('expired');
    expect(expired.items[0].reservations[0].status).toBe('expired');
  });

  it('lets finance configure official manual payment details and exposes only enabled methods to customers', async () => {
    const initial = await srv.request('/admin/payment-methods', { token: adminToken });
    expect(initial.status).toBe(200);
    expect(initial.json.methods).toHaveLength(6);
    expect(initial.json.methods.every((method: any) => method.enabled === false)).toBe(true);

    const customerBefore = await srv.request('/commerce/overview', { token: custAToken });
    expect(customerBefore.status).toBe(200);
    expect(customerBefore.json.paymentMethods).toEqual([]);

    const missingAccount = await srv.request('/admin/payment-methods/telebirr', {
      method: 'PATCH',
      token: adminToken,
      body: { enabled: true },
    });
    expect(missingAccount.status).toBe(400);
    expect(missingAccount.json.code).toBe('OFFICIAL_ACCOUNT_REQUIRED');

    const unsupportedGateway = await srv.request('/admin/payment-methods/chapa', {
      method: 'PATCH',
      token: adminToken,
      body: { enabled: true, accountName: 'Example Merchant', accountIdentifier: 'merchant-1' },
    });
    expect(unsupportedGateway.status).toBe(409);
    expect(unsupportedGateway.json.code).toBe('PROVIDER_API_NOT_CONFIGURED');

    const customerForbidden = await srv.request('/admin/payment-methods', { token: custAToken });
    expect(customerForbidden.status).toBe(403);

    const configured = await srv.request('/admin/payment-methods/cbe', {
      method: 'PATCH',
      token: adminToken,
      body: {
        enabled: true,
        accountName: 'Official Receiving Account',
        accountIdentifier: '001234567890',
        branchName: 'Addis Ababa Main',
        instructions: 'Include the invoice reference in the transfer note.',
      },
    });
    expect(configured.status).toBe(200);
    expect(configured.json.method.enabled).toBe(true);

    const customerAfter = await srv.request('/commerce/overview', { token: custAToken });
    expect(customerAfter.json.paymentMethods).toHaveLength(1);
    expect(customerAfter.json.paymentMethods[0]).toMatchObject({
      methodCode: 'cbe',
      accountName: 'Official Receiving Account',
      accountIdentifier: '001234567890',
      branchName: 'Addis Ababa Main',
    });
    expect(customerAfter.json.paymentMethods[0]).not.toHaveProperty('updatedByEmail');
  });
});
