import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Square,
  Upload,
  Download,
  FileArchive,
  Layers,
  Trash2,
  X,
  FileText,
  FolderOpen,
} from 'lucide-react';
import {
  AlarmConfig,
  DigitalEnhanceConfig,
  FusionMode,
  PaletteId,
  RadiometricParams,
  ThermalUnit,
  WorkspaceItem,
} from '../types/thermal';
import { DEFAULT_DIGITAL_ENHANCE, getEnhancedDigitalRgba } from '../utils/digitalEnhance';
import { ReportTemplate } from '../utils/docReport';
import { createImageDataFromRgba, parseSafeNumber } from '../utils/download';
import { getVerticalCssGradient, PALETTE_LIST } from '../utils/palettes';
import {
  computeCalibratedMatrix,
  computeFrameStats,
  convertFromC,
  convertToC,
  formatTemp,
  unitSymbol,
} from '../utils/radiometry';
import {
  drawDigitalOrPlaceholder,
  drawThermalAnnotations,
  renderThermalRgba,
} from '../utils/thermalRender';
import { BatchApplyOptions } from '../utils/workspaceOps';
import { EmissivitySelect } from './shared/EmissivitySelect';
import { TempScaleToggle } from './shared/TempScaleToggle';
import { TransformControls } from './shared/TransformControls';

type BatchPreviewMode = 'thermal' | 'digital' | 'compare';

interface BatchThumbnailProps {
  item: WorkspaceItem;
  mode: BatchPreviewMode;
  unit: ThermalUnit;
  showTempScale: boolean;
}

const BatchThumbnail: React.FC<BatchThumbnailProps> = ({
  item,
  mode,
  unit,
  showTempScale,
}) => {
  const irCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const digCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const scaleRange = useMemo(() => {
    const calibrated = computeCalibratedMatrix(
      item.doc.baseTempsC,
      item.doc.referenceEmissivity,
      item.params
    );
    const stats = computeFrameStats(calibrated, item.doc.width, item.doc.height);
    return {
      minC: item.autoScale ? stats.minC : item.spanMinC,
      maxC: item.autoScale ? stats.maxC : item.spanMaxC,
      calibrated,
    };
  }, [item]);

  useEffect(() => {
    const canvas = irCanvasRef.current;
    if (!canvas || mode === 'digital') return;
    canvas.width = item.doc.width;
    canvas.height = item.doc.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rgba = renderThermalRgba(
      scaleRange.calibrated,
      item.doc.width,
      item.doc.height,
      item.paletteId,
      scaleRange.minC,
      scaleRange.maxC,
      item.alarms,
      item.doc.visibleRgba,
      'thermal',
      1
    );
    ctx.putImageData(
      createImageDataFromRgba(rgba, item.doc.width, item.doc.height),
      0,
      0
    );

    drawThermalAnnotations(ctx, scaleRange.calibrated, item.doc.width, item.doc.height, unit, {
      boxes: item.boxes,
      lines: [],
      spots: [],
      compactLabels: true,
    });
  }, [item, mode, unit, scaleRange]);

  const enhancedDigital = useMemo(
    () => getEnhancedDigitalRgba(item.doc.visibleRgba, item.digitalEnhance),
    [item.doc.visibleRgba, item.digitalEnhance]
  );

  useEffect(() => {
    const canvas = digCanvasRef.current;
    if (!canvas || mode === 'thermal') return;
    drawDigitalOrPlaceholder(
      canvas,
      enhancedDigital.rgba,
      item.doc.width,
      item.doc.height,
      'No digital layer'
    );
  }, [item, mode, enhancedDigital.rgba]);

  const scaleOverlay = showTempScale && (
    <div className="pointer-events-none absolute top-1.5 right-1.5 bottom-1.5 flex flex-col items-end justify-between bg-slate-950/75 px-1 py-1 rounded">
      <span className="text-[8px] font-mono leading-none text-slate-100">
        {formatTemp(scaleRange.maxC, unit)}
      </span>
      <div
        className="w-1.5 flex-1 my-1 rounded-sm border border-slate-500/60"
        style={{ background: getVerticalCssGradient(item.paletteId) }}
      />
      <span className="text-[8px] font-mono leading-none text-slate-100">
        {formatTemp(scaleRange.minC, unit)}
      </span>
    </div>
  );

  if (mode === 'compare') {
    return (
      <div className="grid grid-cols-2 w-full h-full gap-px bg-slate-800">
        <div className="relative w-full h-full bg-black overflow-hidden">
          <canvas ref={irCanvasRef} className="w-full h-full object-cover block" />
          <span className="absolute top-1 left-1 px-1.5 py-0.5 bg-slate-950/80 text-[9px] font-semibold text-amber-400 rounded">
            IR
          </span>
          {scaleOverlay}
        </div>
        <div className="relative w-full h-full bg-black overflow-hidden">
          <canvas ref={digCanvasRef} className="w-full h-full object-cover block" />
          <span className="absolute top-1 left-1 px-1.5 py-0.5 bg-slate-950/80 text-[9px] font-semibold text-sky-400 rounded">
            {enhancedDigital.didAutoEnhance ? 'DIGITAL · AUTO' : 'DIGITAL'}
          </span>
        </div>
      </div>
    );
  }

  return mode === 'digital' ? (
    <canvas ref={digCanvasRef} className="w-full h-full object-cover block bg-black" />
  ) : (
    <div className="relative w-full h-full bg-black overflow-hidden">
      <canvas ref={irCanvasRef} className="w-full h-full object-cover block bg-black" />
      {scaleOverlay}
    </div>
  );
};

interface BatchEditViewProps {
  items: WorkspaceItem[];
  activeItemId: string;
  unit: ThermalUnit;
  currentPalette: PaletteId;
  currentParams: RadiometricParams;
  currentFusionMode: FusionMode;
  currentFusionAlpha: number;
  currentDigitalEnhance: DigitalEnhanceConfig;
  currentAlarms: AlarmConfig;
  onSelectActiveItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onUploadFiles: (files: FileList | File[], options?: { replaceExisting?: boolean }) => void;
  importProgress: { current: number; total: number; fileName: string } | null;
  onLoadSampleBatch: () => void;
  onApplyBatch: (opts: BatchApplyOptions) => void;
  onExportBatchDoc: (ids: string[]) => void;
  onExportBatchBundle: (ids: string[]) => void;
  onExportBatchIs2: (ids: string[]) => void;
  onExportBatchPng: (ids: string[]) => void;
  onExportBatchCsv: (ids: string[]) => void;
  reportTemplate: ReportTemplate | null;
  onUploadTemplate: (file: File) => void;
  onClearTemplate: () => void;
  showTempScale: boolean;
  onToggleTempScale: (show: boolean) => void;
  onClose: () => void;
}

export const BatchEditView: React.FC<BatchEditViewProps> = ({
  items,
  activeItemId,
  unit,
  currentPalette,
  currentParams,
  currentFusionMode,
  currentFusionAlpha,
  currentDigitalEnhance,
  currentAlarms,
  onSelectActiveItem,
  onRemoveItem,
  onUploadFiles,
  importProgress,
  onLoadSampleBatch,
  onApplyBatch,
  onExportBatchDoc,
  onExportBatchBundle,
  onExportBatchIs2,
  onExportBatchPng,
  onExportBatchCsv,
  reportTemplate,
  onUploadTemplate,
  onClearTemplate,
  showTempScale,
  onToggleTempScale,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const templateInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [selectedIds, setSelectedIds] = useState<string[]>(() => items.map((i) => i.id));
  const [previewMode, setPreviewMode] = useState<BatchPreviewMode>('compare');
  const [batchEmissivity, setBatchEmissivity] = useState<number>(currentParams.emissivity);
  const [batchReflC, setBatchReflC] = useState<number>(currentParams.reflectedTempC);
  const [batchPalette, setBatchPalette] = useState<PaletteId>(currentPalette);
  const [centerBoxPct, setCenterBoxPct] = useState<number>(50);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);

  // Keep selectedIds valid when items are added/removed
  useEffect(() => {
    setSelectedIds((prev) => {
      const existing = new Set(items.map((i) => i.id));
      const kept = prev.filter((id) => existing.has(id));
      if (kept.length === 0 && items.length > 0) return items.map((i) => i.id);
      // Automatically include newly added items
      const prevSet = new Set(prev);
      const newlyAdded = items.filter((i) => !prevSet.has(i.id)).map((i) => i.id);
      return [...kept, ...newlyAdded];
    });
  }, [items]);

  const itemStats = useMemo(() => {
    return items.map((item) => {
      const cal = computeCalibratedMatrix(
        item.doc.baseTempsC,
        item.doc.referenceEmissivity,
        item.params
      );
      const st = computeFrameStats(cal, item.doc.width, item.doc.height);
      const highAlert = item.alarms.highEnabled && st.maxC >= item.alarms.highThresholdC;
      return { id: item.id, stats: st, highAlert };
    });
  }, [items]);

  const statsById = useMemo(
    () => new Map(itemStats.map((s) => [s.id, s])),
    [itemStats]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const targetIds = selectedIds.length > 0 ? selectedIds : items.map((i) => i.id);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Keep batch sidebar defaults synced when switching active item
  useEffect(() => {
    setBatchEmissivity(currentParams.emissivity);
    setBatchReflC(currentParams.reflectedTempC);
    setBatchPalette(currentPalette);
  }, [activeItemId, currentParams.emissivity, currentParams.reflectedTempC, currentPalette]);

  const selectAll = () => setSelectedIds(items.map((i) => i.id));
  const selectNone = () => setSelectedIds([]);

  return (
    <div
      className="flex-1 flex flex-col lg:flex-row min-h-0 bg-slate-50 dark:bg-[#07090E] overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onUploadFiles(e.dataTransfer.files, {
            replaceExisting: importMode === 'replace',
          });
        }
      }}
    >
      {/* Left Batch Control Column */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white dark:bg-[#0F1420] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-4 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Batch .is2 Processor
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Applying edits to {targetIds.length} of {items.length} file{items.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded cursor-pointer"
            title="Return to single-image editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Batch Radiometry */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            1. Radiometric Parameters
          </div>
          <EmissivitySelect
            label="Material Emissivity Preset"
            emissivity={batchEmissivity}
            onSelectEmissivity={setBatchEmissivity}
          />

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Emissivity (ε)
              </label>
              <input
                type="number"
                min={0.1}
                max={1.0}
                step={0.01}
                value={batchEmissivity}
                onChange={(e) =>
                  setBatchEmissivity(parseSafeNumber(e.target.value, batchEmissivity, 0.1, 1.0))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Reflected ({unitSymbol(unit)})
              </label>
              <input
                type="number"
                step={0.5}
                value={Number(convertFromC(batchReflC, unit).toFixed(1))}
                onChange={(e) => {
                  const parsed = parseSafeNumber(
                    e.target.value,
                    convertFromC(batchReflC, unit)
                  );
                  setBatchReflC(convertToC(parsed, unit));
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={targetIds.length === 0}
            onClick={() =>
              onApplyBatch({
                targetIds,
                emissivity: batchEmissivity,
                reflectedTempC: batchReflC,
              })
            }
            className="w-full py-2 px-3 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors disabled:opacity-40 cursor-pointer"
          >
            Apply Radiometry to Selected
          </button>
        </div>

        {/* Batch Palette & Unified Span */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            2. Palette &amp; Unified Thermal Scale
          </div>
          <div className="flex gap-2">
            <select
              value={batchPalette}
              onChange={(e) => setBatchPalette(e.target.value as PaletteId)}
              className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
            >
              {PALETTE_LIST.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={targetIds.length === 0}
              onClick={() => onApplyBatch({ targetIds, paletteId: batchPalette })}
              className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded cursor-pointer"
            >
              Apply
            </button>
          </div>

          <div className="grid grid-cols-1 gap-1.5">
            <button
              type="button"
              disabled={targetIds.length === 0}
              onClick={() => onApplyBatch({ targetIds, spanMode: 'global' })}
              className="w-full py-2 px-3 text-xs font-medium text-left bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
            >
              Unify Scale to Global Batch Min / Max
            </button>
            <button
              type="button"
              disabled={targetIds.length === 0}
              onClick={() => onApplyBatch({ targetIds, spanMode: 'current' })}
              className="w-full py-2 px-3 text-xs font-medium text-left bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
            >
              Sync Scale to Active File Span
            </button>
            <button
              type="button"
              disabled={targetIds.length === 0}
              onClick={() => onApplyBatch({ targetIds, spanMode: 'auto' })}
              className="w-full py-2 px-3 text-xs font-medium text-left bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
            >
              Auto-Scale Each Image Independently
            </button>
          </div>
        </div>

        {/* Sync Active Settings & Markers */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            3. Sync Active Workspace State
          </div>
          <button
            type="button"
            disabled={targetIds.length === 0}
            onClick={() =>
              onApplyBatch({
                targetIds,
                fusionMode: currentFusionMode,
                fusionAlpha: currentFusionAlpha,
                alarms: currentAlarms,
              })
            }
            className="w-full py-2 px-3 text-xs font-medium text-left bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
          >
            Sync IR-Fusion &amp; Alarms from Active File
          </button>
          <button
            type="button"
            disabled={targetIds.length === 0}
            onClick={() => onApplyBatch({ targetIds, cloneMarkers: true })}
            className="w-full py-2 px-3 text-xs font-medium text-left bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
          >
            Clone Active Spots / Boxes / Lines to Batch
          </button>
          <div className="p-2.5 bg-slate-50 dark:bg-[#090C14] border border-slate-200 dark:border-slate-800 rounded space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
              <span>Center Box Size</span>
              <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                {centerBoxPct}% frame
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {[30, 50, 66].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setCenterBoxPct(pct)}
                  className={`py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                    centerBoxPct === pct
                      ? 'bg-white dark:bg-slate-800 border-amber-500/60 text-amber-600 dark:text-amber-400 font-semibold'
                      : 'bg-transparent border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={targetIds.length === 0}
              onClick={() =>
                onApplyBatch({
                  targetIds,
                  centerBoxRatio: centerBoxPct / 100,
                })
              }
              className="w-full py-2 px-3 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors disabled:opacity-40 cursor-pointer"
            >
              Auto Center Box on Thermal (Selected)
            </button>
          </div>
          <button
            type="button"
            disabled={targetIds.length === 0}
            onClick={() => onApplyBatch({ targetIds, defaultBoxAll: true })}
            className="w-full py-2 px-3 text-xs font-medium text-left bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
          >
            Apply Default Full-Frame Box (B1) to Selected
          </button>
          <button
            type="button"
            disabled={targetIds.length === 0}
            onClick={() =>
              onApplyBatch({
                targetIds,
                digitalEnhance: { ...DEFAULT_DIGITAL_ENHANCE },
              })
            }
            className="w-full py-2 px-3 text-xs font-medium text-left bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
          >
            Auto-Brighten &amp; Contrast Dark Digital (Selected)
          </button>
          <button
            type="button"
            disabled={targetIds.length === 0}
            onClick={() =>
              onApplyBatch({
                targetIds,
                digitalEnhance: { ...currentDigitalEnhance },
              })
            }
            className="w-full py-2 px-3 text-xs font-medium text-left bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors cursor-pointer"
          >
            Sync Active Digital Brightness / Contrast
          </button>
        </div>

        {/* Batch Transform & Filters */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            4. Batch Geometry &amp; Filters
          </div>
          <TransformControls
            compact
            disabled={targetIds.length === 0}
            onTransform={(transformOp) => onApplyBatch({ targetIds, transformOp })}
          />
        </div>

        {/* Batch Export */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              5. Batch Export ({targetIds.length} files)
            </div>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              {reportTemplate ? 'Template active' : 'Pictures only'}
            </span>
          </div>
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
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => templateInputRef.current?.click()}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors cursor-pointer truncate"
              title="Upload custom HTML/.doc report template"
            >
              <Upload className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {reportTemplate ? `Template: ${reportTemplate.name}` : 'Give Report Template'}
              </span>
            </button>
            {reportTemplate && (
              <button
                type="button"
                onClick={onClearTemplate}
                className="px-2 py-1.5 text-[11px] font-medium text-rose-500 hover:bg-rose-500/10 rounded cursor-pointer"
                title="Clear template (pictures only)"
              >
                Clear
              </button>
            )}
          </div>
          <TempScaleToggle
            checked={showTempScale}
            onChange={onToggleTempScale}
            label="Include Temp Scale in Outputs"
            fullWidth
          />
          <button
            type="button"
            disabled={targetIds.length === 0}
            onClick={() => onExportBatchBundle(targetIds)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors disabled:opacity-40 cursor-pointer"
          >
            <FileArchive className="w-3.5 h-3.5" />
            <span>Export DOC + Files Bundle (.zip)</span>
          </button>
          <button
            type="button"
            disabled={targetIds.length === 0}
            onClick={() => onExportBatchDoc(targetIds)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded transition-colors disabled:opacity-40 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{reportTemplate ? 'Export Report (.doc)' : 'Export Pictures (.doc)'}</span>
          </button>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={targetIds.length === 0}
              onClick={() => onExportBatchIs2(targetIds)}
              className="flex items-center justify-center gap-1 py-2 px-1.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded cursor-pointer"
              title="Download updated .is2 files as .zip"
            >
              <Download className="w-3 h-3" />
              <span>.is2 ZIP</span>
            </button>
            <button
              type="button"
              disabled={targetIds.length === 0}
              onClick={() => onExportBatchPng(targetIds)}
              className="flex items-center justify-center gap-1 py-2 px-1.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded cursor-pointer"
              title="Download thermal PNGs as .zip"
            >
              <Download className="w-3 h-3" />
              <span>PNG ZIP</span>
            </button>
            <button
              type="button"
              disabled={targetIds.length === 0}
              onClick={() => onExportBatchCsv(targetIds)}
              className="flex items-center justify-center gap-1 py-2 px-1.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded cursor-pointer"
              title="Download summary metrics CSV"
            >
              <Download className="w-3 h-3" />
              <span>CSV</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Batch Grid Workspace */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Batch Toolbar */}
        <div className="px-6 py-3 bg-white dark:bg-[#0B0E17] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".is2,.zip,image/png,image/jpeg,image/webp,.csv"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadFiles(e.target.files, {
                    replaceExisting: importMode === 'replace',
                  });
                }
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadFiles(e.target.files, {
                    replaceExisting: importMode === 'replace',
                  });
                }
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Batch Import (.is2 / .zip / Images)</span>
            </button>

            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Import Folder</span>
            </button>

            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded">
              <button
                type="button"
                onClick={() => setImportMode('append')}
                title="Add imported files to existing batch queue"
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  importMode === 'append'
                    ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Append
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                title="Replace existing batch queue on next import"
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  importMode === 'replace'
                    ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Replace
              </button>
            </div>

            <button
              type="button"
              onClick={onLoadSampleBatch}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Load 4 Sample .is2 Set</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded">
              {(
                [
                  { id: 'compare', label: 'IR + Digital' },
                  { id: 'thermal', label: 'Thermal' },
                  { id: 'digital', label: 'Digital' },
                ] as { id: BatchPreviewMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPreviewMode(m.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    previewMode === m.id
                      ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={selectAll}
              className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium cursor-pointer"
            >
              Select All
            </button>
            <span className="text-slate-300 dark:text-slate-700">/</span>
            <button
              type="button"
              onClick={selectNone}
              className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium cursor-pointer"
            >
              Clear Selection
            </button>
          </div>
        </div>

        {/* Dropzone + Grid */}
        <div
          className={`flex-1 overflow-y-auto p-6 transition-colors ${
            isDraggingOver ? 'bg-amber-500/10' : ''
          }`}
        >
          {importProgress && (
            <div className="mb-4 p-3 bg-white dark:bg-[#0F1420] border border-amber-500/50 rounded-md space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Importing {importProgress.current} of {importProgress.total}:{' '}
                  <span className="font-mono text-amber-600 dark:text-amber-400">
                    {importProgress.fileName}
                  </span>
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {Math.round((importProgress.current / Math.max(1, importProgress.total)) * 100)}%
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{
                    width: `${Math.round((importProgress.current / Math.max(1, importProgress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {isDraggingOver && (
            <div className="mb-4 p-4 border-2 border-dashed border-amber-500 rounded-md text-center text-xs font-semibold text-amber-600 dark:text-amber-400">
              Drop .is2, .zip archives, PNG, JPEG, or CSV files for batch import ({importMode} mode)
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
            {items.map((item) => {
              const isSelected = selectedSet.has(item.id);
              const isActive = item.id === activeItemId;
              const stInfo = statsById.get(item.id);
              const st = stInfo?.stats;

              return (
                <div
                  key={item.id}
                  className={`bg-white dark:bg-[#0F1420] border rounded-md overflow-hidden flex flex-col transition-colors ${
                    isActive
                      ? 'border-amber-500'
                      : isSelected
                      ? 'border-slate-300 dark:border-slate-600'
                      : 'border-slate-200 dark:border-slate-800 opacity-75'
                  }`}
                >
                  {/* Card Top Bar */}
                  <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleSelect(item.id)}
                      className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-amber-500 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.fileName}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          aria-label={`Remove ${item.fileName}`}
                          className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Thermal / Digital Preview */}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectActiveItem(item.id);
                      onClose();
                    }}
                    title="Open in Single-Image Editor"
                    className={`relative w-full bg-black overflow-hidden cursor-pointer group ${
                      previewMode === 'compare' ? 'aspect-[8/3]' : 'aspect-[4/3]'
                    }`}
                  >
                    <BatchThumbnail
                      item={item}
                      mode={previewMode}
                      unit={unit}
                      showTempScale={showTempScale}
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-1 text-[11px] font-semibold bg-slate-950/90 text-white rounded border border-slate-700">
                        Open in Editor
                      </span>
                    </div>
                  </button>

                  {/* Metadata & Telemetry Footer */}
                  <div className="p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">{item.doc.cameraModel}</span>
                      <span className="font-mono shrink-0">
                        ε={item.params.emissivity.toFixed(2)}
                      </span>
                    </div>
                    {st && (
                      <div className="flex items-center justify-between font-mono text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-sky-600 dark:text-sky-400">
                          {formatTemp(st.minC, unit)}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          Avg {formatTemp(st.avgC, unit)}
                        </span>
                        <span
                          className={
                            stInfo?.highAlert
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : 'text-amber-600 dark:text-amber-400 font-semibold'
                          }
                        >
                          {formatTemp(st.maxC, unit)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
