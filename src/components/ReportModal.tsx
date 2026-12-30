import React, { useEffect, useMemo, useRef } from 'react';
import { FileText, Printer, Upload, X } from 'lucide-react';
import {
  BoxROI,
  DigitalEnhanceConfig,
  PaletteId,
  RadiometricParams,
  SpotMarker,
  ThermalDocument,
  ThermalStats,
  ThermalUnit,
} from '../types/thermal';
import { getEnhancedDigitalRgba } from '../utils/digitalEnhance';
import { ReportTemplate } from '../utils/docReport';
import { PALETTES } from '../utils/palettes';
import { computeBoxStats, formatTemp, samplePixelTemp } from '../utils/radiometry';

interface ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  doc: ThermalDocument;
  tempsC: Float32Array;
  stats: ThermalStats;
  paletteId: PaletteId;
  spanMinC: number;
  spanMaxC: number;
  unit: ThermalUnit;
  digitalEnhance: DigitalEnhanceConfig;
  params: RadiometricParams;
  spots: SpotMarker[];
  boxes: BoxROI[];
  notes: string;
  onChangeNotes: (notes: string) => void;
  reportTemplate: ReportTemplate | null;
  onUploadTemplate: (file: File) => void;
  onClearTemplate: () => void;
  onDownloadDoc: () => void;
}

export const ReportModal: React.FC<ReportModalProps> = ({
  isOpen,
  onClose,
  doc,
  tempsC,
  stats,
  paletteId,
  spanMinC,
  spanMaxC,
  unit,
  digitalEnhance,
  params,
  spots,
  boxes,
  notes,
  onChangeNotes,
  reportTemplate,
  onUploadTemplate,
  onClearTemplate,
  onDownloadDoc,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const digitalPreviewRef = useRef<HTMLCanvasElement | null>(null);
  const templateInputRef = useRef<HTMLInputElement | null>(null);

  const enhancedDigital = useMemo(
    () => getEnhancedDigitalRgba(doc.visibleRgba, digitalEnhance),
    [doc.visibleRgba, digitalEnhance]
  );

  useEffect(() => {
    if (!isOpen) return;
    const canvas = previewCanvasRef.current;
    if (canvas) {
      canvas.width = doc.width;
      canvas.height = doc.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const imgData = ctx.createImageData(doc.width, doc.height);
        const lut = PALETTES[paletteId].lut;
        const denom = Math.max(0.001, spanMaxC - spanMinC);
        for (let i = 0; i < tempsC.length; i++) {
          const norm = Math.max(0, Math.min(1, (tempsC[i] - spanMinC) / denom));
          const lutIdx = Math.round(norm * 255) * 3;
          const p4 = i * 4;
          imgData.data[p4] = lut[lutIdx];
          imgData.data[p4 + 1] = lut[lutIdx + 1];
          imgData.data[p4 + 2] = lut[lutIdx + 2];
          imgData.data[p4 + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
      }
    }

    const dCanvas = digitalPreviewRef.current;
    if (dCanvas) {
      dCanvas.width = doc.width;
      dCanvas.height = doc.height;
      const dCtx = dCanvas.getContext('2d');
      if (dCtx) {
        if (enhancedDigital.rgba) {
          dCtx.putImageData(
            new ImageData(new Uint8ClampedArray(enhancedDigital.rgba), doc.width, doc.height),
            0,
            0
          );
        } else {
          dCtx.fillStyle = '#0F172A';
          dCtx.fillRect(0, 0, doc.width, doc.height);
          dCtx.fillStyle = '#94A3B8';
          dCtx.font = '500 13px "IBM Plex Sans", sans-serif';
          dCtx.textAlign = 'center';
          dCtx.fillText('No digital visible image embedded', doc.width / 2, doc.height / 2);
          dCtx.textAlign = 'left';
        }
      }
    }
  }, [isOpen, doc, tempsC, paletteId, spanMinC, spanMaxC, enhancedDigital.rgba]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-title"
    >
      <div className="w-full max-w-4xl bg-white dark:bg-[#0F1420] border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 no-print">
          <div>
            <h2 id="report-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {reportTemplate ? `Report Preview · ${reportTemplate.name}` : 'Report Pictures Output'}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {reportTemplate
                ? 'Using uploaded report template with radiometric tables & placeholders'
                : 'Pictures-only .doc output (Thermal IR + Digital). Upload an HTML/.doc template to include custom layout or tables.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={templateInputRef}
              type="file"
              accept=".html,.htm,.doc,.txt"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  onUploadTemplate(e.target.files[0]);
                }
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => templateInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{reportTemplate ? 'Change Template' : 'Give Template'}</span>
            </button>
            {reportTemplate && (
              <button
                type="button"
                onClick={onClearTemplate}
                className="px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded transition-colors cursor-pointer"
              >
                Clear Template
              </button>
            )}
            <button
              type="button"
              onClick={onDownloadDoc}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Download .doc</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspection report"
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 max-h-[82vh] overflow-y-auto">
          {reportTemplate && (
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {doc.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {doc.cameraModel} · {doc.capturedAt} · {doc.width}×{doc.height} px
                </p>
              </div>
              <div className="text-right font-mono text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                <div>Emissivity (ε): {params.emissivity.toFixed(2)}</div>
                <div>Reflected T: {formatTemp(params.reflectedTempC, unit)}</div>
                <div>Ambient T: {formatTemp(params.ambientTempC, unit)} · RH {params.humidityPct}%</div>
              </div>
            </div>
          )}

          {/* Thermal IR vs Digital Visible Side-by-Side Pictures */}
          <div className={`grid grid-cols-1 ${doc.visibleRgba ? 'md:grid-cols-2' : ''} gap-4`}>
            <div>
              <canvas
                ref={previewCanvasRef}
                className="w-full rounded border border-slate-200 dark:border-slate-700"
              />
            </div>

            {doc.visibleRgba && (
              <div>
                <canvas
                  ref={digitalPreviewRef}
                  className="w-full rounded border border-slate-200 dark:border-slate-700"
                />
              </div>
            )}
          </div>

          {reportTemplate && (
            <>
              {/* Summary Stats & Measurement Table */}
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-800 rounded p-3">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Frame Min</div>
                    <div className="text-sm font-mono font-semibold text-sky-600 dark:text-sky-400 mt-0.5">
                      {formatTemp(stats.minC, unit)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Frame Avg</div>
                    <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatTemp(stats.avgC, unit)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Frame Max</div>
                    <div className="text-sm font-mono font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
                      {formatTemp(stats.maxC, unit)}
                    </div>
                  </div>
                </div>

                {(spots.length > 0 || boxes.length > 0) && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-[#111827] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-1.5 px-3 font-medium">Marker</th>
                          <th className="py-1.5 px-3 font-medium text-right">Min</th>
                          <th className="py-1.5 px-3 font-medium text-right">Avg</th>
                          <th className="py-1.5 px-3 font-medium text-right">Max</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                        {spots.map((s) => {
                          const t = samplePixelTemp(tempsC, doc.width, doc.height, s.x, s.y);
                          return (
                            <tr key={s.id}>
                              <td className="py-1.5 px-3 font-semibold">{s.label}</td>
                              <td className="py-1.5 px-3 text-right text-slate-400">—</td>
                              <td className="py-1.5 px-3 text-right">{formatTemp(t, unit)}</td>
                              <td className="py-1.5 px-3 text-right text-slate-400">—</td>
                            </tr>
                          );
                        })}
                        {boxes.map((b) => {
                          const st = computeBoxStats(tempsC, doc.width, doc.height, b);
                          return (
                            <tr key={b.id}>
                              <td className="py-1.5 px-3 font-semibold">{b.label}</td>
                              <td className="py-1.5 px-3 text-right">{formatTemp(st.minC, unit)}</td>
                              <td className="py-1.5 px-3 text-right">{formatTemp(st.avgC, unit)}</td>
                              <td className="py-1.5 px-3 text-right">{formatTemp(st.maxC, unit)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Inspector Findings &amp; Maintenance Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => onChangeNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  placeholder="Enter thermography findings, severity assessment, or corrective action notes…"
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
