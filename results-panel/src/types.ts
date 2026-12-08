import { z } from 'zod';

export const MealSchema = z.enum(['Dinner', 'Breakfast', 'Lunch']);
export type MealType = z.infer<typeof MealSchema>;

export const DataSourceSchema = z.enum(['Hospital record', 'Synthetic', 'Estimated']);
export type DataSource = z.infer<typeof DataSourceSchema>;

export const RecordModeSchema = z.enum(['Detailed', 'Summary']);
export type RecordMode = z.infer<typeof RecordModeSchema>;

export const DayRecordSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  scope: z.string().min(1, 'Scope is required'),
  ward_name: z.string().optional().default(''),
  source: DataSourceSchema,
  meal: MealSchema,
  manual_count_time: z.string().optional().default(''),
  system_count_time: z.string().optional().default(''),
  needed: z.number().int().min(0),
  manual_ordered: z.number().int().min(0),
  manual_covered: z.number().int().min(0),
  manual_missed: z.number().int().min(0),
  manual_wasted: z.number().int().min(0),
  manual_wrong_diet: z.number().int().min(0),
  missed_catchable_a: z.number().int().min(0).optional(),
  missed_after_cutoff_b: z.number().int().min(0).optional(),
  missed_no_diet_c: z.number().int().min(0).optional(),
  wasted_avoidable_d: z.number().int().min(0).optional(),
  wasted_unavoidable_e: z.number().int().min(0).optional(),
  system_new_waste_h: z.number().int().min(0).optional(),
  wrong_avoidable_f: z.number().int().min(0).optional(),
  wrong_unavoidable_g: z.number().int().min(0).optional(),
  notes: z.string().optional().default(''),
  mode: RecordModeSchema.optional().default('Detailed'),
});

export type DayRecord = z.infer<typeof DayRecordSchema>;

export const DayOperationSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scope: z.string().min(1),
  source: DataSourceSchema,
  clerks: z.number().int().min(0),
  manual_clerk_minutes: z.number().int().min(0),
  system_clerk_minutes: z.number().int().min(0),
  manual_order_ready: z.string(),
  system_order_ready: z.string(),
  clerk_tallies_after_11: z.number().int().min(0),
});

export type DayOperation = z.infer<typeof DayOperationSchema>;

export const EstimationRateSchema = z.object({
  meal: MealSchema,
  share_missed_catchable: z.number().min(0).max(1),
  share_wasted_avoidable: z.number().min(0).max(1),
  share_wrong_avoidable: z.number().min(0).max(1),
  new_waste_per_ordered: z.number().min(0).max(1),
  source: z.string().min(1),
});

export type EstimationRate = z.infer<typeof EstimationRateSchema>;

export interface TestCycle {
  id: string;
  label?: string;
  commit: string;
  release?: string;
  startedAt: string;
  environment: string;
  notes?: string;
}

export interface TestCase {
  id: string;
  release?: string;
  story: string;
  scenarioTicket?: string;
  scenario: string;
  testCase: string;
  type: string;
  level: 'Unit' | 'Integration' | 'API' | 'E2E' | 'Manual' | 'Non-functional';
  preconditions?: string;
  steps?: string;
  expected: string;
  automated?: boolean;
  testFile?: string;
}

export type TestStatus = 'Passed' | 'Failed' | 'Blocked' | 'Not run';

export interface TestResult {
  testCaseId: string;
  cycle: string;
  status: TestStatus;
  actual?: string;
  commit?: string;
  runAt: string;
  executor: 'Agent' | 'Owner';
  defectId?: string | null;
  evidence: string;
  durationMs?: number;
  screenshotUrl?: string | null;
  videoUrl?: string | null;
  evidenceKind?: 'screen' | 'card' | null;
  plainDescription?: string | null;
  howToSee?: string | null;
}

export type DefectCategory = 'Not implemented (baseline)' | 'Defect' | 'Deferred';

export interface Defect {
  id: string;
  testCaseId: string;
  summary: string;
  stepsToReproduce?: string;
  expected?: string;
  actual?: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  category?: DefectCategory;
  foundByLevel?: string;
  plainDescription?: string;
  howToSee?: string;
  beforeEvidence?: string | null;
  afterEvidence?: string | null;
  rootCause?: string;
  foundInCycle: string;
  fixCommit?: string | null;
  fixedInCycle?: string | null;
  retestCycle?: string | null;
  retestResult?: 'Passed' | 'Failed' | null;
  status: 'Open' | 'In fix' | 'Fixed' | 'Closed' | 'Reopened';
}

export interface TestResultsPayload {
  generatedAt: string;
  cycles: TestCycle[];
  testCases: TestCase[];
  results: TestResult[];
  defects: Defect[];
}

export interface OutcomeFilters {
  dateFrom: string;
  dateTo: string;
  scope: string; // 'HOSPITAL' or ward code
  meal: 'All' | MealType;
  source: 'All' | DataSource;
}

export interface MeasuredOutcomeItem {
  id: string;
  group: string;
  name: string;
  definition: string;
  source: string;
  label: 'Measured' | 'Modelled' | 'Assumption-based' | 'Structural';
  kind: 'accuracy' | 'duration';
  numerator: number;
  denominator: number;
  durationMs: number | null;
  testIds: string[];
  cycle: string;
  commit: string;
}

export interface OutcomeMeasuresPayload {
  generatedAt: string;
  cycle: string;
  commit: string;
  measured: MeasuredOutcomeItem[];
  quality: {
    defectRemovalEfficiencyAll: { numerator: number; denominator: number };
    defectRemovalEfficiencyDefectOnly: { numerator: number; denominator: number };
    meanTimeToFixDays: number | null;
    meanTimeToFixSamples: number;
    regressions: number;
    requirementCoverage: { numerator: number; denominator: number };
    automationRate: { numerator: number; denominator: number };
  };
}

export interface LimitationsConfig {
  blockedReason: string;
  unblockCommand: string;
  plannedManualDate: string;
  e2eTargetUrl: string;
  e2eNote: string;
}

export type NavKey =
  | 'overview'
  | 'test-results'
  | 'defects'
  | 'outcomes'
  | 'averages'
  | 'outcome-measures'
  | 'can-cannot'
  | 'data';
