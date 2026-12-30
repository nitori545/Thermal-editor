import JSZip from 'jszip';
import {
  AlarmConfig,
  BoxROI,
  DigitalEnhanceConfig,
  FusionMode,
  LineProfile,
  PaletteId,
  RadiometricParams,
  SpotMarker,
  ThermalDocument,
  ThermalStats,
  ThermalUnit,
  WorkspaceItem,
} from '../types/thermal';
import { getEnhancedDigitalRgba } from './digitalEnhance';
import { PALETTES } from './palettes';
import {
  computeBoxStats,
  computeCalibratedMatrix,
  computeFrameStats,
  DEFAULT_RADIOMETRIC_PARAMS,
  formatTemp,
  samplePixelTemp,
} from './radiometry';

export interface ParsedIs2Result {
  doc: ThermalDocument;
  params: RadiometricParams;
  paletteId?: PaletteId;
  spanMinC?: number;
  spanMaxC?: number;
  autoScale?: boolean;
  fusionMode?: FusionMode;
  fusionAlpha?: number;
  digitalEnhance?: DigitalEnhanceConfig;
  alarms?: AlarmConfig;
  spots?: SpotMarker[];
  boxes?: BoxROI[];
  lines?: LineProfile[];
}

interface StudioIs2Manifest {
  schema: 'fluke-thermal-studio/is2-v1';
  name: string;
  cameraModel: string;
  capturedAt: string;
  width: number;
  height: number;
  referenceEmissivity: number;
  notes: string;
  params: RadiometricParams;
  paletteId: PaletteId;
  autoScale: boolean;
  spanMinC: number;
  spanMaxC: number;
  fusionMode: FusionMode;
  fusionAlpha: number;
  digitalEnhance?: DigitalEnhanceConfig;
  alarms: AlarmConfig;
  spots: SpotMarker[];
  boxes: BoxROI[];
  lines: LineProfile[];
}

const KNOWN_RESOLUTIONS: [number, number][] = [
  [640, 480],
  [480, 360],
  [384, 288],
  [320, 240],
  [240, 180],
  [200, 150],
  [160, 120],
  [120, 90],
  [80, 60],
];

async function decodeImageBlobToRgba(
  blob: Blob,
  targetW?: number,
  targetH?: number
): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode embedded visible image.'));
      el.src = url;
    });
    const w = targetW || img.width;
    const h = targetH || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    return { width: w, height: h, rgba: new Uint8ClampedArray(data.data) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function extractXmlValue(xml: string, tags: string[]): string | null {
  for (const tag of tags) {
    // Match <Tag>value</Tag> or <Tag Value="value"/>
    const elemRe = new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`, 'i');
    const elemMatch = xml.match(elemRe);
    if (elemMatch && elemMatch[1]) return elemMatch[1].trim();

    const attrRe = new RegExp(`\\b${tag}\\s*=\\s*["']([^"']+)["']`, 'i');
    const attrMatch = xml.match(attrRe);
    if (attrMatch && attrMatch[1]) return attrMatch[1].trim();
  }
  return null;
}

function extractXmlNumber(xml: string, tags: string[]): number | null {
  const raw = extractXmlValue(xml, tags);
  if (raw === null) return null;
  const num = Number.parseFloat(raw);
  return Number.isFinite(num) ? num : null;
}

function inferDimensionsFromByteLength(byteLength: number): [number, number] | null {
  for (const [w, h] of KNOWN_RESOLUTIONS) {
    if (byteLength === w * h * 2 || byteLength === w * h * 4) {
      return [w, h];
    }
  }
  // Check common header offsets (e.g. 4, 8, 12, 16, 32, 64, 128, 256 bytes)
  for (const [w, h] of KNOWN_RESOLUTIONS) {
    const u16Bytes = w * h * 2;
    if (byteLength > u16Bytes && byteLength - u16Bytes <= 512) {
      return [w, h];
    }
  }
  return null;
}

function decodeRawU16ToCelsius(
  view: DataView,
  byteOffset: number,
  count: number,
  hints: {
    slope?: number | null;
    offset?: number | null;
    minTempC?: number | null;
    maxTempC?: number | null;
  }
): Float32Array {
  const out = new Float32Array(count);
  let rawMin = Infinity;
  let rawMax = -Infinity;
  const rawArr = new Uint16Array(count);

  for (let i = 0; i < count; i++) {
    const v = view.getUint16(byteOffset + i * 2, true);
    rawArr[i] = v;
    if (v < rawMin) rawMin = v;
    if (v > rawMax) rawMax = v;
  }

  // 1. Explicit linear slope + offset
  if (
    hints.slope !== null &&
    hints.slope !== undefined &&
    hints.offset !== null &&
    hints.offset !== undefined
  ) {
    for (let i = 0; i < count; i++) {
      let c = rawArr[i] * hints.slope + hints.offset;
      if (c > 200 && hints.offset >= -10) c -= 273.15;
      out[i] = c;
    }
    return out;
  }

  // 2. Explicit min/max calibration bounds from XML metadata
  if (
    hints.minTempC !== null &&
    hints.minTempC !== undefined &&
    hints.maxTempC !== null &&
    hints.maxTempC !== undefined &&
    rawMax > rawMin
  ) {
    const span = hints.maxTempC - hints.minTempC;
    const denom = rawMax - rawMin;
    for (let i = 0; i < count; i++) {
      out[i] = hints.minTempC + ((rawArr[i] - rawMin) / denom) * span;
    }
    return out;
  }

  // 3. Centikelvin (e.g., 27315..42000 -> 0°C..147°C)
  if (rawMin >= 22000 && rawMax <= 65000) {
    for (let i = 0; i < count; i++) {
      out[i] = rawArr[i] * 0.01 - 273.15;
    }
    return out;
  }

  // 4. Decikelvin (e.g., 2200..6500 -> -53°C..376°C)
  if (rawMin >= 2200 && rawMax <= 6500) {
    for (let i = 0; i < count; i++) {
      out[i] = rawArr[i] * 0.1 - 273.15;
    }
    return out;
  }

  // 5. Fallback linear mapping to typical industrial inspection span (18°C..85°C)
  const denom = Math.max(1, rawMax - rawMin);
  for (let i = 0; i < count; i++) {
    out[i] = 18 + ((rawArr[i] - rawMin) / denom) * 67;
  }
  return out;
}

function findEmbeddedJpegRange(bytes: Uint8Array): [number, number] | null {
  for (let i = 0; i < bytes.length - 4; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      for (let j = i + 4; j < bytes.length - 1; j++) {
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          if (j - i > 2048) {
            return [i, j + 2];
          }
          break;
        }
      }
    }
  }
  return null;
}

/**
 * Parses both modern ZIP-based Fluke .is2 containers and legacy monolithic binary .is2 files.
 */
export async function parseIs2File(file: File): Promise<ParsedIs2Result> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const baseName = file.name.replace(/\.is2$/i, '');

  const isZip =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05);

  if (isZip) {
    const zip = await JSZip.loadAsync(buffer);
    const entries = Object.values(zip.files).filter((f) => !f.dir);

    // 1. Check for Fluke Thermal Studio native lossless manifest
    const studioManifestFile = zip.file('studio_manifest.json');
    const studioF32File = zip.file('thermal_f32.bin');
    if (studioManifestFile && studioF32File) {
      const manifest: StudioIs2Manifest = JSON.parse(await studioManifestFile.async('string'));
      const f32Buf = await studioF32File.async('arraybuffer');
      const baseTempsC = new Float32Array(f32Buf);

      let visibleRgba: Uint8ClampedArray | null = null;
      const visEntry = zip.file('visible.png');
      if (visEntry) {
        const visBlob = await visEntry.async('blob');
        const decoded = await decodeImageBlobToRgba(visBlob, manifest.width, manifest.height);
        visibleRgba = decoded.rgba;
      }

      return {
        doc: {
          id: `is2-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: manifest.name || baseName,
          cameraModel: manifest.cameraModel || 'Fluke .is2 Container',
          capturedAt: manifest.capturedAt || new Date().toISOString().slice(0, 19).replace('T', ' '),
          width: manifest.width,
          height: manifest.height,
          baseTempsC,
          visibleRgba,
          referenceEmissivity: manifest.referenceEmissivity ?? 0.95,
          notes: manifest.notes || '',
        },
        params: manifest.params || { ...DEFAULT_RADIOMETRIC_PARAMS },
        paletteId: manifest.paletteId,
        autoScale: manifest.autoScale,
        spanMinC: manifest.spanMinC,
        spanMaxC: manifest.spanMaxC,
        fusionMode: manifest.fusionMode,
        fusionAlpha: manifest.fusionAlpha,
        digitalEnhance: manifest.digitalEnhance,
        alarms: manifest.alarms,
        spots: manifest.spots,
        boxes: manifest.boxes,
        lines: manifest.lines,
      };
    }

    // 2. Standard Fluke SmartView / Connect ZIP-based .is2 archive
    let combinedXml = '';
    for (const entry of entries) {
      if (/\.(xml|txt|json)$/i.test(entry.name)) {
        combinedXml += '\n' + (await entry.async('string'));
      }
    }

    const cameraModel =
      extractXmlValue(combinedXml, ['CameraModel', 'Model', 'InstrumentModel', 'DeviceName']) ||
      'Fluke Ti-Series (.is2)';
    const capturedAt =
      extractXmlValue(combinedXml, ['CaptureTime', 'DateTime', 'Timestamp', 'CreateTime']) ||
      new Date(file.lastModified).toISOString().slice(0, 19).replace('T', ' ');
    const emissivity = extractXmlNumber(combinedXml, ['Emissivity', 'EmissivityValue']) ?? 0.95;
    const reflectedTempC =
      extractXmlNumber(combinedXml, [
        'ReflectedTemperature',
        'BackgroundTemperature',
        'BgTemp',
        'ReflectedTemp',
      ]) ?? 22.0;
    const ambientTempC =
      extractXmlNumber(combinedXml, ['AmbientTemperature', 'AirTemperature']) ?? 22.0;
    const humidityPct =
      extractXmlNumber(combinedXml, ['RelativeHumidity', 'Humidity']) ?? 45;
    const distanceM = extractXmlNumber(combinedXml, ['Distance', 'ObjectDistance']) ?? 1.5;
    const transmission =
      extractXmlNumber(combinedXml, ['Transmission', 'AtmosphericTransmission']) ?? 0.99;

    const xmlW = extractXmlNumber(combinedXml, ['ImageWidth', 'IRWidth', 'Width', 'Cols']);
    const xmlH = extractXmlNumber(combinedXml, ['ImageHeight', 'IRHeight', 'Height', 'Rows']);
    const slope = extractXmlNumber(combinedXml, ['Slope', 'Scale', 'Gain']);
    const offset = extractXmlNumber(combinedXml, ['Offset', 'ZeroOffset']);
    const minTempC = extractXmlNumber(combinedXml, ['MinTemp', 'MinTemperature', 'TempMin']);
    const maxTempC = extractXmlNumber(combinedXml, ['MaxTemp', 'MaxTemperature', 'TempMax']);

    // Extract largest visual-light image inside the .is2 ZIP
    const imageEntries = entries
      .filter((e) => /\.(jpe?g|png|bmp)$/i.test(e.name) && !/thumb|ir/i.test(e.name))
      .sort((a, b) => a.name.length - b.name.length);
    const fallbackImgEntries = entries.filter((e) => /\.(jpe?g|png)$/i.test(e.name));
    const chosenVisEntry = imageEntries[0] || fallbackImgEntries[0] || null;

    // Locate radiometric binary entry
    const binaryEntries = entries.filter(
      (e) =>
        !/\.(xml|txt|json|jpe?g|png|bmp|wav|mp3)$/i.test(e.name) &&
        (/ir|thermo|rad|data|raw|bin|frame/i.test(e.name) || !e.name.includes('.'))
    );

    let width = xmlW && xmlW >= 32 ? Math.round(xmlW) : 0;
    let height = xmlH && xmlH >= 32 ? Math.round(xmlH) : 0;
    let baseTempsC: Float32Array | null = null;

    for (const binEntry of binaryEntries) {
      const binBuf = await binEntry.async('arraybuffer');
      const len = binBuf.byteLength;
      if (width > 0 && height > 0) {
        if (len === width * height * 4) {
          baseTempsC = new Float32Array(binBuf);
          break;
        }
        if (len >= width * height * 2 && len - width * height * 2 <= 1024) {
          const headerOffset = len - width * height * 2;
          baseTempsC = decodeRawU16ToCelsius(
            new DataView(binBuf),
            headerOffset,
            width * height,
            { slope, offset, minTempC, maxTempC }
          );
          break;
        }
      } else {
        const inferred = inferDimensionsFromByteLength(len);
        if (inferred) {
          width = inferred[0];
          height = inferred[1];
          if (len === width * height * 4) {
            baseTempsC = new Float32Array(binBuf);
          } else {
            const headerOffset = len - width * height * 2;
            baseTempsC = decodeRawU16ToCelsius(
              new DataView(binBuf),
              headerOffset,
              width * height,
              { slope, offset, minTempC, maxTempC }
            );
          }
          break;
        }
      }
    }

    let visibleRgba: Uint8ClampedArray | null = null;
    if (chosenVisEntry) {
      const visBlob = await chosenVisEntry.async('blob');
      const decoded = await decodeImageBlobToRgba(
        visBlob,
        width > 0 ? width : undefined,
        height > 0 ? height : undefined
      );
      if (width === 0 || height === 0) {
        width = Math.min(480, decoded.width);
        height = Math.round((width / decoded.width) * decoded.height);
        const rescaled = await decodeImageBlobToRgba(visBlob, width, height);
        visibleRgba = rescaled.rgba;
      } else {
        visibleRgba = decoded.rgba;
      }
    }

    // Fallback if archive only contained thermal/visual preview image without standard raw binary
    if (!baseTempsC && visibleRgba && width > 0 && height > 0) {
      baseTempsC = new Float32Array(width * height);
      const lo = minTempC ?? 18;
      const hi = maxTempC ?? 88;
      for (let i = 0; i < baseTempsC.length; i++) {
        const lum =
          (0.299 * visibleRgba[i * 4] +
            0.587 * visibleRgba[i * 4 + 1] +
            0.114 * visibleRgba[i * 4 + 2]) /
          255;
        baseTempsC[i] = lo + lum * (hi - lo);
      }
    }

    if (!baseTempsC || width === 0 || height === 0) {
      throw new Error(`Could not locate a radiometric thermal matrix inside ${file.name}.`);
    }

    return {
      doc: {
        id: `is2-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: baseName,
        cameraModel,
        capturedAt,
        width,
        height,
        baseTempsC,
        visibleRgba,
        referenceEmissivity: Math.max(0.1, Math.min(1, emissivity)),
        notes: `Imported Fluke .is2 archive (${entries.length} entries, ${width}×${height}).`,
      },
      params: {
        emissivity: Math.max(0.1, Math.min(1, emissivity)),
        reflectedTempC,
        ambientTempC,
        humidityPct,
        distanceM,
        transmission,
      },
    };
  }

  // Case B: Legacy Monolithic Binary .is2 Stream
  const jpegRange = findEmbeddedJpegRange(bytes);
  let visibleRgba: Uint8ClampedArray | null = null;
  let width = 320;
  let height = 240;

  // Attempt to match a known FPA array size before/after embedded JPEG
  let arrayOffset = -1;
  for (const [w, h] of KNOWN_RESOLUTIONS) {
    const needed = w * h * 2;
    if (bytes.length > needed + 64) {
      width = w;
      height = h;
      arrayOffset = bytes.length - needed;
      break;
    }
  }

  if (jpegRange) {
    const jpgBlob = new Blob([bytes.slice(jpegRange[0], jpegRange[1])], { type: 'image/jpeg' });
    const decoded = await decodeImageBlobToRgba(jpgBlob, width, height);
    visibleRgba = decoded.rgba;
  }

  let baseTempsC: Float32Array;
  if (arrayOffset >= 0) {
    baseTempsC = decodeRawU16ToCelsius(new DataView(buffer), arrayOffset, width * height, {});
  } else if (visibleRgba) {
    baseTempsC = new Float32Array(width * height);
    for (let i = 0; i < baseTempsC.length; i++) {
      const lum =
        (0.299 * visibleRgba[i * 4] +
          0.587 * visibleRgba[i * 4 + 1] +
          0.114 * visibleRgba[i * 4 + 2]) /
        255;
      baseTempsC[i] = 20 + lum * 65;
    }
  } else {
    throw new Error(`Unsupported or unrecognized legacy .is2 binary structure in ${file.name}.`);
  }

  return {
    doc: {
      id: `is2-legacy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: baseName,
      cameraModel: 'Fluke Legacy .is2 Binary',
      capturedAt: new Date(file.lastModified).toISOString().slice(0, 19).replace('T', ' '),
      width,
      height,
      baseTempsC,
      visibleRgba,
      referenceEmissivity: 0.95,
      notes: `Imported legacy binary .is2 (${width}×${height}).`,
    },
    params: { ...DEFAULT_RADIOMETRIC_PARAMS },
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderRgbaToPngBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(new Blob());
  const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(imgData, 0, 0);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || new Blob()), 'image/png');
  });
}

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
  fusionAlpha: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const lut = PALETTES[paletteId].lut;
  const denom = Math.max(0.001, spanMaxC - spanMinC);

  const pipX0 = Math.round(width * 0.17);
  const pipX1 = Math.round(width * 0.83);
  const pipY0 = Math.round(height * 0.17);
  const pipY1 = Math.round(height * 0.83);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      const t = tempsC[i];
      const norm = Math.max(0, Math.min(1, (t - spanMinC) / denom));
      const lutIdx = Math.round(norm * 255) * 3;
      let irR = lut[lutIdx];
      let irG = lut[lutIdx + 1];
      let irB = lut[lutIdx + 2];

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
        Math.abs(t - alarms.isothermCenterC) <= alarms.isothermBandwidthC / 2
      ) {
        irR = 34;
        irG = 211;
        irB = 110;
      }

      let r = irR;
      let g = irG;
      let b = irB;

      if (visibleRgba) {
        const v4 = i * 4;
        const vr = visibleRgba[v4];
        const vg = visibleRgba[v4 + 1];
        const vb = visibleRgba[v4 + 2];

        if (fusionMode === 'visible') {
          r = vr;
          g = vg;
          b = vb;
        } else if (fusionMode === 'fusion') {
          r = Math.round(vr * (1 - fusionAlpha) + irR * fusionAlpha);
          g = Math.round(vg * (1 - fusionAlpha) + irG * fusionAlpha);
          b = Math.round(vb * (1 - fusionAlpha) + irB * fusionAlpha);
        } else if (fusionMode === 'pip') {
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
 * Builds a valid ZIP-based .is2 radiometric file containing Fluke XML metadata,
 * studio_manifest.json, float32 & centikelvin uint16 thermal arrays, visible layer, and preview PNG.
 */
export async function buildIs2Blob(item: WorkspaceItem): Promise<Blob> {
  const { doc, params, paletteId, autoScale, spanMinC, spanMaxC, fusionMode, fusionAlpha, digitalEnhance, alarms, spots, boxes, lines } =
    item;
  const calibrated = computeCalibratedMatrix(doc.baseTempsC, doc.referenceEmissivity, params);
  const stats = computeFrameStats(calibrated, doc.width, doc.height);

  const zip = new JSZip();

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<FlukeThermogram>
  <CameraModel>${escapeXml(doc.cameraModel)}</CameraModel>
  <CaptureTime>${escapeXml(doc.capturedAt)}</CaptureTime>
  <ImageWidth>${doc.width}</ImageWidth>
  <ImageHeight>${doc.height}</ImageHeight>
  <Emissivity>${params.emissivity.toFixed(3)}</Emissivity>
  <ReflectedTemperature>${params.reflectedTempC.toFixed(2)}</ReflectedTemperature>
  <AmbientTemperature>${params.ambientTempC.toFixed(2)}</AmbientTemperature>
  <RelativeHumidity>${params.humidityPct.toFixed(1)}</RelativeHumidity>
  <Distance>${params.distanceM.toFixed(2)}</Distance>
  <Transmission>${params.transmission.toFixed(4)}</Transmission>
  <MinTemp>${stats.minC.toFixed(2)}</MinTemp>
  <MaxTemp>${stats.maxC.toFixed(2)}</MaxTemp>
</FlukeThermogram>`;
  zip.file('Metadata.xml', xml);

  const manifest: StudioIs2Manifest = {
    schema: 'fluke-thermal-studio/is2-v1',
    name: doc.name,
    cameraModel: doc.cameraModel,
    capturedAt: doc.capturedAt,
    width: doc.width,
    height: doc.height,
    referenceEmissivity: doc.referenceEmissivity,
    notes: doc.notes,
    params,
    paletteId,
    autoScale,
    spanMinC: autoScale ? stats.minC : spanMinC,
    spanMaxC: autoScale ? stats.maxC : spanMaxC,
    fusionMode,
    fusionAlpha,
    digitalEnhance,
    alarms,
    spots,
    boxes,
    lines,
  };
  zip.file('studio_manifest.json', JSON.stringify(manifest, null, 2));

  // Lossless float32 radiometric matrix
  zip.file('thermal_f32.bin', new Float32Array(doc.baseTempsC).buffer);

  // Standard centikelvin uint16 array for external SmartView-style compatibility
  const u16 = new Uint16Array(calibrated.length);
  for (let i = 0; i < calibrated.length; i++) {
    u16[i] = Math.max(0, Math.min(65535, Math.round((calibrated[i] + 273.15) * 100)));
  }
  zip.file('thermal_u16.bin', u16.buffer);

  if (doc.visibleRgba) {
    const visBlob = await renderRgbaToPngBlob(doc.visibleRgba, doc.width, doc.height);
    zip.file('visible.png', visBlob);
  }

  const effMin = autoScale ? stats.minC : spanMinC;
  const effMax = autoScale ? stats.maxC : spanMaxC;
  const enhancedVis = getEnhancedDigitalRgba(doc.visibleRgba, digitalEnhance).rgba;
  const irRgba = renderThermalRgba(
    calibrated,
    doc.width,
    doc.height,
    paletteId,
    effMin,
    effMax,
    alarms,
    enhancedVis,
    fusionMode,
    fusionAlpha
  );
  const irBlob = await renderRgbaToPngBlob(irRgba, doc.width, doc.height);
  zip.file('preview_ir.png', irBlob);

  return zip.generateAsync({ type: 'blob' });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Unpacks a .zip archive into virtual File objects for batch import.
 * If the archive contains .is2 containers (such as a Fluke batch archive or inspection bundle),
 * prioritizes those .is2 files to avoid duplicating preview PNGs.
 */
export async function extractThermalFilesFromZip(zipFile: File): Promise<File[]> {
  const buffer = await zipFile.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const validEntries = Object.values(zip.files).filter(
    (entry) =>
      !entry.dir &&
      !entry.name.startsWith('__MACOSX/') &&
      !entry.name.split('/').some((seg) => seg.startsWith('.'))
  );

  const is2Entries = validEntries.filter((e) => /\.is2$/i.test(e.name));
  const targetEntries =
    is2Entries.length > 0
      ? is2Entries
      : validEntries.filter((e) => /\.(csv|png|jpe?g|webp)$/i.test(e.name));

  const extracted: File[] = [];
  for (const entry of targetEntries) {
    const blob = await entry.async('blob');
    const baseName = entry.name.split('/').pop() || entry.name;
    const lower = baseName.toLowerCase();
    const mime = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
      ? 'image/jpeg'
      : lower.endsWith('.webp')
      ? 'image/webp'
      : lower.endsWith('.csv')
      ? 'text/csv'
      : 'application/octet-stream';
    extracted.push(new File([blob], baseName, { type: mime, lastModified: zipFile.lastModified }));
  }

  return extracted;
}

/**
 * Exports a batch of WorkspaceItems as a single .zip containing .is2 files.
 */
export async function exportBatchIs2Zip(items: WorkspaceItem[]): Promise<void> {
  const zip = new JSZip();
  for (const item of items) {
    const is2Blob = await buildIs2Blob(item);
    const cleanName = item.doc.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    zip.file(`${cleanName}.is2`, is2Blob);
  }
  const archive = await zip.generateAsync({ type: 'blob' });
  triggerDownload(archive, `fluke_batch_is2_${new Date().toISOString().slice(0, 10)}.zip`);
}

/**
 * Exports a batch of WorkspaceItems as annotated PNGs inside a .zip archive.
 */
export async function exportBatchPngZip(
  items: WorkspaceItem[],
  unit: ThermalUnit
): Promise<void> {
  const zip = new JSZip();
  for (const item of items) {
    const calibrated = computeCalibratedMatrix(
      item.doc.baseTempsC,
      item.doc.referenceEmissivity,
      item.params
    );
    const stats = computeFrameStats(calibrated, item.doc.width, item.doc.height);
    const effMin = item.autoScale ? stats.minC : item.spanMinC;
    const effMax = item.autoScale ? stats.maxC : item.spanMaxC;
    const enhancedVis = getEnhancedDigitalRgba(item.doc.visibleRgba, item.digitalEnhance).rgba;
    const rgba = renderThermalRgba(
      calibrated,
      item.doc.width,
      item.doc.height,
      item.paletteId,
      effMin,
      effMax,
      item.alarms,
      enhancedVis,
      item.fusionMode,
      item.fusionAlpha
    );
    const pngBlob = await renderRgbaToPngBlob(rgba, item.doc.width, item.doc.height);
    const cleanName = item.doc.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    zip.file(`${cleanName}_${Math.round(stats.maxC)}${unit}.png`, pngBlob);
  }
  const archive = await zip.generateAsync({ type: 'blob' });
  triggerDownload(archive, `fluke_batch_png_${new Date().toISOString().slice(0, 10)}.zip`);
}

/**
 * Exports a comparative CSV report summarizing every file in the batch.
 */
export function exportBatchSummaryCsv(
  items: WorkspaceItem[],
  unit: ThermalUnit
): void {
  const headers = [
    'File Name',
    'Camera Model',
    'Captured At',
    'Resolution',
    'Emissivity',
    'Reflected Temp',
    'Frame Min',
    'Frame Avg',
    'Frame Max',
    'High Alarm Triggered',
    'Spots',
    'Box ROIs',
  ];
  const rows: string[] = [headers.join(',')];

  for (const item of items) {
    const calibrated = computeCalibratedMatrix(
      item.doc.baseTempsC,
      item.doc.referenceEmissivity,
      item.params
    );
    const stats: ThermalStats = computeFrameStats(
      calibrated,
      item.doc.width,
      item.doc.height
    );
    const spotSummary = item.spots
      .map(
        (s) =>
          `${s.label}=${formatTemp(
            samplePixelTemp(calibrated, item.doc.width, item.doc.height, s.x, s.y),
            unit
          )}`
      )
      .join('; ');
    const boxSummary = item.boxes
      .map((b) => {
        const st = computeBoxStats(calibrated, item.doc.width, item.doc.height, b);
        return `${b.label}(Max ${formatTemp(st.maxC, unit)})`;
      })
      .join('; ');
    const alarmFlag =
      item.alarms.highEnabled && stats.maxC >= item.alarms.highThresholdC ? 'YES' : 'NO';

    const cols = [
      `"${item.doc.name.replace(/"/g, '""')}"`,
      `"${item.doc.cameraModel.replace(/"/g, '""')}"`,
      `"${item.doc.capturedAt}"`,
      `${item.doc.width}x${item.doc.height}`,
      item.params.emissivity.toFixed(2),
      `"${formatTemp(item.params.reflectedTempC, unit)}"`,
      `"${formatTemp(stats.minC, unit)}"`,
      `"${formatTemp(stats.avgC, unit)}"`,
      `"${formatTemp(stats.maxC, unit)}"`,
      alarmFlag,
      `"${spotSummary}"`,
      `"${boxSummary}"`,
    ];
    rows.push(cols.join(','));
  }

  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `fluke_batch_summary_${new Date().toISOString().slice(0, 10)}.csv`);
}
