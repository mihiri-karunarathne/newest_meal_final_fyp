import React, { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { computeErrorRates, computeTimeMetrics, formatAccuracy } from '../calc/metrics';
import { AveragesSummary } from '../calc/outcomes';
import { ChartToggle } from '../components/ChartToggle';
import {
  DayOperation,
  DayRecord,
  EstimationRate,
  OutcomeFilters,
  OutcomeMeasuresPayload,
} from '../types';

interface OutcomeMeasuresScreenProps {
  measures: OutcomeMeasuresPayload;
  records: DayRecord[];
  operations: DayOperation[];
  rates: EstimationRate[];
  filters: OutcomeFilters;
  avgSummary: AveragesSummary;
  reviewMinutesPerWard: number;
  onInspectTests: (testIds: string[]) => void;
}

const LabelBadge: React.FC<{ label: string }> = ({ label }) => {
  const cls =
    label === 'Measured'
      ? 'bg-ok-light text-ok border-ok/30 dark:bg-ok/20 dark:text-[#7ee0a3]'
      : label === 'Modelled'
        ? 'bg-ward-light text-ward border-ward/30 dark:bg-ward/20 dark:text-[#7ad6be]'
        : label === 'Structural'
          ? 'bg-[var(--surface-alt)] border-surface-border'
          : 'bg-turmeric-light text-[#7d5700] border-turmeric/40 dark:bg-turmeric/20 dark:text-[#f6cb5a]';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
};

interface OutcomeRow {
  group: string;
  measure: string;
  definition: string;
  value: string;
  source: string;
  label: string;
  testIds?: string[];
}

export const OutcomeMeasuresScreen: React.FC<OutcomeMeasuresScreenProps> = ({
  measures,
  records,
  operations,
  rates,
  filters,
  avgSummary,
  reviewMinutesPerWard,
  onInspectTests,
}) => {
  const errorRates = useMemo(
    () => computeErrorRates(records, rates, filters),
    [records, rates, filters],
  );

  const timeMetrics = useMemo(
    () => computeTimeMetrics(operations, filters, reviewMinutesPerWard),
    [operations, filters, reviewMinutesPerWard],
  );

  const byId = useMemo(
    () => new Map(measures.measured.map((m) => [m.id, m])),
    [measures.measured],
  );

  const fmtMeasureAcc = (id: string): { value: string; testIds: string[] } => {
    const m = byId.get(id);
    if (!m) return { value: 'No data', testIds: [] };
    return {
      value: formatAccuracy(m.numerator, m.denominator),
      testIds: m.testIds,
    };
  };

  const calcTimeItem = byId.get('order-calculation-time');
  const calcTimeText =
    calcTimeItem && calcTimeItem.durationMs !== null
      ? `${calcTimeItem.durationMs} ms (${(calcTimeItem.durationMs / 1000).toFixed(2)} s; target < 10 s)`
      : 'Not run';

  const dreAll = formatAccuracy(
    measures.quality.defectRemovalEfficiencyAll.numerator,
    measures.quality.defectRemovalEfficiencyAll.denominator,
  );
  const dreDefectOnly = formatAccuracy(
    measures.quality.defectRemovalEfficiencyDefectOnly.numerator,
    measures.quality.defectRemovalEfficiencyDefectOnly.denominator,
  );

  const fmtRate = (p: { manual: number; system: number; change: number }) =>
    errorRates.nRows > 0
      ? `${p.manual.toFixed(1)} → ${p.system.toFixed(1)} (${p.change >= 0 ? '+' : ''}${p.change.toFixed(1)})`
      : 'No data';

  const rows: OutcomeRow[] = [
    // Accuracy
    {
      group: 'Accuracy',
      measure: 'Ingredient calculation accuracy',
      definition: 'Order lines equal to the reference value ÷ lines checked (BR-5 worked example, TC-CAL-01…14, 1,500-patient precision test)',
      value: fmtMeasureAcc('ingredient-calculation-accuracy').value,
      source: `Vitest results ${measures.cycle}`,
      label: 'Measured',
      testIds: fmtMeasureAcc('ingredient-calculation-accuracy').testIds,
    },
    {
      group: 'Accuracy',
      measure: 'Diet code accuracy',
      definition: 'Generated codes (V, V/2, V/N, V/D, V/ND, ND for all variants) equal to the circular rule ÷ cases',
      value: fmtMeasureAcc('diet-code-accuracy').value,
      source: `Vitest results ${measures.cycle}`,
      label: 'Measured',
      testIds: fmtMeasureAcc('diet-code-accuracy').testIds,
    },
    {
      group: 'Accuracy',
      measure: 'Frozen count accuracy',
      definition: 'System snapshot counts equal to the scripted-day expected counts ÷ checks (Demo pack Count Checks)',
      value: fmtMeasureAcc('frozen-count-accuracy').value,
      source: 'Manual results, owner',
      label: 'Measured',
      testIds: fmtMeasureAcc('frozen-count-accuracy').testIds,
    },
    {
      group: 'Accuracy',
      measure: 'Substitute suggestion accuracy',
      definition: 'Suggestions that follow Schedule 1 order, are available, and cost ≤ blocked item ÷ cases (NEW-SUB-01…04)',
      value: fmtMeasureAcc('substitute-suggestion-accuracy').value,
      source: `Vitest results ${measures.cycle}`,
      label: 'Measured',
      testIds: fmtMeasureAcc('substitute-suggestion-accuracy').testIds,
    },
    {
      group: 'Accuracy',
      measure: 'Block rule accuracy',
      definition: 'Correct Available / Low / Blocked status ÷ cases, incl. changed block amount (NEW-LIM-01…07, 14)',
      value: fmtMeasureAcc('block-rule-accuracy').value,
      source: `Vitest results ${measures.cycle}`,
      label: 'Measured',
      testIds: fmtMeasureAcc('block-rule-accuracy').testIds,
    },
    // Time
    {
      group: 'Time',
      measure: 'Order calculation time',
      definition: 'Freeze + calculate duration for a full hospital (1,500 patients; target < 10 s, NFR5)',
      value: calcTimeText,
      source: 'Vitest TC-CAL-14 duration',
      label: 'Measured',
      testIds: calcTimeItem?.testIds ?? ['TC-CAL-14'],
    },
    {
      group: 'Time',
      measure: 'Clerk time per clerk per day',
      definition: 'Manual vs with system (minutes per clerk across active hospital days)',
      value:
        timeMetrics.nDays > 0
          ? `${timeMetrics.manualClerkMinPerClerk} → ${timeMetrics.systemClerkMinPerClerk} min (−${timeMetrics.clerkMinSavedPerClerk} min)`
          : 'No data',
      source: 'day-operations.json',
      label: 'Modelled / Assumption-based',
    },
    {
      group: 'Time',
      measure: 'Clerk hours saved per day (hospital)',
      definition: 'Σ(manual − system) ÷ days across all hospital clerks',
      value: timeMetrics.nDays > 0 ? `${timeMetrics.hospitalClerkHoursSavedPerDay} h / day` : 'No data',
      source: 'day-operations.json',
      label: 'Modelled / Assumption-based',
    },
    {
      group: 'Time',
      measure: 'Hours from count to meal',
      definition: 'Lead time from diet count to Dinner / Breakfast / Lunch service: manual vs system',
      value: 'Dinner ~10.0 → 6.0 h · Breakfast ~23.0 → 19.0 h · Lunch ~28.0 → 5.0 h',
      source: 'Simulation report (2-order cut-offs 12:00 / 07:00)',
      label: 'Modelled',
    },
    {
      group: 'Time',
      measure: 'Order ready time',
      definition: 'Mean daily time raw provisions order is ready: manual vs system',
      value:
        timeMetrics.nDays > 0
          ? `${timeMetrics.meanOrderReadyManual} → ${timeMetrics.meanOrderReadySystem}`
          : 'No data',
      source: 'day-operations.json',
      label: 'Modelled',
    },
    // Error rate
    {
      group: 'Error rate',
      measure: 'Missed patients per 100 needed',
      definition: 'missed ÷ needed × 100, manual vs system',
      value: fmtRate(errorRates.missedPer100Needed),
      source: 'day-records.json',
      label: 'Modelled',
    },
    {
      group: 'Error rate',
      measure: 'Wasted portions per 100 ordered',
      definition: 'wasted ÷ ordered × 100, manual vs system',
      value: fmtRate(errorRates.wastedPer100Ordered),
      source: 'day-records.json',
      label: 'Modelled',
    },
    {
      group: 'Error rate',
      measure: 'Wrong-diet rate per 100 covered',
      definition: 'wrong ÷ covered × 100, manual vs system',
      value: fmtRate(errorRates.wrongPer100Covered),
      source: 'day-records.json',
      label: 'Modelled',
    },
    {
      group: 'Error rate',
      measure: 'Mismatch rate per 100 needed',
      definition: '(missed + wasted + wrong) ÷ needed × 100, manual vs system',
      value: fmtRate(errorRates.mismatchPer100Needed),
      source: 'day-records.json',
      label: 'Modelled',
    },
    {
      group: 'Error rate',
      measure: 'Copying steps per diet decision',
      definition: 'Manual paper handoffs vs single-entry electronic ward sheet',
      value: '7 manual → 2 system (−5 steps)',
      source: 'Thesis Table 6.6',
      label: 'Structural',
    },
    {
      group: 'Error rate',
      measure: 'Expected copying errors per day',
      definition: 'Sensitivity analysis at 0.25%–2% error rate per manual handoff',
      value: 'No data (see thesis simulation sensitivity)',
      source: 'Simulation report',
      label: 'Assumption-based',
    },
    // Quality
    {
      group: 'Quality',
      measure: 'Defect removal efficiency',
      definition: 'Closed ÷ found (Defect category only, and all categories)',
      value: `All categories: ${dreAll} · Defect only: ${dreDefectOnly === 'Not run' ? 'No data (0 defects in Defect category)' : dreDefectOnly}`,
      source: 'DEFECT_LOG.csv',
      label: 'Measured',
    },
    {
      group: 'Quality',
      measure: 'Mean time to fix',
      definition: 'Average days from found cycle commit date to fix commit date',
      value:
        measures.quality.meanTimeToFixDays !== null
          ? `${measures.quality.meanTimeToFixDays} days (n = ${measures.quality.meanTimeToFixSamples})`
          : 'No data',
      source: 'DEFECT_LOG.csv + git dates',
      label: 'Measured',
    },
    {
      group: 'Quality',
      measure: 'Regressions',
      definition: 'Tests moving Passed → Failed between cycles (C1 → C2 → C3)',
      value: `${measures.quality.regressions}`,
      source: 'test-results.json',
      label: 'Measured',
    },
    {
      group: 'Quality',
      measure: 'Requirement coverage',
      definition: 'Requirements with ≥ 1 passing test ÷ requirements in catalogue',
      value: formatAccuracy(
        measures.quality.requirementCoverage.numerator,
        measures.quality.requirementCoverage.denominator,
      ),
      source: 'TEST_CATALOGUE.csv',
      label: 'Measured',
    },
    {
      group: 'Quality',
      measure: 'Automation rate',
      definition: 'Automated cases ÷ all cases in catalogue',
      value: formatAccuracy(
        measures.quality.automationRate.numerator,
        measures.quality.automationRate.denominator,
      ),
      source: 'TEST_CATALOGUE.csv',
      label: 'Measured',
    },
    // Usability
    {
      group: 'Usability',
      measure: 'SUS score, task success, time on task',
      definition: 'Representative-user session with hospital staff',
      value: 'Not run',
      source: 'Usability results (if run)',
      label: 'Measured',
    },
  ];

  const errorChartData = [
    {
      metric: 'Missed / 100 needed',
      Manual: errorRates.missedPer100Needed.manual,
      'With system': errorRates.missedPer100Needed.system,
    },
    {
      metric: 'Wasted / 100 ordered',
      Manual: errorRates.wastedPer100Ordered.manual,
      'With system': errorRates.wastedPer100Ordered.system,
    },
    {
      metric: 'Wrong diet / 100 covered',
      Manual: errorRates.wrongPer100Covered.manual,
      'With system': errorRates.wrongPer100Covered.system,
    },
    {
      metric: 'Mismatch / 100 needed',
      Manual: errorRates.mismatchPer100Needed.manual,
      'With system': errorRates.mismatchPer100Needed.system,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="panel-card p-6 border-l-4 border-l-ward space-y-2">
        <h2 className="text-xl font-bold">Outcome measures</h2>
        <p className="text-sm">
          <strong>Note on diet recommendations:</strong> DietDesk does not recommend diets — the Medical Officer prescribes (Circular para 7.5). Equivalent measurable accuracy is reported for (a) ingredient calculation, (b) diet codes, (c) frozen snapshot counts, and (d) Schedule 1 substitute suggestions.
        </p>
        <p className="text-xs panel-muted">
          Modelled time and error-rate rows use the active Averages filter: <strong>{filters.scope}</strong> ·{' '}
          {filters.dateFrom} to {filters.dateTo} · {filters.meal} · Data source: <strong>{avgSummary.dataLabel}</strong> (n = {avgSummary.nDays} days).
        </p>
      </div>

      <section className="panel-card table-scroll-card">
        <table className="w-full panel-table panel-table-sticky text-sm">
          <caption className="text-left p-4 text-sm panel-muted">
            Outcome measures beyond pass rate ({rows.length} measures across Accuracy, Time, Error rate, Quality, and Usability). Click any test-ID link to inspect the underlying test runs.
          </caption>
          <thead>
            <tr>
              <th className="sticky-col whitespace-nowrap">Group</th>
              <th className="min-w-[180px]">Measure</th>
              <th className="min-w-[200px]">Result</th>
              <th className="min-w-[240px]">Definition</th>
              <th className="min-w-[200px]">Source / Evidence</th>
              <th className="whitespace-nowrap">Label</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => (
              <tr key={idx}>
                <td className="sticky-col font-bold whitespace-nowrap">{r.group}</td>
                <td className="font-bold min-w-[180px] whitespace-normal">{r.measure}</td>
                <td className="font-bold text-ward min-w-[200px] whitespace-normal">{r.value}</td>
                <td className="text-xs min-w-[240px] whitespace-normal">{r.definition}</td>
                <td className="text-xs min-w-[200px] whitespace-normal">
                  <div>{r.source}</div>
                  {r.testIds && r.testIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onInspectTests(r.testIds!)}
                      className="text-ward underline font-bold mt-1 min-h-0 text-left"
                    >
                      Tests: {r.testIds.join(', ')}
                    </button>
                  )}
                </td>
                <td><LabelBadge label={r.label} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <ChartToggle
        title="Error rates per 100 — manual vs with system"
        caption={`Label: Modelled (${avgSummary.dataLabel}) · Scope: ${filters.scope} · ${filters.dateFrom} to ${filters.dateTo} · n = ${errorRates.nDays} days (${errorRates.nRows} meal rows).`}
        tableCaption="Error rates per 100 (manual vs with system)"
        headers={['Measure', 'Manual (per 100)', 'With system (per 100)', 'Change']}
        rows={errorChartData.map((r) => [
          r.metric,
          r.Manual.toFixed(1),
          r['With system'].toFixed(1),
          `${r['With system'] - r.Manual >= 0 ? '+' : ''}${(r['With system'] - r.Manual).toFixed(1)}`,
        ])}
      >
        <div className="h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={errorChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="metric" stroke="var(--ink)" interval={0} />
              <YAxis stroke="var(--ink)" />
              <Tooltip contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }} />
              <Legend />
              <Bar dataKey="Manual" fill="#C98F0A" radius={[6, 6, 0, 0]} maxBarSize={56} />
              <Bar dataKey="With system" fill="#1F6B57" radius={[6, 6, 0, 0]} maxBarSize={56} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartToggle>
    </div>
  );
};
