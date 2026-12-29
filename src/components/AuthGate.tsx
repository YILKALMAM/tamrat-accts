import React, { useState } from 'react';
import { apiFetch, setSessionToken } from '../lib/api';
import type { AuthStatus, AuthUser } from '../types/platform';
import { ShieldCheck, ArrowRight, Building2, LockKeyhole, KeyRound, Sun, Moon } from 'lucide-react';

interface AuthGateProps {
  authStatus: AuthStatus;
  onAuthenticated: (user: AuthUser) => void;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  authStatus,
  onAuthenticated,
  theme = 'light',
  onToggleTheme,
}) => {
  const [mode, setMode] = useState<'admin' | 'signin' | 'register'>('admin');
  const [email, setEmail] = useState(authStatus.adminEmail || 'admin@stratum.cloud');
  const [fullName, setFullName] = useState(authStatus.adminFullName || 'Platform Executive');
  const [password, setPassword] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [industry, setIndustry] = useState('Financial Services');
  const [country, setCountry] = useState('Ethiopia');
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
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
          body: JSON.stringify({ email, password }),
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
      } else {
        const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/register-customer', {
          method: 'POST',
          body: JSON.stringify({ organizationName, industry, country, fullName, email, password }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err: any) {
      setError(err?.message || 'Authentication failed');
    } finally {
      setLoading(false);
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
                alt="ACCTS"
                referrerPolicy="no-referrer"
                className="h-11 w-auto object-contain"
              />
            </div>

            <h1 className="mt-8 text-2xl font-semibold tracking-tight leading-snug text-white">
              ACCTS
            </h1>
            <p className="mt-1 text-sm font-medium text-blue-200/90">
              AI Cloud Services &amp; Token Commerce Platform
            </p>
            <p className="mt-3 text-sm text-blue-100/80 leading-relaxed">
              Unified operating platform for coordinated multi-agent intelligence, commercial model routing, metered token billing, demand forecasting, and GPU operations.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-[#163A66] dark:border-[#1B417D] space-y-3 text-xs text-blue-100/80">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" />
              <span>Multi-layer agent security with MFA, RBAC, AES-256-GCM encryption, threat detection, and failover control.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Building2 className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" />
              <span>Strict multi-tenant isolation separating enterprise staff and customer portal accounts.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <LockKeyhole className="w-4 h-4 text-[#93C5FD] shrink-0 mt-0.5" />
              <span>Role-gated authority approvals governing pricing, capacity, security containment, and billing actions.</span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-7 p-8 sm:p-10">
          {!mfaChallengeToken && (
            <div className="flex items-center gap-1 p-1 bg-[#E2E5EB] dark:bg-[#071836] border border-transparent dark:border-[#1B417D] rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('admin');
                  setEmail(authStatus.adminEmail || 'admin@stratum.cloud');
                  setFullName(authStatus.adminFullName || 'Platform Executive');
                  setError(null);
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
                  setEmail('');
                  setPassword('');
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
              : mode === 'admin'
                ? 'Administrator Console Access'
                : mode === 'signin'
                  ? 'Sign in to Customer Portal'
                  : 'Register Customer Portal Organization'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {mfaChallengeToken
              ? `Enter the 6-digit authenticator code or one-time backup code for ${email}.`
              : mode === 'admin'
                ? 'Direct passwordless entry to the AI Cloud Operations & Governance console.'
                : mode === 'signin'
                  ? 'Access your tenant customer portal, API keys, and billing ledger.'
                  : 'Self-service onboarding with ETB 100 starter sandbox credit and isolated API keys.'}
          </p>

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
            ) : (
              <>
                {mode === 'register' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Organization Name
                      </label>
                      <input
                        type="text"
                        required
                        value={organizationName}
                        onChange={(e) => setOrganizationName(e.target.value)}
                        placeholder="Acme Intelligence Labs"
                        className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Industry</label>
                        <input
                          type="text"
                          value={industry}
                          onChange={(e) => setIndustry(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Country</label>
                        <input
                          type="text"
                          value={country}
                          onChange={(e) => setCountry(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                        />
                      </div>
                    </div>
                  </>
                )}

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Alex Morgan"
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#071836] text-slate-900 dark:text-white border border-[#C4CAD4] dark:border-[#204D94] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Work Email</label>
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
                    Password {mode === 'register' && <span className="text-slate-400">(minimum 8 characters)</span>}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={mode === 'signin' ? 1 : 8}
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
                  <span>
                    {loading
                      ? 'Verifying...'
                      : mode === 'signin'
                        ? 'Sign In'
                        : 'Create Customer Account'}
                  </span>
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
