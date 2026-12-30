import React from 'react';
import { EMISSIVITY_PRESETS } from '../../utils/radiometry';

interface EmissivitySelectProps {
  emissivity: number;
  label?: string;
  onSelectEmissivity: (emissivity: number) => void;
}

export const EmissivitySelect: React.FC<EmissivitySelectProps> = ({
  emissivity,
  label = 'Material Preset',
  onSelectEmissivity,
}) => {
  const matchedPreset =
    EMISSIVITY_PRESETS.find((p) => Math.abs(p.emissivity - emissivity) < 0.005)?.id ??
    'custom';

  return (
    <div>
      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
        {label}
      </label>
      <select
        value={matchedPreset}
        onChange={(e) => {
          const found = EMISSIVITY_PRESETS.find((p) => p.id === e.target.value);
          if (found && found.id !== 'custom') {
            onSelectEmissivity(found.emissivity);
          }
        }}
        className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
      >
        {EMISSIVITY_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label} ({p.emissivity.toFixed(2)})
          </option>
        ))}
      </select>
    </div>
  );
};
