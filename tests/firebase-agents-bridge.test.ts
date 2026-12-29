import crypto from 'crypto';
import http from 'http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { initDatabase } from '../server/db/database';
import { seedDatabaseIfEmpty } from '../server/db/seed';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  FirebaseTokenError,
  verifyFirebaseIdToken,
  type VerifiedFirebaseToken,
} from '../server/middleware/firebaseAuth';
import { createFirebaseAgentsRouter } from '../server/routes/firebaseAgents';

const TEST_PROJECT_ID = 'test-accts-project';

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signTestJwt(
  privateKey: crypto.KeyObject,
  kid: string,
  payload: Record<string, unknown>,
  alg = 'RS256'
): string {
  const headerB64 = base64UrlEncode(JSON.stringify({ alg, kid, typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const data = `${headerB64}.${payloadB64}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(data, 'utf8'), privateKey);
  return `${data}.${base64UrlEncode(sig)}`;
}

describe('Firebase ID Token Verification', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const exportedJwk = {
    ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
    kty: 'RSA',
    kid: 'test-kid-1',
    alg: 'RS256',
    use: 'sig',
  };
  const getJwks = async () => new Map([[exportedJwk.kid, exportedJwk as any]]);
  const now = Math.floor(Date.now() / 1000);

  const validPayload = {
    iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
    aud: TEST_PROJECT_ID,
    sub: 'uid-admin-123',
    iat: now - 60,
    exp: now + 3600,
    auth_time: now - 60,
    email: BOOTSTRAP_ADMIN_EMAIL,
    email_verified: true,
    name: 'Admin User',
  };

  it('verifies a valid RS256 Firebase ID token', async () => {
    const token = signTestJwt(privateKey, 'test-kid-1', validPayload);
    const verified = await verifyFirebaseIdToken(token, {
      projectId: TEST_PROJECT_ID,
      getJwks,
      nowEpochSeconds: now,
    });
    expect(verified.uid).toBe('uid-admin-123');
    expect(verified.email).toBe(BOOTSTRAP_ADMIN_EMAIL);
    expect(verified.emailVerified).toBe(true);
  });

  it('rejects expired tokens', async () => {
    const token = signTestJwt(privateKey, 'test-kid-1', { ...validPayload, exp: now - 10 });
    await expect(
      verifyFirebaseIdToken(token, { projectId: TEST_PROJECT_ID, getJwks, nowEpochSeconds: now })
    ).rejects.toMatchObject({ statusCode: 401, code: 'TOKEN_EXPIRED' });
  });

  it('rejects wrong audience and issuer', async () => {
    const badAud = signTestJwt(privateKey, 'test-kid-1', { ...validPayload, aud: 'other-project' });
    await expect(
      verifyFirebaseIdToken(badAud, { projectId: TEST_PROJECT_ID, getJwks, nowEpochSeconds: now })
    ).rejects.toBeInstanceOf(FirebaseTokenError);

    const badIss = signTestJwt(privateKey, 'test-kid-1', {
      ...validPayload,
      iss: 'https://evil.example.com/test',
    });
    await expect(
      verifyFirebaseIdToken(badIss, { projectId: TEST_PROJECT_ID, getJwks, nowEpochSeconds: now })
    ).rejects.toMatchObject({ statusCode: 401, code: 'TOKEN_ISSUER_INVALID' });
  });

  it('rejects tampered token signatures', async () => {
    const token = signTestJwt(privateKey, 'test-kid-1', validPayload);
    const parts = token.split('.');
    const tamperedPayload = base64UrlEncode(JSON.stringify({ ...validPayload, email: 'attacker@evil.test' }));
    const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
    await expect(
      verifyFirebaseIdToken(tampered, { projectId: TEST_PROJECT_ID, getJwks, nowEpochSeconds: now })
    ).rejects.toMatchObject({ statusCode: 401, code: 'TOKEN_SIGNATURE_INVALID' });
  });

  it('rejects unverified Google email addresses', async () => {
    const token = signTestJwt(privateKey, 'test-kid-1', { ...validPayload, email_verified: false });
    await expect(
      verifyFirebaseIdToken(token, { projectId: TEST_PROJECT_ID, getJwks, nowEpochSeconds: now })
    ).rejects.toMatchObject({ statusCode: 403, code: 'EMAIL_NOT_VERIFIED' });
  });
});

describe('/api/live-agents Express Orchestrator Bridge', () => {
  let db: Database.Database;
  let server: http.Server;
  let baseUrl: string;

  const mockVerifier = async (token: string): Promise<VerifiedFirebaseToken> => {
    const now = Math.floor(Date.now() / 1000);
    if (token === 'admin-token') {
      return {
        uid: 'uid-bootstrap-admin',
        email: BOOTSTRAP_ADMIN_EMAIL,
        emailVerified: true,
        name: 'ACCTS Admin',
        iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
        aud: TEST_PROJECT_ID,
        iat: now - 10,
        exp: now + 3600,
      };
    }
    if (token === 'customer-token') {
      return {
        uid: 'uid-customer-addis',
        email: 'ops@addistech.example',
        emailVerified: true,
        name: 'Addis Tech Customer',
        iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
        aud: TEST_PROJECT_ID,
        iat: now - 10,
        exp: now + 3600,
      };
    }
    throw new FirebaseTokenError(401, 'TOKEN_INVALID', 'Invalid test token.');
  };

  beforeAll(async () => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    const app = express();
    app.use(express.json());
    app.use(
      '/api/live-agents',
      createFirebaseAgentsRouter(db, { verifier: mockVerifier, simulatePrimaryFailure: true })
    );
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('blocks unauthenticated requests with 401', async () => {
    const res = await fetch(`${baseUrl}/api/live-agents/overview`);
    expect(res.status).toBe(401);
  });

  it('blocks customer users from admin orchestrator routes with 403', async () => {
    const overviewRes = await fetch(`${baseUrl}/api/live-agents/overview`, {
      headers: { Authorization: 'Bearer customer-token' },
    });
    expect(overviewRes.status).toBe(403);

    const orchRes = await fetch(`${baseUrl}/api/live-agents/orchestrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer customer-token' },
      body: JSON.stringify({ question: 'Show server status' }),
    });
    expect(orchRes.status).toBe(403);

    const toggleRes = await fetch(`${baseUrl}/api/live-agents/agents/orchestrator/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer customer-token' },
      body: JSON.stringify({ running: false }),
    });
    expect(toggleRes.status).toBe(403);
  });

  it('allows verified customer users to use scoped /support chat without internal articles', async () => {
    const res = await fetch(`${baseUrl}/api/live-agents/support`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer customer-token' },
      body: JSON.stringify({
        question: 'How does 15% VAT billing work?',
        articles: [
          {
            id: 'pub_1',
            title: 'ETB Billing and 15% VAT',
            category: 'Billing',
            sourceRef: 'GUIDE-1',
            content: 'All ACCTS invoices are issued in Ethiopian Birr (ETB) with 15% VAT itemized clearly.',
            visibility: 'public',
          },
          {
            id: 'int_1',
            title: 'Secret Internal NOC Runbook',
            category: 'Internal',
            sourceRef: 'NOC-9',
            content: 'TOP SECRET billing override steps for internal engineers only.',
            visibility: 'internal',
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(String(body.answer)).not.toContain('TOP SECRET');
    expect(body.sources.every((s: any) => !String(s.title).includes('Secret Internal'))).toBe(true);
  });

  it('allows verified bootstrap admin to read overview, run orchestrator, and validate input', async () => {
    const overviewRes = await fetch(`${baseUrl}/api/live-agents/overview`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as any;
    expect(overview.connected).toBe(true);
    expect(Array.isArray(overview.assistants)).toBe(true);
    expect(overview.assistants.length).toBeGreaterThanOrEqual(7);

    const badOrch = await fetch(`${baseUrl}/api/live-agents/orchestrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ question: '   ' }),
    });
    expect(badOrch.status).toBe(400);

    const badApproval = await fetch(`${baseUrl}/api/live-agents/approvals/test-id/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({ decision: 'maybe' }),
    });
    expect(badApproval.status).toBe(400);

    const orchRes = await fetch(`${baseUrl}/api/live-agents/orchestrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
      body: JSON.stringify({
        question: 'Check CPU, RAM, and alert health across our Bole ICT Park servers.',
        liveSnapshot: {
          runningServers: 5,
          totalServers: 6,
          problemServers: ['Addis Edge-03'],
          warningServers: ['Hawassa Core-02'],
          openAlerts: 3,
          activeOrders: 2,
          waitingOrders: 4,
          paidEtb: 88205,
          dueEtb: 35650,
          totalCustomers: 6,
          totalPackages: 8,
          openTickets: 3,
        },
      }),
    });
    expect(orchRes.status).toBe(200);
    const orchBody = (await orchRes.json()) as any;
    expect(orchBody.runId).toBeTruthy();
    expect(orchBody.primaryAgent?.name).toBeTruthy();
    expect(typeof orchBody.consolidatedBrief).toBe('string');
    expect(orchBody.consolidatedBrief.length).toBeGreaterThan(20);
  });
});
