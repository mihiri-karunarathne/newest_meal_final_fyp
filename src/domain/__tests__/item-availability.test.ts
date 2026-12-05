import { describe, expect, it } from 'vitest';
import { evaluateItemAvailability, selectSuggestedSubstitutes } from '../item-availability';

describe('Item monthly/yearly Rs. availability and Schedule 1 substitute suggestions', () => {
  it('hard-blocks Apple when monthly remaining Rs. is under Rs. 500 threshold', () => {
    const res = evaluateItemAvailability({
      foodItemId: 'apple-1',
      serial: '2010',
      name: 'Apple',
      orderUnit: 'kg',
      unitPriceRs: 1200,
      monthlyQtyLimit: 20,
      monthlyBudgetRs: 5000,
      yearlyQtyLimit: null,
      yearlyBudgetRs: 50000,
      minRemainingRs: 500,
      mtdQtyUsed: 4,
      mtdSpentRs: 4600, // only Rs. 400 remaining (< Rs. 500)
      ytdQtyUsed: 10,
      ytdSpentRs: 12000,
    });

    expect(res.status).toBe('BLOCKED');
    expect(res.blocked).toBe(true);
    expect(res.monthlyRemainingRs).toBe(400);
    expect(res.blockReason).toContain('Rs. 400.00');
    expect(res.blockReason).toContain('Rs. 500.00');
  });

  it('hard-blocks when yearly Rs. allocation is exhausted even if monthly is open', () => {
    const res = evaluateItemAvailability({
      foodItemId: 'apple-1',
      serial: '2010',
      name: 'Apple',
      orderUnit: 'kg',
      unitPriceRs: 1200,
      monthlyQtyLimit: null,
      monthlyBudgetRs: 5000,
      yearlyQtyLimit: null,
      yearlyBudgetRs: 20000,
      minRemainingRs: 500,
      mtdQtyUsed: 0,
      mtdSpentRs: 0,
      ytdQtyUsed: 17,
      ytdSpentRs: 20000,
    });

    expect(res.status).toBe('BLOCKED');
    expect(res.blocked).toBe(true);
    expect(res.yearlyRemainingRs).toBe(0);
    expect(res.blockReason).toContain('Yearly allocation');
  });

  it('marks item LOW at >= 90% spent while still above minRemainingRs', () => {
    const res = evaluateItemAvailability({
      foodItemId: 'papaw-1',
      serial: '2002',
      name: 'Papaw',
      orderUnit: 'kg',
      unitPriceRs: 260,
      monthlyQtyLimit: null,
      monthlyBudgetRs: 10000,
      yearlyQtyLimit: null,
      yearlyBudgetRs: null,
      minRemainingRs: 500,
      mtdQtyUsed: 35,
      mtdSpentRs: 9100, // Rs. 900 remaining (>= 500), 91% used
      ytdQtyUsed: 35,
      ytdSpentRs: 9100,
    });

    expect(res.status).toBe('LOW');
    expect(res.blocked).toBe(false);
    expect(res.monthlyRemainingRs).toBe(900);
  });

  it('keeps items without budget caps AVAILABLE', () => {
    const res = evaluateItemAvailability({
      foodItemId: 'rice-1',
      serial: '4031',
      name: 'Red Raw Rice',
      orderUnit: 'kg',
      unitPriceRs: 185,
      monthlyQtyLimit: 900,
      monthlyBudgetRs: null,
      yearlyQtyLimit: null,
      yearlyBudgetRs: null,
      minRemainingRs: null,
      mtdQtyUsed: 100,
      mtdSpentRs: 18500,
      ytdQtyUsed: 100,
      ytdSpentRs: 18500,
    });

    expect(res.status).toBe('AVAILABLE');
    expect(res.blocked).toBe(false);
  });

  it('suggests available Schedule 1 substitutes priced <= original and skips blocked or dearer ones', () => {
    const subs = selectSuggestedSubstitutes(1200, [
      { substituteName: 'Guava', substituteFoodItemId: null, substituteSerial: null, rank: 1, unitPriceRs: null, availabilityStatus: 'AVAILABLE', remainingRs: null },
      { substituteName: 'Pears', substituteFoodItemId: null, substituteSerial: null, rank: 2, unitPriceRs: 950, availabilityStatus: 'AVAILABLE', remainingRs: 4000 },
      { substituteName: 'Blocked Fruit', substituteFoodItemId: 'x', substituteSerial: '2099', rank: 3, unitPriceRs: 500, availabilityStatus: 'BLOCKED', remainingRs: 0 },
      { substituteName: 'Expensive Fruit', substituteFoodItemId: 'y', substituteSerial: '2098', rank: 4, unitPriceRs: 1800, availabilityStatus: 'AVAILABLE', remainingRs: 9000 },
    ]);

    expect(subs.map((s) => s.name)).toEqual(['Guava', 'Pears']);
  });
});
