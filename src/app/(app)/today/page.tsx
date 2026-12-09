'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DayStrip } from '@/components/DayStrip';
import { useApp } from '@/components/AppShell';

interface WardReadiness {
  wardId: string;
  code: string;
  name: string;
  totalPatients: number;
  missingDiets: number;
  lateAdmissions: number;
  status: string;
  changesSinceCheck: number;
  reminderSentAt: string | null;
  missingEmailMOs: string[];
}

interface DayResponse {
  dietDate: string;
  window: string;
  variant: string;
  orderMode: string;
  schedule: { cutoffA: string; deliveryA: string; cutoffB: string; deliveryB: string };
  totalMissing: number;
  missingPatients: Array<{ id: string; bhtNo: string; fullName: string; wardName: string; bedLabel: string; lateAdmission: boolean }>;
  wards: WardReadiness[];
  snapshot: { id: string; frozenAt: string; recovered: boolean; orders: Array<{ id: string; docNo: string; type: string; status: string }> } | null;
}

export default function TodayPage() {
  const { toast } = useApp();
  const router = useRouter();
  const [data, setData] = useState<DayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wardSearch, setWardSearch] = useState('');
  const [wardStatusFilter, setWardStatusFilter] = useState<'ALL' | 'WITH_PATIENTS' | 'NOT_CONFIRMED' | 'CONFIRMED' | 'MISSING'>('ALL');
  const [selectedWardIds, setSelectedWardIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/day', { cache: 'no-store' });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const confirmWard = async (wardId: string, wardName: string) => {
    if (!data) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'confirm_ward', dietDate: data.dietDate, window: 'A', wardId }),
      });
      if (res.ok) {
        toast(`${wardName} confirmed`);
        setSelectedWardIds((prev) => prev.filter((id) => id !== wardId));
        await load();
      } else {
        const err = await res.json();
        toast(err.error?.message || 'Could not confirm ward', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const confirmWardsBulk = async (wardIds: string[]) => {
    if (!data || wardIds.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'confirm_wards', dietDate: data.dietDate, window: 'A', wardIds }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(`Confirmed ${out.confirmedCount ?? wardIds.length} ward(s)`);
        setSelectedWardIds((prev) => prev.filter((id) => !wardIds.includes(id)));
        await load();
      } else {
        toast(out.error?.message || 'Could not confirm selected wards', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const sendReminders = async () => {
    if (!data) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_reminders', dietDate: data.dietDate, window: 'A' }),
      });
      const out = await res.json();
      if (res.ok) {
        toast(`Sent ${out.sentCount} ward diet reminder email(s) to Medical Officers`);
        await load();
      } else {
        toast(out.error?.message || 'Reminder failed', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const freezeNow = async () => {
    if (!data) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'freeze', dietDate: data.dietDate, window: 'A' }),
      });
      const out = await res.json();
      if (res.ok) {
        toast(out.alreadyFrozen ? 'Window already frozen' : 'Window frozen and draft order calculated');
        await load();
        router.push('/orders');
      } else {
        toast(out.error?.message || 'Freeze failed', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-9 w-48 bg-sunken rounded-m animate-pulse" />
        <div className="h-36 bg-surface border border-line rounded-l animate-pulse" />
        <div className="h-48 bg-surface border border-line rounded-l animate-pulse" />
      </div>
    );
  }

  const filteredWards = data.wards.filter((w) => {
    const confirmed =
      w.status === 'CONFIRMED' || w.status === 'FROZEN' || w.status === 'REVIEWED_AFTER_FREEZE';
    if (wardStatusFilter === 'WITH_PATIENTS' && w.totalPatients === 0) return false;
    if (wardStatusFilter === 'NOT_CONFIRMED' && confirmed) return false;
    if (wardStatusFilter === 'CONFIRMED' && !confirmed) return false;
    if (wardStatusFilter === 'MISSING' && w.missingDiets === 0) return false;
    if (wardSearch.trim()) {
      const hay = `${w.code} ${w.name}`.toLowerCase();
      if (!hay.includes(wardSearch.trim().toLowerCase())) return false;
    }
    return true;
  });

  const unconfirmedVisibleIds = filteredWards
    .filter((w) => !['CONFIRMED', 'FROZEN', 'REVIEWED_AFTER_FREEZE'].includes(w.status))
    .map((w) => w.wardId);
  const allUnconfirmedIds = data.wards
    .filter((w) => !['CONFIRMED', 'FROZEN', 'REVIEWED_AFTER_FREEZE'].includes(w.status))
    .map((w) => w.wardId);
  const allVisibleSelected =
    unconfirmedVisibleIds.length > 0 && unconfirmedVisibleIds.every((id) => selectedWardIds.includes(id));

  const toggleSelectWard = (wardId: string) => {
    setSelectedWardIds((prev) =>
      prev.includes(wardId) ? prev.filter((id) => id !== wardId) : [...prev, wardId],
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedWardIds((prev) => prev.filter((id) => !unconfirmedVisibleIds.includes(id)));
    } else {
      setSelectedWardIds((prev) => Array.from(new Set([...prev, ...unconfirmedVisibleIds])));
    }
  };

  return (
    <div>
      <h1 className="text-[28px] font-bold leading-tight mb-1">Today</h1>
      <p className="text-muted mb-5">
        Confirm each ward&apos;s diet sheet before {data.schedule.cutoffA}. The order is calculated for you.
      </p>

      <DayStrip
        dateLabel={new Date(`${data.dietDate}T06:00:00Z`).toLocaleDateString('en-GB', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}
        variant={data.variant}
        cutoffA={data.schedule.cutoffA}
        deliveryA={data.schedule.deliveryA}
        cutoffB={data.schedule.cutoffB}
        deliveryB={data.schedule.deliveryB}
      />

      {data.totalMissing > 0 ? (
        <div className="flex flex-wrap items-center gap-5 bg-turmeric-soft rounded-l p-5 mb-6">
          <div className="text-[48px] font-bold leading-none tabular-nums">{data.totalMissing}</div>
          <p className="m-0 text-[17px] flex-1 min-w-[240px]">
            <strong>
              patient{data.totalMissing > 1 ? 's have' : ' has'} no diet yet.
            </strong>
            <br />
            Without a diet by cut-off ({data.schedule.cutoffA}), the patient gets no hospital meal from this order.
          </p>
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowMissing(true)}
              className="min-h-[44px] px-4 rounded-m border border-line bg-surface font-bold"
            >
              See who
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={sendReminders}
              className="min-h-[44px] px-4 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
            >
              Email MO reminders
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-5 bg-ok-soft rounded-l p-5 mb-6">
          <div className="text-[44px] font-bold leading-none text-ok">✓</div>
          <p className="m-0 text-[17px]">
            <strong>Every patient has a diet.</strong>
            <br />
            The order closes at {data.schedule.cutoffA}.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 mt-7 mb-3">
        <h2 className="text-[20px] font-bold m-0">Ward diet sheets (Health 31)</h2>
        <div className="flex flex-wrap gap-2">
          {!data.snapshot ? (
            <button
              type="button"
              disabled={busy}
              onClick={freezeNow}
              className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[14px] disabled:opacity-50"
            >
              Freeze window & calculate order
            </button>
          ) : (
            <Link
              href="/orders"
              className="min-h-[40px] px-4 inline-flex items-center rounded-m bg-primary text-primary-ink font-bold text-[14px]"
            >
              Open calculated order
            </Link>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3 bg-surface border border-line rounded-l p-3.5 mb-3">
        <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
          <label htmlFor="today-ward-search" className="text-[12px] font-bold text-muted">
            Search wards
          </label>
          <input
            id="today-ward-search"
            type="search"
            value={wardSearch}
            onChange={(e) => setWardSearch(e.target.value)}
            placeholder="e.g. Medical Ward 1, Ward 12…"
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="today-ward-filter" className="text-[12px] font-bold text-muted">
            Filter wards
          </label>
          <select
            id="today-ward-filter"
            value={wardStatusFilter}
            onChange={(e) => setWardStatusFilter(e.target.value as typeof wardStatusFilter)}
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            <option value="ALL">All wards ({data.wards.length})</option>
            <option value="WITH_PATIENTS">
              With patients ({data.wards.filter((w) => w.totalPatients > 0).length})
            </option>
            <option value="NOT_CONFIRMED">
              Not confirmed (
              {
                data.wards.filter(
                  (w) => !['CONFIRMED', 'FROZEN', 'REVIEWED_AFTER_FREEZE'].includes(w.status),
                ).length
              }
              )
            </option>
            <option value="CONFIRMED">
              Confirmed (
              {
                data.wards.filter((w) =>
                  ['CONFIRMED', 'FROZEN', 'REVIEWED_AFTER_FREEZE'].includes(w.status),
                ).length
              }
              )
            </option>
            <option value="MISSING">
              Missing diets ({data.wards.filter((w) => w.missingDiets > 0).length})
            </option>
          </select>
        </div>
        {(wardSearch.trim() !== '' || wardStatusFilter !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setWardSearch('');
              setWardStatusFilter('ALL');
            }}
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
          >
            Clear
          </button>
        )}
      </div>

      <div className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line">
        {unconfirmedVisibleIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-sunken/70">
            <label className="inline-flex items-center gap-2.5 cursor-pointer font-bold text-[14px]">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                className="w-4 h-4 accent-primary"
              />
              <span>
                Select all unconfirmed ({unconfirmedVisibleIds.length})
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {selectedWardIds.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirmWardsBulk(selectedWardIds)}
                  className="min-h-[38px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[14px] disabled:opacity-50"
                >
                  Confirm selected ({selectedWardIds.length})
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => confirmWardsBulk(allUnconfirmedIds)}
                className="min-h-[38px] px-4 rounded-m border border-primary text-primary hover:bg-primary-soft font-bold text-[14px] disabled:opacity-50"
              >
                Confirm all ({allUnconfirmedIds.length})
              </button>
            </div>
          </div>
        )}
        {filteredWards.map((w) => {
          const isConfirmed = w.status === 'CONFIRMED' || w.status === 'FROZEN' || w.status === 'REVIEWED_AFTER_FREEZE';
          const isSelected = selectedWardIds.includes(w.wardId);
          const issues: string[] = [];
          if (w.missingDiets > 0) issues.push(`${w.missingDiets} without diet`);
          if (w.lateAdmissions > 0) issues.push(`${w.lateAdmissions} admitted after count`);
          if (w.changesSinceCheck > 0) issues.push(`${w.changesSinceCheck} change(s) since last check`);
          if (w.reminderSentAt) issues.push('reminder emailed to MO');
          if (w.missingEmailMOs.length > 0) issues.push(`${w.missingEmailMOs.join(', ')} has no email`);

          return (
            <div key={w.wardId} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
              {!isConfirmed ? (
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleSelectWard(w.wardId)}
                  aria-label={`Select ${w.name} to confirm`}
                  className="w-4 h-4 accent-primary"
                />
              ) : (
                <span className="w-4 inline-block" aria-hidden="true" />
              )}
              <div className="flex-1 min-w-[200px]">
                <strong className="block">{w.name}</strong>
                <span className="text-muted text-[15px] tabular-nums">
                  {w.totalPatients} patients{issues.length > 0 ? ` · ${issues.join(' · ')}` : ''}
                </span>
              </div>
              <span
                className={`inline-block text-[13px] font-bold px-2.5 py-0.5 rounded-full ${
                  isConfirmed ? 'bg-ok-soft text-ok' : 'bg-turmeric-soft text-[#7A5600] dark:text-turmeric'
                }`}
              >
                {isConfirmed ? 'Confirmed' : w.status === 'FROZEN_UNCONFIRMED' ? 'Frozen — review' : 'Not confirmed'}
              </span>
              {isConfirmed ? (
                <a
                  href={`/api/v1/reports/diet-sheet-h31?date=${data.dietDate}&wardId=${w.wardId}&format=pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[38px] px-3.5 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[15px]"
                >
                  View sheet
                </a>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirmWard(w.wardId, w.name)}
                  className="min-h-[38px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[15px] disabled:opacity-50"
                >
                  Confirm
                </button>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[14px] text-muted mt-3">
        Wards that are not confirmed at cut-off are still frozen automatically, and must be reviewed before submitting the order.
      </p>

      <div className="flex flex-wrap gap-3 mt-5">
        {!data.snapshot ? (
          <button
            type="button"
            disabled={busy}
            onClick={freezeNow}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
          >
            Freeze window & calculate order
          </button>
        ) : (
          <Link
            href="/orders"
            className="min-h-[44px] px-5 inline-flex items-center rounded-m bg-primary text-primary-ink font-bold"
          >
            Open calculated order
          </Link>
        )}
        <Link
          href="/orders"
          className="min-h-[44px] px-5 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
        >
          View all orders
        </Link>
      </div>

      {showMissing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50"
          onClick={() => setShowMissing(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-[640px] bg-surface rounded-l border border-line shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-6 pt-5 pb-2">
              <h2 className="text-[20px] font-bold m-0">Patients without a diet</h2>
            </header>
            <div className="px-6 py-4 max-h-[60vh] overflow-y-auto">
              <div className="border border-line rounded-l divide-y divide-line">
                {data.missingPatients.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <strong className="block">{p.fullName}</strong>
                      <span className="text-[14px] text-muted">
                        {p.wardName}, bed {p.bedLabel} · {p.bhtNo}
                      </span>
                    </div>
                    <span
                      className={`text-[13px] font-bold px-2.5 py-0.5 rounded-full ${
                        p.lateAdmission ? 'bg-sunken text-muted' : 'bg-alert-soft text-alert'
                      }`}
                    >
                      {p.lateAdmission ? 'After count — next order' : 'Needs MO'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <footer className="px-6 py-4 border-t border-line flex justify-end">
              <button
                type="button"
                onClick={() => setShowMissing(false)}
                className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold"
              >
                Close
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
