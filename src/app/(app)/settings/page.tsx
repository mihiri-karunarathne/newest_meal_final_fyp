'use client';

import React, { useEffect, useState } from 'react';
import { useApp } from '@/components/AppShell';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const VARIANTS = [
  { code: 'V', label: 'Vegetable' },
  { code: 'E', label: 'Egg' },
  { code: 'F', label: 'Fish' },
  { code: 'MCF', label: 'Meat / canned fish' },
  { code: 'DF', label: 'Dried fish' },
];

interface NoAgreementPreview {
  enabled: boolean;
  evalDate: string;
  uncoveredGroups: Array<{ groupNo: string; groupName: string; itemCount: number }>;
  uncoveredItems: Array<{ foodItemId: string; serial: string; name: string; groupNo: string; groupName: string }>;
}

export default function SettingsPage() {
  const { user, toast } = useApp();
  const isAdmin = user.roles.includes('ADMIN');
  const [orderMode, setOrderMode] = useState<'TWO_ORDERS' | 'ONE_ORDER'>('TWO_ORDERS');
  const [cutoffA, setCutoffA] = useState('12:00');
  const [deliveryA, setDeliveryA] = useState('14:00');
  const [cutoffB, setCutoffB] = useState('07:00');
  const [deliveryB, setDeliveryB] = useState('08:00');
  const [reminderMins, setReminderMins] = useState('15');
  const [lateMins, setLateMins] = useState('30');
  const [patProg, setPatProg] = useState<string[]>(['V', 'E', 'F', 'DF', 'MCF', 'F', 'E']);
  const [empProg, setEmpProg] = useState<string[]>(['V', 'E', 'V', 'F', 'V', 'MCF', 'DF']);
  const [saving, setSaving] = useState(false);
  const [noAgreementPreview, setNoAgreementPreview] = useState<NoAgreementPreview | null>(null);
  const [showConfirmTurnOn, setShowConfirmTurnOn] = useState(false);
  const [togglingSwitch, setTogglingSwitch] = useState(false);
  const [demoOverride, setDemoOverride] = useState<{
    demoEnabled: boolean;
    demo: { cutoffA: string; reminderA: string; deliveryA: string };
  } | null>(null);

  useEffect(() => {
    fetch('/api/v1/admin', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d.settings) {
          if (d.settings.order_mode) setOrderMode(String(d.settings.order_mode) as 'TWO_ORDERS' | 'ONE_ORDER');
          if (d.settings.window_A_cutoff) setCutoffA(String(d.settings.window_A_cutoff));
          if (d.settings.window_A_delivery) setDeliveryA(String(d.settings.window_A_delivery));
          if (d.settings.window_B_cutoff) setCutoffB(String(d.settings.window_B_cutoff));
          if (d.settings.window_B_delivery) setDeliveryB(String(d.settings.window_B_delivery));
          if (d.settings.diet_reminder_minutes) setReminderMins(String(d.settings.diet_reminder_minutes));
          if (d.settings.meal_late_after_minutes) setLateMins(String(d.settings.meal_late_after_minutes));
        }
        if (d.noAgreementPreview) {
          setNoAgreementPreview(d.noAgreementPreview);
        }
        if (d.effectiveSchedule) {
          setDemoOverride({
            demoEnabled: Boolean(d.effectiveSchedule.demoEnabled),
            demo: d.effectiveSchedule.demo,
          });
        }
        if (d.weeklyProgramme?.length) {
          const p = [...patProg];
          const e = [...empProg];
          for (const row of d.weeklyProgramme) {
            if (row.audience === 'PATIENT') p[row.weekday] = row.variant;
            if (row.audience === 'EMPLOYEE') e[row.weekday] = row.variant;
          }
          setPatProg(p);
          setEmpProg(e);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleNoAgreement = async (enabled: boolean) => {
    setTogglingSwitch(true);
    try {
      const res = await fetch('/api/v1/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle_no_agreement_block', enabled }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Could not update supplier agreement safety switch', 'error');
        return;
      }
      if (d.noAgreementPreview) setNoAgreementPreview(d.noAgreementPreview);
      setShowConfirmTurnOn(false);
      toast(
        enabled
          ? 'Blocking extras without a supplier agreement is now ON.'
          : 'Blocking extras without a supplier agreement is now OFF.',
      );
    } finally {
      setTogglingSwitch(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/v1/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_settings',
          orderMode,
          cutoffA,
          deliveryA,
          cutoffB,
          deliveryB,
          dietReminderMinutes: parseInt(reminderMins, 10) || 15,
          mealLateAfterMinutes: parseInt(lateMins, 10) || 30,
          patientProgramme: patProg,
          employeeProgramme: empProg,
        }),
      });
      if (res.ok) {
        toast('Saved. Changes apply from the next diet day.');
      } else {
        const d = await res.json();
        toast(d.error?.message || 'Could not save settings', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Times and orders</h1>
      <p className="text-muted mb-5">Changes apply from the next diet day.</p>

      {demoOverride?.demoEnabled && (
        <div
          role="status"
          className="mb-5 max-w-[780px] p-4 rounded-l border border-turmeric bg-turmeric-soft flex flex-wrap items-center justify-between gap-3"
        >
          <div className="text-[14px] text-[#7A5600] dark:text-turmeric">
            <strong className="block">Demo time slot is currently active</strong>
            Order closing ({demoOverride.demo.cutoffA}) and reminder email ({demoOverride.demo.reminderA}) are controlled by the floating Demo time panel. Admin time changes are locked to avoid conflict.
          </div>
          <button
            type="button"
            onClick={async () => {
              const r = await fetch('/api/v1/demo-time', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'select_source', source: 'ADMIN' }),
              });
              if (r.ok) {
                setDemoOverride((prev) => (prev ? { ...prev, demoEnabled: false } : null));
                toast('Switched back to Hospital Administrator time slot.');
              }
            }}
            className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[14px]"
          >
            Use Admin time slot
          </button>
        </div>
      )}

      <div className="bg-surface border border-line rounded-l p-6 max-w-[780px] space-y-6">
        <div>
          <p className="font-bold mt-0 mb-2">Orders per diet day</p>
          <div className="inline-flex rounded-m border border-line overflow-hidden">
            <button
              type="button"
              aria-pressed={orderMode === 'TWO_ORDERS'}
              onClick={() => setOrderMode('TWO_ORDERS')}
              className={`min-h-[44px] px-4 ${
                orderMode === 'TWO_ORDERS' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
              }`}
            >
              Two (12:00 + 7:00 lunch count)
            </button>
            <button
              type="button"
              aria-pressed={orderMode === 'ONE_ORDER'}
              onClick={() => setOrderMode('ONE_ORDER')}
              className={`min-h-[44px] px-4 ${
                orderMode === 'ONE_ORDER' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
              }`}
            >
              One (12:00)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="s-rem" className="font-bold text-[15px]">
              Email doctors before closing (minutes)
            </label>
            <input
              id="s-rem"
              type="number"
              min="5"
              max="60"
              value={reminderMins}
              onChange={(e) => setReminderMins(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="s-late" className="font-bold text-[15px]">
              Meal counted late after (minutes)
            </label>
            <input
              id="s-late"
              type="number"
              min="5"
              max="120"
              value={lateMins}
              onChange={(e) => setLateMins(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="s-ca" className="font-bold text-[15px]">
              Main order closes
            </label>
            <input
              id="s-ca"
              type="time"
              value={cutoffA}
              onChange={(e) => setCutoffA(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="s-da" className="font-bold text-[15px]">
              Delivery
            </label>
            <input
              id="s-da"
              type="time"
              value={deliveryA}
              onChange={(e) => setDeliveryA(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="s-cb" className="font-bold text-[15px]">
              Lunch count closes
            </label>
            <input
              id="s-cb"
              type="time"
              value={cutoffB}
              onChange={(e) => setCutoffB(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="s-db" className="font-bold text-[15px]">
              Lunch delivery
            </label>
            <input
              id="s-db"
              type="time"
              value={deliveryB}
              onChange={(e) => setDeliveryB(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
        </div>

        <div>
          <h2 className="text-[20px] font-bold mb-3">Weekly diet programme</h2>
          <div className="overflow-x-auto border border-line rounded-l">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-sunken text-muted text-[14px]">
                  <th className="py-2.5 px-4 text-left">Day</th>
                  <th className="py-2.5 px-4 text-left">Patients</th>
                  <th className="py-2.5 px-4 text-left">Minor employees</th>
                </tr>
              </thead>
              <tbody>
                {DAYS.map((day, idx) => (
                  <tr key={day} className="border-t border-line">
                    <td className="py-2 px-4 font-bold">{day}</td>
                    <td className="py-2 px-4">
                      <select
                        value={patProg[idx]}
                        onChange={(e) => {
                          const next = [...patProg];
                          next[idx] = e.target.value;
                          setPatProg(next);
                        }}
                        className="min-h-[38px] px-2.5 rounded-s border border-line bg-surface"
                      >
                        {VARIANTS.map((v) => (
                          <option key={v.code} value={v.code}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-4">
                      <select
                        value={empProg[idx]}
                        onChange={(e) => {
                          const next = [...empProg];
                          next[idx] = e.target.value;
                          setEmpProg(next);
                        }}
                        className="min-h-[38px] px-2.5 rounded-s border border-line bg-surface"
                      >
                        {VARIANTS.map((v) => (
                          <option key={v.code} value={v.code}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[14px] text-muted mt-2 mb-0">
            Patients: 1 vegetable day, 4 protein days, 2 days chosen by lowest price (Circular para 5.1.2). Employees: 3 vegetable days (para 6.2).
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>

      {isAdmin && noAgreementPreview && (
        <div className="bg-surface border border-line rounded-l p-6 max-w-[780px] mt-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 flex-1">
              <div className="flex items-center gap-2.5">
                <h2 className="text-[20px] font-bold m-0">Block extras with no supplier agreement</h2>
                <span
                  className={`text-[12px] font-bold px-2.5 py-0.5 rounded-full ${
                    noAgreementPreview.enabled ? 'bg-ok-soft text-ok' : 'bg-sunken text-muted'
                  }`}
                >
                  {noAgreementPreview.enabled ? 'ON' : 'OFF'}
                </span>
              </div>
              <p className="text-[14px] text-muted m-0">
                When OFF, DietDesk behaves as before v3 and does not block items for missing supplier agreements. When ON,
                Schedule 1 items without an active supplier agreement are blocked for Medical Officers until an agreement
                covers them. Every change is recorded in the Audit log.
              </p>
            </div>
            {noAgreementPreview.enabled ? (
              <button
                type="button"
                disabled={togglingSwitch}
                onClick={() => handleToggleNoAgreement(false)}
                className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold disabled:opacity-50"
              >
                Turn off
              </button>
            ) : (
              <button
                type="button"
                disabled={togglingSwitch}
                onClick={() => setShowConfirmTurnOn(true)}
                className="min-h-[44px] px-4 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
              >
                Turn on
              </button>
            )}
          </div>

          {showConfirmTurnOn && (
            <div role="dialog" aria-modal="true" className="p-4 rounded-m bg-turmeric-soft border border-turmeric space-y-3">
              <strong className="block text-[15px]">
                Confirm turning on &ldquo;Block extras with no supplier agreement&rdquo;
              </strong>
              {noAgreementPreview.uncoveredItems.length === 0 ? (
                <p className="text-[14px] m-0">
                  All Schedule 1 food groups currently have an active supplier agreement (0 items will be blocked today).
                </p>
              ) : (
                <>
                  <p className="text-[14px] m-0">
                    Turning this on will immediately block{' '}
                    <strong>{noAgreementPreview.uncoveredItems.length} Schedule 1 item(s)</strong> across{' '}
                    <strong>{noAgreementPreview.uncoveredGroups.length} food group(s)</strong> that do not have an active
                    supplier agreement today:
                  </p>
                  <ul className="m-0 pl-5 text-[14px] space-y-1 max-h-48 overflow-y-auto">
                    {noAgreementPreview.uncoveredGroups.map((g) => (
                      <li key={g.groupNo}>
                        <strong>
                          Group {g.groupNo} — {g.groupName}
                        </strong>{' '}
                        ({g.itemCount} item{g.itemCount === 1 ? '' : 's'})
                      </li>
                    ))}
                  </ul>
                  <details className="text-[13px]">
                    <summary className="cursor-pointer font-bold">
                      View affected items ({noAgreementPreview.uncoveredItems.length})
                    </summary>
                    <ul className="mt-1.5 pl-5 space-y-0.5 max-h-40 overflow-y-auto">
                      {noAgreementPreview.uncoveredItems.map((it) => (
                        <li key={it.foodItemId}>
                          {it.serial} — {it.name} (Group {it.groupNo})
                        </li>
                      ))}
                    </ul>
                  </details>
                </>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={togglingSwitch}
                  onClick={() => handleToggleNoAgreement(true)}
                  className="min-h-[42px] px-4 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
                >
                  Confirm and turn on
                </button>
                <button
                  type="button"
                  disabled={togglingSwitch}
                  onClick={() => setShowConfirmTurnOn(false)}
                  className="min-h-[42px] px-4 rounded-m border border-line bg-surface font-bold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
