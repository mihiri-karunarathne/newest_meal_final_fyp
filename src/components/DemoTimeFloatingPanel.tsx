'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, ChevronDown, ChevronUp, Mail, Lock } from 'lucide-react';
import { useApp } from './AppShell';

interface DemoTimePayload {
  dietDate: string;
  nowHHmm: string;
  windowFrozen: boolean;
  reminderCountToday: number;
  source: 'DEMO' | 'ADMIN';
  demoEnabled: boolean;
  admin: {
    cutoffA: string;
    deliveryA: string;
    reminderA: string;
    reminderMinutes: number;
  };
  demo: {
    cutoffA: string;
    reminderA: string;
    deliveryA: string;
  };
  effective: {
    source: 'DEMO' | 'ADMIN';
    cutoffA: string;
    deliveryA: string;
    reminderA: string;
  };
}

export function DemoTimeFloatingPanel() {
  const { toast } = useApp();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<DemoTimePayload | null>(null);
  const [cutoffA, setCutoffA] = useState('12:00');
  const [reminderA, setReminderA] = useState('11:45');
  const [busy, setBusy] = useState(false);
  const [liveClock, setLiveClock] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/demo-time', { cache: 'no-store' });
      if (!res.ok) return;
      const d = (await res.json()) as DemoTimePayload;
      setState(d);
      setCutoffA(d.demo.cutoffA);
      setReminderA(d.demo.reminderA);
    } catch {
      // Ignore transient network errors for optional floating demo helper
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live Colombo clock display
  useEffect(() => {
    const updateClock = () => {
      const t = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Colombo',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date());
      setLiveClock(t);
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-tick every 20 s when Demo time slot is active so scheduled reminder/close times actually fire live
  useEffect(() => {
    if (!state?.demoEnabled) return;
    const id = window.setInterval(async () => {
      try {
        const res = await fetch('/api/v1/demo-time', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'tick' }),
        });
        if (!res.ok) return;
        const d = await res.json();
        if (d.remindersFired > 0) {
          toast(`Demo timer fired: sent ${d.remindersFired} ward reminder email(s).`);
          load();
        }
        if (d.freezeFired) {
          toast(`Demo cut-off reached: order ${d.frozenOrderDocNo || ''} calculated.`);
          load();
          router.refresh();
        }
      } catch {
        // ignore
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [state?.demoEnabled, toast, load, router]);

  const switchSource = async (source: 'ADMIN' | 'DEMO') => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/demo-time', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'select_source', source }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Could not switch time slot', 'error');
        return;
      }
      await load();
      toast(
        source === 'DEMO'
          ? 'Using Demo time slot (Admin time arrangement paused to avoid conflict).'
          : 'Switched back to Hospital Administrator time slot.',
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const saveDemoTimes = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/v1/demo-time', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_demo_times',
          cutoffA,
          reminderA,
          enableDemo: true,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Could not save demo times', 'error');
        return;
      }
      await load();
      toast(`Demo times applied: reminders ${reminderA}, closes ${cutoffA}.`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const triggerAction = async (action: 'trigger_reminders' | 'trigger_freeze') => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/demo-time', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Action failed', 'error');
        return;
      }
      if (action === 'trigger_reminders') {
        toast(`Sent ${d.sentCount ?? 0} ward MO reminder email(s).`);
      } else {
        toast(
          d.alreadyFrozen
            ? 'Today’s window is already frozen.'
            : `Order window frozen (${d.orderDocNo || 'calculated'}).`,
        );
      }
      await load();
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;

  const isDemo = state.source === 'DEMO';

  return (
    <div className="fixed bottom-4 right-4 z-40 max-w-[calc(100vw-2rem)]">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open demo order time panel"
          className={`flex items-center gap-2 min-h-[42px] px-3.5 rounded-full shadow-lg border font-bold text-[13px] transition-colors ${
            isDemo
              ? 'bg-turmeric-soft border-turmeric text-[#7A5600] dark:text-turmeric'
              : 'bg-surface border-line text-text hover:bg-sunken'
          }`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span>{isDemo ? `Demo time · ${state.effective.cutoffA}` : `Admin time · ${state.effective.cutoffA}`}</span>
          <ChevronUp className="w-4 h-4 shrink-0 opacity-75" />
        </button>
      ) : (
        <div
          role="region"
          aria-label="Demo time adjuster"
          className="w-[330px] bg-surface border border-line rounded-l shadow-2xl overflow-hidden text-[14px]"
        >
          <header className="px-4 py-3 bg-sunken border-b border-line flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-primary shrink-0" />
              <strong className="text-[14px]">Order &amp; Reminder Time</strong>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-mono text-muted tabular-nums">{liveClock}</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Minimise time panel"
                className="p-1 rounded-s hover:bg-surface"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </header>

          <div className="p-4 space-y-3.5">
            <div>
              <p className="text-[12px] text-muted m-0 mb-1.5 font-bold">
                Choose which time slot to use:
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={!isDemo}
                  onClick={() => switchSource('ADMIN')}
                  className={`min-h-[38px] px-2.5 rounded-s border text-[13px] font-bold ${
                    !isDemo
                      ? 'bg-primary text-primary-ink border-primary'
                      : 'bg-surface border-line text-text hover:bg-sunken'
                  }`}
                >
                  Admin time slot
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={isDemo}
                  onClick={() => switchSource('DEMO')}
                  className={`min-h-[38px] px-2.5 rounded-s border text-[13px] font-bold ${
                    isDemo
                      ? 'bg-primary text-primary-ink border-primary'
                      : 'bg-surface border-line text-text hover:bg-sunken'
                  }`}
                >
                  Demo time slot
                </button>
              </div>
            </div>

            {!isDemo ? (
              <div className="p-3 rounded-m bg-sunken/70 border border-line text-[13px] space-y-1">
                <div className="font-bold text-text">Using Hospital Administrator times</div>
                <div className="text-muted">
                  Reminder email: <strong className="text-text tabular-nums">{state.admin.reminderA}</strong>
                </div>
                <div className="text-muted">
                  Order closes: <strong className="text-text tabular-nums">{state.admin.cutoffA}</strong> · Delivery:{' '}
                  <strong className="text-text tabular-nums">{state.admin.deliveryA}</strong>
                </div>
                <p className="text-[12px] text-muted m-0 pt-1">
                  Switch to <strong>Demo time slot</strong> above to test custom closing and reminder times without changing Admin settings.
                </p>
              </div>
            ) : (
              <form onSubmit={saveDemoTimes} className="space-y-3">
                <div className="p-2.5 rounded-s bg-turmeric-soft text-[#7A5600] dark:text-turmeric text-[12px]">
                  Demo slot active — Admin time changes are locked while this is on (Admin saved: {state.admin.reminderA} / {state.admin.cutoffA}).
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="demo-rem-time" className="text-[12px] font-bold">
                      Reminder email time
                    </label>
                    <input
                      id="demo-rem-time"
                      type="time"
                      required
                      value={reminderA}
                      onChange={(e) => setReminderA(e.target.value)}
                      className="min-h-[38px] px-2.5 rounded-s border border-line bg-surface tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="demo-cut-time" className="text-[12px] font-bold">
                      Order closing time
                    </label>
                    <input
                      id="demo-cut-time"
                      type="time"
                      required
                      value={cutoffA}
                      onChange={(e) => setCutoffA(e.target.value)}
                      className="min-h-[38px] px-2.5 rounded-s border border-line bg-surface tabular-nums"
                    />
                  </div>
                </div>

                <div className="text-[12px] text-muted">
                  Adjusted delivery time: <strong className="text-text tabular-nums">{state.demo.deliveryA}</strong>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[38px] rounded-m bg-primary text-primary-ink font-bold text-[13px] disabled:opacity-50"
                >
                  {busy ? 'Applying…' : 'Apply demo times'}
                </button>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-line">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => triggerAction('trigger_reminders')}
                    className="min-h-[34px] px-2 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[12px] inline-flex items-center justify-center gap-1"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Send reminders
                  </button>
                  <button
                    type="button"
                    disabled={busy || state.windowFrozen}
                    onClick={() => triggerAction('trigger_freeze')}
                    className="min-h-[34px] px-2 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[12px] inline-flex items-center justify-center gap-1 disabled:opacity-45"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {state.windowFrozen ? 'Frozen today' : 'Close & freeze'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
