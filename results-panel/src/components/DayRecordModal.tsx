import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { validateDayRecord, withSystem } from '../calc/outcomes';
import { DataSource, DayRecord, EstimationRate, MealType, RecordMode } from '../types';

interface DayRecordModalProps {
  initial?: DayRecord | null;
  modeTitle: string;
  rates: EstimationRate[];
  scopes: Array<{ code: string; name: string }>;
  onSave: (record: DayRecord) => void;
  onClose: () => void;
}

const DEFAULT_RECORD: DayRecord = {
  date: '2025-12-31',
  scope: 'W01',
  ward_name: 'Medical Ward 01 (Male)',
  source: 'Hospital record',
  meal: 'Dinner',
  manual_count_time: '08:00',
  system_count_time: '12:00',
  needed: 40,
  manual_ordered: 38,
  manual_covered: 32,
  manual_missed: 8,
  manual_wasted: 6,
  manual_wrong_diet: 1,
  missed_catchable_a: 3,
  missed_after_cutoff_b: 4,
  missed_no_diet_c: 1,
  wasted_avoidable_d: 2,
  wasted_unavoidable_e: 4,
  system_new_waste_h: 0,
  wrong_avoidable_f: 1,
  wrong_unavoidable_g: 0,
  mode: 'Detailed',
  notes: '',
};

export const DayRecordModal: React.FC<DayRecordModalProps> = ({
  initial,
  modeTitle,
  rates,
  scopes,
  onSave,
  onClose,
}) => {
  const [form, setForm] = useState<DayRecord>(() => ({
    ...DEFAULT_RECORD,
    ...(initial ?? {}),
    mode: initial?.mode ?? 'Detailed',
  }));

  const setNum = (key: keyof DayRecord, raw: string) => {
    const parsed = raw === '' ? 0 : Math.max(0, Math.floor(Number(raw)));
    setForm((prev) => ({ ...prev, [key]: Number.isNaN(parsed) ? 0 : parsed }));
  };

  const errors = useMemo(() => validateDayRecord(form), [form]);
  const errorByField = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of errors) if (!m.has(e.field)) m.set(e.field, e.message);
    return m;
  }, [errors]);

  const preview = useMemo(() => withSystem(form, rates), [form, rates]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (errors.length > 0) return;
    onSave(form);
  };

  const setMode = (mode: RecordMode) => {
    setForm((prev) => ({ ...prev, mode }));
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={modeTitle}
    >
      <div className="panel-card w-full max-w-4xl max-h-[92vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-center justify-between gap-3 border-b border-surface-border pb-3">
          <div>
            <h3 className="text-xl font-bold">{modeTitle}</h3>
            <p className="text-sm panel-muted">
              Validates all 04 §2 identities live before saving.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg border border-surface-border" aria-label="Close form">
            <X size={18} />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-bold text-sm">Entry mode:</span>
          {(['Detailed', 'Summary'] as RecordMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`px-4 py-2 rounded-lg text-sm font-bold border ${
                form.mode === m ? 'bg-ward text-white border-ward' : 'border-surface-border'
              }`}
            >
              {m === 'Detailed' ? 'Detailed (enter a–h)' : 'Summary (estimate a, d, f, h from rates)'}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Identity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <label className="space-y-1">
              <span className="font-bold">Date</span>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="panel-input w-full"
                required
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold">Scope</span>
              <select
                value={form.scope}
                onChange={(e) => {
                  const found = scopes.find((s) => s.code === e.target.value);
                  setForm({ ...form, scope: e.target.value, ward_name: found?.name ?? e.target.value });
                }}
                className="panel-input w-full"
              >
                {scopes.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-bold">Meal</span>
              <select
                value={form.meal}
                onChange={(e) =>
                  setForm({
                    ...form,
                    meal: e.target.value as MealType,
                    system_count_time: e.target.value === 'Lunch' ? '07:00 (+1)' : '12:00',
                  })
                }
                className="panel-input w-full"
              >
                <option value="Dinner">Dinner</option>
                <option value="Breakfast">Breakfast</option>
                <option value="Lunch">Lunch</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-bold">Data source</span>
              <select
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value as DataSource })}
                className="panel-input w-full"
              >
                <option value="Hospital record">Hospital record</option>
                <option value="Synthetic">Synthetic</option>
                <option value="Estimated">Estimated</option>
              </select>
            </label>
          </div>

          {/* Core manual counts */}
          <fieldset className="border border-surface-border rounded-lg p-4 space-y-3">
            <legend className="font-bold px-2 text-sm">Manual-process totals (whole numbers ≥ 0)</legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-sm">
              {(
                [
                  ['needed', 'Needed'],
                  ['manual_ordered', 'Ordered'],
                  ['manual_covered', 'Covered'],
                  ['manual_missed', 'Missed'],
                  ['manual_wasted', 'Wasted'],
                  ['manual_wrong_diet', 'Wrong diet'],
                ] as Array<[keyof DayRecord, string]>
              ).map(([field, label]) => (
                <label key={field} className="space-y-1">
                  <span className="font-bold block">{label}</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={Number(form[field] ?? 0)}
                    onChange={(e) => setNum(field, e.target.value)}
                    className={`panel-input w-full ${errorByField.has(field) ? 'border-alert' : ''}`}
                  />
                  {errorByField.has(field) && (
                    <span className="text-xs text-alert block">{errorByField.get(field)}</span>
                  )}
                </label>
              ))}
            </div>
          </fieldset>

          {/* Breakdown a-h (Detailed mode) */}
          {form.mode === 'Detailed' ? (
            <fieldset className="border border-surface-border rounded-lg p-4 space-y-3">
              <legend className="font-bold px-2 text-sm">Breakdown a–h (Detailed mode)</legend>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                {(
                  [
                    ['missed_catchable_a', 'a: Missed catchable'],
                    ['missed_after_cutoff_b', 'b: Missed after cut-off'],
                    ['missed_no_diet_c', 'c: Missed no diet'],
                    ['wasted_avoidable_d', 'd: Wasted avoidable'],
                    ['wasted_unavoidable_e', 'e: Wasted unavoidable'],
                    ['system_new_waste_h', 'h: System new waste'],
                    ['wrong_avoidable_f', 'f: Wrong avoidable'],
                    ['wrong_unavoidable_g', 'g: Wrong unavoidable'],
                  ] as Array<[keyof DayRecord, string]>
                ).map(([field, label]) => (
                  <label key={field} className="space-y-1">
                    <span className="font-bold block">{label}</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={Number(form[field] ?? 0)}
                      onChange={(e) => setNum(field, e.target.value)}
                      className={`panel-input w-full ${errorByField.has(field) ? 'border-alert' : ''}`}
                    />
                    {errorByField.has(field) && (
                      <span className="text-xs text-alert block">{errorByField.get(field)}</span>
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <div className="p-4 rounded-lg bg-turmeric-light/50 dark:bg-turmeric/15 border border-turmeric/40 text-sm">
              <strong>Estimated (summary mode):</strong> Breakdown a, d, f, h will be estimated using the configured{' '}
              <strong>{form.meal}</strong> rates (a÷M = {preview.usedRate?.share_missed_catchable}, d÷W ={' '}
              {preview.usedRate?.share_wasted_avoidable}, f÷X = {preview.usedRate?.share_wrong_avoidable}, h÷O ={' '}
              {preview.usedRate?.new_waste_per_ordered}).
            </div>
          )}

          {/* Live preview */}
          <div className="p-4 rounded-lg bg-[var(--surface-alt)] space-y-2 text-sm">
            <div className="font-bold text-ward">Live "with system" preview ({preview.displaySource})</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <div className="text-xs panel-muted">Covered</div>
                <div className="font-bold">{form.manual_covered} → {preview.systemCovered}</div>
              </div>
              <div>
                <div className="text-xs panel-muted">Coverage</div>
                <div className="font-bold">
                  {preview.manualCoveragePct.toFixed(1)}% → {preview.systemCoveragePct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-xs panel-muted">Missed</div>
                <div className="font-bold">{form.manual_missed} → {preview.systemMissed}</div>
              </div>
              <div>
                <div className="text-xs panel-muted">Wasted</div>
                <div className="font-bold">{form.manual_wasted} → {preview.systemWasted}</div>
              </div>
              <div>
                <div className="text-xs panel-muted">Mismatch</div>
                <div className="font-bold">{preview.manualMismatch} → {preview.systemMismatch}</div>
              </div>
            </div>
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-bold">Notes (optional)</span>
            <input
              type="text"
              value={form.notes ?? ''}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="panel-input w-full"
              placeholder="e.g. Verified from Health 31 and Health 730 A"
            />
          </label>

          {errors.length > 0 && (
            <div className="p-3 rounded-lg bg-alert-light dark:bg-alert/20 border border-alert/40 text-sm text-alert">
              <div className="font-bold mb-1">Fix validation issues before saving:</div>
              <ul className="list-disc pl-5 space-y-0.5">
                {errors.map((e, i) => (
                  <li key={i}>{e.message}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-surface-border font-bold">
              Cancel
            </button>
            <button
              type="submit"
              disabled={errors.length > 0}
              className="px-5 py-2 rounded-lg bg-ward text-white font-bold disabled:opacity-40"
            >
              Save day record
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
