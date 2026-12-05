import { describe, expect, it } from 'vitest';
import seedDayRecords from '../../data/day-records.json';
import seedDayOps from '../../data/day-operations.json';
import seedRates from '../../data/estimation-rates.json';
import { DayOperation, DayRecord, EstimationRate } from '../types';
import {
  averages,
  buildDaySentenceSummary,
  classify,
  classifyOperation,
  parseDayRecordsImport,
  recordsToCsv,
  validateDayRecord,
  withSystem,
} from './outcomes';

const RECORDS = seedDayRecords as DayRecord[];
const OPS = seedDayOps as DayOperation[];
const RATES = seedRates as EstimationRate[];

describe('04 Outcome Calculation Method — validation, hand examples, and synthetic seed averages', () => {
  it('enforces all 6 validation identities in 04 §2', () => {
    const validRow = RECORDS[0];
    expect(validateDayRecord(validRow)).toEqual([]);

    // 1. needed != covered + missed
    expect(validateDayRecord({ ...validRow, needed: 99 }).some((e) => e.field === 'needed')).toBe(true);
    // 2. ordered != covered + wasted
    expect(validateDayRecord({ ...validRow, manual_ordered: 99 }).some((e) => e.field === 'manual_ordered')).toBe(true);
    // 3. missed != a + b + c
    expect(validateDayRecord({ ...validRow, missed_catchable_a: 5 }).some((e) => e.field === 'missed_catchable_a')).toBe(true);
    // 4. wasted != d + e
    expect(validateDayRecord({ ...validRow, wasted_avoidable_d: 1 }).some((e) => e.field === 'wasted_avoidable_d')).toBe(true);
    // 5. wrong != f + g
    expect(validateDayRecord({ ...validRow, wrong_avoidable_f: 0 }).some((e) => e.field === 'wrong_avoidable_f')).toBe(true);
    // 6. wrong > covered
    expect(
      validateDayRecord({
        ...validRow,
        manual_wrong_diet: 40,
        wrong_avoidable_f: 40,
        wrong_unavoidable_g: 0,
      }).some((e) => e.field === 'manual_wrong_diet'),
    ).toBe(true);
  });

  it('reproduces Detailed-mode hand calculation for first W01 2025-12-01 Dinner row', () => {
    const w01Dinner = RECORDS.find(
      (r) => r.date === '2025-12-01' && r.scope === 'W01' && r.meal === 'Dinner',
    )!;
    expect(w01Dinner).toBeDefined();

    const comp = withSystem(w01Dinner, RATES);
    expect(comp.systemCovered).toBe(39); // 38 + 1
    expect(comp.systemMissed).toBe(9);   // 10 - 1 = 6 + 3
    expect(comp.systemWasted).toBe(5);   // e=5 + h=0
    expect(comp.systemWrongDiet).toBe(0); // g=0
    expect(comp.systemOrdered).toBe(44); // 46 + 1 + 0 - 3
    expect(comp.manualMismatch).toBe(19); // 10 + 8 + 1
    expect(comp.systemMismatch).toBe(14); // 9 + 5 + 0

    const cls = classify(w01Dinner, comp);
    expect(cls.overall).toBe('Improvement');

    const sentence = buildDaySentenceSummary(w01Dinner, comp);
    expect(sentence).toContain('01 Dec 2025');
    expect(sentence).toContain('48 patients needed a meal');
    expect(sentence).toContain('39 would have been covered');
    expect(sentence).toContain('6 admitted after the cut-off, 3 had no diet at the cut-off');
  });

  it('computes Summary-mode estimates from default rates and labels them Estimated (summary mode)', () => {
    const summaryRow: DayRecord = {
      date: '2025-12-10',
      scope: 'W01',
      ward_name: 'Medical Ward 01',
      source: 'Hospital record',
      meal: 'Lunch',
      manual_count_time: '08:00',
      system_count_time: '07:00 (+1)',
      needed: 40,
      manual_ordered: 38,
      manual_covered: 30,
      manual_missed: 10,
      manual_wasted: 8,
      manual_wrong_diet: 2,
      mode: 'Summary',
      notes: '',
    };
    expect(validateDayRecord(summaryRow)).toEqual([]);

    const comp = withSystem(summaryRow, RATES);
    expect(comp.isEstimated).toBe(true);
    expect(comp.displaySource).toBe('Estimated (summary mode)');
    expect(comp.a).toBe(Math.round(10 * 0.5977)); // 6
    expect(comp.d).toBe(Math.round(8 * 0.8867));  // 7
    expect(comp.f).toBe(Math.round(2 * 0.4271));  // 1
    expect(comp.h).toBe(Math.round(38 * 0.012));  // 0
    expect(comp.systemCovered).toBe(36);
  });

  it('flags downgrades for new waste (h > 0) and later order-ready time', () => {
    const dec05Op = OPS.find((o) => o.date === '2025-12-05')!;
    const opCls = classifyOperation(dec05Op, 2);
    expect(opCls.orderReadyVerdict).toBe('Downgrade');
    expect(opCls.downgradeReasons[0]).toContain('12:00 instead of 11:50');
  });

  it('reproduces exact 30-day synthetic hospital-level means (04 §7): Dinner 82.4 -> 87.4, Breakfast 72.3 -> 76.9, Lunch 67.2 -> 86.8', () => {
    const summary = averages(
      RECORDS,
      OPS,
      RATES,
      {
        dateFrom: '2025-12-01',
        dateTo: '2025-12-30',
        scope: 'HOSPITAL',
        meal: 'All',
        source: 'All',
      },
      2,
    );

    expect(summary.nDays).toBe(30);
    expect(summary.dataLabel).toBe('Synthetic');

    const dinner = summary.byMeal.find((m) => m.meal === 'Dinner')!;
    const breakfast = summary.byMeal.find((m) => m.meal === 'Breakfast')!;
    const lunch = summary.byMeal.find((m) => m.meal === 'Lunch')!;

    expect(Number(dinner.manualCoveragePct.toFixed(1))).toBe(82.4);
    expect(Number(dinner.systemCoveragePct.toFixed(1))).toBe(87.4);

    expect(Number(breakfast.manualCoveragePct.toFixed(1))).toBe(72.3);
    expect(Number(breakfast.systemCoveragePct.toFixed(1))).toBe(76.9);

    expect(Number(lunch.manualCoveragePct.toFixed(1))).toBe(67.2);
    expect(Number(lunch.systemCoveragePct.toFixed(1))).toBe(86.8);

    expect(summary.downgrades.length).toBeGreaterThan(0);
    expect(summary.meanClerkHoursSavedPerDay).toBeGreaterThan(25);
  });

  it('preserves records identically through CSV export -> import round-trip', () => {
    const sample = RECORDS.slice(0, 15);
    const csv = recordsToCsv(sample);
    const { records, errors } = parseDayRecordsImport(csv);
    expect(errors).toEqual([]);
    expect(records).toEqual(sample);
  });
});
