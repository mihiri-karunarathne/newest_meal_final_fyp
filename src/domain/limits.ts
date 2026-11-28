import Decimal from 'decimal.js';

export interface LimitCheckResult {
  limitPct: Decimal | null;
  status: 'OK' | 'WARN' | 'OVER';
  requiresReason: boolean;
}

/**
 * Monthly supply limit check (CR book, BR-6.2, Circ. para 10.10, Sch. 16).
 * >= warnPct (default 90%) -> WARN
 * > 100% -> OVER (requires reason + Procurement Board reference before submit)
 */
export function checkMonthlyLimit(params: {
  monthToDateOrdered: Decimal;
  thisOrderQty: Decimal;
  monthlyLimit: Decimal | null;
  warnPct?: number;
}): LimitCheckResult {
  if (!params.monthlyLimit || params.monthlyLimit.lte(0)) {
    return { limitPct: null, status: 'OK', requiresReason: false };
  }
  const warn = new Decimal(params.warnPct ?? 90);
  const projected = params.monthToDateOrdered.plus(params.thisOrderQty);
  const pct = projected.div(params.monthlyLimit).mul(100).toDecimalPlaces(2);

  if (pct.gt(100)) {
    return { limitPct: pct, status: 'OVER', requiresReason: true };
  }
  if (pct.gte(warn)) {
    return { limitPct: pct, status: 'WARN', requiresReason: false };
  }
  return { limitPct: pct, status: 'OK', requiresReason: false };
}

export function validateOverLimitLines(
  lines: Array<{
    foodItemName: string;
    limitPct: Decimal | null;
    overLimitReason?: string | null;
    procurementBoardRef?: string | null;
  }>,
): { valid: boolean; missingItems: string[] } {
  const missing: string[] = [];
  for (const line of lines) {
    if (line.limitPct && line.limitPct.gt(100)) {
      const hasReason = Boolean(line.overLimitReason && line.overLimitReason.trim().length >= 3);
      const hasRef = Boolean(line.procurementBoardRef && line.procurementBoardRef.trim().length >= 2);
      if (!hasReason || !hasRef) {
        missing.push(line.foodItemName);
      }
    }
  }
  return { valid: missing.length === 0, missingItems: missing };
}
