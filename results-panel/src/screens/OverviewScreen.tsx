import React from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { byLevel, computeErrorRates, computeTimeMetrics, defectCounts, formatAccuracy } from '../calc/metrics';
import { AveragesSummary } from '../calc/outcomes';
import { ChartToggle } from '../components/ChartToggle';
import { LimitationsCard } from '../components/LimitationsCard';
import {
  DayOperation,
  DayRecord,
  EstimationRate,
  LimitationsConfig,
  OutcomeFilters,
  OutcomeMeasuresPayload,
  TestResultsPayload,
} from '../types';

interface OverviewScreenProps {
  testData: TestResultsPayload;
  avgSummary: AveragesSummary;
  outcomeMeasures: OutcomeMeasuresPayload;
  records: DayRecord[];
  operations: DayOperation[];
  rates: EstimationRate[];
  filters: OutcomeFilters;
  reviewMinutesPerWard: number;
  limitations: LimitationsConfig;
  openLimitations: boolean;
  onNavigate: (dest: 'test-results' | 'defects' | 'averages' | 'outcome-measures' | 'data') => void;
}

export const OverviewScreen: React.FC<OverviewScreenProps> = ({
  testData,
  avgSummary,
  outcomeMeasures,
  records,
  operations,
  rates,
  filters,
  reviewMinutesPerWard,
  limitations,
  openLimitations,
  onNavigate,
}) => {
  const latestCycle = testData.cycles[testData.cycles.length - 1];
  const latestResults = testData.results.filter((r) => r.cycle === latestCycle?.id);
  const executed = latestResults.filter((r) => r.status === 'Passed' || r.status === 'Failed');
  const passed = latestResults.filter((r) => r.status === 'Passed').length;
  const failed = latestResults.filter((r) => r.status === 'Failed').length;
  const blocked = latestResults.filter((r) => r.status === 'Blocked').length;
  const notRun = latestResults.filter((r) => r.status === 'Not run').length;
  const passPct = executed.length > 0 ? (passed / executed.length) * 100 : 0;

  const openDefects = testData.defects.filter((d) => d.status === 'Open' || d.status === 'Reopened').length;
  const closedDefects = testData.defects.filter((d) => d.status === 'Closed' || d.status === 'Fixed').length;

  const cycleChartData = testData.cycles.map((c) => {
    const cr = testData.results.filter((r) => r.cycle === c.id);
    const ex = cr.filter((r) => r.status === 'Passed' || r.status === 'Failed');
    const p = cr.filter((r) => r.status === 'Passed').length;
    const f = cr.filter((r) => r.status === 'Failed').length;
    const rate = ex.length > 0 ? Number(((p / ex.length) * 100).toFixed(1)) : 0;
    return {
      cycle: c.id,
      commit: c.commit,
      passRate: rate,
      passed: p,
      failed: f,
      executed: ex.length,
    };
  });

  const levelSummary = byLevel(testData.testCases, testData.results, latestCycle?.id ?? 'C3');
  const defSummary = defectCounts(testData.defects, testData.testCases);
  const errorRates = computeErrorRates(records, rates, filters);
  const timeMetrics = computeTimeMetrics(operations, filters, reviewMinutesPerWard);
  const calcAccItem = outcomeMeasures.measured.find((m) => m.id === 'ingredient-calculation-accuracy');
  const calcAccText = calcAccItem
    ? formatAccuracy(calcAccItem.numerator, calcAccItem.denominator)
    : 'Not run';
  const dreText = formatAccuracy(
    outcomeMeasures.quality.defectRemovalEfficiencyAll.numerator,
    outcomeMeasures.quality.defectRemovalEfficiencyAll.denominator,
  );
  const sevMap = Object.fromEntries(defSummary.bySeverity.map((s) => [s.severity, s.count]));

  return (
    <div className="space-y-6">
      <div className="panel-card p-6 border-l-4 border-l-ward">
        <h2 className="text-xl font-bold mb-2">Overview</h2>
        <p className="text-base">
          Latest cycle <strong>{latestCycle?.id}</strong> (commit <code>{latestCycle?.commit}</code>,{' '}
          {latestCycle?.release}): <strong>{passPct.toFixed(1)}%</strong> of executed automated tests passed (
          {passed} of {executed.length}; {failed} failed, {blocked} blocked offline DB, {notRun} manual awaiting owner).{' '}
          <strong>{openDefects}</strong> open defect{openDefects === 1 ? '' : 's'} (deferred PWA) and{' '}
          <strong>{closedDefects}</strong> fixed and verified closed.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
        <button
          type="button"
          onClick={() => onNavigate('test-results')}
          className="panel-card p-4 text-left hover:border-ward transition-colors h-full flex flex-col justify-between"
        >
          <div className="text-sm panel-muted font-bold">Tests executed ({latestCycle?.id})</div>
          <div className="text-3xl font-bold mt-2">{executed.length}</div>
          <div className="text-xs panel-muted mt-2">
            {passed} passed · {failed} failed · {blocked} blocked · {notRun} manual
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('test-results')}
          className="panel-card p-4 text-left hover:border-ward transition-colors h-full flex flex-col justify-between"
        >
          <div className="text-sm panel-muted font-bold">Automated pass rate ({latestCycle?.id})</div>
          <div className="text-3xl font-bold mt-2 text-ward">{passPct.toFixed(1)}%</div>
          <div className="text-xs panel-muted mt-2">Up from {cycleChartData[0]?.passRate ?? 0}% in C1 baseline</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('defects')}
          className="panel-card p-4 text-left hover:border-ward transition-colors h-full flex flex-col justify-between"
        >
          <div className="text-sm panel-muted font-bold">Defects found / fixed</div>
          <div className="text-3xl font-bold mt-2">
            {testData.defects.length} / {closedDefects}
          </div>
          <div className="text-xs panel-muted mt-2">{openDefects} open (PWA deferred in v1.1.0)</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('averages')}
          className="panel-card p-4 text-left hover:border-ward transition-colors h-full flex flex-col justify-between"
        >
          <div className="text-sm panel-muted font-bold">Mean coverage (manual → system)</div>
          <div className="text-3xl font-bold mt-2 text-ok">
            {avgSummary.meanManualCoveragePct.toFixed(1)}% → {avgSummary.meanSystemCoveragePct.toFixed(1)}%
          </div>
          <div className="text-xs panel-muted mt-2">
            +{avgSummary.meanDiffPts.toFixed(1)} pts · {avgSummary.dataLabel} (n = {avgSummary.nDays} days)
          </div>
        </button>
      </div>

      {/* C-4: New row of outcome-measure tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
        <button
          type="button"
          onClick={() => onNavigate('outcome-measures')}
          className="panel-card p-4 text-left hover:border-ward transition-colors h-full flex flex-col justify-between"
        >
          <div className="text-sm panel-muted font-bold">Calculation accuracy</div>
          <div className="text-2xl font-bold mt-2 text-ok">{calcAccText}</div>
          <div className="text-xs panel-muted mt-2">Measured · BR-5, TC-CAL, 1,500-patient test</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('outcome-measures')}
          className="panel-card p-4 text-left hover:border-ward transition-colors h-full flex flex-col justify-between"
        >
          <div className="text-sm panel-muted font-bold">Clerk time saved per clerk</div>
          <div className="text-2xl font-bold mt-2 text-ward">
            {timeMetrics.nDays > 0 ? `${timeMetrics.clerkMinSavedPerClerk} min / day` : 'No data'}
          </div>
          <div className="text-xs panel-muted mt-2">
            Modelled · {timeMetrics.manualClerkMinPerClerk} → {timeMetrics.systemClerkMinPerClerk} min
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('outcome-measures')}
          className="panel-card p-4 text-left hover:border-ward transition-colors h-full flex flex-col justify-between"
        >
          <div className="text-sm panel-muted font-bold">Missed patients per 100</div>
          <div className="text-2xl font-bold mt-2 text-ok">
            {errorRates.missedPer100Needed.manual.toFixed(1)} → {errorRates.missedPer100Needed.system.toFixed(1)}
          </div>
          <div className="text-xs panel-muted mt-2">
            Modelled ({avgSummary.dataLabel}) · {errorRates.missedPer100Needed.change.toFixed(1)} per 100 needed
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('outcome-measures')}
          className="panel-card p-4 text-left hover:border-ward transition-colors h-full flex flex-col justify-between"
        >
          <div className="text-sm panel-muted font-bold">Defect removal efficiency</div>
          <div className="text-2xl font-bold mt-2">{dreText}</div>
          <div className="text-xs panel-muted mt-2">Measured · Closed ÷ found (all categories)</div>
        </button>
      </div>

      {/* C-1 & C-2: Tests by type (latest cycle) + Defects by severity summary line */}
      <section className="panel-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold">Tests by type ({latestCycle?.id})</h3>
          <span className="text-xs panel-muted">
            Pass rate uses executed tests only (passed + failed = {levelSummary.all.executed})
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full panel-table text-sm">
            <caption className="sr-only">Test results broken down by type for cycle {latestCycle?.id}</caption>
            <thead>
              <tr>
                <th>Type</th>
                <th>Total</th>
                <th>Passed</th>
                <th>Failed</th>
                <th>Blocked</th>
                <th>Not run</th>
                <th>Pass rate (executed)</th>
              </tr>
            </thead>
            <tbody>
              {levelSummary.rows.map((r) => (
                <tr key={r.level}>
                  <td className="font-bold">{r.label}</td>
                  <td>{r.total}</td>
                  <td className="text-ok font-bold">{r.passed}</td>
                  <td className={r.failed > 0 ? 'text-alert font-bold' : ''}>{r.failed}</td>
                  <td>{r.blocked}</td>
                  <td>{r.notRun}</td>
                  <td className="font-bold">
                    {r.passRatePct !== null ? `${r.passRatePct.toFixed(1)}% (${r.passed}/${r.executed})` : 'Not run'}
                  </td>
                </tr>
              ))}
              <tr className="bg-[var(--surface-alt)] font-bold">
                <td>All</td>
                <td>{levelSummary.all.total}</td>
                <td className="text-ok">{levelSummary.all.passed}</td>
                <td className={levelSummary.all.failed > 0 ? 'text-alert' : ''}>{levelSummary.all.failed}</td>
                <td>{levelSummary.all.blocked}</td>
                <td>{levelSummary.all.notRun}</td>
                <td>
                  {levelSummary.all.passRatePct !== null
                    ? `${levelSummary.all.passRatePct.toFixed(1)}% (${levelSummary.all.passed}/${levelSummary.all.executed})`
                    : 'Not run'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-sm panel-muted pt-1">
          <strong>Defects by severity:</strong> Critical {sevMap.Critical ?? 0} · High {sevMap.High ?? 0} · Medium{' '}
          {sevMap.Medium ?? 0} · Low {sevMap.Low ?? 0}
        </p>
      </section>

      <ChartToggle
        title="Automated pass rate by test cycle (%)"
        caption={`Source: real Vitest JSON outputs collected by scripts/collect-test-results.ts (${testData.cycles.map((c) => `${c.id} @ ${c.commit}`).join(' · ')}).`}
        tableCaption="Pass rate by test execution cycle"
        headers={['Cycle', 'Commit', 'Executed', 'Passed', 'Failed', 'Pass rate (%)']}
        rows={cycleChartData.map((r) => [r.cycle, r.commit, r.executed, r.passed, r.failed, `${r.passRate}%`])}
      >
        <div className="h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={cycleChartData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="cycle" stroke="var(--ink)" />
              <YAxis domain={[0, 100]} unit="%" stroke="var(--ink)" />
              <Tooltip
                formatter={(value: number) => [`${value}%`, 'Pass rate']}
                contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
              />
              <Bar dataKey="passRate" name="Pass rate (%)" fill="#1F6B57" radius={[6, 6, 0, 0]} maxBarSize={72} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartToggle>

      {/* C-3: Collapsible Limitations card */}
      <LimitationsCard
        testData={testData}
        limitations={limitations}
        forceOpen={openLimitations}
        onEditPlannedDate={() => onNavigate('data')}
      />
    </div>
  );
};
