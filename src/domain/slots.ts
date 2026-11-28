import { OrderMode, SlotCode, WindowCode } from './types';

export const ALL_DIET_DAY_SLOTS: SlotCode[] = [
  'EVENING_TEA',
  'DINNER',
  'MORNING_TEA',
  'MORNING_MEAL',
  'LUNCH',
];

export const WINDOW_SLOTS_MAP: Record<WindowCode, SlotCode[]> = {
  A: ['EVENING_TEA', 'DINNER', 'MORNING_TEA', 'MORNING_MEAL'],
  B: ['LUNCH'],
  SINGLE: ALL_DIET_DAY_SLOTS,
};

export function getWindowSlots(mode: OrderMode, window: WindowCode): SlotCode[] {
  if (mode === 'ONE_ORDER') return [...ALL_DIET_DAY_SLOTS];
  return [...WINDOW_SLOTS_MAP[window]];
}

/**
 * Determines which meal slots a patient receives from the hospital in a given window.
 * Respects BR-2.4 (home meals), BR-11.4 (no diet = no meals), and BR-13.7 (ready-made exclusions).
 */
export function getPatientWindowSlots(params: {
  dietTypeCode: string | null;
  allFromHome: boolean;
  lunchFromHome: boolean;
  dinnerFromHome: boolean;
  windowSlots: SlotCode[];
  readyMadeExcludedSlots?: SlotCode[];
}): SlotCode[] {
  if (!params.dietTypeCode || params.allFromHome) return [];
  const excluded = new Set<SlotCode>(params.readyMadeExcludedSlots ?? []);
  return params.windowSlots.filter((slot) => {
    if (excluded.has(slot)) return false;
    if (slot === 'LUNCH' && params.lunchFromHome) return false;
    if (slot === 'DINNER' && params.dinnerFromHome) return false;
    return true;
  });
}

/**
 * Portion factor for normal diets (BR-5.2) and curry portions (Sch. 3, TC-CAL-06).
 */
export function getPortionFactor(dietTypeCode: string, portion: 'FULL' | 'HALF' | 'PAED'): number {
  if (dietTypeCode === 'NH' || portion === 'HALF') return 0.5;
  if (dietTypeCode === 'EM') return 0.5;
  return 1;
}

export function getCurryPortionFactor(
  dietTypeCode: string,
  portion: 'FULL' | 'HALF' | 'PAED',
  paedMeasure?: number | null,
): number {
  if (dietTypeCode === 'NH' || portion === 'HALF') return 0.5;
  if (dietTypeCode === 'EM') return 0.5;
  if (dietTypeCode === 'PD') {
    if (paedMeasure === 4) return 0.125;
    return 0.25; // Sch. 3 / Sch. 4: paediatric 1-6 y = 1/4
  }
  return 1;
}
