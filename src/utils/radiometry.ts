import {
  BoxROI,
  EmissivityPreset,
  HistogramBin,
  LineProfile,
  LineSamplePoint,
  RadiometricParams,
  ThermalStats,
  ThermalUnit,
} from '../types/thermal';

export const EMISSIVITY_PRESETS: EmissivityPreset[] = [
  { id: 'tape', label: 'Electrical Tape (3M)', emissivity: 0.95 },
  { id: 'skin', label: 'Human Skin', emissivity: 0.98 },
  { id: 'paint', label: 'Painted Metal / Enamel', emissivity: 0.91 },
  { id: 'concrete', label: 'Concrete / Masonry', emissivity: 0.93 },
  { id: 'pcb', label: 'FR4 PCB / Epoxy', emissivity: 0.89 },
  { id: 'rubber', label: 'Rubber Insulation', emissivity: 0.94 },
  { id: 'copper_ox', label: 'Oxidized Copper', emissivity: 0.65 },
  { id: 'steel_ox', label: 'Oxidized Steel', emissivity: 0.79 },
  { id: 'aluminum', label: 'Polished Aluminum', emissivity: 0.09 },
  { id: 'custom', label: 'Custom Value', emissivity: 0.95 },
];

export const DEFAULT_RADIOMETRIC_PARAMS: RadiometricParams = {
  emissivity: 0.95,
  reflectedTempC: 22.0,
  ambientTempC: 22.0,
  humidityPct: 45,
  distanceM: 1.5,
  transmission: 0.99,
};

export function cToK(c: number): number {
  return c + 273.15;
}

export function kToC(k: number): number {
  return k - 273.15;
}

export function convertFromC(tempC: number, unit: ThermalUnit): number {
  if (unit === 'F') return tempC * 1.8 + 32;
  if (unit === 'K') return tempC + 273.15;
  return tempC;
}

export function convertToC(value: number, unit: ThermalUnit): number {
  if (unit === 'F') return (value - 32) / 1.8;
  if (unit === 'K') return value - 273.15;
  return value;
}

export function convertDeltaFromC(deltaC: number, unit: ThermalUnit): number {
  if (unit === 'F') return deltaC * 1.8;
  return deltaC;
}

export function unitSymbol(unit: ThermalUnit): string {
  if (unit === 'F') return '°F';
  if (unit === 'K') return 'K';
  return '°C';
}

export function formatTemp(tempC: number, unit: ThermalUnit, decimals = 1): string {
  if (!Number.isFinite(tempC)) return '—';
  const val = convertFromC(tempC, unit);
  return `${val.toFixed(decimals)} ${unitSymbol(unit)}`;
}

export function formatTempNumber(tempC: number, unit: ThermalUnit, decimals = 1): string {
  if (!Number.isFinite(tempC)) return '—';
  return convertFromC(tempC, unit).toFixed(decimals);
}

/**
 * Estimates atmospheric transmission based on distance and relative humidity
 * (simplified LWIR 8-14 µm attenuation model).
 */
export function estimateTransmission(distanceM: number, humidityPct: number): number {
  const d = Math.max(0.1, Math.min(100, distanceM));
  const h = Math.max(0, Math.min(100, humidityPct)) / 100;
  const attenuation = 0.0028 * d * (0.4 + 0.6 * h);
  return Math.max(0.65, Math.min(1.0, Math.exp(-attenuation)));
}

/**
 * Applies Stefan-Boltzmann radiometric compensation to a base apparent temperature matrix
 * (calibrated at referenceEmissivity) using updated emissivity, reflected background temp,
 * ambient temp, and atmospheric transmission.
 */
export function computeCalibratedMatrix(
  baseTempsC: Float32Array,
  referenceEmissivity: number,
  params: RadiometricParams
): Float32Array {
  const eps = Math.max(0.1, Math.min(1.0, params.emissivity));
  const tau = Math.max(0.5, Math.min(1.0, params.transmission));
  const refEps = Math.max(0.1, Math.min(1.0, referenceEmissivity));

  // Fast path if parameters match baseline
  if (Math.abs(eps - refEps) < 0.0005 && Math.abs(tau - 1.0) < 0.002) {
    return baseTempsC.slice();
  }

  const tReflK4 = Math.pow(Math.max(150, cToK(params.reflectedTempC)), 4);
  const tAtmK4 = Math.pow(Math.max(150, cToK(params.ambientTempC)), 4);
  const denom = eps * tau;

  const out = new Float32Array(baseTempsC.length);
  for (let i = 0; i < baseTempsC.length; i++) {
    const tAppK = Math.max(150, cToK(baseTempsC[i]));
    // Reconstruct raw radiance signal at reference emissivity
    const wRaw = refEps * Math.pow(tAppK, 4) + (1 - refEps) * tReflK4;
    // Solve for object radiance T^4: W_raw = tau * eps * T_obj^4 + tau * (1 - eps) * T_refl^4 + (1 - tau) * T_atm^4
    const objK4 = (wRaw - tau * (1 - eps) * tReflK4 - (1 - tau) * tAtmK4) / denom;
    if (objK4 <= 1e7) {
      out[i] = -120;
    } else {
      const tObjC = kToC(Math.pow(objK4, 0.25));
      out[i] = Math.max(-40, Math.min(650, tObjC));
    }
  }
  return out;
}

export function computeFrameStats(
  tempsC: Float32Array,
  width: number,
  height: number
): ThermalStats {
  let minC = Infinity;
  let maxC = -Infinity;
  let sum = 0;
  let minIdx = 0;
  let maxIdx = 0;

  for (let i = 0; i < tempsC.length; i++) {
    const t = tempsC[i];
    if (t < minC) {
      minC = t;
      minIdx = i;
    }
    if (t > maxC) {
      maxC = t;
      maxIdx = i;
    }
    sum += t;
  }

  const n = tempsC.length || 1;
  const avgC = sum / n;
  let sqDiff = 0;
  for (let i = 0; i < tempsC.length; i++) {
    const d = tempsC[i] - avgC;
    sqDiff += d * d;
  }

  const safeW = Math.max(1, width);
  return {
    minC: Number.isFinite(minC) ? minC : 0,
    maxC: Number.isFinite(maxC) ? maxC : 0,
    avgC: Number.isFinite(avgC) ? avgC : 0,
    stdDevC: Math.sqrt(sqDiff / n),
    minPoint: { x: minIdx % safeW, y: Math.floor(minIdx / safeW) },
    maxPoint: { x: maxIdx % safeW, y: Math.floor(maxIdx / safeW) },
    pixelCount: tempsC.length,
  };
}

export function computeBoxStats(
  tempsC: Float32Array,
  width: number,
  height: number,
  box: BoxROI
): ThermalStats {
  const xStart = Math.max(0, Math.min(width - 1, Math.round(Math.min(box.x1, box.x2))));
  const xEnd = Math.max(0, Math.min(width - 1, Math.round(Math.max(box.x1, box.x2))));
  const yStart = Math.max(0, Math.min(height - 1, Math.round(Math.min(box.y1, box.y2))));
  const yEnd = Math.max(0, Math.min(height - 1, Math.round(Math.max(box.y1, box.y2))));

  let minC = Infinity;
  let maxC = -Infinity;
  let sum = 0;
  let count = 0;
  let minPoint = { x: xStart, y: yStart };
  let maxPoint = { x: xStart, y: yStart };

  for (let y = yStart; y <= yEnd; y++) {
    const rowOffset = y * width;
    for (let x = xStart; x <= xEnd; x++) {
      const t = tempsC[rowOffset + x];
      if (t < minC) {
        minC = t;
        minPoint = { x, y };
      }
      if (t > maxC) {
        maxC = t;
        maxPoint = { x, y };
      }
      sum += t;
      count++;
    }
  }

  if (count === 0) {
    return {
      minC: 0,
      maxC: 0,
      avgC: 0,
      stdDevC: 0,
      minPoint,
      maxPoint,
      pixelCount: 0,
    };
  }

  const avgC = sum / count;
  let sqDiff = 0;
  for (let y = yStart; y <= yEnd; y++) {
    const rowOffset = y * width;
    for (let x = xStart; x <= xEnd; x++) {
      const d = tempsC[rowOffset + x] - avgC;
      sqDiff += d * d;
    }
  }

  return {
    minC,
    maxC,
    avgC,
    stdDevC: Math.sqrt(sqDiff / count),
    minPoint,
    maxPoint,
    pixelCount: count,
  };
}

export function computeHistogram(
  tempsC: Float32Array,
  minC: number,
  maxC: number,
  binCount = 48
): HistogramBin[] {
  const safeMax = maxC <= minC ? minC + 1 : maxC;
  const step = (safeMax - minC) / binCount;
  const counts = new Uint32Array(binCount);

  for (let i = 0; i < tempsC.length; i++) {
    const idx = Math.max(0, Math.min(binCount - 1, Math.floor((tempsC[i] - minC) / step)));
    counts[idx]++;
  }

  let peak = 1;
  for (let b = 0; b < binCount; b++) {
    if (counts[b] > peak) peak = counts[b];
  }

  const bins: HistogramBin[] = [];
  for (let b = 0; b < binCount; b++) {
    bins.push({
      startC: minC + b * step,
      endC: minC + (b + 1) * step,
      count: counts[b],
      ratio: counts[b] / peak,
    });
  }
  return bins;
}

export function samplePixelTemp(
  tempsC: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number
): number {
  if (tempsC.length === 0 || width <= 0 || height <= 0) return 0;
  const ix = Math.max(0, Math.min(width - 1, Math.round(x)));
  const iy = Math.max(0, Math.min(height - 1, Math.round(y)));
  return tempsC[iy * width + ix] ?? 0;
}

export function sampleLineProfile(
  tempsC: Float32Array,
  width: number,
  height: number,
  line: LineProfile,
  maxSamples = 160
): LineSamplePoint[] {
  if (tempsC.length === 0 || width <= 0 || height <= 0) return [];
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  const totalDist = Math.hypot(dx, dy);
  const steps = Math.max(2, Math.min(maxSamples, Math.ceil(totalDist)));
  const points: LineSamplePoint[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const fx = line.x1 + dx * t;
    const fy = line.y1 + dy * t;
    // Bilinear interpolation
    const x0 = Math.max(0, Math.min(width - 1, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(height - 1, Math.floor(fy)));
    const x1 = Math.max(0, Math.min(width - 1, x0 + 1));
    const y1 = Math.max(0, Math.min(height - 1, y0 + 1));
    const wx = fx - x0;
    const wy = fy - y0;

    const v00 = tempsC[y0 * width + x0];
    const v10 = tempsC[y0 * width + x1];
    const v01 = tempsC[y1 * width + x0];
    const v11 = tempsC[y1 * width + x1];
    const tempC =
      v00 * (1 - wx) * (1 - wy) +
      v10 * wx * (1 - wy) +
      v01 * (1 - wx) * wy +
      v11 * wx * wy;

    points.push({
      index: i,
      distancePx: totalDist * t,
      x: fx,
      y: fy,
      tempC,
    });
  }
  return points;
}

export function rotateMatrix90(
  tempsC: Float32Array,
  visibleRgba: Uint8ClampedArray | null,
  width: number,
  height: number,
  clockwise: boolean
): {
  width: number;
  height: number;
  baseTempsC: Float32Array;
  visibleRgba: Uint8ClampedArray | null;
} {
  const newW = height;
  const newH = width;
  const nextTemps = new Float32Array(newW * newH);
  const nextVis = visibleRgba ? new Uint8ClampedArray(newW * newH * 4) : null;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = clockwise ? height - 1 - y : y;
      const ny = clockwise ? x : width - 1 - x;
      const srcIdx = y * width + x;
      const dstIdx = ny * newW + nx;
      nextTemps[dstIdx] = tempsC[srcIdx];
      if (nextVis && visibleRgba) {
        const s4 = srcIdx * 4;
        const d4 = dstIdx * 4;
        nextVis[d4] = visibleRgba[s4];
        nextVis[d4 + 1] = visibleRgba[s4 + 1];
        nextVis[d4 + 2] = visibleRgba[s4 + 2];
        nextVis[d4 + 3] = visibleRgba[s4 + 3];
      }
    }
  }

  return { width: newW, height: newH, baseTempsC: nextTemps, visibleRgba: nextVis };
}

export function flipMatrix(
  tempsC: Float32Array,
  visibleRgba: Uint8ClampedArray | null,
  width: number,
  height: number,
  axis: 'horizontal' | 'vertical'
): {
  baseTempsC: Float32Array;
  visibleRgba: Uint8ClampedArray | null;
} {
  const nextTemps = new Float32Array(width * height);
  const nextVis = visibleRgba ? new Uint8ClampedArray(width * height * 4) : null;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = axis === 'horizontal' ? width - 1 - x : x;
      const ny = axis === 'vertical' ? height - 1 - y : y;
      const srcIdx = y * width + x;
      const dstIdx = ny * width + nx;
      nextTemps[dstIdx] = tempsC[srcIdx];
      if (nextVis && visibleRgba) {
        const s4 = srcIdx * 4;
        const d4 = dstIdx * 4;
        nextVis[d4] = visibleRgba[s4];
        nextVis[d4 + 1] = visibleRgba[s4 + 1];
        nextVis[d4 + 2] = visibleRgba[s4 + 2];
        nextVis[d4 + 3] = visibleRgba[s4 + 3];
      }
    }
  }

  return { baseTempsC: nextTemps, visibleRgba: nextVis };
}

export function smoothMatrix(
  tempsC: Float32Array,
  width: number,
  height: number
): Float32Array {
  const out = new Float32Array(tempsC.length);
  const kernel = [1, 2, 1, 2, 4, 2, 1, 2, 1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      let wSum = 0;
      let k = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const sy = Math.max(0, Math.min(height - 1, y + ky));
        for (let kx = -1; kx <= 1; kx++) {
          const sx = Math.max(0, Math.min(width - 1, x + kx));
          const w = kernel[k++];
          acc += tempsC[sy * width + sx] * w;
          wSum += w;
        }
      }
      out[y * width + x] = acc / wSum;
    }
  }
  return out;
}

export function sharpenMatrix(
  tempsC: Float32Array,
  width: number,
  height: number,
  strength = 0.45
): Float32Array {
  const blurred = smoothMatrix(tempsC, width, height);
  const out = new Float32Array(tempsC.length);
  for (let i = 0; i < tempsC.length; i++) {
    out[i] = tempsC[i] + strength * (tempsC[i] - blurred[i]);
  }
  return out;
}

export function applyThermalBrush(
  tempsC: Float32Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  mode: 'offset' | 'target',
  valueC: number
): void {
  const r = Math.max(1, radius);
  const rSq = r * r;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(width - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(height - 1, Math.ceil(cy + r));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dSq = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (dSq > rSq) continue;
      // Smooth radial falloff
      const falloff = 0.5 * (1 + Math.cos((Math.PI * Math.sqrt(dSq)) / r));
      const idx = y * width + x;
      if (mode === 'offset') {
        tempsC[idx] += valueC * falloff;
      } else {
        tempsC[idx] = tempsC[idx] * (1 - falloff * 0.65) + valueC * (falloff * 0.65);
      }
    }
  }
}

export function createDefaultBoxROI(
  width: number,
  height: number,
  label = 'B1'
): BoxROI {
  const padX = Math.max(4, Math.round(width * 0.04));
  const padY = Math.max(4, Math.round(height * 0.04));
  return {
    id: `b-default-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    x1: padX,
    y1: padY,
    x2: Math.max(padX + 8, width - 1 - padX),
    y2: Math.max(padY + 8, height - 1 - padY),
    showHotColdPins: false,
  };
}

export function createCenterBoxROI(
  width: number,
  height: number,
  sizeRatio = 0.5,
  label = 'B1'
): BoxROI {
  const ratio = Math.max(0.15, Math.min(0.95, sizeRatio));
  const boxW = Math.max(8, Math.round(width * ratio));
  const boxH = Math.max(8, Math.round(height * ratio));
  const x1 = Math.max(0, Math.round((width - boxW) / 2));
  const y1 = Math.max(0, Math.round((height - boxH) / 2));
  const x2 = Math.min(width - 1, x1 + boxW);
  const y2 = Math.min(height - 1, y1 + boxH);
  return {
    id: `b-center-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    x1,
    y1,
    x2,
    y2,
    showHotColdPins: false,
  };
}
