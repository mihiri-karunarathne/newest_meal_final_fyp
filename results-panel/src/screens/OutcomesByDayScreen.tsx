import React, { useMemo, useState } from 'react';
import { Copy, Edit3, Plus, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  buildDaySentenceSummary,
  classify,
  classifyOperation,
  filterDayRecords,
  formatNiceDate,
  withSystem,
} from '../calc/outcomes';
import { ChartToggle } from '../components/ChartToggle';
import { DayRecordModal } from '../components/DayRecordModal';
import { VerdictBadge } from '../components/StatusBadge';
import { DataSource, DayOperation, DayRecord, EstimationRate, MealType, OutcomeFilters } from '../types';

interface OutcomesByDayScreenProps {
  records: DayRecord[];
  operations: DayOperation[];
  rates: EstimationRate[];
  filters: OutcomeFilters;
  onChangeFilters: (f: OutcomeFilters) => void;
  reviewMinutesPerWard: number;
  onUpsertRecord: (rec: DayRecord, originalKey?: string) => void;
  onDeleteRecord: (rec: DayRecord) => void;
}

function recordKey(r: DayRecord): string {
  return `${r.date}|${r.scope}|${r.meal}`;
}

export const OutcomesByDayScreen: React.FC<OutcomesByDayScreenProps> = ({
  records,
  operations,
  rates,
  filters,
  onChangeFilters,
  reviewMinutesPerWard,
  onUpsertRecord,
  onDeleteRecord,
}) => {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{
    open: boolean;
    title: string;
    initial: DayRecord | null;
    originalKey?: string;
  }>({ open: false, title: '', initial: null });

  const scopes = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of records) {
      if (!map.has(r.scope)) map.set(r.scope, r.ward_name || r.scope);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] === 'HOSPITAL' ? -1 : b[0] === 'HOSPITAL' ? 1 : a[0].localeCompare(b[0])))
      .map(([code, name]) => ({ code, name }));
  }, [records]);

  const filtered = useMemo(() => {
    const rows = filterDayRecords(records, filters);
    const mealOrder: Record<MealType, number> = { Dinner: 0, Breakfast: 1, Lunch: 2 };
    return [...rows].sort((a, b) =>
      a.date !== b.date ? a.date.localeCompare(b.date) : mealOrder[a.meal] - mealOrder[b.meal],
    );
  }, [records, filters]);

  const activeRecord = useMemo(() => {
    if (selectedKey) {
      const found = filtered.find((r) => recordKey(r) === selectedKey);
      if (found) return found;
    }
    return filtered[0] ?? null;
  }, [filtered, selectedKey]);

  const activeComp = useMemo(
    () => (activeRecord ? withSystem(activeRecord, rates) : null),
    [activeRecord, rates],
  );
  const activeCls = useMemo(
    () => (activeRecord && activeComp ? classify(activeRecord, activeComp) : null),
    [activeRecord, activeComp],
  );
  const activeOp = useMemo(() => {
    if (!activeRecord) return null;
    return operations.find((o) => o.date === activeRecord.date) ?? null;
  }, [activeRecord, operations]);
  const activeOpCls = useMemo(
    () => (activeOp ? classifyOperation(activeOp, reviewMinutesPerWard) : null),
    [activeOp, reviewMinutesPerWard],
  );

  const barData = useMemo(() => {
    if (!activeRecord || !activeComp) return [];
    return [
      { metric: 'Covered', Manual: activeRecord.manual_covered, 'With system': activeComp.systemCovered },
      { metric: 'Missed', Manual: activeRecord.manual_missed, 'With system': activeComp.systemMissed },
      { metric: 'Wasted', Manual: activeRecord.manual_wasted, 'With system': activeComp.systemWasted },
      { metric: 'Wrong diet', Manual: activeRecord.manual_wrong_diet, 'With system': activeComp.systemWrongDiet },
    ];
  }, [activeRecord, activeComp]);

  return (
    <div className="space-y-6">
      {/* Filter bar */}
      <div className="panel-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Outcomes by day</h2>
            <p className="text-sm panel-muted">
              Select a ward or hospital scope, inspect any day's manual vs system breakdown, or add/edit records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setModalState({ open: true, title: 'Add day record', initial: null })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ward text-white font-bold text-sm"
          >
            <Plus size={18} />
            Add day record
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-sm">
          <label className="space-y-1">
            <span className="font-bold">From</span>
            <input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => onChangeFilters({ ...filters, dateFrom: e.target.value })}
              className="panel-input w-full"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">To</span>
            <input
              type="date"
              value={filters.dateTo}
              onChange={(e) => onChangeFilters({ ...filters, dateTo: e.target.value })}
              className="panel-input w-full"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Scope</span>
            <select
              value={filters.scope}
              onChange={(e) => onChangeFilters({ ...filters, scope: e.target.value })}
              className="panel-input w-full"
            >
              {scopes.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code === 'HOSPITAL' ? 'HOSPITAL (All 47 wards)' : `${s.code} — ${s.name}`}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold">Meal</span>
            <select
              value={filters.meal}
              onChange={(e) => onChangeFilters({ ...filters, meal: e.target.value as 'All' | MealType })}
              className="panel-input w-full"
            >
              <option value="All">All meals</option>
              <option value="Dinner">Dinner</option>
              <option value="Breakfast">Breakfast</option>
              <option value="Lunch">Lunch</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold">Source</span>
            <select
              value={filters.source}
              onChange={(e) => onChangeFilters({ ...filters, source: e.target.value as 'All' | DataSource })}
              className="panel-input w-full"
            >
              <option value="All">All sources</option>
              <option value="Synthetic">Synthetic</option>
              <option value="Hospital record">Hospital record</option>
              <option value="Estimated">Estimated</option>
            </select>
          </label>
        </div>
      </div>

      {/* Selected Day Detail */}
      {activeRecord && activeComp && activeCls && (
        <div className="panel-card p-6 space-y-6 border-l-4 border-l-ward">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold">
                  {formatNiceDate(activeRecord.date)} · {activeRecord.ward_name || activeRecord.scope} · {activeRecord.meal}
                </h3>
                <VerdictBadge verdict={activeCls.overall} />
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[var(--surface-alt)]">
                  {activeComp.displaySource}
                </span>
              </div>
              <p className="text-sm">{buildDaySentenceSummary(activeRecord, activeComp)}</p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setModalState({
                    open: true,
                    title: `Edit ${activeRecord.date} ${activeRecord.scope} ${activeRecord.meal}`,
                    initial: activeRecord,
                    originalKey: recordKey(activeRecord),
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-ward text-ward font-bold text-sm"
              >
                <Edit3 size={16} /> Edit
              </button>
              <button
                type="button"
                onClick={() =>
                  setModalState({
                    open: true,
                    title: 'Duplicate day record to another date',
                    initial: { ...activeRecord, date: '2025-12-31' },
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-surface-border font-bold text-sm"
              >
                <Copy size={16} /> Duplicate
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Delete ${activeRecord.date} ${activeRecord.scope} ${activeRecord.meal}?`)) {
                    onDeleteRecord(activeRecord);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-alert/40 text-alert font-bold text-sm"
              >
                <Trash2 size={16} /> Delete
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 min-[1100px]:grid-cols-2 gap-6 items-start">
            <ChartToggle
              title="Manual vs with system (portions)"
              caption={`Source: ${activeComp.displaySource} · ${activeRecord.scope} · ${activeRecord.date} ${activeRecord.meal}`}
              tableCaption="Manual vs system portion counts"
              headers={['Measure', 'Manual', 'With system', 'Change']}
              rows={barData.map((r) => [r.metric, r.Manual, r['With system'], r['With system'] - r.Manual])}
            >
              <div className="h-[320px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="metric" stroke="var(--ink)" />
                    <YAxis stroke="var(--ink)" />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }} />
                    <Legend />
                    <Bar dataKey="Manual" fill="#C98F0A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="With system" fill="#1F6B57" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartToggle>

            <div className="space-y-3 text-sm">
              <div className="p-4 rounded-lg bg-[var(--surface-alt)] space-y-1.5">
                <div className="font-bold">Missed breakdown ({activeRecord.manual_missed} → {activeComp.systemMissed})</div>
                <div>• Catchable before cut-off (a): <strong>{activeComp.a}</strong> recovered by system</div>
                <div>• Admitted after cut-off (b): <strong>{activeComp.b}</strong> (cannot improve)</div>
                <div>• Present without diet at cut-off (c): <strong>{activeComp.c}</strong> (cannot improve)</div>
              </div>

              <div className="p-4 rounded-lg bg-[var(--surface-alt)] space-y-1.5">
                <div className="font-bold">Wasted breakdown ({activeRecord.manual_wasted} → {activeComp.systemWasted})</div>
                <div>• Left before cut-off (d): <strong>{activeComp.d}</strong> avoided by system</div>
                <div>• Left after cut-off (e): <strong>{activeComp.e}</strong> (cannot improve)</div>
                <div>
                  • System new waste (h): <strong className={activeComp.h > 0 ? 'text-alert' : ''}>{activeComp.h}</strong>
                  {activeComp.h > 0 ? ' (Downgrade)' : ''}
                </div>
              </div>

              {activeOp && activeOpCls && (
                <div className="p-4 rounded-lg border border-surface-border space-y-1">
                  <div className="font-bold">Day operations (hospital-wide, {formatNiceDate(activeOp.date)})</div>
                  <div>
                    Clerk minutes: <strong>{activeOpCls.manualMinutes} → {activeOpCls.systemMinutes} min</strong> ({activeOpCls.minutesSaved} min saved)
                  </div>
                  <div>
                    Order ready: <strong>{activeOp.manual_order_ready} → {activeOp.system_order_ready}</strong>{' '}
                    <VerdictBadge verdict={activeOpCls.orderReadyVerdict} />
                  </div>
                  <div>
                    Clerk tallies after 11:00: <strong>{activeOp.clerk_tallies_after_11} → 0</strong>
                  </div>
                  {activeOpCls.downgradeReasons.map((reason, idx) => (
                    <div key={idx} className="text-alert font-bold text-xs">
                      Downgrade: {reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Day list table */}
      <div className="panel-card table-scroll-card">
        <table className="w-full panel-table panel-table-sticky text-sm">
          <caption className="text-left p-4 text-sm panel-muted">
            Day records matching filters ({filtered.length} rows). Click any row to inspect detail above.
          </caption>
          <thead>
            <tr>
              <th className="sticky-col whitespace-nowrap">Date</th>
              <th className="whitespace-nowrap">Meal</th>
              <th className="whitespace-nowrap">Needed</th>
              <th className="whitespace-nowrap">Manual covered</th>
              <th className="whitespace-nowrap">System covered</th>
              <th className="whitespace-nowrap">Manual missed</th>
              <th className="whitespace-nowrap">System missed</th>
              <th className="whitespace-nowrap">Waste (M → S)</th>
              <th className="whitespace-nowrap">Wrong diet (M → S)</th>
              <th className="whitespace-nowrap">Result</th>
              <th className="whitespace-nowrap">Source</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              const comp = withSystem(r, rates);
              const cls = classify(r, comp);
              const k = recordKey(r);
              const isSel = activeRecord && recordKey(activeRecord) === k;
              return (
                <tr
                  key={k}
                  onClick={() => setSelectedKey(k)}
                  className={`cursor-pointer hover:bg-[var(--surface-alt)] ${
                    isSel ? 'bg-ward-light/60 dark:bg-ward/20' : ''
                  }`}
                >
                  <td className="sticky-col font-bold whitespace-nowrap">{r.date}</td>
                  <td>{r.meal}</td>
                  <td>{r.needed}</td>
                  <td>{r.manual_covered} ({comp.manualCoveragePct.toFixed(1)}%)</td>
                  <td className="font-bold text-ward">
                    {comp.systemCovered} ({comp.systemCoveragePct.toFixed(1)}%)
                  </td>
                  <td>{r.manual_missed}</td>
                  <td>{comp.systemMissed}</td>
                  <td>
                    {r.manual_wasted} → {comp.systemWasted}
                    {comp.h > 0 && <span className="text-alert text-xs ml-1">(+h={comp.h})</span>}
                  </td>
                  <td>{r.manual_wrong_diet} → {comp.systemWrongDiet}</td>
                  <td><VerdictBadge verdict={cls.overall} /></td>
                  <td className="text-xs whitespace-nowrap">{comp.displaySource}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modalState.open && (
        <DayRecordModal
          initial={modalState.initial}
          modeTitle={modalState.title}
          rates={rates}
          scopes={scopes}
          onSave={(rec) => {
            onUpsertRecord(rec, modalState.originalKey);
            setSelectedKey(recordKey(rec));
            setModalState({ open: false, title: '', initial: null });
          }}
          onClose={() => setModalState({ open: false, title: '', initial: null })}
        />
      )}
    </div>
  );
};
