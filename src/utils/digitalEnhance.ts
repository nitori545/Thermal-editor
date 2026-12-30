import { DigitalEnhanceConfig } from '../types/thermal';

export const DEFAULT_DIGITAL_ENHANCE: DigitalEnhanceConfig = {
  auto: true,
  brightness: 0,
  contrast: 1.0,
};

export interface DigitalLuminanceStats {
  avgLum: number;
  p02: number;
  p50: number;
  p98: number;
  isTooDark: boolean;
  isLowContrast: boolean;
}

/**
 * Analyzes visible-light image luminance distribution (Rec. 601)
 * to detect underexposed / dark or low-contrast digital images.
 */
export function analyzeDigitalLuminance(rgba: Uint8ClampedArray): DigitalLuminanceStats {
  const hist = new Uint32Array(256);
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount === 0) {
    return { avgLum: 128, p02: 0, p50: 128, p98: 255, isTooDark: false, isLowContrast: false };
  }

  let sum = 0;
  // Subsample stride for ultra-fast analysis on large frames while staying exact on typical <= 640x480
  const stride = pixelCount > 120000 ? 2 : 1;
  let sampledCount = 0;

  for (let i = 0; i < pixelCount; i += stride) {
    const p4 = i * 4;
    const lum = Math.round(
      0.299 * rgba[p4] + 0.587 * rgba[p4 + 1] + 0.114 * rgba[p4 + 2]
    );
    const clamped = lum < 0 ? 0 : lum > 255 ? 255 : lum;
    hist[clamped]++;
    sum += clamped;
    sampledCount++;
  }

  const avgLum = sum / Math.max(1, sampledCount);
  const t02 = sampledCount * 0.02;
  const t50 = sampledCount * 0.5;
  const t98 = sampledCount * 0.98;

  let acc = 0;
  let p02 = 0;
  let p50 = 128;
  let p98 = 255;
  let got02 = false;
  let got50 = false;

  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (!got02 && acc >= t02) {
      p02 = b;
      got02 = true;
    }
    if (!got50 && acc >= t50) {
      p50 = b;
      got50 = true;
    }
    if (acc >= t98) {
      p98 = b;
      break;
    }
  }

  // Digital image is considered too dark if average luminance < 92 or 98th percentile < 155
  const isTooDark = avgLum < 92 || p98 < 155 || p50 < 78;
  const isLowContrast = p98 - p02 < 95;

  return { avgLum, p02, p50, p98, isTooDark, isLowContrast };
}

/**
 * Enhances a digital visible RGBA buffer using adaptive gamma lift + percentile contrast stretch
 * when the image is detected as too dark (plus any manual brightness/contrast adjustments).
 */
export function getEnhancedDigitalRgba(
  visibleRgba: Uint8ClampedArray | null,
  config: DigitalEnhanceConfig
): { rgba: Uint8ClampedArray | null; stats: DigitalLuminanceStats | null; didAutoEnhance: boolean } {
  if (!visibleRgba) {
    return { rgba: null, stats: null, didAutoEnhance: false };
  }

  const stats = analyzeDigitalLuminance(visibleRgba);
  const hasManual =
    Math.abs(config.brightness) > 0.5 || Math.abs(config.contrast - 1.0) > 0.01;
  const shouldAuto = config.auto && (stats.isTooDark || stats.isLowContrast);

  if (!shouldAuto && !hasManual) {
    return { rgba: visibleRgba, stats, didAutoEnhance: false };
  }

  // Compute adaptive parameters when auto-enhancing a dark/flat digital frame
  let lo = 0;
  let hi = 255;
  let gamma = 1.0;
  let autoBrightness = 0;

  if (shouldAuto) {
    lo = stats.p02;
    hi = Math.max(lo + 28, stats.p98);

    if (stats.isTooDark) {
      // Lift shadows smoothly: darker images get stronger gamma lift (0.46 .. 0.82)
      const darknessRatio = Math.max(0, Math.min(1, (96 - stats.avgLum) / 76));
      gamma = 0.82 - darknessRatio * 0.36;
      autoBrightness = Math.round(darknessRatio * 14);
    }
  }

  const span = Math.max(1, hi - lo);
  const lut = new Uint8ClampedArray(256);

  for (let i = 0; i < 256; i++) {
    // 1. Percentile stretch
    let norm = (i - lo) / span;
    if (norm < 0) norm = 0;
    else if (norm > 1) norm = 1;

    // 2. Adaptive gamma lift for dark images
    if (gamma !== 1.0) {
      norm = Math.pow(norm, gamma);
    }

    let val = norm * 255 + autoBrightness;

    // 3. Apply manual contrast around midpoint 128 + manual brightness
    if (hasManual) {
      val = (val - 128) * config.contrast + 128 + config.brightness;
    }

    lut[i] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
  }

  const out = new Uint8ClampedArray(visibleRgba.length);
  for (let i = 0; i < visibleRgba.length; i += 4) {
    out[i] = lut[visibleRgba[i]];
    out[i + 1] = lut[visibleRgba[i + 1]];
    out[i + 2] = lut[visibleRgba[i + 2]];
    out[i + 3] = visibleRgba[i + 3];
  }

  return { rgba: out, stats, didAutoEnhance: shouldAuto };
}
