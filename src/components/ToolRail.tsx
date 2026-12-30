import React, { useState } from 'react';
import {
  Crosshair,
  MapPin,
  Square,
  TrendingUp,
  Paintbrush,
  RotateCcw,
  RotateCw,
  FlipHorizontal,
  FlipVertical,
  Sparkles,
  SlidersHorizontal,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  AlarmConfig,
  BrushConfig,
  DigitalEnhanceConfig,
  FusionMode,
  PaletteId,
  RadiometricParams,
  ThermalStats,
  ThermalUnit,
  ToolMode,
} from '../types/thermal';
import { DEFAULT_DIGITAL_ENHANCE } from '../utils/digitalEnhance';
import { PALETTE_LIST, PALETTES } from '../utils/palettes';
import {
  convertFromC,
  convertToC,
  EMISSIVITY_PRESETS,
  formatTemp,
  unitSymbol,
} from '../utils/radiometry';

interface ToolRailProps {
  tool: ToolMode;
  onChangeTool: (t: ToolMode) => void;
  paletteId: PaletteId;
  onChangePalette: (p: PaletteId) => void;
  autoScale: boolean;
  onToggleAutoScale: (auto: boolean) => void;
  spanMinC: number;
  spanMaxC: number;
  onChangeSpan: (minC: number, maxC: number) => void;
  stats: ThermalStats;
  unit: ThermalUnit;
  fusionMode: FusionMode;
  onChangeFusionMode: (m: FusionMode) => void;
  fusionAlpha: number;
  onChangeFusionAlpha: (alpha: number) => void;
  hasVisibleLayer: boolean;
  digitalEnhance: DigitalEnhanceConfig;
  onChangeDigitalEnhance: (patch: Partial<DigitalEnhanceConfig>) => void;
  digitalAutoActive: boolean;
  digitalAvgLum: number | null;
  params: RadiometricParams;
  onChangeParams: (patch: Partial<RadiometricParams>) => void;
  alarms: AlarmConfig;
  onChangeAlarms: (patch: Partial<AlarmConfig>) => void;
  brush: BrushConfig;
  onChangeBrush: (patch: Partial<BrushConfig>) => void;
  onTransform: (op: 'rot_cw' | 'rot_ccw' | 'flip_h' | 'flip_v' | 'smooth' | 'sharpen') => void;
}

export const ToolRail: React.FC<ToolRailProps> = ({
  tool,
  onChangeTool,
  paletteId,
  onChangePalette,
  autoScale,
  onToggleAutoScale,
  spanMinC,
  spanMaxC,
  onChangeSpan,
  stats,
  unit,
  fusionMode,
  onChangeFusionMode,
  fusionAlpha,
  onChangeFusionAlpha,
  hasVisibleLayer,
  digitalEnhance,
  onChangeDigitalEnhance,
  digitalAutoActive,
  digitalAvgLum,
  params,
  onChangeParams,
  alarms,
  onChangeAlarms,
  brush,
  onChangeBrush,
  onTransform,
}) => {
  const [openSections, setOpenSections] = useState({
    palette: true,
    fusion: true,
    radiometry: true,
    alarms: false,
    edit: true,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const tools: { id: ToolMode; label: string; icon: React.ReactNode }[] = [
    { id: 'probe', label: 'Probe', icon: <Crosshair className="w-3.5 h-3.5" /> },
    { id: 'spot', label: 'Spot', icon: <MapPin className="w-3.5 h-3.5" /> },
    { id: 'box', label: 'Box ROI', icon: <Square className="w-3.5 h-3.5" /> },
    { id: 'line', label: 'Line', icon: <TrendingUp className="w-3.5 h-3.5" /> },
    { id: 'brush', label: 'Brush', icon: <Paintbrush className="w-3.5 h-3.5" /> },
  ];

  const matchedPreset =
    EMISSIVITY_PRESETS.find((p) => Math.abs(p.emissivity - params.emissivity) < 0.005)?.id ??
    'custom';

  const uSym = unitSymbol(unit);
  const frameMinDisp = convertFromC(stats.minC, unit);
  const frameMaxDisp = convertFromC(stats.maxC, unit);
  const sliderLow = Math.floor(Math.min(frameMinDisp - 10, convertFromC(spanMinC, unit) - 5));
  const sliderHigh = Math.ceil(Math.max(frameMaxDisp + 10, convertFromC(spanMaxC, unit) + 5));

  return (
    <aside className="w-full lg:w-[330px] shrink-0 bg-white dark:bg-[#0F1420] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 overflow-y-auto no-print">
      {/* Tool Selection */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
          Interactive Tool
        </div>
        <div className="grid grid-cols-5 gap-1 p-1 bg-slate-100 dark:bg-[#090C14] rounded-md border border-slate-200 dark:border-slate-800">
          {tools.map((item) => {
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeTool(item.id)}
                className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Brush Controls when Brush Tool is Active */}
      {tool === 'brush' && (
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-amber-500/5">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Thermal Brush Retouch
            </span>
            <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
              R = {brush.radius} px
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-[#090C14] rounded-md mb-3">
            <button
              type="button"
              onClick={() => onChangeBrush({ mode: 'offset' })}
              className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                brush.mode === 'offset'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Offset (ΔT)
            </button>
            <button
              type="button"
              onClick={() => onChangeBrush({ mode: 'target' })}
              className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                brush.mode === 'target'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Set Target
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 dark:text-slate-400">Brush Radius</span>
                <span className="font-mono text-slate-900 dark:text-slate-200">{brush.radius} px</span>
              </div>
              <input
                type="range"
                min={4}
                max={48}
                step={1}
                value={brush.radius}
                onChange={(e) => onChangeBrush({ radius: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>

            {brush.mode === 'offset' ? (
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Heat / Cool Delta</span>
                  <span className="font-mono text-slate-900 dark:text-slate-200">
                    {brush.deltaC > 0 ? '+' : ''}
                    {brush.deltaC.toFixed(1)} °C
                  </span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={brush.deltaC}
                  onChange={(e) => onChangeBrush({ deltaC: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </div>
            ) : (
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Target Temperature</span>
                  <span className="font-mono text-slate-900 dark:text-slate-200">
                    {formatTemp(brush.targetC, unit)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={150}
                  step={1}
                  value={brush.targetC}
                  onChange={(e) => onChangeBrush({ targetC: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Palette & Level/Span */}
      <div className="border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => toggleSection('palette')}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <span>Palette &amp; Level / Span</span>
          {openSections.palette ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {openSections.palette && (
          <div className="px-4 pb-4 space-y-3.5">
            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                Color Palette
              </label>
              <select
                value={paletteId}
                onChange={(e) => onChangePalette(e.target.value as PaletteId)}
                className="w-full px-2.5 py-2 text-xs font-medium bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                {PALETTE_LIST.map((pal) => (
                  <option key={pal.id} value={pal.id}>
                    {pal.name}
                  </option>
                ))}
              </select>
              <div
                className="mt-2 h-2.5 w-full rounded-sm border border-slate-300 dark:border-slate-700"
                style={{ background: PALETTES[paletteId].cssGradient }}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-600 dark:text-slate-400">Range Scaling</span>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-[#090C14] rounded border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onToggleAutoScale(true)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    autoScale
                      ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Auto
                </button>
                <button
                  type="button"
                  onClick={() => onToggleAutoScale(false)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    !autoScale
                      ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Manual
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Span Min ({uSym})
                </label>
                <input
                  type="number"
                  step={0.5}
                  value={Number(convertFromC(spanMinC, unit).toFixed(1))}
                  onChange={(e) => {
                    const nextC = convertToC(Number(e.target.value), unit);
                    onToggleAutoScale(false);
                    onChangeSpan(Math.min(nextC, spanMaxC - 0.5), spanMaxC);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Span Max ({uSym})
                </label>
                <input
                  type="number"
                  step={0.5}
                  value={Number(convertFromC(spanMaxC, unit).toFixed(1))}
                  onChange={(e) => {
                    const nextC = convertToC(Number(e.target.value), unit);
                    onToggleAutoScale(false);
                    onChangeSpan(spanMinC, Math.max(nextC, spanMinC + 0.5));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="range"
                min={sliderLow}
                max={sliderHigh}
                step={0.5}
                value={convertFromC(spanMinC, unit)}
                onChange={(e) => {
                  const nextC = convertToC(Number(e.target.value), unit);
                  onToggleAutoScale(false);
                  onChangeSpan(Math.min(nextC, spanMaxC - 1), spanMaxC);
                }}
                aria-label="Minimum span temperature"
                className="w-full accent-sky-500"
              />
              <input
                type="range"
                min={sliderLow}
                max={sliderHigh}
                step={0.5}
                value={convertFromC(spanMaxC, unit)}
                onChange={(e) => {
                  const nextC = convertToC(Number(e.target.value), unit);
                  onToggleAutoScale(false);
                  onChangeSpan(spanMinC, Math.max(nextC, spanMinC + 1));
                }}
                aria-label="Maximum span temperature"
                className="w-full accent-amber-500"
              />
            </div>
          </div>
        )}
      </div>

      {/* IR-Fusion & Blending */}
      <div className="border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => toggleSection('fusion')}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <span>IR-Fusion™ &amp; Overlay</span>
          {openSections.fusion ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {openSections.fusion && (
          <div className="px-4 pb-4 space-y-3">
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-[#090C14] rounded-md border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'thermal', label: 'Thermal IR' },
                  { id: 'fusion', label: 'IR-Blend' },
                  { id: 'pip', label: 'PiP' },
                  { id: 'visible', label: 'Digital' },
                  { id: 'split', label: 'Split Wipe' },
                  { id: 'compare', label: 'Side-by-Side' },
                ] as { id: FusionMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={!hasVisibleLayer && m.id !== 'thermal'}
                  onClick={() => onChangeFusionMode(m.id)}
                  className={`py-1.5 px-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    fusionMode === m.id
                      ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {hasVisibleLayer ? (
              <div className="space-y-3">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600 dark:text-slate-400">IR Opacity</span>
                    <span className="font-mono text-slate-900 dark:text-slate-200">
                      {Math.round(fusionAlpha * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={fusionAlpha}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onChangeFusionAlpha(val);
                      if (fusionMode === 'thermal' && val < 0.99) onChangeFusionMode('fusion');
                      if (fusionMode === 'visible' && val > 0.01) onChangeFusionMode('fusion');
                    }}
                    className="w-full accent-amber-500"
                  />
                </div>

                {/* Digital Brightness & Contrast */}
                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={digitalEnhance.auto}
                        onChange={(e) => onChangeDigitalEnhance({ auto: e.target.checked })}
                        className="accent-amber-500 rounded"
                      />
                      <span className="font-medium">Auto-Enhance Dark Digital</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => onChangeDigitalEnhance({ ...DEFAULT_DIGITAL_ENHANCE })}
                      className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>

                  {digitalAvgLum !== null && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                      <span>
                        {digitalAutoActive
                          ? 'Dark frame lifted & stretched'
                          : digitalEnhance.auto
                          ? 'Normal digital exposure'
                          : 'Auto-enhance off'}
                      </span>
                      <span className="font-mono">L={Math.round(digitalAvgLum)}/255</span>
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600 dark:text-slate-400">Digital Brightness</span>
                      <span className="font-mono text-slate-900 dark:text-slate-200">
                        {digitalEnhance.brightness > 0 ? '+' : ''}
                        {digitalEnhance.brightness}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-50}
                      max={100}
                      step={2}
                      value={digitalEnhance.brightness}
                      onChange={(e) =>
                        onChangeDigitalEnhance({ brightness: Number(e.target.value) })
                      }
                      className="w-full accent-sky-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600 dark:text-slate-400">Digital Contrast</span>
                      <span className="font-mono text-slate-900 dark:text-slate-200">
                        {digitalEnhance.contrast.toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.2}
                      step={0.05}
                      value={digitalEnhance.contrast}
                      onChange={(e) =>
                        onChangeDigitalEnhance({ contrast: Number(e.target.value) })
                      }
                      className="w-full accent-sky-500"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Visible-light reference unavailable for CSV matrix imports.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Radiometric Calibration */}
      <div className="border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => toggleSection('radiometry')}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <span>Radiometric Calibration</span>
          {openSections.radiometry ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {openSections.radiometry && (
          <div className="px-4 pb-4 space-y-3">
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Material Preset
              </label>
              <select
                value={matchedPreset}
                onChange={(e) => {
                  const found = EMISSIVITY_PRESETS.find((p) => p.id === e.target.value);
                  if (found && found.id !== 'custom') {
                    onChangeParams({ emissivity: found.emissivity });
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

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 dark:text-slate-400">Emissivity (ε)</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {params.emissivity.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.01}
                value={params.emissivity}
                onChange={(e) => onChangeParams({ emissivity: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Reflected ({uSym})
                </label>
                <input
                  type="number"
                  step={0.5}
                  value={Number(convertFromC(params.reflectedTempC, unit).toFixed(1))}
                  onChange={(e) =>
                    onChangeParams({ reflectedTempC: convertToC(Number(e.target.value), unit) })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Ambient ({uSym})
                </label>
                <input
                  type="number"
                  step={0.5}
                  value={Number(convertFromC(params.ambientTempC, unit).toFixed(1))}
                  onChange={(e) =>
                    onChangeParams({ ambientTempC: convertToC(Number(e.target.value), unit) })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Distance (m)
                </label>
                <input
                  type="number"
                  min={0.1}
                  max={100}
                  step={0.5}
                  value={params.distanceM}
                  onChange={(e) =>
                    onChangeParams({ distanceM: Math.max(0.1, Number(e.target.value)) })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Humidity (%)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={params.humidityPct}
                  onChange={(e) =>
                    onChangeParams({
                      humidityPct: Math.max(1, Math.min(100, Number(e.target.value))),
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Color Alarms & Isotherms */}
      <div className="border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => toggleSection('alarms')}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <span>Color Alarms &amp; Isotherm</span>
          {openSections.alarms ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {openSections.alarms && (
          <div className="px-4 pb-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alarms.highEnabled}
                  onChange={(e) => onChangeAlarms({ highEnabled: e.target.checked })}
                  className="accent-rose-500 rounded"
                />
                <span>High Alarm ({uSym})</span>
              </label>
              <input
                type="number"
                step={0.5}
                value={Number(convertFromC(alarms.highThresholdC, unit).toFixed(1))}
                onChange={(e) =>
                  onChangeAlarms({ highThresholdC: convertToC(Number(e.target.value), unit) })
                }
                className="w-20 px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alarms.lowEnabled}
                  onChange={(e) => onChangeAlarms({ lowEnabled: e.target.checked })}
                  className="accent-sky-500 rounded"
                />
                <span>Low Alarm ({uSym})</span>
              </label>
              <input
                type="number"
                step={0.5}
                value={Number(convertFromC(alarms.lowThresholdC, unit).toFixed(1))}
                onChange={(e) =>
                  onChangeAlarms({ lowThresholdC: convertToC(Number(e.target.value), unit) })
                }
                className="w-20 px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alarms.isothermEnabled}
                    onChange={(e) => onChangeAlarms({ isothermEnabled: e.target.checked })}
                    className="accent-emerald-500 rounded"
                  />
                  <span>Isotherm Band</span>
                </label>
                <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                  {formatTemp(alarms.isothermCenterC, unit)} ±{alarms.isothermBandwidthC.toFixed(1)}°
                </span>
              </div>
              {alarms.isothermEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Center ({uSym})
                    </label>
                    <input
                      type="number"
                      step={0.5}
                      value={Number(convertFromC(alarms.isothermCenterC, unit).toFixed(1))}
                      onChange={(e) =>
                        onChangeAlarms({
                          isothermCenterC: convertToC(Number(e.target.value), unit),
                        })
                      }
                      className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Width (°C)
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={50}
                      step={0.5}
                      value={alarms.isothermBandwidthC}
                      onChange={(e) =>
                        onChangeAlarms({
                          isothermBandwidthC: Math.max(0.5, Number(e.target.value)),
                        })
                      }
                      className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Image Geometry & Filters */}
      <div>
        <button
          type="button"
          onClick={() => toggleSection('edit')}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <span>Transform &amp; Thermal Filters</span>
          {openSections.edit ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {openSections.edit && (
          <div className="px-4 pb-5 space-y-2">
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => onTransform('rot_ccw')}
                title="Rotate 90° Counter-Clockwise"
                className="flex items-center justify-center gap-1 py-2 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>90°</span>
              </button>
              <button
                type="button"
                onClick={() => onTransform('rot_cw')}
                title="Rotate 90° Clockwise"
                className="flex items-center justify-center gap-1 py-2 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>90°</span>
              </button>
              <button
                type="button"
                onClick={() => onTransform('flip_h')}
                title="Flip Horizontal"
                className="flex items-center justify-center py-2 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors cursor-pointer"
              >
                <FlipHorizontal className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onTransform('flip_v')}
                title="Flip Vertical"
                className="flex items-center justify-center py-2 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors cursor-pointer"
              >
                <FlipVertical className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onTransform('smooth')}
                className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Denoise Smooth</span>
              </button>
              <button
                type="button"
                onClick={() => onTransform('sharpen')}
                className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Edge Sharpen</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
