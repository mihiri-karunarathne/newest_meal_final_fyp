import React from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart2,
  CalendarDays,
  CheckSquare,
  Database,
  Gauge,
  LayoutDashboard,
  Moon,
  Sun,
} from 'lucide-react';
import { NavKey } from '../types';
import { SourceChip } from './StatusBadge';

interface LayoutProps {
  activeNav: NavKey;
  onSelectNav: (nav: NavKey) => void;
  dataLabel: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ReactNode }> = [
  { key: 'overview', label: 'Overview', icon: <LayoutDashboard size={18} /> },
  { key: 'test-results', label: 'Test results', icon: <CheckSquare size={18} /> },
  { key: 'defects', label: 'Defects', icon: <AlertTriangle size={18} /> },
  { key: 'outcomes', label: 'Outcomes by day', icon: <CalendarDays size={18} /> },
  { key: 'averages', label: 'Averages', icon: <BarChart2 size={18} /> },
  { key: 'outcome-measures', label: 'Outcome measures', icon: <Gauge size={18} /> },
  { key: 'can-cannot', label: 'What the system can and cannot improve', icon: <Activity size={18} /> },
  { key: 'data', label: 'Data', icon: <Database size={18} /> },
];

export const Layout: React.FC<LayoutProps> = ({
  activeNav,
  onSelectNav,
  dataLabel,
  theme,
  onToggleTheme,
  children,
}) => {
  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <header className="sticky top-0 z-30 w-full border-b border-surface-border bg-[var(--surface)]">
        <div className="w-full px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-ward text-white font-bold flex items-center justify-center shrink-0">
              DD
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold leading-tight">DietDesk — Testing and outcomes</h1>
              <p className="text-xs panel-muted">Standalone evaluation &amp; QA panel (no DietDesk login or patient names)</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <SourceChip label={dataLabel} />
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-surface-border font-bold text-sm hover:border-ward"
              aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            >
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
              {theme === 'light' ? 'Dark' : 'Light'}
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 w-full flex flex-col lg:flex-row min-w-0">
        <nav
          aria-label="Primary sections"
          className="w-full lg:w-[240px] shrink-0 border-b lg:border-b-0 lg:border-r border-surface-border bg-[var(--surface)]/60 lg:sticky lg:top-[69px] lg:self-start lg:min-h-[calc(100vh-69px)] px-4 py-3 lg:px-4 lg:py-6"
        >
          <ul className="flex lg:flex-col gap-2 overflow-x-auto pb-1 lg:pb-0">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.key;
              return (
                <li key={item.key} className="shrink-0 lg:shrink">
                  <button
                    type="button"
                    onClick={() => onSelectNav(item.key)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full text-left flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg font-bold text-sm transition-colors ${
                      active
                        ? 'bg-ward text-white'
                        : 'hover:bg-[var(--surface-alt)] text-[var(--ink)]'
                    }`}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span>{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6">
          <div className="w-full max-w-[1680px] space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
};
