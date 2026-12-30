import React from 'react';
import { AnalysisTab } from '../types/thermal';

interface TopBarProps {
  activeTab: AnalysisTab;
  isBatchOpen: boolean;
  batchCount: number;
  isReportOpen: boolean;
  onSelectTab: (tab: AnalysisTab) => void;
  onOpenBatch: () => void;
  onOpenReport: () => void;
  onExportPng: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  isBatchOpen,
  batchCount,
  isReportOpen,
  onSelectTab,
  onOpenBatch,
  onOpenReport,
  onExportPng,
}) => {
  return (
    <header className="h-14 shrink-0 bg-white dark:bg-[#0B0E17] border-b border-slate-200 dark:border-slate-800 px-6 flex items-center justify-between gap-8 no-print">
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

      <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="Primary">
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

      <div className="flex items-center shrink-0">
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
