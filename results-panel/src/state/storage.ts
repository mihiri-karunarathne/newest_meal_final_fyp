import { DayOperation, DayRecord, EstimationRate, LimitationsConfig } from '../types';

const KEYS = {
  dayRecords: 'dietdesk_results_panel_day_records_v1',
  dayOperations: 'dietdesk_results_panel_day_ops_v1',
  estimationRates: 'dietdesk_results_panel_rates_v1',
  reviewMinutesPerWard: 'dietdesk_results_panel_review_min_v1',
  limitations: 'dietdesk_results_panel_limitations_v1',
  theme: 'dietdesk_results_panel_theme_v1',
};

function safeGet<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeSet(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function safeRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage restriction
  }
}

export function loadDayRecords(seed: DayRecord[]): DayRecord[] {
  return safeGet<DayRecord[]>(KEYS.dayRecords, seed);
}

export function saveDayRecords(records: DayRecord[]): boolean {
  return safeSet(KEYS.dayRecords, records);
}

export function loadDayOperations(seed: DayOperation[]): DayOperation[] {
  return safeGet<DayOperation[]>(KEYS.dayOperations, seed);
}

export function saveDayOperations(ops: DayOperation[]): boolean {
  return safeSet(KEYS.dayOperations, ops);
}

export function loadEstimationRates(seed: EstimationRate[]): EstimationRate[] {
  return safeGet<EstimationRate[]>(KEYS.estimationRates, seed);
}

export function saveEstimationRates(rates: EstimationRate[]): boolean {
  return safeSet(KEYS.estimationRates, rates);
}

export function loadReviewMinutesPerWard(): number {
  return safeGet<number>(KEYS.reviewMinutesPerWard, 2);
}

export function saveReviewMinutesPerWard(val: number): boolean {
  return safeSet(KEYS.reviewMinutesPerWard, val);
}

export function loadTheme(): 'light' | 'dark' {
  return safeGet<'light' | 'dark'>(KEYS.theme, 'light');
}

export function saveTheme(theme: 'light' | 'dark'): void {
  safeSet(KEYS.theme, theme);
}

export function loadLimitations(seed: LimitationsConfig): LimitationsConfig {
  return safeGet<LimitationsConfig>(KEYS.limitations, seed);
}

export function saveLimitations(cfg: LimitationsConfig): boolean {
  return safeSet(KEYS.limitations, cfg);
}

export function resetAllStoredData(): void {
  safeRemove(KEYS.dayRecords);
  safeRemove(KEYS.dayOperations);
  safeRemove(KEYS.estimationRates);
  safeRemove(KEYS.reviewMinutesPerWard);
  safeRemove(KEYS.limitations);
}
