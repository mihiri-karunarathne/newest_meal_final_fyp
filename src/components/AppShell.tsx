'use client';

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatDesignation } from '@/lib/role-labels';
import { DemoTimeFloatingPanel } from './DemoTimeFloatingPanel';
import {
  AlertTriangle,
  Ban,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FileSignature,
  FileSpreadsheet,
  HeartHandshake,
  LogOut,
  MessageSquareWarning,
  Moon,
  PackageCheck,
  Settings,
  ShieldAlert,
  Sliders,
  Sun,
  UserPlus,
  Utensils,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';

export interface ActiveUser {
  id: string;
  username: string;
  fullName: string;
  designation: string;
  email: string | null;
  roles: string[];
  wardIds: string[];
}

export interface ActiveSituationBanner {
  id: string;
  reason: string;
  reasonText?: string | null;
  startsAt: string;
  endsAt: string;
  mealSlots: string[];
  vendorName: string;
}

interface AppContextValue {
  user: ActiveUser;
  hospitalName: string;
  activeSituation: ActiveSituationBanner | null;
  toast: (msg: string, tone?: 'default' | 'error') => void;
  refreshSession: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppShell');
  return ctx;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

function getNavItems(roles: string[]): NavItem[] {
  const r = new Set(roles);
  const items: NavItem[] = [];
  const pushUnique = (item: NavItem) => {
    if (!items.some((x) => x.href === item.href)) items.push(item);
  };

  if (r.has('CLERK')) {
    pushUnique({ href: '/today', label: 'Today', icon: CalendarClock });
    pushUnique({ href: '/orders', label: 'Orders', icon: ClipboardList });
    pushUnique({ href: '/limits', label: 'Budget & limits', icon: Wallet });
    pushUnique({ href: '/at-limit', label: 'Items at limit', icon: Ban });
    pushUnique({ href: '/kitchen-status', label: 'Kitchen status', icon: Utensils });
    pushUnique({ href: '/kitchen-dispatch', label: 'Distribution log', icon: ClipboardCheck });
    pushUnique({ href: '/situation', label: 'Special situation', icon: ShieldAlert });
    pushUnique({ href: '/donations', label: 'Donations', icon: HeartHandshake });
    pushUnique({ href: '/vendor-reviews', label: 'Vendor reviews', icon: MessageSquareWarning });
  }
  if (r.has('MO') || r.has('NUTRITION_MO')) {
    pushUnique({ href: '/ward', label: 'My wards', icon: Users });
    pushUnique({ href: '/needed', label: 'Diet needed', icon: AlertTriangle });
    pushUnique({ href: '/at-limit', label: 'Items at limit', icon: Ban });
  }
  if (r.has('NO')) {
    pushUnique({ href: '/ward', label: 'Ward beds', icon: Users });
    pushUnique({ href: '/meal-check', label: 'Meal check', icon: ClipboardCheck });
    pushUnique({ href: '/admit', label: 'Admit patient', icon: UserPlus });
  }
  if (r.has('MGMT')) {
    pushUnique({ href: '/director', label: 'Director panel', icon: BarChart3 });
    pushUnique({ href: '/vendors', label: 'Vendors', icon: FileSignature });
    pushUnique({ href: '/at-limit', label: 'Items at limit', icon: Ban });
  }
  if (r.has('APPROVER')) {
    pushUnique({ href: '/approvals', label: 'Approvals', icon: CheckCircle2 });
    pushUnique({ href: '/director', label: 'Director panel', icon: BarChart3 });
    pushUnique({ href: '/vendors', label: 'Vendors', icon: FileSignature });
    pushUnique({ href: '/at-limit', label: 'Items at limit', icon: Ban });
    pushUnique({ href: '/vendor-reviews', label: 'Vendor reviews', icon: MessageSquareWarning });
  }
  if (r.has('RECEIVING')) {
    pushUnique({ href: '/deliveries', label: 'Deliveries', icon: PackageCheck });
    pushUnique({ href: '/distribution', label: 'Distribution', icon: Utensils });
    pushUnique({ href: '/kitchen-dispatch', label: 'Mark distribution', icon: ClipboardCheck });
    pushUnique({ href: '/donations', label: 'Donations', icon: HeartHandshake });
    pushUnique({ href: '/vendor-reviews', label: 'Vendor reviews', icon: MessageSquareWarning });
  }
  if (r.has('ADMIN')) {
    pushUnique({ href: '/setup', label: 'Setup', icon: Wrench });
    pushUnique({ href: '/vendors', label: 'Vendors', icon: FileSignature });
    pushUnique({ href: '/limits', label: 'Budget & limits', icon: Wallet });
    pushUnique({ href: '/at-limit', label: 'Items at limit', icon: Ban });
    pushUnique({ href: '/settings', label: 'Times & orders', icon: Sliders });
    pushUnique({ href: '/standby', label: 'Standby meals', icon: Settings });
  }
  pushUnique({ href: '/reports', label: 'Reports', icon: FileSpreadsheet });
  return items;
}

export function AppShell({
  initialUser,
  initialHospitalName,
  initialSituation,
  children,
}: {
  initialUser: ActiveUser;
  initialHospitalName: string;
  initialSituation: ActiveSituationBanner | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<ActiveUser>(initialUser);
  const [hospitalName, setHospitalName] = useState(initialHospitalName);
  const [activeSituation, setActiveSituation] = useState<ActiveSituationBanner | null>(initialSituation);
  const [toastState, setToastState] = useState<{ msg: string; tone: 'default' | 'error' } | null>(null);
  const [dark, setDark] = useState(false);

  const toast = useCallback((msg: string, tone: 'default' | 'error' = 'default') => {
    setToastState({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toastState) return;
    const t = setTimeout(() => setToastState(null), 3600);
    return () => clearTimeout(t);
  }, [toastState]);

  const refreshSession = useCallback(async () => {
    const res = await fetch('/api/v1/auth/me', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data.user) setUser(data.user);
      if (data.hospital?.name) setHospitalName(data.hospital.name);
      setActiveSituation(data.activeSituation ?? null);
    }
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light');
  };

  const handleLogout = async () => {
    await fetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  };

  const navItems = getNavItems(user.roles);

  const formatSlot = (s: string) =>
    s === 'DINNER' ? 'dinner' : s === 'MORNING_MEAL' ? 'breakfast' : s === 'LUNCH' ? 'lunch' : s.toLowerCase();

  return (
    <AppContext.Provider value={{ user, hospitalName, activeSituation, toast, refreshSession }}>
      <div className="min-h-screen flex flex-col bg-bg text-text">
        <header className="dd-top sticky top-0 z-20 flex items-center gap-4 px-5 py-3 bg-surface border-b border-line">
          <Link href="/" className="font-bold text-[20px] leading-tight text-primary tracking-[-0.01em]">
            DietDesk
            <span className="block font-normal text-[13px] text-muted tracking-normal">{hospitalName}</span>
          </Link>
          <div className="flex-1" />
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-m border border-line bg-surface hover:bg-sunken"
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={dark ? 'Light theme' : 'Dark theme'}
          >
            {dark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <Link
            href="/account"
            title="My account"
            className="hidden sm:block text-right text-[14px] text-muted leading-snug px-2.5 py-1.5 rounded-m hover:bg-sunken transition-colors"
          >
            <strong className="block text-text">{user.fullName}</strong>
            <span>{formatDesignation(user.designation, user.roles)} · My account</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[44px] px-3 inline-flex items-center gap-2 rounded-m border border-line bg-surface hover:bg-sunken text-[15px] font-bold"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </header>

        {activeSituation && (
          <div
            role="status"
            className="bg-turmeric-soft border-l-4 border-turmeric px-5 py-2.5 text-[15px] text-text"
          >
            <strong className="mr-2">
              Special situation: {activeSituation.reason === 'OTHER' ? `Other: ${activeSituation.reasonText}` : activeSituation.reason}.
            </strong>
            Ready-made meals from {activeSituation.vendorName} for{' '}
            {activeSituation.mealSlots.map(formatSlot).join(', ')} until{' '}
            {new Date(activeSituation.endsAt).toLocaleDateString('en-GB')}.
          </div>
        )}

        <div className="flex-1 grid grid-cols-1 md:grid-cols-[230px_1fr]">
          <nav
            aria-label="Main"
            className="dd-side bg-surface border-b md:border-b-0 md:border-r border-line p-2 md:py-4 md:px-2.5 flex md:flex-col gap-1 overflow-x-auto"
          >
            {navItems.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-m min-h-[48px] text-[16px] whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-primary-soft text-primary font-bold'
                      : 'text-text hover:bg-sunken'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <main className="px-4 sm:px-8 py-6 pb-20 max-w-[1180px] w-full">{children}</main>
        </div>

        {toastState && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed left-1/2 -translate-x-1/2 bottom-6 z-50 px-5 py-3 rounded-m font-bold text-[15px] shadow-lg max-w-[90vw] ${
              toastState.tone === 'error' ? 'bg-alert text-white' : 'bg-text text-bg'
            }`}
          >
            {toastState.msg}
          </div>
        )}
        {process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && <DemoTimeFloatingPanel />}
      </div>
    </AppContext.Provider>
  );
}
