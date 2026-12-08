import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AveragesSummary } from '../calc/outcomes';
import { ChartToggle } from '../components/ChartToggle';
import { DataSource, DayRecord, MealType, OutcomeFilters } from '../types';

interface AveragesScreenProps {
  records: DayRecord[];
  summary: AveragesSummary;
  filters: OutcomeFilters;
  onChangeFilters: (f: OutcomeFilters) => void;
  onOpenLimitations?: () => void;
}

export const AveragesScreen: React.FC<AveragesScreenProps> = ({
  records,
  summary,
  filters,
  onChangeFilters,
  onOpenLimitations,
}) => {
  const scopes = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of records) {
      if (!map.has(r.scope)) map.set(r.scope, r.ward_name || r.scope);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] === 'HOSPITAL' ? -1 : b[0] === 'HOSPITAL' ? 1 : a[0].localeCompare(b[0])))
      .map(([code, name]) => ({ code, name }));
  }, [records]);

  const captionBase = `Data source: ${summary.dataLabel} · Date range: ${filters.dateFrom} to ${filters.dateTo} · Scope: ${filters.scope} · n = ${summary.nDays} days (${summary.nRows} meal rows).`;

  const mealChartData = summary.byMeal.map((m) => ({
    meal: m.meal,
    Manual: Number(m.manualCoveragePct.toFixed(1)),
    'With system': Number(m.systemCoveragePct.toFixed(1)),
    diff: Number(m.diffPts.toFixed(1)),
  }));

  const totalsBarData = [
    { category: 'Recovered (a)', Portions: summary.totals.a },
    { category: 'Waste avoided (d)', Portions: summary.totals.d },
    { category: 'Wrong avoided (f)', Portions: summary.totals.f },
    { category: 'Remaining misses (b+c)', Portions: summary.totals.systemMissed },
    { category: 'Remaining waste (e+h)', Portions: summary.totals.systemWasted },
    { category: 'New waste (h)', Portions: summary.totals.h },
  ];

  return (
    <div className="space-y-6">
      <div className="panel-card p-6 space-y-4">
        <div>
          <h2 className="text-xl font-bold">Averages over date range</h2>
          <p className="text-sm panel-muted">
            Every figure shows its data source, date range, and sample size n. Synthetic and hospital records are never silently blended.
            {onOpenLimitations && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={onOpenLimitations}
                  className="text-ward underline font-bold min-h-0"
                >
                  See Limitations
                </button>
              </>
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-sm">
          <label className="space-y-1">
            <span className="font-bold">From</span>
            <input type="date" value={filters.dateFrom} onChange={(e) => onChangeFilters({ ...filters, dateFrom: e.target.value })} className="panel-input w-full" />
          </label>
          <label className="space-y-1">
            <span className="font-bold">To</span>
            <input type="date" value={filters.dateTo} onChange={(e) => onChangeFilters({ ...filters, dateTo: e.target.value })} className="panel-input w-full" />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Scope</span>
            <select value={filters.scope} onChange={(e) => onChangeFilters({ ...filters, scope: e.target.value })} className="panel-input w-full">
              {scopes.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code === 'HOSPITAL' ? 'HOSPITAL (All 47 wards)' : `${s.code} — ${s.name}`}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold">Meal</span>
            <select value={filters.meal} onChange={(e) => onChangeFilters({ ...filters, meal: e.target.value as 'All' | MealType })} className="panel-input w-full">
              <option value="All">All meals</option>
              <option value="Dinner">Dinner</option>
              <option value="Breakfast">Breakfast</option>
              <option value="Lunch">Lunch</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold">Source</span>
            <select value={filters.source} onChange={(e) => onChangeFilters({ ...filters, source: e.target.value as 'All' | DataSource })} className="panel-input w-full">
              <option value="All">All sources</option>
              <option value="Synthetic">Synthetic</option>
              <option value="Hospital record">Hospital record</option>
              <option value="Estimated">Estimated</option>
            </select>
          </label>
        </div>
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
        <div className="panel-card p-4 h-full flex flex-col justify-between">
          <div className="text-sm panel-muted font-bold">Mean coverage (manual → system)</div>
          <div className="text-2xl font-bold mt-2 text-ward">
            {summary.meanManualCoveragePct.toFixed(1)}% → {summary.meanSystemCoveragePct.toFixed(1)}%
          </div>
          <div className="text-xs panel-muted mt-2">
            Mean diff: +{summary.meanDiffPts.toFixed(1)} pts (min {summary.minDiffPts.toFixed(1)}, max +{summary.maxDiffPts.toFixed(1)})
          </div>
        </div>

        <div className="panel-card p-4 h-full flex flex-col justify-between">
          <div className="text-sm panel-muted font-bold">Mismatch reduction</div>
          <div className="text-2xl font-bold mt-2 text-ok">{summary.mismatchReductionPct.toFixed(1)}%</div>
          <div className="text-xs panel-muted mt-2">
            {summary.totals.manualMismatch.toLocaleString()} → {summary.totals.systemMismatch.toLocaleString()} portions
          </div>
        </div>

        <div className="panel-card p-4 h-full flex flex-col justify-between">
          <div className="text-sm panel-muted font-bold">Clerk hours saved / day</div>
          <div className="text-2xl font-bold mt-2">{summary.meanClerkHoursSavedPerDay.toFixed(1)} h</div>
          <div className="text-xs panel-muted mt-2">
            Tallies after 11:00 eliminated: {summary.totals.talliesAfter11} → 0
          </div>
        </div>

        <div className="panel-card p-4 h-full flex flex-col justify-between">
          <div className="text-sm panel-muted font-bold">Row verdicts (n = {summary.nDays} days)</div>
          <div className="text-lg font-bold mt-2">
            <span className="text-ok">{summary.verdictCounts.improvement} impr.</span> ·{' '}
            <span>{summary.verdictCounts.noChange} same</span> ·{' '}
            <span className="text-alert">{summary.verdictCounts.downgrade} down.</span>
          </div>
          <div className="text-xs panel-muted mt-2">{summary.downgrades.length} total downgrade event(s) logged</div>
        </div>
      </div>

      {/* Chart 1: Coverage by meal */}
      <ChartToggle
        title="Mean coverage by meal — manual vs with system (%)"
        caption={captionBase}
        tableCaption="Mean coverage by meal (manual vs with system)"
        headers={['Meal', 'Days (n)', 'Manual (%)', 'With system (%)', 'Difference (pts)']}
        rows={mealChartData.map((r) => [r.meal, summary.byMeal.find((m) => m.meal === r.meal)?.n ?? 0, `${r.Manual}%`, `${r['With system']}%`, `+${r.diff}`])}
      >
        <div className="h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={mealChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="meal" stroke="var(--ink)" />
              <YAxis domain={[0, 100]} unit="%" stroke="var(--ink)" />
              <Tooltip contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }} />
              <Legend />
              <Bar dataKey="Manual" fill="#C98F0A" radius={[6, 6, 0, 0]} maxBarSize={64} />
              <Bar dataKey="With system" fill="#1F6B57" radius={[6, 6, 0, 0]} maxBarSize={64} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartToggle>

      {/* Chart 2: Daily coverage trend */}
      <ChartToggle
        title="Daily coverage over the selected date range (%)"
        caption={captionBase}
        tableCaption="Daily mean coverage manual vs with system"
        headers={['Date', 'Manual (%)', 'With system (%)', 'Difference (pts)']}
        rows={summary.dailySeries.map((d) => [d.date, `${d.manualCoveragePct}%`, `${d.systemCoveragePct}%`, `${d.diffPts >= 0 ? '+' : ''}${d.diffPts}`])}
      >
        <div className="h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={summary.dailySeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="date" stroke="var(--ink)" tickFormatter={(v: string) => v.slice(5)} />
              <YAxis domain={[50, 100]} unit="%" stroke="var(--ink)" />
              <Tooltip contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }} />
              <Legend />
              <Line type="monotone" dataKey="manualCoveragePct" name="Manual (%)" stroke="#C98F0A" strokeWidth={2.5} dot={{ r: 2 }} />
              <Line type="monotone" dataKey="systemCoveragePct" name="With system (%)" stroke="#1F6B57" strokeWidth={2.5} dot={{ r: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </ChartToggle>

      {/* Chart 3: Totals recovered / avoided / remaining */}
      <ChartToggle
        title="Portions recovered, avoided, and remaining (total)"
        caption={captionBase}
        tableCaption="Aggregate portion counts across filtered period"
        headers={['Category', 'Portions']}
        rows={totalsBarData.map((r) => [r.category, r.Portions.toLocaleString()])}
      >
        <div className="h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={totalsBarData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="category" stroke="var(--ink)" interval={0} angle={-12} textAnchor="end" height={60} />
              <YAxis stroke="var(--ink)" />
              <Tooltip contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }} />
              <Bar dataKey="Portions" fill="#1F6B57" radius={[6, 6, 0, 0]} maxBarSize={64} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartToggle>

      {/* Downgrades panel */}
      <section className="panel-card p-6 space-y-4 border-l-4 border-l-alert">
        <h3 className="text-lg font-bold text-alert">Downgrades observed ({summary.downgrades.length})</h3>
        <p className="text-sm panel-muted">
          Honest record of every meal row with system new waste (h &gt; 0) and every day where the later system cut-off made the order ready later than the manual process.
        </p>
        {summary.downgrades.length === 0 ? (
          <p className="text-sm panel-muted">No downgrades in the current filter.</p>
        ) : (
          <div className="table-scroll-card max-h-96">
            <table className="w-full panel-table panel-table-sticky text-sm">
              <caption className="text-left pb-2 text-xs panel-muted">
                Downgrade events in selected range ({filters.dateFrom} to {filters.dateTo})
              </caption>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Scope</th>
                  <th>Meal / Area</th>
                  <th>Measure</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {summary.downgrades.slice(0, 60).map((d, idx) => (
                  <tr key={idx}>
                    <td className="font-bold whitespace-nowrap">{d.date}</td>
                    <td>{d.scope}</td>
                    <td>{d.mealOrOp}</td>
                    <td className="text-alert font-bold whitespace-nowrap">{d.measure}</td>
                    <td>{d.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
