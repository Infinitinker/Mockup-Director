/**
 * The animation formats' encoders behind one interface (GIF, animated WebP, MP4): each is made for the settings
 * and fed the output canvas frame by frame.
 */
import type { AnimationSettings } from '../../core/types/render.ts';
import type { BackgroundSettings } from '../../core/types/scene.ts';
import { UserError } from '../../core/errors.ts';
import { MP4_SIZE_UNSUPPORTED, WEBP_ANIMATION_UNSUPPORTED } from './errors.ts';
import { GifAnimationEncoder } from './gif.ts';
import { AnimatedWebpWriter } from './webp.ts';
import { Mp4Writer } from './mp4.ts';
import { frameDelays } from './motion.ts';

/** The output canvas a frame is drawn into, with its 2D context. */
export interface OutputFrame {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
}

/** One animation format's encoder. */
export interface FrameEncoder {
  /** True when the encoder wants palette samples (GIF with a global palette) before the first frame. */
  readonly needsPaletteSamples: boolean;
  /** Feed the output canvas as a palette sample. */
  addPaletteSample: (frame: OutputFrame) => void;
  /** Encode the output canvas as frame `i`. */
  addFrame: (frame: OutputFrame, i: number) => Promise<void>;
  /** Finish the file and return it. */
  finish: () => Promise<Blob>;
  /** Give back what an encoder that was not finished holds. */
  cancel: () => void;
}

/** What every encoder needs besides the settings. */
export interface EncoderOptions {
  width: number;
  height: number;
  /** The number of frames. */
  frames: number;
  /** The output keeps transparency (no background is painted under the frames). */
  transparent: boolean;
  /** The scene preview's background, whose color is the GIF's matte. */
  background: BackgroundSettings;
}

const QUALITY_WEBP: Record<AnimationSettings['quality'], number> = { low: 0.6, medium: 0.8, high: 0.92 };

/** The encoder of the settings' format; MP4 is refused when this engine cannot encode it at this size. */
export async function createEncoder(s: AnimationSettings, o: EncoderOptions): Promise<FrameEncoder> {
  if (s.format === 'gif') {
    return gifEncoder(s, o);
  }
  if (s.format === 'webp') {
    return webpEncoder(s, o);
  }
  let mp4: Mp4Writer | null;
  try {
    mp4 = await Mp4Writer.create(o.width, o.height, s.fps, s.quality);
  } catch (e) {
    throw new UserError(MP4_SIZE_UNSUPPORTED, { cause: e });
  }
  if (!mp4) {
    throw new UserError(MP4_SIZE_UNSUPPORTED);
  }
  return mp4Encoder(mp4);
}

/** GIF: the canvas's pixels, with delays in centiseconds. */
function gifEncoder(s: AnimationSettings, o: EncoderOptions): FrameEncoder {
  const { width, height } = o;
  const gif = new GifAnimationEncoder({
    width,
    height,
    transparent: o.transparent,
    matte: matteFor(o.background),
    dither: s.dither,
    palette: s.palette,
  });
  const delays = frameDelays(o.frames, s.fps, 100);
  return {
    get needsPaletteSamples() {
      return gif.needsPaletteSamples;
    },
    addPaletteSample: ({ context }) => gif.addPaletteSample(context.getImageData(0, 0, width, height).data),
    addFrame: ({ context }, i) => {
      gif.addFrame(context.getImageData(0, 0, width, height).data, delays[i]);
      return Promise.resolve();
    },
    finish: () => Promise.resolve(gif.finish()),
    cancel: () => undefined,
  };
}

/** Animated WebP: each frame encoded by the engine as a still WebP, with delays in milliseconds. */
function webpEncoder(s: AnimationSettings, o: EncoderOptions): FrameEncoder {
  const webp = new AnimatedWebpWriter(o.width, o.height);
  const delays = frameDelays(o.frames, s.fps, 1000);
  const quality = QUALITY_WEBP[s.quality];
  return {
    needsPaletteSamples: false,
    addPaletteSample: () => undefined,
    addFrame: async ({ canvas }, i) => {
      const blob = await canvasToBlob(canvas, 'image/webp', quality);
      if (blob.type && blob.type !== 'image/webp') {
        throw new UserError(WEBP_ANIMATION_UNSUPPORTED);
      }
      webp.addFrame(new Uint8Array(await blob.arrayBuffer()), delays[i]);
    },
    finish: () => Promise.resolve(webp.finish()),
    cancel: () => undefined,
  };
}

/** MP4: the canvas encoded as H.264 by the engine. */
function mp4Encoder(mp4: Mp4Writer): FrameEncoder {
  return {
    needsPaletteSamples: false,
    addPaletteSample: () => undefined,
    addFrame: ({ canvas }) => mp4.addFrame(canvas),
    finish: () => mp4.finish(),
    cancel: () => {
      void mp4.cancel();
    },
  };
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

function canvasToBlob(c: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(encodeFailed())), mime, quality);
  });
}

/** The error of an encoder that produced nothing, most likely for lack of memory. */
export function encodeFailed(): UserError {
  return new UserError('The animation could not be encoded: there may not be enough memory. Reduce the size.');
}
