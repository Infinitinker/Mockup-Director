/**
 * Animation render (GIF / animated WebP / MP4).
 *
 * Pipeline per frame (frames are streamed – only the encoded output is kept in memory):
 *  1. stage.beginAnimation() computes ONE framing that fits the union of all frames for the
 *     content box (output size minus margins); frames are rendered transparently, supersampled
 *     (up to 2×) for clean edges.
 *  2. The frame is downscaled into the output canvas over the background (painted once):
 *     transparent, the scene background, or white (MP4 has no alpha).
 *  3. The output canvas goes straight into the encoder; the event loop gets a turn after every
 *     frame so the interface (progress bar, Cancel button) stays responsive.
 * The stage is always restored (try/finally), also on errors and cancellation.
 */
import type { AnimationFormat, AnimationSettings } from '../../core/types/render.ts';
import type { AnimationRenderSession, BackgroundSettings, StageAPI } from '../../core/types/scene.ts';
import { UserError } from '../../core/errors.ts';
import { paintBackground } from '../image.ts';
import { animationFormatSupport } from '../formats.ts';
import { AnimationCanceled, MP4_UNSUPPORTED, WEBP_ANIMATION_UNSUPPORTED } from './errors.ts';
import { createEncoder, encodeFailed, type FrameEncoder, type OutputFrame } from './encoders.ts';
import { normalizeAnimationSettings, outputSizeOf } from './settings.ts';
import { motionAngles } from './motion.ts';

type AnimationPhase = 'prepare' | 'palette' | 'frames' | 'finalize';

export interface AnimationProgress {
  phase: AnimationPhase;
  /** Frames done in this phase. */
  done: number;
  /** Frames in this phase. */
  total: number;
}

interface AnimationRenderOptions {
  /** Scene preview background (used for background 'scene'). */
  background: BackgroundSettings;
  onProgress?: (p: AnimationProgress) => void;
  signal?: AbortSignal;
}

export interface AnimationResult {
  blob: Blob;
  format: AnimationFormat;
  width: number;
  height: number;
  frames: number;
}

/** The output size, the margin and the content box inside it, and the size of the supersampled render. */
interface FrameLayout {
  width: number;
  height: number;
  margin: number;
  contentWidth: number;
  contentHeight: number;
  renderWidth: number;
  renderHeight: number;
}

/** What a render holds until it ends: its canvases, the encoder and the stage's animation session. */
interface Held {
  canvases: HTMLCanvasElement[];
  encoder: FrameEncoder | null;
  session: AnimationRenderSession | null;
  /** The encoder finished its file, so there is nothing to cancel. */
  finished: boolean;
}

/** What the steps of a render share: cancellation, progress, the number of frames and drawing one. */
interface Job {
  checkAbort: () => void;
  progress: (phase: AnimationPhase, done: number, total: number) => void;
  frames: number;
  /** Draw frame `i` into the output canvas. */
  draw: (i: number) => void;
  out: OutputFrame;
}

/** Pixel budget of one supersampled render (keeps per-frame GPU readback reasonable). */
const MAX_RENDER_PIXELS = 6_000_000;
/** Global GIF palette: number of evenly spaced frames sampled before encoding. */
const PALETTE_SAMPLES = 8;

/** Render and encode the animation of the current stage. */
export async function renderAnimation(
  stage: StageAPI,
  raw: AnimationSettings,
  opts: AnimationRenderOptions,
): Promise<AnimationResult> {
  const s = normalizeAnimationSettings(raw, animationFormatSupport());
  if (s.format !== raw.format) {
    throw raw.format === 'webp' ? new UserError(WEBP_ANIMATION_UNSUPPORTED) : new UserError(MP4_UNSUPPORTED);
  }
  if (!stage.beginAnimation) {
    throw new UserError(
      'Rendering an animation needs the 3D preview, but WebGL does not work on this computer. Update the graphics drivers, then restart Mockup Director.',
    );
  }
  const { signal } = opts;
  const checkAbort = () => {
    if (signal?.aborted) {
      throw new AnimationCanceled();
    }
  };
  const progress = (phase: AnimationPhase, done: number, total: number) => opts.onProgress?.({ phase, done, total });

  const layout = frameLayout(s);
  const { width: W, height: H } = layout;
  const angles = motionAngles(s);
  const n = angles.length;
  progress('prepare', 0, n);

  // Everything that allocates (canvases, the MP4 encoder) happens inside the try block, so the
  // finally clause releases it on every path – errors and cancellation included.
  const held: Held = { canvases: [], encoder: null, session: null, finished: false };
  try {
    checkAbort();
    const bg = backgroundCanvas(s, layout, opts.background, held);
    const encoder = await createEncoder(s, {
      width: W,
      height: H,
      frames: n,
      transparent: !bg,
      background: opts.background,
    });
    held.encoder = encoder;
    const renderCanvas = hold(held, createCanvas(layout.renderWidth, layout.renderHeight));
    const outCanvas = hold(held, createCanvas(W, H));
    const out = { canvas: outCanvas, context: get2d(outCanvas, { willReadFrequently: s.format === 'gif' }) };
    checkAbort();
    const session = stage.beginAnimation({
      angles,
      width: layout.renderWidth,
      height: layout.renderHeight,
      useViewZoomPan: s.useViewZoomPan,
    });
    held.session = session;
    const draw = (i: number) => {
      session.renderFrame(i, renderCanvas);
      drawFrame(out.context, renderCanvas, bg, layout);
    };
    const job: Job = { checkAbort, progress, frames: n, draw, out };
    await samplePalette(job, encoder);
    await encodeFrames(job, encoder);
    // The 3D work is done – give the viewport back before the (possibly slower) finishing step.
    session.end();
    held.session = null;
    const blob = await finishFile(job, held, encoder);
    return { blob, format: s.format, width: W, height: H, frames: n };
  } finally {
    releaseHeld(held);
  }
}

/** The output size, its margin (at most what leaves a pixel of content) and the render size, up to 2× supersampled. */
function frameLayout(s: AnimationSettings): FrameLayout {
  const { width, height } = outputSizeOf(s);
  const margin = Math.min(s.margin, Math.max(0, Math.floor((Math.min(width, height) - 2) / 2)));
  const contentWidth = Math.max(1, width - 2 * margin);
  const contentHeight = Math.max(1, height - 2 * margin);
  const factor = Math.max(1, Math.min(2, Math.sqrt(MAX_RENDER_PIXELS / (contentWidth * contentHeight))));
  return {
    width,
    height,
    margin,
    contentWidth,
    contentHeight,
    renderWidth: Math.max(1, Math.round(contentWidth * factor)),
    renderHeight: Math.max(1, Math.round(contentHeight * factor)),
  };
}

/**
 * The background painted once and reused for every frame, or null when the output stays transparent: MP4 has no
 * alpha, so it starts from white and a (partly) transparent scene background can never leave undefined pixels behind.
 */
function backgroundCanvas(
  s: AnimationSettings,
  layout: FrameLayout,
  background: BackgroundSettings,
  held: Held,
): HTMLCanvasElement | null {
  const opaque = s.format === 'mp4';
  const wantScene = s.background === 'scene';
  if (!(opaque || (wantScene && background.mode !== 'transparent'))) {
    return null;
  }
  const { width, height } = layout;
  const bg = hold(held, createCanvas(width, height));
  const g = get2d(bg);
  if (opaque) {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, width, height);
  }
  if (wantScene) {
    paintBackground(g, background, { width, height }, { opaque });
  }
  return bg;
}

/** Draw the rendered frame into the output canvas, over the background, scaled into the content box. */
function drawFrame(
  og: CanvasRenderingContext2D,
  rendered: HTMLCanvasElement,
  bg: HTMLCanvasElement | null,
  layout: FrameLayout,
): void {
  const { width, height, margin, contentWidth, contentHeight, renderWidth, renderHeight } = layout;
  og.clearRect(0, 0, width, height);
  if (bg) {
    og.drawImage(bg, 0, 0);
  }
  og.imageSmoothingEnabled = true;
  og.imageSmoothingQuality = 'high';
  og.drawImage(rendered, 0, 0, renderWidth, renderHeight, margin, margin, contentWidth, contentHeight);
}

/** GIF with a global palette: analyze a few evenly spaced frames first. */
async function samplePalette(job: Job, encoder: FrameEncoder): Promise<void> {
  if (!encoder.needsPaletteSamples) {
    return;
  }
  const n = job.frames;
  const count = Math.min(n, PALETTE_SAMPLES);
  for (let k = 0; k < count; k++) {
    job.checkAbort();
    job.draw(Math.floor((k * n) / count));
    encoder.addPaletteSample(job.out);
    job.progress('palette', k + 1, count);
    await yieldToUi();
  }
}

/** Draw and encode every frame. */
async function encodeFrames(job: Job, encoder: FrameEncoder): Promise<void> {
  for (let i = 0; i < job.frames; i++) {
    job.checkAbort();
    job.draw(i);
    await encoder.addFrame(job.out, i);
    job.progress('frames', i + 1, job.frames);
    await yieldToUi();
  }
}

/** Finish the encoder's file; Cancel pressed while it was being finished still cancels. */
async function finishFile(job: Job, held: Held, encoder: FrameEncoder): Promise<Blob> {
  job.checkAbort();
  job.progress('finalize', 0, 1);
  await yieldToUi();
  const blob = await encoder.finish();
  held.finished = true;
  // Cancel pressed while the file was being finished: do not hand the file to the save dialog.
  job.checkAbort();
  job.progress('finalize', 1, 1);
  if (blob.size === 0) {
    throw encodeFailed();
  }
  return blob;
}

/** Give back what the render holds: the stage's viewport, an unfinished encoder and the canvases' memory. */
function releaseHeld(held: Held): void {
  held.session?.end();
  if (held.encoder && !held.finished) {
    held.encoder.cancel();
  }
  for (const c of held.canvases) {
    release(c);
  }
}

/** Keep `c` among the canvases the render releases, and return it. */
function hold(held: Held, c: HTMLCanvasElement): HTMLCanvasElement {
  held.canvases.push(c);
  return c;
}

/**
 * Let the browser paint and handle input (rAF while visible). When the window is hidden / minimized,
 * rAF does not fire and timers are throttled to about one per second, so a MessageChannel task is
 * used instead – the render keeps its speed in the background.
 */
function yieldToUi(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof document !== 'undefined' && document.hidden && typeof MessageChannel === 'function') {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => {
        ch.port1.close();
        resolve();
      };
      ch.port2.postMessage(0);
      return;
    }
    let done = false;
    const go = () => {
      if (done) {
        return;
      }
      done = true;
      resolve();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(go);
    }
    setTimeout(go, 34);
  });
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function get2d(
  c: HTMLCanvasElement,
  { willReadFrequently = false }: { willReadFrequently?: boolean } = {},
): CanvasRenderingContext2D {
  const g = c.getContext('2d', willReadFrequently ? { willReadFrequently: true } : undefined);
  if (!g) {
    throw new UserError('Not enough memory for an animation this large. Reduce the size.');
  }
  return g;
}

function release(c: HTMLCanvasElement): void {
  c.width = 0;
  c.height = 0;
}
