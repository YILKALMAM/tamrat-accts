import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { ShieldCheck, Building2, LockKeyhole } from 'lucide-react';
import { ErrorNotice } from './hw/shared';

export const FirebaseAuthScreen: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed before finishing. Click the button again to sign in.');
      } else if (code === 'auth/popup-blocked') {
        setError('Your browser blocked the sign-in popup. Allow popups for this site and try again.');
      } else {
        setError(err?.message || 'Could not sign in with Google. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F4F6] flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-lg">
        <div className="lg:col-span-5 bg-[#0F172A] text-white p-8 flex flex-col justify-between">
          <div>
            <div className="bg-white rounded-xl p-3 inline-flex items-center justify-center">
              <img
                src="/assets/aistudio/image_2b3d0558.png"
                alt="ACCTS"
                referrerPolicy="no-referrer"
                className="h-10 w-auto object-contain"
              />
            </div>
            <h1 className="mt-8 text-3xl font-semibold tracking-tight text-white">ACCTS</h1>
            <p className="mt-1 text-sm font-medium text-blue-200">Hardware Resource Management</p>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Manage servers, sell CPU, RAM, storage, and network packages, track orders step by step, and handle billing in Ethiopian Birr (ETB).
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-700 space-y-3 text-xs text-slate-300">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <span>Protected cloud database and verified Google Sign-In.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Building2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <span>Separate workspaces for administrators and customers.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <LockKeyhole className="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
              <span>Every stop, delete, or release asks for confirmation first.</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-center space-y-6">
          <div>
            <h2 className="text-2xl font-semibold text-slate-900">Sign in to continue</h2>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Use your Google account to open your ACCTS workspace. Administrators see all servers, orders, customers, and billing; customers see their own resources and bills.
            </p>
          </div>

          <ErrorNotice message={error} onDismiss={() => setError(null)} />

          <button
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-3 px-6 py-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors disabled:opacity-50"
          >
            <svg className="w-5 h-5 bg-white rounded-full p-0.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            {loading ? 'Signing in...' : 'Continue with Google'}
          </button>
        </div>
      </div>
    </div>
  );
};
