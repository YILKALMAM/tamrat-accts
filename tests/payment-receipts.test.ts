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

async function startTestServer(
  db: Database.Database,
  options: { receiptScanner: (filePath: string) => Promise<'clean' | 'infected' | 'unavailable'>; receiptStorageRoot: string }
) {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter(db, options));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;
  async function request(
    url: string,
    opts: { method?: string; body?: unknown; token?: string } = {}
  ) {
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

describe('Customer payment receipt submission and finance review', () => {
  let db: Database.Database;
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let storageRoot: string;
  let adminToken: string;
  let customerAToken: string;
  let customerBToken: string;
  let scannerResult: 'clean' | 'infected' | 'unavailable';
  let scannerCalls: number;
  let checkoutA: any;
  let checkoutB: any;

  beforeEach(async () => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    db.prepare(
      `INSERT OR IGNORE INTO products (id, name, category, billing_model, monthly_fee_usd, included_tokens, included_gpu_hours, description, status)
       VALUES ('prod_et_pkg04', 'Storage 1TB', 'Storage', 'monthly_subscription', 2200, 0, 0, '1TB Storage', 'active')`
    ).run();
    ensureCoreCatalogDefaults(db);
    storageRoot = await mkdtemp(path.join(os.tmpdir(), 'accts-payment-receipts-'));
    scannerResult = 'clean';
    scannerCalls = 0;
    server = await startTestServer(db, {
      receiptStorageRoot: storageRoot,
      receiptScanner: async () => {
        scannerCalls += 1;
        return scannerResult;
      },
    });

    const passwordHash = hashPassword('ReceiptTest#2026');
    const users = [
      ['usr_receipt_admin', null, 'admin@receipt.test', 'role_super_admin'],
      ['usr_receipt_customer_a', 'cust_cobalt', 'a@receipt.test', 'role_cust_admin'],
      ['usr_receipt_customer_b', 'cust_meridian', 'b@receipt.test', 'role_cust_admin'],
    ];
    const insertUser = db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES (?, 'org_stratum', ?, ?, ?, ?, ?, 0, 'active', datetime('now'))`
    );
    for (const [id, customerId, email, role] of users) {
      insertUser.run(id, customerId, email, email, role, passwordHash);
    }

    const login = async (email: string) => {
      const result = await server.request('/auth/login', { body: { emailOrPhone: email, password: 'ReceiptTest#2026' } });
      expect(result.status).toBe(200);
      return result.json.token as string;
    };
    adminToken = await login('admin@receipt.test');
    customerAToken = await login('a@receipt.test');
    customerBToken = await login('b@receipt.test');

    const configured = await server.request('/admin/payment-methods/cbe', {
      method: 'PATCH',
      token: adminToken,
      body: {
        enabled: true,
        accountName: 'Official ACCTS Account',
        accountIdentifier: '100000000001',
        branchName: 'Addis Ababa',
        instructions: 'Use the invoice reference.',
      },
    });
    expect(configured.status).toBe(200);

    const createCheckout = async (token: string, key: string) => {
      const preview = await server.request('/commerce/checkout-preview', {
        token,
        body: { items: [{ productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly' }] },
      });
      expect(preview.status).toBe(200);
      const result = await server.request('/commerce/checkouts', {
        token,
        body: {
          items: [{ productId: 'prod_et_pkg04', quantity: 1, billingCycle: 'monthly' }],
          idempotencyKey: key,
          expectedTotalEtb: preview.json.totalEtb,
        },
      });
      expect(result.status).toBe(201);
      return result.json.checkout;
    };
    checkoutA = await createCheckout(customerAToken, 'receipt-checkout-a');
    checkoutB = await createCheckout(customerBToken, 'receipt-checkout-b');
  });

  afterEach(async () => {
    await server.close();
    db.close();
    await rm(storageRoot, { recursive: true, force: true });
  });

  const receiptBody = (checkout: any, overrides: Record<string, unknown> = {}) => ({
    methodCode: 'cbe',
    paymentReference: checkout.proformaInvoice.paymentReference,
    receivingAccountIdentifier: '100000000001',
    transactionNumber: 'CBE-TXN-0001',
    amountEtb: checkout.proformaInvoice.totalEtb,
    transferDate: new Date().toISOString().slice(0, 10),
    mimeType: 'application/pdf',
    dataBase64: VALID_PDF_BASE64,
    ...overrides,
  });

  it('rejects fake file signatures and fails closed when scanning is infected or unavailable', async () => {
    const fakeFile = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA, { dataBase64: Buffer.from('not a PDF').toString('base64') }),
    });
    expect(fakeFile.status).toBe(400);
    expect(fakeFile.json.code).toBe('RECEIPT_TYPE_MISMATCH');

    scannerResult = 'infected';
    const infected = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA),
    });
    expect(infected.status).toBe(400);
    expect(infected.json.code).toBe('MALWARE_DETECTED');

    scannerResult = 'unavailable';
    const unavailable = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA),
    });
    expect(unavailable.status).toBe(503);
    expect(unavailable.json.code).toBe('MALWARE_SCANNER_UNAVAILABLE');
    expect((db.prepare('SELECT COUNT(*) AS count FROM customer_payment_submissions').get() as any).count).toBe(0);
    expect(scannerCalls).toBe(2);
  });

  it('checks payment reference and receiving account, blocks duplicate transaction IDs, and leaves clean receipts unpaid', async () => {
    const wrongReference = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA, { paymentReference: 'PAY-WRONG' }),
    });
    expect(wrongReference.status).toBe(400);
    expect(wrongReference.json.code).toBe('PAYMENT_REFERENCE_MISMATCH');

    const wrongAccount = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA, { receivingAccountIdentifier: 'wrong-account' }),
    });
    expect(wrongAccount.status).toBe(400);
    expect(wrongAccount.json.code).toBe('RECEIVING_ACCOUNT_MISMATCH');

    const submitted = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA),
    });
    expect(submitted.status).toBe(201);
    expect(submitted.json.payment.status).toBe('under_review');
    expect((db.prepare('SELECT status FROM customer_checkouts WHERE id = ?').get(checkoutA.id) as any).status).toBe('under_review');
    expect((db.prepare('SELECT status FROM customer_proforma_invoices WHERE checkout_id = ?').get(checkoutA.id) as any).status).toBe('issued');

    const duplicate = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA, { transactionNumber: ' CBE-TXN-0001 ' }),
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.json.code).toBe('DUPLICATE_TRANSACTION');
  });

  it('keeps customer data tenant-scoped and does not allow finance actions by a customer', async () => {
    const crossTenant = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerBToken,
      body: receiptBody(checkoutA),
    });
    expect(crossTenant.status).toBe(404);

    const ownOverview = await server.request('/commerce/overview', { token: customerBToken });
    expect(ownOverview.status).toBe(200);
    expect(ownOverview.json.checkouts.map((item: any) => item.id)).toContain(checkoutB.id);
    expect(ownOverview.json.checkouts.map((item: any) => item.id)).not.toContain(checkoutA.id);

    const customerFinanceQueue = await server.request('/admin/commerce/payments', { token: customerBToken });
    expect(customerFinanceQueue.status).toBe(403);
  });

  it('supports partial confirmation and requires a recorded resolution for overpayment without releasing resources', async () => {
    const invoiceTotal = checkoutA.proformaInvoice.totalEtb;
    const first = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA, { amountEtb: 100 }),
    });
    expect(first.status).toBe(201);
    const partial = await server.request(`/admin/commerce/payments/${first.json.payment.id}/review`, {
      token: adminToken,
      body: { decision: 'confirm' },
    });
    expect(partial.status).toBe(200);
    expect((db.prepare('SELECT status FROM customer_checkouts WHERE id = ?').get(checkoutA.id) as any).status).toBe('under_review');

    const second = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA, { amountEtb: invoiceTotal, transactionNumber: 'CBE-TXN-0002' }),
    });
    expect(second.status).toBe(201);
    const unresolved = await server.request(`/admin/commerce/payments/${second.json.payment.id}/review`, {
      token: adminToken,
      body: { decision: 'confirm' },
    });
    expect(unresolved.status).toBe(409);
    expect(unresolved.json.code).toBe('OVERPAYMENT_RESOLUTION_REQUIRED');

    const resolved = await server.request(`/admin/commerce/payments/${second.json.payment.id}/review`, {
      token: adminToken,
      body: { decision: 'confirm', reviewNote: 'Customer credit approved by finance.', overpaymentResolution: 'manual_credit' },
    });
    expect(resolved.status).toBe(200);
    expect((db.prepare('SELECT status FROM customer_checkouts WHERE id = ?').get(checkoutA.id) as any).status).toBe('paid');
    expect((db.prepare('SELECT status FROM customer_proforma_invoices WHERE checkout_id = ?').get(checkoutA.id) as any).status).toBe('paid');
    const reservations = db.prepare(
      "SELECT status FROM capacity_reservations WHERE order_id IN (SELECT order_id FROM customer_checkout_items WHERE checkout_id = ?)"
    ).all(checkoutA.id) as Array<{ status: string }>;
    expect(reservations.length).toBeGreaterThan(0);
    expect(reservations.every((reservation) => reservation.status === 'active')).toBe(true);
  });

  it('records late receipts without allowing them to confirm or restore an expired hold', async () => {
    db.prepare('UPDATE customer_checkouts SET hold_expires_at = ? WHERE id = ?').run(
      '2020-01-01T00:00:00.000Z',
      checkoutA.id
    );
    const lateReceipt = await server.request(`/commerce/checkouts/${checkoutA.id}/payments`, {
      token: customerAToken,
      body: receiptBody(checkoutA, { transactionNumber: 'CBE-LATE-0001' }),
    });
    expect(lateReceipt.status).toBe(201);
    expect(lateReceipt.json.payment.status).toBe('late');
    expect((db.prepare('SELECT status FROM customer_checkouts WHERE id = ?').get(checkoutA.id) as any).status).toBe('expired');

    const financeQueue = await server.request('/admin/commerce/payments?status=late', { token: adminToken });
    expect(financeQueue.status).toBe(200);
    expect(financeQueue.json.payments).toHaveLength(1);
    const confirmLate = await server.request(`/admin/commerce/payments/${lateReceipt.json.payment.id}/review`, {
      token: adminToken,
      body: { decision: 'confirm' },
    });
    expect(confirmLate.status).toBe(409);
    expect(confirmLate.json.code).toBe('LATE_PAYMENT_REQUIRES_MANUAL_RESOLUTION');
  });
});
