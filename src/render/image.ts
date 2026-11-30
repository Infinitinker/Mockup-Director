/**
 * Renders an image of the stage into a file's bytes.
 *
 * Pipeline:
 *  1. Render the stage TRANSPARENTLY at a supersampled size (≈2× the target content box,
 *     capped at 8192 px per side and ~48 MP for WebKit's canvas memory budget).
 *  2. Find the composition's bounding box from the alpha channel (shadow and reflection pixels
 *     count as content, anything with alpha > 5/255).
 *  3. Crop, then scale to fit (width − 2·margin) × (height − 2·margin) with a multi-step
 *     high-quality downscale (no aliasing on thin edges / text).
 *  4. Paint the background ourselves (transparent / solid / gradient / white for JPEG) and
 *     composite the content over it – so the background always fills the whole output.
 *  5. Encode and embed the print resolution (PNG pHYs / JPEG JFIF density, 300 dpi).
 */
import type { ImageFormat, RenderSettings } from '../core/types/render.ts';
import type { BackgroundSettings, StageAPI } from '../core/types/scene.ts';
import { DEFAULT_RENDER, MAX_RENDER_SIZE } from '../core/defaults.ts';
import { UserError } from '../core/errors.ts';
import { clampInt, findAlphaBounds, fitInside, supersampleSize, type PixelRect } from './layout.ts';
import { isJpeg, isPng, setJpegDensity, setPngPhys } from './png.ts';
import { paintBackground as paintSceneBackground } from '../scene/background.ts';
import { supportsWebpEncoding } from './formats.ts';
import { log } from '../platform/log.ts';

/** Print resolution written into rendered files (an image editor shows a sensible print size). */
const RENDER_DPI = 300;
/** Supersampling factor relative to the target content size. */
const SUPERSAMPLE = 2;
/** Longest side of the off-screen render (the stage may clamp further to the GPU limit). */
const MAX_RENDER_SIDE = 8192;
const MAX_RENDER_PIXELS = 48_000_000;
/**
 * Pixels with alpha above this (0..255) are treated as part of the composition when cropping.
 * 5/255 ≈ 2 % opacity – invisible on any background, but it keeps the faint far tails of the soft
 * shadow and reflection from inflating the crop box (which made 'trim' margins look uneven).
 * Pixels below the threshold are NOT removed from the image; only the crop box changes.
 */
const ALPHA_THRESHOLD = 5;

/**
 * Render the current stage according to the render settings and encode it.
 *
 * @param background The scene's preview background (SceneSettings.background), painted when
 *   settings.background === 'scene'.
 * @throws UserError when the image cannot be rendered or encoded, WebP included where this engine cannot
 *   encode it (see supportsWebpEncoding() in formats.ts).
 */
export async function renderImage(
  stage: StageAPI,
  settings: RenderSettings,
  background: BackgroundSettings,
): Promise<Blob> {
  const s = normalizeSettings(settings);
  if (s.format === 'webp' && !supportsWebpEncoding()) {
    throw webpError();
  }
  const { content, placement } = renderContent(stage, s);
  const out = composite(content, placement, s, background);
  return encodeImage(out, s);
}

/** Where the scaled content goes in the output: the output's size and the content's offset in it. */
interface Placement {
  width: number;
  height: number;
  x: number;
  y: number;
}

/**
 * Steps 1–3: render the stage transparently, supersampled; find the content's bounds from alpha; crop and scale
 * it into the content box, and place it in the output (centered on the canvas, or inside the margins for 'trim').
 */
function renderContent(stage: StageAPI, s: RenderSettings): { content: HTMLCanvasElement; placement: Placement } {
  const availW = Math.max(1, s.width - 2 * s.margin);
  const availH = Math.max(1, s.height - 2 * s.margin);
  const req = supersampleSize(
    { width: availW, height: availH },
    { factor: SUPERSAMPLE, maxSide: MAX_RENDER_SIDE, maxPixels: MAX_RENDER_PIXELS },
  );
  const src = stage.renderToCanvas({ width: req.width, height: req.height, transparent: true });
  const rw = src.width;
  const rh = src.height;
  if (!rw || !rh) {
    throw new UserError(
      'The image could not be rendered: there may not be enough graphics memory. Choose a smaller size.',
    );
  }
  const crop = measureContent(src) ?? { x: 0, y: 0, w: rw, h: rh };
  const fit = fitInside(crop.w, crop.h, availW, availH);
  const content = resampleRegion(src, crop, fit.width, fit.height);
  if (s.sizing === 'canvas') {
    const x = Math.round((s.width - fit.width) / 2);
    const y = Math.round((s.height - fit.height) / 2);
    return { content, placement: { width: s.width, height: s.height, x, y } };
  }
  const placement = { width: fit.width + 2 * s.margin, height: fit.height + 2 * s.margin, x: s.margin, y: s.margin };
  return { content, placement };
}

/** Step 4: paint the background over the whole output and composite the content over it. */
function composite(
  content: HTMLCanvasElement,
  { width, height, x, y }: Placement,
  s: RenderSettings,
  background: BackgroundSettings,
): HTMLCanvasElement {
  const opaque = s.format === 'jpeg';
  const out = createCanvas(width, height);
  const g = get2d(out);
  if (s.background === 'scene') {
    paintBackground(g, background, { width, height }, { opaque });
  } else if (opaque) {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, width, height);
  }
  g.drawImage(content, x, y);
  releaseCanvas(content);
  return out;
}

/** Step 5: encode the output in the settings' format, with the print resolution for PNG and JPEG. */
async function encodeImage(out: HTMLCanvasElement, s: RenderSettings): Promise<Blob> {
  const { format } = s;
  const mime = mimeFor(format);
  const blob = await canvasToBlob(out, mime, format === 'png' ? undefined : s.quality);
  releaseCanvas(out);
  if (blob.type && blob.type !== mime) {
    // Engines fall back to PNG silently for unsupported types (Safari + WebP).
    if (format === 'webp') {
      throw webpError();
    }
    throw new UserError(`The image could not be encoded as ${format.toUpperCase()}. Choose another format.`);
  }
  if (format === 'png') {
    return setPngDpi(blob, RENDER_DPI);
  }
  if (format === 'jpeg') {
    return setJpegDpi(blob, RENDER_DPI);
  }
  return blob;
}

function mimeFor(format: ImageFormat): string {
  return format === 'jpeg' ? 'image/jpeg' : `image/${format}`;
}

/** What the user sees when this engine cannot encode a WebP image. */
export const WEBP_IMAGE_UNSUPPORTED = 'This system cannot encode WebP images. Choose PNG or JPEG.';

/**
 * Return a PNG blob with a pHYs chunk set to `dpi`. Non-PNG input is returned unchanged, and so is a
 * malformed PNG, with a log entry: the image is still worth more than a failed render.
 */
export async function setPngDpi(blob: Blob, dpi: number): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (!isPng(bytes)) {
    return blob;
  }
  try {
    return new Blob([setPngPhys(bytes, dpi)], { type: 'image/png' });
  } catch (e) {
    log.warn(`Cannot set the PNG's resolution to ${dpi} dpi, so it is saved without one`, e);
    return blob;
  }
}

/** Return a JPEG blob whose JFIF density is `dpi`. Non-JPEG input is returned unchanged. */
async function setJpegDpi(blob: Blob, dpi: number): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (!isJpeg(bytes)) {
    return blob;
  }
  return new Blob([setJpegDensity(bytes, dpi)], { type: 'image/jpeg' });
}

/**
 * Paint the scene background over the whole canvas.
 *  - 'color'    → solid `color`
 *  - 'gradient' → the SAME radial gradient as the on-screen preview (`color` in the center,
 *                 slightly above the middle → `color2` at the corners); delegated to
 *                 scene/background.ts so preview and render can never drift apart
 *  - 'transparent' → nothing (or white when `opaque`, e.g. for JPEG)
 */
export function paintBackground(
  g: CanvasRenderingContext2D,
  bg: BackgroundSettings,
  { width, height }: { width: number; height: number },
  { opaque = false }: { opaque?: boolean } = {},
): void {
  if (bg.mode === 'transparent') {
    if (!opaque) {
      return;
    }
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, width, height);
    return;
  }
  paintSceneBackground(g, width, height, bg);
}

function normalizeSettings(s: RenderSettings): RenderSettings {
  const width = clampInt(s.width, 1, MAX_RENDER_SIZE, DEFAULT_RENDER.width);
  const height = clampInt(s.height, 1, MAX_RENDER_SIZE, DEFAULT_RENDER.height);
  // Margin: never more than leaves a 1 px content box.
  const maxMargin = Math.max(0, Math.floor((Math.min(width, height) - 1) / 2));
  const margin = clampInt(s.margin, 0, maxMargin, Math.min(DEFAULT_RENDER.margin, maxMargin));
  const q = typeof s.quality === 'number' && Number.isFinite(s.quality) ? s.quality : DEFAULT_RENDER.quality;
  const format: ImageFormat = s.format === 'jpeg' || s.format === 'webp' ? s.format : 'png';
  return {
    width,
    height,
    margin,
    format,
    quality: Math.max(0.05, Math.min(1, q)),
    sizing: s.sizing === 'canvas' ? 'canvas' : 'trim',
    background: s.background === 'scene' ? 'scene' : 'transparent',
  };
}

function webpError(): UserError {
  return new UserError(WEBP_IMAGE_UNSUPPORTED);
}

function measureContent(src: HTMLCanvasElement): PixelRect | null {
  const g = src.getContext('2d');
  if (!g) {
    return null;
  }
  const { data } = g.getImageData(0, 0, src.width, src.height);
  return findAlphaBounds(data, src.width, src.height, ALPHA_THRESHOLD);
}

/**
 * Copy `rect` of `src` into a new dw×dh canvas. Downscales by repeated halving (each step with
 * high-quality smoothing) until within 2× of the target – avoids the aliasing of a single large
 * bilinear reduction. Upscaling is a single high-quality draw.
 */
function resampleRegion(src: CanvasImageSource, rect: PixelRect, dw: number, dh: number): HTMLCanvasElement {
  let cur: CanvasImageSource = src;
  let sx = rect.x;
  let sy = rect.y;
  let cw = rect.w;
  let ch = rect.h;
  let prev: HTMLCanvasElement | null = null;
  while (cw >= dw * 2 || ch >= dh * 2) {
    const nw = Math.max(dw, Math.ceil(cw / 2));
    const nh = Math.max(dh, Math.ceil(ch / 2));
    if (nw === cw && nh === ch) {
      break;
    }
    const c = createCanvas(nw, nh);
    const g = get2d(c);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, sx, sy, cw, ch, 0, 0, nw, nh);
    if (prev) {
      releaseCanvas(prev);
    }
    prev = c;
    cur = c;
    sx = 0;
    sy = 0;
    cw = nw;
    ch = nh;
  }
  const out = createCanvas(dw, dh);
  const g = get2d(out);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(cur, sx, sy, cw, ch, 0, 0, dw, dh);
  if (prev) {
    releaseCanvas(prev);
  }
  return out;
}

function canvasToBlob(c: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob(
      (b) => {
        if (b) {
          resolve(b);
        } else {
          reject(
            new UserError('The image could not be encoded: there may not be enough memory. Choose a smaller size.'),
          );
        }
      },
      mime,
      quality,
    );
  });
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function get2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = c.getContext('2d');
  if (!g) {
    throw new UserError('Not enough memory for an image this large. Choose a smaller size.');
  }
  return g;
}

/** Free a temporary canvas' backing store immediately (WebKit has a global canvas memory cap). */
function releaseCanvas(c: HTMLCanvasElement): void {
  c.width = 0;
  c.height = 0;
}
