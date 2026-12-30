import {
  AlarmConfig,
  BoxROI,
  FusionMode,
  LineProfile,
  PaletteId,
  SpotMarker,
  ThermalUnit,
} from '../types/thermal';
import { PALETTES } from './palettes';
import { computeBoxStats, formatTemp, samplePixelTemp } from './radiometry';
import { createImageDataFromRgba } from './download';

/**
 * Unified, high-speed radiometric pixel shader supporting palette LUT mapping,
 * high/low/isotherm color alarms, IR-Fusion blending, PiP, Digital, and Split Wipe.
 */
export function renderThermalRgba(
  tempsC: Float32Array,
  width: number,
  height: number,
  paletteId: PaletteId,
  spanMinC: number,
  spanMaxC: number,
  alarms: AlarmConfig,
  visibleRgba: Uint8ClampedArray | null,
  fusionMode: FusionMode,
  fusionAlpha: number,
  splitPct = 50
): Uint8ClampedArray {
  const len = width * height;
  const out = new Uint8ClampedArray(len * 4);
  const lut = PALETTES[paletteId].lut;
  const denom = Math.max(0.001, spanMaxC - spanMinC);
  const invDenom = 255 / denom;

  const hasAlarms =
    alarms.highEnabled || alarms.lowEnabled || alarms.isothermEnabled;
  const isoHalf = alarms.isothermBandwidthC / 2;

  const useVisible = Boolean(visibleRgba) && fusionMode !== 'compare' && fusionMode !== 'thermal';
  const isVisibleOnly = useVisible && fusionMode === 'visible';
  const isFusion = useVisible && fusionMode === 'fusion';
  const isPip = useVisible && fusionMode === 'pip';
  const isSplit = useVisible && fusionMode === 'split';
  const invAlpha = 1 - fusionAlpha;

  // Fast path: full visible layer
  if (isVisibleOnly && visibleRgba) {
    out.set(visibleRgba.subarray(0, len * 4));
    for (let i = 3; i < out.length; i += 4) {
      out[i] = 255;
    }
    return out;
  }

  const pipX0 = Math.round(width * 0.17);
  const pipX1 = Math.round(width * 0.83);
  const pipY0 = Math.round(height * 0.17);
  const pipY1 = Math.round(height * 0.83);
  const splitX = Math.round((splitPct / 100) * width);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      const t = tempsC[i];
      let norm255 = (t - spanMinC) * invDenom;
      if (norm255 < 0) norm255 = 0;
      else if (norm255 > 255) norm255 = 255;
      const lutIdx = Math.round(norm255) * 3;

      let irR = lut[lutIdx];
      let irG = lut[lutIdx + 1];
      let irB = lut[lutIdx + 2];

      if (hasAlarms) {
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
          Math.abs(t - alarms.isothermCenterC) <= isoHalf
        ) {
          irR = 34;
          irG = 211;
          irB = 110;
        }
      }

      let r = irR;
      let g = irG;
      let b = irB;

      if (useVisible && visibleRgba) {
        const v4 = i * 4;
        const vr = visibleRgba[v4];
        const vg = visibleRgba[v4 + 1];
        const vb = visibleRgba[v4 + 2];

        if (isSplit) {
          if (x > splitX) {
            r = vr;
            g = vg;
            b = vb;
          } else if (Math.abs(x - splitX) <= 1) {
            r = 245;
            g = 158;
            b = 11;
          }
        } else if (isFusion) {
          r = Math.round(vr * invAlpha + irR * fusionAlpha);
          g = Math.round(vg * invAlpha + irG * fusionAlpha);
          b = Math.round(vb * invAlpha + irB * fusionAlpha);
        } else if (isPip) {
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

  return out;
}

/**
 * Draws a digital visible-light RGBA buffer or an informative empty-state card onto a canvas.
 */
export function drawDigitalOrPlaceholder(
  canvas: HTMLCanvasElement,
  visibleRgba: Uint8ClampedArray | null,
  width: number,
  height: number,
  placeholderText = 'No digital visible image embedded'
): void {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (visibleRgba) {
    ctx.putImageData(createImageDataFromRgba(visibleRgba, width, height), 0, 0);
  } else {
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 ${Math.max(12, Math.round(width * 0.036))}px "IBM Plex Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(placeholderText, width / 2, height / 2);
    ctx.textAlign = 'left';
  }
}

/**
 * Draws Box ROIs, Line Profiles, and Spot Markers onto a 2D canvas context.
 */
export function drawThermalAnnotations(
  ctx: CanvasRenderingContext2D,
  tempsC: Float32Array,
  width: number,
  height: number,
  unit: ThermalUnit,
  options: {
    originX?: number;
    originY?: number;
    scale?: number;
    boxes: BoxROI[];
    lines: LineProfile[];
    spots: SpotMarker[];
    compactLabels?: boolean;
  }
): void {
  const ox = options.originX ?? 0;
  const oy = options.originY ?? 0;
  const scale = options.scale ?? 1;
  const compact = options.compactLabels ?? false;

  for (const box of options.boxes) {
    const bx = ox + Math.min(box.x1, box.x2) * scale;
    const by = oy + Math.min(box.y1, box.y2) * scale;
    const bw = Math.abs(box.x2 - box.x1) * scale;
    const bh = Math.abs(box.y2 - box.y1) * scale;
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = compact ? Math.max(1.5, Math.round(width / 220)) : 2;
    ctx.strokeRect(bx, by, bw, bh);

    const bStats = computeBoxStats(tempsC, width, height, box);
    const fontSize = compact ? Math.max(11, Math.round(width * 0.032)) : 11;
    ctx.font = `600 ${fontSize}px "IBM Plex Mono", monospace`;
    const labelText = compact
      ? `${box.label} ${formatTemp(bStats.maxC, unit)}`
      : `${box.label} Max ${formatTemp(bStats.maxC, unit)}`;
    const textW = ctx.measureText(labelText).width;
    const labelH = fontSize + 6;
    const labelY = by - labelH >= oy ? by - labelH : by + 2;

    ctx.fillStyle = 'rgba(7, 9, 14, 0.85)';
    ctx.fillRect(bx, labelY, textW + 10, labelH);
    ctx.fillStyle = '#FCD34D';
    ctx.fillText(labelText, bx + 5, labelY + fontSize);

    if (box.showHotColdPins) {
      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(
        ox + bStats.maxPoint.x * scale,
        oy + bStats.maxPoint.y * scale,
        compact ? Math.max(3, width * 0.01) : 4,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.stroke();
    }
  }

  for (const line of options.lines) {
    const x1 = ox + line.x1 * scale;
    const y1 = oy + line.y1 * scale;
    const x2 = ox + line.x2 * scale;
    const y2 = oy + line.y2 * scale;
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.fillStyle = '#38BDF8';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(line.label, x1 + 6, Math.max(oy + 12, y1 - 6));
  }

  for (const spot of options.spots) {
    const sx = ox + spot.x * scale;
    const sy = oy + spot.y * scale;
    const temp = samplePixelTemp(tempsC, width, height, spot.x, spot.y);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
    ctx.stroke();
    const label = `${spot.label}: ${formatTemp(temp, unit)}`;
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(11, 14, 23, 0.85)';
    ctx.fillRect(sx + 9, sy - 10, tw + 10, 19);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(label, sx + 14, sy + 4);
  }
}

/**
 * Draws the calibrated vertical temperature colorbar beside a thermal canvas.
 */
export function drawColorbar(
  ctx: CanvasRenderingContext2D,
  paletteId: PaletteId,
  x: number,
  topY: number,
  barWidth: number,
  totalHeight: number,
  spanMinC: number,
  spanMaxC: number,
  unit: ThermalUnit
): void {
  const barY = topY + 22;
  const barH = Math.max(40, totalHeight - 44);
  const grad = ctx.createLinearGradient(0, barY + barH, 0, barY);
  const lut = PALETTES[paletteId].lut;

  for (let s = 0; s <= 10; s++) {
    const stop = s / 10;
    const idx = Math.round(stop * 255) * 3;
    grad.addColorStop(stop, `rgb(${lut[idx]}, ${lut[idx + 1]}, ${lut[idx + 2]})`);
  }

  ctx.fillStyle = grad;
  ctx.fillRect(x, barY, barWidth, barH);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, barY, barWidth, barH);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 11.5px "IBM Plex Mono", monospace';
  ctx.fillText(formatTemp(spanMaxC, unit), x, topY + 14);
  ctx.fillText(formatTemp(spanMinC, unit), x, topY + totalHeight - 6);
}
