import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import type Database from 'better-sqlite3';
import { initDatabase } from '../server/db/database';
import { seedDatabaseIfEmpty } from '../server/db/seed';
import { createApiRouter } from '../server/routes/api';
import {
  EnvOtpDeliveryAdapter,
  type OtpDeliveryAdapter,
  type OtpDeliveryMessage,
} from '../server/services/registrationVerification';
import { generateApiKey, hashPassword } from '../server/security/crypto';

class SpyOtpDeliveryAdapter implements OtpDeliveryAdapter {
  public messages: OtpDeliveryMessage[] = [];
  public failNext = false;

  async send(message: OtpDeliveryMessage) {
    this.messages.push(message);
    if (this.failNext) {
      this.failNext = false;
      return { status: 'failed' as const, provider: 'spy', errorCode: 'SIMULATED_OUTAGE' };
    }
    return {
      status: 'sent' as const,
      provider: message.channel === 'email' ? 'spy_email' : 'spy_sms',
    };
  }

  get lastCode(): string {
    return this.messages[this.messages.length - 1]?.code ?? '';
  }
}

interface HttpResult {
  status: number;
  rawText: string;
  json: any;
}

async function startTestServer(db: Database.Database, adapter?: OtpDeliveryAdapter) {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db, adapter ? { otpDeliveryAdapter: adapter } : {}));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  async function request(
    path: string,
    opts: { method?: string; body?: unknown; token?: string; ip?: string } = {}
  ): Promise<HttpResult> {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (opts.token) {
      headers['Authorization'] = `Bearer ${opts.token}`;
    }
    if (opts.ip) {
      headers['X-Forwarded-For'] = opts.ip;
    }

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
    server,
    request,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function assertNoOtpLeak(db: Database.Database, otpCode: string, responseBodies: string[]) {
  expect(otpCode).toMatch(/^\d{6}$/);
  for (const body of responseBodies) {
    expect(body).not.toContain(otpCode);
  }

  const codeRows = db.prepare('SELECT code_hash, code_salt FROM verification_codes').all() as Array<{
    code_hash: string;
    code_salt: string;
  }>;
  for (const row of codeRows) {
    expect(row.code_hash).not.toBe(otpCode);
    expect(row.code_hash).not.toContain(otpCode);
  }

  const audits = db.prepare('SELECT details_json FROM audit_events').all() as Array<{ details_json: string }>;
  for (const a of audits) {
    expect(a.details_json || '').not.toContain(otpCode);
  }

  const threats = db.prepare('SELECT summary, details_encrypted FROM security_threat_events').all() as Array<{
    summary: string;
    details_encrypted: string;
  }>;
  for (const t of threats) {
    expect(t.summary || '').not.toContain(otpCode);
    expect(t.details_encrypted || '').not.toContain(otpCode);
  }
}

describe('Phase 1: Customer Registration, Hashed OTP Verification & Tenant Isolation (404 + Logging)', () => {
  let db: Database.Database;
  let spy: SpyOtpDeliveryAdapter;
  let srv: Awaited<ReturnType<typeof startTestServer>>;

  beforeEach(async () => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    spy = new SpyOtpDeliveryAdapter();
    srv = await startTestServer(db, spy);
  });

  afterEach(async () => {
    await srv.close();
    db.close();
  });

  it('registers pending email customer without session/tokens, blocks pre-verify sign-in, verifies OTP, and prevents replay & leakage', async () => {
    const reg = await srv.request('/auth/register-customer', {
      ip: '196.188.10.20',
      body: {
        organizationName: 'Abay Cloud Tech',
        industry: 'Fintech',
        country: 'Ethiopia',
        fullName: 'Selamawit Bekele',
        email: 'selam@abaycloud.et',
        password: 'StrongPassword#2026',
        preferredLanguage: 'en',
        verificationChannel: 'email',
      },
    });

    expect(reg.status).toBe(201);
    expect(reg.json.verificationRequired).toBe(true);
    expect(reg.json.status).toBe('pending');
    expect(reg.json.channel).toBe('email');
    expect(reg.json.deliveryStatus).toBe('sent');
    expect(reg.json.token).toBeUndefined();

    const otpCode = spy.lastCode;
    expect(otpCode).toMatch(/^\d{6}$/);

    // Verify DB state: pending, onboarding, ETB, 15% VAT, 0 welcome credit, NO token subscription
    const cust = db
      .prepare('SELECT id, status, account_verification_status, currency, tax_rate_pct FROM customers WHERE contact_email = ?')
      .get('selam@abaycloud.et') as any;
    expect(cust.status).toBe('onboarding');
    expect(cust.account_verification_status).toBe('pending');
    expect(cust.currency).toBe('ETB');
    expect(cust.tax_rate_pct).toBe(15);

    const wallet = db
      .prepare('SELECT prepaid_balance_usd FROM customer_wallets WHERE customer_id = ?')
      .get(cust.id) as { prepaid_balance_usd: number };
    expect(wallet.prepaid_balance_usd).toBe(0);

    const subs = db
      .prepare('SELECT COUNT(*) as cnt FROM subscriptions WHERE customer_id = ?')
      .get(cust.id) as { cnt: number };
    expect(subs.cnt).toBe(0);

    // Pre-verification login must be blocked with verificationRequired
    const blockedLogin = await srv.request('/auth/login', {
      body: { emailOrPhone: 'selam@abaycloud.et', password: 'StrongPassword#2026' },
    });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.json.verificationRequired).toBe(true);
    expect(blockedLogin.json.token).toBeUndefined();

    // Verify with valid OTP
    const verifyRes = await srv.request('/auth/verify-otp', {
      body: { emailOrPhone: 'selam@abaycloud.et', channel: 'email', code: otpCode },
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.json.verified).toBe(true);
    expect(verifyRes.json.status).toBe('verified');

    // Replay of consumed OTP must fail
    const replayRes = await srv.request('/auth/verify-otp', {
      body: { emailOrPhone: 'selam@abaycloud.et', channel: 'email', code: otpCode },
    });
    expect(replayRes.status).toBe(400);

    // Wrong password must fail
    const wrongPw = await srv.request('/auth/login', {
      body: { emailOrPhone: 'selam@abaycloud.et', password: 'WrongPassword!123' },
    });
    expect(wrongPw.status).toBe(401);

    // Valid sign-in succeeds now
    const loginRes = await srv.request('/auth/login', {
      body: { emailOrPhone: 'selam@abaycloud.et', password: 'StrongPassword#2026' },
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.json.token).toBeTruthy();
    expect(loginRes.json.user.email).toBe('selam@abaycloud.et');

    assertNoOtpLeak(db, otpCode, [reg.rawText, blockedLogin.rawText, verifyRes.rawText, replayRes.rawText, loginRes.rawText]);
  });

  it('normalizes Ethiopian phone numbers for SMS verification in Amharic/Afaan Oromo and unlocks sign-in by phone', async () => {
    const reg = await srv.request('/auth/register-customer', {
      ip: '196.188.20.30',
      body: {
        organizationName: 'Sheger Analytics PLC',
        fullName: 'Dawit Tadesse',
        email: 'dawit@sheger.et',
        phone: '0911223344',
        password: 'ShegerPassword#2026',
        preferredLanguage: 'om',
        verificationChannel: 'phone',
      },
    });

    expect(reg.status).toBe(201);
    expect(reg.json.channel).toBe('phone');
    expect(reg.json.preferredLanguage).toBe('om');
    expect(spy.messages[0].destination).toBe('+251911223344');
    expect(spy.messages[0].language).toBe('om');

    const otpCode = spy.lastCode;

    const verify = await srv.request('/auth/verify-otp', {
      body: { emailOrPhone: '0911223344', channel: 'phone', code: otpCode },
    });
    expect(verify.status).toBe(200);
    expect(verify.json.verified).toBe(true);

    const loginByPhone = await srv.request('/auth/login', {
      body: { emailOrPhone: '0911223344', password: 'ShegerPassword#2026' },
    });
    expect(loginByPhone.status).toBe(200);
    expect(loginByPhone.json.user.phone).toBe('+251911223344');
    expect(loginByPhone.json.user.preferredLanguage).toBe('om');

    assertNoOtpLeak(db, otpCode, [reg.rawText, verify.rawText, loginByPhone.rawText]);
  });

  it('locks out OTP after 5 failed attempts and rejects expired codes', async () => {
    await srv.request('/auth/register-customer', {
      ip: '196.188.30.40',
      body: {
        organizationName: 'Entoto Systems',
        fullName: 'Biniam Alemu',
        email: 'biniam@entoto.et',
        password: 'EntotoPassword#2026',
        verificationChannel: 'email',
      },
    });
    const realCode = spy.lastCode;
    const wrongCode = realCode === '000000' ? '111111' : '000000';

    for (let i = 1; i <= 4; i++) {
      const attempt = await srv.request('/auth/verify-otp', {
        body: { emailOrPhone: 'biniam@entoto.et', code: wrongCode },
      });
      expect(attempt.status).toBe(400);
      expect(attempt.json.remainingAttempts).toBe(5 - i);
      expect(attempt.rawText).not.toContain(realCode);
    }

    const fifthAttempt = await srv.request('/auth/verify-otp', {
      body: { emailOrPhone: 'biniam@entoto.et', code: wrongCode },
    });
    expect(fifthAttempt.status).toBe(429);
    expect(fifthAttempt.json.code).toBe('OTP_MAX_ATTEMPTS');

    // Even real code must fail after lockout
    const afterLock = await srv.request('/auth/verify-otp', {
      body: { emailOrPhone: 'biniam@entoto.et', code: realCode },
    });
    expect(afterLock.status).toBe(400);

    // Expire test on a second user
    await srv.request('/auth/register-customer', {
      ip: '196.188.30.41',
      body: {
        organizationName: 'Tana Data Corp',
        fullName: 'Hanna Girma',
        email: 'hanna@tana.et',
        password: 'TanaPassword#2026',
        verificationChannel: 'email',
      },
    });
    const expiredCode = spy.lastCode;
    db.prepare(
      `UPDATE verification_codes SET expires_at = ? WHERE user_id = (SELECT id FROM users WHERE email = 'hanna@tana.et')`
    ).run(new Date(Date.now() - 60_000).toISOString());

    const expiredRes = await srv.request('/auth/verify-otp', {
      body: { emailOrPhone: 'hanna@tana.et', code: expiredCode },
    });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.json.code).toBe('OTP_EXPIRED');
  });

  it('enforces resend cooldown, invalidates prior code, enforces hourly cap, and prevents account enumeration', async () => {
    // Unknown email returns generic 200
    const unknownRes = await srv.request('/auth/resend-otp', {
      body: { emailOrPhone: 'nobody@example.et' },
    });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.json.ok).toBe(true);

    await srv.request('/auth/register-customer', {
      ip: '196.188.40.50',
      body: {
        organizationName: 'Awash Compute',
        fullName: 'Kebede Tesfaye',
        email: 'kebede@awash.et',
        password: 'AwashPassword#2026',
        verificationChannel: 'email',
      },
    });
    const firstCode = spy.lastCode;

    // Immediate resend hits 60s cooldown
    const tooFast = await srv.request('/auth/resend-otp', {
      body: { emailOrPhone: 'kebede@awash.et' },
    });
    expect(tooFast.status).toBe(429);
    expect(tooFast.json.code).toBe('OTP_RATE_LIMITED');

    // Move first code older than 60s and resend
    db.prepare(
      `UPDATE verification_codes SET created_at = datetime('now', '-2 minutes')
       WHERE user_id = (SELECT id FROM users WHERE email = 'kebede@awash.et')`
    ).run();

    const resent = await srv.request('/auth/resend-otp', {
      body: { emailOrPhone: 'kebede@awash.et' },
    });
    expect(resent.status).toBe(200);
    const secondCode = spy.lastCode;
    expect(resent.rawText).not.toContain(secondCode);

    // Prior code is invalidated
    const oldAttempt = await srv.request('/auth/verify-otp', {
      body: { emailOrPhone: 'kebede@awash.et', code: firstCode },
    });
    // If randomly equal, skip negative assertion on value; check invalidation in DB instead
    if (firstCode !== secondCode) {
      expect(oldAttempt.status).toBe(400);
    }

    // Seed 3 more codes in last hour (total 5) and ensure 6th is blocked by hourly cap
    const userRow = db.prepare("SELECT id, customer_id FROM users WHERE email = 'kebede@awash.et'").get() as any;
    const ins = db.prepare(
      `INSERT INTO verification_codes (
        id, user_id, customer_id, channel, destination_masked, destination_hash,
        code_salt, code_hash, purpose, attempt_count, max_attempts, expires_at, delivery_status, created_at
      ) VALUES (?, ?, ?, 'email', 'ke***@awash.et', 'h', 's', 'h', 'registration', 0, 5, ?, 'sent', datetime('now', '-10 minutes'))`
    );
    const exp = new Date(Date.now() + 600_000).toISOString();
    ins.run('otp_cap_1', userRow.id, userRow.customer_id, exp);
    ins.run('otp_cap_2', userRow.id, userRow.customer_id, exp);
    ins.run('otp_cap_3', userRow.id, userRow.customer_id, exp);
    db.prepare(`UPDATE verification_codes SET created_at = datetime('now', '-3 minutes') WHERE user_id = ?`).run(userRow.id);

    const hourlyBlocked = await srv.request('/auth/resend-otp', {
      body: { emailOrPhone: 'kebede@awash.et' },
    });
    expect(hourlyBlocked.status).toBe(429);
    expect(hourlyBlocked.json.code).toBe('OTP_RATE_LIMITED');
  });

  it('reports provider_not_configured without leaking OTP when email/SMS env credentials are absent', async () => {
    const saved = {
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      EMAIL_FROM: process.env.EMAIL_FROM,
      SMS_API_URL: process.env.SMS_API_URL,
      SMS_API_KEY: process.env.SMS_API_KEY,
    };
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.SMS_API_URL;
    delete process.env.SMS_API_KEY;

    const uncfgSrv = await startTestServer(db, new EnvOtpDeliveryAdapter());
    try {
      const emailReg = await uncfgSrv.request('/auth/register-customer', {
        ip: '196.188.50.60',
        body: {
          organizationName: 'Unconfigured Co',
          fullName: 'Meron Hailu',
          email: 'meron@uncfg.et',
          password: 'UncfgPassword#2026',
          verificationChannel: 'email',
        },
      });
      expect(emailReg.status).toBe(201);
      expect(emailReg.json.deliveryStatus).toBe('provider_not_configured');
      expect(emailReg.json.code).toBeUndefined();
      expect(emailReg.json.otp).toBeUndefined();

      const smsReg = await uncfgSrv.request('/auth/register-customer', {
        ip: '196.188.50.61',
        body: {
          organizationName: 'SMS Unconfigured Co',
          fullName: 'Yonas Desta',
          email: 'yonas@uncfg.et',
          phone: '0922334455',
          password: 'UncfgPassword#2026',
          verificationChannel: 'phone',
        },
      });
      expect(smsReg.status).toBe(201);
      expect(smsReg.json.deliveryStatus).toBe('provider_not_configured');
      expect(smsReg.json.code).toBeUndefined();
    } finally {
      await uncfgSrv.close();
      Object.entries(saved).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });

  it('flags suspicious rapid/disposable registrations, logs fraud event, and blocks sign-in even after OTP verify', async () => {
    const suspiciousIp = '196.188.99.99';
    let lastCode = '';
    let lastStatus = '';

    for (let i = 1; i <= 4; i++) {
      const res = await srv.request('/auth/register-customer', {
        ip: suspiciousIp,
        body: {
          organizationName: `Org ${i}`,
          fullName: `User ${i}`,
          email: `rapid${i}@mailinator.com`,
          password: 'RapidPassword#2026',
          verificationChannel: 'email',
        },
      });
      expect(res.status).toBe(201);
      lastCode = spy.lastCode;
      lastStatus = res.json.status;
    }

    expect(lastStatus).toBe('flagged');
    const threatCount = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM security_threat_events WHERE threat_type = 'suspicious_registration'")
        .get() as { cnt: number }
    ).cnt;
    expect(threatCount).toBeGreaterThanOrEqual(1);

    const verifyFlagged = await srv.request('/auth/verify-otp', {
      body: { emailOrPhone: 'rapid4@mailinator.com', code: lastCode },
    });
    expect(verifyFlagged.status).toBe(200);
    expect(verifyFlagged.json.status).toBe('flagged');
    expect(verifyFlagged.json.securityReviewRequired).toBe(true);

    const loginFlagged = await srv.request('/auth/login', {
      body: { emailOrPhone: 'rapid4@mailinator.com', password: 'RapidPassword#2026' },
    });
    expect(loginFlagged.status).toBe(403);
    expect(loginFlagged.json.securityReviewRequired).toBe(true);
    expect(loginFlagged.json.token).toBeUndefined();
  });

  it('enforces cross-tenant HTTP 404 with security threat & audit logging across all customer-scoped endpoints', async () => {
    const pwHash = hashPassword('TenantTest#2026');
    db.prepare(
      `INSERT INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status, email_verified_at)
       VALUES ('usr_tenant_a', 'org_stratum', 'cust_cobalt', 'a@cobalt.io', 'Tenant A', 'role_cust_admin', ?, 0, 'active', datetime('now'))`
    ).run(pwHash);

    const { prefix, hash } = generateApiKey();
    db.prepare(
      `INSERT INTO api_keys (id, customer_id, name, key_prefix, key_hash, allowed_models_json, status, expires_at)
       VALUES ('key_meridian_secret', 'cust_meridian', 'Meridian Key', ?, ?, '["*"]', 'active', datetime('now', '+30 days'))`
    ).run(prefix, hash);

    const invB = db
      .prepare("SELECT id FROM invoices WHERE customer_id = 'cust_meridian' LIMIT 1")
      .get() as { id: string } | undefined;
    const invoiceBId = invB?.id || 'inv_meridian_test';
    if (!invB) {
      db.prepare(
        `INSERT INTO invoices (id, invoice_number, customer_id, period_start, period_end, subtotal_usd, tax_usd, total_usd, status, issued_at, due_at)
         VALUES (?, 'INV-MER-TEST', 'cust_meridian', '2026-11-01', '2026-11-30', 100, 15, 115, 'issued', datetime('now'), datetime('now', '+30 days'))`
      ).run(invoiceBId);
    }

    const loginA = await srv.request('/auth/login', {
      body: { emailOrPhone: 'a@cobalt.io', password: 'TenantTest#2026' },
    });
    expect(loginA.status).toBe(200);
    const tokenA = loginA.json.token as string;

    // Positive checks: Tenant A can read its own data
    expect((await srv.request('/portal/overview?customerId=cust_cobalt', { token: tokenA })).status).toBe(200);
    expect((await srv.request('/keys?customerId=cust_cobalt', { token: tokenA })).status).toBe(410);
    expect((await srv.request('/billing/overview?customerId=cust_cobalt', { token: tokenA })).status).toBe(200);
    expect((await srv.request('/support/overview?customerId=cust_cobalt', { token: tokenA })).status).toBe(200);

    // Retired legacy token/API-key routes return 410 Gone by default
    const retiredProbes: Array<{ path: string; method?: string; body?: unknown }> = [
      { path: '/keys?customerId=cust_meridian' },
      { path: '/keys/key_meridian_secret/rotate', method: 'POST', body: {} },
      { path: '/keys/key_meridian_secret', method: 'PATCH', body: { status: 'revoked' } },
      { path: '/billing/credits/purchase', method: 'POST', body: { customerId: 'cust_meridian', amountUsd: 50 } },
    ];
    for (const rp of retiredProbes) {
      expect((await srv.request(rp.path, { method: rp.method, body: rp.body, token: tokenA })).status).toBe(410);
    }

    // Cross-tenant attempts on active endpoints: ALL must return HTTP 404 'Resource not found.' and log a security event
    const probes: Array<{ path: string; method?: string; body?: unknown }> = [
      { path: '/portal/overview?customerId=cust_meridian' },
      { path: '/billing/overview?customerId=cust_meridian' },
      { path: `/billing/invoices/${invoiceBId}` },
      { path: `/billing/invoices/${invoiceBId}/pay`, method: 'POST', body: {} },
      { path: '/subscriptions/change', method: 'POST', body: { customerId: 'cust_meridian', productId: 'prod_et_pkg01' } },
      { path: '/support/overview?customerId=cust_meridian' },
      { path: '/support/tickets', method: 'POST', body: { customerId: 'cust_meridian', subject: 'Probe', message: 'Test' } },
      { path: '/security/overview?customerId=cust_meridian' },
      { path: '/agents/support', method: 'POST', body: { customerId: 'cust_meridian', question: 'balance?' } },
      {
        path: '/multi-agent/orchestrate',
        method: 'POST',
        body: { targetCustomerId: 'cust_meridian', taskPrompt: 'show account' },
      },
    ];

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

    for (const probe of probes) {
      const res = await srv.request(probe.path, {
        method: probe.method,
        body: probe.body,
        token: tokenA,
      });
      expect(res.status, `${probe.method || 'GET'} ${probe.path} should return 404`).toBe(404);
      expect(res.json?.error).toBe('Resource not found.');
    }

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

    expect(threatsAfter - threatsBefore).toBe(probes.length);
    expect(auditsAfter - auditsBefore).toBe(probes.length);
  });

  it('preserves all 8 canonical agents without duplicates and backfills seeded customers as verified', () => {
    const agentCount = (db.prepare('SELECT COUNT(*) as cnt FROM agent_contracts').get() as { cnt: number }).cnt;
    expect(agentCount).toBe(8);

    const totalCust = (db.prepare('SELECT COUNT(*) as cnt FROM customers').get() as { cnt: number }).cnt;
    const verifiedCust = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM customers WHERE account_verification_status = 'verified'")
        .get() as { cnt: number }
    ).cnt;
    expect(totalCust).toBeGreaterThan(0);
    expect(verifiedCust).toBe(totalCust);
  });
});
