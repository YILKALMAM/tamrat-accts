import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import type Database from 'better-sqlite3';
import { initDatabase } from '../server/db/database';
import { seedDatabaseIfEmpty } from '../server/db/seed';
import { createApiRouter } from '../server/routes/api';
import { hashPassword } from '../server/security/crypto';
import { recomputeAllChurnAndHealth } from '../server/services/churn';
import { getCustomerResourceDashboard } from '../server/services/customerResourceDashboard';

async function startTestServer(db: Database.Database) {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;
  async function request(url: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    const response = await fetch(`${baseUrl}${url}`, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const rawText = await response.text();
    let json: any = null;
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
    return { status: response.status, rawText, json };
  }
  return {
    request,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

describe('Live usage evidence and customer-care metrics', () => {
  let db: Database.Database;
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let adminToken: string;
  let customerToken: string;

  beforeEach(async () => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    db.prepare(
      `INSERT OR IGNORE INTO products (id, name, category, billing_model, monthly_fee_usd, included_tokens, included_gpu_hours, description, status)
       VALUES ('prod_et_pkg01', 'Compute Basic 4 vCPU 8GB', 'Cloud Compute', 'monthly_subscription', 4500, 0, 0, '4 vCPU 8GB', 'active')`
    ).run();
    db.prepare(
      `INSERT INTO subscriptions (id, customer_id, product_id, billing_cycle, monthly_recurring_usd, committed_tokens, committed_gpu_hours, status, started_at, renews_at)
       VALUES ('sub_live_cpu', 'cust_cobalt', 'prod_et_pkg01', 'monthly', 4500, 0, 0, 'active', date('now', '-60 days'), date('now', '+300 days'))`
    ).run();
    server = await startTestServer(db);
    const passwordHash = hashPassword('LiveUsageTest#2026');
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_live_usage_admin', 'org_stratum', NULL, 'admin@live-usage.test', 'Live Usage Admin', 'role_super_admin', ?, 0, 'active', datetime('now'))`
    ).run(passwordHash);
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_live_usage_customer', 'org_stratum', 'cust_cobalt', 'customer@live-usage.test', 'Live Usage Customer', 'role_cust_admin', ?, 0, 'active', datetime('now'))`
    ).run(passwordHash);
    const login = async (email: string) => {
      const response = await server.request('/auth/login', {
        body: { emailOrPhone: email, password: 'LiveUsageTest#2026' },
      });
      expect(response.status).toBe(200);
      return response.json.token as string;
    };
    adminToken = await login('admin@live-usage.test');
    customerToken = await login('customer@live-usage.test');
  });

  afterEach(async () => {
    await server.close();
    db.close();
  });

  it('only suggests package changes from fresh live history and exposes weekly/monthly totals', async () => {
    const today = new Date();
    for (let daysAgo = 29; daysAgo >= 0; daysAgo -= 1) {
      const day = new Date(today.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);
      const ingested = await server.request('/internal/resource-usage', {
        token: adminToken,
        body: {
          customerId: 'cust_cobalt',
          subscriptionId: 'sub_live_cpu',
          resourceType: 'cpu',
          resourceCapacity: 4,
          unit: 'vCPU',
          utilizationPct: 90,
          usageDate: day,
        },
      });
      expect(ingested.status).toBe(201);
      expect(ingested.json.usage.source).toBe('live');
    }

    const customerDashboard = await server.request('/portal/resources?days=30', { token: customerToken });
    expect(customerDashboard.status).toBe(200);
    expect(customerDashboard.json.dataSource.mode).toBe('live_data');
    expect(customerDashboard.json.dataSource.isLive).toBe(true);
    const cpu = customerDashboard.json.resources.find((resource: any) => resource.resourceType === 'cpu');
    expect(cpu.weeklyUsed).toBeCloseTo(25.2);
    expect(cpu.monthlyUsed).toBeCloseTo(108);
    expect(cpu.recommendation.direction).toBe('upgrade');
    expect(cpu.forecast.historyDays).toBeGreaterThanOrEqual(14);

    const internalMetrics = recomputeAllChurnAndHealth(db);
    const customerMetric = internalMetrics.find((item) => item.customerId === 'cust_cobalt');
    expect(customerMetric?.dataSufficiency).toBe('sufficient');
    expect(customerMetric?.liveUsageDays).toBeGreaterThanOrEqual(14);
    expect(customerMetric?.segment).toBeTruthy();
    expect(customerMetric?.lifetimeValue.dataSufficiency).toBe('sufficient');
    expect(customerMetric?.lifetimeValue.paidInvoiceCount).toBeGreaterThan(0);
    expect((await server.request('/internal/resource-usage', {
      token: customerToken,
      body: {
        customerId: 'cust_cobalt',
        subscriptionId: 'sub_live_cpu',
        resourceType: 'cpu',
        resourceCapacity: 4,
        unit: 'vCPU',
        utilizationPct: 80,
        usageDate: today.toISOString().slice(0, 10),
      },
    })).status).toBe(403);
  });

  it('marks empty or sparse usage as insufficient and never promotes sample telemetry to a live recommendation', () => {
    const empty = getCustomerResourceDashboard(db, 'cust_cobalt')!;
    expect(empty.dataSource.mode).toBe('no_data');
    const cpu = empty.resources.find((resource) => resource.resourceType === 'cpu')!;
    expect(cpu.recommendation.direction).toBe('insufficient_data');
    expect(cpu.forecast.status).toBe('insufficient_history');

    const today = new Date().toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO subscription_resource_usage_daily (
         subscription_id, customer_id, package_id, resource_type, resource_capacity,
         unit, utilization_pct, usage_date, source_kind
       ) VALUES ('sub_live_cpu', 'cust_cobalt', 'prod_et_pkg01', 'cpu', 4, 'vCPU', 95, ?, 'sample')`
    ).run(today);
    const sampleDashboard = getCustomerResourceDashboard(db, 'cust_cobalt')!;
    expect(sampleDashboard.dataSource.mode).toBe('sample_data');
    expect(sampleDashboard.resources.find((resource) => resource.resourceType === 'cpu')?.recommendation.direction)
      .toBe('insufficient_data');
  });
});
