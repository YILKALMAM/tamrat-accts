import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  Bot,
  Box,
  CreditCard,
  Home,
  LifeBuoy,
  LogOut,
  Menu,
  PackageCheck,
  Server,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { auth, testConnection, parseUserFriendlyError } from './lib/firebase';
import { syncUserProfile, type AppRole } from './lib/firestoreStore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirebaseAuthScreen } from './components/FirebaseAuthScreen';
import { HwHome } from './components/hw/HwHome';
import { HwServers } from './components/hw/HwServers';
import { HwPackages } from './components/hw/HwPackages';
import { HwOrders } from './components/hw/HwOrders';
import { HwCustomers } from './components/hw/HwCustomers';
import { HwBilling } from './components/hw/HwBilling';
import { HwSupport } from './components/hw/HwSupport';
import { HwAssistants } from './components/hw/HwAssistants';
import { ErrorNotice } from './components/hw/shared';

type AdminPage = 'home' | 'servers' | 'packages' | 'orders' | 'customers' | 'billing' | 'support' | 'assistants';
type CustomerPage = 'home' | 'buy_packages' | 'my_resources' | 'bills' | 'help';
type ActivePage = AdminPage | CustomerPage;

interface NavItem {
  key: ActivePage;
  label: string;
  icon: React.FC<{ className?: string }>;
}

interface SessionUser {
  uid: string;
  role: AppRole;
  displayName: string;
  email: string;
}

const ADMIN_MENU: NavItem[] = [
  { key: 'home', label: 'Home', icon: Home },
  { key: 'servers', label: 'Servers', icon: Server },
  { key: 'packages', label: 'Packages', icon: PackageCheck },
  { key: 'orders', label: 'Orders', icon: ShoppingBag },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'billing', label: 'Billing', icon: CreditCard },
  { key: 'support', label: 'Support', icon: LifeBuoy },
  { key: 'assistants', label: 'AI Assistants', icon: Bot },
];

const CUSTOMER_MENU: NavItem[] = [
  { key: 'home', label: 'Home', icon: Home },
  { key: 'buy_packages', label: 'Buy Packages', icon: PackageCheck },
  { key: 'my_resources', label: 'My Resources', icon: Box },
  { key: 'bills', label: 'Bills', icon: CreditCard },
  { key: 'help', label: 'Help', icon: LifeBuoy },
];

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [page, setPage] = useState<ActivePage>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setAuthError(null);
      if (!fbUser) {
        setSessionUser(null);
        setAuthReady(true);
        return;
      }

      try {
        await testConnection();
        const profile = await syncUserProfile(fbUser);
        setSessionUser({
          uid: fbUser.uid,
          role: profile.role,
          displayName: profile.displayName,
          email: profile.email,
        });
        setPage('home');
      } catch (err) {
        setAuthError(parseUserFriendlyError(err, 'Could not load your account profile. Refresh the page and try again.'));
        setSessionUser(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch {
      // ignore sign-out errors
    }
    setSessionUser(null);
    setMobileMenuOpen(false);
    setPage('home');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F3F4F6] flex items-center justify-center p-6">
        <p className="text-sm font-medium text-slate-600">Loading ACCTS...</p>
      </div>
    );
  }

  if (authError && !sessionUser) {
    return (
      <div className="min-h-screen bg-[#F3F4F6] flex items-center justify-center p-6">
        <div className="max-w-md w-full space-y-4">
          <ErrorNotice message={authError} />
          <div className="flex gap-3 justify-center">
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold"
            >
              Try again
            </button>
            <button
              onClick={handleLogout}
              className="px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!sessionUser) {
    return <FirebaseAuthScreen />;
  }

  const isCustomer = sessionUser.role === 'customer';
  const menu = isCustomer ? CUSTOMER_MENU : ADMIN_MENU;

  const navigate = (next: string) => {
    setPage(next as ActivePage);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderPage = () => {
    if (isCustomer) {
      switch (page) {
        case 'buy_packages':
          return (
            <HwPackages
              uid={sessionUser.uid}
              role="customer"
              displayName={sessionUser.displayName}
              onOrderCreated={() => navigate('my_resources')}
            />
          );
        case 'my_resources':
          return (
            <HwOrders
              uid={sessionUser.uid}
              role="customer"
              onGoToPackages={() => navigate('buy_packages')}
            />
          );
        case 'bills':
          return (
            <HwBilling
              uid={sessionUser.uid}
              role="customer"
              onGoToOrders={() => navigate('my_resources')}
            />
          );
        case 'help':
          return (
            <HwSupport
              uid={sessionUser.uid}
              role="customer"
              displayName={sessionUser.displayName}
            />
          );
        default:
          return (
            <HwHome
              uid={sessionUser.uid}
              role="customer"
              displayName={sessionUser.displayName}
              onNavigate={navigate}
            />
          );
      }
    }

    switch (page) {
      case 'servers':
        return <HwServers />;
      case 'packages':
        return (
          <HwPackages
            uid={sessionUser.uid}
            role="admin"
            displayName={sessionUser.displayName}
            onOrderCreated={() => navigate('orders')}
          />
        );
      case 'orders':
        return (
          <HwOrders
            uid={sessionUser.uid}
            role="admin"
            onGoToPackages={() => navigate('packages')}
          />
        );
      case 'customers':
        return <HwCustomers onGoToOrders={() => navigate('orders')} />;
      case 'billing':
        return (
          <HwBilling
            uid={sessionUser.uid}
            role="admin"
            onGoToOrders={() => navigate('orders')}
          />
        );
      case 'support':
        return (
          <HwSupport
            uid={sessionUser.uid}
            role="admin"
            displayName={sessionUser.displayName}
          />
        );
      case 'assistants':
        return <HwAssistants />;
      default:
        return (
          <HwHome
            uid={sessionUser.uid}
            role="admin"
            displayName={sessionUser.displayName}
            onNavigate={navigate}
          />
        );
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-6 flex items-center justify-between border-b border-slate-200">
        <button
          onClick={() => navigate('home')}
          className="flex items-center gap-3 text-left"
          aria-label="Go to Home"
        >
          <img
            src="/assets/aistudio/image_2b3d0558.png"
            alt="ACCTS"
            referrerPolicy="no-referrer"
            className="h-8 w-auto object-contain"
          />
          <div>
            <p className="text-base font-bold text-slate-900 leading-tight">ACCTS</p>
            <p className="text-xs text-slate-500">{isCustomer ? 'Customer' : 'Admin'}</p>
          </div>
        </button>
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {menu.map((item) => {
          const Icon = item.icon;
          const active = page === item.key;
          return (
            <button
              key={item.key}
              onClick={() => navigate(item.key)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-semibold transition-colors ${
                active
                  ? 'bg-[#0F172A] text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 space-y-3">
        <div className="px-2">
          <p className="text-sm font-semibold text-slate-900 truncate">{sessionUser.displayName}</p>
          <p className="text-xs text-slate-500 truncate">{sessionUser.email}</p>
        </div>
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
        >
          <LogOut className="w-4 h-4" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F3F4F6] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full shadow-xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Header */}
        <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-800"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
            Menu
          </button>
          <span className="text-base font-bold text-slate-900">ACCTS</span>
          <span className="text-xs font-medium text-slate-500">{isCustomer ? 'Customer' : 'Admin'}</span>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-10">
          {renderPage()}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
