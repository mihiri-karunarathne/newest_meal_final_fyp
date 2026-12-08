import React, { useState } from 'react';
import { Download, RotateCcw, Upload } from 'lucide-react';
import { parseDayRecordsImport, recordsToCsv } from '../calc/outcomes';
import { DayRecord, EstimationRate, LimitationsConfig } from '../types';

interface DataScreenProps {
  records: DayRecord[];
  rates: EstimationRate[];
  reviewMinutesPerWard: number;
  limitations: LimitationsConfig;
  dataLabel: string;
  onReplaceRecords: (recs: DayRecord[]) => void;
  onUpdateRates: (rates: EstimationRate[]) => void;
  onUpdateReviewMinutes: (mins: number) => void;
  onUpdateLimitations: (cfg: LimitationsConfig) => void;
  onResetToSeed: () => void;
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const DataScreen: React.FC<DataScreenProps> = ({
  records,
  rates,
  reviewMinutesPerWard,
  limitations,
  dataLabel,
  onReplaceRecords,
  onUpdateRates,
  onUpdateReviewMinutes,
  onUpdateLimitations,
  onResetToSeed,
}) => {
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('merge');
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<Array<{ row: number; message: string }>>([]);

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const { records: parsed, errors } = parseDayRecordsImport(text);
    setImportErrors(errors);
    if (errors.length > 0) {
      setImportMessage(`Rejected import: ${errors.length} validation error(s) found. No data changed.`);
      return;
    }
    if (parsed.length === 0) {
      setImportMessage('File contained 0 valid rows.');
      return;
    }

    if (importMode === 'replace') {
      onReplaceRecords(parsed);
      setImportMessage(`Imported ${parsed.length} validated day record(s) (replaced existing data).`);
    } else {
      const merged = new Map<string, DayRecord>();
      for (const r of records) merged.set(`${r.date}|${r.scope}|${r.meal}`, r);
      for (const r of parsed) merged.set(`${r.date}|${r.scope}|${r.meal}`, r);
      onReplaceRecords([...merged.values()]);
      setImportMessage(`Merged ${parsed.length} validated day record(s) (total now ${merged.size}).`);
    }
    e.target.value = '';
  };

  const updateRateField = (idx: number, field: keyof EstimationRate, raw: string) => {
    const next = rates.map((r, i) => {
      if (i !== idx) return r;
      if (field === 'source') return { ...r, source: raw };
      const num = Number(raw);
      return { ...r, [field]: Number.isNaN(num) ? 0 : Math.max(0, Math.min(1, num)) };
    });
    onUpdateRates(next);
  };

  return (
    <div className="space-y-6">
      <div className="panel-card p-6 space-y-4">
        <h2 className="text-xl font-bold">Data management &amp; estimation settings</h2>
        <p className="text-sm panel-muted">
          Current dataset label: <strong>{dataLabel}</strong> ({records.length.toLocaleString()} day records loaded). Edits save in browser storage on top of <code>results-panel/data/</code>; export anytime to commit back to git.
        </p>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={() => downloadFile('day-records.csv', recordsToCsv(records), 'text/csv;charset=utf-8')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ward text-white font-bold text-sm"
          >
            <Download size={16} /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => downloadFile('day-records.json', JSON.stringify(records, null, 2), 'application/json')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-ward text-ward font-bold text-sm"
          >
            <Download size={16} /> Export JSON
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm('Reset all edits and custom rates back to the repository file data?')) {
                onResetToSeed();
                setImportMessage('Reset to repository seed data.');
                setImportErrors([]);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-alert/50 text-alert font-bold text-sm"
          >
            <RotateCcw size={16} /> Reset to file data
          </button>
        </div>
      </div>

      {/* Import */}
      <section className="panel-card p-6 space-y-4">
        <h3 className="text-lg font-bold">Import day records (CSV or JSON, Zod-validated)</h3>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="inline-flex items-center gap-2">
            <input type="radio" checked={importMode === 'merge'} onChange={() => setImportMode('merge')} />
            Merge by date × scope × meal
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="radio" checked={importMode === 'replace'} onChange={() => setImportMode('replace')} />
            Replace all records
          </label>
        </div>
        <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-ward cursor-pointer font-bold text-sm text-ward">
          <Upload size={18} />
          Choose CSV or JSON file…
          <input type="file" accept=".csv,.json" onChange={handleFileImport} className="sr-only" />
        </label>

        {importMessage && (
          <div className={`p-3 rounded-lg text-sm font-bold ${importErrors.length > 0 ? 'bg-alert-light text-alert' : 'bg-ok-light text-ok'}`}>
            {importMessage}
          </div>
        )}

        {importErrors.length > 0 && (
          <div className="max-h-60 overflow-y-auto border border-alert/40 rounded-lg p-3 text-xs space-y-1 text-alert">
            {importErrors.slice(0, 50).map((e, i) => (
              <div key={i}>
                Row {e.row}: {e.message}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Summary-mode estimation rates */}
      <section className="panel-card p-6 space-y-4">
        <div>
          <h3 className="text-lg font-bold">Summary-mode estimation rates (04 §3.2)</h3>
          <p className="text-sm panel-muted">
            Used only when a record is entered in Summary mode (totals without a–h breakdown).
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full panel-table text-sm">
            <caption className="text-left pb-2 text-xs panel-muted">
              Editable rates per meal (0 to 1)
            </caption>
            <thead>
              <tr>
                <th>Meal</th>
                <th>Missed catchable (a÷M)</th>
                <th>Waste avoided (d÷W)</th>
                <th>Wrong avoided (f÷X)</th>
                <th>New waste (h÷O)</th>
                <th>Source text</th>
              </tr>
            </thead>
            <tbody>
              {rates.map((r, idx) => (
                <tr key={r.meal}>
                  <td className="font-bold">{r.meal}</td>
                  <td>
                    <input type="number" step="0.001" min={0} max={1} value={r.share_missed_catchable} onChange={(e) => updateRateField(idx, 'share_missed_catchable', e.target.value)} className="panel-input w-28 text-sm" />
                  </td>
                  <td>
                    <input type="number" step="0.001" min={0} max={1} value={r.share_wasted_avoidable} onChange={(e) => updateRateField(idx, 'share_wasted_avoidable', e.target.value)} className="panel-input w-28 text-sm" />
                  </td>
                  <td>
                    <input type="number" step="0.001" min={0} max={1} value={r.share_wrong_avoidable} onChange={(e) => updateRateField(idx, 'share_wrong_avoidable', e.target.value)} className="panel-input w-28 text-sm" />
                  </td>
                  <td>
                    <input type="number" step="0.001" min={0} max={1} value={r.new_waste_per_ordered} onChange={(e) => updateRateField(idx, 'new_waste_per_ordered', e.target.value)} className="panel-input w-28 text-sm" />
                  </td>
                  <td>
                    <input type="text" value={r.source} onChange={(e) => updateRateField(idx, 'source', e.target.value)} className="panel-input w-64 text-sm" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Review minutes per ward setting */}
      <section className="panel-card p-6 space-y-3">
        <h3 className="text-lg font-bold">Clerk review minutes per ward (Assumption A-5)</h3>
        <p className="text-sm panel-muted">
          Fallback multiplier when a day-operations row does not specify <code>system_clerk_minutes</code> directly (default: 2 min × 47 wards = 94 min).
        </p>
        <input
          type="number"
          min={0.5}
          max={15}
          step={0.5}
          value={reviewMinutesPerWard}
          onChange={(e) => onUpdateReviewMinutes(Math.max(0.5, Number(e.target.value) || 2))}
          className="panel-input w-36 text-sm"
          aria-label="Review minutes per ward"
        />
      </section>

      {/* C-3: Limitations settings (planned date for manual tests) */}
      <section className="panel-card p-6 space-y-4">
        <div>
          <h3 className="text-lg font-bold">Limitations settings</h3>
          <p className="text-sm panel-muted">
            Editable text shown inside the Limitations card on Overview (persisted in browser storage alongside your other edits).
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <label className="space-y-1">
            <span className="font-bold">Planned date for owner manual tests</span>
            <input
              type="date"
              value={limitations.plannedManualDate}
              onChange={(e) =>
                onUpdateLimitations({ ...limitations, plannedManualDate: e.target.value })
              }
              className="panel-input w-full"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">E2E environment URL</span>
            <input
              type="text"
              value={limitations.e2eTargetUrl}
              onChange={(e) =>
                onUpdateLimitations({ ...limitations, e2eTargetUrl: e.target.value })
              }
              className="panel-input w-full"
            />
          </label>
        </div>
      </section>
    </div>
  );
};
