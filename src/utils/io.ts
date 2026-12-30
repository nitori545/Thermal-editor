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
import { PALETTES } from './palettes';
import { computeBoxStats, formatTemp, samplePixelTemp } from './radiometry';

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
      id: `upload-${Date.now()}`,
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
    id: `csv-${Date.now()}`,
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
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename.replace(/[^a-zA-Z0-9_-]+/g, '_')}_radiometric.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Renders the composite thermal canvas + colorbar + markers + radiometric metadata bar
 * into a downloadable high-resolution PNG report image.
 */
export function exportCompositePng(options: {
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
}): void {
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
  } = options;
  const visRgba = visibleRgbaOverride !== undefined ? visibleRgbaOverride : doc.visibleRgba;

  const scale = Math.max(1, Math.round(960 / doc.width));
  const imgW = doc.width * scale;
  const imgH = doc.height * scale;
  const barW = 92;
  const headerH = 56;
  const footerH = 44;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = imgW + barW + 24;
  outCanvas.height = imgH + headerH + footerH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return;

  // Background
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

  // Render thermal pixels at native resolution on temp canvas
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = doc.width;
  tempCanvas.height = doc.height;
  const tCtx = tempCanvas.getContext('2d');
  if (!tCtx) return;

  const imgData = tCtx.createImageData(doc.width, doc.height);
  const out = imgData.data;
  const lut = PALETTES[paletteId].lut;
  const denom = Math.max(0.001, spanMaxC - spanMinC);

  for (let i = 0; i < tempsC.length; i++) {
    const t = tempsC[i];
    const norm = Math.max(0, Math.min(1, (t - spanMinC) / denom));
    const lutIdx = Math.round(norm * 255) * 3;
    let r = lut[lutIdx];
    let g = lut[lutIdx + 1];
    let b = lut[lutIdx + 2];

    if (visRgba && fusionAlpha < 0.999) {
      const v4 = i * 4;
      r = Math.round(visRgba[v4] * (1 - fusionAlpha) + r * fusionAlpha);
      g = Math.round(visRgba[v4 + 1] * (1 - fusionAlpha) + g * fusionAlpha);
      b = Math.round(visRgba[v4 + 2] * (1 - fusionAlpha) + b * fusionAlpha);
    }

    if (alarms.highEnabled && t >= alarms.highThresholdC) {
      r = 239;
      g = 38;
      b = 56;
    } else if (alarms.lowEnabled && t <= alarms.lowThresholdC) {
      r = 14;
      g = 185;
      b = 245;
    } else if (
      alarms.isothermEnabled &&
      Math.abs(t - alarms.isothermCenterC) <= alarms.isothermBandwidthC / 2
    ) {
      r = 34;
      g = 211;
      b = 110;
    }

    const p4 = i * 4;
    out[p4] = r;
    out[p4 + 1] = g;
    out[p4 + 2] = b;
    out[p4 + 3] = 255;
  }
  tCtx.putImageData(imgData, 0, 0);

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(tempCanvas, 16, headerH, imgW, imgH);

  // Draw Boxes
  for (const box of boxes) {
    const bx = 16 + Math.min(box.x1, box.x2) * scale;
    const by = headerH + Math.min(box.y1, box.y2) * scale;
    const bw = Math.abs(box.x2 - box.x1) * scale;
    const bh = Math.abs(box.y2 - box.y1) * scale;
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);
    const bStats = computeBoxStats(tempsC, doc.width, doc.height, box);
    ctx.fillStyle = 'rgba(11, 14, 23, 0.82)';
    ctx.fillRect(bx, Math.max(headerH, by - 20), 188, 18);
    ctx.fillStyle = '#FCD34D';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(
      `${box.label} Max ${formatTemp(bStats.maxC, unit)}`,
      bx + 5,
      Math.max(headerH + 13, by - 7)
    );
  }

  // Draw Lines
  for (const line of lines) {
    const x1 = 16 + line.x1 * scale;
    const y1 = headerH + line.y1 * scale;
    const x2 = 16 + line.x2 * scale;
    const y2 = headerH + line.y2 * scale;
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.fillStyle = '#38BDF8';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(line.label, x1 + 6, y1 - 6);
  }

  // Draw Spots
  for (const spot of spots) {
    const sx = 16 + spot.x * scale;
    const sy = headerH + spot.y * scale;
    const temp = samplePixelTemp(tempsC, doc.width, doc.height, spot.x, spot.y);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(11, 14, 23, 0.85)';
    ctx.fillRect(sx + 9, sy - 10, 96, 20);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(`${spot.label}: ${formatTemp(temp, unit)}`, sx + 14, sy + 4);
  }

  // Colorbar
  const barX = 16 + imgW + 16;
  const barY = headerH + 24;
  const barH = imgH - 48;
  const grad = ctx.createLinearGradient(0, barY + barH, 0, barY);
  const lutData = PALETTES[paletteId].lut;
  for (let s = 0; s <= 10; s++) {
    const stop = s / 10;
    const idx = Math.round(stop * 255) * 3;
    grad.addColorStop(stop, `rgb(${lutData[idx]}, ${lutData[idx + 1]}, ${lutData[idx + 2]})`);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(barX, barY, 22, barH);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, 22, barH);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 12px "IBM Plex Mono", monospace';
  ctx.fillText(formatTemp(spanMaxC, unit), barX, headerH + 14);
  ctx.fillText(formatTemp(spanMinC, unit), barX, headerH + imgH - 6);

  // Footer
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 12px "IBM Plex Mono", monospace';
  ctx.fillText(
    `Frame Min: ${formatTemp(stats.minC, unit)}   ·   Avg: ${formatTemp(stats.avgC, unit)}   ·   Max: ${formatTemp(stats.maxC, unit)}`,
    16,
    headerH + imgH + 26
  );

  const link = document.createElement('a');
  link.download = `${doc.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}_thermal.png`;
  link.href = outCanvas.toDataURL('image/png');
  link.click();
}
