/**
 * Color quantization for the GIF encoder.
 *
 *  - ColorHistogram: 5-bit-per-channel histogram (32 768 bins) that also keeps the exact color
 *    sums per bin, so palette colors are true averages (no 5-bit banding).
 *  - buildPalette(): variance-based median cut (each split cuts the box with the largest weighted
 *    squared error at the position that minimizes the error of both halves – Wu-style), followed
 *    by a few weighted k-means (Lloyd) refinement passes.
 *  - PaletteMapper: nearest palette color with a lazily filled 6-bit lookup cache.
 *  - mapFrame(): RGB -> palette indices with Floyd–Steinberg (serpentine), ordered (Bayer 8x8)
 *    or no dithering; supports transparent and "unchanged" (kept from the previous frame) pixels.
 */

const BINS = 1 << 15;
/** Perceptual channel weights for squared distances (approximates the "redmean" metric). */
const WR = 3;
const WG = 4;
const WB = 2;

export class ColorHistogram {
  readonly count = new Float64Array(BINS);
  readonly sumR = new Float64Array(BINS);
  readonly sumG = new Float64Array(BINS);
  readonly sumB = new Float64Array(BINS);
  total = 0;

  /**
   * Add the pixels of an interleaved RGB buffer. `visible` (optional, one byte per pixel) skips
   * pixels marked 0. `step` samples every n-th pixel (large frames).
   */
  addRgb(rgb: Uint8Array, visible: Uint8Array | null, step = 1): void {
    const n = Math.floor(rgb.length / 3);
    const s = Math.max(1, Math.floor(step));
    const { count, sumR, sumG, sumB } = this;
    for (let p = 0; p < n; p += s) {
      if (visible && !visible[p]) {
        continue;
      }
      const r = rgb[p * 3];
      const g = rgb[p * 3 + 1];
      const b = rgb[p * 3 + 2];
      const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      count[bin] += 1;
      sumR[bin] += r;
      sumG[bin] += g;
      sumB[bin] += b;
      this.total += 1;
    }
  }
}

interface Box {
  start: number;
  end: number;
  /** Weighted squared error of the box around its mean. */
  sse: number;
}

/** The histogram's non-empty bins as weighted points: each bin's mean color and its pixel count. */
interface Points {
  m: number;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  w: Float64Array;
}

/** Palette colors while they are refined, one channel per array. */
interface Centers {
  r: Float64Array;
  g: Float64Array;
  b: Float64Array;
}

/** A box's weighted sums: weight, channels and squared channels. */
interface BoxSums {
  w: number;
  r: number;
  g: number;
  b: number;
  rr: number;
  gg: number;
  bb: number;
}

/**
 * Build a palette of at most `maxColors` colors (interleaved RGB bytes; length = colors * 3).
 * Always returns at least one color.
 */
export function buildPalette(hist: ColorHistogram, maxColors: number): Uint8Array {
  const max = Math.max(1, Math.min(256, Math.floor(maxColors)));
  const pts = collectPoints(hist);
  if (pts.m === 0) {
    return new Uint8Array([0, 0, 0]);
  }
  if (pts.m <= max) {
    return pointColors(pts);
  }
  const order = new Int32Array(pts.m);
  for (let k = 0; k < pts.m; k++) {
    order[k] = k;
  }
  const boxes = medianCut(pts, order, max);
  const centers = boxMeans(pts, order, boxes);
  refine(pts, centers);
  return centerColors(centers);
}

/** Collect the non-empty bins of `hist` as weighted points. */
function collectPoints(hist: ColorHistogram): Points {
  let m = 0;
  for (let i = 0; i < BINS; i++) {
    if (hist.count[i] > 0) {
      m++;
    }
  }
  const pts: Points = {
    m,
    r: new Float32Array(m),
    g: new Float32Array(m),
    b: new Float32Array(m),
    w: new Float64Array(m),
  };
  for (let i = 0, k = 0; i < BINS; i++) {
    const c = hist.count[i];
    if (c <= 0) {
      continue;
    }
    pts.r[k] = hist.sumR[i] / c;
    pts.g[k] = hist.sumG[i] / c;
    pts.b[k] = hist.sumB[i] / c;
    pts.w[k] = c;
    k++;
  }
  return pts;
}

/** Every point's color as a palette entry, when there are no more points than colors. */
function pointColors(pts: Points): Uint8Array {
  const out = new Uint8Array(pts.m * 3);
  for (let k = 0; k < pts.m; k++) {
    out[k * 3] = Math.round(pts.r[k]);
    out[k * 3 + 1] = Math.round(pts.g[k]);
    out[k * 3 + 2] = Math.round(pts.b[k]);
  }
  return out;
}

/**
 * Variance-based median cut: split the box with the largest error, along its channel with the largest variance,
 * at the position that minimizes the error of both halves, until there are `max` boxes or none can be split.
 * Sorts `order` so that each box is a range of it.
 */
function medianCut(pts: Points, order: Int32Array, max: number): Box[] {
  const boxes: Box[] = [{ start: 0, end: pts.m, sse: boxSse(pts, order, 0, pts.m) }];
  let sums: PrefixSums | null = null;
  while (boxes.length < max) {
    const bi = worstBox(boxes);
    if (bi < 0) {
      break;
    }
    const box = boxes[bi];
    const axis = splitAxis(pts, order, box);
    order.subarray(box.start, box.end).sort((a, c) => axis[a] - axis[c]);
    sums = prefixSums(pts, order, box, sums);
    const mid = box.start + bestSplit(sums, box.end - box.start);
    boxes.splice(
      bi,
      1,
      { start: box.start, end: mid, sse: boxSse(pts, order, box.start, mid) },
      { start: mid, end: box.end, sse: boxSse(pts, order, mid, box.end) },
    );
  }
  return boxes;
}

/** The index of the box with the largest error that can still be split, or -1 when there is none. */
function worstBox(boxes: Box[]): number {
  let bi = -1;
  for (let i = 0; i < boxes.length; i++) {
    const bx = boxes[i];
    if (bx.end - bx.start >= 2 && bx.sse > 0 && (bi < 0 || bx.sse > boxes[bi].sse)) {
      bi = i;
    }
  }
  return bi;
}

/** The weighted sums of the points `order[start..end)`. */
function boxSums(pts: Points, order: Int32Array, start: number, end: number): BoxSums {
  const s: BoxSums = { w: 0, r: 0, g: 0, b: 0, rr: 0, gg: 0, bb: 0 };
  for (let i = start; i < end; i++) {
    const k = order[i];
    const c = pts.w[k];
    s.w += c;
    s.r += c * pts.r[k];
    s.g += c * pts.g[k];
    s.b += c * pts.b[k];
    s.rr += c * pts.r[k] * pts.r[k];
    s.gg += c * pts.g[k] * pts.g[k];
    s.bb += c * pts.b[k] * pts.b[k];
  }
  return s;
}

/** The weighted squared error of the points `order[start..end)` around their mean. */
function boxSse(pts: Points, order: Int32Array, start: number, end: number): number {
  const { w, r, g, b, rr, gg, bb } = boxSums(pts, order, start, end);
  if (w <= 0) {
    return 0;
  }
  return WR * (rr - (r * r) / w) + WG * (gg - (g * g) / w) + WB * (bb - (b * b) / w);
}

/** The channel of `box` with the largest weighted variance, as the points' values in it. */
function splitAxis(pts: Points, order: Int32Array, box: Box): Float32Array {
  const { w, r, g, b, rr, gg, bb } = boxSums(pts, order, box.start, box.end);
  const vr = WR * (rr - (r * r) / w);
  const vg = WG * (gg - (g * g) / w);
  const vb = WB * (bb - (b * b) / w);
  if (vr >= vg && vr >= vb) {
    return pts.r;
  }
  if (vg >= vb) {
    return pts.g;
  }
  return pts.b;
}

/** The weighted squared error of a set of points from its sums: squared values, weight and channels. */
const sseOf = (wq: number, ws: number, rs: number, gs: number, bs: number): number =>
  ws > 0 ? wq - (WR * rs * rs + WG * gs * gs + WB * bs * bs) / ws : 0;

/** Prefix sums over a box's sorted points: weight, channels and weighted squared values. */
interface PrefixSums {
  w: Float64Array;
  r: Float64Array;
  g: Float64Array;
  b: Float64Array;
  q: Float64Array;
}

/**
 * The number of points in the left half (1..len - 1) of the split that minimizes SSE(left) + SSE(right), from the
 * prefix sums over the box's `len` sorted points.
 */
function bestSplit({ w, r, g, b, q }: PrefixSums, len: number): number {
  let bestI = 1;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < len; i++) {
    const e =
      sseOf(q[i], w[i], r[i], g[i], b[i]) +
      sseOf(q[len] - q[i], w[len] - w[i], r[len] - r[i], g[len] - g[i], b[len] - b[i]);
    if (e < best) {
      best = e;
      bestI = i;
    }
  }
  return bestI;
}

/** The prefix sums over the sorted points of `box`, in `sums` when they fit, else in new arrays. */
function prefixSums(pts: Points, order: Int32Array, box: Box, sums: PrefixSums | null): PrefixSums {
  const len = box.end - box.start;
  const out = sums && sums.w.length >= len + 1 ? sums : newPrefixSums(len + 1);
  const { w, r, g, b, q } = out;
  w[0] = 0;
  r[0] = 0;
  g[0] = 0;
  b[0] = 0;
  q[0] = 0;
  for (let i = 0; i < len; i++) {
    const k = order[box.start + i];
    const c = pts.w[k];
    const pr = pts.r[k];
    const pg = pts.g[k];
    const pb = pts.b[k];
    w[i + 1] = w[i] + c;
    r[i + 1] = r[i] + c * pr;
    g[i + 1] = g[i] + c * pg;
    b[i + 1] = b[i] + c * pb;
    q[i + 1] = q[i] + c * (WR * pr * pr + WG * pg * pg + WB * pb * pb);
  }
  return out;
}

function newPrefixSums(length: number): PrefixSums {
  return {
    w: new Float64Array(length),
    r: new Float64Array(length),
    g: new Float64Array(length),
    b: new Float64Array(length),
    q: new Float64Array(length),
  };
}

/** The weighted mean color of each box: the palette refinement starts from. */
function boxMeans(pts: Points, order: Int32Array, boxes: Box[]): Centers {
  const n = boxes.length;
  const centers: Centers = { r: new Float64Array(n), g: new Float64Array(n), b: new Float64Array(n) };
  boxes.forEach((bx, j) => {
    const { w, r, g, b } = boxSums(pts, order, bx.start, bx.end);
    centers.r[j] = r / w;
    centers.g[j] = g / w;
    centers.b[j] = b / w;
  });
  return centers;
}

/** Weighted k-means refinement (a few passes are enough – the median cut start is already good). */
function refine(pts: Points, centers: Centers): void {
  const n = centers.r.length;
  const sums: Centers = { r: new Float64Array(n), g: new Float64Array(n), b: new Float64Array(n) };
  const weights = new Float64Array(n);
  for (let iter = 0; iter < 3; iter++) {
    sums.r.fill(0);
    sums.g.fill(0);
    sums.b.fill(0);
    weights.fill(0);
    for (let k = 0; k < pts.m; k++) {
      const r = pts.r[k];
      const g = pts.g[k];
      const b = pts.b[k];
      const j = nearestCenter(centers, r, g, b);
      const c = pts.w[k];
      sums.r[j] += c * r;
      sums.g[j] += c * g;
      sums.b[j] += c * b;
      weights[j] += c;
    }
    for (let j = 0; j < n; j++) {
      if (weights[j] > 0) {
        centers.r[j] = sums.r[j] / weights[j];
        centers.g[j] = sums.g[j] / weights[j];
        centers.b[j] = sums.b[j] / weights[j];
      }
    }
  }
}

/** The index of the center nearest to the color (r, g, b), with the perceptual weights. */
function nearestCenter(centers: Centers, r: number, g: number, b: number): number {
  let bj = 0;
  let bd = Number.POSITIVE_INFINITY;
  for (let j = 0; j < centers.r.length; j++) {
    const dr = r - centers.r[j];
    const dg = g - centers.g[j];
    const db = b - centers.b[j];
    const d = WR * dr * dr + WG * dg * dg + WB * db * db;
    if (d < bd) {
      bd = d;
      bj = j;
    }
  }
  return bj;
}

/** The centers as palette bytes. */
function centerColors(centers: Centers): Uint8Array {
  const n = centers.r.length;
  const out = new Uint8Array(n * 3);
  for (let j = 0; j < n; j++) {
    out[j * 3] = Math.max(0, Math.min(255, Math.round(centers.r[j])));
    out[j * 3 + 1] = Math.max(0, Math.min(255, Math.round(centers.g[j])));
    out[j * 3 + 2] = Math.max(0, Math.min(255, Math.round(centers.b[j])));
  }
  return out;
}

/** Nearest palette color with a 6-bit-per-channel lookup cache (filled lazily). */
export class PaletteMapper {
  readonly palette: Uint8Array;
  readonly size: number;
  private readonly cache = new Int16Array(1 << 18).fill(-1);

  constructor(palette: Uint8Array) {
    this.palette = palette;
    this.size = Math.floor(palette.length / 3);
  }

  nearest(r: number, g: number, b: number): number {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    const hit = this.cache[key];
    if (hit >= 0) {
      return hit;
    }
    // Search for the center of the 6-bit cell, so the cached answer does not depend on which
    // color of the cell happened to be looked up first.
    const qr = (r & ~3) + 1.5;
    const qg = (g & ~3) + 1.5;
    const qb = (b & ~3) + 1.5;
    const p = this.palette;
    let best = 0;
    let bd = Number.POSITIVE_INFINITY;
    for (let j = 0; j < this.size; j++) {
      const dr = qr - p[j * 3];
      const dg = qg - p[j * 3 + 1];
      const db = qb - p[j * 3 + 2];
      const d = WR * dr * dr + WG * dg * dg + WB * db * db;
      if (d < bd) {
        bd = d;
        best = j;
        if (d === 0) {
          break;
        }
      }
    }
    this.cache[key] = best;
    return best;
  }
}

export type DitherMode = 'floyd' | 'ordered' | 'none';

interface MapFrameOptions {
  /** Interleaved RGB, width * height * 3. */
  rgb: Uint8Array;
  width: number;
  height: number;
  mapper: PaletteMapper;
  dither: DitherMode;
  /** Output indices (width * height). */
  out: Uint8Array;
  /** 0 = transparent pixel (written as `transparentIndex`). null = all visible. */
  visible?: Uint8Array | null;
  /** 1 = pixel unchanged since the previous frame (written as `transparentIndex`, no error diffusion). */
  keep?: Uint8Array | null;
  transparentIndex?: number;
}

/** Floyd–Steinberg error strength (slightly damped: less noise, less temporal "crawling"). */
const FS_STRENGTH = 0.85;
/** Ordered dithering amplitude in 0..255 units. */
const ORDERED_SPREAD = 32;
/** 8x8 Bayer matrix (values 0..63). */
const BAYER8 = new Uint8Array([
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54,
  22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29,
  53, 21,
]);

const clampByte = (v: number) => Math.round(Math.min(255, Math.max(0, v)));

/** Map an RGB frame to palette indices. */
export function mapFrame(o: MapFrameOptions): void {
  if (o.dither === 'floyd') {
    const rows: ErrorRows = {
      cur: new Float32Array((o.width + 2) * 3),
      next: new Float32Array((o.width + 2) * 3),
    };
    for (let y = 0; y < o.height; y++) {
      rows.next.fill(0);
      floydRow(o, y, rows);
      [rows.cur, rows.next] = [rows.next, rows.cur];
    }
    return;
  }
  for (let y = 0; y < o.height; y++) {
    mapRow(o, y);
  }
}

/** The pixel `p` is not drawn: transparent, or unchanged since the previous frame. */
function isHole(o: MapFrameOptions, p: number): boolean {
  return Boolean((o.visible && !o.visible[p]) || o.keep?.[p]);
}

/** Map row `y` with Floyd–Steinberg dithering, serpentine: odd rows run right to left. */
function floydRow(o: MapFrameOptions, y: number, rows: ErrorRows): void {
  const { rgb, width: w, mapper, out } = o;
  const pal = mapper.palette;
  const dir = y & 1 ? -1 : 1;
  for (let i = 0; i < w; i++) {
    const x = dir > 0 ? i : w - 1 - i;
    const p = y * w + x;
    if (isHole(o, p)) {
      out[p] = o.transparentIndex ?? 0;
      continue; // error is dropped at holes
    }
    const e = (x + 1) * 3;
    const r = clampByte(rgb[p * 3] + rows.cur[e]);
    const g = clampByte(rgb[p * 3 + 1] + rows.cur[e + 1]);
    const b = clampByte(rgb[p * 3 + 2] + rows.cur[e + 2]);
    const idx = mapper.nearest(r, g, b);
    out[p] = idx;
    spreadError(rows, e, dir, (r - pal[idx * 3]) * FS_STRENGTH);
    spreadError(rows, e + 1, dir, (g - pal[idx * 3 + 1]) * FS_STRENGTH);
    spreadError(rows, e + 2, dir, (b - pal[idx * 3 + 2]) * FS_STRENGTH);
  }
}

/** Map row `y` with ordered dithering, or none. */
function mapRow(o: MapFrameOptions, y: number): void {
  const { rgb, width: w, mapper, out } = o;
  const ordered = o.dither === 'ordered';
  for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (isHole(o, p)) {
      out[p] = o.transparentIndex ?? 0;
      continue;
    }
    let r = rgb[p * 3];
    let g = rgb[p * 3 + 1];
    let b = rgb[p * 3 + 2];
    if (ordered) {
      const d = ((BAYER8[((y & 7) << 3) | (x & 7)] + 0.5) / 64 - 0.5) * ORDERED_SPREAD;
      r = clampByte(r + d);
      g = clampByte(g + d);
      b = clampByte(b + d);
    }
    out[p] = mapper.nearest(r, g, b);
  }
}

/** Floyd–Steinberg's error rows: the current row's and the next one's, with a pixel's margin on each side. */
interface ErrorRows {
  cur: Float32Array;
  next: Float32Array;
}

/** Spread the error `err` of one channel at `e` to the neighbors ahead in `dir` and below. */
function spreadError(rows: ErrorRows, e: number, dir: number, err: number): void {
  const f = e + dir * 3; // forward neighbor
  const bk = e - dir * 3; // backward neighbor (next row)
  rows.cur[f] += err * 0.4375;
  rows.next[bk] += err * 0.1875;
  rows.next[e] += err * 0.3125;
  rows.next[f] += err * 0.0625;
}
