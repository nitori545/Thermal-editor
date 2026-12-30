import React from 'react';
import { AnalysisTab } from '../types/thermal';

interface TopBarProps {
  activeTab: AnalysisTab;
  isBatchOpen: boolean;
  batchCount: number;
  isReportOpen: boolean;
  isOnline: boolean;
  isInstallable: boolean;
  onSelectTab: (tab: AnalysisTab) => void;
  onOpenBatch: () => void;
  onOpenReport: () => void;
  onOpenInstall: () => void;
  onExportPng: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  isBatchOpen,
  batchCount,
  isReportOpen,
  isOnline,
  isInstallable,
  onSelectTab,
  onOpenBatch,
  onOpenReport,
  onOpenInstall,
  onExportPng,
}) => {
  return (
    <header className="h-14 shrink-0 bg-white dark:bg-[#0B0E17] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
      <div className="flex items-center gap-3 shrink-0">
        <a
          href="#workspace"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('histogram');
          }}
          className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          Fluke Thermal Studio
        </a>
        {!isOnline && (
          <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap shrink-0">
            Offline
          </span>
        )}
      </div>

      <nav className="hidden lg:flex items-center gap-6 text-sm font-medium" aria-label="Primary">
        <button
          type="button"
          onClick={() => onSelectTab('histogram')}
          className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !isBatchOpen && !isReportOpen && activeTab === 'histogram'
              ? 'border-amber-500 text-slate-900 dark:text-slate-100'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          Histogram
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !isBatchOpen && !isReportOpen && activeTab === 'profile'
              ? 'border-amber-500 text-slate-900 dark:text-slate-100'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          Line Profile
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('measurements')}
          className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !isBatchOpen && !isReportOpen && activeTab === 'measurements'
              ? 'border-amber-500 text-slate-900 dark:text-slate-100'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          Measurements
        </button>
        <button
          type="button"
          onClick={onOpenBatch}
          className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isBatchOpen && !isReportOpen
              ? 'border-amber-500 text-slate-900 dark:text-slate-100'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          Batch Edit ({batchCount})
        </button>
        <button
          type="button"
          onClick={onOpenReport}
          className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isReportOpen
              ? 'border-amber-500 text-slate-900 dark:text-slate-100'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          Report
        </button>
      </nav>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenBatch}
          className={`lg:hidden px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isBatchOpen
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
          }`}
        >
          Batch ({batchCount})
        </button>
        <button
          type="button"
          onClick={onOpenReport}
          className={`lg:hidden px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isReportOpen
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
          }`}
        >
          Report
        </button>
        <button
          type="button"
          onClick={onOpenInstall}
          className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 hover:border-amber-500/70 text-slate-700 dark:text-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isInstallable ? 'Install App / HTML' : 'HTML / PC App'}
        </button>
        <button
          type="button"
          onClick={onExportPng}
          className="px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Export PNG
        </button>
      </div>
    </header>
  );
};
