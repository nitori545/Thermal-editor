import {
  AlarmConfig,
  DigitalEnhanceConfig,
  FusionMode,
  PaletteId,
  RadiometricParams,
  WorkspaceItem,
} from '../types/thermal';
import { DEFAULT_DIGITAL_ENHANCE } from './digitalEnhance';
import { loadCsvAsThermalDocument, loadImageAsThermalDocument } from './io';
import { extractThermalFilesFromZip, parseIs2File } from './is2';
import {
  computeCalibratedMatrix,
  computeFrameStats,
  createCenterBoxROI,
  createDefaultBoxROI,
  DEFAULT_RADIOMETRIC_PARAMS,
  flipMatrix,
  rotateMatrix90,
  sharpenMatrix,
  smoothMatrix,
} from './radiometry';
import { SamplePreset } from './samples';

export type TransformOp =
  | 'rot_cw'
  | 'rot_ccw'
  | 'flip_h'
  | 'flip_v'
  | 'smooth'
  | 'sharpen';

export interface BatchApplyOptions {
  targetIds: string[];
  emissivity?: number;
  reflectedTempC?: number;
  paletteId?: PaletteId;
  spanMode?: 'global' | 'current' | 'auto';
  fusionMode?: FusionMode;
  fusionAlpha?: number;
  digitalEnhance?: DigitalEnhanceConfig;
  alarms?: AlarmConfig;
  cloneMarkers?: boolean;
  defaultBoxAll?: boolean;
  centerBoxRatio?: number;
  transformOp?: TransformOp;
}

export const DEFAULT_ALARMS: AlarmConfig = {
  highEnabled: false,
  highThresholdC: 70,
  lowEnabled: false,
  lowThresholdC: 15,
  isothermEnabled: false,
  isothermCenterC: 55,
  isothermBandwidthC: 6,
};

export function createWorkspaceItemFromPreset(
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
    alarms: { ...DEFAULT_ALARMS },
    spots: preset.spots,
    boxes: preset.boxes,
    lines: preset.lines,
  };
}

export function applyTransformToItem(
  item: WorkspaceItem,
  op: TransformOp
): WorkspaceItem {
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
}

export function applyBatchUpdateToItems(
  items: WorkspaceItem[],
  activeItem: WorkspaceItem,
  activeSpanMinC: number,
  activeSpanMaxC: number,
  opts: BatchApplyOptions
): WorkspaceItem[] {
  const targetSet = new Set(opts.targetIds);

  let globalMinC = Infinity;
  let globalMaxC = -Infinity;
  if (opts.spanMode === 'global') {
    for (const item of items) {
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
      globalMinC = activeSpanMinC;
      globalMaxC = activeSpanMaxC;
    }
  }

  return items.map((item) => {
    if (!targetSet.has(item.id)) return item;
    let next = { ...item };

    if (opts.emissivity !== undefined || opts.reflectedTempC !== undefined) {
      next.params = {
        ...next.params,
        ...(opts.emissivity !== undefined ? { emissivity: opts.emissivity } : {}),
        ...(opts.reflectedTempC !== undefined
          ? { reflectedTempC: opts.reflectedTempC }
          : {}),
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
      next.spanMinC = Number(activeSpanMinC.toFixed(1));
      next.spanMaxC = Number(activeSpanMaxC.toFixed(1));
    } else if (opts.spanMode === 'auto') {
      next.autoScale = true;
    }

    if (opts.fusionMode) next.fusionMode = opts.fusionMode;
    if (opts.fusionAlpha !== undefined) next.fusionAlpha = opts.fusionAlpha;
    if (opts.digitalEnhance) next.digitalEnhance = { ...opts.digitalEnhance };
    if (opts.alarms) next.alarms = { ...opts.alarms };

    if (opts.cloneMarkers && item.id !== activeItem.id) {
      const sx = item.doc.width / activeItem.doc.width;
      const sy = item.doc.height / activeItem.doc.height;
      next.spots = activeItem.spots.map((s) => ({
        ...s,
        id: `${s.id}-${item.id}`,
        x: Math.round(s.x * sx),
        y: Math.round(s.y * sy),
      }));
      next.boxes = activeItem.boxes.map((b) => ({
        ...b,
        id: `${b.id}-${item.id}`,
        x1: Math.round(b.x1 * sx),
        y1: Math.round(b.y1 * sy),
        x2: Math.round(b.x2 * sx),
        y2: Math.round(b.y2 * sy),
      }));
      next.lines = activeItem.lines.map((l) => ({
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
  });
}

export async function importThermalFiles(
  fileList: FileList | File[],
  defaults: {
    paletteId: PaletteId;
    alarms: AlarmConfig;
  },
  onProgress?: (progress: { current: number; total: number; fileName: string }) => void
): Promise<{ imported: WorkspaceItem[]; errors: string[] }> {
  const rawFiles = Array.from(fileList);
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
    } else if (/\.(is2|csv|png|jpe?g|webp)$/i.test(file.name)) {
      expandedFiles.push(file);
    }
  }

  if (expandedFiles.length === 0) {
    return {
      imported: [],
      errors: errors.length > 0 ? errors : ['No supported .is2, .zip, CSV, or image files selected'],
    };
  }

  const imported: WorkspaceItem[] = [];
  for (let idx = 0; idx < expandedFiles.length; idx++) {
    const file = expandedFiles[idx];
    const lower = file.name.toLowerCase();
    onProgress?.({ current: idx + 1, total: expandedFiles.length, fileName: file.name });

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
          paletteId: parsed.paletteId ?? defaults.paletteId,
          autoScale: parsed.autoScale ?? true,
          spanMinC: parsed.spanMinC ?? 20,
          spanMaxC: parsed.spanMaxC ?? 90,
          fusionMode: parsed.fusionMode ?? 'thermal',
          fusionAlpha: parsed.fusionAlpha ?? 0.78,
          digitalEnhance: parsed.digitalEnhance
            ? { ...parsed.digitalEnhance }
            : { ...DEFAULT_DIGITAL_ENHANCE },
          alarms: parsed.alarms ?? { ...DEFAULT_ALARMS },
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
          params: {
            ...DEFAULT_RADIOMETRIC_PARAMS,
            emissivity: loadedDoc.referenceEmissivity,
          } as RadiometricParams,
          paletteId: defaults.paletteId,
          autoScale: true,
          spanMinC: 20,
          spanMaxC: 90,
          fusionMode: 'thermal',
          fusionAlpha: 0.78,
          digitalEnhance: { ...DEFAULT_DIGITAL_ENHANCE },
          alarms: { ...defaults.alarms },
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
          params: {
            ...DEFAULT_RADIOMETRIC_PARAMS,
            emissivity: loadedDoc.referenceEmissivity,
          },
          paletteId: defaults.paletteId,
          autoScale: true,
          spanMinC: 18,
          spanMaxC: 92,
          fusionMode: 'thermal',
          fusionAlpha: 0.78,
          digitalEnhance: { ...DEFAULT_DIGITAL_ENHANCE },
          alarms: { ...defaults.alarms },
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

  return { imported, errors };
}
