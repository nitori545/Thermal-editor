export type ThermalUnit = 'C' | 'F' | 'K';

export type PaletteId =
  | 'ironbow'
  | 'rainbow'
  | 'high_contrast'
  | 'white_hot'
  | 'black_hot'
  | 'amber'
  | 'cold_hot';

export type ToolMode = 'probe' | 'spot' | 'box' | 'line' | 'brush';

export type FusionMode = 'thermal' | 'fusion' | 'pip' | 'visible' | 'compare' | 'split';

export type AnalysisTab = 'histogram' | 'profile' | 'measurements';

export interface RadiometricParams {
  /** Surface emissivity (0.10 to 1.00) */
  emissivity: number;
  /** Reflected background temperature in °C */
  reflectedTempC: number;
  /** Ambient air temperature in °C */
  ambientTempC: number;
  /** Relative humidity percentage (1 to 100) */
  humidityPct: number;
  /** Target distance in meters */
  distanceM: number;
  /** Atmospheric transmission coefficient (0.50 to 1.00) */
  transmission: number;
}

export interface AlarmConfig {
  highEnabled: boolean;
  highThresholdC: number;
  lowEnabled: boolean;
  lowThresholdC: number;
  isothermEnabled: boolean;
  isothermCenterC: number;
  isothermBandwidthC: number;
}

export interface SpotMarker {
  id: string;
  label: string;
  x: number;
  y: number;
  emissivityOverride?: number;
}

export interface BoxROI {
  id: string;
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  showHotColdPins: boolean;
}

export interface LineProfile {
  id: string;
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface BrushConfig {
  radius: number;
  mode: 'offset' | 'target';
  deltaC: number;
  targetC: number;
}

export interface ThermalStats {
  minC: number;
  maxC: number;
  avgC: number;
  stdDevC: number;
  minPoint: { x: number; y: number };
  maxPoint: { x: number; y: number };
  pixelCount: number;
}

export interface HistogramBin {
  startC: number;
  endC: number;
  count: number;
  ratio: number;
}

export interface LineSamplePoint {
  index: number;
  distancePx: number;
  x: number;
  y: number;
  tempC: number;
}

export interface ThermalDocument {
  id: string;
  name: string;
  cameraModel: string;
  capturedAt: string;
  width: number;
  height: number;
  /** Base apparent radiometric temperatures in °C assuming emissivity=1.0, transmission=1.0 */
  baseTempsC: Float32Array;
  /** Optional visible-light RGB image data (width * height * 4) for IR-Fusion */
  visibleRgba: Uint8ClampedArray | null;
  /** Baseline emissivity at capture */
  referenceEmissivity: number;
  notes: string;
}

export interface EmissivityPreset {
  id: string;
  label: string;
  emissivity: number;
}

export interface DigitalEnhanceConfig {
  auto: boolean;
  brightness: number; // -50 to +100
  contrast: number;   // 0.5 to 2.2
}

export interface WorkspaceItem {
  id: string;
  fileName: string;
  sourceFormat: 'is2' | 'image' | 'csv' | 'sample';
  doc: ThermalDocument;
  params: RadiometricParams;
  paletteId: PaletteId;
  autoScale: boolean;
  spanMinC: number;
  spanMaxC: number;
  fusionMode: FusionMode;
  fusionAlpha: number;
  digitalEnhance: DigitalEnhanceConfig;
  alarms: AlarmConfig;
  spots: SpotMarker[];
  boxes: BoxROI[];
  lines: LineProfile[];
}

