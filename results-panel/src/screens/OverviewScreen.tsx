import React from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AveragesSummary } from '../calc/outcomes';
import { ChartToggle } from '../components/ChartToggle';
import { TestResultsPayload } from '../types';

interface OverviewScreenProps {
  testData: TestResultsPayload;
  avgSummary: AveragesSummary;
  onNavigate: (dest: 'test-results' | 'defects' | 'averages') => void;
}

export const OverviewScreen: React.FC<OverviewScreenProps> = ({
  testData,
  avgSummary,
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

  return (
    <div className="space-y-5">
      <div className="panel-card p-5 border-l-4 border-l-ward">
        <h2 className="text-xl font-bold mb-1">Overview</h2>
        <p className="text-base">
          Latest cycle <strong>{latestCycle?.id}</strong> (commit <code>{latestCycle?.commit}</code>,{' '}
          {latestCycle?.release}): <strong>{passPct.toFixed(1)}%</strong> of executed automated tests passed (
          {passed} of {executed.length}; {failed} failed, {blocked} blocked offline DB, {notRun} manual awaiting owner).{' '}
          <strong>{openDefects}</strong> open defect{openDefects === 1 ? '' : 's'} (deferred PWA) and{' '}
          <strong>{closedDefects}</strong> fixed and verified closed.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('test-results')}
          className="panel-card p-4 text-left hover:border-ward transition-colors"
        >
          <div className="text-sm panel-muted font-bold">Tests executed ({latestCycle?.id})</div>
          <div className="text-3xl font-bold mt-1">{executed.length}</div>
          <div className="text-xs panel-muted mt-1">
            {passed} passed · {failed} failed · {blocked} blocked · {notRun} manual
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('test-results')}
          className="panel-card p-4 text-left hover:border-ward transition-colors"
        >
          <div className="text-sm panel-muted font-bold">Automated pass rate ({latestCycle?.id})</div>
          <div className="text-3xl font-bold mt-1 text-ward">{passPct.toFixed(1)}%</div>
          <div className="text-xs panel-muted mt-1">Up from {cycleChartData[0]?.passRate ?? 0}% in C1 baseline</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('defects')}
          className="panel-card p-4 text-left hover:border-ward transition-colors"
        >
          <div className="text-sm panel-muted font-bold">Defects found / fixed</div>
          <div className="text-3xl font-bold mt-1">
            {testData.defects.length} / {closedDefects}
          </div>
          <div className="text-xs panel-muted mt-1">{openDefects} open (PWA deferred in v1.1.0)</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('averages')}
          className="panel-card p-4 text-left hover:border-ward transition-colors"
        >
          <div className="text-sm panel-muted font-bold">Mean coverage (manual → system)</div>
          <div className="text-3xl font-bold mt-1 text-ok">
            {avgSummary.meanManualCoveragePct.toFixed(1)}% → {avgSummary.meanSystemCoveragePct.toFixed(1)}%
          </div>
          <div className="text-xs panel-muted mt-1">
            +{avgSummary.meanDiffPts.toFixed(1)} pts · {avgSummary.dataLabel} (n = {avgSummary.nDays} days)
          </div>
        </button>
      </div>

      <ChartToggle
        title="Automated pass rate by test cycle (%)"
        caption={`Source: real Vitest JSON outputs collected by scripts/collect-test-results.ts (${testData.cycles.map((c) => `${c.id} @ ${c.commit}`).join(' · ')}).`}
        tableCaption="Pass rate by test execution cycle"
        headers={['Cycle', 'Commit', 'Executed', 'Passed', 'Failed', 'Pass rate (%)']}
        rows={cycleChartData.map((r) => [r.cycle, r.commit, r.executed, r.passed, r.failed, `${r.passRate}%`])}
      >
        <div className="h-64">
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
    </div>
  );
};
