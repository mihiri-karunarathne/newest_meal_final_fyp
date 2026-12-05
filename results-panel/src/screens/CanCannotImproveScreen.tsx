import React from 'react';
import { AveragesSummary } from '../calc/outcomes';
import { OutcomeFilters, TestResultsPayload } from '../types';

interface CanCannotImproveScreenProps {
  summary: AveragesSummary;
  filters: OutcomeFilters;
  testData: TestResultsPayload;
}

export const CanCannotImproveScreen: React.FC<CanCannotImproveScreenProps> = ({
  summary,
  filters,
  testData,
}) => {
  const latestCycleId = testData.cycles[testData.cycles.length - 1]?.id ?? 'C2';
  const latestResults = testData.results.filter((r) => r.cycle === latestCycleId);
  const passedInPrefix = (prefix: string) =>
    latestResults.filter((r) => r.testCaseId.startsWith(prefix) && r.status === 'Passed').length;

  const canRows = [
    {
      item: 'Patients admitted or given a diet after the clerk\'s visit but before the cut-off',
      how: 'Diets captured live until 12:00 / 07:00',
      field: 'a (missed_catchable_a)',
      liveTotal: `${summary.totals.a.toLocaleString()} patients caught over ${summary.nDays} days`,
    },
    {
      item: 'Portions for patients who left before the cut-off',
      how: 'Count taken later at system cut-off',
      field: 'd (wasted_avoidable_d)',
      liveTotal: `${summary.totals.d.toLocaleString()} wasted portions avoided`,
    },
    {
      item: 'Wrong diet type after a ward-round change before the cut-off',
      how: 'Snapshot uses latest MO prescription',
      field: 'f (wrong_avoidable_f)',
      liveTotal: `${summary.totals.f.toLocaleString()} wrong diets prevented`,
    },
    {
      item: 'Clerk walking, reading aloud, hand calculation',
      how: 'Live ward sheets, automatic totals',
      field: 'clerk minutes',
      liveTotal: `${summary.meanClerkHoursSavedPerDay.toFixed(1)} clerk hours saved / day`,
    },
    {
      item: 'Tally after the 11:00 deadline',
      how: 'Totals always current and frozen at cut-off',
      field: 'tallies after 11',
      liveTotal: `${summary.totals.talliesAfter11} late tallies → 0`,
    },
    {
      item: 'Copying errors (diet sheet, read-aloud, totals)',
      how: 'Entered once by the MO',
      field: 'Not in day record (sensitivity)',
      liveTotal: 'Eliminated by single-entry ward board',
    },
    {
      item: 'Approval and supplier trail',
      how: 'Approval before dispatch, email log, phoned log',
      field: 'Test results',
      liveTotal: `${passedInPrefix('TC-SEC') + passedInPrefix('TC-EML')} RBAC & email tests passed in ${latestCycleId}`,
    },
    {
      item: 'Budget overspend on items',
      how: 'Monthly/yearly Rs. limits, configurable block threshold, Schedule 1 substitutes',
      field: 'Test results (v1.1.0)',
      liveTotal: `${passedInPrefix('NEW-LIM') + passedInPrefix('NEW-SUB')} budget & substitute tests passed in ${latestCycleId}`,
    },
    {
      item: 'Visibility of kitchen receipt and ward delivery',
      how: 'Read-only /kitchen-status dashboard and nurse meal checks',
      field: 'Test results (v1.1.0)',
      liveTotal: `${passedInPrefix('NEW-KIT')} kitchen-status tests passed in ${latestCycleId}`,
    },
  ];

  const cannotRows = [
    {
      item: 'Patients admitted after the last cut-off',
      why: 'Ingredients must be ordered before cooking begins',
      field: 'b (missed_after_cutoff_b)',
      liveTotal: `${summary.totals.b.toLocaleString()} over ${summary.nDays} days — cannot be improved`,
    },
    {
      item: 'Patients without a diet at the cut-off',
      why: 'The MO must enter it; the 15-min reminder (E-01) may reduce this but is not estimated here',
      field: 'c (missed_no_diet_c)',
      liveTotal: `${summary.totals.c.toLocaleString()} over ${summary.nDays} days — cannot be improved`,
    },
    {
      item: 'Patients who leave after the cut-off',
      why: 'Order has already been placed and cooking started',
      field: 'e (wasted_unavoidable_e)',
      liveTotal: `${summary.totals.e.toLocaleString()} portions — cannot be improved (+ ${summary.totals.h.toLocaleString()} new waste h)`,
    },
    {
      item: 'Diet changes after the cut-off',
      why: 'Snapshot is frozen for the current meal cycle',
      field: 'g (wrong_unavoidable_g)',
      liveTotal: `${summary.totals.g.toLocaleString()} portions — cannot be improved`,
    },
    {
      item: 'Supplier short deliveries',
      why: 'System records them on Health 945; cannot prevent supplier shortfalls',
      field: '—',
      liveTotal: 'Tracked transparently in /receiving & /kitchen-status',
    },
    {
      item: 'Cooking, serving quality, patients\' home food',
      why: 'Physical kitchen & patient preference factors outside the software',
      field: '—',
      liveTotal: 'Outside software scope',
    },
    {
      item: 'Power or network failure',
      why: 'Paper fallback needed when hospital network or power is down',
      field: '—',
      liveTotal: 'Offline PWA deferred in v1.1.0 (DEF-005 open)',
    },
  ];

  return (
    <div className="space-y-5">
      <div className="panel-card p-5">
        <h2 className="text-xl font-bold mb-1">What the system can and cannot improve</h2>
        <p className="text-sm panel-muted">
          Linked live to the current filter: <strong>{filters.scope}</strong> · {filters.dateFrom} to {filters.dateTo} ·{' '}
          {filters.meal} · Data source: <strong>{summary.dataLabel}</strong> (n = {summary.nDays} days).
        </p>
      </div>

      <section className="panel-card overflow-x-auto">
        <table className="w-full panel-table text-sm">
          <caption className="text-left p-3 text-base font-bold text-ok">
            What DietDesk can improve (04 §5)
          </caption>
          <thead>
            <tr>
              <th>Can improve</th>
              <th>How</th>
              <th>Day-record field</th>
              <th>Live total (current filter)</th>
            </tr>
          </thead>
          <tbody>
            {canRows.map((r, i) => (
              <tr key={i}>
                <td className="font-bold">{r.item}</td>
                <td>{r.how}</td>
                <td className="font-mono text-xs">{r.field}</td>
                <td className="font-bold text-ward">{r.liveTotal}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel-card overflow-x-auto">
        <table className="w-full panel-table text-sm">
          <caption className="text-left p-3 text-base font-bold text-alert">
            What DietDesk cannot improve (structural hospital limits, 04 §5)
          </caption>
          <thead>
            <tr>
              <th>Cannot improve</th>
              <th>Why</th>
              <th>Day-record field</th>
              <th>Live total (current filter)</th>
            </tr>
          </thead>
          <tbody>
            {cannotRows.map((r, i) => (
              <tr key={i}>
                <td className="font-bold">{r.item}</td>
                <td>{r.why}</td>
                <td className="font-mono text-xs">{r.field}</td>
                <td className="font-bold">{r.liveTotal}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};
