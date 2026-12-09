'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useApp } from '@/components/AppShell';
import { StaffManagementTab } from '@/components/StaffManagementTab';

interface AdminPayload {
  hospital: { name: string; address: string } | null;
  wards: Array<{ id: string; code: string; name: string; category?: string; active?: boolean; _count: { beds: number; patients?: number } }>;
  users: Array<{ id: string; username: string; fullName: string; designation: string; email: string | null; active: boolean; roles: Array<{ role: string }> }>;
  suppliers: Array<{ id: string; name: string; email: string | null; orderChannel: string }>;
  standbyArrangements: Array<{ id: string; contractRef: string; validTo: string; vendorSupplier: { name: string } }>;
  smtpConfig: { host: string; port: number; fromAddress: string; lastTestAt: string | null; lastTestSuccess: boolean } | null;
  scaleVersion: {
    id: string;
    label: string;
    verifications: Array<{ dietTypeCode: string; step: number; user: { fullName: string } }>;
    scaleLines: Array<{ id: string; dietTypeCode: string; itemName: string; qty: string; unit: string; sourceRef: string; verifyStatus: string }>;
  } | null;
  auditLogs: Array<{ id: string; at: string; action: string; entity: string; user: { fullName: string } | null }>;
}

export default function SetupPage() {
  const { toast } = useApp();
  const [data, setData] = useState<AdminPayload | null>(null);
  const [tab, setTab] = useState<'checklist' | 'wards' | 'scales' | 'users' | 'audit'>('checklist');
  const [wardSearch, setWardSearch] = useState('');
  const [wardCategory, setWardCategory] = useState('ALL');
  const [testEmail, setTestEmail] = useState('dietoffice@hospital.local');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/v1/admin', { cache: 'no-store' });
    if (res.ok) setData(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sendTestMail = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_smtp', toEmail: testEmail }),
      });
      const out = await res.json();
      if (res.ok && out.result?.status === 'SENT') {
        toast(`Test email sent to ${testEmail}`);
        await load();
      } else {
        toast(out.error?.message || out.result?.error || 'Test email failed', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const verifyScale = async (dietTypeCode: string) => {
    if (!data?.scaleVersion) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_scale',
          scaleVersionId: data.scaleVersion.id,
          dietTypeCode,
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        toast(out.error?.message || 'Scale verification blocked', 'error');
        return;
      }
      toast(`Scale ${dietTypeCode} signed off (step ${out.step} of 2)`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="h-48 bg-surface border border-line rounded-l animate-pulse" />;

  const totalBeds = data.wards.reduce((s, w) => s + w._count.beds, 0);
  const nfVerifications = data.scaleVersion?.verifications.filter((v) => v.dietTypeCode === 'NF') ?? [];

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Setup & administration</h1>
      <p className="text-muted mb-5">Finish these once. You can come back to any step.</p>

      <div className="flex flex-wrap gap-2 mb-5">
        {(
          [
            ['checklist', 'Setup checklist'],
            ['wards', `Wards (${data.wards.length})`],
            ['scales', 'Diet scales (locked)'],
            ['users', `Staff (${data.users.length})`],
            ['audit', 'Audit log'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`min-h-[42px] px-4 rounded-m font-bold text-[15px] border ${
              tab === k ? 'bg-primary text-primary-ink border-primary' : 'bg-surface border-line hover:bg-sunken'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'checklist' && (
        <ol className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line list-none p-0 m-0">
          <li className="flex items-center gap-4 px-5 py-4">
            <span className="w-8 h-8 rounded-full bg-ok-soft text-ok font-bold grid place-items-center shrink-0">✓</span>
            <div className="flex-1">
              <strong className="block">Hospital details</strong>
              <span className="text-[14px] text-muted">{data.hospital?.name}</span>
            </div>
          </li>
          <li className="flex items-center gap-4 px-5 py-4">
            <span className="w-8 h-8 rounded-full bg-ok-soft text-ok font-bold grid place-items-center shrink-0">✓</span>
            <div className="flex-1">
              <strong className="block">Wards and beds</strong>
              <span className="text-[14px] text-muted">
                {data.wards.length} wards, {totalBeds} beds
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTab('wards')}
              className="min-h-[36px] px-3.5 rounded-m border border-line bg-surface font-bold text-[14px]"
            >
              View
            </button>
          </li>
          <li className="flex items-center gap-4 px-5 py-4">
            <span className="w-8 h-8 rounded-full bg-ok-soft text-ok font-bold grid place-items-center shrink-0">✓</span>
            <div className="flex-1">
              <strong className="block">Staff accounts</strong>
              <span className="text-[14px] text-muted">{data.users.length} users</span>
            </div>
            <button
              type="button"
              onClick={() => setTab('users')}
              className="min-h-[36px] px-3.5 rounded-m border border-line bg-surface font-bold text-[14px]"
            >
              View
            </button>
          </li>
          <li className="flex items-center gap-4 px-5 py-4">
            <span className="w-8 h-8 rounded-full bg-ok-soft text-ok font-bold grid place-items-center shrink-0">✓</span>
            <div className="flex-1">
              <strong className="block">Suppliers, prices and monthly limits</strong>
              <span className="text-[14px] text-muted">{data.suppliers.length} suppliers active</span>
            </div>
          </li>
          <li className="flex items-center gap-4 px-5 py-4">
            <span className="w-8 h-8 rounded-full bg-ok-soft text-ok font-bold grid place-items-center shrink-0">✓</span>
            <div className="flex-1">
              <strong className="block">Standby ready-made meal arrangement</strong>
              <span className="text-[14px] text-muted">
                {data.standbyArrangements[0]
                  ? `${data.standbyArrangements[0].vendorSupplier.name} · valid to ${new Date(data.standbyArrangements[0].validTo).toLocaleDateString('en-GB')}`
                  : 'Not set'}
              </span>
            </div>
            <Link
              href="/standby"
              className="min-h-[36px] px-3.5 inline-flex items-center rounded-m border border-line bg-surface font-bold text-[14px]"
            >
              View
            </Link>
          </li>
          <li className="flex flex-wrap items-center gap-4 px-5 py-4">
            <span className="w-8 h-8 rounded-full bg-ok-soft text-ok font-bold grid place-items-center shrink-0">✓</span>
            <div className="flex-1 min-w-[200px]">
              <strong className="block">Email sending (SMTP)</strong>
              <span className="text-[14px] text-muted">
                {data.smtpConfig?.host}:{data.smtpConfig?.port} · {data.smtpConfig?.fromAddress}
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                aria-label="Test email recipient"
                className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={sendTestMail}
                className="min-h-[38px] px-3.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
              >
                Send test email
              </button>
            </div>
          </li>
          <li className="flex flex-wrap items-center gap-4 px-5 py-4">
            <span
              className={`w-8 h-8 rounded-full font-bold grid place-items-center shrink-0 ${
                nfVerifications.length >= 2 ? 'bg-ok-soft text-ok' : 'bg-sunken text-text'
              }`}
            >
              {nfVerifications.length >= 2 ? '✓' : '7'}
            </span>
            <div className="flex-1">
              <strong className="block">Check diet scales against the circular (BR-10)</strong>
              <span className="text-[14px] text-muted">
                Requires 2 different senior users (Hospital Administrator + FMC member). Currently {nfVerifications.length} of 2 signed off.
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => verifyScale('NF')}
              className="min-h-[38px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[14px]"
            >
              Sign off Schedule 2
            </button>
          </li>
          <li className="flex items-center gap-4 px-5 py-4">
            <span className="w-8 h-8 rounded-full bg-sunken text-text font-bold grid place-items-center shrink-0">8</span>
            <div className="flex-1">
              <strong className="block">Weekly diet programme</strong>
              <span className="text-[14px] text-muted">Set by the Food Management Committee</span>
            </div>
            <Link
              href="/settings"
              className="min-h-[38px] px-4 inline-flex items-center rounded-m bg-primary text-primary-ink font-bold text-[14px]"
            >
              Set programme
            </Link>
          </li>
        </ol>
      )}

      {tab === 'wards' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 bg-surface border border-line rounded-l p-4">
            <div className="flex flex-wrap items-end gap-3 flex-1">
              <div className="flex flex-col gap-1 flex-1 min-w-[200px] max-w-[320px]">
                <label htmlFor="setup-ward-search" className="text-[12px] font-bold text-muted">
                  Search wards
                </label>
                <input
                  id="setup-ward-search"
                  type="search"
                  value={wardSearch}
                  onChange={(e) => setWardSearch(e.target.value)}
                  placeholder="Ward code or name (e.g. W12, Medical)…"
                  className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="setup-ward-cat" className="text-[12px] font-bold text-muted">
                  Category
                </label>
                <select
                  id="setup-ward-cat"
                  value={wardCategory}
                  onChange={(e) => setWardCategory(e.target.value)}
                  className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
                >
                  <option value="ALL">All categories</option>
                  {[...new Set(data.wards.map((w) => w.category || 'GENERAL'))].sort().map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="text-[14px] text-muted tabular-nums">
              Total: <strong>{data.wards.length}</strong> wards · <strong>{totalBeds}</strong> beds
            </div>
          </div>

          <div className="overflow-x-auto border border-line rounded-l bg-surface">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr className="bg-sunken text-muted text-[13px] text-left">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Ward name</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 text-right">Beds</th>
                  <th className="py-2.5 px-4 text-right">Active patients</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.wards
                  .filter((w) => {
                    if (wardCategory !== 'ALL' && (w.category || 'GENERAL') !== wardCategory) return false;
                    if (wardSearch.trim()) {
                      const hay = `${w.code} ${w.name} ${w.category || ''}`.toLowerCase();
                      if (!hay.includes(wardSearch.trim().toLowerCase())) return false;
                    }
                    return true;
                  })
                  .map((w) => (
                    <tr key={w.id} className="border-t border-line">
                      <td className="py-2.5 px-4 font-mono font-bold">{w.code}</td>
                      <td className="py-2.5 px-4 font-bold">{w.name}</td>
                      <td className="py-2.5 px-4 text-muted">{w.category || 'GENERAL'}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{w._count.beds}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{w._count.patients ?? 0}</td>
                      <td className="py-2.5 px-4">
                        <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-ok-soft text-ok">
                          Active
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'scales' && data.scaleVersion && (
        <div className="space-y-4">
          <div className="bg-surface border border-line rounded-l p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong className="block">{data.scaleVersion.label} (Read-only)</strong>
              <span className="text-[14px] text-muted">
                Diet scales are locked to MOH General Circular 01-21/2015 and cannot be edited on normal screens.
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => verifyScale('NF')}
              className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[14px]"
            >
              Verify Schedule 2 ({nfVerifications.length}/2)
            </button>
          </div>
          <div className="overflow-x-auto border border-line rounded-l bg-surface">
            <table className="w-full border-collapse text-[15px]">
              <thead>
                <tr className="bg-sunken text-muted text-[14px]">
                  <th className="py-2.5 px-4 text-left">Diet</th>
                  <th className="py-2.5 px-4 text-left">Item</th>
                  <th className="py-2.5 px-4 text-right">Qty</th>
                  <th className="py-2.5 px-4 text-left">Circular ref</th>
                  <th className="py-2.5 px-4 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.scaleVersion.scaleLines.map((l) => (
                  <tr key={l.id} className="border-t border-line">
                    <td className="py-2 px-4 font-bold">{l.dietTypeCode}</td>
                    <td className="py-2 px-4">{l.itemName}</td>
                    <td className="py-2 px-4 text-right tabular-nums">
                      {Number(l.qty)} {l.unit}
                    </td>
                    <td className="py-2 px-4 text-muted text-[14px]">{l.sourceRef}</td>
                    <td className="py-2 px-4">
                      <span
                        className={`text-[12px] font-bold px-2.5 py-0.5 rounded-full ${
                          l.verifyStatus === 'VERIFIED'
                            ? 'bg-ok-soft text-ok'
                            : l.verifyStatus === 'NEEDS_INPUT'
                              ? 'bg-alert-soft text-alert'
                              : 'bg-turmeric-soft text-[#7A5600] dark:text-turmeric'
                        }`}
                      >
                        {l.verifyStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'users' && <StaffManagementTab onChanged={load} />}

      {tab === 'audit' && (
        <div className="overflow-x-auto border border-line rounded-l bg-surface">
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr className="bg-sunken text-muted">
                <th className="py-2.5 px-4 text-left">Time</th>
                <th className="py-2.5 px-4 text-left">User</th>
                <th className="py-2.5 px-4 text-left">Action</th>
                <th className="py-2.5 px-4 text-left">Entity</th>
              </tr>
            </thead>
            <tbody>
              {data.auditLogs.map((a) => (
                <tr key={a.id} className="border-t border-line">
                  <td className="py-2 px-4 tabular-nums">{new Date(a.at).toLocaleString('en-LK')}</td>
                  <td className="py-2 px-4">{a.user?.fullName || 'System'}</td>
                  <td className="py-2 px-4 font-bold">{a.action}</td>
                  <td className="py-2 px-4 text-muted">{a.entity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
