import { useEffect, useMemo, useState } from 'react';
import seedTestResults from '../data/test-results.json';
import seedDayRecords from '../data/day-records.json';
import seedDayOps from '../data/day-operations.json';
import seedRates from '../data/estimation-rates.json';
import seedOutcomeMeasures from '../data/outcome-measures.json';
import seedLimitations from '../data/limitations.json';
import { averages, deriveDataLabel } from './calc/outcomes';
import { Layout } from './components/Layout';
import { AveragesScreen } from './screens/AveragesScreen';
import { CanCannotImproveScreen } from './screens/CanCannotImproveScreen';
import { DataScreen } from './screens/DataScreen';
import { DefectsScreen } from './screens/DefectsScreen';
import { OutcomeMeasuresScreen } from './screens/OutcomeMeasuresScreen';
import { OutcomesByDayScreen } from './screens/OutcomesByDayScreen';
import { OverviewScreen } from './screens/OverviewScreen';
import { TestResultsScreen } from './screens/TestResultsScreen';
import {
  loadDayOperations,
  loadDayRecords,
  loadEstimationRates,
  loadLimitations,
  loadReviewMinutesPerWard,
  loadTheme,
  resetAllStoredData,
  saveDayRecords,
  saveEstimationRates,
  saveLimitations,
  saveReviewMinutesPerWard,
  saveTheme,
} from './state/storage';
import {
  DayOperation,
  DayRecord,
  EstimationRate,
  LimitationsConfig,
  NavKey,
  OutcomeFilters,
  OutcomeMeasuresPayload,
  TestResultsPayload,
} from './types';

const TEST_DATA = seedTestResults as TestResultsPayload;
const SEED_RECORDS = seedDayRecords as DayRecord[];
const SEED_OPS = seedDayOps as DayOperation[];
const SEED_RATES = seedRates as EstimationRate[];
const OUTCOME_MEASURES = seedOutcomeMeasures as OutcomeMeasuresPayload;
const SEED_LIMITATIONS = seedLimitations as LimitationsConfig;

export function App() {
  const [activeNav, setActiveNav] = useState<NavKey>('overview');
  const [highlightDefectId, setHighlightDefectId] = useState<string | null>(null);
  const [filterTestIds, setFilterTestIds] = useState<string[] | null>(null);
  const [openLimitations, setOpenLimitations] = useState<boolean>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());

  const [records, setRecords] = useState<DayRecord[]>(() => loadDayRecords(SEED_RECORDS));
  const [operations, setOperations] = useState<DayOperation[]>(() => loadDayOperations(SEED_OPS));
  const [rates, setRates] = useState<EstimationRate[]>(() => loadEstimationRates(SEED_RATES));
  const [limitations, setLimitations] = useState<LimitationsConfig>(() => loadLimitations(SEED_LIMITATIONS));
  const [reviewMinutesPerWard, setReviewMinutesPerWard] = useState<number>(() =>
    loadReviewMinutesPerWard(),
  );

  const [filters, setFilters] = useState<OutcomeFilters>({
    dateFrom: '2025-12-01',
    dateTo: '2025-12-30',
    scope: 'HOSPITAL',
    meal: 'All',
    source: 'All',
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    saveTheme(theme);
  }, [theme]);

  const globalDataLabel = useMemo(
    () =>
      deriveDataLabel(
        records.map((r) => r.source),
        records.some((r) => r.mode === 'Summary'),
      ),
    [records],
  );

  const avgSummary = useMemo(
    () => averages(records, operations, rates, filters, reviewMinutesPerWard),
    [records, operations, rates, filters, reviewMinutesPerWard],
  );

  const handleUpsertRecord = (rec: DayRecord, originalKey?: string) => {
    const newKey = `${rec.date}|${rec.scope}|${rec.meal}`;
    setRecords((prev) => {
      const next = prev.filter((r) => {
        const k = `${r.date}|${r.scope}|${r.meal}`;
        return k !== newKey && (!originalKey || k !== originalKey);
      });
      next.push(rec);
      saveDayRecords(next);
      return next;
    });
  };

  const handleDeleteRecord = (rec: DayRecord) => {
    const target = `${rec.date}|${rec.scope}|${rec.meal}`;
    setRecords((prev) => {
      const next = prev.filter((r) => `${r.date}|${r.scope}|${r.meal}` !== target);
      saveDayRecords(next);
      return next;
    });
  };

  const handleReplaceRecords = (next: DayRecord[]) => {
    setRecords(next);
    saveDayRecords(next);
  };

  const handleUpdateRates = (next: EstimationRate[]) => {
    setRates(next);
    saveEstimationRates(next);
  };

  const handleUpdateReviewMinutes = (mins: number) => {
    setReviewMinutesPerWard(mins);
    saveReviewMinutesPerWard(mins);
  };

  const handleUpdateLimitations = (cfg: LimitationsConfig) => {
    setLimitations(cfg);
    saveLimitations(cfg);
  };

  const handleOpenLimitations = () => {
    setOpenLimitations(true);
    setActiveNav('overview');
    setTimeout(() => {
      document.getElementById('limitations-card')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const handleResetToSeed = () => {
    resetAllStoredData();
    setRecords(SEED_RECORDS);
    setOperations(SEED_OPS);
    setRates(SEED_RATES);
    setLimitations(SEED_LIMITATIONS);
    setReviewMinutesPerWard(2);
  };

  return (
    <Layout
      activeNav={activeNav}
      onSelectNav={(nav) => {
        setActiveNav(nav);
        if (nav !== 'defects') setHighlightDefectId(null);
      }}
      dataLabel={globalDataLabel}
      theme={theme}
      onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
    >
      {activeNav === 'overview' && (
        <OverviewScreen
          testData={TEST_DATA}
          avgSummary={avgSummary}
          outcomeMeasures={OUTCOME_MEASURES}
          records={records}
          operations={operations}
          rates={rates}
          filters={filters}
          reviewMinutesPerWard={reviewMinutesPerWard}
          limitations={limitations}
          openLimitations={openLimitations}
          onNavigate={(dest) => setActiveNav(dest)}
        />
      )}

      {activeNav === 'test-results' && (
        <TestResultsScreen
          testData={TEST_DATA}
          onSelectDefect={(id) => {
            setHighlightDefectId(id);
            setActiveNav('defects');
          }}
          onOpenLimitations={handleOpenLimitations}
          filterTestIds={filterTestIds}
          onClearFilterTestIds={() => setFilterTestIds(null)}
        />
      )}

      {activeNav === 'defects' && (
        <DefectsScreen
          defects={TEST_DATA.defects}
          testCases={TEST_DATA.testCases}
          highlightId={highlightDefectId}
        />
      )}

      {activeNav === 'outcomes' && (
        <OutcomesByDayScreen
          records={records}
          operations={operations}
          rates={rates}
          filters={filters}
          onChangeFilters={setFilters}
          reviewMinutesPerWard={reviewMinutesPerWard}
          onUpsertRecord={handleUpsertRecord}
          onDeleteRecord={handleDeleteRecord}
        />
      )}

      {activeNav === 'averages' && (
        <AveragesScreen
          records={records}
          summary={avgSummary}
          filters={filters}
          onChangeFilters={setFilters}
          onOpenLimitations={handleOpenLimitations}
        />
      )}

      {activeNav === 'outcome-measures' && (
        <OutcomeMeasuresScreen
          measures={OUTCOME_MEASURES}
          records={records}
          operations={operations}
          rates={rates}
          filters={filters}
          avgSummary={avgSummary}
          reviewMinutesPerWard={reviewMinutesPerWard}
          onInspectTests={(ids) => {
            setFilterTestIds(ids);
            setActiveNav('test-results');
          }}
        />
      )}

      {activeNav === 'can-cannot' && (
        <CanCannotImproveScreen summary={avgSummary} filters={filters} testData={TEST_DATA} />
      )}

      {activeNav === 'data' && (
        <DataScreen
          records={records}
          rates={rates}
          reviewMinutesPerWard={reviewMinutesPerWard}
          limitations={limitations}
          dataLabel={globalDataLabel}
          onReplaceRecords={handleReplaceRecords}
          onUpdateRates={handleUpdateRates}
          onUpdateReviewMinutes={handleUpdateReviewMinutes}
          onUpdateLimitations={handleUpdateLimitations}
          onResetToSeed={handleResetToSeed}
        />
      )}
    </Layout>
  );
}

export default App;
