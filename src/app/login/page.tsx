'use client';

import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { safeNext } from '@/lib/safe-next';

const SHOW_DEMO_ACCOUNTS_CARD = false;

const DEMO_ACCOUNTS = [
  { username: 'clerk.silva', label: 'Diet Clerk', name: 'K. Silva' },
  { username: 'dr.fernando', label: 'Medical Officer (Ward 1)', name: 'Dr. A. Fernando' },
  { username: 'dr.perera', label: 'Medical Officer (Ward 2)', name: 'Dr. N. Perera' },
  { username: 'dr.senanayake', label: 'Nutrition Clinical Officer (Ward 1)', name: 'Dr. P. Senanayake' },
  { username: 'no.kumari', label: 'Nursing Officer (Ward 1)', name: 'N.O. S. Kumari' },
  { username: 'dr.wijesinghe', label: 'Approving Officer', name: 'Dr. R. Wijesinghe' },
  { username: 'director', label: 'Hospital Director', name: 'Dr. H. Wickramasinghe' },
  { username: 'kitchen.herath', label: 'Kitchen / Receiving', name: 'M. Herath' },
  { username: 'admin', label: 'Hospital Administrator', name: 'Hospital Administrator' },
];

function LoginPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const nextDest = safeNext(searchParams.get('next'), '/');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || 'Sign in failed.');
        return;
      }
      if (data.user?.mustChangePassword) {
        router.push('/set-password');
        router.refresh();
        return;
      }
      router.push(nextDest);
      router.refresh();
    } catch {
      setError('Cannot reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (u: string) => {
    setUsername(u);
    setPassword('DietDesk2026!');
    setError(null);
  };

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center p-4">
      <div className="w-full max-w-[460px] space-y-6">
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-l bg-primary-soft text-primary mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-[28px] font-bold text-primary m-0">DietDesk</h1>
          <p className="text-muted text-[15px] mt-1 mb-0">
            Hospital Diet & Meal Management · MOH Circular 01-21/2015
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-surface border border-line rounded-l p-6 space-y-4"
        >
          {error && (
            <div
              role="alert"
              className="p-3 rounded-m bg-alert-soft border border-alert text-alert text-[15px] font-bold"
            >
              {error}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="username" className="font-bold text-[15px]">
              Username
            </label>
            <input
              id="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. clerk.silva"
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="font-bold text-[15px]">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[44px] pl-3 pr-12 rounded-s border border-line bg-surface"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-s text-muted hover:bg-sunken"
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-m bg-primary text-primary-ink font-bold text-[16px] hover:brightness-105 disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>

          <p className="text-[14px] text-muted text-center m-0 pt-1">
            Forgot your password? Contact the Hospital Administrator.
          </p>
        </form>

        {SHOW_DEMO_ACCOUNTS_CARD && process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && (
          <div className="bg-surface border border-line rounded-l p-4">
            <p className="font-bold text-[14px] text-muted m-0 mb-2">
              Demo hospital accounts (click to fill)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.username}
                  type="button"
                  onClick={() => quickFill(a.username)}
                  className="text-left p-2 rounded-s border border-line bg-bg hover:bg-sunken text-[13px]"
                >
                  <strong className="block text-text">{a.label}</strong>
                  <span className="text-muted">{a.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-bg" />}>
      <LoginPageInner />
    </Suspense>
  );
}
