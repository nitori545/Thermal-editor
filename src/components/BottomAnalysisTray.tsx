import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  AlarmConfig,
  AnalysisTab,
  BoxROI,
  LineProfile,
  PaletteId,
  SpotMarker,
  ThermalDocument,
  ThermalStats,
  ThermalUnit,
} from '../types/thermal';
import { PALETTES } from '../utils/palettes';
import {
  computeBoxStats,
  computeHistogram,
  convertDeltaFromC,
  formatTemp,
  sampleLineProfile,
  samplePixelTemp,
  unitSymbol,
} from '../utils/radiometry';

interface BottomAnalysisTrayProps {
  activeTab: AnalysisTab;
  onSelectTab: (tab: AnalysisTab) => void;
  doc: ThermalDocument;
  tempsC: Float32Array;
  stats: ThermalStats;
  paletteId: PaletteId;
  spanMinC: number;
  spanMaxC: number;
  unit: ThermalUnit;
  alarms: AlarmConfig;
  ambientTempC: number;
  spots: SpotMarker[];
  boxes: BoxROI[];
  lines: LineProfile[];
  selectedMarkerId: string | null;
  onSelectMarker: (id: string | null) => void;
  onDeleteSpot: (id: string) => void;
  onDeleteBox: (id: string) => void;
  onDeleteLine: (id: string) => void;
}

export const BottomAnalysisTray: React.FC<BottomAnalysisTrayProps> = ({
  activeTab,
  onSelectTab,
  doc,
  tempsC,
  stats,
  paletteId,
  spanMinC,
  spanMaxC,
  unit,
  alarms,
  ambientTempC,
  spots,
  boxes,
  lines,
  selectedMarkerId,
  onSelectMarker,
  onDeleteSpot,
  onDeleteBox,
  onDeleteLine,
}) => {
  const [hoverBinIdx, setHoverBinIdx] = useState<number | null>(null);
  const [hoverLineIdx, setHoverLineIdx] = useState<number | null>(null);
  const [activeLineId, setActiveLineId] = useState<string>('');
  const [deltaA, setDeltaA] = useState<string>('');
  const [deltaB, setDeltaB] = useState<string>('ambient');

  const bins = useMemo(
    () => computeHistogram(tempsC, stats.minC, stats.maxC, 48),
    [tempsC, stats.minC, stats.maxC]
  );

  const selectedLine = useMemo(() => {
    if (lines.length === 0) return null;
    return lines.find((l) => l.id === activeLineId) || lines[lines.length - 1];
  }, [lines, activeLineId]);

  const lineSamples = useMemo(() => {
    if (!selectedLine) return [];
    return sampleLineProfile(tempsC, doc.width, doc.height, selectedLine, 140);
  }, [selectedLine, tempsC, doc.width, doc.height]);

  const lineSummary = useMemo(() => {
    if (lineSamples.length === 0) return null;
    let minC = Infinity;
    let maxC = -Infinity;
    let sum = 0;
    for (const p of lineSamples) {
      if (p.tempC < minC) minC = p.tempC;
      if (p.tempC > maxC) maxC = p.tempC;
      sum += p.tempC;
    }
    return {
      minC,
      maxC,
      avgC: sum / lineSamples.length,
      lengthPx: lineSamples[lineSamples.length - 1].distancePx,
    };
  }, [lineSamples]);

  // Measurement options for ΔT calculator
  const deltaOptions = useMemo(() => {
    const opts: { id: string; label: string; tempC: number }[] = [];
    for (const s of spots) {
      opts.push({
        id: s.id,
        label: `${s.label} (${s.x}, ${s.y})`,
        tempC: samplePixelTemp(tempsC, doc.width, doc.height, s.x, s.y),
      });
    }
    for (const b of boxes) {
      const st = computeBoxStats(tempsC, doc.width, doc.height, b);
      opts.push({ id: `${b.id}-max`, label: `${b.label} Max`, tempC: st.maxC });
      opts.push({ id: `${b.id}-avg`, label: `${b.label} Avg`, tempC: st.avgC });
      opts.push({ id: `${b.id}-min`, label: `${b.label} Min`, tempC: st.minC });
    }
    opts.push({ id: 'ambient', label: 'Ambient Ref', tempC: ambientTempC });
    opts.push({ id: 'frame-avg', label: 'Frame Avg', tempC: stats.avgC });
    return opts;
  }, [spots, boxes, tempsC, doc.width, doc.height, ambientTempC, stats.avgC]);

  const optA = deltaOptions.find((o) => o.id === deltaA) || deltaOptions[0];
  const optB = deltaOptions.find((o) => o.id === deltaB) || deltaOptions[1] || deltaOptions[0];
  const deltaDiffC = optA && optB ? optA.tempC - optB.tempC : 0;

  const lut = PALETTES[paletteId].lut;
  const spanDenom = Math.max(0.001, spanMaxC - spanMinC);

  return (
    <section
      aria-label="Thermal Analysis Tray"
      className="h-[248px] shrink-0 bg-white dark:bg-[#0B0E17] border-t border-slate-200 dark:border-slate-800 flex flex-col no-print"
    >
      {/* Tray Tabs Header */}
      <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded">
          {(
            [
              { id: 'histogram', label: 'Temperature Histogram' },
              { id: 'profile', label: 'Line Profile' },
              { id: 'measurements', label: `Measurements (${spots.length + boxes.length + lines.length})` },
            ] as { id: AnalysisTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === t.id
                  ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="hidden sm:flex items-center gap-4 text-xs font-mono text-slate-500 dark:text-slate-400">
          <span>
            σ = <strong className="text-slate-900 dark:text-slate-200">{convertDeltaFromC(stats.stdDevC, unit).toFixed(2)} {unitSymbol(unit)}</strong>
          </span>
          <span>
            Span = <strong className="text-slate-900 dark:text-slate-200">{convertDeltaFromC(spanMaxC - spanMinC, unit).toFixed(1)} {unitSymbol(unit)}</strong>
          </span>
        </div>
      </div>

      {/* Tray Content */}
      <div className="flex-1 min-h-0 px-4 py-3 overflow-auto">
        {activeTab === 'histogram' && (
          <div className="h-full flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>
                Pixel Thermal Distribution ({stats.pixelCount.toLocaleString()} px)
              </span>
              {hoverBinIdx !== null && bins[hoverBinIdx] ? (
                <span className="font-mono text-amber-600 dark:text-amber-400">
                  {formatTemp(bins[hoverBinIdx].startC, unit)} – {formatTemp(bins[hoverBinIdx].endC, unit)} ·{' '}
                  {bins[hoverBinIdx].count.toLocaleString()} px (
                  {((bins[hoverBinIdx].count / Math.max(1, stats.pixelCount)) * 100).toFixed(1)}%)
                </span>
              ) : (
                <span className="font-mono">
                  Hover bars to inspect temperature bin counts
                </span>
              )}
            </div>

            <div className="flex-1 min-h-[115px] flex items-end gap-[2px] border-b border-slate-200 dark:border-slate-800 pb-1 relative">
              {bins.map((bin, idx) => {
                const midC = (bin.startC + bin.endC) / 2;
                const norm = Math.max(0, Math.min(1, (midC - spanMinC) / spanDenom));
                const lutIdx = Math.round(norm * 255) * 3;
                let fill = `rgb(${lut[lutIdx]}, ${lut[lutIdx + 1]}, ${lut[lutIdx + 2]})`;
                if (alarms.highEnabled && midC >= alarms.highThresholdC) {
                  fill = '#EF4444';
                } else if (alarms.lowEnabled && midC <= alarms.lowThresholdC) {
                  fill = '#0EA5E9';
                }

                return (
                  <div
                    key={idx}
                    onMouseEnter={() => setHoverBinIdx(idx)}
                    onMouseLeave={() => setHoverBinIdx(null)}
                    className="flex-1 h-full flex items-end group cursor-crosshair"
                  >
                    <div
                      className="w-full rounded-t-[1px] transition-opacity group-hover:opacity-80"
                      style={{
                        height: `${Math.max(3, Math.round(bin.ratio * 100))}%`,
                        backgroundColor: fill,
                      }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
              <span>{formatTemp(stats.minC, unit)}</span>
              <span>Avg: {formatTemp(stats.avgC, unit)}</span>
              <span>{formatTemp(stats.maxC, unit)}</span>
            </div>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="h-full flex flex-col justify-between gap-2">
            {!selectedLine || !lineSummary ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                Select the <strong className="mx-1 text-slate-800 dark:text-slate-200">Line</strong> tool and drag across the thermal image to plot a temperature cross-section.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    {lines.length > 1 && (
                      <select
                        value={selectedLine.id}
                        onChange={(e) => setActiveLineId(e.target.value)}
                        className="px-2 py-0.5 text-xs font-mono bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded"
                      >
                        {lines.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="font-mono text-slate-600 dark:text-slate-400">
                      {selectedLine.label}: ({selectedLine.x1},{selectedLine.y1}) → ({selectedLine.x2},{selectedLine.y2}) · {Math.round(lineSummary.lengthPx)} px
                    </span>
                  </div>
                  <div className="flex items-center gap-4 font-mono">
                    {hoverLineIdx !== null && lineSamples[hoverLineIdx] ? (
                      <span className="text-sky-600 dark:text-sky-400 font-semibold">
                        @{Math.round(lineSamples[hoverLineIdx].distancePx)} px: {formatTemp(lineSamples[hoverLineIdx].tempC, unit, 2)}
                      </span>
                    ) : (
                      <>
                        <span className="text-sky-600 dark:text-sky-400">
                          Min {formatTemp(lineSummary.minC, unit)}
                        </span>
                        <span className="text-slate-700 dark:text-slate-300">
                          Avg {formatTemp(lineSummary.avgC, unit)}
                        </span>
                        <span className="text-amber-600 dark:text-amber-400">
                          Max {formatTemp(lineSummary.maxC, unit)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex-1 min-h-[120px]">
                  <svg
                    viewBox="0 0 800 120"
                    preserveAspectRatio="none"
                    onMouseMove={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      const idx = Math.round(relX * (lineSamples.length - 1));
                      setHoverLineIdx(idx);
                    }}
                    onMouseLeave={() => setHoverLineIdx(null)}
                    className="w-full h-full overflow-visible cursor-crosshair"
                  >
                    {/* Subtle Gridlines */}
                    <line x1={0} y1={15} x2={800} y2={15} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="3 3" />
                    <line x1={0} y1={60} x2={800} y2={60} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="3 3" />
                    <line x1={0} y1={105} x2={800} y2={105} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="3 3" />

                    {/* Profile Curve */}
                    {(() => {
                      const minT = lineSummary.minC;
                      const range = Math.max(0.5, lineSummary.maxC - lineSummary.minC);
                      const pts = lineSamples
                        .map((p, i) => {
                          const x = (i / Math.max(1, lineSamples.length - 1)) * 800;
                          const y = 106 - ((p.tempC - minT) / range) * 92;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                      const areaPts = `0,116 ${pts} 800,116`;
                      return (
                        <>
                          <polygon points={areaPts} fill="rgba(56, 189, 248, 0.14)" />
                          <polyline
                            fill="none"
                            stroke="#38BDF8"
                            strokeWidth={2}
                            points={pts}
                          />
                          {hoverLineIdx !== null && lineSamples[hoverLineIdx] && (
                            <>
                              <line
                                x1={(hoverLineIdx / Math.max(1, lineSamples.length - 1)) * 800}
                                y1={6}
                                x2={(hoverLineIdx / Math.max(1, lineSamples.length - 1)) * 800}
                                y2={114}
                                stroke="#F59E0B"
                                strokeWidth={1.2}
                              />
                              <circle
                                cx={(hoverLineIdx / Math.max(1, lineSamples.length - 1)) * 800}
                                cy={
                                  106 -
                                  ((lineSamples[hoverLineIdx].tempC - minT) / range) * 92
                                }
                                r={4}
                                fill="#F59E0B"
                                stroke="#0B0E17"
                                strokeWidth={1.5}
                              />
                            </>
                          )}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'measurements' && (
          <div className="h-full grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 overflow-auto border border-slate-200 dark:border-slate-800 rounded">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-[#111827] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                  <tr>
                    <th className="py-2 px-3 font-medium">Marker</th>
                    <th className="py-2 px-3 font-medium">Type</th>
                    <th className="py-2 px-3 font-medium text-right">Min</th>
                    <th className="py-2 px-3 font-medium text-right">Avg</th>
                    <th className="py-2 px-3 font-medium text-right">Max</th>
                    <th className="py-2 px-3 font-medium text-right">Coordinates</th>
                    <th className="py-2 px-2 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                  {spots.map((s) => {
                    const t = samplePixelTemp(tempsC, doc.width, doc.height, s.x, s.y);
                    return (
                      <tr
                        key={s.id}
                        onClick={() => onSelectMarker(s.id)}
                        className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          selectedMarkerId === s.id ? 'bg-amber-500/10' : ''
                        }`}
                      >
                        <td className="py-1.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                          {s.label}
                        </td>
                        <td className="py-1.5 px-3 font-sans text-slate-500 dark:text-slate-400">
                          Spot
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-400">—</td>
                        <td className="py-1.5 px-3 text-right text-slate-900 dark:text-slate-100">
                          {formatTemp(t, unit)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-400">—</td>
                        <td className="py-1.5 px-3 text-right text-slate-500 dark:text-slate-400">
                          ({s.x}, {s.y})
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteSpot(s.id);
                            }}
                            aria-label={`Delete ${s.label}`}
                            className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {boxes.map((b) => {
                    const st = computeBoxStats(tempsC, doc.width, doc.height, b);
                    return (
                      <tr
                        key={b.id}
                        onClick={() => onSelectMarker(b.id)}
                        className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          selectedMarkerId === b.id ? 'bg-amber-500/10' : ''
                        }`}
                      >
                        <td className="py-1.5 px-3 font-semibold text-amber-600 dark:text-amber-400">
                          {b.label}
                        </td>
                        <td className="py-1.5 px-3 font-sans text-slate-500 dark:text-slate-400">
                          Box ROI
                        </td>
                        <td className="py-1.5 px-3 text-right text-sky-600 dark:text-sky-400">
                          {formatTemp(st.minC, unit)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-900 dark:text-slate-100">
                          {formatTemp(st.avgC, unit)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-amber-600 dark:text-amber-400">
                          {formatTemp(st.maxC, unit)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-500 dark:text-slate-400">
                          {Math.abs(b.x2 - b.x1)}×{Math.abs(b.y2 - b.y1)} px
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteBox(b.id);
                            }}
                            aria-label={`Delete ${b.label}`}
                            className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {lines.map((l) => {
                    const pts = sampleLineProfile(tempsC, doc.width, doc.height, l, 80);
                    let lMin = Infinity;
                    let lMax = -Infinity;
                    let lSum = 0;
                    for (const p of pts) {
                      if (p.tempC < lMin) lMin = p.tempC;
                      if (p.tempC > lMax) lMax = p.tempC;
                      lSum += p.tempC;
                    }
                    const lAvg = lSum / Math.max(1, pts.length);
                    return (
                      <tr
                        key={l.id}
                        onClick={() => onSelectMarker(l.id)}
                        className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          selectedMarkerId === l.id ? 'bg-amber-500/10' : ''
                        }`}
                      >
                        <td className="py-1.5 px-3 font-semibold text-sky-600 dark:text-sky-400">
                          {l.label}
                        </td>
                        <td className="py-1.5 px-3 font-sans text-slate-500 dark:text-slate-400">
                          Line
                        </td>
                        <td className="py-1.5 px-3 text-right text-sky-600 dark:text-sky-400">
                          {formatTemp(lMin, unit)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-900 dark:text-slate-100">
                          {formatTemp(lAvg, unit)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-amber-600 dark:text-amber-400">
                          {formatTemp(lMax, unit)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-500 dark:text-slate-400">
                          {Math.round(Math.hypot(l.x2 - l.x1, l.y2 - l.y1))} px
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteLine(l.id);
                            }}
                            aria-label={`Delete ${l.label}`}
                            className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {spots.length === 0 && boxes.length === 0 && lines.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center font-sans text-slate-500 dark:text-slate-400">
                        No active markers. Use Spot, Box ROI, or Line tools on the thermal canvas.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Differential Delta-T Calculator */}
            <div className="p-3 bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded flex flex-col justify-between">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Differential ΔT Comparison
              </div>

              <div className="grid grid-cols-2 gap-2 my-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Source A
                  </label>
                  <select
                    value={optA?.id || ''}
                    onChange={(e) => setDeltaA(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                  >
                    {deltaOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Reference B
                  </label>
                  <select
                    value={optB?.id || ''}
                    onChange={(e) => setDeltaB(e.target.value)}
                    className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                  >
                    {deltaOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-baseline justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">ΔT (A − B)</span>
                <span
                  className={`text-xl font-mono font-bold ${
                    Math.abs(deltaDiffC) >= 25
                      ? 'text-rose-600 dark:text-rose-400'
                      : Math.abs(deltaDiffC) >= 10
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {deltaDiffC >= 0 ? '+' : ''}
                  {convertDeltaFromC(deltaDiffC, unit).toFixed(1)} {unitSymbol(unit)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
