import React from 'react';
import { Thermometer } from 'lucide-react';

interface TempScaleToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  fullWidth?: boolean;
}

export const TempScaleToggle: React.FC<TempScaleToggleProps> = ({
  checked,
  onChange,
  label = 'Temp Scale',
  fullWidth = false,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      title={
        checked
          ? 'Hide temperature scale colorbar from output images'
          : 'Include temperature scale colorbar in output images'
      }
      className={`${
        fullWidth ? 'w-full justify-between px-2.5 py-2' : 'gap-2 px-2.5 py-1.5'
      } inline-flex items-center text-xs font-medium rounded border transition-colors cursor-pointer ${
        checked
          ? 'bg-amber-500/15 border-amber-500/60 text-amber-700 dark:text-amber-300'
          : 'bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/70 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
      }`}
    >
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <Thermometer className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
      <span
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600'
        }`}
      >
        <span
          className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-3.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
};
