import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { AuthContext } from '../middleware/auth';
import { createId, encryptSensitiveData, hashPassword, sha256Hex } from '../security/crypto';
import { createNotification, recordAuditEvent } from './audit';

export type VerificationChannel = 'email' | 'phone';
export type SupportedLanguage = 'en' | 'am' | 'om';
export type OtpDeliveryStatus = 'sent' | 'provider_not_configured' | 'failed';

export interface OtpDeliveryMessage {
  channel: VerificationChannel;
  destination: string;
  code: string;
  language: SupportedLanguage;
  expiresInMinutes: number;
  purpose: 'registration' | 'login' | 'email_change' | 'phone_change';
}

export interface OtpDeliveryResult {
  status: OtpDeliveryStatus;
  provider: string;
  errorCode?: string;
}

export interface OtpDeliveryAdapter {
  send(message: OtpDeliveryMessage): Promise<OtpDeliveryResult>;
}

export class RegistrationError extends Error {
  statusCode: number;
  code: string;
  extra?: Record<string, unknown>;

  constructor(statusCode: number, code: string, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.extra = extra;
  }
}

// Server-side pepper for OTP HMAC hashing (never logged or returned)
const RUNTIME_OTP_PEPPER: Buffer = (() => {
  const envSecret = process.env.DATA_ENCRYPTION_KEY?.trim() || process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(`aacts-otp-pepper:${envSecret}`).digest();
  }
  return crypto.randomBytes(32);
})();

export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_PER_HOUR = 5;

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'tempmail.com',
  '10minutemail.com',
  'throwawaymail.com',
  'yopmail.com',
  'sharklasers.com',
]);

export function getOtpTtlMinutes(): number {
  const parsed = Number(process.env.OTP_TTL_MINUTES);
  if (Number.isFinite(parsed) && parsed >= 3 && parsed <= 30) {
    return Math.round(parsed);
  }
  return 10;
}

export function generateNumericOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashOtpCode(code: string, salt: string): string {
  return crypto
    .createHmac('sha256', RUNTIME_OTP_PEPPER)
    .update(`${salt}:${code}`)
    .digest('hex');
}

export function verifyOtpHash(candidate: string, salt: string, storedHash: string): boolean {
  const clean = candidate.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const computed = Buffer.from(hashOtpCode(clean, salt), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  if (computed.length !== stored.length) return false;
  return crypto.timingSafeEqual(computed, stored);
}

export function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function normalizePhone(rawPhone: string): string {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return '';
  const digitsOnly = trimmed.replace(/[^\d+]/g, '');
  if (/^0[79]\d{8}$/.test(digitsOnly)) {
    return `+251${digitsOnly.slice(1)}`;
  }
  if (/^251[79]\d{8}$/.test(digitsOnly)) {
    return `+${digitsOnly}`;
  }
  if (/^\+[1-9]\d{7,14}$/.test(digitsOnly)) {
    return digitsOnly;
  }
  return '';
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function maskPhone(phone: string): string {
  if (phone.length < 6) return '***';
  return `${phone.slice(0, 4)}****${phone.slice(-3)}`;
}

export function sanitizeLanguage(value: unknown): SupportedLanguage {
  return value === 'am' || value === 'om' ? value : 'en';
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local')) return true;
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function buildLocalizedOtpMessage(message: OtpDeliveryMessage): { subject: string; text: string } {
  if (message.language === 'am') {
    return {
      subject: 'AACTS AI Solutions — የመለያ ማረጋገጫ ኮድ',
      text: `የእርስዎ የAACTS AI Solutions ማረጋገጫ ኮድ ${message.code} ነው። ይህ ኮድ በ${message.expiresInMinutes} ደቂቃዎች ውስጥ ያበቃል። ይህንን ኮድ ለማንም አያጋሩ።`,
    };
  }
  if (message.language === 'om') {
    return {
      subject: 'AACTS AI Solutions — Koodii Mirkaneessaa',
      text: `Koodiin mirkaneessaa AACTS AI Solutions keessan ${message.code} dha. Daqiiqaa ${message.expiresInMinutes} keessatti ni xumurama. Eenyuufiyyuu hin qoodinaa.`,
    };
  }
  return {
    subject: 'AACTS AI Solutions — Verification Code',
    text: `Your AACTS AI Solutions verification code is ${message.code}. It expires in ${message.expiresInMinutes} minutes. Do not share this code with anyone.`,
  };
}

/**
 * Default real-provider OTP delivery adapter.
 * Uses Resend for email and a configured HTTPS SMS webhook for phone SMS.
 * Never logs or returns the OTP code when providers are unconfigured or fail.
 */
export class EnvOtpDeliveryAdapter implements OtpDeliveryAdapter {
  async send(message: OtpDeliveryMessage): Promise<OtpDeliveryResult> {
    const localized = buildLocalizedOtpMessage(message);

    if (message.channel === 'email') {
      const apiKey = process.env.RESEND_API_KEY?.trim();
      const fromEmail = process.env.EMAIL_FROM?.trim();
      if (!apiKey || !fromEmail) {
        return { status: 'provider_not_configured', provider: 'resend' };
      }
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [message.destination],
            subject: localized.subject,
            text: localized.text,
          }),
        });
        if (!res.ok) {
          return { status: 'failed', provider: 'resend', errorCode: `HTTP_${res.status}` };
        }
        return { status: 'sent', provider: 'resend' };
      } catch {
        return { status: 'failed', provider: 'resend', errorCode: 'NETWORK_ERROR' };
      }
    }

    // Phone SMS via configurable HTTP provider with SSRF protection
    const smsUrlRaw = process.env.SMS_API_URL?.trim();
    const smsKey = process.env.SMS_API_KEY?.trim();
    const senderId = process.env.SMS_SENDER_ID?.trim() || 'AACTS';
    if (!smsUrlRaw || !smsKey) {
      return { status: 'provider_not_configured', provider: 'sms_webhook' };
    }
    try {
      const parsed = new URL(smsUrlRaw);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { status: 'failed', provider: 'sms_webhook', errorCode: 'INVALID_SCHEME' };
      }
      if (isPrivateOrLocalHost(parsed.hostname)) {
        return { status: 'failed', provider: 'sms_webhook', errorCode: 'BLOCKED_HOST' };
      }
      const res = await fetch(parsed.toString(), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${smsKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: message.destination,
          senderId,
          message: localized.text,
        }),
      });
      if (!res.ok) {
        return { status: 'failed', provider: 'sms_webhook', errorCode: `HTTP_${res.status}` };
      }
      return { status: 'sent', provider: 'sms_webhook' };
    } catch {
      return { status: 'failed', provider: 'sms_webhook', errorCode: 'NETWORK_ERROR' };
    }
  }
}

export const defaultOtpDeliveryAdapter: OtpDeliveryAdapter = new EnvOtpDeliveryAdapter();

/**
 * Logs a cross-tenant access attempt as an encrypted security threat event and audit log.
 * Callers MUST return HTTP 404 (not 403) so attackers cannot enumerate other customers' records.
 */
export function recordTenantViolation(
  db: Database.Database,
  params: {
    auth: AuthContext;
    requestedCustomerId?: string | null;
    resourceType: string;
    resourceId?: string | null;
    action: string;
    ipAddress?: string;
  }
): string {
  const threatId = createId('thr');
  const summary = `Cross-tenant ${params.resourceType} access blocked for customer ${params.auth.customerId || 'unknown'}`;
  const encryptedDetails = encryptSensitiveData(
    JSON.stringify({
      actorUserId: params.auth.userId,
      actorCustomerId: params.auth.customerId,
      requestedCustomerId: params.requestedCustomerId ?? null,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      action: params.action,
      sourceIp: params.ipAddress || '127.0.0.1',
    })
  );

  db.prepare(
    `INSERT INTO security_threat_events (
      id, agent_type, user_id, customer_id, api_key_id, threat_type, severity,
      risk_score, source_ip, blocked, details_encrypted, summary
    ) VALUES (?, 'security_fraud', ?, ?, NULL, 'cross_tenant_access', 'high', 88, ?, 1, ?, ?)`
  ).run(
    threatId,
    params.auth.userId,
    params.auth.customerId,
    params.ipAddress || '127.0.0.1',
    encryptedDetails,
    summary
  );

  recordAuditEvent(db, {
    actorUserId: params.auth.userId,
    actorEmail: params.auth.email,
    actorRole: params.auth.roleName,
    action: 'CROSS_TENANT_ACCESS_BLOCKED',
    resourceType: params.resourceType,
    resourceId: params.resourceId || params.requestedCustomerId || 'unknown',
    details: {
      ownCustomerId: params.auth.customerId,
      requestedAction: params.action,
      threatEventId: threatId,
    },
    ipAddress: params.ipAddress || '127.0.0.1',
  });

  return threatId;
}

function evaluateRegistrationRisk(
  db: Database.Database,
  params: {
    email: string;
    phone: string;
    ipAddress: string;
    organizationName: string;
  }
): { riskScore: number; reasons: string[]; flagged: boolean } {
  const reasons: string[] = [];
  let riskScore = 0;

  const domain = params.email.split('@')[1] || '';
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    riskScore += 55;
    reasons.push('Disposable email domain detected');
  }

  // Check rapid self-registrations from same IP inside the last 15 minutes
  const recentSameIp = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM audit_events
       WHERE action = 'CUSTOMER_SELF_REGISTERED'
         AND ip_address = ?
         AND created_at >= datetime('now', '-15 minutes')`
    )
    .get(params.ipAddress) as { cnt: number };

  if (Number(recentSameIp?.cnt || 0) >= 3) {
    riskScore += 50;
    reasons.push(`Rapid registration burst from IP (${recentSameIp.cnt} prior signups in 15m)`);
  }

  if (params.organizationName.trim().length < 2) {
    riskScore += 20;
    reasons.push('Unusually short organization name');
  }

  return {
    riskScore: Math.min(100, riskScore),
    reasons,
    flagged: riskScore >= 70,
  };
}

function issueVerificationCodeRecord(
  db: Database.Database,
  params: {
    userId: string;
    customerId: string;
    channel: VerificationChannel;
    destination: string;
    purpose: 'registration' | 'login' | 'email_change' | 'phone_change';
  }
): {
  codeId: string;
  rawCode: string;
  destinationMasked: string;
  expiresAt: string;
  ttlMinutes: number;
} {
  const ttlMinutes = getOtpTtlMinutes();
  const rawCode = generateNumericOtp();
  const salt = crypto.randomBytes(16).toString('hex');
  const codeHash = hashOtpCode(rawCode, salt);
  const destinationMasked =
    params.channel === 'email' ? maskEmail(params.destination) : maskPhone(params.destination);
  const destinationHash = sha256Hex(`${params.channel}:${params.destination}`);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
  const codeId = createId('otp');

  // Invalidate any prior active code for the same user + purpose
  db.prepare(
    `UPDATE verification_codes
     SET invalidated_at = datetime('now')
     WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL AND invalidated_at IS NULL`
  ).run(params.userId, params.purpose);

  db.prepare(
    `INSERT INTO verification_codes (
      id, user_id, customer_id, channel, destination_masked, destination_hash,
      code_salt, code_hash, purpose, attempt_count, max_attempts, expires_at, delivery_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'pending')`
  ).run(
    codeId,
    params.userId,
    params.customerId,
    params.channel,
    destinationMasked,
    destinationHash,
    salt,
    codeHash,
    params.purpose,
    OTP_MAX_ATTEMPTS,
    expiresAt
  );

  return { codeId, rawCode, destinationMasked, expiresAt, ttlMinutes };
}

function checkResendRateLimits(
  db: Database.Database,
  userId: string
): { allowed: boolean; retryAfterSeconds?: number; reason?: string } {
  const recent = db
    .prepare(
      `SELECT created_at
       FROM verification_codes
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(userId) as { created_at: string } | undefined;

  if (recent) {
    const createdMs = Date.parse(recent.created_at.includes('T') ? recent.created_at : `${recent.created_at}Z`);
    const elapsedSec = Math.floor((Date.now() - createdMs) / 1000);
    if (elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
      return {
        allowed: false,
        retryAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS - elapsedSec,
        reason: `Please wait ${OTP_RESEND_COOLDOWN_SECONDS - elapsedSec} seconds before requesting a new code.`,
      };
    }
  }

  const hourly = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM verification_codes
       WHERE user_id = ? AND created_at >= datetime('now', '-60 minutes')`
    )
    .get(userId) as { cnt: number };

  if (Number(hourly?.cnt || 0) >= OTP_MAX_PER_HOUR) {
    return {
      allowed: false,
      retryAfterSeconds: 3600,
      reason: 'Too many verification codes requested this hour. Please try again later.',
    };
  }

  return { allowed: true };
}

export interface RegisterPendingCustomerInput {
  organizationName: string;
  industry?: string;
  country?: string;
  fullName: string;
  email: string;
  phone?: string;
  password: string;
  preferredLanguage?: string;
  verificationChannel?: string;
  ipAddress: string;
}

export async function registerPendingCustomer(
  db: Database.Database,
  input: RegisterPendingCustomerInput,
  deliveryAdapter: OtpDeliveryAdapter = defaultOtpDeliveryAdapter
) {
  const organizationName = String(input.organizationName || '').trim();
  const fullName = String(input.fullName || '').trim();
  const cleanEmail = normalizeEmail(input.email);
  const rawPhone = String(input.phone || '').trim();
  const normalizedPhone = rawPhone ? normalizePhone(rawPhone) : '';
  const password = String(input.password || '');
  const language = sanitizeLanguage(input.preferredLanguage);
  const channel: VerificationChannel = input.verificationChannel === 'phone' ? 'phone' : 'email';

  if (!organizationName || !fullName || !cleanEmail || !isValidEmail(cleanEmail)) {
    throw new RegistrationError(
      400,
      'INVALID_REGISTRATION_INPUT',
      'Organization name, full name, and a valid email address are required.'
    );
  }
  if (password.length < 8) {
    throw new RegistrationError(
      400,
      'WEAK_PASSWORD',
      'Password must be at least 8 characters long.'
    );
  }
  if (rawPhone && !normalizedPhone) {
    throw new RegistrationError(
      400,
      'INVALID_PHONE',
      'Please enter a valid phone number (e.g. +2519XXXXXXXX or 09XXXXXXXX).'
    );
  }
  if (channel === 'phone' && !normalizedPhone) {
    throw new RegistrationError(
      400,
      'PHONE_REQUIRED_FOR_SMS',
      'A valid phone number is required for SMS verification.'
    );
  }

  const existingEmail = db
    .prepare('SELECT id FROM users WHERE lower(email) = ?')
    .get(cleanEmail);
  if (existingEmail) {
    throw new RegistrationError(
      409,
      'EMAIL_EXISTS',
      'An account with this email address already exists.'
    );
  }

  if (normalizedPhone) {
    const existingPhone = db
      .prepare('SELECT id FROM users WHERE phone = ?')
      .get(normalizedPhone);
    if (existingPhone) {
      throw new RegistrationError(
        409,
        'PHONE_EXISTS',
        'An account with this phone number already exists.'
      );
    }
  }

  const risk = evaluateRegistrationRisk(db, {
    email: cleanEmail,
    phone: normalizedPhone,
    ipAddress: input.ipAddress || '127.0.0.1',
    organizationName,
  });

  const customerId = createId('cust');
  const userId = createId('usr');
  const pwHash = hashPassword(password);
  const destination = channel === 'phone' ? normalizedPhone : cleanEmail;
  const initialVerificationStatus = risk.flagged ? 'flagged' : 'pending';

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO customers (
        id, org_id, organization_name, category, industry, country, contact_name, contact_email,
        phone, preferred_language, verification_channel, account_verification_status,
        account_manager, status, currency, tax_rate_pct, contract_value_usd, is_demo
      ) VALUES (?, 'org_stratum', ?, 'SME', ?, ?, ?, ?, ?, ?, ?, ?, 'Self-Service Onboarding', 'onboarding', 'ETB', 15.0, 0.0, 0)`
    ).run(
      customerId,
      organizationName,
      String(input.industry || 'Technology').trim(),
      String(input.country || 'Ethiopia').trim(),
      fullName,
      cleanEmail,
      normalizedPhone || null,
      language,
      channel,
      initialVerificationStatus
    );

    db.prepare(
      `INSERT INTO customer_wallets (customer_id, prepaid_balance_usd, reserved_credits_usd, credit_limit_usd, auto_topup_enabled)
       VALUES (?, 0.0, 0.0, 0.0, 0)`
    ).run(customerId);

    db.prepare(
      `INSERT INTO users (
        id, org_id, customer_id, email, phone, preferred_language, full_name, role_id, password_hash, mfa_enabled, status
      ) VALUES (?, 'org_stratum', ?, ?, ?, ?, ?, 'role_cust_admin', ?, 0, 'active')`
    ).run(
      userId,
      customerId,
      cleanEmail,
      normalizedPhone || null,
      language,
      fullName,
      pwHash
    );

    if (risk.riskScore > 0) {
      const threatId = createId('thr');
      db.prepare(
        `INSERT INTO security_threat_events (
          id, agent_type, user_id, customer_id, api_key_id, threat_type, severity,
          risk_score, source_ip, blocked, details_encrypted, summary
        ) VALUES (?, 'security_fraud', ?, ?, NULL, 'suspicious_registration', ?, ?, ?, ?, ?, ?)`
      ).run(
        threatId,
        userId,
        customerId,
        risk.flagged ? 'high' : 'medium',
        risk.riskScore,
        input.ipAddress || '127.0.0.1',
        risk.flagged ? 1 : 0,
        encryptSensitiveData(
          JSON.stringify({ reasons: risk.reasons, channel, ipAddress: input.ipAddress })
        ),
        `Registration risk review (${risk.riskScore}/100): ${risk.reasons.join('; ')}`
      );

      if (risk.flagged) {
        createNotification(db, {
          customerId,
          alertType: 'registration_security_review',
          severity: 'warning',
          title: 'New Customer Registration Flagged',
          message: `Registration for ${organizationName} scored ${risk.riskScore}/100 and requires human security review before activation.`,
        });
      }
    }

    const otpIssued = issueVerificationCodeRecord(db, {
      userId,
      customerId,
      channel,
      destination,
      purpose: 'registration',
    });

    recordAuditEvent(db, {
      actorUserId: userId,
      actorEmail: cleanEmail,
      actorRole: 'Customer Administrator',
      action: 'CUSTOMER_SELF_REGISTERED',
      resourceType: 'customer',
      resourceId: customerId,
      details: {
        organizationName,
        verificationChannel: channel,
        preferredLanguage: language,
        accountVerificationStatus: initialVerificationStatus,
        riskScore: risk.riskScore,
      },
      ipAddress: input.ipAddress || '127.0.0.1',
    });

    return otpIssued;
  });

  const otpIssued = tx();

  // Send OTP outside transaction; NEVER log or include rawCode in API response
  const delivery = await deliveryAdapter.send({
    channel,
    destination,
    code: otpIssued.rawCode,
    language,
    expiresInMinutes: otpIssued.ttlMinutes,
    purpose: 'registration',
  });

  db.prepare(
    'UPDATE verification_codes SET delivery_status = ?, delivery_provider = ? WHERE id = ?'
  ).run(delivery.status, delivery.provider, otpIssued.codeId);

  return {
    verificationRequired: true,
    status: initialVerificationStatus,
    channel,
    destinationMasked: otpIssued.destinationMasked,
    expiresAt: otpIssued.expiresAt,
    expiresInMinutes: otpIssued.ttlMinutes,
    deliveryStatus: delivery.status,
    deliveryProvider: delivery.provider,
    preferredLanguage: language,
    resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    message:
      delivery.status === 'sent'
        ? `Verification code sent via ${channel === 'email' ? 'email' : 'SMS'} to ${otpIssued.destinationMasked}.`
        : delivery.status === 'provider_not_configured'
          ? `Account created, but ${channel === 'email' ? 'email' : 'SMS'} delivery is not configured on this server. Please configure delivery credentials or contact support.`
          : `Account created, but sending the verification code failed. Please retry in ${OTP_RESEND_COOLDOWN_SECONDS} seconds.`,
  };
}

function findUserByEmailOrPhone(db: Database.Database, rawIdentifier: string, channel?: VerificationChannel) {
  const trimmed = String(rawIdentifier || '').trim();
  if (!trimmed) return null;

  if (channel === 'phone' || (!trimmed.includes('@') && /\d/.test(trimmed))) {
    const normalized = normalizePhone(trimmed);
    if (!normalized) return null;
    return db
      .prepare(
        `SELECT u.*, r.name as role_name, r.scope,
                c.account_verification_status, c.verification_channel, c.organization_name
         FROM users u
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN customers c ON c.id = u.customer_id
         WHERE u.phone = ?`
      )
      .get(normalized) as any;
  }

  return db
    .prepare(
      `SELECT u.*, r.name as role_name, r.scope,
              c.account_verification_status, c.verification_channel, c.organization_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN customers c ON c.id = u.customer_id
       WHERE lower(u.email) = ?`
    )
    .get(normalizeEmail(trimmed)) as any;
}

export function verifyCustomerOtp(
  db: Database.Database,
  input: {
    emailOrPhone: string;
    channel?: string;
    code: string;
    ipAddress: string;
  }
) {
  const channel: VerificationChannel | undefined =
    input.channel === 'phone' ? 'phone' : input.channel === 'email' ? 'email' : undefined;
  const cleanCode = String(input.code || '').replace(/\s+/g, '');

  if (!input.emailOrPhone || !/^\d{6}$/.test(cleanCode)) {
    throw new RegistrationError(
      400,
      'INVALID_OTP_INPUT',
      'Email/phone and a 6-digit verification code are required.'
    );
  }

  const user = findUserByEmailOrPhone(db, input.emailOrPhone, channel);
  if (!user || user.scope !== 'customer' || !user.customer_id) {
    throw new RegistrationError(
      400,
      'INVALID_OTP',
      'Invalid or expired verification code.'
    );
  }

  const latestCode = db
    .prepare(
      `SELECT *
       FROM verification_codes
       WHERE user_id = ?
         AND purpose = 'registration'
         AND consumed_at IS NULL
         AND invalidated_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(user.id) as any;

  if (!latestCode) {
    throw new RegistrationError(
      400,
      'OTP_NOT_FOUND',
      'No active verification code found. Please request a new code.'
    );
  }

  if (Date.parse(latestCode.expires_at) < Date.now()) {
    db.prepare("UPDATE verification_codes SET invalidated_at = datetime('now') WHERE id = ?").run(
      latestCode.id
    );
    throw new RegistrationError(
      400,
      'OTP_EXPIRED',
      'This verification code has expired. Please request a new code.'
    );
  }

  if (Number(latestCode.attempt_count) >= Number(latestCode.max_attempts)) {
    db.prepare("UPDATE verification_codes SET invalidated_at = datetime('now') WHERE id = ?").run(
      latestCode.id
    );
    throw new RegistrationError(
      429,
      'OTP_MAX_ATTEMPTS',
      'Maximum verification attempts exceeded. Please request a new code.'
    );
  }

  const matches = verifyOtpHash(cleanCode, latestCode.code_salt, latestCode.code_hash);
  if (!matches) {
    const nextAttempts = Number(latestCode.attempt_count) + 1;
    const lockedOut = nextAttempts >= Number(latestCode.max_attempts);
    db.prepare(
      `UPDATE verification_codes
       SET attempt_count = ?,
           invalidated_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END
       WHERE id = ?`
    ).run(nextAttempts, lockedOut ? 1 : 0, latestCode.id);

    recordAuditEvent(db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role_name,
      action: lockedOut ? 'OTP_LOCKED_MAX_ATTEMPTS' : 'OTP_VERIFICATION_FAILED',
      resourceType: 'verification',
      resourceId: user.customer_id,
      details: { channel: latestCode.channel, attemptsUsed: nextAttempts, lockedOut },
      ipAddress: input.ipAddress || '127.0.0.1',
    });

    if (lockedOut) {
      throw new RegistrationError(
        429,
        'OTP_MAX_ATTEMPTS',
        'Maximum verification attempts exceeded. Please request a new code.'
      );
    }

    throw new RegistrationError(
      400,
      'INVALID_OTP',
      `Invalid verification code. ${Number(latestCode.max_attempts) - nextAttempts} attempt(s) remaining.`,
      { remainingAttempts: Number(latestCode.max_attempts) - nextAttempts }
    );
  }

  const nextAccountStatus = user.account_verification_status === 'flagged' ? 'flagged' : 'verified';

  const tx = db.transaction(() => {
    db.prepare("UPDATE verification_codes SET consumed_at = datetime('now') WHERE id = ?").run(
      latestCode.id
    );

    if (latestCode.channel === 'phone') {
      db.prepare("UPDATE users SET phone_verified_at = datetime('now') WHERE id = ?").run(user.id);
      db.prepare(
        `UPDATE customers
         SET phone_verified_at = datetime('now'),
             account_verification_status = ?,
             status = CASE WHEN ? = 'verified' THEN 'active' ELSE status END
         WHERE id = ?`
      ).run(nextAccountStatus, nextAccountStatus, user.customer_id);
    } else {
      db.prepare("UPDATE users SET email_verified_at = datetime('now') WHERE id = ?").run(user.id);
      db.prepare(
        `UPDATE customers
         SET email_verified_at = datetime('now'),
             account_verification_status = ?,
             status = CASE WHEN ? = 'verified' THEN 'active' ELSE status END
         WHERE id = ?`
      ).run(nextAccountStatus, nextAccountStatus, user.customer_id);
    }

    recordAuditEvent(db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role_name,
      action: 'CUSTOMER_VERIFIED',
      resourceType: 'customer',
      resourceId: user.customer_id,
      details: { channel: latestCode.channel, resultingStatus: nextAccountStatus },
      ipAddress: input.ipAddress || '127.0.0.1',
    });
  });

  tx();

  if (nextAccountStatus === 'flagged') {
    return {
      verified: true,
      status: 'flagged',
      securityReviewRequired: true,
      message: 'Your contact was verified, and your account is now awaiting a brief security review before sign-in.',
    };
  }

  return {
    verified: true,
    status: 'verified',
    securityReviewRequired: false,
    message: 'Your account is verified. You can now sign in.',
  };
}

export async function resendCustomerOtp(
  db: Database.Database,
  input: {
    emailOrPhone: string;
    channel?: string;
    ipAddress: string;
  },
  deliveryAdapter: OtpDeliveryAdapter = defaultOtpDeliveryAdapter
) {
  const requestedChannel: VerificationChannel | undefined =
    input.channel === 'phone' ? 'phone' : input.channel === 'email' ? 'email' : undefined;

  if (!input.emailOrPhone || !String(input.emailOrPhone).trim()) {
    throw new RegistrationError(400, 'IDENTIFIER_REQUIRED', 'Email or phone number is required.');
  }

  const user = findUserByEmailOrPhone(db, input.emailOrPhone, requestedChannel);

  // Prevent account enumeration for unknown or already-verified accounts
  if (!user || user.scope !== 'customer' || !user.customer_id || user.account_verification_status === 'verified') {
    return {
      ok: true,
      deliveryStatus: 'accepted' as const,
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      message: 'If a pending account matches that contact, a new verification code has been sent.',
    };
  }

  const rateCheck = checkResendRateLimits(db, user.id);
  if (!rateCheck.allowed) {
    throw new RegistrationError(
      429,
      'OTP_RATE_LIMITED',
      rateCheck.reason || 'Too many requests. Please wait before trying again.',
      { retryAfterSeconds: rateCheck.retryAfterSeconds }
    );
  }

  const channel: VerificationChannel =
    requestedChannel === 'phone' && user.phone
      ? 'phone'
      : requestedChannel === 'email'
        ? 'email'
        : user.verification_channel === 'phone' && user.phone
          ? 'phone'
          : 'email';

  const destination = channel === 'phone' ? user.phone : user.email;
  const language = sanitizeLanguage(user.preferred_language);

  const otpIssued = issueVerificationCodeRecord(db, {
    userId: user.id,
    customerId: user.customer_id,
    channel,
    destination,
    purpose: 'registration',
  });

  const delivery = await deliveryAdapter.send({
    channel,
    destination,
    code: otpIssued.rawCode,
    language,
    expiresInMinutes: otpIssued.ttlMinutes,
    purpose: 'registration',
  });

  db.prepare(
    'UPDATE verification_codes SET delivery_status = ?, delivery_provider = ? WHERE id = ?'
  ).run(delivery.status, delivery.provider, otpIssued.codeId);

  recordAuditEvent(db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: user.role_name,
    action: 'OTP_RESENT',
    resourceType: 'verification',
    resourceId: user.customer_id,
    details: { channel, deliveryStatus: delivery.status },
    ipAddress: input.ipAddress || '127.0.0.1',
  });

  return {
    ok: true,
    channel,
    destinationMasked: otpIssued.destinationMasked,
    expiresAt: otpIssued.expiresAt,
    deliveryStatus: delivery.status,
    resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    message:
      delivery.status === 'sent'
        ? `A new verification code was sent to ${otpIssued.destinationMasked}.`
        : delivery.status === 'provider_not_configured'
          ? `A new verification code was generated, but ${channel === 'email' ? 'email' : 'SMS'} delivery is not configured on this server.`
          : `Failed to send verification code. Please retry in ${OTP_RESEND_COOLDOWN_SECONDS} seconds.`,
  };
}

export { findUserByEmailOrPhone };
