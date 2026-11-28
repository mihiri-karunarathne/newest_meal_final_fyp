'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';
import { ChoiceWithOther } from '@/components/ChoiceWithOther';

interface ExpectedLine {
  lineKey: string;
  expectedQty: number;
}

export default function MealCheckPage() {
  const { toast } = useApp();
  const [wards, setWards] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [wardId, setWardId] = useState('');
  const [mealSlot, setMealSlot] = useState<'DINNER' | 'MORNING_MEAL' | 'LUNCH'>('DINNER');
  const [mode, setMode] = useState<'NORMAL' | 'READY_MADE'>('NORMAL');
  const [expected, setExpected] = useState<ExpectedLine[]>([]);
  const [missingDietCount, setMissingDietCount] = useState(0);
  const [checks, setChecks] = useState<Array<{ id: string; allAsOrdered: boolean; late: boolean; receivedAt: string; reason: string | null; reasonOtherText: string | null; checkedBy: { fullName: string } }>>([]);

  const [receivedMap, setReceivedMap] = useState<Record<string, string>>({});
  const [wrongKindMap, setWrongKindMap] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState('');
  const [otherText, setOtherText] = useState('');
  const [note, setNote] = useState('');
  const [showErr, setShowErr] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/v1/wards')
      .then((r) => r.json())
      .then((d) => {
        const list = d.wards || [];
        setWards(list);
        if (list[0]) setWardId(list[0].id);
      });
  }, []);

  const load = useCallback(async () => {
    if (!wardId) return;
    const res = await fetch(`/api/v1/wards/${wardId}/meal-check?slot=${mealSlot}`, { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      setMode(d.mode);
      setExpected(d.expectedLines || []);
      setMissingDietCount(d.missingDietCount || 0);
      setChecks(d.checks || []);
      setReceivedMap({});
      setWrongKindMap({});
    }
  }, [wardId, mealSlot]);

  useEffect(() => {
    load();
  }, [load]);

  const submitCheck = async (allAsOrdered: boolean) => {
    if (!wardId) return;
    if (!allAsOrdered) {
      if (!reason) {
        toast('Choose what was wrong', 'error');
        return;
      }
      if (reason === 'OTHER' && otherText.trim().length < 3) {
        setShowErr(true);
        toast('You chose Other. Please say what it is.', 'error');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/v1/wards/${wardId}/meal-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mealSlot,
          allAsOrdered,
          reason: allAsOrdered ? null : reason,
          reasonOtherText: !allAsOrdered && reason === 'OTHER' ? otherText.trim() : null,
          note: note.trim() || null,
          lines: expected.map((e) => ({
            lineKey: e.lineKey,
            expectedQty: e.expectedQty,
            receivedQty: allAsOrdered
              ? e.expectedQty
              : receivedMap[e.lineKey] !== undefined && receivedMap[e.lineKey] !== ''
                ? parseInt(receivedMap[e.lineKey]!, 10)
                : e.expectedQty,
            wrongKind: allAsOrdered ? false : Boolean(wrongKindMap[e.lineKey]),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error?.message || 'Could not save meal check', 'error');
        return;
      }
      toast(
        allAsOrdered
          ? 'Logged: all received as ordered'
          : 'Difference logged. Kitchen and diet clerk alerted.',
      );
      setReason('');
      setOtherText('');
      setNote('');
      setShowErr(false);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const currentWard = wards.find((w) => w.id === wardId);
  const latest = checks[0];

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Meal check</h1>
      <p className="text-muted mb-5">
        {currentWard?.name || 'Ward'}. Check what arrived against what the ward should get.
      </p>

      <div className="flex flex-wrap gap-3 mb-4">
        <div className="inline-flex rounded-m border border-line overflow-hidden">
          {wards.map((w) => (
            <button
              key={w.id}
              type="button"
              aria-pressed={w.id === wardId}
              onClick={() => setWardId(w.id)}
              className={`min-h-[44px] px-4 ${
                w.id === wardId ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
              }`}
            >
              {w.code}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-m border border-line overflow-hidden">
          {(
            [
              ['DINNER', 'Dinner 5:30'],
              ['MORNING_MEAL', 'Breakfast 6:30'],
              ['LUNCH', 'Lunch 11:30'],
            ] as const
          ).map(([slot, label]) => (
            <button
              key={slot}
              type="button"
              aria-pressed={mealSlot === slot}
              onClick={() => setMealSlot(slot)}
              className={`min-h-[44px] px-4 ${
                mealSlot === slot ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'READY_MADE' && (
        <p className="mb-3">
          <span className="inline-block text-[13px] font-bold px-3 py-1 rounded-full bg-turmeric-soft text-[#7A5600] dark:text-turmeric">
            Ready-made packets
          </span>
        </p>
      )}

      {latest && (
        <div
          className={`flex items-center gap-4 rounded-l p-4 mb-5 ${
            latest.allAsOrdered ? 'bg-ok-soft' : 'bg-turmeric-soft'
          }`}
        >
          <div className="text-[36px] font-bold leading-none">{latest.allAsOrdered ? '✓' : '!'}</div>
          <p className="m-0 text-[16px]">
            <strong>
              Checked by {latest.checkedBy.fullName} at{' '}
              {new Date(latest.receivedAt).toLocaleTimeString('en-LK', { hour: 'numeric', minute: '2-digit' })}
              {latest.late ? ' (Late)' : ''}.
            </strong>
            <br />
            {latest.allAsOrdered
              ? 'All received as ordered.'
              : `Difference reported (${latest.reason === 'OTHER' ? `Other: ${latest.reasonOtherText}` : latest.reason}). Kitchen and diet clerk alerted.`}
          </p>
        </div>
      )}

      <div className="overflow-x-auto border border-line rounded-l bg-surface">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-sunken text-muted text-[14px]">
              <th className="py-2.5 px-4 text-left">Should arrive</th>
              <th className="py-2.5 px-4 text-right">Expected</th>
              <th className="py-2.5 px-4 text-right">Received</th>
              <th className="py-2.5 px-4 text-left">Wrong kind</th>
            </tr>
          </thead>
          <tbody>
            {expected.map((e) => {
              const raw = receivedMap[e.lineKey] ?? '';
              const wk = Boolean(wrongKindMap[e.lineKey]);
              const isDiff = wk || (raw !== '' && parseInt(raw, 10) !== e.expectedQty);
              const isOk = !wk && raw !== '' && parseInt(raw, 10) === e.expectedQty;
              return (
                <tr
                  key={e.lineKey}
                  className={`border-t border-line ${isDiff ? 'bg-alert-soft' : isOk ? 'bg-ok-soft' : ''}`}
                >
                  <td className="py-2.5 px-4">{e.lineKey}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums font-bold">{e.expectedQty}</td>
                  <td className="py-2.5 px-4 text-right">
                    <input
                      type="number"
                      min="0"
                      value={raw}
                      onChange={(ev) => setReceivedMap((prev) => ({ ...prev, [e.lineKey]: ev.target.value }))}
                      aria-label={`Received ${e.lineKey}`}
                      className="w-24 min-h-[40px] px-2.5 rounded-s border border-line bg-surface text-right tabular-nums"
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="checkbox"
                      checked={wk}
                      onChange={(ev) => setWrongKindMap((prev) => ({ ...prev, [e.lineKey]: ev.target.checked }))}
                      aria-label={`Wrong kind ${e.lineKey}`}
                      className="w-6 h-6 accent-alert"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {missingDietCount > 0 && (
        <p className="text-[14px] text-muted mt-2">
          {missingDietCount} patient{missingDietCount > 1 ? 's had' : ' had'} no diet entered by cut-off, so no meal was ordered.
        </p>
      )}

      <div className="max-w-[620px] space-y-4 mt-5">
        <ChoiceWithOther
          id="mc-reason"
          label="If something was wrong, what was it?"
          value={reason}
          otherText={otherText}
          onChange={setReason}
          onOtherChange={setOtherText}
          showError={showErr}
          placeholder="e.g. No spoons sent"
          options={[
            { value: 'FEWER_MEALS', label: 'Fewer meals than expected' },
            { value: 'WRONG_KIND', label: 'Wrong kind of meal' },
            { value: 'ARRIVED_LATE', label: 'Arrived late' },
            { value: 'SPOILED_OR_COLD', label: 'Food spoiled or cold' },
          ]}
        />

        <div className="flex flex-col gap-1.5">
          <label htmlFor="mc-note" className="font-bold text-[15px]">
            Note <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="mc-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. one diabetic meal replaced with normal rice & curry"
            className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => submitCheck(true)}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
          >
            All received as ordered
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => submitCheck(false)}
            className="min-h-[44px] px-5 rounded-m border border-line bg-surface hover:bg-sunken font-bold disabled:opacity-50"
          >
            Report difference
          </button>
        </div>
        <p className="text-[14px] text-muted">
          The time is saved automatically. Meals received more than 30 minutes after meal time are marked late.
        </p>
      </div>
    </div>
  );
}
