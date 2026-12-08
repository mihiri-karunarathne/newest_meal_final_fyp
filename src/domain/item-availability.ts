import Decimal from 'decimal.js';

export type ItemAvailabilityStatus = 'AVAILABLE' | 'LOW' | 'BLOCKED';

export interface ItemBudgetInput {
  foodItemId: string;
  serial: string;
  name: string;
  orderUnit: string;
  unitPriceRs: number;
  monthlyQtyLimit: number | null;
  monthlyBudgetRs: number | null;
  yearlyQtyLimit: number | null;
  yearlyBudgetRs: number | null;
  minRemainingRs: number | null;
  mtdQtyUsed: number;
  mtdSpentRs: number;
  ytdQtyUsed: number;
  ytdSpentRs: number;
  warnPct?: number;
  hasActiveAgreement?: boolean;
}

export interface SubstituteCandidate {
  substituteName: string;
  substituteFoodItemId: string | null;
  substituteSerial: string | null;
  rank: number;
  unitPriceRs: number | null;
  availabilityStatus: ItemAvailabilityStatus;
  remainingRs: number | null;
}

export interface SuggestedSubstitute {
  name: string;
  foodItemId: string | null;
  serial: string | null;
  unitPriceRs: number | null;
  note: string;
}

export interface ItemAvailabilityResult {
  status: ItemAvailabilityStatus;
  blocked: boolean;
  blockReason: string | null;
  monthlyRemainingRs: number | null;
  yearlyRemainingRs: number | null;
  monthlyBudgetUsedPct: number | null;
  yearlyBudgetUsedPct: number | null;
  monthlyQtyUsedPct: number | null;
  yearlyQtyUsedPct: number | null;
}

export const NO_AGREEMENT_BLOCK_REASON = 'No supplier agreement for this item on this date.';

/**
 * Pure evaluation of an item's monthly and yearly Rs. & quantity allocation.
 * Hard-blocks when:
 *  - Monthly Rs. remaining is <= 0 OR strictly below minRemainingRs (e.g. < Rs. 500)
 *  - Yearly Rs. remaining is <= 0 OR strictly below minRemainingRs
 *  - Monthly or yearly quantity limit is >= 100% exhausted (when a budget/qty cap is set)
 *  - No active supplier agreement covers the item on the evaluation date (when hasActiveAgreement === false)
 */
export function evaluateItemAvailability(input: ItemBudgetInput): ItemAvailabilityResult {
  const warnThreshold = new Decimal(input.warnPct ?? 90);
  const mtdSpent = new Decimal(input.mtdSpentRs);
  const ytdSpent = new Decimal(input.ytdSpentRs);
  const mtdQty = new Decimal(input.mtdQtyUsed);
  const ytdQty = new Decimal(input.ytdQtyUsed);
  const minRem = input.minRemainingRs !== null ? new Decimal(input.minRemainingRs) : null;

  let monthlyRemainingRs: Decimal | null = null;
  let monthlyBudgetUsedPct: Decimal | null = null;
  let yearlyRemainingRs: Decimal | null = null;
  let yearlyBudgetUsedPct: Decimal | null = null;
  let monthlyQtyUsedPct: Decimal | null = null;
  let yearlyQtyUsedPct: Decimal | null = null;

  const blockReasons: string[] = [];
  let isLow = false;

  if (input.monthlyBudgetRs !== null && input.monthlyBudgetRs > 0) {
    const cap = new Decimal(input.monthlyBudgetRs);
    monthlyRemainingRs = Decimal.max(0, cap.minus(mtdSpent)).toDecimalPlaces(2);
    monthlyBudgetUsedPct = mtdSpent.div(cap).mul(100).toDecimalPlaces(1);

    if (monthlyRemainingRs.lte(0)) {
      blockReasons.push(`Monthly allocation of Rs. ${cap.toFixed(2)} is exhausted.`);
    } else if (minRem !== null && monthlyRemainingRs.lt(minRem)) {
      blockReasons.push(
        `Monthly allocation remaining (Rs. ${monthlyRemainingRs.toFixed(2)}) is under the Rs. ${minRem.toFixed(2)} minimum threshold.`,
      );
    } else if (monthlyBudgetUsedPct.gte(warnThreshold)) {
      isLow = true;
    }
  }

  if (input.yearlyBudgetRs !== null && input.yearlyBudgetRs > 0) {
    const cap = new Decimal(input.yearlyBudgetRs);
    yearlyRemainingRs = Decimal.max(0, cap.minus(ytdSpent)).toDecimalPlaces(2);
    yearlyBudgetUsedPct = ytdSpent.div(cap).mul(100).toDecimalPlaces(1);

    if (yearlyRemainingRs.lte(0)) {
      blockReasons.push(`Yearly allocation of Rs. ${cap.toFixed(2)} is exhausted.`);
    } else if (minRem !== null && yearlyRemainingRs.lt(minRem)) {
      blockReasons.push(
        `Yearly allocation remaining (Rs. ${yearlyRemainingRs.toFixed(2)}) is under the Rs. ${minRem.toFixed(2)} minimum threshold.`,
      );
    } else if (yearlyBudgetUsedPct.gte(warnThreshold)) {
      isLow = true;
    }
  }

  if (input.monthlyQtyLimit !== null && input.monthlyQtyLimit > 0) {
    const cap = new Decimal(input.monthlyQtyLimit);
    monthlyQtyUsedPct = mtdQty.div(cap).mul(100).toDecimalPlaces(1);
    if (monthlyQtyUsedPct.gte(100)) {
      blockReasons.push(`Monthly quantity limit (${cap.toString()} ${input.orderUnit}) reached.`);
    } else if (monthlyQtyUsedPct.gte(warnThreshold)) {
      isLow = true;
    }
  }

  if (input.yearlyQtyLimit !== null && input.yearlyQtyLimit > 0) {
    const cap = new Decimal(input.yearlyQtyLimit);
    yearlyQtyUsedPct = ytdQty.div(cap).mul(100).toDecimalPlaces(1);
    if (yearlyQtyUsedPct.gte(100)) {
      blockReasons.push(`Yearly quantity limit (${cap.toString()} ${input.orderUnit}) reached.`);
    } else if (yearlyQtyUsedPct.gte(warnThreshold)) {
      isLow = true;
    }
  }

  if (input.hasActiveAgreement === false) {
    blockReasons.push(NO_AGREEMENT_BLOCK_REASON);
  }

  const blocked = blockReasons.length > 0;
  const status: ItemAvailabilityStatus = blocked ? 'BLOCKED' : isLow ? 'LOW' : 'AVAILABLE';

  return {
    status,
    blocked,
    blockReason: blocked ? blockReasons.join(' ') : null,
    monthlyRemainingRs: monthlyRemainingRs ? monthlyRemainingRs.toNumber() : null,
    yearlyRemainingRs: yearlyRemainingRs ? yearlyRemainingRs.toNumber() : null,
    monthlyBudgetUsedPct: monthlyBudgetUsedPct ? monthlyBudgetUsedPct.toNumber() : null,
    yearlyBudgetUsedPct: yearlyBudgetUsedPct ? yearlyBudgetUsedPct.toNumber() : null,
    monthlyQtyUsedPct: monthlyQtyUsedPct ? monthlyQtyUsedPct.toNumber() : null,
    yearlyQtyUsedPct: yearlyQtyUsedPct ? yearlyQtyUsedPct.toNumber() : null,
  };
}

/**
 * Picks Schedule 1 nominated substitutes for a blocked/low item (Circ. para 12.14):
 * - Excludes substitutes that are themselves BLOCKED
 * - Prefers substitutes priced <= original item (when both prices are known)
 * - Ordered by Circular rank
 */
export function selectSuggestedSubstitutes(
  originalUnitPriceRs: number,
  candidates: SubstituteCandidate[],
): SuggestedSubstitute[] {
  const sorted = [...candidates].sort((a, b) => a.rank - b.rank);
  const suggestions: SuggestedSubstitute[] = [];

  for (const c of sorted) {
    if (c.availabilityStatus === 'BLOCKED') continue;
    if (
      originalUnitPriceRs > 0 &&
      c.unitPriceRs !== null &&
      c.unitPriceRs > 0 &&
      c.unitPriceRs > originalUnitPriceRs
    ) {
      continue;
    }

    const noteParts = ['Schedule 1 nominated substitute'];
    if (c.unitPriceRs !== null && c.unitPriceRs > 0) {
      noteParts.push(`Rs. ${c.unitPriceRs.toFixed(2)}`);
    }
    if (c.remainingRs !== null) {
      noteParts.push(`Rs. ${c.remainingRs.toFixed(2)} remaining`);
    }

    suggestions.push({
      name: c.substituteName,
      foodItemId: c.substituteFoodItemId,
      serial: c.substituteSerial,
      unitPriceRs: c.unitPriceRs,
      note: noteParts.join(' · '),
    });
  }

  return suggestions;
}
