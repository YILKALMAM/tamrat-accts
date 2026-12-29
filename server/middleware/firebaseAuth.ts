import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import type { AuthContext } from './auth';

export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export const BOOTSTRAP_ADMIN_EMAIL = 'belachewdemeke505@gmail.com';

interface GoogleJwk {
  kty: string;
  kid: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

interface JwkCacheEntry {
  keys: Map<string, GoogleJwk>;
  expiresAtMs: number;
}

let cachedJwks: JwkCacheEntry | null = null;
let cachedProjectId: string | null = null;

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

export class FirebaseTokenError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const envProjectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  if (envProjectId && /^[a-z0-9-]+$/i.test(envProjectId.trim())) {
    cachedProjectId = envProjectId.trim();
    return cachedProjectId;
  }
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    if (raw.projectId && typeof raw.projectId === 'string') {
      cachedProjectId = raw.projectId.trim();
      return cachedProjectId;
    }
  }
  throw new FirebaseTokenError(500, 'FIREBASE_CONFIG_MISSING', 'Server Firebase project configuration is missing.');
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) return 300;
  return Math.min(parsed, 86400);
}

async function fetchGoogleJwks(forceRefresh = false): Promise<Map<string, GoogleJwk>> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && cachedJwks.expiresAtMs > now && cachedJwks.keys.size > 0) {
    return cachedJwks.keys;
  }

  const response = await fetch(FIREBASE_JWKS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new FirebaseTokenError(503, 'JWKS_UNAVAILABLE', 'Unable to verify sign-in certificates right now.');
  }

  const body = (await response.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new FirebaseTokenError(503, 'JWKS_INVALID', 'Sign-in certificate response was empty.');
  }

  const keyMap = new Map<string, GoogleJwk>();
  for (const key of body.keys) {
    if (key && typeof key.kid === 'string' && key.kty === 'RSA' && key.n && key.e) {
      keyMap.set(key.kid, key);
    }
  }

  const ttlMs = parseMaxAgeSeconds(response.headers.get('cache-control')) * 1000;
  cachedJwks = { keys: keyMap, expiresAtMs: now + ttlMs };
  return keyMap;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const raw = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(raw) as T;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export async function verifyFirebaseIdToken(
  token: string,
  options?: {
    projectId?: string;
    getJwks?: (forceRefresh?: boolean) => Promise<Map<string, GoogleJwk>>;
    nowEpochSeconds?: number;
  }
): Promise<VerifiedFirebaseToken> {
  if (!token || typeof token !== 'string' || token.length > 8192) {
    throw new FirebaseTokenError(401, 'TOKEN_MISSING', 'Sign in with Google to continue.');
  }

  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new FirebaseTokenError(401, 'TOKEN_MALFORMED', 'Invalid sign-in token format.');
  }

  let header: { alg?: string; kid?: string; typ?: string };
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson(parts[0]);
    payload = decodeBase64UrlJson(parts[1]);
  } catch {
    throw new FirebaseTokenError(401, 'TOKEN_MALFORMED', 'Could not read sign-in token.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length === 0) {
    throw new FirebaseTokenError(401, 'TOKEN_ALG_INVALID', 'Unsupported sign-in token signature.');
  }

  const projectId = options?.projectId || getFirebaseProjectId();
  const getJwks = options?.getJwks || fetchGoogleJwks;

  let jwks = await getJwks(false);
  let jwk = jwks.get(header.kid);
  if (!jwk) {
    jwks = await getJwks(true);
    jwk = jwks.get(header.kid);
  }
  if (!jwk) {
    throw new FirebaseTokenError(401, 'TOKEN_KID_UNKNOWN', 'Sign-in certificate was not recognized.');
  }

  const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = decodeBase64UrlBuffer(parts[2]);

  let validSignature = false;
  try {
    const publicKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
    validSignature = crypto.verify('RSA-SHA256', signedContent, publicKey, signature);
  } catch {
    validSignature = false;
  }

  if (!validSignature) {
    throw new FirebaseTokenError(401, 'TOKEN_SIGNATURE_INVALID', 'Sign-in token signature could not be verified.');
  }

  const now = options?.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const iss = String(payload.iss || '');
  const aud = String(payload.aud || '');
  const sub = String(payload.sub || '');
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  const authTime = payload.auth_time !== undefined ? Number(payload.auth_time) : iat;
  const email = String(payload.email || '').trim().toLowerCase();
  const emailVerified = payload.email_verified === true;
  const name = String(payload.name || '').trim().slice(0, 120) || email.split('@')[0] || 'ACCTS User';

  if (iss !== expectedIssuer) {
    throw new FirebaseTokenError(401, 'TOKEN_ISSUER_INVALID', 'Sign-in token issuer mismatch.');
  }
  if (aud !== projectId) {
    throw new FirebaseTokenError(401, 'TOKEN_AUDIENCE_INVALID', 'Sign-in token audience mismatch.');
  }
  if (!sub || sub.length > 128) {
    throw new FirebaseTokenError(401, 'TOKEN_SUB_INVALID', 'Sign-in token is missing user identity.');
  }
  if (!Number.isFinite(exp) || exp <= now) {
    throw new FirebaseTokenError(401, 'TOKEN_EXPIRED', 'Your session expired. Please sign in again.');
  }
  if (!Number.isFinite(iat) || iat > now + 300) {
    throw new FirebaseTokenError(401, 'TOKEN_IAT_INVALID', 'Sign-in token timestamp is invalid.');
  }
  if (Number.isFinite(authTime) && authTime > now + 300) {
    throw new FirebaseTokenError(401, 'TOKEN_AUTH_TIME_INVALID', 'Sign-in authentication time is invalid.');
  }
  if (!email || !emailVerified) {
    throw new FirebaseTokenError(403, 'EMAIL_NOT_VERIFIED', 'A verified Google email address is required.');
  }

  return {
    uid: sub,
    email,
    emailVerified,
    name,
    iss,
    aud,
    iat,
    exp,
  };
}

function getDefaultOrgId(db: Database.Database): string {
  const org = db.prepare('SELECT id FROM organizations ORDER BY rowid ASC LIMIT 1').get() as { id: string } | undefined;
  return org?.id || 'org_stratum';
}

function getRoleRow(db: Database.Database, preferredName: string, fallbackScope: 'internal' | 'customer') {
  const exact = db
    .prepare('SELECT id, name, scope FROM roles WHERE name = ? LIMIT 1')
    .get(preferredName) as { id: string; name: string; scope: 'internal' | 'customer' } | undefined;
  if (exact) return exact;

  const fallback = db
    .prepare('SELECT id, name, scope FROM roles WHERE scope = ? ORDER BY rowid ASC LIMIT 1')
    .get(fallbackScope) as { id: string; name: string; scope: 'internal' | 'customer' } | undefined;
  if (!fallback) {
    throw new FirebaseTokenError(500, 'ROLE_MISSING', 'Required application role is not configured.');
  }
  return fallback;
}

/**
 * Ensures the verified Firebase user has a corresponding active shadow identity row
 * in SQLite so the legacy multi-agent security layer and audit tables work seamlessly
 * without allowing password sign-in on that row.
 */
export function resolveOrSyncFirebaseAuthContext(
  db: Database.Database,
  verified: VerifiedFirebaseToken
): AuthContext {
  const isAdmin = verified.emailVerified && verified.email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
  const orgId = getDefaultOrgId(db);
  const roleRow = isAdmin
    ? getRoleRow(db, 'Super Administrator', 'internal')
    : getRoleRow(db, 'Customer Administrator', 'customer');

  const stableHash = crypto.createHash('sha256').update(verified.uid).digest('hex').slice(0, 20);
  const shadowUserId = `fb_${stableHash}`;
  const shadowCustomerId = isAdmin ? null : `fb_cust_${stableHash}`;

  const existingByEmail = db
    .prepare('SELECT id, email, full_name, customer_id, org_id, status FROM users WHERE lower(email) = lower(?) LIMIT 1')
    .get(verified.email) as
    | { id: string; email: string; full_name: string; customer_id: string | null; org_id: string; status: string }
    | undefined;

  if (existingByEmail && existingByEmail.status !== 'active') {
    throw new FirebaseTokenError(403, 'ACCOUNT_DISABLED', 'This account has been disabled.');
  }

  if (shadowCustomerId) {
    const existingCustId = existingByEmail?.customer_id || shadowCustomerId;
    db.prepare(
      `INSERT OR IGNORE INTO customers (
         id, org_id, organization_name, category, industry, country,
         contact_name, contact_email, account_manager, status, currency,
         tax_rate_pct, is_demo
       ) VALUES (?, ?, ?, 'SME', 'Technology', 'Ethiopia', ?, ?, 'ACCTS Support', 'active', 'ETB', 15.0, 0)`
    ).run(existingCustId, orgId, verified.name, verified.name, verified.email);
  }

  const effectiveUserId = existingByEmail?.id || shadowUserId;
  const effectiveCustomerId = isAdmin ? null : existingByEmail?.customer_id || shadowCustomerId;

  if (!existingByEmail) {
    db.prepare(
      `INSERT OR IGNORE INTO users (
         id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'active')`
    ).run(
      shadowUserId,
      orgId,
      effectiveCustomerId,
      verified.email,
      verified.name,
      roleRow.id,
      '!firebase-sso-no-password!'
    );
  } else {
    db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(existingByEmail.id);
  }

  return {
    sessionId: `fb_sess_${stableHash}`,
    userId: effectiveUserId,
    email: verified.email,
    fullName: verified.name,
    roleId: roleRow.id,
    roleName: roleRow.name,
    scope: isAdmin ? 'internal' : 'customer',
    customerId: effectiveCustomerId,
    orgId: existingByEmail?.org_id || orgId,
    mfaEnabled: true,
    mfaVerified: true,
  };
}

export function createFirebaseAuthMiddleware(
  db: Database.Database,
  options?: {
    verifier?: (token: string) => Promise<VerifiedFirebaseToken>;
  }
) {
  const verify = options?.verifier || ((token: string) => verifyFirebaseIdToken(token));

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
      return;
    }

    const token = header.slice(7).trim();
    try {
      const verified = await verify(token);
      req.auth = resolveOrSyncFirebaseAuthContext(db, verified);
      next();
    } catch (err) {
      if (err instanceof FirebaseTokenError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(401).json({ error: 'Could not verify your sign-in session. Please sign in again.' });
    }
  };
}
