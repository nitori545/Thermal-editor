import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmConfig,
  AnalysisTab,
  BoxROI,
  BrushConfig,
  FusionMode,
  LineProfile,
  PaletteId,
  RadiometricParams,
  SpotMarker,
  ThermalDocument,
  ThermalUnit,
  ToolMode,
  WorkspaceItem,
} from './types/thermal';
import {
  applyThermalBrush,
  computeCalibratedMatrix,
  computeFrameStats,
  createCenterBoxROI,
  createDefaultBoxROI,
  DEFAULT_RADIOMETRIC_PARAMS,
  estimateTransmission,
  flipMatrix,
  rotateMatrix90,
  sharpenMatrix,
  smoothMatrix,
} from './utils/radiometry';
import {
  DEFAULT_DIGITAL_ENHANCE,
  getEnhancedDigitalRgba,
} from './utils/digitalEnhance';
import { createSampleById, SAMPLE_GENERATORS, SamplePreset } from './utils/samples';
import {
  exportCompositePng,
  exportThermalMatrixCsv,
  loadCsvAsThermalDocument,
  loadImageAsThermalDocument,
} from './utils/io';
import {
  buildIs2Blob,
  exportBatchIs2Zip,
  exportBatchPngZip,
  exportBatchSummaryCsv,
  extractThermalFilesFromZip,
  parseIs2File,
  triggerDownload,
} from './utils/is2';
import {
  exportFullBatchBundleZip,
  exportInspectionDoc,
  ReportTemplate,
} from './utils/docReport';
import { TopBar } from './components/TopBar';
import { ToolRail } from './components/ToolRail';
import { ThermalViewport } from './components/ThermalViewport';
import { BottomAnalysisTray } from './components/BottomAnalysisTray';
import { ReportModal } from './components/ReportModal';
import { BatchApplyOptions, BatchEditView } from './components/BatchEditView';

interface HistorySnapshot {
  itemId: string;
  width: number;
  height: number;
  baseTempsC: Float32Array;
  visibleRgba: Uint8ClampedArray | null;
  spots: SpotMarker[];
  boxes: BoxROI[];
  lines: LineProfile[];
}

const PREFS_KEY = 'fluke_thermal_studio_prefs_v1';

function loadSavedPrefs(): {
  unit?: ThermalUnit;
  paletteId?: PaletteId;
  isDark?: boolean;
} {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function createWorkspaceItemFromPreset(
  preset: SamplePreset,
  paletteId: PaletteId
): WorkspaceItem {
  return {
    id: preset.doc.id,
    fileName: `${preset.doc.id.replace('sample-', '')}.is2`,
    sourceFormat: 'is2',
    doc: preset.doc,
    params: {
      ...DEFAULT_RADIOMETRIC_PARAMS,
      emissivity: preset.doc.referenceEmissivity,
    },
    paletteId,
    autoScale: true,
    spanMinC: 20,
    spanMaxC: 90,
    fusionMode: 'thermal',
    fusionAlpha: 0.78,
    digitalEnhance: { ...DEFAULT_DIGITAL_ENHANCE },
    alarms: {
      highEnabled: false,
      highThresholdC: 70,
      lowEnabled: false,
      lowThresholdC: 15,
      isothermEnabled: false,
      isothermCenterC: 55,
      isothermBandwidthC: 6,
    },
    spots: preset.spots,
    boxes: preset.boxes,
    lines: preset.lines,
  };
}

export default function App() {
  const savedPrefs = useMemo(() => loadSavedPrefs(), []);
  const defaultPalette: PaletteId = savedPrefs.paletteId ?? 'ironbow';

  const initialItem = useMemo(
    () => createWorkspaceItemFromPreset(createSampleById('sample-switchgear'), defaultPalette),
    [defaultPalette]
  );

  const [isDark, setIsDark] = useState<boolean>(savedPrefs.isDark ?? true);
  const [unit, setUnit] = useState<ThermalUnit>(savedPrefs.unit ?? 'C');

  const [queueItems, setQueueItems] = useState<WorkspaceItem[]>([initialItem]);
  const [activeItemId, setActiveItemId] = useState<string>(initialItem.id);

  const [tool, setTool] = useState<ToolMode>('box');
  const [activeTab, setActiveTab] = useState<AnalysisTab>('histogram');
  const [isBatchOpen, setIsBatchOpen] = useState<boolean>(false);
  const [isReportOpen, setIsReportOpen] = useState<boolean>(false);
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);

  const [brush, setBrush] = useState<BrushConfig>({
    radius: 16,
    mode: 'offset',
    deltaC: 4,
    targetC: 65,
  });

  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const [importProgress, setImportProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [reportTemplate, setReportTemplate] = useState<ReportTemplate | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const activeItem = useMemo(
    () => queueItems.find((i) => i.id === activeItemId) || queueItems[0],
    [queueItems, activeItemId]
  );

  const {
    doc,
    params,
    paletteId,
    autoScale,
    spanMinC: manualSpanMinC,
    spanMaxC: manualSpanMaxC,
    fusionMode,
    fusionAlpha,
    digitalEnhance,
    alarms,
    spots,
    boxes,
    lines,
  } = activeItem;

  // Sync dark class on <html> and persist prefs
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ unit, paletteId, isDark })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [isDark, unit, paletteId]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3400);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const updateActiveItem = useCallback(
    (updater: (prev: WorkspaceItem) => WorkspaceItem) => {
      setQueueItems((prev) =>
        prev.map((item) => (item.id === activeItem.id ? updater(item) : item))
      );
    },
    [activeItem.id]
  );

  // Calibrated temperature field derived from base radiometric temperatures & parameters
  const calibratedTempsC = useMemo(
    () => computeCalibratedMatrix(doc.baseTempsC, doc.referenceEmissivity, params),
    [doc.baseTempsC, doc.referenceEmissivity, params]
  );

  const stats = useMemo(
    () => computeFrameStats(calibratedTempsC, doc.width, doc.height),
    [calibratedTempsC, doc.width, doc.height]
  );

  const spanMinC = autoScale ? stats.minC : manualSpanMinC;
  const spanMaxC = autoScale ? stats.maxC : manualSpanMaxC;

  const enhancedDigitalInfo = useMemo(
    () => getEnhancedDigitalRgba(doc.visibleRgba, digitalEnhance),
    [doc.visibleRgba, digitalEnhance]
  );

  const activeItemRef = useRef(activeItem);
  activeItemRef.current = activeItem;

  const pushSnapshot = useCallback(() => {
    const cur = activeItemRef.current;
    const snap: HistorySnapshot = {
      itemId: cur.id,
      width: cur.doc.width,
      height: cur.doc.height,
      baseTempsC: cur.doc.baseTempsC.slice(),
      visibleRgba: cur.doc.visibleRgba ? cur.doc.visibleRgba.slice() : null,
      spots: cur.spots.map((s) => ({ ...s })),
      boxes: cur.boxes.map((b) => ({ ...b })),
      lines: cur.lines.map((l) => ({ ...l })),
    };
    setUndoStack((prev) => [...prev.slice(-19), snap]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      const idx = [...prev].reverse().findIndex((s) => s.itemId === activeItemRef.current.id);
      if (idx === -1) return prev;
      const targetIdx = prev.length - 1 - idx;
      const snap = prev[targetIdx];
      const cur = activeItemRef.current;
      const redoSnap: HistorySnapshot = {
        itemId: cur.id,
        width: cur.doc.width,
        height: cur.doc.height,
        baseTempsC: cur.doc.baseTempsC.slice(),
        visibleRgba: cur.doc.visibleRgba ? cur.doc.visibleRgba.slice() : null,
        spots: cur.spots.map((s) => ({ ...s })),
        boxes: cur.boxes.map((b) => ({ ...b })),
        lines: cur.lines.map((l) => ({ ...l })),
      };
      setRedoStack((r) => [...r, redoSnap]);
      setQueueItems((items) =>
        items.map((item) =>
          item.id === snap.itemId
            ? {
                ...item,
                doc: {
                  ...item.doc,
                  width: snap.width,
                  height: snap.height,
                  baseTempsC: snap.baseTempsC,
                  visibleRgba: snap.visibleRgba,
                },
                spots: snap.spots,
                boxes: snap.boxes,
                lines: snap.lines,
              }
            : item
        )
      );
      return [...prev.slice(0, targetIdx), ...prev.slice(targetIdx + 1)];
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      const idx = [...prev].reverse().findIndex((s) => s.itemId === activeItemRef.current.id);
      if (idx === -1) return prev;
      const targetIdx = prev.length - 1 - idx;
      const snap = prev[targetIdx];
      const cur = activeItemRef.current;
      const undoSnap: HistorySnapshot = {
        itemId: cur.id,
        width: cur.doc.width,
        height: cur.doc.height,
        baseTempsC: cur.doc.baseTempsC.slice(),
        visibleRgba: cur.doc.visibleRgba ? cur.doc.visibleRgba.slice() : null,
        spots: cur.spots.map((s) => ({ ...s })),
        boxes: cur.boxes.map((b) => ({ ...b })),
        lines: cur.lines.map((l) => ({ ...l })),
      };
      setUndoStack((u) => [...u, undoSnap]);
      setQueueItems((items) =>
        items.map((item) =>
          item.id === snap.itemId
            ? {
                ...item,
                doc: {
                  ...item.doc,
                  width: snap.width,
                  height: snap.height,
                  baseTempsC: snap.baseTempsC,
                  visibleRgba: snap.visibleRgba,
                },
                spots: snap.spots,
                boxes: snap.boxes,
                lines: snap.lines,
              }
            : item
        )
      );
      return [...prev.slice(0, targetIdx), ...prev.slice(targetIdx + 1)];
    });
  }, []);

  // Keyboard shortcuts: Delete selected marker, Ctrl+Z / Ctrl+Shift+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedMarkerId) {
        e.preventDefault();
        updateActiveItem((item) => ({
          ...item,
          spots: item.spots.filter((s) => s.id !== selectedMarkerId),
          boxes: item.boxes.filter((b) => b.id !== selectedMarkerId),
          lines: item.lines.filter((l) => l.id !== selectedMarkerId),
        }));
        setSelectedMarkerId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMarkerId, handleUndo, handleRedo, updateActiveItem]);

  const handleSelectSample = (sampleId: string) => {
    const preset = createSampleById(sampleId);
    const nextItem = createWorkspaceItemFromPreset(preset, paletteId);
    setQueueItems([nextItem]);
    setActiveItemId(nextItem.id);
    setSelectedMarkerId(null);
    setUndoStack([]);
    setRedoStack([]);
    showToast(`Loaded ${preset.doc.name}`);
  };

  const handleLoadSampleBatch = () => {
    const allItems = SAMPLE_GENERATORS.map((g) =>
      createWorkspaceItemFromPreset(g.create(), paletteId)
    );
    setQueueItems(allItems);
    setActiveItemId(allItems[0].id);
    setSelectedMarkerId(null);
    setUndoStack([]);
    setRedoStack([]);
    showToast(`Loaded ${allItems.length} calibrated .is2 samples into batch queue`);
  };

  const handleUploadFiles = async (
    fileList: FileList | File[],
    options?: { replaceExisting?: boolean }
  ) => {
    const rawFiles = Array.from(fileList);
    if (rawFiles.length === 0) return;

    const expandedFiles: File[] = [];
    const errors: string[] = [];

    for (const file of rawFiles) {
      if (file.name.toLowerCase().endsWith('.zip')) {
        try {
          const inner = await extractThermalFilesFromZip(file);
          if (inner.length === 0) {
            errors.push(`No .is2, image, or CSV files found inside ${file.name}`);
          } else {
            expandedFiles.push(...inner);
          }
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Failed to unpack ${file.name}`
          );
        }
      } else if (
        /\.(is2|csv|png|jpe?g|webp)$/i.test(file.name)
      ) {
        expandedFiles.push(file);
      }
    }

    if (expandedFiles.length === 0) {
      if (errors.length > 0) showToast(errors[0]);
      else showToast('No supported .is2, .zip, CSV, or image files selected');
      return;
    }

    const imported: WorkspaceItem[] = [];

    try {
      for (let idx = 0; idx < expandedFiles.length; idx++) {
        const file = expandedFiles[idx];
        const lower = file.name.toLowerCase();
        setImportProgress({
          current: idx + 1,
          total: expandedFiles.length,
          fileName: file.name,
        });

        try {
          if (lower.endsWith('.is2')) {
            const parsed = await parseIs2File(file);
            const itemId = `is2-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
            imported.push({
              id: itemId,
              fileName: file.name,
              sourceFormat: 'is2',
              doc: parsed.doc,
              params: parsed.params,
              paletteId: parsed.paletteId ?? paletteId,
              autoScale: parsed.autoScale ?? true,
              spanMinC: parsed.spanMinC ?? 20,
              spanMaxC: parsed.spanMaxC ?? 90,
              fusionMode: parsed.fusionMode ?? 'thermal',
              fusionAlpha: parsed.fusionAlpha ?? 0.78,
              digitalEnhance: parsed.digitalEnhance
                ? { ...parsed.digitalEnhance }
                : { ...DEFAULT_DIGITAL_ENHANCE },
              alarms: parsed.alarms ?? {
                highEnabled: false,
                highThresholdC: 70,
                lowEnabled: false,
                lowThresholdC: 15,
                isothermEnabled: false,
                isothermCenterC: 55,
                isothermBandwidthC: 6,
              },
              spots: parsed.spots ?? [],
              boxes:
                parsed.boxes && parsed.boxes.length > 0
                  ? parsed.boxes
                  : [createDefaultBoxROI(parsed.doc.width, parsed.doc.height)],
              lines: parsed.lines ?? [],
            });
          } else if (lower.endsWith('.csv')) {
            const loadedDoc = await loadCsvAsThermalDocument(file);
            imported.push({
              id: `${loadedDoc.id}-${idx}`,
              fileName: file.name,
              sourceFormat: 'csv',
              doc: loadedDoc,
              params: { ...DEFAULT_RADIOMETRIC_PARAMS, emissivity: loadedDoc.referenceEmissivity },
              paletteId,
              autoScale: true,
              spanMinC: 20,
              spanMaxC: 90,
              fusionMode: 'thermal',
              fusionAlpha: 0.78,
              digitalEnhance: { ...DEFAULT_DIGITAL_ENHANCE },
              alarms: { ...alarms },
              spots: [],
              boxes: [createDefaultBoxROI(loadedDoc.width, loadedDoc.height)],
              lines: [],
            });
          } else {
            const loadedDoc = await loadImageAsThermalDocument(file, 18, 92);
            imported.push({
              id: `${loadedDoc.id}-${idx}`,
              fileName: file.name,
              sourceFormat: 'image',
              doc: loadedDoc,
              params: { ...DEFAULT_RADIOMETRIC_PARAMS, emissivity: loadedDoc.referenceEmissivity },
              paletteId,
              autoScale: true,
              spanMinC: 18,
              spanMaxC: 92,
              fusionMode: 'thermal',
              fusionAlpha: 0.78,
              digitalEnhance: { ...DEFAULT_DIGITAL_ENHANCE },
              alarms: { ...alarms },
              spots: [],
              boxes: [createDefaultBoxROI(loadedDoc.width, loadedDoc.height)],
              lines: [],
            });
          }
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Failed to load ${file.name}`
          );
        }
      }
    } finally {
      setImportProgress(null);
    }

    if (imported.length > 0) {
      setQueueItems((prev) => {
        if (options?.replaceExisting) return imported;
        // Replace initial single sample placeholder if user uploads fresh batch
        const isOnlyDefaultSample =
          prev.length === 1 && prev[0].doc.id === 'sample-switchgear';
        return isOnlyDefaultSample ? imported : [...prev, ...imported];
      });
      setActiveItemId(imported[0].id);
      setSelectedMarkerId(null);
      if (imported.length > 1) {
        setIsBatchOpen(true);
        showToast(`Batch imported ${imported.length} thermal file(s)`);
      } else {
        showToast(`Imported ${imported[0].fileName}`);
      }
    }
    if (errors.length > 0) {
      showToast(errors[0]);
    }
  };

  const handleChangeParams = (patch: Partial<RadiometricParams>) => {
    updateActiveItem((item) => {
      const next = { ...item.params, ...patch };
      next.transmission = estimateTransmission(next.distanceM, next.humidityPct);
      return { ...item, params: next };
    });
  };

  const handleAddSpot = (x: number, y: number) => {
    const nextIdx = spots.length + 1;
    const id = `s-${Date.now()}-${nextIdx}`;
    updateActiveItem((item) => ({
      ...item,
      spots: [...item.spots, { id, label: `S${nextIdx}`, x, y }],
    }));
    setSelectedMarkerId(id);
  };

  const handleMoveSpot = (id: string, x: number, y: number) => {
    updateActiveItem((item) => ({
      ...item,
      spots: item.spots.map((s) => (s.id === id ? { ...s, x, y } : s)),
    }));
  };

  const handleAddBox = (box: Omit<BoxROI, 'id' | 'label'>) => {
    const nextIdx = boxes.length + 1;
    const id = `b-${Date.now()}-${nextIdx}`;
    updateActiveItem((item) => ({
      ...item,
      boxes: [...item.boxes, { ...box, id, label: `B${nextIdx}` }],
    }));
    setSelectedMarkerId(id);
  };

  const handleMoveBox = (id: string, dx: number, dy: number) => {
    updateActiveItem((item) => ({
      ...item,
      boxes: item.boxes.map((b) => {
        if (b.id !== id) return b;
        const w = b.x2 - b.x1;
        const h = b.y2 - b.y1;
        const nx1 = Math.max(0, Math.min(item.doc.width - w - 1, b.x1 + dx));
        const ny1 = Math.max(0, Math.min(item.doc.height - h - 1, b.y1 + dy));
        return {
          ...b,
          x1: Math.round(nx1),
          y1: Math.round(ny1),
          x2: Math.round(nx1 + w),
          y2: Math.round(ny1 + h),
        };
      }),
    }));
  };

  const handleAddLine = (line: Omit<LineProfile, 'id' | 'label'>) => {
    const nextIdx = lines.length + 1;
    const id = `l-${Date.now()}-${nextIdx}`;
    updateActiveItem((item) => ({
      ...item,
      lines: [...item.lines, { ...line, id, label: `L${nextIdx}` }],
    }));
    setSelectedMarkerId(id);
    setActiveTab('profile');
  };

  const handleApplyBrushAt = (x: number, y: number) => {
    updateActiveItem((item) => {
      const nextTemps = item.doc.baseTempsC.slice();
      applyThermalBrush(
        nextTemps,
        item.doc.width,
        item.doc.height,
        x,
        y,
        brush.radius,
        brush.mode,
        brush.mode === 'offset' ? brush.deltaC : brush.targetC
      );
      return { ...item, doc: { ...item.doc, baseTempsC: nextTemps } };
    });
  };

  const applyTransformToItem = (
    item: WorkspaceItem,
    op: 'rot_cw' | 'rot_ccw' | 'flip_h' | 'flip_v' | 'smooth' | 'sharpen'
  ): WorkspaceItem => {
    const d = item.doc;
    if (op === 'rot_cw' || op === 'rot_ccw') {
      const cw = op === 'rot_cw';
      const res = rotateMatrix90(d.baseTempsC, d.visibleRgba, d.width, d.height, cw);
      const oldW = d.width;
      const oldH = d.height;
      const rotPt = (px: number, py: number) =>
        cw ? { x: oldH - 1 - py, y: px } : { x: py, y: oldW - 1 - px };
      return {
        ...item,
        doc: {
          ...d,
          width: res.width,
          height: res.height,
          baseTempsC: res.baseTempsC,
          visibleRgba: res.visibleRgba,
        },
        spots: item.spots.map((s) => ({ ...s, ...rotPt(s.x, s.y) })),
        boxes: item.boxes.map((b) => {
          const p1 = rotPt(b.x1, b.y1);
          const p2 = rotPt(b.x2, b.y2);
          return {
            ...b,
            x1: Math.min(p1.x, p2.x),
            y1: Math.min(p1.y, p2.y),
            x2: Math.max(p1.x, p2.x),
            y2: Math.max(p1.y, p2.y),
          };
        }),
        lines: item.lines.map((l) => {
          const p1 = rotPt(l.x1, l.y1);
          const p2 = rotPt(l.x2, l.y2);
          return { ...l, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
        }),
      };
    }

    if (op === 'flip_h' || op === 'flip_v') {
      const axis = op === 'flip_h' ? 'horizontal' : 'vertical';
      const res = flipMatrix(d.baseTempsC, d.visibleRgba, d.width, d.height, axis);
      const flipPt = (px: number, py: number) =>
        axis === 'horizontal'
          ? { x: d.width - 1 - px, y: py }
          : { x: px, y: d.height - 1 - py };
      return {
        ...item,
        doc: {
          ...d,
          baseTempsC: res.baseTempsC,
          visibleRgba: res.visibleRgba,
        },
        spots: item.spots.map((s) => ({ ...s, ...flipPt(s.x, s.y) })),
        boxes: item.boxes.map((b) => {
          const p1 = flipPt(b.x1, b.y1);
          const p2 = flipPt(b.x2, b.y2);
          return {
            ...b,
            x1: Math.min(p1.x, p2.x),
            y1: Math.min(p1.y, p2.y),
            x2: Math.max(p1.x, p2.x),
            y2: Math.max(p1.y, p2.y),
          };
        }),
        lines: item.lines.map((l) => {
          const p1 = flipPt(l.x1, l.y1);
          const p2 = flipPt(l.x2, l.y2);
          return { ...l, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
        }),
      };
    }

    if (op === 'smooth') {
      return {
        ...item,
        doc: {
          ...d,
          baseTempsC: smoothMatrix(d.baseTempsC, d.width, d.height),
        },
      };
    }

    return {
      ...item,
      doc: {
        ...d,
        baseTempsC: sharpenMatrix(d.baseTempsC, d.width, d.height),
      },
    };
  };

  const handleTransform = (
    op: 'rot_cw' | 'rot_ccw' | 'flip_h' | 'flip_v' | 'smooth' | 'sharpen'
  ) => {
    pushSnapshot();
    updateActiveItem((item) => applyTransformToItem(item, op));
    const labels: Record<typeof op, string> = {
      rot_cw: 'Rotated 90° clockwise',
      rot_ccw: 'Rotated 90° counter-clockwise',
      flip_h: 'Flipped horizontally',
      flip_v: 'Flipped vertically',
      smooth: 'Applied 3×3 Gaussian thermal denoise',
      sharpen: 'Applied thermal edge sharpen',
    };
    showToast(labels[op]);
  };

  const handleApplyBatch = (opts: BatchApplyOptions) => {
    const targetSet = new Set(opts.targetIds);

    // Precompute global min/max if unifying scale across selected files
    let globalMinC = Infinity;
    let globalMaxC = -Infinity;
    if (opts.spanMode === 'global') {
      for (const item of queueItems) {
        if (!targetSet.has(item.id)) continue;
        const cal = computeCalibratedMatrix(
          item.doc.baseTempsC,
          item.doc.referenceEmissivity,
          item.params
        );
        const st = computeFrameStats(cal, item.doc.width, item.doc.height);
        if (st.minC < globalMinC) globalMinC = st.minC;
        if (st.maxC > globalMaxC) globalMaxC = st.maxC;
      }
      if (!Number.isFinite(globalMinC)) {
        globalMinC = spanMinC;
        globalMaxC = spanMaxC;
      }
    }

    setQueueItems((prev) =>
      prev.map((item) => {
        if (!targetSet.has(item.id)) return item;
        let next = { ...item };

        if (opts.emissivity !== undefined || opts.reflectedTempC !== undefined) {
          next.params = {
            ...next.params,
            ...(opts.emissivity !== undefined ? { emissivity: opts.emissivity } : {}),
            ...(opts.reflectedTempC !== undefined ? { reflectedTempC: opts.reflectedTempC } : {}),
          };
        }

        if (opts.paletteId) {
          next.paletteId = opts.paletteId;
        }

        if (opts.spanMode === 'global') {
          next.autoScale = false;
          next.spanMinC = Number(globalMinC.toFixed(1));
          next.spanMaxC = Number(globalMaxC.toFixed(1));
        } else if (opts.spanMode === 'current') {
          next.autoScale = false;
          next.spanMinC = Number(spanMinC.toFixed(1));
          next.spanMaxC = Number(spanMaxC.toFixed(1));
        } else if (opts.spanMode === 'auto') {
          next.autoScale = true;
        }

        if (opts.fusionMode) {
          next.fusionMode = opts.fusionMode;
        }
        if (opts.fusionAlpha !== undefined) {
          next.fusionAlpha = opts.fusionAlpha;
        }
        if (opts.digitalEnhance) {
          next.digitalEnhance = { ...opts.digitalEnhance };
        }
        if (opts.alarms) {
          next.alarms = { ...opts.alarms };
        }
        if (opts.cloneMarkers && item.id !== activeItem.id) {
          const sx = item.doc.width / doc.width;
          const sy = item.doc.height / doc.height;
          next.spots = spots.map((s) => ({
            ...s,
            id: `${s.id}-${item.id}`,
            x: Math.round(s.x * sx),
            y: Math.round(s.y * sy),
          }));
          next.boxes = boxes.map((b) => ({
            ...b,
            id: `${b.id}-${item.id}`,
            x1: Math.round(b.x1 * sx),
            y1: Math.round(b.y1 * sy),
            x2: Math.round(b.x2 * sx),
            y2: Math.round(b.y2 * sy),
          }));
          next.lines = lines.map((l) => ({
            ...l,
            id: `${l.id}-${item.id}`,
            x1: Math.round(l.x1 * sx),
            y1: Math.round(l.y1 * sy),
            x2: Math.round(l.x2 * sx),
            y2: Math.round(l.y2 * sy),
          }));
        }
        if (opts.centerBoxRatio !== undefined) {
          next.boxes = [
            createCenterBoxROI(next.doc.width, next.doc.height, opts.centerBoxRatio),
          ];
        }
        if (opts.defaultBoxAll) {
          next.boxes = [createDefaultBoxROI(next.doc.width, next.doc.height)];
        }
        if (opts.transformOp) {
          next = applyTransformToItem(next, opts.transformOp);
        }
        return next;
      })
    );

    showToast(`Applied batch update to ${opts.targetIds.length} thermal file(s)`);
  };

  const handleToggleAutoScale = (auto: boolean) => {
    updateActiveItem((item) => ({
      ...item,
      autoScale: auto,
      ...(!auto
        ? {
            spanMinC: Number(stats.minC.toFixed(1)),
            spanMaxC: Number(stats.maxC.toFixed(1)),
          }
        : {}),
    }));
  };

  const handleExportPng = () => {
    exportCompositePng({
      doc,
      tempsC: calibratedTempsC,
      paletteId,
      spanMinC,
      spanMaxC,
      unit,
      params,
      alarms,
      fusionAlpha:
        fusionMode === 'thermal' ? 1 : fusionMode === 'visible' ? 0 : fusionAlpha,
      visibleRgbaOverride: enhancedDigitalInfo.rgba,
      spots,
      boxes,
      lines,
      stats,
    });
    showToast('Exported annotated thermal PNG');
  };

  const handleExportCsv = () => {
    exportThermalMatrixCsv(calibratedTempsC, doc.width, doc.height, doc.name);
    showToast('Exported calibrated radiometric CSV');
  };

  const handleExportIs2 = async () => {
    const blob = await buildIs2Blob(activeItem);
    const clean = doc.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerDownload(blob, `${clean}.is2`);
    showToast(`Saved ${clean}.is2`);
  };

  const handleUploadTemplate = async (file: File) => {
    try {
      const content = await file.text();
      setReportTemplate({ name: file.name, content });
      showToast(`Loaded report template: ${file.name}`);
    } catch {
      showToast(`Failed to read template ${file.name}`);
    }
  };

  const handleClearTemplate = () => {
    setReportTemplate(null);
    showToast('Cleared report template (pictures-only mode)');
  };

  const handleExportBatchDoc = async (ids: string[]) => {
    const targets = queueItems.filter((i) => ids.includes(i.id));
    if (targets.length === 0) return;
    await exportInspectionDoc(targets, unit, 'fluke_batch_report', reportTemplate);
    showToast(
      reportTemplate
        ? `Exported templated Word report (.doc) for ${targets.length} file(s)`
        : `Exported pictures-only Word report (.doc) for ${targets.length} file(s)`
    );
  };

  const handleExportBatchBundle = async (ids: string[]) => {
    const targets = queueItems.filter((i) => ids.includes(i.id));
    if (targets.length === 0) return;
    await exportFullBatchBundleZip(targets, unit, reportTemplate);
    showToast(`Exported complete batch bundle (.zip with .doc + .is2 + IR/Digital PNGs)`);
  };

  const handleExportBatchIs2 = async (ids: string[]) => {
    const targets = queueItems.filter((i) => ids.includes(i.id));
    if (targets.length === 0) return;
    await exportBatchIs2Zip(targets);
    showToast(`Exported ${targets.length} .is2 files as .zip archive`);
  };

  const handleExportBatchPng = async (ids: string[]) => {
    const targets = queueItems.filter((i) => ids.includes(i.id));
    if (targets.length === 0) return;
    await exportBatchPngZip(targets, unit);
    showToast(`Exported ${targets.length} thermal PNGs as .zip archive`);
  };

  const handleExportBatchCsv = (ids: string[]) => {
    const targets = queueItems.filter((i) => ids.includes(i.id));
    if (targets.length === 0) return;
    exportBatchSummaryCsv(targets, unit);
    showToast(`Exported batch summary CSV (${targets.length} files)`);
  };

  const canUndo = undoStack.some((s) => s.itemId === activeItem.id);
  const canRedo = redoStack.some((s) => s.itemId === activeItem.id);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#07090E] text-slate-900 dark:text-slate-100">
      <TopBar
        activeTab={activeTab}
        isBatchOpen={isBatchOpen}
        batchCount={queueItems.length}
        isReportOpen={isReportOpen}
        onSelectTab={(tab) => {
          setIsReportOpen(false);
          setIsBatchOpen(false);
          setActiveTab(tab);
        }}
        onOpenBatch={() => {
          setIsReportOpen(false);
          setIsBatchOpen(true);
        }}
        onOpenReport={() => setIsReportOpen(true)}
        onExportPng={handleExportPng}
      />

      {isBatchOpen ? (
        <BatchEditView
          items={queueItems}
          activeItemId={activeItem.id}
          unit={unit}
          currentPalette={paletteId}
          currentParams={params}
          currentFusionMode={fusionMode}
          currentFusionAlpha={fusionAlpha}
          currentDigitalEnhance={digitalEnhance}
          currentAlarms={alarms}
          onSelectActiveItem={(id) => {
            setActiveItemId(id);
            setSelectedMarkerId(null);
          }}
          onRemoveItem={(id) => {
            setQueueItems((prev) => {
              if (prev.length <= 1) return prev;
              const next = prev.filter((i) => i.id !== id);
              if (activeItemId === id) setActiveItemId(next[0].id);
              return next;
            });
          }}
          onUploadFiles={handleUploadFiles}
          importProgress={importProgress}
          onLoadSampleBatch={handleLoadSampleBatch}
          onApplyBatch={handleApplyBatch}
          onExportBatchDoc={handleExportBatchDoc}
          onExportBatchBundle={handleExportBatchBundle}
          onExportBatchIs2={handleExportBatchIs2}
          onExportBatchPng={handleExportBatchPng}
          onExportBatchCsv={handleExportBatchCsv}
          reportTemplate={reportTemplate}
          onUploadTemplate={handleUploadTemplate}
          onClearTemplate={handleClearTemplate}
          onClose={() => setIsBatchOpen(false)}
        />
      ) : (
        <main id="workspace" className="flex-1 flex flex-col lg:flex-row min-h-0">
          <ToolRail
            tool={tool}
            onChangeTool={setTool}
            paletteId={paletteId}
            onChangePalette={(p) => updateActiveItem((item) => ({ ...item, paletteId: p }))}
            autoScale={autoScale}
            onToggleAutoScale={handleToggleAutoScale}
            spanMinC={spanMinC}
            spanMaxC={spanMaxC}
            onChangeSpan={(minC, maxC) =>
              updateActiveItem((item) => ({
                ...item,
                spanMinC: minC,
                spanMaxC: maxC,
              }))
            }
            stats={stats}
            unit={unit}
            fusionMode={fusionMode}
            onChangeFusionMode={(m) =>
              updateActiveItem((item) => ({ ...item, fusionMode: m }))
            }
            fusionAlpha={fusionAlpha}
            onChangeFusionAlpha={(a) =>
              updateActiveItem((item) => ({ ...item, fusionAlpha: a }))
            }
            hasVisibleLayer={Boolean(doc.visibleRgba)}
            digitalEnhance={digitalEnhance}
            onChangeDigitalEnhance={(patch) =>
              updateActiveItem((item) => ({
                ...item,
                digitalEnhance: { ...item.digitalEnhance, ...patch },
              }))
            }
            digitalAutoActive={enhancedDigitalInfo.didAutoEnhance}
            digitalAvgLum={enhancedDigitalInfo.stats?.avgLum ?? null}
            params={params}
            onChangeParams={handleChangeParams}
            alarms={alarms}
            onChangeAlarms={(patch) =>
              updateActiveItem((item) => ({
                ...item,
                alarms: { ...item.alarms, ...patch },
              }))
            }
            brush={brush}
            onChangeBrush={(patch) => setBrush((prev) => ({ ...prev, ...patch }))}
            onTransform={handleTransform}
          />

          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <ThermalViewport
              doc={doc}
              tempsC={calibratedTempsC}
              stats={stats}
              paletteId={paletteId}
              spanMinC={spanMinC}
              spanMaxC={spanMaxC}
              unit={unit}
              onChangeUnit={setUnit}
              tool={tool}
              fusionMode={fusionMode}
              onChangeFusionMode={(m) =>
                updateActiveItem((item) => ({ ...item, fusionMode: m }))
              }
              fusionAlpha={fusionAlpha}
              digitalEnhance={digitalEnhance}
              alarms={alarms}
              brush={brush}
              spots={spots}
              boxes={boxes}
              lines={lines}
              selectedMarkerId={selectedMarkerId}
              onSelectMarker={setSelectedMarkerId}
              onAddSpot={handleAddSpot}
              onMoveSpot={handleMoveSpot}
              onAddBox={handleAddBox}
              onMoveBox={handleMoveBox}
              onAddLine={handleAddLine}
              onBeginBrushStroke={pushSnapshot}
              onApplyBrushAt={handleApplyBrushAt}
              onApplyDefaultBox={() => {
                const box = createDefaultBoxROI(doc.width, doc.height, `B${boxes.length + 1}`);
                updateActiveItem((item) => ({
                  ...item,
                  boxes: [...item.boxes, box],
                }));
                setSelectedMarkerId(box.id);
                showToast('Added default full-frame Box ROI');
              }}
              onClearMarkers={() => {
                updateActiveItem((item) => ({
                  ...item,
                  spots: [],
                  boxes: [],
                  lines: [],
                }));
                setSelectedMarkerId(null);
              }}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onSelectSample={handleSelectSample}
              onUploadFiles={handleUploadFiles}
              onExportCsv={handleExportCsv}
              onExportIs2={handleExportIs2}
              queueItems={queueItems}
              activeItemId={activeItem.id}
              onSelectQueueItem={(id) => {
                setActiveItemId(id);
                setSelectedMarkerId(null);
              }}
              onOpenBatch={() => setIsBatchOpen(true)}
              isDark={isDark}
              onToggleTheme={() => setIsDark((d) => !d)}
            />

            <BottomAnalysisTray
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              doc={doc}
              tempsC={calibratedTempsC}
              stats={stats}
              paletteId={paletteId}
              spanMinC={spanMinC}
              spanMaxC={spanMaxC}
              unit={unit}
              alarms={alarms}
              ambientTempC={params.ambientTempC}
              spots={spots}
              boxes={boxes}
              lines={lines}
              selectedMarkerId={selectedMarkerId}
              onSelectMarker={setSelectedMarkerId}
              onDeleteSpot={(id) =>
                updateActiveItem((item) => ({
                  ...item,
                  spots: item.spots.filter((s) => s.id !== id),
                }))
              }
              onDeleteBox={(id) =>
                updateActiveItem((item) => ({
                  ...item,
                  boxes: item.boxes.filter((b) => b.id !== id),
                }))
              }
              onDeleteLine={(id) =>
                updateActiveItem((item) => ({
                  ...item,
                  lines: item.lines.filter((l) => l.id !== id),
                }))
              }
            />
          </div>
        </main>
      )}

      <ReportModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        doc={doc}
        tempsC={calibratedTempsC}
        stats={stats}
        paletteId={paletteId}
        spanMinC={spanMinC}
        spanMaxC={spanMaxC}
        unit={unit}
        digitalEnhance={digitalEnhance}
        params={params}
        spots={spots}
        boxes={boxes}
        notes={doc.notes}
        onChangeNotes={(notes) =>
          updateActiveItem((item) => ({
            ...item,
            doc: { ...item.doc, notes },
          }))
        }
        reportTemplate={reportTemplate}
        onUploadTemplate={handleUploadTemplate}
        onClearTemplate={handleClearTemplate}
        onDownloadDoc={async () => {
          const clean = doc.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
          await exportInspectionDoc([activeItem], unit, `${clean}_report`, reportTemplate);
          showToast(
            reportTemplate
              ? `Exported ${clean}_report.doc with template`
              : `Exported ${clean}_report.doc (pictures only)`
          );
        }}
      />

      {importProgress && !isBatchOpen && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 right-5 z-50 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-slate-100 border border-amber-500/60 rounded shadow-lg no-print"
        >
          Batch importing {importProgress.current}/{importProgress.total}: {importProgress.fileName}
        </div>
      )}

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-slate-100 border border-slate-700 rounded shadow-lg no-print"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
