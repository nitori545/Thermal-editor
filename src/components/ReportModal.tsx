import React, { useEffect, useMemo, useRef } from 'react';
import { FileText, Printer, Upload } from 'lucide-react';
import {
  AlarmConfig,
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
import { createImageDataFromRgba } from '../utils/download';
import { computeBoxStats, formatTemp, samplePixelTemp } from '../utils/radiometry';
import {
  drawColorbar,
  drawDigitalOrPlaceholder,
  renderThermalRgba,
} from '../utils/thermalRender';
import { ModalShell } from './shared/ModalShell';
import { TempScaleToggle } from './shared/TempScaleToggle';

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
  alarms: AlarmConfig;
  params: RadiometricParams;
  spots: SpotMarker[];
  boxes: BoxROI[];
  notes: string;
  onChangeNotes: (notes: string) => void;
  reportTemplate: ReportTemplate | null;
  onUploadTemplate: (file: File) => void;
  onClearTemplate: () => void;
  onDownloadDoc: () => void;
  showTempScale: boolean;
  onToggleTempScale: (show: boolean) => void;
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
  alarms,
  params,
  spots,
  boxes,
  notes,
  onChangeNotes,
  reportTemplate,
  onUploadTemplate,
  onClearTemplate,
  onDownloadDoc,
  showTempScale,
  onToggleTempScale,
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
      const rgba = renderThermalRgba(
        tempsC,
        doc.width,
        doc.height,
        paletteId,
        spanMinC,
        spanMaxC,
        alarms,
        null,
        'thermal',
        1
      );
      if (showTempScale) {
        const scale = Math.max(1, Math.round(640 / doc.width));
        const imgW = doc.width * scale;
        const imgH = doc.height * scale;
        const targetW = imgW + 90;
        if (canvas.width !== targetW || canvas.height !== imgH) {
          canvas.width = targetW;
          canvas.height = imgH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#0B0E17';
          ctx.fillRect(0, 0, targetW, imgH);
          const tmp = document.createElement('canvas');
          tmp.width = doc.width;
          tmp.height = doc.height;
          const tCtx = tmp.getContext('2d');
          if (tCtx) {
            tCtx.putImageData(createImageDataFromRgba(rgba, doc.width, doc.height), 0, 0);
            ctx.drawImage(tmp, 0, 0, imgW, imgH);
          }
          drawColorbar(ctx, paletteId, imgW + 10, 0, 18, imgH, spanMinC, spanMaxC, unit);
        }
      } else {
        if (canvas.width !== doc.width || canvas.height !== doc.height) {
          canvas.width = doc.width;
          canvas.height = doc.height;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.putImageData(createImageDataFromRgba(rgba, doc.width, doc.height), 0, 0);
        }
      }
    }

    const dCanvas = digitalPreviewRef.current;
    if (dCanvas) {
      drawDigitalOrPlaceholder(
        dCanvas,
        enhancedDigital.rgba,
        doc.width,
        doc.height,
        'No digital visible image embedded'
      );
    }
  }, [
    isOpen,
    doc,
    tempsC,
    paletteId,
    spanMinC,
    spanMaxC,
    unit,
    alarms,
    enhancedDigital.rgba,
    showTempScale,
  ]);

  const headerActions = (
    <>
      <TempScaleToggle
        checked={showTempScale}
        onChange={onToggleTempScale}
        label="Temp Scale"
      />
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
    </>
  );

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      titleId="report-title"
      title={
        <span>
          {reportTemplate ? `Report Preview · ${reportTemplate.name}` : 'Report Pictures Output'}
        </span>
      }
      subtitle={
        reportTemplate
          ? 'Using uploaded report template with radiometric tables & placeholders'
          : 'Pictures-only .doc output (Thermal IR + Digital). Upload an HTML/.doc template to include custom layout or tables.'
      }
      headerActions={headerActions}
      maxWidthClass="max-w-4xl"
    >
      <div className="p-6 space-y-6">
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
    </ModalShell>
  );
};
