import {
  DataSource,
  DayOperation,
  DayRecord,
  DayRecordSchema,
  EstimationRate,
  MealType,
  OutcomeFilters,
} from '../types';

export interface ValidationError {
  field: string;
  message: string;
}

export interface WithSystemResult {
  mode: 'Detailed' | 'Summary';
  isEstimated: boolean;
  displaySource: string;
  usedRate: EstimationRate | null;
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  g: number;
  h: number;
  systemOrdered: number;
  systemCovered: number;
  systemMissed: number;
  systemWasted: number;
  systemWrongDiet: number;
  manualCoveragePct: number;
  systemCoveragePct: number;
  coverageDiffPts: number;
  manualMismatch: number;
  systemMismatch: number;
}

export type OutcomeVerdict = 'Improvement' | 'No change' | 'Downgrade';

export interface ClassificationResult {
  overall: OutcomeVerdict;
  covered: OutcomeVerdict;
  missed: OutcomeVerdict;
  wasted: OutcomeVerdict;
  wrongDiet: OutcomeVerdict;
  downgradeReasons: string[];
}

export interface OperationClassification {
  manualMinutes: number;
  systemMinutes: number;
  minutesSaved: number;
  clerkTimeVerdict: OutcomeVerdict;
  orderReadyVerdict: OutcomeVerdict;
  talliesSaved: number;
  downgradeReasons: string[];
}

export interface DowngradeEntry {
  date: string;
  scope: string;
  mealOrOp: string;
  measure: string;
  reason: string;
}

export interface MealAverageRow {
  meal: MealType;
  n: number;
  manualCoveragePct: number;
  systemCoveragePct: number;
  diffPts: number;
  recoveredA: number;
  avoidedWasteD: number;
  newWasteH: number;
  avoidedWrongF: number;
  remainingMissed: number;
  remainingWaste: number;
  remainingWrong: number;
}

export interface DailySeriesPoint {
  date: string;
  manualCoveragePct: number;
  systemCoveragePct: number;
  diffPts: number;
}

export interface AveragesSummary {
  nDays: number;
  nRows: number;
  meanManualCoveragePct: number;
  meanSystemCoveragePct: number;
  meanDiffPts: number;
  minDiffPts: number;
  maxDiffPts: number;
  totals: {
    needed: number;
    manualCovered: number;
    systemCovered: number;
    manualMissed: number;
    systemMissed: number;
    manualWasted: number;
    systemWasted: number;
    manualWrongDiet: number;
    systemWrongDiet: number;
    manualMismatch: number;
    systemMismatch: number;
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
    g: number;
    h: number;
    talliesAfter11: number;
  };
  mismatchReductionPct: number;
  meanClerkHoursSavedPerDay: number;
  verdictCounts: {
    improvement: number;
    noChange: number;
    downgrade: number;
  };
  downgrades: DowngradeEntry[];
  byMeal: MealAverageRow[];
  dailySeries: DailySeriesPoint[];
  dataLabel: string;
}

/**
 * Validates all 6 identities from 04_OUTCOME_CALCULATION_METHOD.md §2.
 */
export function validateDayRecord(rec: DayRecord): ValidationError[] {
  const errors: ValidationError[] = [];
  const mode = rec.mode ?? 'Detailed';

  const nonNegFields: Array<[keyof DayRecord, string]> = [
    ['needed', 'Needed'],
    ['manual_ordered', 'Manual ordered'],
    ['manual_covered', 'Manual covered'],
    ['manual_missed', 'Manual missed'],
    ['manual_wasted', 'Manual wasted'],
    ['manual_wrong_diet', 'Manual wrong diet'],
  ];

  for (const [k, label] of nonNegFields) {
    const v = rec[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
      errors.push({ field: k, message: `${label} must be a whole number ≥ 0.` });
    }
  }

  if (rec.needed !== rec.manual_covered + rec.manual_missed) {
    errors.push({
      field: 'needed',
      message: `Needed (${rec.needed}) must equal manual covered (${rec.manual_covered}) + manual missed (${rec.manual_missed}).`,
    });
  }

  if (rec.manual_ordered !== rec.manual_covered + rec.manual_wasted) {
    errors.push({
      field: 'manual_ordered',
      message: `Manual ordered (${rec.manual_ordered}) must equal manual covered (${rec.manual_covered}) + manual wasted (${rec.manual_wasted}).`,
    });
  }

  if (rec.manual_wrong_diet > rec.manual_covered) {
    errors.push({
      field: 'manual_wrong_diet',
      message: `Manual wrong diet (${rec.manual_wrong_diet}) cannot exceed manual covered (${rec.manual_covered}).`,
    });
  }

  if (mode === 'Detailed') {
    const a = rec.missed_catchable_a ?? -1;
    const b = rec.missed_after_cutoff_b ?? -1;
    const c = rec.missed_no_diet_c ?? -1;
    const d = rec.wasted_avoidable_d ?? -1;
    const e = rec.wasted_unavoidable_e ?? -1;
    const h = rec.system_new_waste_h ?? -1;
    const f = rec.wrong_avoidable_f ?? -1;
    const g = rec.wrong_unavoidable_g ?? -1;

    const detailFields: Array<[string, number, string]> = [
      ['missed_catchable_a', a, 'Missed catchable (a)'],
      ['missed_after_cutoff_b', b, 'Missed after cut-off (b)'],
      ['missed_no_diet_c', c, 'Missed without diet (c)'],
      ['wasted_avoidable_d', d, 'Wasted avoidable (d)'],
      ['wasted_unavoidable_e', e, 'Wasted unavoidable (e)'],
      ['system_new_waste_h', h, 'System new waste (h)'],
      ['wrong_avoidable_f', f, 'Wrong diet avoidable (f)'],
      ['wrong_unavoidable_g', g, 'Wrong diet unavoidable (g)'],
    ];

    for (const [field, val, label] of detailFields) {
      if (!Number.isInteger(val) || val < 0) {
        errors.push({ field, message: `${label} must be a whole number ≥ 0 in Detailed mode.` });
      }
    }

    if (a >= 0 && b >= 0 && c >= 0 && rec.manual_missed !== a + b + c) {
      errors.push({
        field: 'missed_catchable_a',
        message: `Manual missed (${rec.manual_missed}) must equal a + b + c (${a} + ${b} + ${c} = ${a + b + c}).`,
      });
    }

    if (d >= 0 && e >= 0 && rec.manual_wasted !== d + e) {
      errors.push({
        field: 'wasted_avoidable_d',
        message: `Manual wasted (${rec.manual_wasted}) must equal d + e (${d} + ${e} = ${d + e}).`,
      });
    }

    if (f >= 0 && g >= 0 && rec.manual_wrong_diet !== f + g) {
      errors.push({
        field: 'wrong_avoidable_f',
        message: `Manual wrong diet (${rec.manual_wrong_diet}) must equal f + g (${f} + ${g} = ${f + g}).`,
      });
    }
  }

  return errors;
}

/**
 * Pure calculation of "with system" figures (04 §3.1 Detailed & §3.2 Summary).
 */
export function withSystem(rec: DayRecord, rates: EstimationRate[]): WithSystemResult {
  const mode = rec.mode ?? (rec.missed_catchable_a === undefined ? 'Summary' : 'Detailed');
  const rate = rates.find((r) => r.meal === rec.meal) ?? null;

  let a: number;
  let b: number;
  let c: number;
  let d: number;
  let e: number;
  let f: number;
  let g: number;
  let h: number;

  if (mode === 'Summary') {
    const rA = rate?.share_missed_catchable ?? 0;
    const rD = rate?.share_wasted_avoidable ?? 0;
    const rF = rate?.share_wrong_avoidable ?? 0;
    const rH = rate?.new_waste_per_ordered ?? 0;

    a = Math.min(rec.manual_missed, Math.round(rec.manual_missed * rA));
    b = rec.manual_missed - a;
    c = 0;
    d = Math.min(rec.manual_wasted, Math.round(rec.manual_wasted * rD));
    e = rec.manual_wasted - d;
    f = Math.min(rec.manual_wrong_diet, Math.round(rec.manual_wrong_diet * rF));
    g = rec.manual_wrong_diet - f;
    h = Math.round(rec.manual_ordered * rH);
  } else {
    a = rec.missed_catchable_a ?? 0;
    b = rec.missed_after_cutoff_b ?? 0;
    c = rec.missed_no_diet_c ?? 0;
    d = rec.wasted_avoidable_d ?? 0;
    e = rec.wasted_unavoidable_e ?? 0;
    f = rec.wrong_avoidable_f ?? 0;
    g = rec.wrong_unavoidable_g ?? 0;
    h = rec.system_new_waste_h ?? 0;
  }

  const systemOrdered = rec.manual_ordered + a + h - d;
  const systemCovered = rec.manual_covered + a;
  const systemMissed = rec.manual_missed - a;
  const systemWasted = e + h;
  const systemWrongDiet = g;

  const manualCoveragePct = rec.needed > 0 ? (rec.manual_covered / rec.needed) * 100 : 100;
  const systemCoveragePct = rec.needed > 0 ? (systemCovered / rec.needed) * 100 : 100;
  const coverageDiffPts = systemCoveragePct - manualCoveragePct;

  const manualMismatch = rec.manual_missed + rec.manual_wasted + rec.manual_wrong_diet;
  const systemMismatch = systemMissed + systemWasted + systemWrongDiet;

  const isEstimated = mode === 'Summary' || rec.source === 'Estimated';
  const displaySource = mode === 'Summary' ? 'Estimated (summary mode)' : rec.source;

  return {
    mode,
    isEstimated,
    displaySource,
    usedRate: mode === 'Summary' ? rate : null,
    a,
    b,
    c,
    d,
    e,
    f,
    g,
    h,
    systemOrdered,
    systemCovered,
    systemMissed,
    systemWasted,
    systemWrongDiet,
    manualCoveragePct,
    systemCoveragePct,
    coverageDiffPts,
    manualMismatch,
    systemMismatch,
  };
}

/**
 * Classifies Improvement / No change / Downgrade per measure (04 §4).
 */
export function classify(rec: DayRecord, computed: WithSystemResult): ClassificationResult {
  const downgradeReasons: string[] = [];

  const covered: OutcomeVerdict =
    computed.systemCovered > rec.manual_covered
      ? 'Improvement'
      : computed.systemCovered < rec.manual_covered
        ? 'Downgrade'
        : 'No change';

  const missed: OutcomeVerdict =
    computed.systemMissed < rec.manual_missed
      ? 'Improvement'
      : computed.systemMissed > rec.manual_missed
        ? 'Downgrade'
        : 'No change';

  const wasted: OutcomeVerdict =
    computed.h > 0 && computed.systemWasted > rec.manual_wasted
      ? 'Downgrade'
      : computed.systemWasted < rec.manual_wasted
        ? 'Improvement'
        : 'No change';

  const wrongDiet: OutcomeVerdict =
    computed.systemWrongDiet < rec.manual_wrong_diet
      ? 'Improvement'
      : computed.systemWrongDiet > rec.manual_wrong_diet
        ? 'Downgrade'
        : 'No change';

  if (computed.h > 0) {
    downgradeReasons.push(
      `New waste h = ${computed.h} portion${computed.h === 1 ? '' : 's'} ordered for late admissions who left before the meal.`,
    );
  }

  let overall: OutcomeVerdict = 'No change';
  if (computed.h > 0 && computed.systemWasted > rec.manual_wasted) {
    overall = 'Downgrade';
  } else if (
    computed.systemCovered > rec.manual_covered ||
    computed.systemWasted < rec.manual_wasted ||
    computed.systemWrongDiet < rec.manual_wrong_diet
  ) {
    overall = 'Improvement';
  }

  return { overall, covered, missed, wasted, wrongDiet, downgradeReasons };
}

function parseHHMM(hhmm: string): number | null {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

/**
 * Classifies day-level clerk time and order-ready timing (04 §3.3 & §4).
 */
export function classifyOperation(
  op: DayOperation,
  reviewMinutesPerWard = 2,
  wardCount = 47,
): OperationClassification {
  const systemMinutes =
    op.system_clerk_minutes > 0 ? op.system_clerk_minutes : wardCount * reviewMinutesPerWard;
  const minutesSaved = op.manual_clerk_minutes - systemMinutes;
  const downgradeReasons: string[] = [];

  const clerkTimeVerdict: OutcomeVerdict =
    systemMinutes < op.manual_clerk_minutes
      ? 'Improvement'
      : systemMinutes > op.manual_clerk_minutes
        ? 'Downgrade'
        : 'No change';

  if (clerkTimeVerdict === 'Downgrade') {
    downgradeReasons.push(
      `System clerk time (${systemMinutes} min) exceeded manual clerk time (${op.manual_clerk_minutes} min).`,
    );
  }

  const manualReadyMin = parseHHMM(op.manual_order_ready);
  const sysReadyMin = parseHHMM(op.system_order_ready);
  let orderReadyVerdict: OutcomeVerdict = 'No change';
  if (manualReadyMin !== null && sysReadyMin !== null) {
    if (sysReadyMin < manualReadyMin) {
      orderReadyVerdict = 'Improvement';
    } else if (sysReadyMin > manualReadyMin) {
      orderReadyVerdict = 'Downgrade';
      downgradeReasons.push(
        `Order ready ${op.system_order_ready} instead of ${op.manual_order_ready}; based on a later count.`,
      );
    }
  }

  return {
    manualMinutes: op.manual_clerk_minutes,
    systemMinutes,
    minutesSaved,
    clerkTimeVerdict,
    orderReadyVerdict,
    talliesSaved: op.clerk_tallies_after_11,
    downgradeReasons,
  };
}

export function deriveDataLabel(sources: DataSource[], hasEstimatedMode = false): string {
  const uniq = new Set(sources);
  if (hasEstimatedMode) uniq.add('Estimated');
  if (uniq.size === 0) return 'No data';
  if (uniq.size === 1) return [...uniq][0];
  return `Mixed (${[...uniq].join(' + ')})`;
}

export function filterDayRecords(records: DayRecord[], filters: OutcomeFilters): DayRecord[] {
  return records.filter((r) => {
    if (filters.dateFrom && r.date < filters.dateFrom) return false;
    if (filters.dateTo && r.date > filters.dateTo) return false;
    if (filters.scope && r.scope !== filters.scope) return false;
    if (filters.meal !== 'All' && r.meal !== filters.meal) return false;
    if (filters.source !== 'All' && r.source !== filters.source) return false;
    return true;
  });
}

/**
 * Computes all averages and breakdowns over the filtered set (04 §7).
 */
export function averages(
  records: DayRecord[],
  operations: DayOperation[],
  rates: EstimationRate[],
  filters: OutcomeFilters,
  reviewMinutesPerWard = 2,
): AveragesSummary {
  const filtered = filterDayRecords(records, filters);
  const uniqueDates = [...new Set(filtered.map((r) => r.date))].sort();
  const nDays = uniqueDates.length;

  const totals = {
    needed: 0,
    manualCovered: 0,
    systemCovered: 0,
    manualMissed: 0,
    systemMissed: 0,
    manualWasted: 0,
    systemWasted: 0,
    manualWrongDiet: 0,
    systemWrongDiet: 0,
    manualMismatch: 0,
    systemMismatch: 0,
    a: 0,
    b: 0,
    c: 0,
    d: 0,
    e: 0,
    f: 0,
    g: 0,
    h: 0,
    talliesAfter11: 0,
  };

  const downgrades: DowngradeEntry[] = [];
  const verdictCounts = { improvement: 0, noChange: 0, downgrade: 0 };

  const mealBuckets: Record<
    MealType,
    {
      manualPcts: number[];
      systemPcts: number[];
      a: number;
      d: number;
      h: number;
      f: number;
      remMissed: number;
      remWaste: number;
      remWrong: number;
    }
  > = {
    Dinner: { manualPcts: [], systemPcts: [], a: 0, d: 0, h: 0, f: 0, remMissed: 0, remWaste: 0, remWrong: 0 },
    Breakfast: { manualPcts: [], systemPcts: [], a: 0, d: 0, h: 0, f: 0, remMissed: 0, remWaste: 0, remWrong: 0 },
    Lunch: { manualPcts: [], systemPcts: [], a: 0, d: 0, h: 0, f: 0, remMissed: 0, remWaste: 0, remWrong: 0 },
  };

  const byDate = new Map<string, { manualPcts: number[]; systemPcts: number[] }>();
  const rowManualPcts: number[] = [];
  const rowSystemPcts: number[] = [];
  const rowDiffs: number[] = [];
  let hasEstimatedMode = false;

  for (const r of filtered) {
    const comp = withSystem(r, rates);
    if (comp.isEstimated) hasEstimatedMode = true;
    const cls = classify(r, comp);

    totals.needed += r.needed;
    totals.manualCovered += r.manual_covered;
    totals.systemCovered += comp.systemCovered;
    totals.manualMissed += r.manual_missed;
    totals.systemMissed += comp.systemMissed;
    totals.manualWasted += r.manual_wasted;
    totals.systemWasted += comp.systemWasted;
    totals.manualWrongDiet += r.manual_wrong_diet;
    totals.systemWrongDiet += comp.systemWrongDiet;
    totals.manualMismatch += comp.manualMismatch;
    totals.systemMismatch += comp.systemMismatch;
    totals.a += comp.a;
    totals.b += comp.b;
    totals.c += comp.c;
    totals.d += comp.d;
    totals.e += comp.e;
    totals.f += comp.f;
    totals.g += comp.g;
    totals.h += comp.h;

    rowManualPcts.push(comp.manualCoveragePct);
    rowSystemPcts.push(comp.systemCoveragePct);
    rowDiffs.push(comp.coverageDiffPts);

    const mb = mealBuckets[r.meal];
    mb.manualPcts.push(comp.manualCoveragePct);
    mb.systemPcts.push(comp.systemCoveragePct);
    mb.a += comp.a;
    mb.d += comp.d;
    mb.h += comp.h;
    mb.f += comp.f;
    mb.remMissed += comp.systemMissed;
    mb.remWaste += comp.systemWasted;
    mb.remWrong += comp.systemWrongDiet;

    const db = byDate.get(r.date) ?? { manualPcts: [], systemPcts: [] };
    db.manualPcts.push(comp.manualCoveragePct);
    db.systemPcts.push(comp.systemCoveragePct);
    byDate.set(r.date, db);

    if (cls.overall === 'Improvement') verdictCounts.improvement++;
    else if (cls.overall === 'Downgrade') verdictCounts.downgrade++;
    else verdictCounts.noChange++;

    if (comp.h > 0) {
      downgrades.push({
        date: r.date,
        scope: r.scope,
        mealOrOp: r.meal,
        measure: 'New waste (h)',
        reason: `${comp.h} portion${comp.h === 1 ? '' : 's'} ordered for late admissions who left before ${r.meal.toLowerCase()}.`,
      });
    }
  }

  // Operations for selected date range (hospital-level operations)
  const filteredOps = operations.filter((op) => {
    if (filters.dateFrom && op.date < filters.dateFrom) return false;
    if (filters.dateTo && op.date > filters.dateTo) return false;
    if (filters.source !== 'All' && op.source !== filters.source) return false;
    return true;
  });

  let totalMinutesSaved = 0;
  for (const op of filteredOps) {
    const oc = classifyOperation(op, reviewMinutesPerWard);
    totalMinutesSaved += oc.minutesSaved;
    totals.talliesAfter11 += op.clerk_tallies_after_11;
    if (oc.orderReadyVerdict === 'Downgrade') {
      downgrades.push({
        date: op.date,
        scope: op.scope,
        mealOrOp: 'Day operations',
        measure: 'Order ready time',
        reason: oc.downgradeReasons[0] ?? `Order ready ${op.system_order_ready} instead of ${op.manual_order_ready}.`,
      });
    }
    if (oc.clerkTimeVerdict === 'Downgrade') {
      downgrades.push({
        date: op.date,
        scope: op.scope,
        mealOrOp: 'Day operations',
        measure: 'Clerk time',
        reason: `System clerk time (${oc.systemMinutes} min) exceeded manual (${oc.manualMinutes} min).`,
      });
    }
  }

  const mean = (arr: number[]) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0);

  const byMeal: MealAverageRow[] = (['Dinner', 'Breakfast', 'Lunch'] as MealType[])
    .filter((m) => mealBuckets[m].manualPcts.length > 0)
    .map((m) => {
      const b = mealBuckets[m];
      const man = mean(b.manualPcts);
      const sys = mean(b.systemPcts);
      return {
        meal: m,
        n: b.manualPcts.length,
        manualCoveragePct: man,
        systemCoveragePct: sys,
        diffPts: sys - man,
        recoveredA: b.a,
        avoidedWasteD: b.d,
        newWasteH: b.h,
        avoidedWrongF: b.f,
        remainingMissed: b.remMissed,
        remainingWaste: b.remWaste,
        remainingWrong: b.remWrong,
      };
    });

  const dailySeries: DailySeriesPoint[] = uniqueDates.map((d) => {
    const b = byDate.get(d)!;
    const man = mean(b.manualPcts);
    const sys = mean(b.systemPcts);
    return {
      date: d,
      manualCoveragePct: Number(man.toFixed(1)),
      systemCoveragePct: Number(sys.toFixed(1)),
      diffPts: Number((sys - man).toFixed(1)),
    };
  });

  const meanManualCoveragePct = mean(rowManualPcts);
  const meanSystemCoveragePct = mean(rowSystemPcts);
  const meanDiffPts = meanSystemCoveragePct - meanManualCoveragePct;
  const minDiffPts = rowDiffs.length ? Math.min(...rowDiffs) : 0;
  const maxDiffPts = rowDiffs.length ? Math.max(...rowDiffs) : 0;

  const mismatchReductionPct =
    totals.manualMismatch > 0
      ? ((totals.manualMismatch - totals.systemMismatch) / totals.manualMismatch) * 100
      : 0;

  const meanClerkHoursSavedPerDay =
    filteredOps.length > 0 ? totalMinutesSaved / filteredOps.length / 60 : 0;

  return {
    nDays,
    nRows: filtered.length,
    meanManualCoveragePct,
    meanSystemCoveragePct,
    meanDiffPts,
    minDiffPts,
    maxDiffPts,
    totals,
    mismatchReductionPct,
    meanClerkHoursSavedPerDay,
    verdictCounts,
    downgrades,
    byMeal,
    dailySeries,
    dataLabel: deriveDataLabel(
      filtered.map((r) => r.source),
      hasEstimatedMode,
    ),
  };
}

export function formatNiceDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = parseInt(parts[1], 10) - 1;
  return `${parts[2]} ${months[m] ?? parts[1]} ${parts[0]}`;
}

export function buildDaySentenceSummary(rec: DayRecord, comp: WithSystemResult): string {
  const scopeLabel = rec.scope === 'HOSPITAL' ? 'All hospital wards' : rec.ward_name || rec.scope;
  const mealLabel = rec.meal.toLowerCase();
  const remDetail =
    comp.mode === 'Detailed'
      ? ` (${comp.b} admitted after the cut-off, ${comp.c} had no diet at the cut-off)`
      : ' (estimated via summary-mode rates)';

  return (
    `${formatNiceDate(rec.date)}, ${scopeLabel}, ${mealLabel}: ` +
    `${rec.needed} patients needed a meal; ${rec.manual_covered} got one from the order, ` +
    `${rec.manual_missed} were missed and ${rec.manual_wasted} portions went to patients who had left. ` +
    `With the system, ${comp.systemCovered} would have been covered: ` +
    `${comp.a} more patient${comp.a === 1 ? '' : 's'} caught; ` +
    `${comp.systemMissed} miss${comp.systemMissed === 1 ? '' : 'es'} remain${remDetail}.`
  );
}

const CSV_COLUMNS = [
  'date',
  'scope',
  'ward_name',
  'source',
  'meal',
  'manual_count_time',
  'system_count_time',
  'needed',
  'manual_ordered',
  'manual_covered',
  'manual_missed',
  'manual_wasted',
  'manual_wrong_diet',
  'missed_catchable_a',
  'missed_after_cutoff_b',
  'missed_no_diet_c',
  'wasted_avoidable_d',
  'wasted_unavoidable_e',
  'system_new_waste_h',
  'wrong_avoidable_f',
  'wrong_unavoidable_g',
  'mode',
  'notes',
] as const;

function csvEsc(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function recordsToCsv(records: DayRecord[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const r of records) {
    lines.push(CSV_COLUMNS.map((c) => csvEsc(r[c as keyof DayRecord] ?? '')).join(','));
  }
  return lines.join('\n') + '\n';
}

export function parseCsvRows(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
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
      if (row.some((x) => x.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((x) => x.length > 0)) rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (vals[idx] ?? '').trim();
    });
    return obj;
  });
}

export function parseDayRecordsImport(rawText: string): {
  records: DayRecord[];
  errors: Array<{ row: number; message: string }>;
} {
  const trimmed = rawText.trim();
  const errors: Array<{ row: number; message: string }> = [];
  const records: DayRecord[] = [];

  let rawItems: unknown[] = [];
  if (trimmed.startsWith('[')) {
    try {
      rawItems = JSON.parse(trimmed) as unknown[];
    } catch (e) {
      return { records: [], errors: [{ row: 0, message: `Invalid JSON: ${(e as Error).message}` }] };
    }
  } else {
    const csvRows = parseCsvRows(trimmed);
    const numKeys = new Set([
      'needed',
      'manual_ordered',
      'manual_covered',
      'manual_missed',
      'manual_wasted',
      'manual_wrong_diet',
      'missed_catchable_a',
      'missed_after_cutoff_b',
      'missed_no_diet_c',
      'wasted_avoidable_d',
      'wasted_unavoidable_e',
      'system_new_waste_h',
      'wrong_avoidable_f',
      'wrong_unavoidable_g',
    ]);
    rawItems = csvRows.map((row) => {
      const obj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        if (numKeys.has(k)) {
          if (v !== '') obj[k] = Number(v);
        } else {
          obj[k] = v;
        }
      }
      if (!obj.mode) {
        obj.mode = obj.missed_catchable_a === undefined ? 'Summary' : 'Detailed';
      }
      return obj;
    });
  }

  rawItems.forEach((item, idx) => {
    const rowNum = idx + 1;
    const parsed = DayRecordSchema.safeParse(item);
    if (!parsed.success) {
      errors.push({
        row: rowNum,
        message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      return;
    }
    const idErrors = validateDayRecord(parsed.data);
    if (idErrors.length > 0) {
      errors.push({
        row: rowNum,
        message: idErrors.map((e) => e.message).join(' '),
      });
      return;
    }
    records.push(parsed.data);
  });

  return { records, errors };
}
