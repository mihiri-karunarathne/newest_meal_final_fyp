import {
  DayOperation,
  DayRecord,
  Defect,
  DefectCategory,
  EstimationRate,
  OutcomeFilters,
  TestCase,
  TestResult,
  TestResultsPayload,
} from '../types';
import { classifyOperation, filterDayRecords, withSystem } from './outcomes';

export type TestLevelKey = 'Unit' | 'Integration' | 'API' | 'E2E' | 'Non-functional' | 'Manual';

export const TEST_LEVEL_ORDER: Array<{ key: TestLevelKey; label: string }> = [
  { key: 'Unit', label: 'Unit (Playwright)' },
  { key: 'Integration', label: 'Integration (Playwright)' },
  { key: 'API', label: 'API (Postman)' },
  { key: 'E2E', label: 'End-to-end (Playwright)' },
  { key: 'Non-functional', label: 'Non-functional' },
  { key: 'Manual', label: 'Manual (owner)' },
];

export interface ByLevelRow {
  level: TestLevelKey | 'All';
  label: string;
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  notRun: number;
  executed: number;
  passRatePct: number | null;
}

/**
 * Pure breakdown of test results by test level for a given cycle (C-1).
 * Pass rate uses executed (= passed + failed) only.
 */
export function byLevel(
  testCases: TestCase[],
  results: TestResult[],
  cycle: string,
): { rows: ByLevelRow[]; all: ByLevelRow } {
  const tcById = new Map(testCases.map((tc) => [tc.id, tc]));
  const cycleResults = results.filter((r) => r.cycle === cycle);

  const rows: ByLevelRow[] = TEST_LEVEL_ORDER.map(({ key, label }) => {
    const group = cycleResults.filter((r) => tcById.get(r.testCaseId)?.level === key);
    const passed = group.filter((r) => r.status === 'Passed').length;
    const failed = group.filter((r) => r.status === 'Failed').length;
    const blocked = group.filter((r) => r.status === 'Blocked').length;
    const notRun = group.filter((r) => r.status === 'Not run').length;
    const executed = passed + failed;
    return {
      level: key,
      label,
      total: group.length,
      passed,
      failed,
      blocked,
      notRun,
      executed,
      passRatePct: executed > 0 ? Number(((passed / executed) * 100).toFixed(1)) : null,
    };
  });

  const total = rows.reduce((s, r) => s + r.total, 0);
  const passed = rows.reduce((s, r) => s + r.passed, 0);
  const failed = rows.reduce((s, r) => s + r.failed, 0);
  const blocked = rows.reduce((s, r) => s + r.blocked, 0);
  const notRun = rows.reduce((s, r) => s + r.notRun, 0);
  const executed = passed + failed;

  const all: ByLevelRow = {
    level: 'All',
    label: 'All',
    total,
    passed,
    failed,
    blocked,
    notRun,
    executed,
    passRatePct: executed > 0 ? Number(((passed / executed) * 100).toFixed(1)) : null,
  };

  return { rows, all };
}

export type SeverityKey = 'Critical' | 'High' | 'Medium' | 'Low';
export const SEVERITY_ORDER: SeverityKey[] = ['Critical', 'High', 'Medium', 'Low'];
export const CATEGORY_ORDER: DefectCategory[] = [
  'Not implemented (baseline)',
  'Defect',
  'Deferred',
];

export interface SeverityStatusRow {
  severity: SeverityKey | 'Total';
  open: number;
  fixedAwaitingRetest: number;
  closed: number;
  reopened: number;
  total: number;
}

export interface CategorySeverityRow {
  category: DefectCategory | 'Total';
  critical: number;
  high: number;
  medium: number;
  low: number;
  total: number;
}

export interface DefectCountsResult {
  total: number;
  severityStatusMatrix: SeverityStatusRow[];
  categorySeverityTable: CategorySeverityRow[];
  byModule: Array<{ module: string; count: number; severities: string }>;
  byFoundLevel: Array<{ level: string; count: number }>;
  bySeverity: Array<{ severity: SeverityKey; count: number }>;
}

/**
 * Pure defect breakdown by severity × status, category × severity, module, and test level (C-2).
 */
export function defectCounts(defects: Defect[], testCases: TestCase[]): DefectCountsResult {
  const tcMap = new Map(testCases.map((tc) => [tc.id, tc]));

  const severityRows: SeverityStatusRow[] = SEVERITY_ORDER.map((sev) => {
    const group = defects.filter((d) => d.severity === sev);
    const open = group.filter((d) => d.status === 'Open').length;
    const fixedAwaitingRetest = group.filter((d) => d.status === 'Fixed' || d.status === 'In fix').length;
    const closed = group.filter((d) => d.status === 'Closed').length;
    const reopened = group.filter((d) => d.status === 'Reopened').length;
    return {
      severity: sev,
      open,
      fixedAwaitingRetest,
      closed,
      reopened,
      total: open + fixedAwaitingRetest + closed + reopened,
    };
  });

  const totalSevRow: SeverityStatusRow = {
    severity: 'Total',
    open: severityRows.reduce((s, r) => s + r.open, 0),
    fixedAwaitingRetest: severityRows.reduce((s, r) => s + r.fixedAwaitingRetest, 0),
    closed: severityRows.reduce((s, r) => s + r.closed, 0),
    reopened: severityRows.reduce((s, r) => s + r.reopened, 0),
    total: severityRows.reduce((s, r) => s + r.total, 0),
  };

  const categoryRows: CategorySeverityRow[] = CATEGORY_ORDER.map((cat) => {
    const group = defects.filter((d) => (d.category ?? 'Defect') === cat);
    const critical = group.filter((d) => d.severity === 'Critical').length;
    const high = group.filter((d) => d.severity === 'High').length;
    const medium = group.filter((d) => d.severity === 'Medium').length;
    const low = group.filter((d) => d.severity === 'Low').length;
    return {
      category: cat,
      critical,
      high,
      medium,
      low,
      total: critical + high + medium + low,
    };
  });

  const totalCatRow: CategorySeverityRow = {
    category: 'Total',
    critical: categoryRows.reduce((s, r) => s + r.critical, 0),
    high: categoryRows.reduce((s, r) => s + r.high, 0),
    medium: categoryRows.reduce((s, r) => s + r.medium, 0),
    low: categoryRows.reduce((s, r) => s + r.low, 0),
    total: categoryRows.reduce((s, r) => s + r.total, 0),
  };

  const modMap = new Map<string, Defect[]>();
  const lvlMap = new Map<string, number>();

  for (const d of defects) {
    const mod = tcMap.get(d.testCaseId)?.story || 'Other';
    const arr = modMap.get(mod) ?? [];
    arr.push(d);
    modMap.set(mod, arr);

    const lvl = d.foundByLevel || tcMap.get(d.testCaseId)?.level || 'Unit';
    lvlMap.set(lvl, (lvlMap.get(lvl) ?? 0) + 1);
  }

  const byModule = [...modMap.entries()]
    .map(([module, arr]) => ({
      module,
      count: arr.length,
      severities: arr.map((x) => x.severity).join(', '),
    }))
    .sort((a, b) => b.count - a.count || a.module.localeCompare(b.module));

  const byFoundLevel = [...lvlMap.entries()]
    .map(([level, count]) => ({ level, count }))
    .sort((a, b) => b.count - a.count || a.level.localeCompare(b.level));

  const bySeverity = SEVERITY_ORDER.map((sev) => ({
    severity: sev,
    count: defects.filter((d) => d.severity === sev).length,
  }));

  return {
    total: defects.length,
    severityStatusMatrix: [...severityRows, totalSevRow],
    categorySeverityTable: [...categoryRows, totalCatRow],
    byModule,
    byFoundLevel,
    bySeverity,
  };
}

/**
 * Formats accuracy as "x of y (z%)" or "Not run" when denominator is 0 (C-4 & C-7).
 */
export function formatAccuracy(numerator: number, denominator: number): string {
  if (denominator <= 0) return 'Not run';
  const pct = ((numerator / denominator) * 100).toFixed(1);
  return `${numerator} of ${denominator} (${pct}%)`;
}

export interface RatePair {
  manual: number;
  system: number;
  change: number;
}

export interface ErrorRatesResult {
  nRows: number;
  nDays: number;
  missedPer100Needed: RatePair;
  wastedPer100Ordered: RatePair;
  wrongPer100Covered: RatePair;
  mismatchPer100Needed: RatePair;
}

/**
 * Computes error rates per 100 from day records (C-4 & C-7).
 */
export function computeErrorRates(
  records: DayRecord[],
  rates: EstimationRate[],
  filters?: OutcomeFilters,
): ErrorRatesResult {
  const filtered = filters ? filterDayRecords(records, filters) : records;
  const nDays = new Set(filtered.map((r) => r.date)).size;

  let needed = 0;
  let manualOrdered = 0;
  let systemOrdered = 0;
  let manualCovered = 0;
  let systemCovered = 0;
  let manualMissed = 0;
  let systemMissed = 0;
  let manualWasted = 0;
  let systemWasted = 0;
  let manualWrong = 0;
  let systemWrong = 0;
  let manualMismatch = 0;
  let systemMismatch = 0;

  for (const r of filtered) {
    const c = withSystem(r, rates);
    needed += r.needed;
    manualOrdered += r.manual_ordered;
    systemOrdered += c.systemOrdered;
    manualCovered += r.manual_covered;
    systemCovered += c.systemCovered;
    manualMissed += r.manual_missed;
    systemMissed += c.systemMissed;
    manualWasted += r.manual_wasted;
    systemWasted += c.systemWasted;
    manualWrong += r.manual_wrong_diet;
    systemWrong += c.systemWrongDiet;
    manualMismatch += c.manualMismatch;
    systemMismatch += c.systemMismatch;
  }

  const pair = (mNum: number, mDen: number, sNum: number, sDen: number): RatePair => {
    const manual = mDen > 0 ? Number(((mNum / mDen) * 100).toFixed(1)) : 0;
    const system = sDen > 0 ? Number(((sNum / sDen) * 100).toFixed(1)) : 0;
    return { manual, system, change: Number((system - manual).toFixed(1)) };
  };

  return {
    nRows: filtered.length,
    nDays,
    missedPer100Needed: pair(manualMissed, needed, systemMissed, needed),
    wastedPer100Ordered: pair(manualWasted, manualOrdered, systemWasted, systemOrdered),
    wrongPer100Covered: pair(manualWrong, manualCovered, systemWrong, systemCovered),
    mismatchPer100Needed: pair(manualMismatch, needed, systemMismatch, needed),
  };
}

function parseMinutesOfDay(hhmm: string): number | null {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function formatMinutesOfDay(mins: number): string {
  const rounded = Math.round(mins);
  const hh = Math.floor(rounded / 60);
  const mm = rounded % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export interface TimeMetricsResult {
  nDays: number;
  manualClerkMinPerClerk: number;
  systemClerkMinPerClerk: number;
  clerkMinSavedPerClerk: number;
  hospitalClerkHoursSavedPerDay: number;
  meanOrderReadyManual: string;
  meanOrderReadySystem: string;
}

export function computeTimeMetrics(
  operations: DayOperation[],
  filters: OutcomeFilters,
  reviewMinutesPerWard = 2,
): TimeMetricsResult {
  const ops = operations.filter((op) => {
    if (filters.dateFrom && op.date < filters.dateFrom) return false;
    if (filters.dateTo && op.date > filters.dateTo) return false;
    if (filters.source !== 'All' && op.source !== filters.source) return false;
    return true;
  });

  if (ops.length === 0) {
    return {
      nDays: 0,
      manualClerkMinPerClerk: 0,
      systemClerkMinPerClerk: 0,
      clerkMinSavedPerClerk: 0,
      hospitalClerkHoursSavedPerDay: 0,
      meanOrderReadyManual: '—',
      meanOrderReadySystem: '—',
    };
  }

  let totalManPerClerk = 0;
  let totalSysPerClerk = 0;
  let totalSavedMin = 0;
  const manReady: number[] = [];
  const sysReady: number[] = [];

  for (const op of ops) {
    const oc = classifyOperation(op, reviewMinutesPerWard);
    const clerks = op.clerks > 0 ? op.clerks : 1;
    totalManPerClerk += oc.manualMinutes / clerks;
    totalSysPerClerk += oc.systemMinutes / clerks;
    totalSavedMin += oc.minutesSaved;
    const mr = parseMinutesOfDay(op.manual_order_ready);
    const sr = parseMinutesOfDay(op.system_order_ready);
    if (mr !== null) manReady.push(mr);
    if (sr !== null) sysReady.push(sr);
  }

  const manualClerkMinPerClerk = Number((totalManPerClerk / ops.length).toFixed(1));
  const systemClerkMinPerClerk = Number((totalSysPerClerk / ops.length).toFixed(1));

  return {
    nDays: ops.length,
    manualClerkMinPerClerk,
    systemClerkMinPerClerk,
    clerkMinSavedPerClerk: Number((manualClerkMinPerClerk - systemClerkMinPerClerk).toFixed(1)),
    hospitalClerkHoursSavedPerDay: Number((totalSavedMin / ops.length / 60).toFixed(1)),
    meanOrderReadyManual: manReady.length
      ? formatMinutesOfDay(manReady.reduce((s, x) => s + x, 0) / manReady.length)
      : '—',
    meanOrderReadySystem: sysReady.length
      ? formatMinutesOfDay(sysReady.reduce((s, x) => s + x, 0) / sysReady.length)
      : '—',
  };
}

export interface LimitationsLiveCounts {
  latestCycleId: string;
  blockedIds: string[];
  failedDeferredIds: string[];
  manualNotRunIds: string[];
}

export function computeLimitationsCounts(testData: TestResultsPayload): LimitationsLiveCounts {
  const latestCycleId = testData.cycles[testData.cycles.length - 1]?.id ?? 'C3';
  const latest = testData.results.filter((r) => r.cycle === latestCycleId);
  return {
    latestCycleId,
    blockedIds: latest.filter((r) => r.status === 'Blocked').map((r) => r.testCaseId),
    failedDeferredIds: latest.filter((r) => r.status === 'Failed').map((r) => r.testCaseId),
    manualNotRunIds: latest
      .filter((r) => r.status === 'Not run' && r.executor === 'Owner')
      .map((r) => r.testCaseId),
  };
}
