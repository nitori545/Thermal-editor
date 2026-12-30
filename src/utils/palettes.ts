import { PaletteId } from '../types/thermal';

export interface PaletteDefinition {
  id: PaletteId;
  name: string;
  lut: Uint8Array; // 256 * 3 RGB bytes
  cssGradient: string;
}

type ColorStop = [number, number, number, number]; // [pos 0..1, r, g, b]

function buildLut(stops: ColorStop[]): Uint8Array {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let left = stops[0];
    let right = stops[stops.length - 1];
    for (let s = 0; s < stops.length - 1; s++) {
      if (t >= stops[s][0] && t <= stops[s + 1][0]) {
        left = stops[s];
        right = stops[s + 1];
        break;
      }
    }
    const span = right[0] - left[0];
    const frac = span <= 0 ? 0 : (t - left[0]) / span;
    lut[i * 3] = Math.round(left[1] + (right[1] - left[1]) * frac);
    lut[i * 3 + 1] = Math.round(left[2] + (right[2] - left[2]) * frac);
    lut[i * 3 + 2] = Math.round(left[3] + (right[3] - left[3]) * frac);
  }
  return lut;
}

function buildCssGradient(stops: ColorStop[], direction = 'to right'): string {
  const parts = stops.map(
    ([pos, r, g, b]) => `rgb(${r}, ${g}, ${b}) ${(pos * 100).toFixed(1)}%`
  );
  return `linear-gradient(${direction}, ${parts.join(', ')})`;
}

const IRONBOW_STOPS: ColorStop[] = [
  [0.0, 12, 8, 28],
  [0.16, 48, 12, 92],
  [0.34, 124, 24, 134],
  [0.52, 196, 48, 92],
  [0.68, 238, 108, 32],
  [0.84, 252, 192, 42],
  [1.0, 255, 254, 232],
];

const RAINBOW_STOPS: ColorStop[] = [
  [0.0, 18, 32, 128],
  [0.2, 16, 112, 224],
  [0.4, 20, 196, 176],
  [0.58, 120, 218, 64],
  [0.76, 248, 214, 34],
  [0.9, 242, 92, 24],
  [1.0, 232, 24, 42],
];

const HIGH_CONTRAST_STOPS: ColorStop[] = [
  [0.0, 10, 10, 30],
  [0.12, 40, 20, 170],
  [0.26, 0, 180, 245],
  [0.42, 24, 200, 72],
  [0.58, 250, 235, 20],
  [0.74, 255, 110, 10],
  [0.88, 225, 15, 45],
  [1.0, 255, 255, 255],
];

const WHITE_HOT_STOPS: ColorStop[] = [
  [0.0, 10, 12, 16],
  [0.5, 128, 132, 138],
  [1.0, 252, 252, 254],
];

const BLACK_HOT_STOPS: ColorStop[] = [
  [0.0, 252, 252, 254],
  [0.5, 128, 132, 138],
  [1.0, 10, 12, 16],
];

const AMBER_STOPS: ColorStop[] = [
  [0.0, 14, 10, 8],
  [0.28, 78, 32, 10],
  [0.56, 168, 78, 14],
  [0.82, 242, 158, 28],
  [1.0, 255, 246, 196],
];

const COLD_HOT_STOPS: ColorStop[] = [
  [0.0, 20, 78, 216],
  [0.25, 56, 189, 248],
  [0.5, 226, 232, 240],
  [0.75, 251, 146, 60],
  [1.0, 220, 38, 38],
];

export const PALETTES: Record<PaletteId, PaletteDefinition> = {
  ironbow: {
    id: 'ironbow',
    name: 'Ironbow',
    lut: buildLut(IRONBOW_STOPS),
    cssGradient: buildCssGradient(IRONBOW_STOPS),
  },
  rainbow: {
    id: 'rainbow',
    name: 'Rainbow',
    lut: buildLut(RAINBOW_STOPS),
    cssGradient: buildCssGradient(RAINBOW_STOPS),
  },
  high_contrast: {
    id: 'high_contrast',
    name: 'Ultra Contrast',
    lut: buildLut(HIGH_CONTRAST_STOPS),
    cssGradient: buildCssGradient(HIGH_CONTRAST_STOPS),
  },
  white_hot: {
    id: 'white_hot',
    name: 'Grayscale (White Hot)',
    lut: buildLut(WHITE_HOT_STOPS),
    cssGradient: buildCssGradient(WHITE_HOT_STOPS),
  },
  black_hot: {
    id: 'black_hot',
    name: 'Grayscale (Black Hot)',
    lut: buildLut(BLACK_HOT_STOPS),
    cssGradient: buildCssGradient(BLACK_HOT_STOPS),
  },
  amber: {
    id: 'amber',
    name: 'Amber',
    lut: buildLut(AMBER_STOPS),
    cssGradient: buildCssGradient(AMBER_STOPS),
  },
  cold_hot: {
    id: 'cold_hot',
    name: 'Blue-Red',
    lut: buildLut(COLD_HOT_STOPS),
    cssGradient: buildCssGradient(COLD_HOT_STOPS),
  },
};

export const PALETTE_LIST: PaletteDefinition[] = Object.values(PALETTES);

export function getVerticalCssGradient(id: PaletteId): string {
  const stopsMap: Record<PaletteId, ColorStop[]> = {
    ironbow: IRONBOW_STOPS,
    rainbow: RAINBOW_STOPS,
    high_contrast: HIGH_CONTRAST_STOPS,
    white_hot: WHITE_HOT_STOPS,
    black_hot: BLACK_HOT_STOPS,
    amber: AMBER_STOPS,
    cold_hot: COLD_HOT_STOPS,
  };
  return buildCssGradient(stopsMap[id], 'to top');
}
