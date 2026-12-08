'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useApp } from '@/components/AppShell';
import { formatDesignation, formatRoleLabel } from '@/lib/role-labels';

interface AdminPayload {
  hospital: { name: string; address: string } | null;
  wards: Array<{ id: string; code: string; name: string; _count: { beds: number } }>;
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
  const [tab, setTab] = useState<'checklist' | 'scales' | 'users' | 'audit'>('checklist');
  const [testEmail, setTestEmail] = useState('mihizjp@gmail.com');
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

      {tab === 'users' && (
        <div className="overflow-x-auto border border-line rounded-l bg-surface">
          <table className="w-full border-collapse text-[15px]">
            <thead>
              <tr className="bg-sunken text-muted text-[14px]">
                <th className="py-2.5 px-4 text-left">Username</th>
                <th className="py-2.5 px-4 text-left">Name</th>
                <th className="py-2.5 px-4 text-left">Designation</th>
                <th className="py-2.5 px-4 text-left">Roles</th>
                <th className="py-2.5 px-4 text-left">Email</th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} className="border-t border-line">
                  <td className="py-2.5 px-4 font-bold">{u.username}</td>
                  <td className="py-2.5 px-4">{u.fullName}</td>
                  <td className="py-2.5 px-4 text-muted">
                    {formatDesignation(u.designation, u.roles.map((r) => r.role))}
                  </td>
                  <td className="py-2.5 px-4">
                    {u.roles.map((r) => formatRoleLabel(r.role)).join(', ')}
                  </td>
                  <td className="py-2.5 px-4 text-muted">{u.email || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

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
