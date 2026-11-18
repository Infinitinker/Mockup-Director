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
import type { BackgroundSettings, StageAPI } from '../../core/types/scene.ts';
import { UserError } from '../../core/errors.ts';
import { paintBackground } from '../image.ts';
import { animationFormatSupport } from '../formats.ts';
import { AnimationCanceled, MP4_SIZE_UNSUPPORTED, MP4_UNSUPPORTED, WEBP_ANIMATION_UNSUPPORTED } from './errors.ts';
import { GifAnimationEncoder } from './gif.ts';
import { AnimatedWebpWriter } from './webp.ts';
import { Mp4Writer } from './mp4.ts';
import { normalizeAnimationSettings, outputSizeOf } from './settings.ts';
import { frameDelays, motionAngles } from './motion.ts';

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

/** Pixel budget of one supersampled render (keeps per-frame GPU readback reasonable). */
const MAX_RENDER_PIXELS = 6_000_000;
/** Global GIF palette: number of evenly spaced frames sampled before encoding. */
const PALETTE_SAMPLES = 8;

const QUALITY_WEBP: Record<AnimationSettings['quality'], number> = { low: 0.6, medium: 0.8, high: 0.92 };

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

  const { width: W, height: H } = outputSizeOf(s);
  const margin = Math.min(s.margin, Math.max(0, Math.floor((Math.min(W, H) - 2) / 2)));
  const cw = Math.max(1, W - 2 * margin);
  const ch = Math.max(1, H - 2 * margin);
  const factor = Math.max(1, Math.min(2, Math.sqrt(MAX_RENDER_PIXELS / (cw * ch))));
  const rw = Math.max(1, Math.round(cw * factor));
  const rh = Math.max(1, Math.round(ch * factor));
  const angles = motionAngles(s);
  const n = angles.length;
  const { fps } = s;
  progress('prepare', 0, n);

  const opaque = s.format === 'mp4';
  const wantScene = s.background === 'scene';
  const delaysCs = frameDelays(n, fps, 100);
  const delaysMs = frameDelays(n, fps, 1000);

  // Everything that allocates (canvases, the MP4 encoder) happens inside the try block, so the
  // finally clause releases it on every path – errors and cancellation included.
  let bg: HTMLCanvasElement | null = null;
  let render: HTMLCanvasElement | null = null;
  let out: HTMLCanvasElement | null = null;
  let gif: GifAnimationEncoder | null = null;
  let webp: AnimatedWebpWriter | null = null;
  let mp4: Mp4Writer | null = null;
  let session: ReturnType<NonNullable<StageAPI['beginAnimation']>> | null = null;
  let finished = false;
  try {
    checkAbort();

    // Background (painted once, reused for every frame).
    if (opaque || (wantScene && opts.background.mode !== 'transparent')) {
      bg = createCanvas(W, H);
      const g = get2d(bg);
      if (opaque) {
        // MP4 has no alpha: start from white so a (partly) transparent scene background can never
        // leave undefined pixels behind.
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, W, H);
      }
      if (wantScene) {
        paintBackground(g, opts.background, { width: W, height: H }, { opaque });
      }
    }
    const transparentOut = !bg;

    // Encoder.
    if (s.format === 'gif') {
      gif = new GifAnimationEncoder({
        width: W,
        height: H,
        transparent: transparentOut,
        matte: matteFor(opts.background),
        dither: s.dither,
        palette: s.palette,
      });
    } else if (s.format === 'webp') {
      webp = new AnimatedWebpWriter(W, H);
    } else {
      try {
        mp4 = await Mp4Writer.create(W, H, fps, s.quality);
      } catch (e) {
        throw new UserError(MP4_SIZE_UNSUPPORTED, { cause: e });
      }
      if (!mp4) {
        throw new UserError(MP4_SIZE_UNSUPPORTED);
      }
    }

    const renderCanvas = createCanvas(rw, rh);
    render = renderCanvas;
    const outCanvas = createCanvas(W, H);
    out = outCanvas;
    const og = get2d(outCanvas, { willReadFrequently: s.format === 'gif' });
    checkAbort();
    const activeSession = stage.beginAnimation({ angles, width: rw, height: rh, useViewZoomPan: s.useViewZoomPan });
    session = activeSession;
    const frame = (i: number) => {
      activeSession.renderFrame(i, renderCanvas);
      og.clearRect(0, 0, W, H);
      if (bg) {
        og.drawImage(bg, 0, 0);
      }
      og.imageSmoothingEnabled = true;
      og.imageSmoothingQuality = 'high';
      og.drawImage(renderCanvas, 0, 0, rw, rh, margin, margin, cw, ch);
    };

    // GIF with a global palette: analyze a few evenly spaced frames first.
    if (gif?.needsPaletteSamples) {
      const count = Math.min(n, PALETTE_SAMPLES);
      for (let k = 0; k < count; k++) {
        checkAbort();
        frame(Math.floor((k * n) / count));
        gif.addPaletteSample(og.getImageData(0, 0, W, H).data);
        progress('palette', k + 1, count);
        await yieldToUi();
      }
    }

    for (let i = 0; i < n; i++) {
      checkAbort();
      frame(i);
      if (gif) {
        gif.addFrame(og.getImageData(0, 0, W, H).data, delaysCs[i]);
      } else if (webp) {
        const blob = await canvasToBlob(outCanvas, 'image/webp', QUALITY_WEBP[s.quality]);
        if (blob.type && blob.type !== 'image/webp') {
          throw new UserError(WEBP_ANIMATION_UNSUPPORTED);
        }
        webp.addFrame(new Uint8Array(await blob.arrayBuffer()), delaysMs[i]);
      } else if (mp4) {
        await mp4.addFrame(outCanvas);
      }
      progress('frames', i + 1, n);
      await yieldToUi();
    }
    // The 3D work is done – give the viewport back before the (possibly slower) finishing step.
    session.end();
    session = null;

    checkAbort();
    progress('finalize', 0, 1);
    await yieldToUi();
    let blob: Blob;
    if (gif) {
      blob = gif.finish();
    } else if (webp) {
      blob = webp.finish();
    } else if (mp4) {
      blob = await mp4.finish();
    } else {
      throw new Error('The animation has no encoder.');
    }
    finished = true;
    // Cancel pressed while the file was being finished: do not hand the file to the save dialog.
    checkAbort();
    progress('finalize', 1, 1);
    if (blob.size === 0) {
      throw encodeFailed();
    }
    return { blob, format: s.format, width: W, height: H, frames: n };
  } finally {
    session?.end();
    if (mp4 && !finished) {
      void mp4.cancel();
    }
    if (render) {
      release(render);
    }
    if (out) {
      release(out);
    }
    if (bg) {
      release(bg);
    }
  }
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

/** A `#rrggbb` color and its three channels. */
const HEX_COLOR = /^#(?<r>[0-9a-f]{2})(?<g>[0-9a-f]{2})(?<b>[0-9a-f]{2})$/iu;

/** Matte for GIF anti-aliased / semi-transparent pixels: the scene's main color, else white. */
function matteFor(bg: BackgroundSettings): [number, number, number] {
  const channels = bg.mode === 'transparent' ? undefined : HEX_COLOR.exec(bg.color)?.groups;
  if (!channels) {
    return [255, 255, 255];
  }
  const { r, g, b } = channels;
  return [Number.parseInt(r, 16), Number.parseInt(g, 16), Number.parseInt(b, 16)];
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

function canvasToBlob(c: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(encodeFailed())), mime, quality);
  });
}

function encodeFailed(): UserError {
  return new UserError('The animation could not be encoded: there may not be enough memory. Reduce the size.');
}
