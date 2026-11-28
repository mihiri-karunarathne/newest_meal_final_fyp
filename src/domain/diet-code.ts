import { DietVariantCode, PortionCode } from './types';

export interface DietCodeParams {
  dietTypeCode: string | null;
  variant: DietVariantCode;
  portion: PortionCode;
  paedMeasure?: number | null;
  lunchFromHome: boolean;
  dinnerFromHome: boolean;
  allFromHome: boolean;
}

const VARIANT_LABEL: Record<DietVariantCode, string> = {
  V: 'V',
  E: 'E',
  F: 'F',
  MCF: 'M/CF',
  DF: 'DF',
};

/**
 * Generates circular diet code (BR-2.4, Circ. para 7.1–7.6).
 * Examples on Vegetable day: V, V/2, V/N, V/D, V/ND, V/2/N, ND.
 * Special diets prefix their code when not normal, e.g., DB, KD, LQ, HP, HE, LT, PD-M2.
 */
export function generateDietCode(params: DietCodeParams): string | null {
  if (!params.dietTypeCode) return null;
  if (params.allFromHome) return 'ND';

  let base: string;
  if (params.dietTypeCode === 'NF' || params.dietTypeCode === 'NH') {
    const isHalf = params.dietTypeCode === 'NH' || params.portion === 'HALF';
    base = VARIANT_LABEL[params.variant] + (isHalf ? '/2' : '');
  } else if (params.dietTypeCode === 'PD') {
    base = params.paedMeasure ? `PD/M${params.paedMeasure}` : 'PD';
  } else {
    base = params.dietTypeCode + (params.portion === 'HALF' ? '/2' : '');
  }

  if (params.lunchFromHome && params.dinnerFromHome) return `${base}/ND`;
  if (params.lunchFromHome) return `${base}/N`;
  if (params.dinnerFromHome) return `${base}/D`;
  return base;
}

/**
 * Paediatric measure suggestion by age in years (BR-2.7, Circ. para 5.3.2, TC-CAL-09).
 * Under 6 months (< 0.5 y): null (no diet; formula via extras).
 * 6m – <1y: Measure 4
 * 1y – <2y: Measure 3
 * 2y – <6y: Measure 2
 * 6y – <12y: Measure 1 (or MO may choose Normal half)
 * >= 12y: null (adult scale)
 */
export function suggestPaediatricMeasure(ageYears: number): {
  allowed: boolean;
  measure: number | null;
  suggestion: string;
} {
  if (ageYears < 0.5) {
    return {
      allowed: false,
      measure: null,
      suggestion: 'Under 6 months — no standard diet; order infant formula as an extra (Circ. para 5.3.2).',
    };
  }
  if (ageYears < 1) {
    return { allowed: true, measure: 4, suggestion: 'Paediatric Measure 4 (6–12 months)' };
  }
  if (ageYears < 2) {
    return { allowed: true, measure: 3, suggestion: 'Paediatric Measure 3 (1–2 years)' };
  }
  if (ageYears < 6) {
    return { allowed: true, measure: 2, suggestion: 'Paediatric Measure 2 (2–6 years)' };
  }
  if (ageYears < 12) {
    return { allowed: true, measure: 1, suggestion: 'Paediatric Measure 1 (6–12 years) or Normal half' };
  }
  return { allowed: true, measure: null, suggestion: 'Adult scale (12 years and above)' };
}

/**
 * Validates High Protein / High Energy (HE) diet rule (BR-2.8, Sch. 13, TC-CAL-10).
 * Requires >= 2 protein items (or >= 1 for pregnant mothers per Sch. 13 item 5).
 */
export function validateHeDiet(items: string[] | undefined, isPregnant = false): {
  valid: boolean;
  code?: 'HE_TWO_ITEMS';
  message?: string;
} {
  const minRequired = isPregnant ? 1 : 2;
  const count = items?.filter((s) => s.trim().length > 0).length ?? 0;
  if (count < minRequired) {
    return {
      valid: false,
      code: 'HE_TWO_ITEMS',
      message: isPregnant
        ? 'High protein / high energy diet for pregnant mothers needs at least 1 protein item (Schedule 13).'
        : 'High protein / high energy diet needs at least 2 protein items from Schedule 13.',
    };
  }
  return { valid: true };
}

/**
 * TB Long-Term patient check (Circ. para 5.4.2, TC-CAL-11):
 * TB patients get 1 egg daily; tuna/herring (Balaya) is prohibited.
 */
export function isFishAllowedForTb(fishName: string, isTbPatient: boolean): boolean {
  if (!isTbPatient) return true;
  const lower = fishName.toLowerCase();
  return !lower.includes('tuna') && !lower.includes('herring') && !lower.includes('balaya');
}

/**
 * Liquid diet duration check (Sch. 14, TC-CAL-12):
 * Raise reminder if patient has been on LQ diet for > maxDays (default 3).
 */
export function isLiquidDietReminderDue(
  dietTypeCode: string | null,
  startedAt: Date,
  now: Date,
  maxDays = 3,
): boolean {
  if (dietTypeCode !== 'LQ') return false;
  const elapsedDays = (now.getTime() - startedAt.getTime()) / (1000 * 60 * 60 * 24);
  return elapsedDays > maxDays;
}
