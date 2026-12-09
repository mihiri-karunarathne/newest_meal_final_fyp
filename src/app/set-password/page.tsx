'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, KeyRound } from 'lucide-react';

export default function SetPasswordPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/v1/account', { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) {
          router.replace('/login');
          return;
        }
        const d = await res.json();
        if (!d.account?.mustChangePassword) {
          router.replace('/');
          return;
        }
        setUsername(d.account.username);
        setFullName(d.account.fullName);
      })
      .finally(() => setLoading(false));
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (nextPw.length < 10) {
      setError('Password must be at least 10 characters long.');
      return;
    }
    if (nextPw !== confirmPw) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/v1/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ next: nextPw }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error?.message || 'Could not update password.');
        return;
      }
      router.replace('/');
      router.refresh();
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/v1/auth/logout', { method: 'POST' });
    router.replace('/login');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-bg flex items-center justify-center p-4">
        <div className="w-full max-w-[460px] h-72 bg-surface border border-line rounded-l animate-pulse" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center p-4">
      <div className="w-full max-w-[460px] space-y-5">
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-l bg-primary-soft text-primary mb-3">
            <KeyRound className="w-6 h-6" />
          </div>
          <h1 className="text-[26px] font-bold text-primary m-0">Set your new password</h1>
          <p className="text-muted text-[15px] mt-1 mb-0">
            Welcome{fullName ? `, ${fullName}` : ''}. Choose a personal password before using DietDesk.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="bg-surface border border-line rounded-l p-6 space-y-4">
          {error && (
            <div role="alert" className="p-3 rounded-m bg-alert-soft border border-alert text-alert text-[14px] font-bold">
              {error}
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label htmlFor="sp-username" className="font-bold text-[14px]">
              Username
            </label>
            <input
              id="sp-username"
              type="text"
              readOnly
              disabled
              value={username}
              className="min-h-[44px] px-3 rounded-s border border-line bg-sunken text-muted font-mono"
            />
            <span className="text-[12px] text-muted">Username cannot be changed.</span>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="sp-new" className="font-bold text-[14px]">
              New password
            </label>
            <div className="relative">
              <input
                id="sp-new"
                type={showPw ? 'text' : 'password'}
                required
                minLength={10}
                autoComplete="new-password"
                value={nextPw}
                onChange={(e) => setNextPw(e.target.value)}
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
            <span className="text-[12px] text-muted">
              At least 10 characters. Must not be the same as your temporary password.
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="sp-confirm" className="font-bold text-[14px]">
              Confirm new password
            </label>
            <input
              id="sp-confirm"
              type={showPw ? 'text' : 'password'}
              required
              minLength={10}
              autoComplete="new-password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[48px] rounded-m bg-primary text-primary-ink font-bold text-[16px] disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save new password and continue'}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[40px] rounded-m border border-line bg-surface hover:bg-sunken text-[14px] font-bold"
          >
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
