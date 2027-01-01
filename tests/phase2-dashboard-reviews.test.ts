import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import type Database from 'better-sqlite3';
import { initDatabase } from '../server/db/database';
import { seedDatabaseIfEmpty } from '../server/db/seed';
import { createApiRouter } from '../server/routes/api';
import { getCustomerResourceDashboard } from '../server/services/customerResourceDashboard';
import { hashPassword } from '../server/security/crypto';
import type { OtpDeliveryAdapter, OtpDeliveryMessage } from '../server/services/registrationVerification';

class SpyOtpAdapter implements OtpDeliveryAdapter {
  public lastCode = '';
  async send(msg: OtpDeliveryMessage) {
    this.lastCode = msg.code;
    return { status: 'sent' as const, provider: 'spy' };
  }
}

async function startTestServer(db: Database.Database, adapter?: OtpDeliveryAdapter) {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db, adapter ? { otpDeliveryAdapter: adapter } : {}));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  async function request(path: string, opts: { method?: string; body?: unknown; token?: string; ip?: string } = {}) {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
    if (opts.ip) headers['X-Forwarded-For'] = opts.ip;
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
  ins.run('prod_et_pkg06', 'Connectivity 100 Mbps', 'Connectivity', 12000, '100 Mbps Connectivity');
}

describe('Phase 2: Resource Usage Dashboard, Honest Forecasts, Alerts & Flagged Registration Admin Review', () => {
  let db: Database.Database;
  let spy: SpyOtpAdapter;
  let srv: Awaited<ReturnType<typeof startTestServer>>;
  let adminToken: string;
  let customerAToken: string;

  beforeEach(async () => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    seedCorePackagesIfMissing(db);
    spy = new SpyOtpAdapter();
    srv = await startTestServer(db, spy);

    const pwHash = hashPassword('Phase2Pass#2026');
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_p2_admin', 'org_stratum', NULL, 'secadmin@aacts.et', 'Security Admin', 'role_security', ?, 0, 'active', datetime('now'))`
    ).run(pwHash);
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_p2_cust_a', 'org_stratum', 'cust_cobalt', 'a@cobalt.io', 'Cobalt Admin', 'role_cust_admin', ?, 0, 'active', datetime('now'))`
    ).run(pwHash);

    const adminLogin = await srv.request('/auth/login', {
      body: { emailOrPhone: 'secadmin@aacts.et', password: 'Phase2Pass#2026' },
    });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.json.token;

    const custALogin = await srv.request('/auth/login', {
      body: { emailOrPhone: 'a@cobalt.io', password: 'Phase2Pass#2026' },
    });
    expect(custALogin.status).toBe(200);
    customerAToken = custALogin.json.token;
  });

  afterEach(async () => {
    await srv.close();
    db.close();
  });

  it('enforces cross-customer HTTP 404 + security logging on GET /portal/resources and RBAC on admin registration review endpoints', async () => {
    // Own resource dashboard succeeds
    const own = await srv.request('/portal/resources?customerId=cust_cobalt', { token: customerAToken });
    expect(own.status).toBe(200);
    expect(own.json.customer.id).toBe('cust_cobalt');
    expect(own.json.dataSource.mode).toBe('no_data');
    expect(own.json.dataSource.label).toBe('No usage data');
    expect(own.json.dataSource.isLive).toBe(false);
    expect((await srv.request('/churn', { token: customerAToken })).status).toBe(403);

    const threatsBefore = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM security_threat_events WHERE threat_type = 'cross_tenant_access'")
        .get() as { cnt: number }
    ).cnt;
    const auditsBefore = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM audit_events WHERE action = 'CROSS_TENANT_ACCESS_BLOCKED'")
        .get() as { cnt: number }
    ).cnt;

    // Cross-customer request MUST return 404 and log security + audit events
    const probe = await srv.request('/portal/resources?customerId=cust_meridian', { token: customerAToken });
    expect(probe.status).toBe(404);
    expect(probe.json.error).toBe('Resource not found.');

    const threatsAfter = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM security_threat_events WHERE threat_type = 'cross_tenant_access'")
        .get() as { cnt: number }
    ).cnt;
    const auditsAfter = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM audit_events WHERE action = 'CROSS_TENANT_ACCESS_BLOCKED'")
        .get() as { cnt: number }
    ).cnt;
    expect(threatsAfter - threatsBefore).toBe(1);
    expect(auditsAfter - auditsBefore).toBe(1);

    // Customer cannot access admin flagged-registration endpoints
    expect((await srv.request('/admin/registrations/flagged', { token: customerAToken })).status).toBe(403);
    expect(
      (
        await srv.request('/admin/registrations/cust_meridian/review', {
          token: customerAToken,
          body: { decision: 'approve' },
        })
      ).status
    ).toBe(403);
  });

  it('allows admins to approve and reject flagged registrations with audit entries and enforces sign-in gating', async () => {
    // Trigger rapid-burst (>=3 prior from same IP) + disposable email risk score (>= 70)
    for (let i = 1; i <= 3; i++) {
      await srv.request('/auth/register-customer', {
        ip: '196.188.70.1',
        body: {
          organizationName: `Burst Co ${i}`,
          fullName: `Burst User ${i}`,
          email: `burst${i}@mailinator.com`,
          password: 'FlaggedUser#2026',
          verificationChannel: 'email',
        },
      });
    }

    const regApprove = await srv.request('/auth/register-customer', {
      ip: '196.188.70.1',
      body: {
        organizationName: 'AB',
        fullName: 'Almaz Worku',
        email: 'almaz@mailinator.com',
        password: 'FlaggedUser#2026',
        verificationChannel: 'email',
      },
    });
    expect(regApprove.status).toBe(201);
    expect(regApprove.json.status).toBe('flagged');

    const regReject = await srv.request('/auth/register-customer', {
      ip: '196.188.70.1',
      body: {
        organizationName: 'XY',
        fullName: 'Bad Actor',
        email: 'reject@mailinator.com',
        password: 'FlaggedUser#2026',
        verificationChannel: 'email',
      },
    });
    expect(regReject.status).toBe(201);
    expect(regReject.json.status).toBe('flagged');

    const approveCust = db
      .prepare('SELECT id FROM customers WHERE contact_email = ?')
      .get('almaz@mailinator.com') as { id: string };
    const rejectCust = db
      .prepare('SELECT id FROM customers WHERE contact_email = ?')
      .get('reject@mailinator.com') as { id: string };

    // Admin sees both in flagged queue
    const queue = await srv.request('/admin/registrations/flagged?status=flagged', { token: adminToken });
    expect(queue.status).toBe(200);
    const ids = queue.json.registrations.map((r: any) => r.customer_id);
    expect(ids).toContain(approveCust.id);
    expect(ids).toContain(rejectCust.id);
    expect(queue.rawText).not.toContain('password_hash');
    expect(queue.rawText).not.toContain('code_hash');

    // Approve first registration -> audit logged & sign-in succeeds
    const approveRes = await srv.request(`/admin/registrations/${approveCust.id}/review`, {
      token: adminToken,
      body: { decision: 'approve', notes: 'Verified Ethiopian trade license by phone.' },
    });
    expect(approveRes.status).toBe(200);
    expect(approveRes.json.customer.account_verification_status).toBe('verified');
    expect(approveRes.json.customer.status).toBe('active');

    const approveAudit = db
      .prepare(
        "SELECT action, actor_email, resource_id FROM audit_events WHERE action = 'REGISTRATION_FLAG_APPROVED' AND resource_id = ?"
      )
      .get(approveCust.id) as any;
    expect(approveAudit?.actor_email).toBe('secadmin@aacts.et');

    const loginApproved = await srv.request('/auth/login', {
      body: { emailOrPhone: 'almaz@mailinator.com', password: 'FlaggedUser#2026' },
    });
    expect(loginApproved.status).toBe(200);
    expect(loginApproved.json.token).toBeTruthy();

    // Reject second registration -> audit logged & sign-in blocked
    const rejectRes = await srv.request(`/admin/registrations/${rejectCust.id}/review`, {
      token: adminToken,
      body: { decision: 'reject', notes: 'Disposable email and unverifiable company details.' },
    });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.json.customer.status).toBe('suspended');

    const rejectAudit = db
      .prepare(
        "SELECT action, actor_email, resource_id FROM audit_events WHERE action = 'REGISTRATION_FLAG_REJECTED' AND resource_id = ?"
      )
      .get(rejectCust.id) as any;
    expect(rejectAudit?.actor_email).toBe('secadmin@aacts.et');

    const loginRejected = await srv.request('/auth/login', {
      body: { emailOrPhone: 'reject@mailinator.com', password: 'FlaggedUser#2026' },
    });
    expect(loginRejected.status).toBe(403);
    expect(loginRejected.json.token).toBeUndefined();
  });

  it('handles zero usage, correct unit conversion (Gbps -> Mbps), 80%/95% alerts, over-quota, and expired subscriptions accurately', () => {
    // Customer 1: Zero usage on active CPU/RAM/Storage/Connectivity package
    db.prepare(
      `INSERT INTO customers (id, org_id, organization_name, category, industry, country, contact_name, contact_email, account_manager, status, currency, tax_rate_pct)
       VALUES ('cust_zero', 'org_stratum', 'Zero Usage PLC', 'SME', 'IT', 'Ethiopia', 'Z', 'zero@example.et', 'Auto', 'active', 'ETB', 15.0)`
    ).run();
    db.prepare(
      `INSERT INTO subscriptions (id, customer_id, product_id, billing_cycle, monthly_recurring_usd, committed_tokens, committed_gpu_hours, status, started_at, renews_at)
       VALUES ('sub_zero_cpu', 'cust_zero', 'prod_et_pkg01', 'monthly', 4500, 0, 0, 'active', '2026-12-01', '2027-01-31')`
    ).run();

    const zeroDash = getCustomerResourceDashboard(db, 'cust_zero', { todayIso: '2026-12-30' })!;
    const zeroCpu = zeroDash.resources.find((r) => r.resourceType === 'cpu')!;
    expect(zeroCpu.purchased).toBe(4);
    expect(zeroCpu.unit).toBe('vCPU cores');
    expect(zeroCpu.used).toBe(0);
    expect(zeroCpu.remaining).toBe(4);
    expect(zeroCpu.utilizationPct).toBe(0);
    expect(zeroCpu.alertLevel).toBe('zero_usage');
    expect(zeroCpu.forecast.status).toBe('insufficient_history');
    expect(zeroCpu.forecast.estimatedRunOutDate).toBeNull();
    expect(zeroDash.dataSource.label).toBe('No usage data');

    // Customer 2: Over-quota (allocated 6 vCPU vs purchased 4 vCPU at 100%) + 80% warning (RAM) + 95% critical (Storage) + unit conversion (0.1 Gbps -> 100 Mbps)
    db.prepare(
      `INSERT INTO customers (id, org_id, organization_name, category, industry, country, contact_name, contact_email, account_manager, status, currency, tax_rate_pct)
       VALUES ('cust_alerts', 'org_stratum', 'Alert Stress PLC', 'SME', 'Fintech', 'Ethiopia', 'A', 'alerts@example.et', 'Auto', 'active', 'ETB', 15.0)`
    ).run();
    db.prepare(
      `INSERT INTO subscriptions (id, customer_id, product_id, billing_cycle, monthly_recurring_usd, committed_tokens, committed_gpu_hours, status, started_at, renews_at)
       VALUES
         ('sub_al_cmp', 'cust_alerts', 'prod_et_pkg01', 'monthly', 4500, 0, 0, 'active', '2026-12-01', '2027-02-01'),
         ('sub_al_stg', 'cust_alerts', 'prod_et_pkg04', 'monthly', 2200, 0, 0, 'active', '2026-12-01', '2027-02-01'),
         ('sub_al_net', 'cust_alerts', 'prod_et_pkg06', 'monthly', 12000, 0, 0, 'active', '2026-12-01', '2027-02-01')`
    ).run();
    const insUsage = db.prepare(
      `INSERT INTO subscription_resource_usage_daily (subscription_id, customer_id, package_id, resource_type, resource_capacity, unit, utilization_pct, usage_date)
       VALUES (?, 'cust_alerts', 'PKG', ?, ?, ?, ?, '2026-12-29')`
    );
    insUsage.run('sub_al_cmp', 'cpu', 6, 'cores', 100); // 6 used vs 4 purchased -> over_quota (+2)
    insUsage.run('sub_al_cmp', 'ram', 8, 'GB', 82); // 82% -> warning (>=80%)
    insUsage.run('sub_al_stg', 'storage', 1, 'TB', 96); // 96% -> critical (>=95%)
    insUsage.run('sub_al_net', 'connectivity', 0.1, 'Gbps', 50); // 50 Mbps used of 100 Mbps -> healthy

    const alertDash = getCustomerResourceDashboard(db, 'cust_alerts', { todayIso: '2026-12-30' })!;
    const cpu = alertDash.resources.find((r) => r.resourceType === 'cpu')!;
    const ram = alertDash.resources.find((r) => r.resourceType === 'ram')!;
    const storage = alertDash.resources.find((r) => r.resourceType === 'storage')!;
    const conn = alertDash.resources.find((r) => r.resourceType === 'connectivity')!;

    expect(cpu.alertLevel).toBe('over_quota');
    expect(cpu.overage).toBe(2);
    expect(cpu.remaining).toBe(0);
    expect(cpu.utilizationPct).toBe(150);
    expect(cpu.forecast.status).toBe('exhausted');

    expect(ram.alertLevel).toBe('warning');
    expect(ram.utilizationPct).toBe(82);

    expect(storage.alertLevel).toBe('critical');
    expect(storage.utilizationPct).toBe(96);

    expect(conn.unit).toBe('Mbps');
    expect(conn.purchased).toBe(100);
    expect(conn.allocated).toBe(100);
    expect(conn.used).toBe(50);
    expect(conn.remaining).toBe(50);
    expect(conn.alertLevel).toBe('healthy');

    // Customer 3: Expired subscription
    db.prepare(
      `INSERT INTO customers (id, org_id, organization_name, category, industry, country, contact_name, contact_email, account_manager, status, currency, tax_rate_pct)
       VALUES ('cust_exp', 'org_stratum', 'Expired PLC', 'SME', 'Retail', 'Ethiopia', 'E', 'exp@example.et', 'Auto', 'active', 'ETB', 15.0)`
    ).run();
    db.prepare(
      `INSERT INTO subscriptions (id, customer_id, product_id, billing_cycle, monthly_recurring_usd, committed_tokens, committed_gpu_hours, status, started_at, renews_at)
       VALUES ('sub_exp_net', 'cust_exp', 'prod_et_pkg06', 'monthly', 12000, 0, 0, 'active', '2026-07-01', '2026-08-01')`
    ).run();

    const expDash = getCustomerResourceDashboard(db, 'cust_exp', { todayIso: '2026-12-30' })!;
    const expConn = expDash.resources.find((r) => r.resourceType === 'connectivity')!;
    expect(expConn.isExpired).toBe(true);
    expect(expConn.purchased).toBe(0);
    expect(expConn.expiredPurchased).toBe(100);
    expect(expConn.expiryDate).toBe('2026-08-01');
    expect(expConn.alertLevel).toBe('expired');
    expect(expDash.expiredSubscriptions.length).toBe(1);
  });

  it('refuses to guess run-out date with short history and projects honestly with >=14 rising daily points', () => {
    db.prepare(
      `INSERT INTO customers (id, org_id, organization_name, category, industry, country, contact_name, contact_email, account_manager, status, currency, tax_rate_pct)
       VALUES ('cust_fc', 'org_stratum', 'Forecast PLC', 'SME', 'Cloud', 'Ethiopia', 'F', 'fc@example.et', 'Auto', 'active', 'ETB', 15.0)`
    ).run();
    db.prepare(
      `INSERT INTO subscriptions (id, customer_id, product_id, billing_cycle, monthly_recurring_usd, committed_tokens, committed_gpu_hours, status, started_at, renews_at)
       VALUES ('sub_fc_stg', 'cust_fc', 'prod_et_pkg04', 'monthly', 2200, 0, 0, 'active', '2026-11-01', '2027-02-01')`
    ).run();

    const insUsage = db.prepare(
      `INSERT INTO subscription_resource_usage_daily (subscription_id, customer_id, package_id, resource_type, resource_capacity, unit, utilization_pct, usage_date)
       VALUES ('sub_fc_stg', 'cust_fc', 'PKG04', 'storage', 1, 'TB', ?, ?)`
    );

    // Only 5 days of history -> insufficient_history (never guesses!)
    for (let i = 4; i >= 0; i--) {
      const date = new Date(Date.parse('2026-12-29T00:00:00Z') - i * 86_400_000).toISOString().slice(0, 10);
      insUsage.run(50 + (4 - i) * 3, date);
    }

    const shortDash = getCustomerResourceDashboard(db, 'cust_fc', { todayIso: '2026-12-30' })!;
    const shortStg = shortDash.resources.find((r) => r.resourceType === 'storage')!;
    expect(shortStg.forecast.status).toBe('insufficient_history');
    expect(shortStg.forecast.historyDays).toBe(5);
    expect(shortStg.forecast.estimatedRunOutDate).toBeNull();

    // Add 15 more earlier days (20 total rising days at ~+1%/day -> projected!)
    for (let i = 19; i >= 5; i--) {
      const date = new Date(Date.parse('2026-12-29T00:00:00Z') - i * 86_400_000).toISOString().slice(0, 10);
      insUsage.run(Math.max(10, 50 - (i - 4)), date);
    }

    const fullDash = getCustomerResourceDashboard(db, 'cust_fc', { todayIso: '2026-12-30' })!;
    const fullStg = fullDash.resources.find((r) => r.resourceType === 'storage')!;
    expect(fullStg.forecast.status).toBe('projected');
    expect(fullStg.forecast.historyDays).toBe(20);
    expect(fullStg.forecast.daysUntilFull).toBeGreaterThan(0);
    expect(fullStg.forecast.estimatedRunOutDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('preserves historical token tables and invoices intact without dropping or deleting records', () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const names = new Set(tables.map((t) => t.name));
    expect(names.has('api_usage_events')).toBe(true);
    expect(names.has('api_keys')).toBe(true);
    expect(names.has('invoices')).toBe(true);
    expect(names.has('customer_wallets')).toBe(true);

    const paygExists = db.prepare("SELECT id FROM products WHERE id = 'prod_payg'").get();
    expect(paygExists).toBeTruthy();

    const invoiceCount = (db.prepare('SELECT COUNT(*) as cnt FROM invoices').get() as { cnt: number }).cnt;
    expect(invoiceCount).toBeGreaterThan(0);
  });
});
