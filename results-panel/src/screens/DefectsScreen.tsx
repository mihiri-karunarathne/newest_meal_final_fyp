import React from 'react';
import { ArrowRight } from 'lucide-react';
import { SeverityBadge, TestStatusBadge } from '../components/StatusBadge';
import { Defect } from '../types';

interface DefectsScreenProps {
  defects: Defect[];
  highlightId?: string | null;
}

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

export const DefectsScreen: React.FC<DefectsScreenProps> = ({ defects, highlightId }) => {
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
    <div className="space-y-5">
      <div className="panel-card p-5">
        <h2 className="text-xl font-bold mb-1">Defects &amp; lifecycle</h2>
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

      <div className="panel-card overflow-x-auto">
        <table className="w-full panel-table text-sm">
          <caption className="text-left p-3 text-sm panel-muted">
            Defect log (docs/testing/DEFECT_LOG.csv) — {defects.length} recorded defects
          </caption>
          <thead>
            <tr>
              <th>Defect ID</th>
              <th>Summary &amp; lifecycle</th>
              <th>Severity</th>
              <th>Found in</th>
              <th>Test Case</th>
              <th>Fix commit</th>
              <th>Re-test</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {defects.map((d) => (
              <tr
                key={d.id}
                className={highlightId === d.id ? 'bg-turmeric-light/50 dark:bg-turmeric/15' : ''}
              >
                <td className="font-bold whitespace-nowrap">{d.id}</td>
                <td className="space-y-2 min-w-[320px]">
                  <div className="font-bold">{d.summary}</div>
                  {d.rootCause && <div className="text-xs panel-muted">Root cause: {d.rootCause}</div>}
                  <LifecycleStrip d={d} />
                </td>
                <td><SeverityBadge severity={d.severity} /></td>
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
