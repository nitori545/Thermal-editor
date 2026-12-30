import {
  BoxROI,
  LineProfile,
  SpotMarker,
  ThermalDocument,
} from '../types/thermal';

export interface SamplePreset {
  doc: ThermalDocument;
  spots: SpotMarker[];
  boxes: BoxROI[];
  lines: LineProfile[];
}

function gaussian2D(
  x: number,
  y: number,
  cx: number,
  cy: number,
  sx: number,
  sy: number
): number {
  const dx = (x - cx) / sx;
  const dy = (y - cy) / sy;
  return Math.exp(-0.5 * (dx * dx + dy * dy));
}

function boxSmoothMask(
  x: number,
  y: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  feather = 4
): number {
  const dx = Math.max(x0 - x, 0, x - x1);
  const dy = Math.max(y0 - y, 0, y - y1);
  const d = Math.hypot(dx, dy);
  if (d <= 0) return 1;
  if (d >= feather) return 0;
  return 0.5 * (1 + Math.cos((Math.PI * d) / feather));
}

function pseudoNoise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function createSwitchgearSample(): SamplePreset {
  const width = 480;
  const height = 360;
  const temps = new Float32Array(width * height);
  const visible = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const noise = (pseudoNoise(x, y) - 0.5) * 0.45;
      // Cabinet ambient background
      let t = 23.4 + (1 - y / height) * 1.8 + noise;

      // Cabinet steel frame & visible texture
      let r = 42;
      let g = 47;
      let b = 56;

      // Inner DIN rail / mounting backplate
      const backplate = boxSmoothMask(x, y, 48, 36, 432, 324, 2);
      if (backplate > 0.5) {
        r = 68;
        g = 74;
        b = 84;
      }

      // Three vertical busbars & breakers: Phase A (x=140), Phase B (x=240 - FAULT), Phase C (x=340)
      const phases = [
        { cx: 140, baseT: 33.5, lugT: 38.2, cableT: 31.0, col: [40, 44, 52] },
        { cx: 240, baseT: 48.0, lugT: 86.4, cableT: 54.0, col: [48, 44, 46] },
        { cx: 340, baseT: 34.8, lugT: 39.6, cableT: 32.1, col: [40, 44, 52] },
      ];

      for (let p = 0; p < phases.length; p++) {
        const ph = phases[p];
        // Upper busbar feeder
        const upperBar = boxSmoothMask(x, y, ph.cx - 14, 42, ph.cx + 14, 128, 3);
        t += upperBar * (ph.baseT - 23.4) * 0.72;

        // Molded breaker body
        const breaker = boxSmoothMask(x, y, ph.cx - 32, 126, ph.cx + 32, 238, 4);
        t += breaker * (ph.baseT - 23.4) * 0.85;

        // Lower cable conductor
        const cable = boxSmoothMask(x, y, ph.cx - 10, 236, ph.cx + 10, 336, 5);
        t += cable * (ph.cableT - 23.4);

        // Terminal lug thermal bloom (Phase B has high-resistance loose torque hotspot)
        const lugBloom =
          p === 1
            ? gaussian2D(x, y, ph.cx, 224, 24, 20) * (ph.lugT - ph.baseT) +
              gaussian2D(x, y, ph.cx, 134, 18, 15) * 14.2
            : gaussian2D(x, y, ph.cx, 224, 14, 12) * (ph.lugT - ph.baseT);
        t += lugBloom;

        // Visible layer details
        if (Math.abs(x - ph.cx) <= 30 && y >= 128 && y <= 236) {
          r = ph.col[0];
          g = ph.col[1];
          b = ph.col[2];
          // Breaker toggle handle
          if (Math.abs(x - ph.cx) <= 14 && y >= 168 && y <= 188) {
            r = 22;
            g = 24;
            b = 30;
          }
          // Copper terminal lug
          if (Math.abs(x - ph.cx) <= 12 && y >= 216 && y <= 232) {
            r = 178;
            g = 118;
            b = 76;
          }
        } else if (Math.abs(x - ph.cx) <= 9 && (y < 128 || y > 236)) {
          // Insulated cable colors (Black, Red, Blue)
          if (p === 0) {
            r = 35;
            g = 38;
            b = 44;
          } else if (p === 1) {
            r = 148;
            g = 48;
            b = 42;
          } else {
            r = 44;
            g = 76;
            b = 136;
          }
        }
      }

      // Horizontal DIN rail edges in visible layer
      if (Math.abs(y - 126) <= 1 || Math.abs(y - 238) <= 1) {
        r += 24;
        g += 24;
        b += 24;
      }

      temps[idx] = t;
      const v4 = idx * 4;
      const edgeNoise = Math.round((pseudoNoise(x * 2, y * 2) - 0.5) * 8);
      visible[v4] = Math.max(0, Math.min(255, r + edgeNoise));
      visible[v4 + 1] = Math.max(0, Math.min(255, g + edgeNoise));
      visible[v4 + 2] = Math.max(0, Math.min(255, b + edgeNoise));
      visible[v4 + 3] = 255;
    }
  }

  return {
    doc: {
      id: 'sample-switchgear',
      name: '3-Phase Switchgear Panel (MCC-04)',
      cameraModel: 'Fluke Ti480 PRO · 60 Hz',
      capturedAt: '2026-12-28 14:22:10',
      width,
      height,
      baseTempsC: temps,
      visibleRgba: visible,
      referenceEmissivity: 0.95,
      notes: 'Phase B lower terminal lug shows +47.8 °C rise above Phase A/C baseline. Suspect loose torque connection.',
    },
    spots: [],
    boxes: [
      { id: 'b1', label: 'B1', x1: 19, y1: 14, x2: 460, y2: 345, showHotColdPins: false },
    ],
    lines: [],
  };
}

function createMotorBearingSample(): SamplePreset {
  const width = 480;
  const height = 360;
  const temps = new Float32Array(width * height);
  const visible = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const noise = (pseudoNoise(x, y) - 0.5) * 0.4;
      let t = 24.8 + noise;

      let r = 52;
      let g = 58;
      let b = 66;

      // Motor stator body (left-center) with cooling fins
      const stator = boxSmoothMask(x, y, 76, 98, 286, 268, 5);
      if (stator > 0.05) {
        const finWave = Math.sin(y * 0.42) * 0.5 + 0.5;
        t += stator * (32.5 + finWave * 4.2);
        r = Math.round(62 + finWave * 28);
        g = Math.round(88 + finWave * 28);
        b = Math.round(112 + finWave * 28);
      }

      // Drive-end bearing housing (x=305, y=183) - OVERHEATING BEARING
      const housing = boxSmoothMask(x, y, 282, 134, 344, 232, 4);
      if (housing > 0.05) {
        t += housing * 28.0;
        r = 92;
        g = 98;
        b = 108;
      }

      // Bearing inner race hotspot
      t += gaussian2D(x, y, 312, 183, 22, 22) * 44.5;
      t += gaussian2D(x, y, 182, 183, 55, 42) * 10.5;

      // Drive shaft & coupling (right side)
      const shaft = boxSmoothMask(x, y, 342, 166, 428, 200, 3);
      if (shaft > 0.05) {
        t += shaft * (19.0 * Math.exp(-(x - 340) / 48));
        r = 148;
        g = 154;
        b = 162;
      }

      // Mounting feet
      const footL = boxSmoothMask(x, y, 92, 266, 146, 294, 2);
      const footR = boxSmoothMask(x, y, 222, 266, 276, 294, 2);
      if (footL > 0.5 || footR > 0.5) {
        t += 9.5;
        r = 46;
        g = 52;
        b = 60;
      }

      temps[idx] = t;
      const v4 = idx * 4;
      visible[v4] = r;
      visible[v4 + 1] = g;
      visible[v4 + 2] = b;
      visible[v4 + 3] = 255;
    }
  }

  return {
    doc: {
      id: 'sample-motor',
      name: 'Induction Motor Drive-End Bearing (M-112)',
      cameraModel: 'Fluke TiX580 · 60 Hz',
      capturedAt: '2026-12-29 09:14:48',
      width,
      height,
      baseTempsC: temps,
      visibleRgba: visible,
      referenceEmissivity: 0.91,
      notes: 'Drive-end bearing outer race peaking near 97 °C. Recommend lubrication check and vibration alignment.',
    },
    spots: [],
    boxes: [
      { id: 'b1', label: 'B1', x1: 19, y1: 14, x2: 460, y2: 345, showHotColdPins: false },
    ],
    lines: [],
  };
}

function createBuildingEnvelopeSample(): SamplePreset {
  const width = 480;
  const height = 360;
  const temps = new Float32Array(width * height);
  const visible = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const noise = (pseudoNoise(x, y) - 0.5) * 0.25;
      // Insulated drywall interior wall ~20.4°C
      let t = 20.4 + (1 - y / height) * 1.1 + noise;

      let r = 212;
      let g = 210;
      let b = 204;

      // Stud thermal bridging every 96 px
      const studDist = Math.abs(((x - 48) % 96) - 48);
      if (studDist > 42 && y > 30 && y < 320) {
        t -= 1.8 * ((studDist - 42) / 6);
      }

      // Window frame (center-left) with cold air infiltration along bottom-right sill
      const windowGlass = boxSmoothMask(x, y, 120, 64, 300, 210, 3);
      if (windowGlass > 0.05) {
        t -= windowGlass * 9.8;
        r = 128;
        g = 152;
        b = 172;
        // Mullion crossbars
        if (Math.abs(x - 210) <= 4 || Math.abs(y - 137) <= 4) {
          r = 232;
          g = 232;
          b = 230;
          t += 2.2;
        }
      }

      // Cold air infiltration leak plume from bottom-right window corner
      t -= gaussian2D(x, y, 286, 214, 34, 40) * 8.6;
      t -= gaussian2D(x, y, 250, 226, 48, 22) * 3.8;

      // Hydronic radiator pipe along lower wall
      const rad = boxSmoothMask(x, y, 110, 266, 330, 314, 4);
      if (rad > 0.05) {
        t += rad * 26.5;
        const fin = Math.sin(x * 0.6) * 0.5 + 0.5;
        r = Math.round(196 + fin * 22);
        g = Math.round(196 + fin * 22);
        b = Math.round(194 + fin * 22);
      }

      temps[idx] = t;
      const v4 = idx * 4;
      visible[v4] = r;
      visible[v4 + 1] = g;
      visible[v4 + 2] = b;
      visible[v4 + 3] = 255;
    }
  }

  return {
    doc: {
      id: 'sample-building',
      name: 'Building Envelope & Window Air Leak',
      cameraModel: 'Fluke TiS75+ · 30 Hz',
      capturedAt: '2026-12-27 07:45:19',
      width,
      height,
      baseTempsC: temps,
      visibleRgba: visible,
      referenceEmissivity: 0.93,
      notes: 'Moisture/air infiltration detected at lower right window sash (5.1 °C min). Hydronic radiator operating normally.',
    },
    spots: [],
    boxes: [
      { id: 'b1', label: 'B1', x1: 19, y1: 14, x2: 460, y2: 345, showHotColdPins: false },
    ],
    lines: [],
  };
}

function createPcbSample(): SamplePreset {
  const width = 480;
  const height = 360;
  const temps = new Float32Array(width * height);
  const visible = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const noise = (pseudoNoise(x, y) - 0.5) * 0.3;
      let t = 26.2 + noise;

      let r = 24;
      let g = 30;
      let b = 28;

      // FR4 Green PCB board
      const pcb = boxSmoothMask(x, y, 64, 48, 416, 312, 3);
      if (pcb > 0.1) {
        t += pcb * 7.4;
        r = 18;
        g = 84;
        b = 56;
      }

      // Copper power plane trace
      const trace = boxSmoothMask(x, y, 110, 130, 340, 225, 6);
      t += trace * 11.2;

      // Q1 Power MOSFET (hotspot)
      const q1 = boxSmoothMask(x, y, 148, 116, 186, 154, 2);
      if (q1 > 0.5) {
        r = 32;
        g = 34;
        b = 38;
      }
      t += gaussian2D(x, y, 167, 135, 22, 22) * 44.8;

      // Q2 Secondary MOSFET
      const q2 = boxSmoothMask(x, y, 148, 196, 186, 234, 2);
      if (q2 > 0.5) {
        r = 32;
        g = 34;
        b = 38;
      }
      t += gaussian2D(x, y, 167, 215, 20, 20) * 24.4;

      // L1 Power Inductor
      const ind = boxSmoothMask(x, y, 226, 142, 286, 206, 3);
      if (ind > 0.5) {
        r = 68;
        g = 72;
        b = 76;
      }
      t += gaussian2D(x, y, 256, 174, 30, 28) * 28.6;

      // U1 Buck Controller IC
      const ic = boxSmoothMask(x, y, 318, 152, 358, 192, 2);
      if (ic > 0.5) {
        r = 28;
        g = 30;
        b = 34;
      }
      t += gaussian2D(x, y, 338, 172, 18, 18) * 18.2;

      temps[idx] = t;
      const v4 = idx * 4;
      visible[v4] = r;
      visible[v4 + 1] = g;
      visible[v4 + 2] = b;
      visible[v4 + 3] = 255;
    }
  }

  return {
    doc: {
      id: 'sample-pcb',
      name: 'DC-DC Buck Regulator PCB (Rev C)',
      cameraModel: 'Fluke Ti401 PRO · Macro',
      capturedAt: '2026-12-30 02:18:05',
      width,
      height,
      baseTempsC: temps,
      visibleRgba: visible,
      referenceEmissivity: 0.89,
      notes: 'High-side MOSFET Q1 reaching 88.2 °C under 18 A continuous load. L1 inductor steady at 72.1 °C.',
    },
    spots: [],
    boxes: [
      { id: 'b1', label: 'B1', x1: 19, y1: 14, x2: 460, y2: 345, showHotColdPins: false },
    ],
    lines: [],
  };
}

export const SAMPLE_GENERATORS: { id: string; label: string; create: () => SamplePreset }[] = [
  { id: 'sample-switchgear', label: '3-Phase Switchgear', create: createSwitchgearSample },
  { id: 'sample-motor', label: 'Motor Bearing', create: createMotorBearingSample },
  { id: 'sample-building', label: 'Building Envelope', create: createBuildingEnvelopeSample },
  { id: 'sample-pcb', label: 'Power PCB Array', create: createPcbSample },
];

export function createSampleById(id: string): SamplePreset {
  const entry = SAMPLE_GENERATORS.find((s) => s.id === id) || SAMPLE_GENERATORS[0];
  return entry.create();
}
