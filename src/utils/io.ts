import {
  AlarmConfig,
  BoxROI,
  LineProfile,
  PaletteId,
  RadiometricParams,
  SpotMarker,
  ThermalDocument,
  ThermalStats,
  ThermalUnit,
} from '../types/thermal';
import { formatTemp } from './radiometry';
import {
  canvasToPngBlob,
  createImageDataFromRgba,
  sanitizeFileStem,
  triggerDownload,
} from './download';
import {
  drawColorbar,
  drawThermalAnnotations,
  renderThermalRgba,
} from './thermalRender';

/**
 * Loads an uploaded standard image (PNG, JPG, WebP) and extracts both a visible-light
 * layer and an editable radiometric temperature field scaled between minTempC and maxTempC.
 */
export async function loadImageAsThermalDocument(
  file: File,
  minTempC = 18,
  maxTempC = 92
): Promise<ThermalDocument> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = url;
    });

    // Cap working matrix to max 640px wide/tall so Float32 operations remain instantaneous
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(16, Math.round(img.width * scale));
    const height = Math.max(16, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, width, height);

    const imgData = ctx.getImageData(0, 0, width, height);
    const rgba = imgData.data;
    const temps = new Float32Array(width * height);
    const span = maxTempC - minTempC;

    for (let i = 0; i < temps.length; i++) {
      const r = rgba[i * 4];
      const g = rgba[i * 4 + 1];
      const b = rgba[i * 4 + 2];
      // Thermal-aware luminance weighting (emphasizing warm red/yellow hues + brightness)
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const warmth = Math.max(0, (r - b) / 255) * 0.22;
      const norm = Math.max(0, Math.min(1, lum * 0.85 + warmth));
      temps[i] = minTempC + norm * span;
    }

    return {
      id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: file.name.replace(/\.[^.]+$/, ''),
      cameraModel: 'Imported Thermal Image',
      capturedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
      width,
      height,
      baseTempsC: temps,
      visibleRgba: new Uint8ClampedArray(rgba),
      referenceEmissivity: 0.95,
      notes: `Imported from ${file.name} (${img.width}×${img.height}px, calibrated ${minTempC}°C to ${maxTempC}°C).`,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Parses a CSV temperature grid (rows of comma/semicolon-separated numeric temperatures in °C).
 */
export async function loadCsvAsThermalDocument(file: File): Promise<ThermalDocument> {
  const text = await file.text();
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  if (rows.length < 4) {
    throw new Error('CSV must contain at least 4 rows of numeric temperature data.');
  }

  const parsedRows = rows.map((row) =>
    row
      .split(/[,;\t]+/)
      .map((cell) => Number.parseFloat(cell.trim()))
      .filter((num) => Number.isFinite(num))
  );

  const width = parsedRows[0].length;
  if (width < 4) {
    throw new Error('CSV rows must contain at least 4 numeric columns.');
  }
  const height = parsedRows.length;
  const temps = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const r = parsedRows[y];
    for (let x = 0; x < width; x++) {
      temps[y * width + x] = x < r.length ? r[x] : r[r.length - 1] ?? 22;
    }
  }

  return {
    id: `csv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: file.name.replace(/\.[^.]+$/, ''),
    cameraModel: 'Radiometric CSV Matrix',
    capturedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
    width,
    height,
    baseTempsC: temps,
    visibleRgba: null,
    referenceEmissivity: 0.95,
    notes: `Imported ${width}×${height} radiometric matrix from ${file.name}.`,
  };
}

export function exportThermalMatrixCsv(
  tempsC: Float32Array,
  width: number,
  height: number,
  filename: string
): void {
  const lines: string[] = [];
  for (let y = 0; y < height; y++) {
    const rowVals: string[] = [];
    const offset = y * width;
    for (let x = 0; x < width; x++) {
      rowVals.push(tempsC[offset + x].toFixed(2));
    }
    lines.push(rowVals.join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFileStem(filename)}_radiometric.csv`);
}

/**
 * Renders the composite thermal canvas + colorbar + markers + radiometric metadata bar
 * into a downloadable high-resolution PNG report image.
 */
export async function exportCompositePng(options: {
  doc: ThermalDocument;
  tempsC: Float32Array;
  paletteId: PaletteId;
  spanMinC: number;
  spanMaxC: number;
  unit: ThermalUnit;
  params: RadiometricParams;
  alarms: AlarmConfig;
  fusionAlpha: number;
  visibleRgbaOverride?: Uint8ClampedArray | null;
  spots: SpotMarker[];
  boxes: BoxROI[];
  lines: LineProfile[];
  stats: ThermalStats;
  includeTempScale?: boolean;
}): Promise<void> {
  const {
    doc,
    tempsC,
    paletteId,
    spanMinC,
    spanMaxC,
    unit,
    params,
    alarms,
    fusionAlpha,
    visibleRgbaOverride,
    spots,
    boxes,
    lines,
    stats,
    includeTempScale = false,
  } = options;
  const visRgba = visibleRgbaOverride !== undefined ? visibleRgbaOverride : doc.visibleRgba;

  const scale = Math.max(1, Math.round(960 / doc.width));
  const imgW = doc.width * scale;
  const imgH = doc.height * scale;
  const barW = includeTempScale ? 92 : 0;
  const headerH = 56;
  const footerH = 44;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = imgW + (includeTempScale ? barW + 24 : 32);
  outCanvas.height = imgH + headerH + footerH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#0B0E17';
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

  // Header
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 16px "IBM Plex Sans", sans-serif';
  ctx.fillText(doc.name, 16, 26);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 12px "IBM Plex Mono", monospace';
  ctx.fillText(
    `${doc.cameraModel}  ·  ${doc.capturedAt}  ·  ε=${params.emissivity.toFixed(2)}  ·  T_refl=${formatTemp(params.reflectedTempC, unit)}`,
    16,
    44
  );

  // Thermal pixels via unified renderer
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = doc.width;
  tempCanvas.height = doc.height;
  const tCtx = tempCanvas.getContext('2d');
  if (!tCtx) return;

  const mode = fusionAlpha >= 0.999 ? 'thermal' : fusionAlpha <= 0.001 ? 'visible' : 'fusion';
  const rgba = renderThermalRgba(
    tempsC,
    doc.width,
    doc.height,
    paletteId,
    spanMinC,
    spanMaxC,
    alarms,
    visRgba,
    mode,
    fusionAlpha
  );
  tCtx.putImageData(createImageDataFromRgba(rgba, doc.width, doc.height), 0, 0);

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(tempCanvas, 16, headerH, imgW, imgH);

  drawThermalAnnotations(ctx, tempsC, doc.width, doc.height, unit, {
    originX: 16,
    originY: headerH,
    scale,
    boxes,
    lines,
    spots,
  });

  if (includeTempScale) {
    drawColorbar(ctx, paletteId, 16 + imgW + 16, headerH, 22, imgH, spanMinC, spanMaxC, unit);
  }

  // Footer
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 12px "IBM Plex Mono", monospace';
  ctx.fillText(
    `Frame Min: ${formatTemp(stats.minC, unit)}   ·   Avg: ${formatTemp(stats.avgC, unit)}   ·   Max: ${formatTemp(stats.maxC, unit)}`,
    16,
    headerH + imgH + 26
  );

  const blob = await canvasToPngBlob(outCanvas);
  triggerDownload(blob, `${sanitizeFileStem(doc.name)}_thermal.png`);
}
