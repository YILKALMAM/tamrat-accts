import React, { useEffect, useState } from 'react';
import { ApiError, apiFetch, setSessionToken } from '../lib/api';
import type { AuthStatus, AuthUser } from '../types/platform';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  KeyRound,
  LockKeyhole,
  MailCheck,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';

interface AuthGateProps {
  authStatus: AuthStatus;
  onAuthenticated: (user: AuthUser) => void;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
}

type AuthMode = 'admin' | 'signin' | 'register' | 'verify';

interface PendingVerificationState {
  emailOrPhone: string;
  channel: 'email' | 'phone';
  destinationMasked: string;
  deliveryStatus?: string;
  message?: string;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  authStatus,
  onAuthenticated,
  theme = 'light',
  onToggleTheme,
}) => {
  const [mode, setMode] = useState<AuthMode>('admin');
  const [email, setEmail] = useState(authStatus.adminEmail || 'admin@stratum.cloud');
  const [signInIdentifier, setSignInIdentifier] = useState('');
  const [fullName, setFullName] = useState(authStatus.adminFullName || 'Platform Executive');
  const [phone, setPhone] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<'en' | 'am' | 'om'>('en');
  const [verificationChannel, setVerificationChannel] = useState<'email' | 'phone'>('email');
  const [password, setPassword] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [industry, setIndustry] = useState('Financial Services');
  const [country, setCountry] = useState('Ethiopia');

  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [pendingVerification, setPendingVerification] = useState<PendingVerificationState | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mfaChallengeToken) {
        const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/mfa/challenge', {
          method: 'POST',
          body: JSON.stringify({ mfaChallengeToken, code: mfaCode }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.user);
        return;
      }

      if (mode === 'admin') {
        const res = await apiFetch<{
          token?: string;
          user?: AuthUser;
          mfaRequired?: boolean;
          mfaChallengeToken?: string;
        }>('/auth/admin-login', {
          method: 'POST',
          body: JSON.stringify({
            email: email || authStatus.adminEmail || 'admin@stratum.cloud',
            fullName: fullName || authStatus.adminFullName || 'Platform Executive',
          }),
        });
        if (res.mfaRequired && res.mfaChallengeToken) {
          setMfaChallengeToken(res.mfaChallengeToken);
          setMfaCode('');
          return;
        }
        if (res.token && res.user) {
          setSessionToken(res.token);
          onAuthenticated(res.user);
        }
      } else if (mode === 'signin') {
        const res = await apiFetch<{
          token?: string;
          user?: AuthUser;
          mfaRequired?: boolean;
          mfaChallengeToken?: string;
        }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ emailOrPhone: signInIdentifier.trim(), password }),
        });
        if (res.mfaRequired && res.mfaChallengeToken) {
          setMfaChallengeToken(res.mfaChallengeToken);
          setMfaCode('');
          return;
        }
        if (res.token && res.user) {
          setSessionToken(res.token);
          onAuthenticated(res.user);
        }
      } else if (mode === 'register') {
        const res = await apiFetch<{
          verificationRequired: boolean;
          status: string;
          channel: 'email' | 'phone';
          destinationMasked: string;
          deliveryStatus: string;
          resendCooldownSeconds?: number;
          message: string;
        }>('/auth/register-customer', {
          method: 'POST',
          body: JSON.stringify({
            organizationName,
            industry,
            country,
            fullName,
            email,
            phone: phone.trim() || undefined,
            password,
            preferredLanguage,
            verificationChannel,
          }),
        });

        setPendingVerification({
          emailOrPhone: res.channel === 'phone' ? phone.trim() : email.trim(),
          channel: res.channel,
          destinationMasked: res.destinationMasked,
          deliveryStatus: res.deliveryStatus,
          message: res.message,
        });
        setResendCooldown(res.resendCooldownSeconds ?? 60);
        setOtpCode('');
        setNotice(res.message);
        setMode('verify');
      } else if (mode === 'verify' && pendingVerification) {
        const res = await apiFetch<{
          verified: boolean;
          status: string;
          securityReviewRequired?: boolean;
          message: string;
        }>('/auth/verify-otp', {
          method: 'POST',
          body: JSON.stringify({
            emailOrPhone: pendingVerification.emailOrPhone,
            channel: pendingVerification.channel,
            code: otpCode.trim(),
          }),
        });

        setOtpCode('');
        setPendingVerification(null);
        setSignInIdentifier(email.trim() || phone.trim());
        setPassword('');
        setNotice(res.message);
        setMode('signin');
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.data?.verificationRequired) {
        setPendingVerification({
          emailOrPhone: err.data.emailOrPhone || signInIdentifier.trim(),
          channel: err.data.channel === 'phone' ? 'phone' : 'email',
          destinationMasked: err.data.destinationMasked || signInIdentifier.trim(),
        });
        setNotice('Please verify your account with the 6-digit code before signing in.');
        setMode('verify');
        return;
      }
      setError(err?.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!pendingVerification || resendCooldown > 0) return;
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      const res = await apiFetch<{
        deliveryStatus: string;
        resendCooldownSeconds?: number;
        message: string;
      }>('/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({
          emailOrPhone: pendingVerification.emailOrPhone,
          channel: pendingVerification.channel,
        }),
      });
      setPendingVerification((prev) =>
        prev ? { ...prev, deliveryStatus: res.deliveryStatus, message: res.message } : prev
      );
      setResendCooldown(res.resendCooldownSeconds ?? 60);
      setNotice(res.message);
    } catch (err: any) {
      if (err instanceof ApiError && err.data?.retryAfterSeconds) {
        setResendCooldown(Number(err.data.retryAfterSeconds));
      }
      setError(err?.message || 'Unable to resend verification code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#EAECEF] dark:bg-[#06152E] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 relative">
      {onToggleTheme && (
        <button
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="fixed top-5 right-5 w-9 h-9 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center shadow-sm"
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      )}

      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-xl overflow-hidden shadow-xl">
        {/* Left Brand Panel */}
        <div className="lg:col-span-5 bg-[#0B2545] dark:bg-[#081C3D] border-b lg:border-b-0 lg:border-r border-[#163A66] dark:border-[#153A75] text-white p-8 flex flex-col justify-between">
          <div>
            <div className="bg-white rounded-xl p-3 inline-flex items-center justify-center shadow-sm">
              <img
                src="/assets/aistudio/image_2b3d0558.png"
                alt="AACTS AI Solutions"
                referrerPolicy="no-referrer"
                className="h-11 w-auto object-contain"
              />
            </div>

            <h1 className="mt-8 text-2xl font-semibold tracking-tight leading-snug text-white">
              AACTS AI Solutions
            </h1>
            <p className="mt-1 text-sm font-medium text-blue-200/90">
              Infrastructure &amp; Customer Self-Service Portal
            </p>
            <p className="mt-3 text-sm text-blue-100/80 leading-relaxed">
              Manage dedicated CPU, RAM, storage, and connectivity packages with transparent ETB pricing, 15% VAT invoicing, live utilization alerts, and verified tenant isolation.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-[#163A66] dark:border-[#1B417D] space-y-3 text-xs text-blue-100/80">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" />
              <span>Verified email or SMS onboarding with hashed, expiring one-time verification codes.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Building2 className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" />
              <span>Strict multi-tenant isolation ensures every customer accesses only their own resources and invoices.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <LockKeyhole className="w-4 h-4 text-[#93C5FD] shrink-0 mt-0.5" />
              <span>English, Amharic (አማርኛ), and Afaan Oromo customer support with human escalation.</span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-7 p-8 sm:p-10">
          {!mfaChallengeToken && mode !== 'verify' && (
            <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#071836] border border-transparent dark:border-[#1B417D] rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('admin');
                  setEmail(authStatus.adminEmail || 'admin@stratum.cloud');
                  setFullName(authStatus.adminFullName || 'Platform Executive');
                  setError(null);
                  setNotice(null);
                }}
                className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'admin'
                    ? 'bg-white dark:bg-[#123263] text-[#2563EB] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Admin Console
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'signin'
                    ? 'bg-white dark:bg-[#123263] text-[#2563EB] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Customer Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setEmail('');
                  setFullName('');
                  setPassword('');
                  setError(null);
                  setNotice(null);
                }}
                className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white dark:bg-[#123263] text-[#2563EB] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Customer Sign Up
              </button>
            </div>
          )}

          <h2 className="text-lg font-semibold text-[#0A1929] dark:text-white">
            {mfaChallengeToken
              ? 'Multi-Factor Authentication Required'
              : mode === 'verify'
                ? 'Verify Your Account'
                : mode === 'admin'
                  ? 'Administrator Console Access'
                  : mode === 'signin'
                    ? 'Sign in to Customer Portal'
                    : 'Create Customer Account'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {mfaChallengeToken
              ? `Enter the 6-digit authenticator code or one-time backup code for ${email}.`
              : mode === 'verify' && pendingVerification
                ? `Enter the 6-digit code sent by ${pendingVerification.channel === 'phone' ? 'SMS' : 'email'} to ${pendingVerification.destinationMasked}.`
                : mode === 'admin'
                  ? 'Direct entry to the AACTS Operations & Governance console.'
                  : mode === 'signin'
                    ? 'Sign in with your verified email or phone number to manage CPU, RAM, storage, and connectivity.'
                    : 'Register your organization and verify your email or phone to access infrastructure packages.'}
          </p>

          {notice && (
            <div className="mt-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mfaChallengeToken ? (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Authenticator TOTP or Backup Code
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required
                      autoFocus
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456 or XXXX-XXXX"
                      className="w-full pl-9 pr-3 py-2 text-sm font-mono bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMfaChallengeToken(null);
                      setMfaCode('');
                      setError(null);
                    }}
                    className="px-4 py-2.5 border border-[#C4CAD4] dark:border-[#204D94] text-slate-700 dark:text-slate-200 text-sm font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-[#123263]"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#2563EB] text-white text-sm font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50"
                  >
                    <span>{loading ? 'Verifying MFA...' : 'Verify & Sign In'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </>
            ) : mode === 'verify' && pendingVerification ? (
              <>
                <div className="p-4 rounded-xl bg-[#EAECEF] dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] flex items-center gap-3 text-xs">
                  {pendingVerification.channel === 'phone' ? (
                    <Smartphone className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                  ) : (
                    <MailCheck className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-white">
                      {pendingVerification.channel === 'phone' ? 'SMS Verification' : 'Email Verification'}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 font-mono truncate">
                      {pendingVerification.destinationMasked}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    autoFocus
                    maxLength={6}
                    pattern="\d{6}"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit code"
                    className="w-full px-3 py-2.5 text-center text-lg tracking-[0.35em] font-mono bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Codes expire after 10 minutes and allow up to 5 verification attempts.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleResendOtp}
                    disabled={resending || resendCooldown > 0}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline disabled:text-slate-400 disabled:no-underline"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                    <span>
                      {resendCooldown > 0
                        ? `Resend code in ${resendCooldown}s`
                        : resending
                          ? 'Sending...'
                          : 'Resend code'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError(null);
                      setNotice(null);
                    }}
                    className="text-xs text-slate-600 dark:text-slate-400 hover:underline"
                  >
                    Back to Sign In
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#2563EB] text-white text-sm font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors"
                >
                  <span>{loading ? 'Verifying...' : 'Verify Account'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            ) : mode === 'admin' ? (
              <>
                {!authStatus.adminClaimed ? (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Administrator Name
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Platform Executive"
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Administrator Email
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="admin@stratum.cloud"
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                      />
                    </div>
                  </>
                ) : (
                  <div className="p-4 rounded-xl bg-[#EAECEF] dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] space-y-1.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Workspace Super Administrator</p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {authStatus.adminFullName || 'Platform Executive'}
                    </p>
                    <p className="text-xs font-mono text-[#2563EB] dark:text-[#60A5FA]">
                      {authStatus.adminEmail || 'admin@stratum.cloud'}
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#2563EB] text-white text-sm font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors"
                >
                  <span>{loading ? 'Entering Console...' : 'Enter Admin Console'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            ) : mode === 'signin' ? (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Work Email or Phone Number
                  </label>
                  <input
                    type="text"
                    required
                    value={signInIdentifier}
                    onChange={(e) => setSignInIdentifier(e.target.value)}
                    placeholder="name@company.com or +251911223344"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#2563EB] text-white text-sm font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors"
                >
                  <span>{loading ? 'Signing In...' : 'Sign In'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Organization Name
                    </label>
                    <input
                      type="text"
                      required
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder="EthioTech Enterprise PLC"
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Abebe Kebede"
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Industry
                    </label>
                    <input
                      type="text"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Country
                    </label>
                    <input
                      type="text"
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Work Email
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Phone Number {verificationChannel === 'phone' ? '(required)' : '(optional)'}
                    </label>
                    <input
                      type="tel"
                      required={verificationChannel === 'phone'}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+251911223344"
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Preferred Language
                    </label>
                    <select
                      value={preferredLanguage}
                      onChange={(e) => setPreferredLanguage(e.target.value as 'en' | 'am' | 'om')}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    >
                      <option value="en">English</option>
                      <option value="am">አማርኛ (Amharic)</option>
                      <option value="om">Afaan Oromoo</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Verify Account By
                    </label>
                    <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#071836] rounded-lg border border-transparent dark:border-[#1B417D]">
                      <button
                        type="button"
                        onClick={() => setVerificationChannel('email')}
                        className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors ${
                          verificationChannel === 'email'
                            ? 'bg-white dark:bg-[#123263] text-[#2563EB] dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Email Code
                      </button>
                      <button
                        type="button"
                        onClick={() => setVerificationChannel('phone')}
                        className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors ${
                          verificationChannel === 'phone'
                            ? 'bg-white dark:bg-[#123263] text-[#2563EB] dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Phone SMS
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Password <span className="text-slate-400">(minimum 8 characters)</span>
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#2563EB] text-white text-sm font-medium rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors"
                >
                  <span>{loading ? 'Creating Account...' : 'Create Account & Send Code'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
