/**
 * Triggers a browser file download from a Blob with deferred object URL revocation.
 */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Converts an HTMLCanvasElement to a PNG Blob asynchronously.
 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || new Blob()), 'image/png');
  });
}

/**
 * Converts a tightly packed RGBA Uint8ClampedArray into a PNG Blob.
 */
export function rgbaToPngBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(new Blob());
  ctx.putImageData(createImageDataFromRgba(rgba, width, height), 0, 0);
  return canvasToPngBlob(canvas);
}

/**
 * Wraps an RGBA buffer in ImageData without redundant copies when backed by an ArrayBuffer.
 */
export function createImageDataFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): ImageData {
  const copy = new Uint8ClampedArray(rgba);
  return new ImageData(copy, width, height);
}

/**
 * Sanitizes a filename stem to safe ASCII characters.
 */
export function sanitizeFileStem(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return clean || 'thermal_frame';
}

/**
 * Guarantees unique filenames within a batch ZIP folder so identically named
 * files from different subfolders never silently overwrite each other.
 */
export function createUniqueFilename(
  stem: string,
  suffixWithExt: string,
  usedNames: Set<string>
): string {
  const safeStem = sanitizeFileStem(stem);
  let candidate = `${safeStem}${suffixWithExt}`;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${safeStem}_${counter}${suffixWithExt}`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Safely parses numeric input without propagating NaN into radiometric calculations.
 */
export function parseSafeNumber(
  raw: string,
  fallback: number,
  min?: number,
  max?: number
): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  let result = parsed;
  if (min !== undefined && result < min) result = min;
  if (max !== undefined && result > max) result = max;
  return result;
}
