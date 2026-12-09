'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Check, XCircle, RotateCcw, CalendarDays } from 'lucide-react';
import { useApp } from '@/components/AppShell';

type MealSlotKey = 'EVENING_TEA' | 'DINNER' | 'MORNING_TEA' | 'LUNCH' | 'DAY_SPLIT';
type DistStatus = 'PENDING' | 'DISTRIBUTED' | 'NOT_DISTRIBUTED';

interface WardExtraItem {
  itemName: string;
  totalQty: number;
  unit: string;
  qtyDisplay: string;
  patientCount: number;
}

interface WardExtraRow extends WardExtraItem {
  wardId: string;
  wardCode: string;
  wardName: string;
}

interface DispatchRow {
  wardId: string;
  wardCode: string;
  wardName: string;
  mealSlot: MealSlotKey;
  mealLabel: string;
  full: number;
  half: number;
  special: number;
  totalPortions: number;
  packetCount: number;
  expectedSummary: string;
  extras?: WardExtraItem[];
  status: DistStatus;
  note: string | null;
  markedByName: string | null;
  markedAt: string | null;
}

interface HistoryDateSummary {
  dietDate: string;
  totalMarks: number;
  distributedCount: number;
  notDistributedCount: number;
}

const MEAL_TABS: Array<{ key: MealSlotKey | 'ALL'; label: string }> = [
  { key: 'ALL', label: 'All meals & extras' },
  { key: 'DAY_SPLIT', label: 'Extra items (Health 32)' },
  { key: 'EVENING_TEA', label: 'Evening tea (2:30 PM)' },
  { key: 'DINNER', label: 'Dinner (5:30 PM)' },
  { key: 'MORNING_TEA', label: 'Morning tea (6:30 AM)' },
  { key: 'LUNCH', label: 'Lunch (11:30 AM)' },
];

function fmtDateDisplay(ymd: string) {
  if (!ymd || !ymd.includes('-')) return ymd;
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function fmtColomboTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export default function KitchenDispatchPage() {
  const { toast } = useApp();
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [today, setToday] = useState<string>('');
  const [dataSource, setDataSource] = useState<'SNAPSHOT' | 'LIVE' | 'SAVED_ONLY'>('LIVE');
  const [canMark, setCanMark] = useState(false);
  const [rows, setRows] = useState<DispatchRow[]>([]);
  const [wardExtras, setWardExtras] = useState<WardExtraRow[]>([]);
  const [historyDates, setHistoryDates] = useState<HistoryDateSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // Filters
  const [mealTab, setMealTab] = useState<MealSlotKey | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DistStatus>('ALL');
  const [wardSearch, setWardSearch] = useState('');
  const [onlyWithMeals, setOnlyWithMeals] = useState(true);

  // Inline note/reason editor for "Not distributed"
  const [noteEditingKey, setNoteEditingKey] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const load = useCallback(async (dateOverride?: string) => {
    setLoading(true);
    try {
      const d = dateOverride ?? selectedDate;
      const qs = d ? `?date=${encodeURIComponent(d)}` : '';
      const res = await fetch(`/api/v1/kitchen-dispatch${qs}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setSelectedDate(data.dietDate || '');
        setToday(data.today || '');
        setDataSource(data.dataSource || 'LIVE');
        setCanMark(Boolean(data.canMark));
        setRows(data.rows || []);
        setWardExtras(data.wardExtras || []);
        setHistoryDates(data.historyDates || []);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDateChange = (nextDate: string) => {
    setSelectedDate(nextDate);
    setNoteEditingKey(null);
    load(nextDate);
  };

  const activeRows = useMemo(() => {
    return rows.filter((r) => {
      if (onlyWithMeals && r.totalPortions === 0 && r.status === 'PENDING') return false;
      if (mealTab !== 'ALL' && r.mealSlot !== mealTab) return false;
      return true;
    });
  }, [rows, onlyWithMeals, mealTab]);

  const visibleRows = useMemo(() => {
    const q = wardSearch.trim().toLowerCase();
    return activeRows.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (q) {
        const hay = `${r.wardCode} ${r.wardName} ${r.mealLabel} ${r.expectedSummary} ${r.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeRows, statusFilter, wardSearch]);

  const counts = useMemo(() => {
    let distributed = 0;
    let notDistributed = 0;
    let pending = 0;
    for (const r of activeRows) {
      if (r.status === 'DISTRIBUTED') distributed++;
      else if (r.status === 'NOT_DISTRIBUTED') notDistributed++;
      else pending++;
    }
    return { total: activeRows.length, distributed, notDistributed, pending };
  }, [activeRows]);

  const saveMarks = async (
    marks: Array<{
      wardId: string;
      mealSlot: MealSlotKey;
      status: DistStatus;
      expectedSummary: string;
      totalPortions: number;
      note?: string | null;
    }>,
    keyLabel: string,
    successMsg: string,
  ) => {
    if (!selectedDate || marks.length === 0) return;
    setSavingKey(keyLabel);
    try {
      const res = await fetch('/api/v1/kitchen-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dietDate: selectedDate, marks }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not save distribution record', 'error');
        return;
      }
      toast(successMsg);
      setNoteEditingKey(null);
      setNoteDraft('');
      await load(selectedDate);
    } finally {
      setSavingKey(null);
    }
  };

  const handleMarkSingle = (row: DispatchRow, nextStatus: DistStatus, note?: string | null) => {
    const rowKey = `${row.wardId}:${row.mealSlot}`;
    if (nextStatus === 'NOT_DISTRIBUTED' && note === undefined) {
      setNoteEditingKey(rowKey);
      setNoteDraft(row.note || '');
      return;
    }
    saveMarks(
      [
        {
          wardId: row.wardId,
          mealSlot: row.mealSlot,
          status: nextStatus,
          expectedSummary: row.expectedSummary,
          totalPortions: row.totalPortions,
          note: note ?? null,
        },
      ],
      rowKey,
      nextStatus === 'DISTRIBUTED'
        ? `${row.wardName} — ${row.mealLabel} marked as Distributed`
        : nextStatus === 'NOT_DISTRIBUTED'
          ? `${row.wardName} — ${row.mealLabel} marked as Not distributed`
          : `${row.wardName} — ${row.mealLabel} reset to Pending`,
    );
  };

  const handleMarkAllPendingDistributed = () => {
    const pendingRows = visibleRows.filter((r) => r.status === 'PENDING' && r.totalPortions > 0);
    if (pendingRows.length === 0) return;
    saveMarks(
      pendingRows.map((r) => ({
        wardId: r.wardId,
        mealSlot: r.mealSlot,
        status: 'DISTRIBUTED',
        expectedSummary: r.expectedSummary,
        totalPortions: r.totalPortions,
        note: null,
      })),
      'BULK',
      `Marked ${pendingRows.length} ward meal delivery(s) as Distributed`,
    );
  };

  const pendingVisibleCount = visibleRows.filter((r) => r.status === 'PENDING' && r.totalPortions > 0).length;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1">
        <h1 className="text-[28px] font-bold m-0">Kitchen distribution log</h1>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="dispatch-date" className="text-[13px] font-bold text-muted inline-flex items-center gap-1">
            <CalendarDays className="w-4 h-4" />
            Date:
          </label>
          <input
            id="dispatch-date"
            type="date"
            value={selectedDate}
            onChange={(e) => handleDateChange(e.target.value)}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px] font-bold"
          />
          {today && selectedDate !== today && (
            <button
              type="button"
              onClick={() => handleDateChange(today)}
              className="min-h-[40px] px-3.5 rounded-m border border-primary text-primary hover:bg-primary-soft font-bold text-[13px]"
            >
              Back to today
            </button>
          )}
        </div>
      </div>

      <p className="text-muted mb-5">
        {canMark
          ? `See every meal and extra scheduled for each ward on ${fmtDateDisplay(selectedDate)}, and mark whether it has been distributed. All records are saved permanently so you can view any past day.`
          : `Read-only kitchen meal distribution record for ${fmtDateDisplay(selectedDate)}.`}
      </p>

      {/* Past recorded dates bar */}
      {historyDates.length > 0 && (
        <div className="bg-surface border border-line rounded-l p-3.5 mb-5">
          <div className="text-[12px] font-bold text-muted mb-2">Past recorded distribution dates (click a date to view)</div>
          <div className="flex flex-wrap gap-2">
            {historyDates.slice(0, 14).map((h) => {
              const isSelected = h.dietDate === selectedDate;
              return (
                <button
                  key={h.dietDate}
                  type="button"
                  onClick={() => handleDateChange(h.dietDate)}
                  className={`min-h-[34px] px-3 rounded-full border text-[13px] font-bold transition-colors ${
                    isSelected
                      ? 'bg-primary text-primary-ink border-primary'
                      : 'bg-bg border-line hover:bg-sunken text-text'
                  }`}
                >
                  {fmtDateDisplay(h.dietDate)}{' '}
                  <span className={isSelected ? 'opacity-90 font-normal' : 'text-muted font-normal'}>
                    ({h.distributedCount}✓{h.notDistributedCount > 0 ? ` · ${h.notDistributedCount}✕` : ''})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Summary KPI tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <div className="bg-surface border border-line rounded-l p-4">
          <span className="block text-[13px] text-muted">Scheduled deliveries</span>
          <strong className="text-[28px] tabular-nums">{counts.total}</strong>
        </div>
        <div className="bg-ok-soft border border-ok/30 rounded-l p-4">
          <span className="block text-[13px] text-ok font-bold">Distributed</span>
          <strong className="text-[28px] text-ok tabular-nums">{counts.distributed}</strong>
        </div>
        <div className="bg-alert-soft border border-alert/30 rounded-l p-4">
          <span className="block text-[13px] text-alert font-bold">Not distributed</span>
          <strong className="text-[28px] text-alert tabular-nums">{counts.notDistributed}</strong>
        </div>
        <div className="bg-turmeric-soft border border-turmeric/30 rounded-l p-4">
          <span className="block text-[13px] text-muted font-bold">Pending</span>
          <strong className="text-[28px] tabular-nums">{counts.pending}</strong>
        </div>
      </div>

      {/* Extra items by ward (Health 32) quick breakdown */}
      {wardExtras.length > 0 && (
        <div className="bg-surface border border-line rounded-l p-4 mb-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
            <h2 className="text-[17px] font-bold m-0">
              Extra items requested by ward (Health 32) — {fmtDateDisplay(selectedDate)}
            </h2>
            <span className="text-[13px] text-muted">
              {wardExtras.length} ward extra line{wardExtras.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="overflow-x-auto border border-line rounded-m">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr className="bg-sunken text-muted text-[13px] text-left">
                  <th className="py-2 px-3">Ward</th>
                  <th className="py-2 px-3">Extra item name</th>
                  <th className="py-2 px-3 text-right">Quantity to send</th>
                  <th className="py-2 px-3 text-right">Patients</th>
                </tr>
              </thead>
              <tbody>
                {wardExtras.map((ex, i) => (
                  <tr key={`${ex.wardId}-${ex.itemName}-${i}`} className="border-t border-line">
                    <td className="py-2 px-3 font-bold">
                      {ex.wardName} <span className="text-[12px] font-normal text-muted">({ex.wardCode})</span>
                    </td>
                    <td className="py-2 px-3 font-medium">{ex.itemName}</td>
                    <td className="py-2 px-3 text-right font-bold text-primary tabular-nums">{ex.qtyDisplay}</td>
                    <td className="py-2 px-3 text-right text-muted tabular-nums">{ex.patientCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Meal slot tabs */}
      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Meal slot">
        {MEAL_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={mealTab === t.key}
            onClick={() => setMealTab(t.key)}
            className={`min-h-[40px] px-3.5 rounded-m border text-[14px] font-bold transition-colors ${
              mealTab === t.key
                ? 'bg-primary text-primary-ink border-primary'
                : 'bg-surface border-line hover:bg-sunken'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filter bar + bulk mark button */}
      <div className="flex flex-wrap items-end gap-3 bg-surface border border-line rounded-l p-3.5 mb-4">
        <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
          <label htmlFor="disp-search" className="text-[12px] font-bold text-muted">
            Search ward or item
          </label>
          <input
            id="disp-search"
            type="search"
            value={wardSearch}
            onChange={(e) => setWardSearch(e.target.value)}
            placeholder="Ward name, code, meal, note…"
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="disp-status" className="text-[12px] font-bold text-muted">
            Status
          </label>
          <select
            id="disp-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | DistStatus)}
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            <option value="ALL">All statuses</option>
            <option value="PENDING">Pending ({counts.pending})</option>
            <option value="DISTRIBUTED">Distributed ({counts.distributed})</option>
            <option value="NOT_DISTRIBUTED">Not distributed ({counts.notDistributed})</option>
          </select>
        </div>
        <label className="inline-flex items-center gap-2 min-h-[38px] text-[14px] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyWithMeals}
            onChange={(e) => setOnlyWithMeals(e.target.checked)}
            className="w-4 h-4 accent-primary"
          />
          <span>Wards with meals only</span>
        </label>
        {canMark && pendingVisibleCount > 0 && (
          <button
            type="button"
            disabled={savingKey !== null}
            onClick={handleMarkAllPendingDistributed}
            className="min-h-[38px] px-4 rounded-m bg-ok text-white font-bold text-[13px] inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            Mark all pending distributed ({pendingVisibleCount})
          </button>
        )}
      </div>

      {loading ? (
        <div className="h-56 bg-surface border border-line rounded-l animate-pulse" />
      ) : visibleRows.length === 0 ? (
        <div className="bg-surface border border-line rounded-l p-6 text-muted text-[15px]">
          {dataSource === 'SAVED_ONLY'
            ? `No distribution records or frozen diet sheets were recorded on ${fmtDateDisplay(selectedDate)}. Pick a recorded date above or switch back to today.`
            : 'No ward meal deliveries match your current filters.'}
        </div>
      ) : (
        <div className="overflow-x-auto border border-line rounded-l bg-surface">
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr className="bg-sunken text-muted text-[13px] text-left">
                <th className="py-2.5 px-4 whitespace-nowrap">Ward</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Meal</th>
                <th className="py-2.5 px-3">What needs to be delivered</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3">Marked by &amp; notes</th>
                {canMark && <th className="py-2.5 px-4 text-right whitespace-nowrap">Mark delivery</th>}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => {
                const rowKey = `${r.wardId}:${r.mealSlot}`;
                const isBusy = savingKey === rowKey || savingKey === 'BULK';
                const isEditingNote = noteEditingKey === rowKey;
                return (
                  <tr
                    key={rowKey}
                    className={`border-t border-line align-top transition-colors ${
                      r.status === 'DISTRIBUTED'
                        ? 'bg-ok-soft/30'
                        : r.status === 'NOT_DISTRIBUTED'
                          ? 'bg-alert-soft/40'
                          : ''
                    }`}
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <strong className="block">{r.wardName}</strong>
                      <span className="text-[12px] text-muted">{r.wardCode}</span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap font-medium">{r.mealLabel}</td>
                    <td className="py-3 px-3 min-w-[230px]">
                      {r.mealSlot === 'DAY_SPLIT' && r.extras && r.extras.length > 0 ? (
                        <ul className="m-0 pl-4 space-y-0.5 text-[13px]">
                          {r.extras.map((ex, i) => (
                            <li key={i}>
                              <strong>{ex.itemName}</strong> — <span className="text-primary font-bold tabular-nums">{ex.qtyDisplay}</span>{' '}
                              <span className="text-muted">({ex.patientCount} patient{ex.patientCount === 1 ? '' : 's'})</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <>
                          <div className="font-medium tabular-nums">{r.expectedSummary}</div>
                          {r.totalPortions > 0 && (
                            <span className="text-[12px] text-muted tabular-nums">
                              Total portions/packets: {r.totalPortions}
                            </span>
                          )}
                          {r.extras && r.extras.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {r.extras.map((ex, i) => (
                                <span
                                  key={i}
                                  className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-soft text-primary"
                                >
                                  Extra: {ex.itemName} ({ex.qtyDisplay})
                                </span>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {r.status === 'DISTRIBUTED' ? (
                        <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-ok text-white">
                          Distributed
                        </span>
                      ) : r.status === 'NOT_DISTRIBUTED' ? (
                        <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-alert text-white">
                          Not distributed
                        </span>
                      ) : (
                        <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-turmeric-soft text-[#7A5600] dark:text-turmeric">
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[13px] min-w-[200px]">
                      {r.markedByName ? (
                        <div>
                          <strong>{r.markedByName}</strong>
                          <span className="block text-[12px] text-muted tabular-nums">
                            {fmtColomboTime(r.markedAt)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted">Not marked yet</span>
                      )}
                      {r.note && (
                        <div className="mt-1 text-[12px] text-alert font-medium">
                          Note: {r.note}
                        </div>
                      )}
                      {isEditingNote && (
                        <div className="mt-2 p-2.5 rounded-s bg-surface border border-alert space-y-2">
                          <label htmlFor={`note-${rowKey}`} className="block text-[12px] font-bold text-alert">
                            Reason not distributed (optional)
                          </label>
                          <input
                            id={`note-${rowKey}`}
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="e.g. Ward closed, delayed gas, shortage…"
                            maxLength={300}
                            className="w-full min-h-[34px] px-2.5 rounded-s border border-line bg-bg text-[13px]"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleMarkSingle(r, 'NOT_DISTRIBUTED', noteDraft)}
                              className="min-h-[32px] px-3 rounded-s bg-alert text-white font-bold text-[12px]"
                            >
                              Confirm not distributed
                            </button>
                            <button
                              type="button"
                              onClick={() => setNoteEditingKey(null)}
                              className="min-h-[32px] px-2.5 rounded-s border border-line bg-surface text-[12px] font-bold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </td>
                    {canMark && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleMarkSingle(r, 'DISTRIBUTED')}
                            className={`min-h-[36px] px-3 rounded-m border font-bold text-[13px] inline-flex items-center gap-1 transition-colors disabled:opacity-50 ${
                              r.status === 'DISTRIBUTED'
                                ? 'bg-ok text-white border-ok'
                                : 'bg-surface border-line hover:bg-ok-soft hover:border-ok'
                            }`}
                          >
                            <Check className="w-4 h-4" />
                            <span>Distributed</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleMarkSingle(r, 'NOT_DISTRIBUTED')}
                            className={`min-h-[36px] px-3 rounded-m border font-bold text-[13px] inline-flex items-center gap-1 transition-colors disabled:opacity-50 ${
                              r.status === 'NOT_DISTRIBUTED'
                                ? 'bg-alert text-white border-alert'
                                : 'bg-surface border-line hover:bg-alert-soft hover:border-alert'
                            }`}
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Not distributed</span>
                          </button>
                          {r.status !== 'PENDING' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              title="Reset to pending"
                              aria-label={`Reset ${r.wardName} ${r.mealLabel} to pending`}
                              onClick={() => handleMarkSingle(r, 'PENDING')}
                              className="min-h-[36px] px-2 rounded-m border border-line bg-surface hover:bg-sunken text-muted"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
