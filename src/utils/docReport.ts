import JSZip from 'jszip';
import { ThermalUnit, WorkspaceItem } from '../types/thermal';
import { getEnhancedDigitalRgba } from './digitalEnhance';
import {
  canvasToPngBlob,
  createImageDataFromRgba,
  createUniqueFilename,
  triggerDownload,
} from './download';
import { buildIs2Blob } from './is2';
import {
  computeBoxStats,
  computeCalibratedMatrix,
  computeFrameStats,
  formatTemp,
  samplePixelTemp,
} from './radiometry';
import {
  drawColorbar,
  drawDigitalOrPlaceholder,
  drawThermalAnnotations,
  renderThermalRgba,
} from './thermalRender';

function escapeHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Construct closing tags dynamically so HTML proxies cannot mistake JS strings in single-file bundles for document boundaries.
function closeHtmlTag(tag: string): string {
  return `<${String.fromCharCode(47)}${tag}>`;
}

export function renderAnnotatedThermalCanvas(
  item: WorkspaceItem,
  unit: ThermalUnit,
  includeTempScale = false
): HTMLCanvasElement {
  const { doc, params, paletteId, autoScale, spanMinC, spanMaxC, alarms, spots, boxes, lines } =
    item;
  const calibrated = computeCalibratedMatrix(
    doc.baseTempsC,
    doc.referenceEmissivity,
    params
  );
  const stats = computeFrameStats(calibrated, doc.width, doc.height);
  const effMin = autoScale ? stats.minC : spanMinC;
  const effMax = autoScale ? stats.maxC : spanMaxC;

  const scale = Math.max(1, Math.round(640 / doc.width));
  const imgW = doc.width * scale;
  const imgH = doc.height * scale;
  const barW = 78;

  const canvas = document.createElement('canvas');
  canvas.width = includeTempScale ? imgW + barW + 12 : imgW;
  canvas.height = imgH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#0B0E17';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = doc.width;
  tempCanvas.height = doc.height;
  const tCtx = tempCanvas.getContext('2d');
  if (!tCtx) return canvas;

  const rgba = renderThermalRgba(
    calibrated,
    doc.width,
    doc.height,
    paletteId,
    effMin,
    effMax,
    alarms,
    doc.visibleRgba,
    'thermal',
    1
  );
  tCtx.putImageData(createImageDataFromRgba(rgba, doc.width, doc.height), 0, 0);
  ctx.drawImage(tempCanvas, 0, 0, imgW, imgH);

  drawThermalAnnotations(ctx, calibrated, doc.width, doc.height, unit, {
    scale,
    boxes,
    lines,
    spots,
  });

  if (includeTempScale) {
    drawColorbar(ctx, paletteId, imgW + 10, 0, 18, imgH, effMin, effMax, unit);
  }

  return canvas;
}

export interface ReportTemplate {
  name: string;
  content: string;
}

export function renderDigitalCanvas(item: WorkspaceItem): HTMLCanvasElement {
  const { doc } = item;
  const scale = Math.max(1, Math.round(640 / doc.width));
  const imgW = doc.width * scale;
  const imgH = doc.height * scale;

  const canvas = document.createElement('canvas');
  canvas.width = imgW;
  canvas.height = imgH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const enhanced = getEnhancedDigitalRgba(doc.visibleRgba, item.digitalEnhance);
  if (enhanced.rgba) {
    const tmp = document.createElement('canvas');
    drawDigitalOrPlaceholder(tmp, enhanced.rgba, doc.width, doc.height);
    ctx.drawImage(tmp, 0, 0, imgW, imgH);
  } else {
    drawDigitalOrPlaceholder(
      canvas,
      null,
      imgW,
      imgH,
      'No digital visible-light image embedded'
    );
  }

  return canvas;
}

export function renderComparisonCanvas(
  item: WorkspaceItem,
  unit: ThermalUnit,
  includeTempScale = false
): HTMLCanvasElement {
  const irCanvas = renderAnnotatedThermalCanvas(item, unit, includeTempScale);
  const visCanvas = renderDigitalCanvas(item);
  const calibrated = computeCalibratedMatrix(
    item.doc.baseTempsC,
    item.doc.referenceEmissivity,
    item.params
  );
  const stats = computeFrameStats(calibrated, item.doc.width, item.doc.height);

  const headerH = 52;
  const labelH = 24;
  const footerH = 38;
  const gap = 16;
  const pad = 16;

  const out = document.createElement('canvas');
  out.width = pad * 2 + irCanvas.width + gap + visCanvas.width;
  out.height = headerH + labelH + Math.max(irCanvas.height, visCanvas.height) + footerH;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  ctx.fillStyle = '#0B0E17';
  ctx.fillRect(0, 0, out.width, out.height);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 16px "IBM Plex Sans", sans-serif';
  ctx.fillText(item.doc.name, pad, 24);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 12px "IBM Plex Mono", monospace';
  ctx.fillText(
    `${item.doc.cameraModel}  ·  ${item.doc.capturedAt}  ·  ε=${item.params.emissivity.toFixed(2)}  ·  T_refl=${formatTemp(item.params.reflectedTempC, unit)}`,
    pad,
    42
  );

  ctx.fillStyle = '#F59E0B';
  ctx.font = '600 12px "IBM Plex Sans", sans-serif';
  ctx.fillText('THERMAL (IR)', pad, headerH + 16);
  const enhanced = getEnhancedDigitalRgba(item.doc.visibleRgba, item.digitalEnhance);
  ctx.fillStyle = '#38BDF8';
  ctx.fillText(
    enhanced.didAutoEnhance ? 'DIGITAL (VISIBLE · AUTO-ENHANCED)' : 'DIGITAL (VISIBLE)',
    pad + irCanvas.width + gap,
    headerH + 16
  );

  ctx.drawImage(irCanvas, pad, headerH + labelH);
  ctx.drawImage(visCanvas, pad + irCanvas.width + gap, headerH + labelH);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 12px "IBM Plex Mono", monospace';
  ctx.fillText(
    `Frame Min: ${formatTemp(stats.minC, unit)}   ·   Avg: ${formatTemp(stats.avgC, unit)}   ·   Max: ${formatTemp(stats.maxC, unit)}`,
    pad,
    out.height - 14
  );

  return out;
}

function buildItemTokenMap(
  item: WorkspaceItem,
  idx: number,
  unit: ThermalUnit,
  includeTempScale = false
): Record<string, string> {
  const calibrated = computeCalibratedMatrix(
    item.doc.baseTempsC,
    item.doc.referenceEmissivity,
    item.params
  );
  const stats = computeFrameStats(calibrated, item.doc.width, item.doc.height);
  const irUrl = renderAnnotatedThermalCanvas(item, unit, includeTempScale).toDataURL('image/png');
  const visUrl = item.doc.visibleRgba
    ? renderDigitalCanvas(item).toDataURL('image/png')
    : '';
  const cmpUrl = renderComparisonCanvas(item, unit, includeTempScale).toDataURL('image/png');

  const boxRows = item.boxes
    .map((b) => {
      const st = computeBoxStats(calibrated, item.doc.width, item.doc.height, b);
      return `<tr><td><strong>${escapeHtml(b.label)}</strong></td><td>${escapeHtml(formatTemp(st.minC, unit))}</td><td>${escapeHtml(formatTemp(st.avgC, unit))}</td><td><strong>${escapeHtml(formatTemp(st.maxC, unit))}</strong></td></tr>`;
    })
    .join('');

  const spotRows = item.spots
    .map((s) => {
      const t = samplePixelTemp(calibrated, item.doc.width, item.doc.height, s.x, s.y);
      return `<tr><td><strong>${escapeHtml(s.label)}</strong></td><td>${escapeHtml(formatTemp(t, unit))}</td></tr>`;
    })
    .join('');

  return {
    INDEX: String(idx + 1),
    NAME: escapeHtml(item.doc.name),
    FILENAME: escapeHtml(item.fileName),
    CAMERA: escapeHtml(item.doc.cameraModel),
    CAPTURED_AT: escapeHtml(item.doc.capturedAt),
    RESOLUTION: `${item.doc.width}×${item.doc.height}`,
    EMISSIVITY: item.params.emissivity.toFixed(2),
    REFLECTED_TEMP: escapeHtml(formatTemp(item.params.reflectedTempC, unit)),
    AMBIENT_TEMP: escapeHtml(formatTemp(item.params.ambientTempC, unit)),
    FRAME_MIN: escapeHtml(formatTemp(stats.minC, unit)),
    FRAME_AVG: escapeHtml(formatTemp(stats.avgC, unit)),
    FRAME_MAX: escapeHtml(formatTemp(stats.maxC, unit)),
    NOTES: escapeHtml(item.doc.notes || ''),
    THERMAL_URL: irUrl,
    DIGITAL_URL: visUrl,
    COMPARISON_URL: cmpUrl,
    THERMAL_IMG: `<img src="${irUrl}" width="320" style="width:100%; height:auto; display:block;" alt="Thermal IR" />`,
    DIGITAL_IMG: visUrl
      ? `<img src="${visUrl}" width="300" style="width:100%; height:auto; display:block;" alt="Digital Visible" />`
      : '',
    COMPARISON_IMG: `<img src="${cmpUrl}" width="620" style="width:100%; height:auto; display:block;" alt="Thermal & Digital Comparison" />`,
    BOX_TABLE: boxRows
      ? `<table width="100%" cellspacing="0" cellpadding="4" border="1" style="border-collapse:collapse;font-size:9.5pt;"><thead><tr><th align="left">Box</th><th align="left">Min</th><th align="left">Avg</th><th align="left">Max</th></tr></thead><tbody>${boxRows}</tbody></table>`
      : '',
    SPOT_TABLE: spotRows
      ? `<table width="100%" cellspacing="0" cellpadding="4" border="1" style="border-collapse:collapse;font-size:9.5pt;"><thead><tr><th align="left">Spot</th><th align="left">Temp</th></tr></thead><tbody>${spotRows}</tbody></table>`
      : '',
  };
}

function replaceTokens(tpl: string, tokens: Record<string, string>): string {
  return tpl.replace(/\{\{([A-Z0-9_]+)\}\}/g, (full, key: string) =>
    key in tokens ? tokens[key] : full
  );
}

/**
 * Generates a Word-compatible .doc report.
 * By default (no template provided), outputs ONLY the Thermal IR and Digital Visible pictures.
 */
export async function buildInspectionDocBlob(
  items: WorkspaceItem[],
  unit: ThermalUnit,
  template?: ReportTemplate | null,
  includeTempScale = false
): Promise<Blob> {
  const pictureBlocks = items.map((item, idx) => {
    const irUrl = renderAnnotatedThermalCanvas(item, unit, includeTempScale).toDataURL('image/png');
    const visUrl = item.doc.visibleRgba
      ? renderDigitalCanvas(item).toDataURL('image/png')
      : null;
    const pageBreak = idx > 0 ? '<br clear="all" style="page-break-before:always" />' : '';

    if (visUrl) {
      return `
        ${pageBreak}
        <table width="100%" cellspacing="0" cellpadding="6" style="border-collapse:collapse; margin-bottom:14pt;">
          <tr>
            <td width="52%" valign="top" style="padding:4pt;">
              <img src="${irUrl}" width="320" style="width:100%; height:auto; display:block;" alt="Thermal image" />
            </td>
            <td width="48%" valign="top" style="padding:4pt;">
              <img src="${visUrl}" width="295" style="width:100%; height:auto; display:block;" alt="Digital image" />
            </td>
          </tr>
        </table>`;
    }

    return `
      ${pageBreak}
      <div style="margin-bottom:14pt;">
        <img src="${irUrl}" width="480" style="width:100%; max-width:480pt; height:auto; display:block;" alt="Thermal image" />
      </div>`;
  });

  if (template && template.content.trim().length > 0) {
    let html = template.content;
    const dateStr = escapeHtml(new Date().toLocaleString());
    html = html
      .replace(/\{\{DATE\}\}/g, () => dateStr)
      .replace(/\{\{COUNT\}\}/g, () => String(items.length));

    const loopMatch = html.match(/\{\{#ITEMS\}\}([\s\S]*?)\{\{\/ITEMS\}\}/);
    if (loopMatch) {
      const innerTpl = loopMatch[1];
      const renderedItems = items
        .map((item, idx) =>
          replaceTokens(innerTpl, buildItemTokenMap(item, idx, unit, includeTempScale))
        )
        .join('\n');
      html = html.replace(loopMatch[0], () => renderedItems);
    } else if (/\{\{ITEMS\}\}/.test(html)) {
      const joinedBlocks = pictureBlocks.join('\n');
      html = html.replace(/\{\{ITEMS\}\}/g, () => joinedBlocks);
    } else if (
      /\{\{(THERMAL_IMG|THERMAL_URL|DIGITAL_IMG|DIGITAL_URL|COMPARISON_IMG|COMPARISON_URL|NAME)\}\}/.test(
        html
      )
    ) {
      const bodyMatch = html.match(/<body([^>]*)>([\s\S]*?)<\/body>/i);
      if (bodyMatch) {
        const bodyInner = bodyMatch[2];
        const expanded = items
          .map((item, idx) => {
            const prefix = idx > 0 ? '<br clear="all" style="page-break-before:always" />' : '';
            return (
              prefix +
              replaceTokens(bodyInner, buildItemTokenMap(item, idx, unit, includeTempScale))
            );
          })
          .join('\n');
        html = html.replace(
          bodyMatch[0],
          () => `<body${bodyMatch[1]}>${expanded}${closeHtmlTag('body')}`
        );
      } else {
        html = items
          .map((item, idx) => {
            const prefix = idx > 0 ? '<br clear="all" style="page-break-before:always" />' : '';
            return (
              prefix + replaceTokens(html, buildItemTokenMap(item, idx, unit, includeTempScale))
            );
          })
          .join('\n');
      }
    } else if (/<\/body>/i.test(html)) {
      const joinedBlocks = pictureBlocks.join('\n');
      html = html.replace(/<\/body>/i, () => `${joinedBlocks}\n${closeHtmlTag('body')}`);
    } else {
      html = `${html}\n${pictureBlocks.join('\n')}`;
    }

    return new Blob(['\ufeff', html], {
      type: 'application/msword;charset=utf-8',
    });
  }

  const docHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>Thermal Pictures</title>
  <style>
    body { margin: 18pt; background: #ffffff; }
    table { border-collapse: collapse; }
  ${closeHtmlTag('style')}
${closeHtmlTag('head')}
<body>
  ${pictureBlocks.join('\n')}
${closeHtmlTag('body')}
${closeHtmlTag('html')}`;

  return new Blob(['\ufeff', docHtml], {
    type: 'application/msword;charset=utf-8',
  });
}

export async function exportInspectionDoc(
  items: WorkspaceItem[],
  unit: ThermalUnit,
  filenamePrefix = 'fluke_inspection_report',
  template?: ReportTemplate | null,
  includeTempScale = false
): Promise<void> {
  const blob = await buildInspectionDocBlob(items, unit, template, includeTempScale);
  triggerDownload(blob, `${filenamePrefix}_${new Date().toISOString().slice(0, 10)}.doc`);
}

/**
 * Packages a complete batch bundle .zip containing Inspection_Report.doc,
 * batch_summary.csv, is2/, thermal_png/, digital_png/, and comparison_png/.
 */
export async function exportFullBatchBundleZip(
  items: WorkspaceItem[],
  unit: ThermalUnit,
  template?: ReportTemplate | null,
  includeTempScale = false
): Promise<void> {
  const zip = new JSZip();

  const docBlob = await buildInspectionDocBlob(items, unit, template, includeTempScale);
  zip.file('Inspection_Report.doc', docBlob);

  const csvHeaders = [
    'File Name',
    'Camera Model',
    'Captured At',
    'Resolution',
    'Emissivity',
    'Reflected Temp',
    'Frame Min',
    'Frame Avg',
    'Frame Max',
    'Boxes',
    'Spots',
  ];
  const csvRows = [csvHeaders.join(',')];

  const is2Folder = zip.folder('is2');
  const irFolder = zip.folder('thermal_png');
  const digFolder = zip.folder('digital_png');
  const cmpFolder = zip.folder('comparison_png');

  const usedIs2 = new Set<string>();
  const usedIr = new Set<string>();
  const usedDig = new Set<string>();
  const usedCmp = new Set<string>();

  for (const item of items) {
    const calibrated = computeCalibratedMatrix(
      item.doc.baseTempsC,
      item.doc.referenceEmissivity,
      item.params
    );
    const stats = computeFrameStats(calibrated, item.doc.width, item.doc.height);

    const is2Blob = await buildIs2Blob(item);
    is2Folder?.file(createUniqueFilename(item.doc.name, '.is2', usedIs2), is2Blob);

    const irBlob = await canvasToPngBlob(
      renderAnnotatedThermalCanvas(item, unit, includeTempScale)
    );
    irFolder?.file(createUniqueFilename(item.doc.name, '_thermal.png', usedIr), irBlob);

    const digBlob = await canvasToPngBlob(renderDigitalCanvas(item));
    digFolder?.file(createUniqueFilename(item.doc.name, '_digital.png', usedDig), digBlob);

    const cmpBlob = await canvasToPngBlob(
      renderComparisonCanvas(item, unit, includeTempScale)
    );
    cmpFolder?.file(createUniqueFilename(item.doc.name, '_comparison.png', usedCmp), cmpBlob);

    const boxStr = item.boxes
      .map((b) => {
        const st = computeBoxStats(calibrated, item.doc.width, item.doc.height, b);
        return `${b.label}(Min ${formatTemp(st.minC, unit)}, Avg ${formatTemp(st.avgC, unit)}, Max ${formatTemp(st.maxC, unit)})`;
      })
      .join('; ');
    const spotStr = item.spots
      .map(
        (s) =>
          `${s.label}=${formatTemp(
            samplePixelTemp(calibrated, item.doc.width, item.doc.height, s.x, s.y),
            unit
          )}`
      )
      .join('; ');

    csvRows.push(
      [
        `"${item.doc.name.replace(/"/g, '""')}"`,
        `"${item.doc.cameraModel.replace(/"/g, '""')}"`,
        `"${item.doc.capturedAt}"`,
        `${item.doc.width}x${item.doc.height}`,
        item.params.emissivity.toFixed(2),
        `"${formatTemp(item.params.reflectedTempC, unit)}"`,
        `"${formatTemp(stats.minC, unit)}"`,
        `"${formatTemp(stats.avgC, unit)}"`,
        `"${formatTemp(stats.maxC, unit)}"`,
        `"${boxStr}"`,
        `"${spotStr}"`,
      ].join(',')
    );
  }

  zip.file('batch_summary.csv', csvRows.join('\n'));

  const archive = await zip.generateAsync({ type: 'blob' });
  triggerDownload(archive, `fluke_batch_bundle_${new Date().toISOString().slice(0, 10)}.zip`);
}
