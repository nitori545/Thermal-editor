import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnalysisTab,
  BoxROI,
  BrushConfig,
  LineProfile,
  PaletteId,
  RadiometricParams,
  SpotMarker,
  ThermalUnit,
  ToolMode,
  WorkspaceItem,
} from './types/thermal';
import {
  applyThermalBrush,
  computeCalibratedMatrix,
  computeFrameStats,
  createDefaultBoxROI,
  estimateTransmission,
} from './utils/radiometry';
import { getEnhancedDigitalRgba } from './utils/digitalEnhance';
import { createSampleById, SAMPLE_GENERATORS } from './utils/samples';
import { sanitizeFileStem } from './utils/download';
import { exportCompositePng, exportThermalMatrixCsv } from './utils/io';
import {
  buildIs2Blob,
  exportBatchIs2Zip,
  exportBatchPngZip,
  exportBatchSummaryCsv,
  triggerDownload,
} from './utils/is2';
import {
  exportFullBatchBundleZip,
  exportInspectionDoc,
  ReportTemplate,
} from './utils/docReport';
import {
  applyBatchUpdateToItems,
  applyTransformToItem,
  BatchApplyOptions,
  createWorkspaceItemFromPreset,
  importThermalFiles,
  TransformOp,
} from './utils/workspaceOps';
import { TopBar } from './components/TopBar';
import { ToolRail } from './components/ToolRail';
import { ThermalViewport } from './components/ThermalViewport';
import { BottomAnalysisTray } from './components/BottomAnalysisTray';
import { ReportModal } from './components/ReportModal';
import { BatchEditView } from './components/BatchEditView';
import { InstallModal } from './components/InstallModal';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';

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
  const [showTempScale, setShowTempScale] = useState<boolean>(false);
  const [isInstallOpen, setIsInstallOpen] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();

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
    try {
      const { imported, errors } = await importThermalFiles(
        fileList,
        { paletteId, alarms },
        setImportProgress
      );

      if (imported.length > 0) {
        setQueueItems((prev) => {
          if (options?.replaceExisting) return imported;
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
    } finally {
      setImportProgress(null);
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

  const handleMoveBox = (
    id: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ) => {
    updateActiveItem((item) => ({
      ...item,
      boxes: item.boxes.map((b) => {
        if (b.id !== id) return b;
        const maxX = Math.max(0, item.doc.width - 1);
        const maxY = Math.max(0, item.doc.height - 1);
        return {
          ...b,
          x1: Math.max(0, Math.min(maxX, Math.round(Math.min(x1, x2)))),
          y1: Math.max(0, Math.min(maxY, Math.round(Math.min(y1, y2)))),
          x2: Math.max(0, Math.min(maxX, Math.round(Math.max(x1, x2)))),
          y2: Math.max(0, Math.min(maxY, Math.round(Math.max(y1, y2)))),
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

  const handleTransform = (op: TransformOp) => {
    pushSnapshot();
    updateActiveItem((item) => applyTransformToItem(item, op));
    const labels: Record<TransformOp, string> = {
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
    setQueueItems((prev) =>
      applyBatchUpdateToItems(prev, activeItemRef.current, spanMinC, spanMaxC, opts)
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

  const handleExportPng = async () => {
    try {
      await exportCompositePng({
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
        includeTempScale: showTempScale,
      });
      showToast('Exported annotated thermal PNG');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export thermal PNG');
    }
  };

  const handleExportCsv = () => {
    exportThermalMatrixCsv(calibratedTempsC, doc.width, doc.height, doc.name);
    showToast('Exported calibrated radiometric CSV');
  };

  const handleExportIs2 = async () => {
    try {
      const blob = await buildIs2Blob(activeItem);
      const clean = sanitizeFileStem(doc.name);
      triggerDownload(blob, `${clean}.is2`);
      showToast(`Saved ${clean}.is2`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save .is2');
    }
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
    try {
      await exportInspectionDoc(
        targets,
        unit,
        'fluke_batch_report',
        reportTemplate,
        showTempScale
      );
      showToast(
        reportTemplate
          ? `Exported templated Word report (.doc) for ${targets.length} file(s)`
          : `Exported pictures-only Word report (.doc) for ${targets.length} file(s)`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export Word report');
    }
  };

  const handleExportBatchBundle = async (ids: string[]) => {
    const targets = queueItems.filter((i) => ids.includes(i.id));
    if (targets.length === 0) return;
    try {
      await exportFullBatchBundleZip(targets, unit, reportTemplate, showTempScale);
      showToast('Exported complete batch bundle (.zip with .doc + .is2 + IR/Digital PNGs)');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export batch bundle');
    }
  };

  const handleExportBatchIs2 = async (ids: string[]) => {
    const targets = queueItems.filter((i) => ids.includes(i.id));
    if (targets.length === 0) return;
    try {
      await exportBatchIs2Zip(targets);
      showToast(`Exported ${targets.length} .is2 files as .zip archive`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export .is2 archive');
    }
  };

  const handleExportBatchPng = async (ids: string[]) => {
    const targets = queueItems.filter((i) => ids.includes(i.id));
    if (targets.length === 0) return;
    try {
      await exportBatchPngZip(targets, unit, showTempScale);
      showToast(`Exported ${targets.length} thermal PNGs as .zip archive`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export PNG archive');
    }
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
        isOnline={isOnline}
        isInstallable={isInstallable}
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
        onOpenInstall={() => setIsInstallOpen(true)}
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
          showTempScale={showTempScale}
          onToggleTempScale={setShowTempScale}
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
        alarms={alarms}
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
        showTempScale={showTempScale}
        onToggleTempScale={setShowTempScale}
        onDownloadDoc={async () => {
          try {
            const clean = sanitizeFileStem(doc.name);
            await exportInspectionDoc(
              [activeItem],
              unit,
              `${clean}_report`,
              reportTemplate,
              showTempScale
            );
            showToast(
              reportTemplate
                ? `Exported ${clean}_report.doc with template`
                : `Exported ${clean}_report.doc (pictures only)`
            );
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Failed to export Word report');
          }
        }}
      />

      <InstallModal
        isOpen={isInstallOpen}
        onClose={() => setIsInstallOpen(false)}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onInstallPwa={install}
        onToast={showToast}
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
