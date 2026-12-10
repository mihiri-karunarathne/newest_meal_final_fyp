import React, { useMemo, useState } from 'react';
import { Camera, Download, ExternalLink, Film, Search, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { byLevel, TEST_LEVEL_ORDER } from '../calc/metrics';
import { ChartToggle } from '../components/ChartToggle';
import { TestStatusBadge } from '../components/StatusBadge';
import { TestCase, TestResult, TestResultsPayload, TestStatus } from '../types';

interface TestResultsScreenProps {
  testData: TestResultsPayload;
  onSelectDefect?: (defectId: string) => void;
  onOpenLimitations?: () => void;
  filterTestIds?: string[] | null;
  onClearFilterTestIds?: () => void;
}

function csvEsc(v: string | null | undefined): string {
  const s = v ?? '';
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const TestResultsScreen: React.FC<TestResultsScreenProps> = ({
  testData,
  onSelectDefect,
  onOpenLimitations,
  filterTestIds,
  onClearFilterTestIds,
}) => {
  const latestCycleId = testData.cycles[testData.cycles.length - 1]?.id ?? 'C3';
  const [selectedCycle, setSelectedCycle] = useState<string>(latestCycleId);
  const [byTypeCycle, setByTypeCycle] = useState<string>(latestCycleId);
  const [levelFilter, setLevelFilter] = useState<string>('All');
  const [storyFilter, setStoryFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [executorFilter, setExecutorFilter] = useState<string>('All');
  const [query, setQuery] = useState<string>('');
  const [detailItem, setDetailItem] = useState<{ tc: TestCase; res?: TestResult } | null>(null);

  const tcMap = useMemo(() => new Map(testData.testCases.map((tc) => [tc.id, tc])), [testData.testCases]);
  const defectById = useMemo(() => new Map(testData.defects.map((d) => [d.id, d])), [testData.defects]);
  const defectByTestId = useMemo(() => new Map(testData.defects.map((d) => [d.testCaseId, d])), [testData.defects]);
  const levels = useMemo(() => ['All', ...new Set(testData.testCases.map((t) => t.level))], [testData.testCases]);

  const byTypeSummary = useMemo(
    () => byLevel(testData.testCases, testData.results, byTypeCycle),
    [testData.testCases, testData.results, byTypeCycle],
  );

  const byTypeChartData = useMemo(() => {
    const perCycle = testData.cycles.map((c) => ({
      cycleId: c.id,
      summary: byLevel(testData.testCases, testData.results, c.id),
    }));
    return TEST_LEVEL_ORDER.map(({ key, label }) => {
      const entry: Record<string, string | number> = { type: label };
      for (const pc of perCycle) {
        const row = pc.summary.rows.find((r) => r.level === key);
        entry[pc.cycleId] = row?.passRatePct ?? 0;
        entry[`${pc.cycleId}_n`] = row?.executed ?? 0;
      }
      return entry;
    });
  }, [testData.cycles, testData.testCases, testData.results]);
  const stories = useMemo(
    () => ['All', ...[...new Set(testData.testCases.map((t) => t.story))].sort()],
    [testData.testCases],
  );

  const mediaResults = useMemo(
    () =>
      testData.results
        .filter((r) => Boolean(r.screenshotUrl || r.videoUrl))
        .map((r) => ({ res: r, tc: tcMap.get(r.testCaseId) }))
        .filter((x): x is { res: TestResult; tc: TestCase } => Boolean(x.tc)),
    [testData.results, tcMap],
  );

  const filteredSingle = useMemo(() => {
    const q = query.trim().toLowerCase();
    return testData.results
      .filter((r) => r.cycle === selectedCycle)
      .map((r) => ({ res: r, tc: tcMap.get(r.testCaseId) }))
      .filter((x): x is { res: TestResult; tc: TestCase } => Boolean(x.tc))
      .filter(({ res, tc }) => {
        if (filterTestIds && filterTestIds.length > 0 && !filterTestIds.includes(tc.id)) return false;
        if (levelFilter !== 'All' && tc.level !== levelFilter) return false;
        if (storyFilter !== 'All' && tc.story !== storyFilter) return false;
        if (statusFilter !== 'All' && res.status !== statusFilter) return false;
        if (executorFilter !== 'All' && res.executor !== executorFilter) return false;
        if (
          q &&
          !`${tc.id} ${tc.story} ${tc.scenario} ${tc.testCase} ${res.actual ?? ''}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [testData.results, selectedCycle, tcMap, levelFilter, storyFilter, statusFilter, executorFilter, query]);

  const comparisonRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byTc = new Map<string, Record<string, TestResult>>();
    for (const r of testData.results) {
      const m = byTc.get(r.testCaseId) ?? {};
      m[r.cycle] = r;
      byTc.set(r.testCaseId, m);
    }

    return testData.testCases
      .filter((tc) => {
        if (levelFilter !== 'All' && tc.level !== levelFilter) return false;
        if (storyFilter !== 'All' && tc.story !== storyFilter) return false;
        if (q && !`${tc.id} ${tc.story} ${tc.scenario} ${tc.testCase}`.toLowerCase().includes(q)) return false;
        const perCycle = byTc.get(tc.id) ?? {};
        const latest = perCycle[latestCycleId];
        if (statusFilter !== 'All' && latest?.status !== statusFilter) return false;
        if (executorFilter !== 'All' && latest?.executor !== executorFilter) return false;
        return true;
      })
      .map((tc) => {
        const perCycle = byTc.get(tc.id) ?? {};
        const s1: TestStatus | '—' = perCycle[testData.cycles[0]?.id]?.status ?? '—';
        const sLast: TestStatus | '—' = perCycle[latestCycleId]?.status ?? '—';
        let transition: 'Fixed' | 'Regression' | 'Still open' | 'Unchanged' = 'Unchanged';
        if (s1 === 'Failed' && sLast === 'Passed') transition = 'Fixed';
        else if (s1 === 'Passed' && sLast === 'Failed') transition = 'Regression';
        else if (s1 === 'Failed' && sLast === 'Failed') transition = 'Still open';
        return { tc, perCycle, transition };
      });
  }, [testData, levelFilter, storyFilter, statusFilter, executorFilter, query, latestCycleId]);

  const exportCsv = () => {
    const headers = [
      'Test Case ID', 'Release', 'Story', 'Scenario Ticket', 'Scenario', 'Test Case', 'Type',
      'Preconditions', 'Test Steps', 'Expected Result', 'Actual Result', 'Status',
      'Cycle', 'Commit', 'Run at', 'Executor', 'Defect ID', 'Evidence',
    ];
    const rows = filteredSingle.map(({ tc, res }) =>
      [
        tc.id, tc.release ?? '', tc.story, tc.scenarioTicket ?? '', tc.scenario, tc.testCase, tc.type,
        tc.preconditions ?? '', tc.steps ?? '', tc.expected, res.actual ?? '', res.status,
        res.cycle, res.commit ?? '', res.runAt, res.executor, res.defectId ?? '', res.evidence,
      ]
        .map(csvEsc)
        .join(','),
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dietdesk-test-results-${selectedCycle}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="panel-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Test results</h2>
            <p className="text-sm panel-muted">
              Real Vitest + live Playwright E2E runs against <code>https://newest-meal-final-fyp.vercel.app</code>. Click any row to inspect steps, screenshots, and screen recordings.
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
            {filterTestIds && filterTestIds.length > 0 && (
              <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-ward-light text-ward text-xs font-bold">
                Showing tests feeding outcome measure ({filterTestIds.join(', ')})
                {onClearFilterTestIds && (
                  <button
                    type="button"
                    onClick={onClearFilterTestIds}
                    className="underline min-h-0"
                  >
                    Show all
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {testData.cycles.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCycle(c.id)}
                className={`px-3.5 py-2 rounded-lg text-sm font-bold border ${
                  selectedCycle === c.id
                    ? 'bg-ward text-white border-ward'
                    : 'border-surface-border hover:border-ward'
                }`}
              >
                {c.id} ({c.commit})
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedCycle('COMPARE')}
              className={`px-3.5 py-2 rounded-lg text-sm font-bold border ${
                selectedCycle === 'COMPARE'
                  ? 'bg-ward text-white border-ward'
                  : 'border-surface-border hover:border-ward'
              }`}
            >
              Compare cycles
            </button>
            <button
              type="button"
              onClick={() => setSelectedCycle('BY_TYPE')}
              className={`px-3.5 py-2 rounded-lg text-sm font-bold border ${
                selectedCycle === 'BY_TYPE'
                  ? 'bg-ward text-white border-ward'
                  : 'border-surface-border hover:border-ward'
              }`}
            >
              By type
            </button>
            {mediaResults.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedCycle('E2E_MEDIA')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-bold border ${
                  selectedCycle === 'E2E_MEDIA'
                    ? 'bg-ward text-white border-ward'
                    : 'border-ward text-ward hover:bg-ward hover:text-white'
                }`}
              >
                <Film size={16} />
                Playwright E2E Evidence ({mediaResults.length})
              </button>
            )}
            {selectedCycle !== 'COMPARE' && selectedCycle !== 'E2E_MEDIA' && selectedCycle !== 'BY_TYPE' && (
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-surface-border font-bold text-sm hover:border-ward"
              >
                <Download size={16} />
                Export CSV
              </button>
            )}
          </div>
        </div>

        {/* One-row filter bar */}
        {selectedCycle !== 'E2E_MEDIA' && selectedCycle !== 'BY_TYPE' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <select aria-label="Filter by level" value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} className="panel-input w-full text-sm">
              {levels.map((l) => {
                const displayLabel = TEST_LEVEL_ORDER.find((item) => item.key === l)?.label ?? l;
                return (
                  <option key={l} value={l}>{l === 'All' ? 'All levels' : displayLabel}</option>
                );
              })}
            </select>
            <select aria-label="Filter by story" value={storyFilter} onChange={(e) => setStoryFilter(e.target.value)} className="panel-input w-full text-sm">
              {stories.map((s) => (
                <option key={s} value={s}>{s === 'All' ? 'All modules / stories' : s}</option>
              ))}
            </select>
            <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="panel-input w-full text-sm">
              <option value="All">All statuses</option>
              <option value="Passed">Passed</option>
              <option value="Failed">Failed</option>
              <option value="Blocked">Blocked</option>
              <option value="Not run">Not run</option>
            </select>
            <select aria-label="Filter by executor" value={executorFilter} onChange={(e) => setExecutorFilter(e.target.value)} className="panel-input w-full text-sm">
              <option value="All">All executors</option>
              <option value="Agent">Agent</option>
              <option value="Owner">Owner</option>
            </select>
            <div className="relative">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 panel-muted pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ID or text…"
                className="panel-input w-full pl-10 pr-3 text-sm"
              />
            </div>
          </div>
        )}
      </div>

      {selectedCycle === 'BY_TYPE' ? (
        <div className="space-y-6">
          <div className="panel-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold">Tests by type — Cycle {byTypeCycle}</h3>
                <p className="text-xs panel-muted">
                  Pass rate uses executed tests only (passed + failed = {byTypeSummary.all.executed}). Click any type row to filter the main test table to that level.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {testData.cycles.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setByTypeCycle(c.id)}
                    className={`px-3 py-1.5 rounded-lg text-sm font-bold border ${
                      byTypeCycle === c.id ? 'bg-ward text-white border-ward' : 'border-surface-border'
                    }`}
                  >
                    {c.id}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full panel-table text-sm">
                <caption className="text-left pb-2 text-xs panel-muted">
                  Cycle {byTypeCycle} totals by test level (n = {byTypeSummary.all.total} cases; {byTypeSummary.all.executed} executed).
                </caption>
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
                  {byTypeSummary.rows.map((r) => (
                    <tr
                      key={r.level}
                      onClick={() => {
                        setLevelFilter(r.level);
                        setSelectedCycle(byTypeCycle);
                      }}
                      className="cursor-pointer hover:bg-[var(--surface-alt)]"
                    >
                      <td className="font-bold text-ward underline">{r.label}</td>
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
                    <td>{byTypeSummary.all.total}</td>
                    <td className="text-ok">{byTypeSummary.all.passed}</td>
                    <td className={byTypeSummary.all.failed > 0 ? 'text-alert' : ''}>{byTypeSummary.all.failed}</td>
                    <td>{byTypeSummary.all.blocked}</td>
                    <td>{byTypeSummary.all.notRun}</td>
                    <td>
                      {byTypeSummary.all.passRatePct !== null
                        ? `${byTypeSummary.all.passRatePct.toFixed(1)}% (${byTypeSummary.all.passed}/${byTypeSummary.all.executed})`
                        : 'Not run'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <ChartToggle
            title="Pass rate by test type across cycles (%)"
            caption={`Source: test-results.json (Vitest + Playwright) · Pass rate uses executed tests only (C3 executed per type: ${byTypeSummary.rows.map((r) => `${r.label} n=${r.executed}`).join(', ')}).`}
            tableCaption="Pass rate by type across C1, C2, and C3"
            headers={['Type', ...testData.cycles.map((c) => `${c.id} (%)`)]}
            rows={byTypeChartData.map((r) => [
              String(r.type),
              ...testData.cycles.map((c) => (Number(r[`${c.id}_n`]) > 0 ? `${r[c.id]}% (n=${r[`${c.id}_n`]})` : 'Not run')),
            ])}
          >
            <div className="h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byTypeChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="type" stroke="var(--ink)" interval={0} angle={-10} textAnchor="end" height={55} />
                  <YAxis domain={[0, 100]} unit="%" stroke="var(--ink)" />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }} />
                  <Legend />
                  <Bar dataKey="C1" name="C1 (Baseline)" fill="#C98F0A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="C2" name="C2 (Vitest)" fill="#55706A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="C3" name="C3 (Vitest + E2E)" fill="#1F6B57" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartToggle>
        </div>
      ) : selectedCycle === 'E2E_MEDIA' ? (
        <div className="space-y-4">
          <div className="panel-card p-4 border-l-4 border-l-ward text-sm">
            <strong>Live Playwright E2E Screenshots &amp; Screen Recordings</strong> — executed against deployed Vercel URL{' '}
            <code>https://newest-meal-final-fyp.vercel.app</code> using Playwright Chromium (<code>tests/e2e/specs/dietdesk-e2e.spec.ts</code>). Media stored in{' '}
            <code>results-panel/public/e2e-evidence/</code>.
          </div>

          <div className="grid grid-cols-1 min-[1100px]:grid-cols-2 gap-6">
            {mediaResults.map(({ tc, res }) => (
              <article key={`${tc.id}-${res.cycle}`} className="panel-card p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-ward">
                      {tc.id} · {tc.story} · Cycle {res.cycle}
                    </div>
                    <h3 className="text-base font-bold">{tc.testCase}</h3>
                  </div>
                  <TestStatusBadge status={res.status} />
                </div>

                <p className="text-xs panel-muted">
                  Duration: {res.durationMs ? `${(res.durationMs / 1000).toFixed(1)}s` : '—'} · Commit <code>{res.commit}</code> · {res.actual}
                </p>

                {res.status === 'Failed' && res.plainDescription && (
                  <div className="p-3 rounded-lg bg-turmeric-light/60 dark:bg-turmeric/15 border border-turmeric/40 text-xs space-y-1">
                    <div className="font-bold">What this means</div>
                    <p>{res.plainDescription}</p>
                    {res.howToSee && <p className="panel-muted"><strong>What you see:</strong> {res.howToSee}</p>}
                  </div>
                )}

                {res.screenshotUrl && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold panel-muted">
                      <span className="inline-flex items-center gap-1"><Camera size={14} /> Full-page screenshot</span>
                      <a
                        href={res.screenshotUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-ward underline min-h-0"
                      >
                        Open full size <ExternalLink size={12} />
                      </a>
                    </div>
                    <a href={res.screenshotUrl} target="_blank" rel="noreferrer" className="block min-h-0">
                      <img
                        src={res.screenshotUrl}
                        alt={`Playwright screenshot for ${tc.id}: ${tc.testCase}`}
                        loading="lazy"
                        className="w-full max-h-60 object-cover object-top rounded-lg border border-surface-border"
                      />
                    </a>
                  </div>
                )}

                {res.videoUrl && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold panel-muted">
                      <span className="inline-flex items-center gap-1"><Film size={14} /> Screen recording (.webm)</span>
                      <a
                        href={res.videoUrl}
                        download={`${tc.id}-recording.webm`}
                        className="text-ward underline min-h-0"
                      >
                        Download video
                      </a>
                    </div>
                    <video
                      controls
                      preload="metadata"
                      className="w-full rounded-lg border border-surface-border bg-black"
                      src={res.videoUrl}
                    >
                      Your browser does not support embedded WebM playback.
                    </video>
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      ) : selectedCycle === 'COMPARE' ? (
        <div className="panel-card table-scroll-card">
          <table className="w-full panel-table panel-table-sticky text-sm">
            <caption className="text-left p-4 text-sm panel-muted">
              Cycle-by-cycle status comparison ({comparisonRows.length} cases;{' '}
              {comparisonRows.filter((r) => r.transition === 'Fixed').length} Failed → Passed,{' '}
              {comparisonRows.filter((r) => r.transition === 'Still open').length} Failed → Failed).
            </caption>
            <thead>
              <tr>
                <th className="sticky-col whitespace-nowrap">Test Case ID</th>
                <th className="whitespace-nowrap">Story</th>
                <th className="min-w-[240px]">Test Case</th>
                {testData.cycles.map((c) => (
                  <th key={c.id} className="whitespace-nowrap">{c.id} ({c.commit})</th>
                ))}
                <th className="whitespace-nowrap">Change</th>
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map(({ tc, perCycle, transition }) => {
                const rowBg =
                  transition === 'Fixed'
                    ? 'bg-ok-light/50 dark:bg-ok/10'
                    : transition === 'Regression' || transition === 'Still open'
                      ? 'bg-alert-light/40 dark:bg-alert/10'
                      : '';
                return (
                  <tr
                    key={tc.id}
                    className={`cursor-pointer hover:bg-[var(--surface-alt)] ${rowBg}`}
                    onClick={() => setDetailItem({ tc, res: perCycle[latestCycleId] })}
                  >
                    <td className="sticky-col font-bold whitespace-nowrap">{tc.id}</td>
                    <td className="whitespace-nowrap">{tc.story}</td>
                    <td className="min-w-[240px] whitespace-normal">{tc.testCase}</td>
                    {testData.cycles.map((c) => (
                      <td key={c.id} className="whitespace-nowrap">
                        {perCycle[c.id] ? <TestStatusBadge status={perCycle[c.id].status} /> : <span className="panel-muted">—</span>}
                      </td>
                    ))}
                    <td className="font-bold whitespace-nowrap">
                      {transition === 'Fixed' && <span className="text-ok">Failed → Passed</span>}
                      {transition === 'Regression' && <span className="text-alert">Passed → Failed</span>}
                      {transition === 'Still open' && <span className="text-alert">Failed → Failed (open)</span>}
                      {transition === 'Unchanged' && <span className="panel-muted">Unchanged</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="panel-card table-scroll-card">
          <table className="w-full panel-table panel-table-sticky text-sm">
            <caption className="text-left p-4 text-sm panel-muted">
              Showing {filteredSingle.length} test results for cycle {selectedCycle}. Click any row to inspect steps, screenshots, and video recordings.
            </caption>
            <thead>
              <tr>
                <th className="sticky-col whitespace-nowrap">ID</th>
                <th className="whitespace-nowrap">Story</th>
                <th className="min-w-[180px]">Scenario</th>
                <th className="min-w-[220px]">Test Case</th>
                <th className="whitespace-nowrap">Type</th>
                <th className="min-w-[220px]">Expected</th>
                <th className="min-w-[240px]">Actual</th>
                <th className="whitespace-nowrap">Status</th>
                <th className="whitespace-nowrap">Cycle</th>
                <th className="whitespace-nowrap">Commit</th>
                <th className="whitespace-nowrap">Run at</th>
                <th className="whitespace-nowrap">Defect</th>
                <th className="min-w-[180px]">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {filteredSingle.map(({ tc, res }) => (
                <tr
                  key={`${tc.id}-${res.cycle}`}
                  className="cursor-pointer hover:bg-[var(--surface-alt)]"
                  onClick={() => setDetailItem({ tc, res })}
                >
                  <td className="sticky-col font-bold whitespace-nowrap">
                    <div>{tc.id}</div>
                    {(res.screenshotUrl || res.videoUrl) && (
                      <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-ward-light text-ward text-[11px] font-bold">
                        <Film size={11} /> Shot + Video
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">{tc.story}</td>
                  <td className="min-w-[180px] whitespace-normal">{tc.scenario}</td>
                  <td className="min-w-[220px] whitespace-normal">{tc.testCase}</td>
                  <td className="whitespace-nowrap">{tc.type}</td>
                  <td className="min-w-[220px] whitespace-normal">{tc.expected}</td>
                  <td className="min-w-[240px] whitespace-normal">{res.actual}</td>
                  <td className="whitespace-nowrap"><TestStatusBadge status={res.status} /></td>
                  <td className="whitespace-nowrap">{res.cycle}</td>
                  <td className="whitespace-nowrap"><code>{res.commit}</code></td>
                  <td className="whitespace-nowrap">{res.runAt.slice(0, 16).replace('T', ' ')}</td>
                  <td className="whitespace-nowrap">
                    {res.defectId ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectDefect?.(res.defectId!);
                        }}
                        className="text-alert underline font-bold min-h-0"
                      >
                        {res.defectId}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="text-xs font-mono min-w-[180px] whitespace-normal">{res.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Side drawer for test case detail + live Playwright screenshot & video */}
      {detailItem && (
        <div
          className="fixed inset-0 z-30 bg-black/40 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={`Details for ${detailItem.tc.id}`}
          onClick={() => setDetailItem(null)}
        >
          <div
            className="w-full md:w-[45vw] md:min-w-[520px] bg-[var(--surface)] h-full overflow-y-auto p-6 space-y-6 border-l border-surface-border shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-ward">{detailItem.tc.id} · {detailItem.tc.level}</div>
                <h3 className="text-lg font-bold">{detailItem.tc.testCase}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="p-2 rounded-lg border border-surface-border"
                aria-label="Close detail panel"
              >
                <X size={18} />
              </button>
            </div>

            {detailItem.res && (
              <div className="flex flex-wrap items-center gap-2">
                <TestStatusBadge status={detailItem.res.status} />
                <span className="text-sm panel-muted">
                  Cycle {detailItem.res.cycle} · Commit <code>{detailItem.res.commit}</code> · {detailItem.res.executor}
                </span>
              </div>
            )}

            {/* C-5: Plain-language "What this means" box above existing content for Failed rows */}
            {detailItem.res?.status === 'Failed' && (detailItem.res.plainDescription || detailItem.res.howToSee) && (
              <div className="p-4 rounded-lg bg-turmeric-light/60 dark:bg-turmeric/15 border border-turmeric/50 text-sm space-y-1.5">
                <div className="font-bold text-[#7d5700] dark:text-[#f6cb5a]">What this means</div>
                {detailItem.res.plainDescription && <p>{detailItem.res.plainDescription}</p>}
                {detailItem.res.howToSee && (
                  <p className="text-xs panel-muted">
                    <strong>What the evidence shows:</strong> {detailItem.res.howToSee}
                  </p>
                )}
              </div>
            )}

            {detailItem.res?.screenshotUrl && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold panel-muted">
                  <span className="inline-flex items-center gap-1">
                    <Camera size={14} />{' '}
                    {detailItem.res.evidenceKind === 'card'
                      ? 'No screen for this test — result card from the test run'
                      : 'Live Playwright screenshot'}
                  </span>
                  <a
                    href={detailItem.res.screenshotUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-ward underline min-h-0"
                  >
                    Open full size <ExternalLink size={12} />
                  </a>
                </div>
                <img
                  src={detailItem.res.screenshotUrl}
                  alt={`Evidence for ${detailItem.tc.id}`}
                  className="w-full rounded-lg border border-surface-border"
                />
              </div>
            )}

            {detailItem.res?.videoUrl && detailItem.res.evidenceKind !== 'card' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold panel-muted">
                  <span className="inline-flex items-center gap-1"><Film size={14} /> Live Playwright screen recording (.webm)</span>
                  <a
                    href={detailItem.res.videoUrl}
                    download={`${detailItem.tc.id}-recording.webm`}
                    className="text-ward underline min-h-0"
                  >
                    Download video
                  </a>
                </div>
                <video
                  controls
                  preload="metadata"
                  className="w-full rounded-lg border border-surface-border bg-black"
                  src={detailItem.res.videoUrl}
                />
              </div>
            )}

            {/* C-5: Before fix (C1) / After fix (C3) pair for closed defects */}
            {(() => {
              const linkedDef =
                (detailItem.res?.defectId ? defectById.get(detailItem.res.defectId) : undefined) ||
                defectByTestId.get(detailItem.tc.id);
              if (!linkedDef || linkedDef.status !== 'Closed' || (!linkedDef.beforeEvidence && !linkedDef.afterEvidence)) {
                return null;
              }
              return (
                <div className="space-y-2 border-t border-surface-border pt-3">
                  <div className="text-xs font-bold panel-muted">
                    Closed defect {linkedDef.id} — Before fix ({linkedDef.foundInCycle}) vs After fix (C3)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {linkedDef.beforeEvidence && (
                      <div className="border border-surface-border rounded-lg p-2 space-y-1">
                        <div className="text-xs font-bold text-alert">Before fix ({linkedDef.foundInCycle})</div>
                        <a href={linkedDef.beforeEvidence} target="_blank" rel="noreferrer" className="block min-h-0">
                          <img src={linkedDef.beforeEvidence} alt={`Before fix for ${linkedDef.id}`} className="w-full rounded border border-surface-border" />
                        </a>
                      </div>
                    )}
                    {linkedDef.afterEvidence && (
                      <div className="border border-surface-border rounded-lg p-2 space-y-1">
                        <div className="text-xs font-bold text-ok">After fix (C3)</div>
                        <a href={linkedDef.afterEvidence} target="_blank" rel="noreferrer" className="block min-h-0">
                          <img src={linkedDef.afterEvidence} alt={`After fix for ${linkedDef.id}`} className="w-full rounded border border-surface-border" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            <dl className="space-y-3 text-sm">
              <div>
                <dt className="font-bold panel-muted">Story &amp; requirement ticket</dt>
                <dd>{detailItem.tc.story} ({detailItem.tc.scenarioTicket || '—'})</dd>
              </div>
              <div>
                <dt className="font-bold panel-muted">Preconditions</dt>
                <dd>{detailItem.tc.preconditions || '—'}</dd>
              </div>
              <div>
                <dt className="font-bold panel-muted">Test steps</dt>
                <dd>{detailItem.tc.steps || '—'}</dd>
              </div>
              <div>
                <dt className="font-bold panel-muted">Expected result</dt>
                <dd>{detailItem.tc.expected}</dd>
              </div>
              {detailItem.res && (
                <>
                  <div>
                    <dt className="font-bold panel-muted">Actual result</dt>
                    <dd className="p-3 rounded-lg bg-[var(--surface-alt)] font-mono text-xs">{detailItem.res.actual}</dd>
                  </div>
                  <div>
                    <dt className="font-bold panel-muted">Evidence</dt>
                    <dd className="font-mono text-xs">{detailItem.res.evidence}</dd>
                  </div>
                </>
              )}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
};
