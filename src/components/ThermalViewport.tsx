import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Trash2,
  Download,
  Sun,
  Moon,
  Flame,
  Layers,
  Save,
  Square,
  Columns2,
} from 'lucide-react';
import {
  AlarmConfig,
  BoxROI,
  BrushConfig,
  DigitalEnhanceConfig,
  FusionMode,
  LineProfile,
  PaletteId,
  SpotMarker,
  ThermalDocument,
  ThermalStats,
  ThermalUnit,
  ToolMode,
  WorkspaceItem,
} from '../types/thermal';
import { getEnhancedDigitalRgba } from '../utils/digitalEnhance';
import { getVerticalCssGradient, PALETTES } from '../utils/palettes';
import {
  computeBoxStats,
  formatTemp,
  samplePixelTemp,
} from '../utils/radiometry';
import { SAMPLE_GENERATORS } from '../utils/samples';

interface ThermalViewportProps {
  doc: ThermalDocument;
  tempsC: Float32Array;
  stats: ThermalStats;
  paletteId: PaletteId;
  spanMinC: number;
  spanMaxC: number;
  unit: ThermalUnit;
  onChangeUnit: (u: ThermalUnit) => void;
  tool: ToolMode;
  fusionMode: FusionMode;
  onChangeFusionMode: (m: FusionMode) => void;
  fusionAlpha: number;
  digitalEnhance: DigitalEnhanceConfig;
  alarms: AlarmConfig;
  brush: BrushConfig;
  spots: SpotMarker[];
  boxes: BoxROI[];
  lines: LineProfile[];
  selectedMarkerId: string | null;
  onSelectMarker: (id: string | null) => void;
  onAddSpot: (x: number, y: number) => void;
  onMoveSpot: (id: string, x: number, y: number) => void;
  onAddBox: (box: Omit<BoxROI, 'id' | 'label'>) => void;
  onMoveBox: (id: string, dx: number, dy: number) => void;
  onAddLine: (line: Omit<LineProfile, 'id' | 'label'>) => void;
  onBeginBrushStroke: () => void;
  onApplyBrushAt: (x: number, y: number) => void;
  onApplyDefaultBox: () => void;
  onClearMarkers: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectSample: (sampleId: string) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onExportCsv: () => void;
  onExportIs2: () => void;
  queueItems: WorkspaceItem[];
  activeItemId: string;
  onSelectQueueItem: (id: string) => void;
  onOpenBatch: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

type DragState =
  | { kind: 'none' }
  | { kind: 'draw-box'; startX: number; startY: number; curX: number; curY: number }
  | { kind: 'draw-line'; startX: number; startY: number; curX: number; curY: number }
  | { kind: 'move-spot'; id: string }
  | { kind: 'move-box'; id: string; lastX: number; lastY: number }
  | { kind: 'brush' };

export const ThermalViewport: React.FC<ThermalViewportProps> = ({
  doc,
  tempsC,
  stats,
  paletteId,
  spanMinC,
  spanMaxC,
  unit,
  onChangeUnit,
  tool,
  fusionMode,
  onChangeFusionMode,
  fusionAlpha,
  digitalEnhance,
  alarms,
  brush,
  spots,
  boxes,
  lines,
  selectedMarkerId,
  onSelectMarker,
  onAddSpot,
  onMoveSpot,
  onAddBox,
  onMoveBox,
  onAddLine,
  onBeginBrushStroke,
  onApplyBrushAt,
  onApplyDefaultBox,
  onClearMarkers,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectSample,
  onUploadFiles,
  onExportCsv,
  onExportIs2,
  queueItems,
  activeItemId,
  onSelectQueueItem,
  onOpenBatch,
  isDark,
  onToggleTheme,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const digitalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [showHotCold, setShowHotCold] = useState<boolean>(false);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [splitPct, setSplitPct] = useState<number>(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [dragState, setDragState] = useState<DragState>({ kind: 'none' });

  const enhancedDigital = useMemo(
    () => getEnhancedDigitalRgba(doc.visibleRgba, digitalEnhance),
    [doc.visibleRgba, digitalEnhance]
  );

  // Render thermal pixels + IR-Fusion + alarms onto HTML5 canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== doc.width || canvas.height !== doc.height) {
      canvas.width = doc.width;
      canvas.height = doc.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(doc.width, doc.height);
    const out = imgData.data;
    const lut = PALETTES[paletteId].lut;
    const denom = Math.max(0.001, spanMaxC - spanMinC);
    const vis = enhancedDigital.rgba;

    // PiP rectangle bounds (central 66% box)
    const pipX0 = Math.round(doc.width * 0.17);
    const pipX1 = Math.round(doc.width * 0.83);
    const pipY0 = Math.round(doc.height * 0.17);
    const pipY1 = Math.round(doc.height * 0.83);

    const splitX = Math.round((splitPct / 100) * doc.width);

    for (let y = 0; y < doc.height; y++) {
      const rowOffset = y * doc.width;
      for (let x = 0; x < doc.width; x++) {
        const i = rowOffset + x;
        const t = tempsC[i];
        const norm = Math.max(0, Math.min(1, (t - spanMinC) / denom));
        const lutIdx = Math.round(norm * 255) * 3;
        let irR = lut[lutIdx];
        let irG = lut[lutIdx + 1];
        let irB = lut[lutIdx + 2];

        // Apply thermal alarms & isotherm highlights to IR layer
        if (alarms.highEnabled && t >= alarms.highThresholdC) {
          irR = 239;
          irG = 38;
          irB = 56;
        } else if (alarms.lowEnabled && t <= alarms.lowThresholdC) {
          irR = 14;
          irG = 185;
          irB = 245;
        } else if (
          alarms.isothermEnabled &&
          Math.abs(t - alarms.isothermCenterC) <= alarms.isothermBandwidthC / 2
        ) {
          irR = 34;
          irG = 211;
          irB = 110;
        }

        let r = irR;
        let g = irG;
        let b = irB;

        if (vis && fusionMode !== 'compare') {
          const v4 = i * 4;
          const vr = vis[v4];
          const vg = vis[v4 + 1];
          const vb = vis[v4 + 2];

          if (fusionMode === 'visible') {
            r = vr;
            g = vg;
            b = vb;
          } else if (fusionMode === 'split') {
            if (x > splitX) {
              r = vr;
              g = vg;
              b = vb;
            } else if (Math.abs(x - splitX) <= 1) {
              r = 245;
              g = 158;
              b = 11;
            }
          } else if (fusionMode === 'fusion') {
            const a = fusionAlpha;
            r = Math.round(vr * (1 - a) + irR * a);
            g = Math.round(vg * (1 - a) + irG * a);
            b = Math.round(vb * (1 - a) + irB * a);
          } else if (fusionMode === 'pip') {
            const inPip = x >= pipX0 && x <= pipX1 && y >= pipY0 && y <= pipY1;
            if (!inPip) {
              r = vr;
              g = vg;
              b = vb;
            } else if (x === pipX0 || x === pipX1 || y === pipY0 || y === pipY1) {
              r = 245;
              g = 158;
              b = 11;
            }
          }
        }

        const p4 = i * 4;
        out[p4] = r;
        out[p4 + 1] = g;
        out[p4 + 2] = b;
        out[p4 + 3] = 255;
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }, [doc, tempsC, paletteId, spanMinC, spanMaxC, fusionMode, fusionAlpha, alarms, splitPct, enhancedDigital.rgba]);

  // Render synchronized Digital Visible canvas for Side-by-Side Compare mode
  useEffect(() => {
    if (fusionMode !== 'compare') return;
    const dCanvas = digitalCanvasRef.current;
    if (!dCanvas) return;
    if (dCanvas.width !== doc.width || dCanvas.height !== doc.height) {
      dCanvas.width = doc.width;
      dCanvas.height = doc.height;
    }
    const ctx = dCanvas.getContext('2d');
    if (!ctx) return;

    if (enhancedDigital.rgba) {
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(enhancedDigital.rgba), doc.width, doc.height),
        0,
        0
      );
    } else {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, doc.width, doc.height);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 13px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No digital visible image in this file', doc.width / 2, doc.height / 2);
      ctx.textAlign = 'left';
    }
  }, [fusionMode, doc, enhancedDigital.rgba]);

  const boxStatsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeBoxStats>>();
    for (const box of boxes) {
      map.set(box.id, computeBoxStats(tempsC, doc.width, doc.height, box));
    }
    return map;
  }, [boxes, tempsC, doc.width, doc.height]);

  const getImageCoords = (e: React.PointerEvent<SVGSVGElement>): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = ((e.clientX - rect.left) / rect.width) * doc.width;
    const ry = ((e.clientY - rect.top) / rect.height) * doc.height;
    return {
      x: Math.max(0, Math.min(doc.width - 1, rx)),
      y: Math.max(0, Math.min(doc.height - 1, ry)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getImageCoords(e);

    if (tool === 'spot') {
      onAddSpot(Math.round(pt.x), Math.round(pt.y));
      return;
    }
    if (tool === 'box') {
      setDragState({
        kind: 'draw-box',
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
      });
      return;
    }
    if (tool === 'line') {
      setDragState({
        kind: 'draw-line',
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
      });
      return;
    }
    if (tool === 'brush') {
      onBeginBrushStroke();
      onApplyBrushAt(pt.x, pt.y);
      setDragState({ kind: 'brush' });
      return;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = getImageCoords(e);
    setHoverPos(pt);

    if (dragState.kind === 'draw-box') {
      setDragState({ ...dragState, curX: pt.x, curY: pt.y });
    } else if (dragState.kind === 'draw-line') {
      setDragState({ ...dragState, curX: pt.x, curY: pt.y });
    } else if (dragState.kind === 'move-spot') {
      onMoveSpot(dragState.id, Math.round(pt.x), Math.round(pt.y));
    } else if (dragState.kind === 'move-box') {
      onMoveBox(dragState.id, pt.x - dragState.lastX, pt.y - dragState.lastY);
      setDragState({ ...dragState, lastX: pt.x, lastY: pt.y });
    } else if (dragState.kind === 'brush') {
      onApplyBrushAt(pt.x, pt.y);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragState.kind === 'draw-box') {
      const w = Math.abs(dragState.curX - dragState.startX);
      const h = Math.abs(dragState.curY - dragState.startY);
      if (w >= 8 && h >= 8) {
        onAddBox({
          x1: Math.round(Math.min(dragState.startX, dragState.curX)),
          y1: Math.round(Math.min(dragState.startY, dragState.curY)),
          x2: Math.round(Math.max(dragState.startX, dragState.curX)),
          y2: Math.round(Math.max(dragState.startY, dragState.curY)),
          showHotColdPins: true,
        });
      }
    } else if (dragState.kind === 'draw-line') {
      const len = Math.hypot(dragState.curX - dragState.startX, dragState.curY - dragState.startY);
      if (len >= 10) {
        onAddLine({
          x1: Math.round(dragState.startX),
          y1: Math.round(dragState.startY),
          x2: Math.round(dragState.curX),
          y2: Math.round(dragState.curY),
        });
      }
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragState({ kind: 'none' });
  };

  const hoverTempC = hoverPos
    ? samplePixelTemp(tempsC, doc.width, doc.height, hoverPos.x, hoverPos.y)
    : null;

  const midSpanC = (spanMinC + spanMaxC) / 2;

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-slate-100 dark:bg-[#07090E]">
      {/* Workspace Action Ribbon */}
      <div className="px-4 py-2 bg-white dark:bg-[#0B0E17] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          {queueItems.length > 1 ? (
            <select
              aria-label="Switch active file in batch queue"
              value={activeItemId}
              onChange={(e) => onSelectQueueItem(e.target.value)}
              className="max-w-[200px] px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#111827] border border-amber-500/50 rounded text-slate-900 dark:text-slate-100"
            >
              {queueItems.map((item, idx) => (
                <option key={item.id} value={item.id}>
                  [{idx + 1}/{queueItems.length}] {item.fileName}
                </option>
              ))}
            </select>
          ) : (
            <select
              aria-label="Load calibrated thermal sample"
              value={
                SAMPLE_GENERATORS.some((s) => s.id === doc.id) ? doc.id : ''
              }
              onChange={(e) => {
                if (e.target.value) onSelectSample(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
            >
              {!SAMPLE_GENERATORS.some((s) => s.id === doc.id) && (
                <option value="">{doc.name}</option>
              )}
              {SAMPLE_GENERATORS.map((s) => (
                <option key={s.id} value={s.id}>
                  Sample: {s.label}
                </option>
              ))}
            </select>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".is2,.zip,image/png,image/jpeg,image/webp,.csv"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onUploadFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import one or multiple .is2 files, .zip archives, thermal images, or CSVs"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Batch Import</span>
          </button>

          <button
            type="button"
            onClick={onOpenBatch}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Batch ({queueItems.length})</span>
          </button>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5" />

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo thermal edit"
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo thermal edit"
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Unit Switcher */}
          <div className="flex items-center p-0.5 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded">
            {(['C', 'F', 'K'] as ThermalUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => onChangeUnit(u)}
                className={`px-2 py-1 text-[11px] font-mono font-semibold rounded transition-colors cursor-pointer ${
                  unit === u
                    ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {u === 'K' ? 'K' : `°${u}`}
              </button>
            ))}
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded px-1 py-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              title="Zoom Out"
              className="p-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Reset Zoom to 100%"
              className="px-1.5 text-[11px] font-mono text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              title="Zoom In"
              className="p-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={!doc.visibleRgba}
            onClick={() =>
              onChangeFusionMode(
                fusionMode === 'compare'
                  ? 'split'
                  : fusionMode === 'split'
                  ? 'thermal'
                  : 'compare'
              )
            }
            title="Compare Thermal IR & Digital Visible (Side-by-Side / Split Wipe)"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              fusionMode === 'compare' || fusionMode === 'split'
                ? 'bg-sky-500/10 border-sky-500/40 text-sky-700 dark:text-sky-300'
                : 'bg-slate-50 dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>
              {fusionMode === 'compare'
                ? 'Side-by-Side'
                : fusionMode === 'split'
                ? 'Split Wipe'
                : 'Compare IR/Digital'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowHotCold((v) => !v)}
            title="Toggle Frame Max/Min Extremes"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showHotCold
                ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
                : 'bg-slate-50 dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Extremes</span>
          </button>

          <button
            type="button"
            onClick={onApplyDefaultBox}
            title="Add default full-frame Box ROI"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Auto Box</span>
          </button>

          <button
            type="button"
            onClick={onClearMarkers}
            title="Clear all measurement markers"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            onClick={onExportIs2}
            title="Save active thermal image as Fluke .is2 file"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save .is2</span>
          </button>

          <button
            type="button"
            onClick={onExportCsv}
            title="Download calibrated radiometric CSV grid"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Document Metadata Bar (Zero-pill clean inline typography) */}
      <div className="px-4 py-2 bg-slate-50 dark:bg-[#090C14] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-semibold text-slate-900 dark:text-slate-200 truncate">
            {doc.name}
          </span>
          <span aria-hidden="true">·</span>
          <span>{doc.cameraModel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{doc.width}×{doc.height}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{doc.capturedAt}</span>
        </div>

        <div className="flex items-center gap-4 font-mono shrink-0">
          <span>
            Min <strong className="text-sky-600 dark:text-sky-400">{formatTemp(stats.minC, unit)}</strong>
          </span>
          <span>
            Avg <strong className="text-slate-900 dark:text-slate-100">{formatTemp(stats.avgC, unit)}</strong>
          </span>
          <span>
            Max <strong className="text-amber-600 dark:text-amber-400">{formatTemp(stats.maxC, unit)}</strong>
          </span>
        </div>
      </div>

      {/* Main Canvas Stage + Vertical Colorbar */}
      <div
        className={`flex-1 relative overflow-auto p-4 md:p-6 flex items-center justify-center min-h-[360px] transition-colors ${
          isDraggingFile ? 'bg-amber-500/10' : ''
        }`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setIsDraggingFile(true);
          }
        }}
        onDragLeave={() => setIsDraggingFile(false)}
        onDrop={(e) => {
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            e.preventDefault();
            setIsDraggingFile(false);
            onUploadFiles(e.dataTransfer.files);
          }
        }}
      >
        {isDraggingFile && (
          <div className="pointer-events-none absolute inset-4 z-30 border-2 border-dashed border-amber-500 rounded-md bg-slate-950/60 flex items-center justify-center text-xs font-semibold text-amber-300">
            Drop .is2 files, .zip archives, thermal images, or CSVs to batch import
          </div>
        )}
        <div className="flex items-stretch gap-4 max-w-full">
          {/* Interactive Thermal Image Container */}
          <div
            className="relative bg-black border border-slate-300 dark:border-slate-700 shadow-sm overflow-hidden select-none"
            style={{
              width: `${Math.round((fusionMode === 'compare' ? 490 : 640) * zoom)}px`,
              maxWidth: '100%',
              aspectRatio: `${doc.width} / ${doc.height}`,
            }}
          >
            {fusionMode === 'compare' && (
              <div className="pointer-events-none absolute top-2 left-2 z-10 px-2 py-0.5 bg-slate-950/80 border border-slate-700 rounded text-[10px] font-semibold tracking-wide text-amber-400">
                THERMAL (IR)
              </div>
            )}
            {fusionMode === 'split' && (
              <>
                <div className="pointer-events-none absolute top-2 left-2 z-10 px-2 py-0.5 bg-slate-950/80 border border-slate-700 rounded text-[10px] font-semibold text-amber-400">
                  THERMAL (IR)
                </div>
                <div className="pointer-events-none absolute top-2 right-2 z-10 px-2 py-0.5 bg-slate-950/80 border border-slate-700 rounded text-[10px] font-semibold text-sky-400">
                  {enhancedDigital.didAutoEnhance ? 'DIGITAL (AUTO-ENHANCED)' : 'DIGITAL (VISIBLE)'}
                </div>
                {/* Draggable Split Wipe Handle */}
                <div
                  role="slider"
                  aria-label="Thermal vs Digital split wipe position"
                  aria-valuemin={5}
                  aria-valuemax={95}
                  aria-valuenow={Math.round(splitPct)}
                  tabIndex={0}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setIsDraggingSplit(true);
                  }}
                  onPointerMove={(e) => {
                    if (!isDraggingSplit) return;
                    const parent = e.currentTarget.parentElement;
                    if (!parent) return;
                    const rect = parent.getBoundingClientRect();
                    const pct = ((e.clientX - rect.left) / rect.width) * 100;
                    setSplitPct(Math.max(5, Math.min(95, pct)));
                  }}
                  onPointerUp={(e) => {
                    setIsDraggingSplit(false);
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                  style={{ left: `${splitPct}%` }}
                  className="absolute top-0 bottom-0 -translate-x-1/2 w-5 z-20 cursor-ew-resize flex items-center justify-center"
                >
                  <div className="w-5 h-7 rounded bg-amber-500 text-slate-950 shadow-md flex items-center justify-center text-[10px] font-bold">
                    ⇄
                  </div>
                </div>
              </>
            )}

            <canvas
              ref={canvasRef}
              className="w-full h-full block"
              style={{ imageRendering: zoom > 1.5 ? 'pixelated' : 'auto' }}
            />

            {/* Crisp Interactive Vector Annotation Layer */}
            <svg
              viewBox={`0 0 ${doc.width} ${doc.height}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={() => setHoverPos(null)}
              className={`absolute inset-0 w-full h-full touch-none ${
                tool === 'brush' ? 'cursor-none' : 'cursor-crosshair'
              }`}
            >
              {/* Frame Global Hot / Cold Indicators */}
              {showHotCold && (
                <g className="pointer-events-none">
                  {/* Max Hotspot */}
                  <g transform={`translate(${stats.maxPoint.x}, ${stats.maxPoint.y})`}>
                    <polygon points="0,-7 6,4 -6,4" fill="#EF4444" stroke="#FFFFFF" strokeWidth="1.2" />
                    <text
                      x={8}
                      y={3}
                      fontSize={10}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={600}
                      fill="#FFFFFF"
                      stroke="#000000"
                      strokeWidth={2.5}
                      paintOrder="stroke"
                    >
                      MAX {formatTemp(stats.maxC, unit)}
                    </text>
                  </g>
                  {/* Min Coldspot */}
                  <g transform={`translate(${stats.minPoint.x}, ${stats.minPoint.y})`}>
                    <polygon points="0,7 6,-4 -6,-4" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="1.2" />
                    <text
                      x={8}
                      y={3}
                      fontSize={10}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={600}
                      fill="#FFFFFF"
                      stroke="#000000"
                      strokeWidth={2.5}
                      paintOrder="stroke"
                    >
                      MIN {formatTemp(stats.minC, unit)}
                    </text>
                  </g>
                </g>
              )}

              {/* Box ROIs */}
              {boxes.map((box) => {
                const bx = Math.min(box.x1, box.x2);
                const by = Math.min(box.y1, box.y2);
                const bw = Math.abs(box.x2 - box.x1);
                const bh = Math.abs(box.y2 - box.y1);
                const bStats = boxStatsMap.get(box.id);
                const isSel = selectedMarkerId === box.id;

                return (
                  <g key={box.id}>
                    <rect
                      x={bx}
                      y={by}
                      width={bw}
                      height={bh}
                      fill={isSel ? 'rgba(245, 158, 11, 0.12)' : 'rgba(245, 158, 11, 0.04)'}
                      stroke={isSel ? '#FBBF24' : '#F59E0B'}
                      strokeWidth={isSel ? 2 : 1.5}
                      strokeDasharray={isSel ? undefined : '4 2'}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        if (tool !== 'probe' && tool !== 'box') return;
                        e.stopPropagation();
                        onSelectMarker(box.id);
                        const pt = getImageCoords(
                          e as unknown as React.PointerEvent<SVGSVGElement>
                        );
                        setDragState({
                          kind: 'move-box',
                          id: box.id,
                          lastX: pt.x,
                          lastY: pt.y,
                        });
                      }}
                    />
                    <rect
                      x={bx}
                      y={Math.max(0, by - 16)}
                      width={132}
                      height={15}
                      rx={2}
                      fill="rgba(7, 9, 14, 0.85)"
                    />
                    <text
                      x={bx + 4}
                      y={Math.max(11, by - 5)}
                      fontSize={9.5}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={600}
                      fill="#FCD34D"
                      className="pointer-events-none"
                    >
                      {box.label} Max {bStats ? formatTemp(bStats.maxC, unit) : '—'}
                    </text>

                    {box.showHotColdPins && bStats && (
                      <circle
                        cx={bStats.maxPoint.x}
                        cy={bStats.maxPoint.y}
                        r={3.5}
                        fill="#EF4444"
                        stroke="#FFFFFF"
                        strokeWidth={1}
                        className="pointer-events-none"
                      />
                    )}
                  </g>
                );
              })}

              {/* Line Profiles */}
              {lines.map((line) => {
                const isSel = selectedMarkerId === line.id;
                return (
                  <g
                    key={line.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectMarker(line.id);
                    }}
                  >
                    <line
                      x1={line.x1}
                      y1={line.y1}
                      x2={line.x2}
                      y2={line.y2}
                      stroke="#38BDF8"
                      strokeWidth={isSel ? 2.5 : 1.8}
                    />
                    <circle cx={line.x1} cy={line.y1} r={3.5} fill="#38BDF8" stroke="#07090E" strokeWidth={1} />
                    <circle cx={line.x2} cy={line.y2} r={3.5} fill="#38BDF8" stroke="#07090E" strokeWidth={1} />
                    <text
                      x={line.x1 + 6}
                      y={Math.max(12, line.y1 - 6)}
                      fontSize={10}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={600}
                      fill="#38BDF8"
                      stroke="#000000"
                      strokeWidth={2.5}
                      paintOrder="stroke"
                    >
                      {line.label}
                    </text>
                  </g>
                );
              })}

              {/* Spot Markers */}
              {spots.map((spot) => {
                const temp = samplePixelTemp(tempsC, doc.width, doc.height, spot.x, spot.y);
                const isSel = selectedMarkerId === spot.id;
                return (
                  <g
                    key={spot.id}
                    transform={`translate(${spot.x}, ${spot.y})`}
                    className="cursor-grab active:cursor-grabbing"
                    onPointerDown={(e) => {
                      if (tool === 'brush') return;
                      e.stopPropagation();
                      onSelectMarker(spot.id);
                      setDragState({ kind: 'move-spot', id: spot.id });
                    }}
                  >
                    <circle
                      cx={0}
                      cy={0}
                      r={7}
                      fill="rgba(7,9,14,0.35)"
                      stroke={isSel ? '#F59E0B' : '#FFFFFF'}
                      strokeWidth={isSel ? 2 : 1.5}
                    />
                    <line x1={-10} y1={0} x2={-4} y2={0} stroke="#FFFFFF" strokeWidth={1.2} />
                    <line x1={4} y1={0} x2={10} y2={0} stroke="#FFFFFF" strokeWidth={1.2} />
                    <line x1={0} y1={-10} x2={0} y2={-4} stroke="#FFFFFF" strokeWidth={1.2} />
                    <line x1={0} y1={4} x2={0} y2={10} stroke="#FFFFFF" strokeWidth={1.2} />
                    <rect
                      x={10}
                      y={-9}
                      width={78}
                      height={16}
                      rx={2}
                      fill="rgba(7, 9, 14, 0.85)"
                      stroke={isSel ? '#F59E0B' : 'rgba(255,255,255,0.2)'}
                      strokeWidth={0.8}
                    />
                    <text
                      x={14}
                      y={2.5}
                      fontSize={9.5}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={600}
                      fill="#F8FAFC"
                    >
                      {spot.label} {formatTemp(temp, unit)}
                    </text>
                  </g>
                );
              })}

              {/* Rubberband Box Draft */}
              {dragState.kind === 'draw-box' && (
                <rect
                  x={Math.min(dragState.startX, dragState.curX)}
                  y={Math.min(dragState.startY, dragState.curY)}
                  width={Math.abs(dragState.curX - dragState.startX)}
                  height={Math.abs(dragState.curY - dragState.startY)}
                  fill="rgba(245, 158, 11, 0.14)"
                  stroke="#F59E0B"
                  strokeWidth={1.5}
                  strokeDasharray="4 2"
                />
              )}

              {/* Rubberband Line Draft */}
              {dragState.kind === 'draw-line' && (
                <line
                  x1={dragState.startX}
                  y1={dragState.startY}
                  x2={dragState.curX}
                  y2={dragState.curY}
                  stroke="#38BDF8"
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
              )}

              {/* Brush Preview Ring */}
              {tool === 'brush' && hoverPos && (
                <circle
                  cx={hoverPos.x}
                  cy={hoverPos.y}
                  r={brush.radius}
                  fill="rgba(245, 158, 11, 0.12)"
                  stroke="#F59E0B"
                  strokeWidth={1.5}
                  className="pointer-events-none"
                />
              )}
            </svg>

            {/* Live Crosshair Corner Readout HUD */}
            {hoverPos && hoverTempC !== null && (
              <div className="pointer-events-none absolute bottom-2.5 left-2.5 px-2.5 py-1.5 bg-slate-950/85 border border-slate-700/80 rounded text-xs font-mono text-slate-100 flex items-center gap-3">
                <span className="text-slate-400">
                  ({Math.round(hoverPos.x)}, {Math.round(hoverPos.y)})
                </span>
                <span className="font-semibold text-amber-400">
                  {formatTemp(hoverTempC, unit, 2)}
                </span>
              </div>
            )}
          </div>

          {/* Synchronized Side-by-Side Digital Visible Pane */}
          {fusionMode === 'compare' && (
            <div
              className="relative bg-black border border-slate-300 dark:border-slate-700 shadow-sm overflow-hidden select-none"
              style={{
                width: `${Math.round(490 * zoom)}px`,
                maxWidth: '100%',
                aspectRatio: `${doc.width} / ${doc.height}`,
              }}
            >
              <div className="pointer-events-none absolute top-2 left-2 z-10 px-2 py-0.5 bg-slate-950/80 border border-slate-700 rounded text-[10px] font-semibold tracking-wide text-sky-400">
                {enhancedDigital.didAutoEnhance ? 'DIGITAL (VISIBLE · AUTO-ENHANCED)' : 'DIGITAL (VISIBLE)'}
              </div>
              <canvas ref={digitalCanvasRef} className="w-full h-full block" />
              <svg
                viewBox={`0 0 ${doc.width} ${doc.height}`}
                onPointerMove={(e) => setHoverPos(getImageCoords(e))}
                onPointerLeave={() => setHoverPos(null)}
                className="absolute inset-0 w-full h-full cursor-crosshair"
              >
                {hoverPos && (
                  <g className="pointer-events-none" transform={`translate(${hoverPos.x}, ${hoverPos.y})`}>
                    <line x1={-12} y1={0} x2={12} y2={0} stroke="#38BDF8" strokeWidth={1.2} />
                    <line x1={0} y1={-12} x2={0} y2={12} stroke="#38BDF8" strokeWidth={1.2} />
                    <circle cx={0} cy={0} r={4} fill="none" stroke="#38BDF8" strokeWidth={1.2} />
                  </g>
                )}
              </svg>
            </div>
          )}

          {/* Calibrated Vertical Temperature Colorbar */}
          <div className="hidden sm:flex flex-col justify-between items-center w-16 py-0.5 select-none">
            <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
              {formatTemp(spanMaxC, unit)}
            </span>
            <div className="relative flex-1 my-2 w-5 rounded-sm border border-slate-300 dark:border-slate-700 overflow-hidden">
              <div
                className="w-full h-full"
                style={{ background: getVerticalCssGradient(paletteId) }}
              />
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1">
              {formatTemp(midSpanC, unit)}
            </span>
            <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
              {formatTemp(spanMinC, unit)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
