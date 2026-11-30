/**
 * Pure geometry helpers for the image render (no imports, no DOM) – unit-testable with Node.
 */

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** True on little-endian hosts (every Mac / PC today) – decides where alpha sits in a Uint32 RGBA word. */
const HOST_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/**
 * Bounding box of all pixels whose alpha is > `minAlpha` (0..255) in RGBA8 data.
 * Semi-transparent pixels (soft shadow, faded reflection, anti-aliased edges) count as content.
 * Returns null for a fully transparent image.
 *
 * Fast path: scans whole 32-bit words; rows are first trimmed from top / bottom, then each
 * remaining row is only scanned outside the box found so far.
 */
export function findAlphaBounds(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  minAlpha = 1,
): PixelRect | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return null;
  }
  const scan: AlphaScan = { alphaAt: alphaReader(data, width, height), width, minAlpha };
  let top = 0;
  while (top < height && !rowHasContent(scan, top)) {
    top++;
  }
  if (top === height) {
    return null;
  }
  let bottom = height - 1;
  while (bottom > top && !rowHasContent(scan, bottom)) {
    bottom--;
  }
  let left = width;
  let right = -1;
  for (let y = top; y <= bottom; y++) {
    left = leftContent(scan, y, left);
    right = rightContent(scan, y, right);
  }
  if (right < left) {
    return null;
  }
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** What a scan for content reads: each pixel's alpha, the image's width and the alpha that counts as content. */
interface AlphaScan {
  alphaAt: (i: number) => number;
  width: number;
  minAlpha: number;
}

/** The alpha of pixel `i`, read from whole 32-bit words when the data is aligned to them. */
function alphaReader(data: Uint8Array | Uint8ClampedArray, width: number, height: number): (i: number) => number {
  const aligned = data.byteOffset % 4 === 0;
  const words = aligned ? new Uint32Array(data.buffer, data.byteOffset, width * height) : null;
  const shift = HOST_LITTLE_ENDIAN ? 24 : 0;
  return words ? (i) => (words[i] >>> shift) & 0xff : (i) => data[i * 4 + 3];
}

/** Row `y` has a pixel of content. */
function rowHasContent({ alphaAt, width, minAlpha }: AlphaScan, y: number): boolean {
  const base = y * width;
  for (let x = 0; x < width; x++) {
    if (alphaAt(base + x) > minAlpha) {
      return true;
    }
  }
  return false;
}

/** The left edge after row `y`: its first pixel of content, scanned from the left only up to the edge `left`. */
function leftContent({ alphaAt, width, minAlpha }: AlphaScan, y: number, left: number): number {
  const base = y * width;
  for (let x = 0; x < left; x++) {
    if (alphaAt(base + x) > minAlpha) {
      return x;
    }
  }
  return left;
}

/** The right edge after row `y`: its last pixel of content, scanned from the right only down to the edge `right`. */
function rightContent({ alphaAt, width, minAlpha }: AlphaScan, y: number, right: number): number {
  const base = y * width;
  for (let x = width - 1; x > right; x--) {
    if (alphaAt(base + x) > minAlpha) {
      return x;
    }
  }
  return right;
}

/**
 * Size of the off-screen render for a given target content box: `factor`× supersampling,
 * limited by the longest side and the total pixel count (memory – WebKit caps canvas memory).
 * Keeps the target aspect ratio.
 */
export function supersampleSize(
  { width: targetW, height: targetH }: { width: number; height: number },
  {
    factor = 2,
    maxSide = 8192,
    maxPixels = 48_000_000,
  }: { factor?: number; maxSide?: number; maxPixels?: number } = {},
): { width: number; height: number; scale: number } {
  const tw = Math.max(1, targetW);
  const th = Math.max(1, targetH);
  let s = factor;
  s = Math.min(s, maxSide / tw, maxSide / th);
  s = Math.min(s, Math.sqrt(maxPixels / (tw * th)));
  const width = Math.max(1, Math.min(maxSide, Math.round(tw * s)));
  const height = Math.max(1, Math.min(maxSide, Math.round(th * s)));
  return { width, height, scale: s };
}

/** Scale (w, h) uniformly to fit inside (maxW, maxH). Result in whole pixels, at least 1×1. */
export function fitInside(
  w: number,
  h: number,
  maxW: number,
  maxH: number,
): { width: number; height: number; scale: number } {
  const s = Math.min(maxW / w, maxH / h);
  return {
    width: Math.max(1, Math.min(maxW, Math.round(w * s))),
    height: Math.max(1, Math.min(maxH, Math.round(h * s))),
    scale: s,
  };
}

/** Clamp to an integer range; NaN / non-numbers become `fallback`. */
export function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.max(min, Math.min(max, n));
}
