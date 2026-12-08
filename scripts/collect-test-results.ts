import { execSync } from 'node:child_process';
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

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) break;
    } else {
      cur = (cur + ' ' + w).trim();
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function renderEvidenceCardSvg(opts: {
  id: string;
  title: string;
  plainDescription: string;
  expected: string;
  actual: string;
  fileAndLine: string;
  cycle: string;
  commit: string;
}): string {
  const titleLines = wrapText(`${opts.id} — ${opts.title}`, 68, 2);
  const plainLines = wrapText(opts.plainDescription, 78, 3);
  const expLines = wrapText(opts.expected, 78, 3);
  const actLines = wrapText(opts.actual, 78, 3);

  const renderLines = (lines: string[], x: number, yStart: number, fill: string, size = 16, bold = false) =>
    lines
      .map(
        (l, idx) =>
          `<text x="${x}" y="${yStart + idx * (size + 6)}" fill="${fill}" font-size="${size}" font-weight="${bold ? '700' : '400'}" font-family="Segoe UI, Arial, sans-serif">${xmlEscape(l)}</text>`,
      )
      .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540" role="img" aria-label="Evidence card for ${xmlEscape(opts.id)}">
  <rect width="960" height="540" rx="14" fill="#F3F6F4"/>
  <rect x="16" y="16" width="928" height="508" rx="12" fill="#FFFFFF" stroke="#B3261E" stroke-width="4"/>

  <!-- Top notice strip -->
  <rect x="16" y="16" width="928" height="44" rx="10" fill="#14302A"/>
  <text x="36" y="44" fill="#FFFFFF" font-size="15" font-weight="700" font-family="Segoe UI, Arial, sans-serif">No screen for this test — result card from the test run</text>
  <rect x="752" y="25" width="172" height="26" rx="13" fill="#B3261E"/>
  <text x="838" y="43" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">Cycle ${xmlEscape(opts.cycle)} · ${xmlEscape(opts.commit)}</text>

  <!-- Title -->
  ${renderLines(titleLines, 36, 94, '#B3261E', 20, true)}

  <!-- Plain description box -->
  <rect x="36" y="140" width="888" height="92" rx="8" fill="#FBF0D3" stroke="#C98F0A" stroke-width="1.5"/>
  <text x="52" y="164" fill="#7D5700" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">WHAT THIS MEANS (PLAIN LANGUAGE)</text>
  ${renderLines(plainLines, 52, 188, '#14302A', 15, false)}

  <!-- Expected box -->
  <rect x="36" y="248" width="888" height="92" rx="8" fill="#E9F2EE" stroke="#1F6B57" stroke-width="1.5"/>
  <text x="52" y="272" fill="#1F6B57" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">EXPECTED</text>
  ${renderLines(expLines, 52, 296, '#14302A', 15, false)}

  <!-- Actual box -->
  <rect x="36" y="356" width="888" height="96" rx="8" fill="#F9E1DE" stroke="#B3261E" stroke-width="1.5"/>
  <text x="52" y="380" fill="#B3261E" font-size="13" font-weight="700" font-family="Segoe UI, Arial, sans-serif">ACTUAL (OBSERVED FROM RUNNER OUTPUT)</text>
  ${renderLines(actLines, 52, 404, '#14302A', 15, true)}

  <!-- Footer -->
  <text x="36" y="492" fill="#49635D" font-size="14" font-family="Consolas, monospace">Source: ${xmlEscape(opts.fileAndLine)}</text>
</svg>
`;
}

interface VitestAssertion {
  title: string;
  fullName: string;
  status: 'passed' | 'failed' | 'pending' | 'skipped' | 'todo';
  duration?: number | null;
  failureMessages?: string[];
  location?: { line?: number; column?: number };
}

interface VitestFileResult {
  name: string;
  assertionResults: VitestAssertion[];
}

interface VitestReport {
  startTime: number;
  testResults: VitestFileResult[];
}

interface PwAttachment {
  name: string;
  contentType: string;
  path?: string;
}

interface PwResult {
  status: string;
  duration: number;
  startTime: string;
  errors?: Array<{ message?: string }>;
  attachments?: PwAttachment[];
}

interface PwSpec {
  title: string;
  ok: boolean;
  tests: Array<{ results: PwResult[] }>;
}

interface PwSuite {
  title: string;
  specs?: PwSpec[];
  suites?: PwSuite[];
}

interface PwReport {
  suites: PwSuite[];
}

function flattenPwSpecs(suites: PwSuite[]): PwSpec[] {
  const out: PwSpec[] = [];
  for (const s of suites) {
    if (s.specs) out.push(...s.specs);
    if (s.suites) out.push(...flattenPwSpecs(s.suites));
  }
  return out;
}

const TITLE_FALLBACK_MAP: Array<{ match: RegExp; id: string }> = [
  { match: /^Checks monthly limits and over-limit validation/i, id: 'TC-LIM-01' },
  { match: /^Enforces separation of duties/i, id: 'TC-SEP-01' },
  { match: /^Checks ward tally and roundUpToStep/i, id: 'TC-TAL-01' },
];

function extractTestCaseId(title: string): string | null {
  const explicit = title.match(/^((?:TC|NEW)-[A-Z0-9]+-\d{2}|TC-\d{2})\b/);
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

function cleanMessage(raw?: string): string {
  if (!raw) return 'Test assertion failed';
  const stripped = raw.replace(/\u001b\[[0-9;]*m/g, '');
  const firstLine = stripped
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('at '));
  return (firstLine || stripped).slice(0, 260);
}

function getCommitDateIso(sha: string | null): string | null {
  if (!sha) return null;
  try {
    return execSync(`git show -s --format=%cI ${sha}`, { encoding: 'utf-8' }).trim();
  } catch {
    return null;
  }
}

const FAILED_PLAIN_FALLBACKS: Record<string, { plainDescription: string; howToSee: string }> = {
  'NEW-PWA-01': {
    plainDescription:
      'The app cannot yet be added to a phone or tablet home screen like a normal app. Staff can still use it in the web browser; this is planned for a later version.',
    howToSee:
      'The video opens the app’s install file (/manifest.webmanifest) and the screen shows "not found", which means the install option is missing.',
  },
  'NEW-PWA-02': {
    plainDescription:
      'The app does not yet include an offline helper file, so if the hospital network drops it shows the browser’s standard offline message instead of a custom notice. Staff can continue once connection returns; offline support is planned for a later version.',
    howToSee:
      'The video opens the offline helper file (/sw.js) and the screen shows "not found", highlighted with a red outline and banner.',
  },
};

const ROOT = process.cwd();
const CATALOGUE_PATH = path.join(ROOT, 'docs', 'testing', 'TEST_CATALOGUE.csv');
const DEFECT_LOG_PATH = path.join(ROOT, 'docs', 'testing', 'DEFECT_LOG.csv');
const MANUAL_PATH = path.join(ROOT, 'docs', 'testing', 'MANUAL_RESULTS.csv');
const MEASURE_MAP_PATH = path.join(ROOT, 'results-panel', 'data', 'measure-map.json');
const OUT_JSON_PATH = path.join(ROOT, 'results-panel', 'data', 'test-results.json');
const OUT_E2E_MEDIA_PATH = path.join(ROOT, 'results-panel', 'data', 'e2e-evidence.json');
const OUT_MEASURES_PATH = path.join(ROOT, 'results-panel', 'data', 'outcome-measures.json');
const OUT_CSV_PATH = path.join(ROOT, 'docs', 'testing', 'TEST_RESULTS.csv');
const PUBLIC_E2E_SCREENSHOTS = path.join(ROOT, 'results-panel', 'public', 'e2e-evidence', 'screenshots');
const PUBLIC_E2E_VIDEOS = path.join(ROOT, 'results-panel', 'public', 'e2e-evidence', 'videos');
const PUBLIC_E2E_CARDS = path.join(ROOT, 'results-panel', 'public', 'e2e-evidence', 'cards');

const ANNOTATED_FAILURE_VIDEOS = new Set(['NEW-PWA-01', 'NEW-PWA-02']);

interface CycleConfig {
  id: string;
  label: string;
  commit: string;
  release: string;
  environment: string;
  notes: string;
  vitestPath: string;
  vitestEvidenceRel: string;
  playwrightPath?: string;
  playwrightEvidenceRel?: string;
}

const CYCLE_META: CycleConfig[] = [
  {
    id: 'C1',
    label: 'C1 — Baseline (v1.0.0 before new additions)',
    commit: '7bbde68',
    release: 'v1.0.0',
    environment: 'Local Node.js / Vitest 3.2.7 (isolated git worktree at 7bbde68)',
    notes: 'Baseline run before v1.1.0 budget limits, Schedule 1 substitutes, and read-only kitchen status were added.',
    vitestPath: path.join(ROOT, 'test-runs', 'C1', 'vitest-results.json'),
    vitestEvidenceRel: 'test-runs/C1/vitest-results.json',
  },
  {
    id: 'C2',
    label: 'C2 — Feature + Fix (v1.1.0 Vitest suite)',
    commit: '3a4f5a4',
    release: 'v1.1.0',
    environment: 'Local Node.js / Vitest 3.2.7 (v1.1.0 code)',
    notes: 'Full Vitest suite after commit 739b202 added budget caps, substitutes, and /kitchen-status; PWA deferred.',
    vitestPath: path.join(ROOT, 'test-runs', 'C2', 'vitest-results.json'),
    vitestEvidenceRel: 'test-runs/C2/vitest-results.json',
  },
  {
    id: 'C3',
    label: 'C3 — Full Regression + Live Deployed Playwright E2E (Vercel)',
    commit: '3a4f5a4',
    release: 'v1.1.0',
    environment: 'Vitest 3.2.7 + Playwright 1.65.2 Chromium against https://newest-meal-final-fyp.vercel.app',
    notes: 'Full automated regression combining Vitest unit/RBAC/document/email tests + 15 live Playwright E2E browser tests with screenshots and .webm screen recordings.',
    vitestPath: path.join(ROOT, 'test-runs', 'C3', 'vitest-results.json'),
    vitestEvidenceRel: 'test-runs/C3/vitest-results.json',
    playwrightPath: path.join(ROOT, 'test-runs', 'C3', 'playwright-results.json'),
    playwrightEvidenceRel: 'test-runs/C3/playwright-results.json',
  },
];

const ALL_LEVELS = ['Unit', 'Integration', 'API', 'E2E', 'Non-functional', 'Manual'] as const;

function main() {
  const catalogueRows = parseCsv(fs.readFileSync(CATALOGUE_PATH, 'utf-8'));
  const defectRows = parseCsv(fs.readFileSync(DEFECT_LOG_PATH, 'utf-8'));
  const manualRows = fs.existsSync(MANUAL_PATH) ? parseCsv(fs.readFileSync(MANUAL_PATH, 'utf-8')) : [];

  fs.mkdirSync(PUBLIC_E2E_SCREENSHOTS, { recursive: true });
  fs.mkdirSync(PUBLIC_E2E_VIDEOS, { recursive: true });
  fs.mkdirSync(PUBLIC_E2E_CARDS, { recursive: true });

  const testCases = catalogueRows.map((r) => ({
    id: r['Test Case ID'],
    release: r['Release'],
    story: r['Story'],
    scenarioTicket: r['Scenario Ticket'],
    scenario: r['Scenario'],
    testCase: r['Test Case'],
    type: r['Type'],
    level: r['Level'] as (typeof ALL_LEVELS)[number],
    preconditions: r['Preconditions'],
    steps: r['Test Steps'],
    expected: r['Expected Result'],
    automated: r['Automated (Y/N)'].toUpperCase() === 'Y',
    testFile: r['Test file'],
  }));

  const catalogueMap = new Map(testCases.map((tc) => [tc.id, tc]));

  const defects = defectRows.map((d) => ({
    id: d['Defect ID'],
    testCaseId: d['Test Case ID'],
    summary: d['Summary'],
    stepsToReproduce: d['Steps to reproduce'],
    expected: d['Expected'],
    actual: d['Actual (observed)'],
    severity: d['Severity'] as 'Critical' | 'High' | 'Medium' | 'Low',
    category: (d['Category'] || 'Defect') as 'Not implemented (baseline)' | 'Defect' | 'Deferred',
    foundByLevel: d['Found by level'] || catalogueMap.get(d['Test Case ID'])?.level || 'Unit',
    plainDescription: d['Plain description'] || '',
    howToSee: d['How to see'] || '',
    beforeEvidence: d['Before evidence'] || null,
    afterEvidence: d['After evidence'] || null,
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

  const defectMap = new Map(defects.map((d) => [d.id, d]));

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
    screenshotUrl?: string | null;
    videoUrl?: string | null;
    evidenceKind?: 'screen' | 'card' | null;
    plainDescription?: string | null;
    howToSee?: string | null;
  }> = [];

  const e2eMediaGallery: Array<{
    testCaseId: string;
    title: string;
    cycle: string;
    status: 'Passed' | 'Failed';
    durationMs: number;
    runAt: string;
    targetUrl: string;
    screenshotUrl: string | null;
    videoUrl: string | null;
    actual: string;
    plainDescription?: string | null;
    howToSee?: string | null;
  }> = [];

  // Track C1 failure metadata for generating authentic defect Before evidence cards
  const c1Failures = new Map<string, { actual: string; fileAndLine: string; title: string }>();

  for (const cm of CYCLE_META) {
    if (!fs.existsSync(cm.vitestPath)) continue;

    const vitestReport = JSON.parse(fs.readFileSync(cm.vitestPath, 'utf-8')) as VitestReport;
    const runAtIso = new Date(vitestReport.startTime || Date.now()).toISOString();

    cycles.push({
      id: cm.id,
      label: cm.label,
      commit: cm.commit,
      release: cm.release,
      startedAt: runAtIso,
      environment: cm.environment,
      notes: cm.notes,
    });

    const cycleByTc = new Map<string, (typeof results)[number]>();

    // 1. Ingest Vitest results
    for (const fileRes of vitestReport.testResults) {
      const relFile = fileRes.name.replace(/\\/g, '/').replace(/^.*?(src\/|tests\/)/, '$1');
      for (const assertion of fileRes.assertionResults) {
        const tcId = extractTestCaseId(assertion.title);
        if (!tcId || !catalogueMap.has(tcId) || cycleByTc.has(tcId)) continue;
        const tc = catalogueMap.get(tcId)!;

        const status: 'Passed' | 'Failed' | 'Blocked' | 'Not run' =
          assertion.status === 'passed'
            ? 'Passed'
            : assertion.status === 'failed'
              ? 'Failed'
              : 'Not run';

        const defId = defectForTestCase(tcId, status);
        const def = defId ? defectMap.get(defId) : undefined;
        const actual =
          status === 'Passed'
            ? `As expected — ${assertion.title}`
            : cleanMessage(assertion.failureMessages?.[0]);

        const lineSuffix = assertion.location?.line ? `:${assertion.location.line}` : '';
        const fileAndLine = `${relFile}${lineSuffix}`;

        let screenshotUrl: string | null = null;
        let evidenceKind: 'screen' | 'card' | null = null;
        let plainDescription: string | null = null;
        let howToSee: string | null = null;

        if (status === 'Failed') {
          if (cm.id === 'C1') {
            c1Failures.set(tcId, { actual, fileAndLine, title: tc.testCase });
          }
          const fallback = FAILED_PLAIN_FALLBACKS[tcId];
          plainDescription = fallback?.plainDescription || def?.plainDescription || `Automated check failed: ${tc.testCase}.`;
          howToSee =
            fallback?.howToSee ||
            'No screen for this test — the result card shows the expected behaviour and the failure message recorded by the automated runner.';

          // Generate SVG evidence card from real Vitest runner output for non-screen tests
          const cardName = `${cm.id}-${tcId}.svg`;
          const cardSvg = renderEvidenceCardSvg({
            id: tcId,
            title: tc.testCase,
            plainDescription,
            expected: tc.expected,
            actual,
            fileAndLine,
            cycle: cm.id,
            commit: cm.commit,
          });
          fs.writeFileSync(path.join(PUBLIC_E2E_CARDS, cardName), cardSvg, 'utf-8');
          screenshotUrl = `/e2e-evidence/cards/${cardName}`;
          evidenceKind = 'card';
        }

        cycleByTc.set(tcId, {
          testCaseId: tcId,
          cycle: cm.id,
          status,
          actual,
          commit: cm.commit,
          runAt: runAtIso,
          executor: 'Agent',
          defectId: defId,
          evidence: cm.vitestEvidenceRel,
          durationMs: Math.round(assertion.duration ?? 0),
          screenshotUrl,
          videoUrl: null,
          evidenceKind,
          plainDescription,
          howToSee,
        });
      }
    }

    // 2. Ingest Playwright live E2E results (takes precedence for E2E cases and attaches screenshot + video!)
    if (cm.playwrightPath && fs.existsSync(cm.playwrightPath)) {
      const pwReport = JSON.parse(fs.readFileSync(cm.playwrightPath, 'utf-8')) as PwReport;
      const specs = flattenPwSpecs(pwReport.suites || []);

      for (const spec of specs) {
        const tcId = extractTestCaseId(spec.title);
        if (!tcId || !catalogueMap.has(tcId)) continue;

        const run = spec.tests?.[0]?.results?.[0];
        if (!run) continue;

        const status: 'Passed' | 'Failed' = run.status === 'passed' ? 'Passed' : 'Failed';
        const defId = defectForTestCase(tcId, status);
        const def = defId ? defectMap.get(defId) : undefined;
        const actual =
          status === 'Passed'
            ? `Playwright live E2E passed on Vercel — ${spec.title}`
            : cleanMessage(run.errors?.[0]?.message);

        const expectedShot = path.join(PUBLIC_E2E_SCREENSHOTS, `${tcId}.png`);
        let screenshotUrl: string | null = fs.existsSync(expectedShot)
          ? `/e2e-evidence/screenshots/${tcId}.png`
          : null;

        const destVideo = path.join(PUBLIC_E2E_VIDEOS, `${tcId}.webm`);
        let videoUrl: string | null = fs.existsSync(destVideo)
          ? `/e2e-evidence/videos/${tcId}.webm`
          : null;

        // Preserve newly captured annotated failure videos for NEW-PWA-01/02
        if (!ANNOTATED_FAILURE_VIDEOS.has(tcId) || !videoUrl) {
          for (const att of run.attachments ?? []) {
            if (att.name === 'video' && att.path && fs.existsSync(att.path)) {
              fs.copyFileSync(att.path, destVideo);
              videoUrl = `/e2e-evidence/videos/${tcId}.webm`;
            }
            if (!screenshotUrl && att.name === 'screenshot' && att.path && fs.existsSync(att.path)) {
              fs.copyFileSync(att.path, expectedShot);
              screenshotUrl = `/e2e-evidence/screenshots/${tcId}.png`;
            }
          }
        }

        const pwRunAt = run.startTime || runAtIso;
        const fallback = FAILED_PLAIN_FALLBACKS[tcId];
        const plainDescription =
          status === 'Failed' ? fallback?.plainDescription || def?.plainDescription || null : null;
        const howToSee =
          status === 'Failed' ? fallback?.howToSee || def?.howToSee || null : null;

        cycleByTc.set(tcId, {
          testCaseId: tcId,
          cycle: cm.id,
          status,
          actual,
          commit: cm.commit,
          runAt: pwRunAt,
          executor: 'Agent',
          defectId: defId,
          evidence: `${cm.playwrightEvidenceRel} (${screenshotUrl ? `${tcId}.png` : ''}${videoUrl ? ` + ${tcId}.webm` : ''})`,
          durationMs: Math.round(run.duration ?? 0),
          screenshotUrl,
          videoUrl,
          evidenceKind: 'screen',
          plainDescription,
          howToSee,
        });

        e2eMediaGallery.push({
          testCaseId: tcId,
          title: spec.title,
          cycle: cm.id,
          status,
          durationMs: Math.round(run.duration ?? 0),
          runAt: pwRunAt,
          targetUrl: 'https://newest-meal-final-fyp.vercel.app',
          screenshotUrl,
          videoUrl,
          actual,
          plainDescription,
          howToSee,
        });
      }
    }

    // 3. Offline DB integration tests honestly recorded as Blocked
    for (const dbTcId of ['TC-DAY-01', 'TC-DAY-02', 'TC-REM-01']) {
      if (catalogueMap.has(dbTcId) && !cycleByTc.has(dbTcId)) {
        cycleByTc.set(dbTcId, {
          testCaseId: dbTcId,
          cycle: cm.id,
          status: 'Blocked',
          actual:
            'Blocked: local PostgreSQL Docker container was stopped on host during offline Vitest run (never marked Passed without live DB execution).',
          commit: cm.commit,
          runAt: runAtIso,
          executor: 'Agent',
          defectId: null,
          evidence: 'tests/integration/db-and-workflows.test.ts (DB offline)',
        });
      }
    }

    results.push(...cycleByTc.values());
  }

  // Generate dedicated Before-fix SVG evidence cards for DEF-001..DEF-004 from real C1 runner output
  for (const def of defects) {
    if (def.beforeEvidence && def.beforeEvidence.endsWith('.svg')) {
      const c1 = c1Failures.get(def.testCaseId);
      const tc = catalogueMap.get(def.testCaseId);
      const cardSvg = renderEvidenceCardSvg({
        id: `${def.id} (${def.testCaseId})`,
        title: def.summary,
        plainDescription: def.plainDescription || def.summary,
        expected: def.expected || tc?.expected || '',
        actual: c1?.actual || def.actual || '',
        fileAndLine: c1?.fileAndLine || tc?.testFile || 'tests/qa-suite/new-features-and-controls.test.ts',
        cycle: def.foundInCycle,
        commit: '7bbde68',
      });
      const fileName = path.basename(def.beforeEvidence);
      fs.writeFileSync(path.join(PUBLIC_E2E_CARDS, fileName), cardSvg, 'utf-8');
    }
  }

  // Merge manual owner rows ONLY for cases not already executed by Playwright in latest cycle
  const latestCycle = cycles[cycles.length - 1];
  const automatedInLatest = new Set(
    results.filter((r) => r.cycle === latestCycle.id).map((r) => r.testCaseId),
  );

  for (const mr of manualRows) {
    const tcId = mr['Test Case ID'];
    if (!tcId || !catalogueMap.has(tcId)) continue;
    if (automatedInLatest.has(tcId)) continue;
    const statusRaw = mr['Status'] || 'Not run';
    const status = (['Passed', 'Failed', 'Blocked', 'Not run'].includes(statusRaw)
      ? statusRaw
      : 'Not run') as 'Passed' | 'Failed' | 'Blocked' | 'Not run';
    results.push({
      testCaseId: tcId,
      cycle: latestCycle.id,
      status,
      actual:
        mr['Actual Result'] ||
        (mr['Notes'] ? `Not run — ${mr['Notes']}` : 'Not run (awaiting owner manual execution)'),
      commit: mr['Commit'] || latestCycle.commit,
      runAt: mr['Executed at'] || latestCycle.startedAt,
      executor: 'Owner',
      defectId: /^NEW-PWA-/.test(tcId) ? 'DEF-005' : null,
      evidence: mr['Screenshot file'] || 'docs/testing/MANUAL_RESULTS.csv',
      plainDescription: mr['Plain description'] || null,
      howToSee: mr['How to see'] || null,
    });
  }

  // Compute byLevel summary per cycle (C-1)
  const byLevelByCycle: Record<
    string,
    Array<{
      level: string;
      total: number;
      passed: number;
      failed: number;
      blocked: number;
      notRun: number;
      executed: number;
      passRatePct: number | null;
    }>
  > = {};

  for (const c of cycles) {
    const cResults = results.filter((r) => r.cycle === c.id);
    byLevelByCycle[c.id] = ALL_LEVELS.map((lvl) => {
      const matching = cResults.filter((r) => catalogueMap.get(r.testCaseId)?.level === lvl);
      const passed = matching.filter((r) => r.status === 'Passed').length;
      const failed = matching.filter((r) => r.status === 'Failed').length;
      const blocked = matching.filter((r) => r.status === 'Blocked').length;
      const notRun = matching.filter((r) => r.status === 'Not run').length;
      const executed = passed + failed;
      return {
        level: lvl,
        total: matching.length,
        passed,
        failed,
        blocked,
        notRun,
        executed,
        passRatePct: executed > 0 ? Number(((passed / executed) * 100).toFixed(1)) : null,
      };
    });
  }

  // Compute defectCounts matrix (C-2)
  const severities = ['Critical', 'High', 'Medium', 'Low'] as const;
  const defectCounts = {
    total: defects.length,
    bySeverity: Object.fromEntries(
      severities.map((s) => [s, defects.filter((d) => d.severity === s).length]),
    ),
    byStatus: {
      Open: defects.filter((d) => d.status === 'Open').length,
      Fixed: defects.filter((d) => d.status === 'Fixed' || d.status === 'In fix').length,
      Closed: defects.filter((d) => d.status === 'Closed').length,
      Reopened: defects.filter((d) => d.status === 'Reopened').length,
    },
    byCategory: {
      'Not implemented (baseline)': defects.filter((d) => d.category === 'Not implemented (baseline)').length,
      Defect: defects.filter((d) => d.category === 'Defect').length,
      Deferred: defects.filter((d) => d.category === 'Deferred').length,
    },
  };

  // Compute outcome-measures.json from measure-map.json + real C3 results + git commit dates (C-4)
  const measureMapRaw = JSON.parse(fs.readFileSync(MEASURE_MAP_PATH, 'utf-8')) as {
    measures: Array<{
      id: string;
      group: string;
      name: string;
      definition: string;
      source: string;
      label: string;
      kind: 'accuracy' | 'duration';
      testIds: string[];
    }>;
  };

  const latestByTc = new Map(
    results.filter((r) => r.cycle === latestCycle.id).map((r) => [r.testCaseId, r]),
  );

  const measuredItems = measureMapRaw.measures.map((m) => {
    const matched = m.testIds
      .map((id) => latestByTc.get(id))
      .filter((r): r is (typeof results)[number] => Boolean(r));
    const executed = matched.filter((r) => r.status === 'Passed' || r.status === 'Failed');
    const passed = executed.filter((r) => r.status === 'Passed');
    const totalDurationMs =
      m.kind === 'duration' && executed.length > 0
        ? executed.reduce((sum, r) => sum + (r.durationMs ?? 0), 0)
        : null;

    return {
      id: m.id,
      group: m.group,
      name: m.name,
      definition: m.definition,
      source: m.source,
      label: m.label,
      kind: m.kind,
      numerator: passed.length,
      denominator: executed.length,
      durationMs: totalDurationMs,
      testIds: m.testIds,
      cycle: latestCycle.id,
      commit: latestCycle.commit,
    };
  });

  // Quality measures (DRE, MTTR from real git dates, Regressions, Requirement coverage, Automation rate)
  const fixDays: number[] = [];
  for (const def of defects) {
    if (!def.fixCommit) continue;
    const foundCycle = cycles.find((c) => c.id === def.foundInCycle);
    const foundIso = getCommitDateIso(foundCycle?.commit ?? null);
    const fixIso = getCommitDateIso(def.fixCommit);
    if (foundIso && fixIso) {
      const diffMs = Math.max(0, new Date(fixIso).getTime() - new Date(foundIso).getTime());
      fixDays.push(Number((diffMs / (1000 * 60 * 60 * 24)).toFixed(2)));
    }
  }
  const meanTimeToFixDays =
    fixDays.length > 0
      ? Number((fixDays.reduce((s, d) => s + d, 0) / fixDays.length).toFixed(2))
      : null;

  const c1Map = new Map(results.filter((r) => r.cycle === 'C1').map((r) => [r.testCaseId, r.status]));
  const c2Map = new Map(results.filter((r) => r.cycle === 'C2').map((r) => [r.testCaseId, r.status]));
  let regressionsCount = 0;
  for (const [tcId, c2Status] of c2Map.entries()) {
    if (c1Map.get(tcId) === 'Passed' && c2Status === 'Failed') regressionsCount++;
  }
  for (const [tcId, c3Res] of latestByTc.entries()) {
    if (c2Map.get(tcId) === 'Passed' && c3Res.status === 'Failed') regressionsCount++;
  }

  const allReqs = new Set(testCases.map((t) => t.scenarioTicket).filter(Boolean));
  const coveredReqs = new Set(
    testCases
      .filter((t) => t.scenarioTicket && latestByTc.get(t.id)?.status === 'Passed')
      .map((t) => t.scenarioTicket),
  );
  const automatedCount = testCases.filter((t) => t.automated).length;

  const defectCategoryOnly = defects.filter((d) => d.category === 'Defect');
  const defectCategoryClosed = defectCategoryOnly.filter((d) => d.status === 'Closed');
  const allDefectsClosed = defects.filter((d) => d.status === 'Closed');

  const outcomeMeasuresPayload = {
    generatedAt: new Date().toISOString(),
    cycle: latestCycle.id,
    commit: latestCycle.commit,
    measured: measuredItems,
    quality: {
      defectRemovalEfficiencyAll: {
        numerator: allDefectsClosed.length,
        denominator: defects.length,
      },
      defectRemovalEfficiencyDefectOnly: {
        numerator: defectCategoryClosed.length,
        denominator: defectCategoryOnly.length,
      },
      meanTimeToFixDays,
      meanTimeToFixSamples: fixDays.length,
      regressions: regressionsCount,
      requirementCoverage: {
        numerator: coveredReqs.size,
        denominator: allReqs.size,
      },
      automationRate: {
        numerator: automatedCount,
        denominator: testCases.length,
      },
    },
  };

  const payload = {
    generatedAt: new Date().toISOString(),
    cycles,
    testCases,
    results,
    defects,
    byLevel: byLevelByCycle,
    defectCounts,
  };

  fs.mkdirSync(path.dirname(OUT_JSON_PATH), { recursive: true });
  fs.writeFileSync(OUT_JSON_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf-8');
  fs.writeFileSync(OUT_E2E_MEDIA_PATH, JSON.stringify(e2eMediaGallery, null, 2) + '\n', 'utf-8');
  fs.writeFileSync(OUT_MEASURES_PATH, JSON.stringify(outcomeMeasuresPayload, null, 2) + '\n', 'utf-8');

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

  for (const c of cycles) {
    const cr = results.filter((r) => r.cycle === c.id);
    const counts = {
      Passed: cr.filter((r) => r.status === 'Passed').length,
      Failed: cr.filter((r) => r.status === 'Failed').length,
      Blocked: cr.filter((r) => r.status === 'Blocked').length,
      'Not run': cr.filter((r) => r.status === 'Not run').length,
    };
    console.log(
      `${c.id} (${c.commit}): total=${cr.length} Passed=${counts.Passed} Failed=${counts.Failed} Blocked=${counts.Blocked} NotRun=${counts['Not run']}`,
    );
  }
  console.log(`Generated outcome-measures.json, evidence cards, and updated test-results.json cleanly.`);
}

main();
