import fs from 'node:fs';
import path from 'node:path';

interface CsvRow {
  [key: string]: string;
}

function parseCsv(content: string): CsvRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const text = content.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      continue;
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj: CsvRow = {};
    headers.forEach((h, idx) => {
      obj[h] = (r[idx] ?? '').trim();
    });
    return obj;
  });
}

function csvEscape(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

interface VitestAssertion {
  title: string;
  fullName: string;
  status: 'passed' | 'failed' | 'pending' | 'skipped' | 'todo';
  duration?: number | null;
  failureMessages?: string[];
}

interface VitestFileResult {
  name: string;
  assertionResults: VitestAssertion[];
}

interface VitestReport {
  startTime: number;
  testResults: VitestFileResult[];
}

const TITLE_FALLBACK_MAP: Array<{ match: RegExp; id: string }> = [
  { match: /^Checks monthly limits and over-limit validation/i, id: 'TC-LIM-01' },
  { match: /^Enforces separation of duties/i, id: 'TC-SEP-01' },
  { match: /^Checks ward tally and roundUpToStep/i, id: 'TC-TAL-01' },
];

function extractTestCaseId(title: string): string | null {
  const explicit = title.match(/^((?:TC|NEW)-[A-Z]+-\d{2})\b/);
  if (explicit) return explicit[1];
  for (const rule of TITLE_FALLBACK_MAP) {
    if (rule.match.test(title)) return rule.id;
  }
  return null;
}

function defectForTestCase(testCaseId: string, status: string): string | null {
  if (status !== 'Failed') return null;
  if (/^NEW-LIM-(0[1-8]|14)$/.test(testCaseId)) return 'DEF-001';
  if (/^NEW-LIM-(09|10|11|12)$/.test(testCaseId)) return 'DEF-002';
  if (/^NEW-SUB-/.test(testCaseId)) return 'DEF-003';
  if (/^NEW-KIT-/.test(testCaseId)) return 'DEF-004';
  if (/^NEW-PWA-/.test(testCaseId)) return 'DEF-005';
  return null;
}

function cleanFailureMessage(messages?: string[]): string {
  if (!messages || messages.length === 0) return 'Test assertion failed';
  const firstLine = messages[0]
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('at '));
  return (firstLine || messages[0]).slice(0, 260);
}

const ROOT = process.cwd();
const CATALOGUE_PATH = path.join(ROOT, 'docs', 'testing', 'TEST_CATALOGUE.csv');
const DEFECT_LOG_PATH = path.join(ROOT, 'docs', 'testing', 'DEFECT_LOG.csv');
const MANUAL_PATH = path.join(ROOT, 'docs', 'testing', 'MANUAL_RESULTS.csv');
const OUT_JSON_PATH = path.join(ROOT, 'results-panel', 'data', 'test-results.json');
const OUT_CSV_PATH = path.join(ROOT, 'docs', 'testing', 'TEST_RESULTS.csv');

const CYCLE_META = [
  {
    id: 'C1',
    label: 'C1 — Baseline (v1.0.0 before new additions)',
    commit: '7bbde68',
    release: 'v1.0.0',
    environment: 'Local Node.js / Vitest 3.2.7 (isolated git worktree at 7bbde68)',
    notes: 'Baseline run before v1.1.0 budget limits, Schedule 1 substitutes, and read-only kitchen status were added.',
    reportPath: path.join(ROOT, 'test-runs', 'C1', 'vitest-results.json'),
    evidenceRel: 'test-runs/C1/vitest-results.json',
  },
  {
    id: 'C2',
    label: 'C2 — Feature + Fix (v1.1.0 current)',
    commit: '3a4f5a4',
    release: 'v1.1.0',
    environment: 'Local Node.js / Vitest 3.2.7 (branch feat/testing-and-results-panel against v1.1.0 code)',
    notes: 'Full automated suite after commit 739b202 added budget caps, substitutes, and /kitchen-status; PWA intentionally deferred.',
    reportPath: path.join(ROOT, 'test-runs', 'C2', 'vitest-results.json'),
    evidenceRel: 'test-runs/C2/vitest-results.json',
  },
];

function main() {
  const catalogueRows = parseCsv(fs.readFileSync(CATALOGUE_PATH, 'utf-8'));
  const defectRows = parseCsv(fs.readFileSync(DEFECT_LOG_PATH, 'utf-8'));
  const manualRows = fs.existsSync(MANUAL_PATH) ? parseCsv(fs.readFileSync(MANUAL_PATH, 'utf-8')) : [];

  const testCases = catalogueRows.map((r) => ({
    id: r['Test Case ID'],
    release: r['Release'],
    story: r['Story'],
    scenarioTicket: r['Scenario Ticket'],
    scenario: r['Scenario'],
    testCase: r['Test Case'],
    type: r['Type'],
    level: r['Level'] as 'Unit' | 'Integration' | 'API' | 'E2E' | 'Manual' | 'Non-functional',
    preconditions: r['Preconditions'],
    steps: r['Test Steps'],
    expected: r['Expected Result'],
    automated: r['Automated (Y/N)'].toUpperCase() === 'Y',
    testFile: r['Test file'],
  }));

  const catalogueMap = new Map(testCases.map((tc) => [tc.id, tc]));

  const cycles: Array<{
    id: string;
    label: string;
    commit: string;
    release: string;
    startedAt: string;
    environment: string;
    notes: string;
  }> = [];

  const results: Array<{
    testCaseId: string;
    cycle: string;
    status: 'Passed' | 'Failed' | 'Blocked' | 'Not run';
    actual: string;
    commit: string;
    runAt: string;
    executor: 'Agent' | 'Owner';
    defectId: string | null;
    evidence: string;
    durationMs?: number;
  }> = [];

  for (const cm of CYCLE_META) {
    if (!fs.existsSync(cm.reportPath)) {
      throw new Error(`Missing runner JSON for ${cm.id}: ${cm.reportPath}`);
    }
    const report = JSON.parse(fs.readFileSync(cm.reportPath, 'utf-8')) as VitestReport;
    const runAtIso = new Date(report.startTime || Date.now()).toISOString();

    cycles.push({
      id: cm.id,
      label: cm.label,
      commit: cm.commit,
      release: cm.release,
      startedAt: runAtIso,
      environment: cm.environment,
      notes: cm.notes,
    });

    const seenInCycle = new Set<string>();

    for (const fileRes of report.testResults) {
      for (const assertion of fileRes.assertionResults) {
        const tcId = extractTestCaseId(assertion.title);
        if (!tcId || !catalogueMap.has(tcId)) continue;
        if (seenInCycle.has(tcId)) continue;
        seenInCycle.add(tcId);

        const status: 'Passed' | 'Failed' | 'Blocked' | 'Not run' =
          assertion.status === 'passed'
            ? 'Passed'
            : assertion.status === 'failed'
              ? 'Failed'
              : 'Not run';

        const actual =
          status === 'Passed'
            ? `As expected — ${assertion.title}`
            : cleanFailureMessage(assertion.failureMessages);

        results.push({
          testCaseId: tcId,
          cycle: cm.id,
          status,
          actual,
          commit: cm.commit,
          runAt: runAtIso,
          executor: 'Agent',
          defectId: defectForTestCase(tcId, status),
          evidence: cm.evidenceRel,
          durationMs: Math.round(assertion.duration ?? 0),
        });
      }
    }

    // DB-dependent pre-existing integration tests in tests/integration/db-and-workflows.test.ts
    for (const dbTcId of ['TC-DAY-01', 'TC-DAY-02', 'TC-REM-01']) {
      if (catalogueMap.has(dbTcId) && !seenInCycle.has(dbTcId)) {
        seenInCycle.add(dbTcId);
        results.push({
          testCaseId: dbTcId,
          cycle: cm.id,
          status: 'Blocked',
          actual: 'Blocked: local PostgreSQL Docker container was stopped on host during offline Vitest run (never marked Passed without live DB execution).',
          commit: cm.commit,
          runAt: runAtIso,
          executor: 'Agent',
          defectId: null,
          evidence: 'tests/integration/db-and-workflows.test.ts (DB offline)',
        });
      }
    }
  }

  // Merge manual owner rows (never filled in by agent; kept as Not run until owner runs them)
  const latestCycle = cycles[cycles.length - 1];
  for (const mr of manualRows) {
    const tcId = mr['Test Case ID'];
    if (!tcId || !catalogueMap.has(tcId)) continue;
    const statusRaw = mr['Status'] || 'Not run';
    const status = (['Passed', 'Failed', 'Blocked', 'Not run'].includes(statusRaw)
      ? statusRaw
      : 'Not run') as 'Passed' | 'Failed' | 'Blocked' | 'Not run';
    results.push({
      testCaseId: tcId,
      cycle: mr['Cycle'] || latestCycle.id,
      status,
      actual: mr['Actual Result'] || (mr['Notes'] ? `Not run — ${mr['Notes']}` : 'Not run (awaiting owner manual execution)'),
      commit: mr['Commit'] || latestCycle.commit,
      runAt: mr['Executed at'] || latestCycle.startedAt,
      executor: 'Owner',
      defectId: /^NEW-PWA-/.test(tcId) ? 'DEF-005' : null,
      evidence: mr['Screenshot file'] || 'docs/testing/MANUAL_RESULTS.csv',
    });
  }

  const defects = defectRows.map((d) => ({
    id: d['Defect ID'],
    testCaseId: d['Test Case ID'],
    summary: d['Summary'],
    stepsToReproduce: d['Steps to reproduce'],
    expected: d['Expected'],
    actual: d['Actual (observed)'],
    severity: d['Severity'] as 'Critical' | 'High' | 'Medium' | 'Low',
    rootCause: d['Root cause'],
    foundInCycle: d['Found in cycle'],
    fixCommit: d['Fix commit'] || null,
    fixedInCycle: d['Fixed in cycle'] || null,
    retestCycle: d['Re-test cycle'] || null,
    retestResult: (d['Re-test result'] === 'Passed' || d['Re-test result'] === 'Failed'
      ? d['Re-test result']
      : null) as 'Passed' | 'Failed' | null,
    status: d['Status'] as 'Open' | 'In fix' | 'Fixed' | 'Closed' | 'Reopened',
  }));

  const payload = {
    generatedAt: new Date().toISOString(),
    cycles,
    testCases,
    results,
    defects,
  };

  fs.mkdirSync(path.dirname(OUT_JSON_PATH), { recursive: true });
  fs.writeFileSync(OUT_JSON_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf-8');

  // Write docs/testing/TEST_RESULTS.csv (02 §7 exact columns)
  const csvHeaders = [
    'Test Case ID',
    'Release',
    'Story',
    'Scenario Ticket',
    'Scenario',
    'Test Case',
    'Type',
    'Preconditions',
    'Test Steps',
    'Expected Result',
    'Actual Result',
    'Status',
    'Cycle',
    'Commit',
    'Run at',
    'Executor',
    'Defect ID',
    'Evidence',
  ];

  const csvLines = [csvHeaders.map(csvEscape).join(',')];
  for (const res of results) {
    const tc = catalogueMap.get(res.testCaseId);
    if (!tc) continue;
    csvLines.push(
      [
        tc.id,
        tc.release,
        tc.story,
        tc.scenarioTicket,
        tc.scenario,
        tc.testCase,
        tc.type,
        tc.preconditions,
        tc.steps,
        tc.expected,
        res.actual,
        res.status,
        res.cycle,
        res.commit,
        res.runAt,
        res.executor,
        res.defectId ?? '',
        res.evidence,
      ]
        .map(csvEscape)
        .join(','),
    );
  }
  fs.writeFileSync(OUT_CSV_PATH, csvLines.join('\n') + '\n', 'utf-8');

  // Print concise summary
  for (const c of cycles) {
    const cr = results.filter((r) => r.cycle === c.id);
    const counts = {
      Passed: cr.filter((r) => r.status === 'Passed').length,
      Failed: cr.filter((r) => r.status === 'Failed').length,
      Blocked: cr.filter((r) => r.status === 'Blocked').length,
      'Not run': cr.filter((r) => r.status === 'Not run').length,
    };
    console.log(`${c.id} (${c.commit}): total=${cr.length} Passed=${counts.Passed} Failed=${counts.Failed} Blocked=${counts.Blocked} NotRun=${counts['Not run']}`);
  }
  console.log(`Wrote ${OUT_JSON_PATH} and ${OUT_CSV_PATH} (${testCases.length} test cases, ${defects.length} defects).`);
}

main();
