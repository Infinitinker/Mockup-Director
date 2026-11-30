/** RGBA frames for the GIF tests, drawn from a function of each pixel, and a helper that encodes them. */
import { GifAnimationEncoder, type GifEncoderOptions } from '../../../src/render/animation/gif.ts';

export type Rgba = readonly [number, number, number, number];
export type Rgb = readonly [number, number, number];

/** Colors that land in different histogram bins and are far enough apart to come back exactly. */
export const LIGHT: Rgb = [240, 240, 240];
export const RED: Rgb = [200, 40, 40];
export const GREEN: Rgb = [40, 200, 40];
export const BLUE: Rgb = [40, 40, 200];
export const DARK: Rgb = [16, 16, 16];

export const opaque = (c: Rgb): Rgba => [c[0], c[1], c[2], 255];
export const CLEAR: Rgba = [0, 0, 0, 0];

/** An RGBA frame filled by `pixel`. */
export function frame(width: number, height: number, pixel: (x: number, y: number) => Rgba): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out.set(pixel(x, y), (y * width + x) * 4);
    }
  }
  return out;
}

/** Whether (x, y) is in the square `size` wide whose top-left corner is (left, top). */
export const inside = (x: number, y: number, left: number, top: number, size: number) =>
  x >= left && x < left + size && y >= top && y < top + size;

/** Encodes `frames` with their delays, after feeding `samples` for the global palette, and returns the file. */
export async function encode(
  options: GifEncoderOptions,
  frames: readonly Uint8ClampedArray[],
  delays: readonly number[],
  samples: readonly Uint8ClampedArray[] = [],
): Promise<{ bytes: Uint8Array; blob: Blob }> {
  const encoder = new GifAnimationEncoder(options);
  for (const s of samples) {
    encoder.addPaletteSample(s);
  }
  frames.forEach((f, i) => {
    encoder.addFrame(f, delays[i]);
  });
  const blob = encoder.finish();
  return { bytes: new Uint8Array(await blob.arrayBuffer()), blob };
}
