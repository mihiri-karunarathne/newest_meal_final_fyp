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
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 border-b border-surface-border bg-[var(--surface)]">
        <div className="max-w-[1440px] mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-ward text-white font-bold flex items-center justify-center">
              DD
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight">DietDesk — Testing and outcomes</h1>
              <p className="text-xs panel-muted">Standalone evaluation &amp; QA panel (no DietDesk login or patient names)</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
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

      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 py-5 flex flex-col lg:flex-row gap-5">
        <nav aria-label="Primary sections" className="lg:w-64 shrink-0">
          <ul className="flex lg:flex-col gap-1.5 overflow-x-auto pb-2 lg:pb-0">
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
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="flex-1 min-w-0 space-y-5">{children}</main>
      </div>
    </div>
  );
};
