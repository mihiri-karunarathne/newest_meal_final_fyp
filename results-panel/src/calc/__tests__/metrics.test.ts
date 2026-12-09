import { describe, expect, it } from 'vitest';
import seedDayRecords from '../../../data/day-records.json';
import seedRates from '../../../data/estimation-rates.json';
import seedTestResults from '../../../data/test-results.json';
import { DayRecord, EstimationRate, TestResultsPayload } from '../../types';
import { byLevel, computeErrorRates, defectCounts, formatAccuracy } from '../metrics';

const TEST_DATA = seedTestResults as TestResultsPayload;
const DAY_RECORDS = seedDayRecords as DayRecord[];
const RATES = seedRates as EstimationRate[];

describe('C-7 New Results Panel calculations (byLevel, defectCounts, error rates, accuracy)', () => {
  it('byLevel totals equal cycle totals and pass rate uses executed (passed + failed) only', () => {
    for (const cycle of TEST_DATA.cycles) {
      const cycleRows = TEST_DATA.results.filter((r) => r.cycle === cycle.id);
      const { rows, all } = byLevel(TEST_DATA.testCases, TEST_DATA.results, cycle.id);

      const sumTotal = rows.reduce((s, r) => s + r.total, 0);
      const sumPassed = rows.reduce((s, r) => s + r.passed, 0);
      const sumFailed = rows.reduce((s, r) => s + r.failed, 0);
      const sumBlocked = rows.reduce((s, r) => s + r.blocked, 0);
      const sumNotRun = rows.reduce((s, r) => s + r.notRun, 0);

      expect(sumTotal).toBe(cycleRows.length);
      expect(all.total).toBe(cycleRows.length);
      expect(all.executed).toBe(sumPassed + sumFailed);
      expect(all.blocked).toBe(sumBlocked);
      expect(all.notRun).toBe(sumNotRun);

      if (all.executed > 0) {
        const expectedRate = Number(((all.passed / all.executed) * 100).toFixed(1));
        expect(all.passRatePct).toBe(expectedRate);
      } else {
        expect(all.passRatePct).toBeNull();
      }
    }

    // Specific C3 reconciliation check (98 total, 65 executed = 63 passed + 2 failed)
    const c3 = byLevel(TEST_DATA.testCases, TEST_DATA.results, 'C3');
    expect(c3.all.total).toBe(98);
    expect(c3.all.executed).toBe(65);
    expect(c3.all.passed).toBe(63);
    expect(c3.all.failed).toBe(2);
    expect(c3.all.blocked).toBe(3);
    expect(c3.all.notRun).toBe(30);
    expect(c3.all.passRatePct).toBe(96.9);
  });

  it('defectCounts matrix rows and columns sum to total defects in DEFECT_LOG.csv', () => {
    const dc = defectCounts(TEST_DATA.defects, TEST_DATA.testCases);
    expect(dc.total).toBe(TEST_DATA.defects.length);
    expect(dc.total).toBeGreaterThanOrEqual(5);
    for (const id of ['DEF-001', 'DEF-002', 'DEF-003', 'DEF-004', 'DEF-005']) {
      expect(TEST_DATA.defects.some((d) => d.id === id)).toBe(true);
    }

    const sevTotalRow = dc.severityStatusMatrix.find((r) => r.severity === 'Total')!;
    const sevBodyRows = dc.severityStatusMatrix.filter((r) => r.severity !== 'Total');
    expect(sevTotalRow.total).toBe(dc.total);
    expect(sevBodyRows.reduce((s, r) => s + r.total, 0)).toBe(dc.total);
    expect(
      sevTotalRow.open + sevTotalRow.fixedAwaitingRetest + sevTotalRow.closed + sevTotalRow.reopened,
    ).toBe(dc.total);

    const catTotalRow = dc.categorySeverityTable.find((r) => r.category === 'Total')!;
    const catBodyRows = dc.categorySeverityTable.filter((r) => r.category !== 'Total');
    expect(catTotalRow.total).toBe(dc.total);
    expect(catBodyRows.reduce((s, r) => s + r.total, 0)).toBe(dc.total);
    expect(catTotalRow.critical + catTotalRow.high + catTotalRow.medium + catTotalRow.low).toBe(
      dc.total,
    );
  });

  it('computes exact error rates for W01 2025-12-01 Dinner (manual missed/100 = 20.8, system = 18.8)', () => {
    const w01Dinner = DAY_RECORDS.find(
      (r) => r.date === '2025-12-01' && r.scope === 'W01' && r.meal === 'Dinner',
    )!;
    expect(w01Dinner).toBeDefined();

    const er = computeErrorRates([w01Dinner], RATES);
    // Manual missed: 10 / 48 * 100 = 20.833 -> 20.8; System missed: 9 / 48 * 100 = 18.75 -> 18.8
    expect(er.missedPer100Needed.manual).toBe(20.8);
    expect(er.missedPer100Needed.system).toBe(18.8);
    // Manual wasted: 8 / 46 * 100 = 17.4; System wasted: 5 / 44 * 100 = 11.4
    expect(er.wastedPer100Ordered.manual).toBe(17.4);
    expect(er.wastedPer100Ordered.system).toBe(11.4);
    // Manual wrong: 1 / 38 * 100 = 2.6; System wrong: 0 / 39 * 100 = 0.0
    expect(er.wrongPer100Covered.manual).toBe(2.6);
    expect(er.wrongPer100Covered.system).toBe(0);
    // Manual mismatch: 19 / 48 * 100 = 39.6; System mismatch: 14 / 48 * 100 = 29.2
    expect(er.mismatchPer100Needed.manual).toBe(39.6);
    expect(er.mismatchPer100Needed.system).toBe(29.2);
  });

  it('formatAccuracy returns "Not run" when denominator is 0 and "x of y (z%)" otherwise', () => {
    expect(formatAccuracy(0, 0)).toBe('Not run');
    expect(formatAccuracy(7, 7)).toBe('7 of 7 (100.0%)');
    expect(formatAccuracy(4, 5)).toBe('4 of 5 (80.0%)');
  });
});
