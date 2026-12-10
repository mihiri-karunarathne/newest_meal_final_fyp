import React from 'react';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { defectCounts, TEST_LEVEL_ORDER } from '../calc/metrics';
import { ChartToggle } from '../components/ChartToggle';
import { SeverityBadge, TestStatusBadge } from '../components/StatusBadge';
import { Defect, DefectCategory, TestCase } from '../types';

interface DefectsScreenProps {
  defects: Defect[];
  testCases: TestCase[];
  highlightId?: string | null;
}

const CategoryBadge: React.FC<{ category?: DefectCategory }> = ({ category }) => {
  const label = category || 'Defect';
  const cls =
    label === 'Defect'
      ? 'bg-alert-light text-alert border-alert/40 dark:bg-alert/20 dark:text-[#ff9c96]'
      : label === 'Deferred'
        ? 'bg-turmeric-light text-[#7d5700] border-turmeric/40 dark:bg-turmeric/20 dark:text-[#f6cb5a]'
        : 'bg-[var(--surface-alt)] panel-muted border-surface-border';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
};

const LifecycleStrip: React.FC<{ d: Defect }> = ({ d }) => {
  const steps = [
    { label: `Open (${d.foundInCycle})`, done: true, tone: 'alert' },
    {
      label: d.fixCommit ? `Fixed (${d.fixCommit})` : 'Pending fix',
      done: Boolean(d.fixCommit),
      tone: d.fixCommit ? 'ward' : 'muted',
    },
    {
      label: d.retestResult ? `Re-test ${d.retestResult.toLowerCase()} (${d.retestCycle})` : 'Not re-tested',
      done: d.retestResult === 'Passed',
      tone: d.retestResult === 'Passed' ? 'ok' : d.retestResult === 'Failed' ? 'alert' : 'muted',
    },
    {
      label: d.status,
      done: d.status === 'Closed',
      tone: d.status === 'Closed' ? 'ok' : 'alert',
    },
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {steps.map((s, idx) => {
        const cls =
          s.tone === 'ok'
            ? 'bg-ok-light text-ok border-ok/30 dark:bg-ok/20 dark:text-[#7ee0a3]'
            : s.tone === 'ward'
              ? 'bg-ward-light text-ward border-ward/30 dark:bg-ward/20 dark:text-[#7ad6be]'
              : s.tone === 'alert'
                ? 'bg-alert-light text-alert border-alert/30 dark:bg-alert/20 dark:text-[#ff9c96]'
                : 'bg-[var(--surface-alt)] panel-muted border-surface-border';
        return (
          <React.Fragment key={idx}>
            <span className={`px-2 py-0.5 rounded border font-bold ${cls}`}>{s.label}</span>
            {idx < steps.length - 1 && <ArrowRight size={14} className="panel-muted" />}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export const DefectsScreen: React.FC<DefectsScreenProps> = ({ defects, testCases, highlightId }) => {
  const dc = defectCounts(defects, testCases);
  const sevCounts = {
    Critical: defects.filter((d) => d.severity === 'Critical').length,
    High: defects.filter((d) => d.severity === 'High').length,
    Medium: defects.filter((d) => d.severity === 'Medium').length,
    Low: defects.filter((d) => d.severity === 'Low').length,
  };
  const statusCounts = {
    Open: defects.filter((d) => d.status === 'Open').length,
    Closed: defects.filter((d) => d.status === 'Closed').length,
    Reopened: defects.filter((d) => d.status === 'Reopened').length,
  };

  return (
    <div className="space-y-6">
      <div className="panel-card p-6">
        <h2 className="text-xl font-bold mb-2">Defects &amp; lifecycle</h2>
        <p className="text-sm panel-muted">
          Every defect stems from a real automated failure observed in Cycle C1 (commit <code>7bbde68</code>). Four were fixed in commit <code>739b202</code> and verified passed in C2; one remains honestly open (PWA deferred in v1.1.0).
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mt-4">
          {Object.entries(sevCounts).map(([k, v]) => (
            <div key={k} className="p-3 rounded-lg bg-[var(--surface-alt)]">
              <div className="text-xs panel-muted font-bold">{k}</div>
              <div className="text-2xl font-bold">{v}</div>
            </div>
          ))}
          {Object.entries(statusCounts).map(([k, v]) => (
            <div key={k} className="p-3 rounded-lg border border-surface-border">
              <div className="text-xs panel-muted font-bold">Status: {k}</div>
              <div className="text-2xl font-bold">{v}</div>
            </div>
          ))}
        </div>
      </div>

      {/* C-2: Severity x Status matrix, Category x Severity, Module & Level breakdowns, and Severity chart */}
      <div className="grid grid-cols-1 min-[1100px]:grid-cols-2 gap-6">
        <section className="panel-card p-6 overflow-x-auto">
          <h3 className="text-lg font-bold mb-2">Severity × status matrix</h3>
          <table className="w-full panel-table text-sm">
            <caption className="text-left pb-2 text-xs panel-muted">
              Every row and column sums to all {dc.total} entries in DEFECT_LOG.csv (includes Fixed awaiting re-test).
            </caption>
            <thead>
              <tr>
                <th>Severity</th>
                <th>Open</th>
                <th>Fixed awaiting re-test</th>
                <th>Closed</th>
                <th>Reopened</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {dc.severityStatusMatrix.map((row) => (
                <tr key={row.severity} className={row.severity === 'Total' ? 'bg-[var(--surface-alt)] font-bold' : ''}>
                  <td className="font-bold">{row.severity}</td>
                  <td>{row.open}</td>
                  <td>{row.fixedAwaitingRetest}</td>
                  <td>{row.closed}</td>
                  <td>{row.reopened}</td>
                  <td className="font-bold">{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel-card p-6 overflow-x-auto">
          <h3 className="text-lg font-bold mb-2">Category × severity</h3>
          <table className="w-full panel-table text-sm">
            <caption className="text-left pb-2 text-xs panel-muted">
              Splits baseline feature gaps and deferred scope from wrong-behaviour defects ({dc.total} total).
            </caption>
            <thead>
              <tr>
                <th>Category</th>
                <th>Critical</th>
                <th>High</th>
                <th>Medium</th>
                <th>Low</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {dc.categorySeverityTable.map((row) => (
                <tr key={row.category} className={row.category === 'Total' ? 'bg-[var(--surface-alt)] font-bold' : ''}>
                  <td className="font-bold">{row.category}</td>
                  <td>{row.critical}</td>
                  <td>{row.high}</td>
                  <td>{row.medium}</td>
                  <td>{row.low}</td>
                  <td className="font-bold">{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <div className="grid grid-cols-1 min-[1100px]:grid-cols-3 gap-6">
        <section className="panel-card p-6 overflow-x-auto">
          <h3 className="text-base font-bold mb-2">By module (Story)</h3>
          <table className="w-full panel-table text-sm">
            <caption className="sr-only">Defects grouped by module</caption>
            <thead>
              <tr>
                <th>Module</th>
                <th>Count</th>
                <th>Severities</th>
              </tr>
            </thead>
            <tbody>
              {dc.byModule.map((m) => (
                <tr key={m.module}>
                  <td className="font-bold">{m.module}</td>
                  <td>{m.count}</td>
                  <td className="text-xs panel-muted">{m.severities}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel-card p-6 overflow-x-auto">
          <h3 className="text-base font-bold mb-2">By test level that found it</h3>
          <table className="w-full panel-table text-sm">
            <caption className="sr-only">Defects grouped by test level</caption>
            <thead>
              <tr>
                <th>Test level</th>
                <th>Count</th>
              </tr>
            </thead>
            <tbody>
              {dc.byFoundLevel.map((l) => {
                const displayLabel = TEST_LEVEL_ORDER.find((item) => item.key === l.level)?.label ?? l.level;
                return (
                  <tr key={l.level}>
                    <td className="font-bold">{displayLabel}</td>
                    <td>{l.count}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <ChartToggle
          title="Defects by severity"
          caption={`Source: docs/testing/DEFECT_LOG.csv (n = ${dc.total} entries across all categories).`}
          tableCaption="Defect count by severity"
          headers={['Severity', 'Count']}
          rows={dc.bySeverity.map((s) => [s.severity, s.count])}
        >
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dc.bySeverity}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="severity" stroke="var(--ink)" />
                <YAxis allowDecimals={false} stroke="var(--ink)" />
                <Tooltip contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }} />
                <Bar dataKey="count" name="Defects" fill="#B3261E" radius={[6, 6, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartToggle>
      </div>

      <div className="panel-card table-scroll-card">
        <table className="w-full panel-table panel-table-sticky text-sm">
          <caption className="text-left p-4 text-sm panel-muted">
            Defect log (docs/testing/DEFECT_LOG.csv) — {defects.length} recorded defects
          </caption>
          <thead>
            <tr>
              <th className="sticky-col whitespace-nowrap">Defect ID</th>
              <th className="min-w-[340px]">Summary &amp; lifecycle</th>
              <th className="whitespace-nowrap">Severity</th>
              <th className="whitespace-nowrap">Found in</th>
              <th className="whitespace-nowrap">Test Case</th>
              <th className="whitespace-nowrap">Fix commit</th>
              <th className="whitespace-nowrap">Re-test</th>
              <th className="whitespace-nowrap">Status</th>
            </tr>
          </thead>
          <tbody>
            {defects.map((d) => (
              <tr
                key={d.id}
                className={highlightId === d.id ? 'bg-turmeric-light/50 dark:bg-turmeric/15' : ''}
              >
                <td className="sticky-col font-bold whitespace-nowrap">{d.id}</td>
                <td className="space-y-2 min-w-[320px]">
                  <div className="font-bold">{d.summary}</div>
                  {d.plainDescription && (
                    <div className="text-xs p-2.5 rounded-lg bg-turmeric-light/50 dark:bg-turmeric/15 border border-turmeric/30">
                      <strong>What this means:</strong> {d.plainDescription}
                      {d.howToSee && <div className="mt-1 panel-muted">{d.howToSee}</div>}
                    </div>
                  )}
                  {d.rootCause && <div className="text-xs panel-muted">Root cause: {d.rootCause}</div>}
                  <LifecycleStrip d={d} />
                  {(d.beforeEvidence || d.afterEvidence) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {d.beforeEvidence && (
                        <div className="border border-surface-border rounded-lg p-2 bg-[var(--surface)]">
                          <div className="flex items-center justify-between text-[11px] font-bold text-alert mb-1">
                            <span>{d.status === 'Closed' ? 'Before fix (C1)' : 'Current failure evidence'}</span>
                            <a href={d.beforeEvidence} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-ward underline min-h-0">
                              Open <ExternalLink size={11} />
                            </a>
                          </div>
                          <img src={d.beforeEvidence} alt={`Before evidence for ${d.id}`} loading="lazy" className="w-full max-h-36 object-cover object-top rounded border border-surface-border" />
                        </div>
                      )}
                      {d.afterEvidence && (
                        <div className="border border-surface-border rounded-lg p-2 bg-[var(--surface)]">
                          <div className="flex items-center justify-between text-[11px] font-bold text-ok mb-1">
                            <span>After fix (C3 verified)</span>
                            <a href={d.afterEvidence} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-ward underline min-h-0">
                              Open <ExternalLink size={11} />
                            </a>
                          </div>
                          <img src={d.afterEvidence} alt={`After fix evidence for ${d.id}`} loading="lazy" className="w-full max-h-36 object-cover object-top rounded border border-surface-border" />
                        </div>
                      )}
                    </div>
                  )}
                </td>
                <td>
                  <div className="flex flex-col items-start gap-1.5">
                    <SeverityBadge severity={d.severity} />
                    <CategoryBadge category={d.category} />
                  </div>
                </td>
                <td>{d.foundInCycle}</td>
                <td className="font-bold whitespace-nowrap">{d.testCaseId}</td>
                <td><code>{d.fixCommit || '—'}</code></td>
                <td>
                  {d.retestResult ? (
                    <div className="space-y-1">
                      <TestStatusBadge status={d.retestResult} />
                      <div className="text-xs panel-muted">{d.retestCycle}</div>
                    </div>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="font-bold">{d.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
