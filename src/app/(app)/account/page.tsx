'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';

interface AccountProfile {
  id: string;
  username: string;
  fullName: string;
  designation: string;
  email: string | null;
  phone: string;
  roles: string[];
  roleLabels: string[];
  wards: Array<{ id: string; code: string; name: string }>;
  lastLoginAt: string | null;
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Colombo',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

export default function MyAccountPage() {
  const { toast } = useApp();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [phone, setPhone] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [pwErr, setPwErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/v1/account', { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      setProfile(d.account);
      setPhone(d.account?.phone || '');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPhone(true);
    try {
      const res = await fetch('/api/v1/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone.trim() || null }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(d.error?.message || 'Could not update phone number.', 'error');
        return;
      }
      toast('Phone number saved.');
      await load();
    } finally {
      setSavingPhone(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr(null);
    if (newPw.length < 10) {
      setPwErr('New password must be at least 10 characters long.');
      return;
    }
    if (newPw !== confirmPw) {
      setPwErr('New password and confirmation do not match.');
      return;
    }
    setSavingPw(true);
    try {
      const res = await fetch('/api/v1/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current: currentPw, next: newPw }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPwErr(d.error?.message || 'Could not change password.');
        return;
      }
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      toast('Password changed. Any other signed-in sessions have been signed out.');
    } finally {
      setSavingPw(false);
    }
  };

  if (!profile) {
    return <div className="h-52 bg-surface border border-line rounded-l animate-pulse" />;
  }

  return (
    <div className="space-y-6 max-w-[760px]">
      <div>
        <h1 className="text-[28px] font-bold mb-1">My account</h1>
        <p className="text-muted m-0">View your account details, update your phone number, or change your password.</p>
      </div>

      {/* Read-only details */}
      <section className="bg-surface border border-line rounded-l p-6 space-y-4">
        <h2 className="text-[19px] font-bold m-0">Account details</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 m-0 text-[15px]">
          <div>
            <dt className="text-[13px] text-muted">Full name</dt>
            <dd className="m-0 font-bold">{profile.fullName}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Designation</dt>
            <dd className="m-0 font-bold">{profile.designation}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Username</dt>
            <dd className="m-0 font-mono font-bold">
              {profile.username}{' '}
              <span className="font-sans font-normal text-[12px] text-muted">(cannot be changed)</span>
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Email</dt>
            <dd className="m-0">{profile.email || '—'}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Role(s)</dt>
            <dd className="m-0">{profile.roleLabels.join(', ')}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Assigned wards</dt>
            <dd className="m-0">
              {profile.wards.length > 0 ? profile.wards.map((w) => w.name).join(', ') : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Last sign-in</dt>
            <dd className="m-0 tabular-nums">{fmtDateTime(profile.lastLoginAt)}</dd>
          </div>
        </dl>
        <p className="text-[13px] text-muted m-0 pt-2 border-t border-line">
          Name, designation, email, roles and wards are managed centrally. To change these, contact the Hospital Administrator.
        </p>
      </section>

      {/* Editable Phone */}
      <section className="bg-surface border border-line rounded-l p-6">
        <h2 className="text-[19px] font-bold m-0 mb-3">Contact phone</h2>
        <form onSubmit={handleSavePhone} className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1 flex-1 min-w-[220px]">
            <label htmlFor="acc-phone" className="font-bold text-[14px]">
              Phone number
            </label>
            <input
              id="acc-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 0771234567"
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
          <button
            type="submit"
            disabled={savingPhone}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
          >
            {savingPhone ? 'Saving…' : 'Save phone'}
          </button>
        </form>
      </section>

      {/* Change Password */}
      <section className="bg-surface border border-line rounded-l p-6">
        <h2 className="text-[19px] font-bold m-0 mb-1">Change password</h2>
        <p className="text-[14px] text-muted m-0 mb-4">
          Use at least 10 characters. Changing your password signs out your other devices.
        </p>
        <form onSubmit={handleChangePassword} className="space-y-4 max-w-[440px]">
          {pwErr && (
            <div role="alert" className="p-3 rounded-m bg-alert-soft border border-alert text-alert text-[14px] font-bold">
              {pwErr}
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor="acc-cur-pw" className="font-bold text-[14px]">
              Current password
            </label>
            <input
              id="acc-cur-pw"
              type="password"
              required
              autoComplete="current-password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="acc-new-pw" className="font-bold text-[14px]">
              New password
            </label>
            <input
              id="acc-new-pw"
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="acc-conf-pw" className="font-bold text-[14px]">
              Confirm new password
            </label>
            <input
              id="acc-conf-pw"
              type="password"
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
            disabled={savingPw}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
          >
            {savingPw ? 'Updating…' : 'Change password'}
          </button>
        </form>
      </section>
    </div>
  );
}
