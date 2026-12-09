'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';

const REASON_OPTIONS = [
  { value: 'SHUTDOWN', label: 'Shutdown or curfew' },
  { value: 'PANDEMIC', label: 'Pandemic — staff shortage' },
  { value: 'TRAVEL', label: 'Travel restrictions — suppliers cannot deliver' },
  { value: 'STAFF', label: 'Kitchen staff shortage' },
  { value: 'KITCHEN', label: 'Kitchen breakdown' },
  { value: 'OTHER', label: 'Other' },
];

const MEAL_LABELS: Record<string, string> = {
  DINNER: 'Dinner',
  MORNING_MEAL: 'Breakfast',
  LUNCH: 'Lunch',
};

function fmtRs(n: number) {
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function SpecialSituationPage() {
  const { toast, refreshSession } = useApp();
  const [data, setData] = useState<{
    activeSituation: {
      id: string;
      reason: string;
      reasonText: string | null;
      startsAt: string;
      endsAt: string;
      mealSlots: string[];
      arrangement: { contractRef: string; validTo: string; leadTimeHours: number; vendorSupplier: { name: string; email: string | null } };
    } | null;
    activeOrder: {
      id: string;
      docNo: string;
      status: string;
      readyMadeLines: Array<{ id: string; mealSlot: string; qty: number; unitPrice: string; ward: { name: string }; packetType: { name: string } }>;
      readyMadeExtras: Array<{ id: string; qty: number; unitPrice: string; standbyExtraItem: { name: string } }>;
      unmappedPatients: Array<{ id: string; decision: string | null; snapshotLine: { bedLabel: string; dietTypeCode: string | null; ward: { name: string } } }>;
      dispatches?: Array<{ id: string; status: string; supplierId: string; error: string | null; supplier: { name: string } }>;
    } | null;
    activeArrangement: {
      id: string;
      contractRef: string;
      validTo: string;
      leadTimeHours: number;
      packetTypes: Array<{ id: string }>;
      vendorSupplier: { name: string; email: string | null };
    } | null;
    wards: Array<{ id: string; name: string }>;
  } | null>(null);

  const [reason, setReason] = useState('PANDEMIC');
  const [otherText, setOtherText] = useState('');
  const [startsAt, setStartsAt] = useState(new Date().toISOString().slice(0, 10));
  const [endsAt, setEndsAt] = useState(new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10));
  const [mealSlots, setMealSlots] = useState<string[]>(['DINNER', 'MORNING_MEAL', 'LUNCH']);
  const [wardId, setWardId] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/v1/special-situations', { cache: 'no-store' });
    if (res.ok) setData(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleSlot = (s: string) => {
    setMealSlots((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const handleDeclare = async () => {
    if (mealSlots.length === 0) {
      toast('Choose at least one meal', 'error');
      return;
    }
    if (reason === 'OTHER' && otherText.trim().length < 3) {
      toast('You chose Other. Please say what it is.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/v1/special-situations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason,
          reasonText: reason === 'OTHER' ? otherText.trim() : null,
          startsAt,
          endsAt,
          mealSlots,
          wardIds: wardId ? [wardId] : [],
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        toast(out.error?.message || 'Could not declare situation', 'error');
        return;
      }
      toast('Special situation declared. Ready-made meal order prepared.');
      await refreshSession();
      await load();
    } finally {
      setBusy(false);
    }
  };

  const decideUnmapped = async (unmappedId: string, decision: 'KITCHEN' | 'EXTRA') => {
    if (!data?.activeOrder) return;
    const res = await fetch(`/api/v1/orders/${data.activeOrder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'unmapped_decision', unmappedId, decision }),
    });
    if (res.ok) await load();
  };

  const submitReadyMade = async () => {
    if (!data?.activeOrder) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/orders/${data.activeOrder.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit' }),
      });
      const out = await res.json();
      if (!res.ok) {
        toast(out.error?.message || 'Could not submit order', 'error');
        return;
      }
      toast('Submitted (Urgent). Approving officers emailed immediately.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const resendReadyMade = async () => {
    if (!data?.activeOrder) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/orders/${data.activeOrder.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resend' }),
      });
      const out = await res.json();
      if (!res.ok) {
        toast(out.error?.message || 'Could not resend email', 'error');
        return;
      }
      toast(out.message || 'Email resent to standby vendor.', out.emailFailed ? 'error' : 'default');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const endSituation = async () => {
    if (!data?.activeSituation) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/special-situations', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: data.activeSituation.id, end: true }),
      });
      if (res.ok) {
        toast('Special situation ended. Normal ordering resumes from the next window.');
        await refreshSession();
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="h-48 bg-surface border border-line rounded-l animate-pulse" />;

  if (!data.activeSituation) {
    return (
      <div>
        <h1 className="text-[28px] font-bold mb-1">Special situation</h1>
        <p className="text-muted mb-5">
          Use this when suppliers cannot deliver raw provisions or there are not enough staff to cook. The hospital orders ready-made meal packets from its standby vendor.
        </p>

        <div className="flex items-center gap-5 bg-ok-soft rounded-l p-5 mb-6">
          <div className="text-[44px] font-bold leading-none text-ok">✓</div>
          <p className="m-0 text-[17px]">
            <strong>Normal operation.</strong>
            <br />
            Meals are cooked in the hospital kitchen.
          </p>
        </div>

        <div className="bg-surface border border-line rounded-l p-6 max-w-[820px] space-y-5">
          <div>
            <p className="font-bold mt-0 mb-2">What is happening?</p>
            <div className="flex flex-wrap gap-2">
              {REASON_OPTIONS.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  aria-pressed={reason === r.value}
                  onClick={() => setReason(r.value)}
                  className={`px-3.5 py-2 rounded-full border text-[15px] ${
                    reason === r.value
                      ? 'bg-primary-soft border-primary text-primary font-bold'
                      : 'bg-surface border-line hover:bg-sunken'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {reason === 'OTHER' && (
              <div className="mt-3 max-w-[520px] flex flex-col gap-1.5">
                <label htmlFor="sit-other" className="font-bold text-[15px] flex items-center gap-2">
                  Please specify{' '}
                  <span className="text-[12px] px-2 py-0.5 rounded-full bg-alert-soft text-alert">Required</span>
                </label>
                <input
                  id="sit-other"
                  autoFocus
                  value={otherText}
                  onChange={(e) => setOtherText(e.target.value)}
                  placeholder="e.g. Flooding — roads to the hospital closed"
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sit-from" className="font-bold text-[15px]">
                From
              </label>
              <input
                id="sit-from"
                type="date"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sit-to" className="font-bold text-[15px]">
                Until
              </label>
              <input
                id="sit-to"
                type="date"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
              />
            </div>
          </div>

          <div>
            <p className="font-bold mb-2">Which meals come ready-made?</p>
            <div className="flex flex-wrap gap-6">
              {(['DINNER', 'MORNING_MEAL', 'LUNCH'] as const).map((slot) => (
                <label key={slot} className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mealSlots.includes(slot)}
                    onChange={() => toggleSlot(slot)}
                    className="w-5 h-5 accent-primary"
                  />
                  <span>{MEAL_LABELS[slot]}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="max-w-[360px] flex flex-col gap-1.5">
            <label htmlFor="sit-ward" className="font-bold text-[15px]">
              Wards
            </label>
            <select
              id="sit-ward"
              value={wardId}
              onChange={(e) => setWardId(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            >
              <option value="">All wards</option>
              {data.wards.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>

          {data.activeArrangement ? (
            <div className="p-4 rounded-m bg-sunken">
              <strong>Standby vendor: {data.activeArrangement.vendorSupplier.name}</strong>
              <span className="block text-[14px] text-muted">
                Contract {data.activeArrangement.contractRef} · valid to{' '}
                {new Date(data.activeArrangement.validTo).toLocaleDateString('en-GB')} · needs{' '}
                {data.activeArrangement.leadTimeHours} hours notice · {data.activeArrangement.packetTypes.length} packet types
              </span>
            </div>
          ) : (
            <div className="p-4 rounded-m bg-alert-soft text-alert font-bold">
              No active standby arrangement found. Ask the Hospital Administrator to configure Standby meals first.
            </div>
          )}

          <div>
            <button
              type="button"
              disabled={busy || !data.activeArrangement}
              onClick={handleDeclare}
              className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-45"
            >
              Declare and prepare meal order
            </button>
            <p className="text-[14px] text-muted mt-2 mb-0">
              Everyone sees a persistent banner while active. Raw provisions are not ordered for these meals, so nothing is ordered twice.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const sit = data.activeSituation;
  const ord = data.activeOrder;
  const totalPackets = ord?.readyMadeLines.reduce((s, l) => s + l.qty, 0) ?? 0;
  const totalExtras = ord?.readyMadeExtras.reduce((s, e) => s + e.qty, 0) ?? 0;
  const totalCost =
    (ord?.readyMadeLines.reduce((s, l) => s + l.qty * Number(l.unitPrice), 0) ?? 0) +
    (ord?.readyMadeExtras.reduce((s, e) => s + e.qty * Number(e.unitPrice), 0) ?? 0);
  const allUnmappedDecided = (ord?.unmappedPatients ?? []).every((u) => Boolean(u.decision));

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Special situation</h1>
      <p className="text-muted mb-5">
        {sit.reason === 'OTHER' ? `Other: ${sit.reasonText}` : sit.reason} ·{' '}
        {new Date(sit.startsAt).toLocaleDateString('en-GB')} to {new Date(sit.endsAt).toLocaleDateString('en-GB')}
      </p>

      {ord?.status === 'SUBMITTED' && (
        <div className="flex items-center gap-4 bg-turmeric-soft rounded-l p-5 mb-5">
          <div className="text-[40px] leading-none">⏳</div>
          <p className="m-0 text-[17px]">
            <strong>Waiting for approval (urgent).</strong>
            <br />
            Approving Officers were emailed with order {ord.docNo}.
          </p>
        </div>
      )}

      {ord && ['APPROVED', 'SENT', 'CLOSED', 'PARTLY_SENT'].includes(ord.status) && (
        (ord.dispatches ?? []).some((d) => d.status === 'FAILED') ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-4 bg-alert-soft border border-alert rounded-l p-5 mb-5">
            <p className="m-0 text-[16px]">
              <strong className="text-alert">Email not sent — Resend.</strong>{' '}
              Order {ord.docNo} is approved, but the email to {sit.arrangement.vendorSupplier.name} failed.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={resendReadyMade}
              className="min-h-[42px] px-4 rounded-m bg-alert text-white font-bold disabled:opacity-45"
            >
              Resend
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-4 bg-ok-soft rounded-l p-5 mb-5">
            <div className="text-[40px] font-bold leading-none text-ok">✓</div>
            <p className="m-0 text-[17px]">
              <strong>Approved and sent to {sit.arrangement.vendorSupplier.name}.</strong>
              <br />
              Order {ord.docNo} dispatched with PDF and Excel attachments.
            </p>
          </div>
        )
      )}

      <div className="bg-surface border border-line rounded-l p-6 mb-6 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-5">
          <div>
            <span className="block text-muted text-[14px]">Vendor</span>
            <strong className="text-[18px]">{sit.arrangement.vendorSupplier.name}</strong>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Meal packets</span>
            <strong className="text-[26px] tabular-nums">{totalPackets}</strong>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Extra items</span>
            <strong className="text-[26px] tabular-nums">{totalExtras}</strong>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Estimated cost</span>
            <strong className="text-[26px] tabular-nums">{fmtRs(totalCost)}</strong>
          </div>
        </div>

        {ord && ord.unmappedPatients.length > 0 && (
          <div>
            <h2 className="text-[18px] font-bold mb-1">Arrange separately</h2>
            <p className="text-[14px] text-muted mb-3">
              No packet type covers these diets. Choose how each patient is fed before submitting.
            </p>
            <div className="border border-line rounded-l divide-y divide-line">
              {ord.unmappedPatients.map((u) => (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <strong className="block">
                      {u.snapshotLine.ward.name}, bed {u.snapshotLine.bedLabel}
                    </strong>
                    <span className="text-[14px] text-muted">{u.snapshotLine.dietTypeCode} diet</span>
                  </div>
                  <div className="inline-flex rounded-m border border-line overflow-hidden">
                    <button
                      type="button"
                      aria-pressed={u.decision === 'KITCHEN'}
                      onClick={() => decideUnmapped(u.id, 'KITCHEN')}
                      className={`min-h-[40px] px-3.5 text-[14px] ${
                        u.decision === 'KITCHEN' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
                      }`}
                    >
                      Kitchen prepares
                    </button>
                    <button
                      type="button"
                      aria-pressed={u.decision === 'EXTRA'}
                      onClick={() => decideUnmapped(u.id, 'EXTRA')}
                      className={`min-h-[40px] px-3.5 text-[14px] ${
                        u.decision === 'EXTRA' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
                      }`}
                    >
                      Order as extra item
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          {ord?.status === 'DRAFT' && (
            <button
              type="button"
              disabled={busy || !allUnmappedDecided}
              title={!allUnmappedDecided ? 'Choose how each listed patient is fed' : undefined}
              onClick={submitReadyMade}
              className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-45"
            >
              Submit for approval (urgent)
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={endSituation}
            className="min-h-[44px] px-4 rounded-m border border-alert text-alert bg-surface hover:bg-alert-soft font-bold"
          >
            End situation
          </button>
        </div>
      </div>

      {ord && (
        <>
          <h2 className="text-[20px] font-bold mb-3">Packets by ward & meal ({ord.docNo})</h2>
          <div className="overflow-x-auto border border-line rounded-l bg-surface">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-sunken text-muted text-[14px]">
                  <th className="py-2.5 px-4 text-left">Ward</th>
                  <th className="py-2.5 px-4 text-left">Meal</th>
                  <th className="py-2.5 px-4 text-left">Packet type</th>
                  <th className="py-2.5 px-4 text-right">Packets</th>
                </tr>
              </thead>
              <tbody>
                {ord.readyMadeLines.map((l) => (
                  <tr key={l.id} className="border-t border-line">
                    <td className="py-2.5 px-4">{l.ward.name}</td>
                    <td className="py-2.5 px-4">{MEAL_LABELS[l.mealSlot] ?? l.mealSlot}</td>
                    <td className="py-2.5 px-4">{l.packetType.name}</td>
                    <td className="py-2.5 px-4 text-right font-bold tabular-nums">{l.qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
