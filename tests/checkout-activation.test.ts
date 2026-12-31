import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'net';
import type Database from 'better-sqlite3';
import { initDatabase } from '../server/db/database';
import { seedDatabaseIfEmpty } from '../server/db/seed';
import { createApiRouter } from '../server/routes/api';
import { hashPassword } from '../server/security/crypto';
import { ensureCoreCatalogDefaults } from '../server/services/catalogOrders';

const VALID_PDF_BASE64 = Buffer.from('%PDF-1.4\nreceipt\n%%EOF', 'ascii').toString('base64');

async function startTestServer(db: Database.Database, receiptStorageRoot: string) {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter(db, {
    receiptScanner: async () => 'clean',
    receiptStorageRoot,
  }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;
  async function request(url: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    const res = await fetch(`${baseUrl}${url}`, {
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
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

describe('Paid checkout activation', () => {
  let db: Database.Database;
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let adminToken: string;
  let customerToken: string;
  let checkout: any;
  let storageReservation: number;
  let receiptStorageRoot: string;

  beforeEach(async () => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    db.prepare(
      `INSERT OR IGNORE INTO products (id, name, category, billing_model, monthly_fee_usd, included_tokens, included_gpu_hours, description, status)
       VALUES ('prod_et_pkg04', 'Storage 1TB', 'Storage', 'monthly_subscription', 2200, 0, 0, '1TB Storage', 'active')`
    ).run();
    ensureCoreCatalogDefaults(db);
    receiptStorageRoot = await mkdtemp(path.join(os.tmpdir(), 'accts-activation-receipts-'));
    server = await startTestServer(db, receiptStorageRoot);
    const passwordHash = hashPassword('ActivationTest#2026');
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_activation_admin', 'org_stratum', NULL, 'admin@activation.test', 'Activation Admin', 'role_super_admin', ?, 0, 'active', datetime('now'))`
    ).run(passwordHash);
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_activation_customer', 'org_stratum', 'cust_cobalt', 'customer@activation.test', 'Activation Customer', 'role_cust_admin', ?, 0, 'active', datetime('now'))`
    ).run(passwordHash);
    const adminLogin = await server.request('/auth/login', {
      body: { emailOrPhone: 'admin@activation.test', password: 'ActivationTest#2026' },
    });
    const customerLogin = await server.request('/auth/login', {
      body: { emailOrPhone: 'customer@activation.test', password: 'ActivationTest#2026' },
    });
    expect(adminLogin.status).toBe(200);
    expect(customerLogin.status).toBe(200);
    adminToken = adminLogin.json.token;
    customerToken = customerLogin.json.token;

    const enabled = await server.request('/admin/payment-methods/cbe', {
      method: 'PATCH',
      token: adminToken,
      body: {
        enabled: true,
        accountName: 'Official ACCTS Account',
        accountIdentifier: '100000000001',
        branchName: '',
        instructions: '',
      },
    });
    expect(enabled.status).toBe(200);
    const items = [{ productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly' }];
    const preview = await server.request('/commerce/checkout-preview', { token: customerToken, body: { items } });
    expect(preview.status).toBe(200);
    const created = await server.request('/commerce/checkouts', {
      token: customerToken,
      body: { items, idempotencyKey: 'activation-checkout-1', expectedTotalEtb: preview.json.totalEtb },
    });
    expect(created.status).toBe(201);
    checkout = created.json.checkout;
    const storageReservationRow = db.prepare(
      "SELECT quantity FROM capacity_reservations WHERE order_id = ? AND resource_type = 'storage'"
    ).get(checkout.items[0].order_id) as { quantity: number } | undefined;
    storageReservation = Number(storageReservationRow?.quantity);
    const submitted = await server.request(`/commerce/checkouts/${checkout.id}/payments`, {
      token: customerToken,
      body: {
        methodCode: 'cbe',
        paymentReference: checkout.proformaInvoice.paymentReference,
        receivingAccountIdentifier: '100000000001',
        transactionNumber: 'ACTIVATION-TXN-1',
        amountEtb: checkout.proformaInvoice.totalEtb,
        transferDate: new Date().toISOString().slice(0, 10),
        mimeType: 'application/pdf',
        dataBase64: VALID_PDF_BASE64,
      },
    });
    expect(submitted.status).toBe(201);
    const confirmed = await server.request(`/admin/commerce/payments/${submitted.json.payment.id}/review`, {
      token: adminToken,
      body: { decision: 'confirm' },
    });
    expect(confirmed.status).toBe(200);
  });

  afterEach(async () => {
    await server.close();
    db.close();
    await rm(receiptStorageRoot, { recursive: true, force: true });
  });

  it('rechecks capacity, issues one paid ETB invoice, creates one manual task, and prevents double release', async () => {
    const before = db.prepare("SELECT committed_capacity FROM resource_capacity_pools WHERE resource_type = 'storage'").get() as {
      committed_capacity: number;
    };
    const activation = await server.request(`/admin/commerce/checkouts/${checkout.id}/activate`, {
      token: adminToken,
      body: {},
    });
    expect(activation.status).toBe(201);
    expect(activation.json.checkoutStatus).toBe('activating');
    expect(activation.json.finalInvoice.currency).toBe('ETB');
    expect(activation.json.finalInvoice.status).toBe('paid');
    expect(activation.json.finalInvoice.totalEtb).toBe(checkout.proformaInvoice.totalEtb);
    expect(activation.json.provisioningTask.status).toBe('open');
    expect((db.prepare("SELECT committed_capacity FROM resource_capacity_pools WHERE resource_type = 'storage'").get() as any).committed_capacity)
      .toBeCloseTo(before.committed_capacity + storageReservation);
    expect((db.prepare("SELECT status FROM capacity_reservations WHERE order_id = ? AND resource_type = 'storage'").get(checkout.items[0].order_id) as any).status)
      .toBe('converted');

    const duplicate = await server.request(`/admin/commerce/checkouts/${checkout.id}/activate`, {
      token: adminToken,
      body: {},
    });
    expect(duplicate.status).toBe(200);
    expect(duplicate.json.duplicate).toBe(true);
    expect((db.prepare('SELECT COUNT(*) AS count FROM customer_final_invoices WHERE checkout_id = ?').get(checkout.id) as any).count)
      .toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS count FROM customer_provisioning_tasks WHERE checkout_id = ?').get(checkout.id) as any).count)
      .toBe(1);

    const taskId = activation.json.provisioningTask.id;
    const started = await server.request(`/admin/commerce/activation-tasks/${taskId}/start`, {
      token: adminToken,
      body: {},
    });
    expect(started.status).toBe(200);
    expect(started.json.task.status).toBe('in_progress');
    const completed = await server.request(`/admin/commerce/activation-tasks/${taskId}/complete`, {
      token: adminToken,
      body: { completionNote: 'Storage provisioned and connectivity checked.' },
    });
    expect(completed.status).toBe(200);
    expect(completed.json.status).toBe('active');
    const secondCompletion = await server.request(`/admin/commerce/activation-tasks/${taskId}/complete`, {
      token: adminToken,
      body: { completionNote: 'Duplicate completion request.' },
    });
    expect(secondCompletion.status).toBe(200);
    expect(secondCompletion.json.duplicate).toBe(true);

    const overview = await server.request('/commerce/overview', { token: customerToken });
    expect(overview.status).toBe(200);
    const customerCheckout = overview.json.checkouts.find((item: any) => item.id === checkout.id);
    expect(customerCheckout.status).toBe('active');
    expect(customerCheckout.finalInvoice.invoiceNumber).toBe(activation.json.finalInvoice.invoiceNumber);
    expect(customerCheckout.provisioningTask.status).toBe('completed');
  });

  it('keeps resources reserved and creates no invoice or task if capacity is no longer available', async () => {
    db.prepare("UPDATE resource_capacity_pools SET total_capacity = 0 WHERE resource_type = 'storage'").run();
    const failed = await server.request(`/admin/commerce/checkouts/${checkout.id}/activate`, {
      token: adminToken,
      body: {},
    });
    expect(failed.status).toBe(409);
    expect(failed.json.code).toBe('CAPACITY_CHANGED');
    expect((db.prepare('SELECT status FROM customer_checkouts WHERE id = ?').get(checkout.id) as any).status).toBe('paid');
    expect((db.prepare("SELECT status FROM capacity_reservations WHERE order_id = ? AND resource_type = 'storage'").get(checkout.items[0].order_id) as any).status)
      .toBe('active');
    expect((db.prepare('SELECT COUNT(*) AS count FROM customer_final_invoices WHERE checkout_id = ?').get(checkout.id) as any).count)
      .toBe(0);
    expect((db.prepare('SELECT COUNT(*) AS count FROM customer_provisioning_tasks WHERE checkout_id = ?').get(checkout.id) as any).count)
      .toBe(0);
  });
});
