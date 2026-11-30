/**
 * Pins the bytes the animated GIF encoder writes, by snapshot: the length and a hash of the file for each kind of
 * animation (a global or a per-frame palette, opaque or transparent, each dithering, a color table the LZW codes
 * fill), and the whole file of the smallest one. gif.test.ts reads the files back to check they are right; this test
 * catches any change to them, such as a different palette, dither pattern or code size. When a change is meant,
 * check that gif.test.ts still passes, then update the snapshot (`npx vitest run tests/render/animation -u`).
 */
import { describe, expect, it } from 'vitest';
import type { GifEncoderOptions } from '../../../src/render/animation/gif.ts';
import { fnvHash } from '../../hash.ts';
import { randomInt, seededRandom } from '../../random.ts';
import { BLUE, CLEAR, DARK, encode, frame, GREEN, inside, LIGHT, opaque, RED } from './gifFrames.ts';

/** One animation: the encoder's options, its frames with their delays, and the samples for a global palette. */
interface Animation {
  options: GifEncoderOptions;
  frames: Uint8ClampedArray[];
  delays: number[];
  samples?: Uint8ClampedArray[];
}

/** The file's length and a hash of its bytes. */
async function fingerprint({ options, frames, delays, samples }: Animation): Promise<string> {
  const { bytes } = await encode(options, frames, delays, samples);
  const hash = fnvHash();
  hash.add(bytes);
  return `${bytes.length} bytes, ${hash.hex()}`;
}

/** A 12 × 10 red square at `left` on a light background, with one pixel at (x, y) set to `color` when given. */
function square(left: number, tweak?: { x: number; y: number; color: readonly [number, number, number] }) {
  return frame(12, 10, (x, y) => {
    if (tweak && x === tweak.x && y === tweak.y) {
      return opaque(tweak.color);
    }
    return opaque(inside(x, y, left, 3, 4) ? RED : LIGHT);
  });
}

/** A 12 × 10 red sprite at `left` over clear pixels, with a row of green at alpha 200 and a row of blue at 127/128. */
function sprite(left: number) {
  return frame(12, 10, (x, y) => {
    if (inside(x, y, left, 1, 4)) {
      return opaque(RED);
    }
    if (y === 7) {
      return [GREEN[0], GREEN[1], GREEN[2], 200];
    }
    if (y === 8) {
      return [BLUE[0], BLUE[1], BLUE[2], x < 6 ? 127 : 128];
    }
    return CLEAR;
  });
}

/** A 48 × 32 gradient of more colors than a palette holds, moved along by `shift`. */
function gradient(shift: number) {
  return frame(48, 32, (x, y) => [x * 5, y * 7, ((x + y + shift) * 3) % 256, 255]);
}

const opaqueGlobal = { transparent: false, palette: 'global' } as const;
const gradients = () => [gradient(0), gradient(16), gradient(32)];

const ANIMATIONS: Record<string, () => Animation> = {
  'a square that moves and changes a pixel, global palette, three loops': () => ({
    options: { width: 12, height: 10, ...opaqueGlobal, dither: 'none', loopCount: 3 },
    frames: [
      square(1),
      square(6),
      square(6, { x: 0, y: 0, color: [242, 240, 240] }),
      square(6, { x: 11, y: 9, color: BLUE }),
    ],
    delays: [7, 8.4, 9.6, 5],
  }),
  'a transparent sprite, global palette': () => ({
    options: { width: 12, height: 10, transparent: true, dither: 'none', palette: 'global' },
    frames: [sprite(1), sprite(6)],
    delays: [3, 4],
  }),
  'a transparent sprite over a dark matte at threshold 200, global palette': () => ({
    options: {
      width: 12,
      height: 10,
      transparent: true,
      alphaThreshold: 200,
      matte: [16, 16, 16],
      dither: 'none',
      palette: 'global',
    },
    frames: [sprite(1), sprite(6)],
    delays: [3, 4],
  }),
  'stripes and a checkerboard, a palette per frame': () => ({
    options: { width: 9, height: 7, transparent: false, dither: 'none', palette: 'frame' },
    frames: [
      frame(9, 7, (x) => opaque([RED, GREEN, BLUE][Math.floor(x / 3)])),
      frame(9, 7, (x, y) => opaque((x + y) % 2 ? DARK : LIGHT)),
    ],
    delays: [2, 2],
  }),
  'a transparent sprite, a palette per frame': () => ({
    options: { width: 12, height: 10, transparent: true, dither: 'none', palette: 'frame' },
    frames: [sprite(1), sprite(6)],
    delays: [5, 5],
  }),
  'a gradient without dithering, global palette from samples': () => ({
    options: { width: 48, height: 32, ...opaqueGlobal, dither: 'none' },
    frames: gradients(),
    delays: [4, 4, 4],
    samples: gradients(),
  }),
  'a gradient with Floyd–Steinberg dithering, global palette from samples': () => ({
    options: { width: 48, height: 32, ...opaqueGlobal, dither: 'floyd' },
    frames: gradients(),
    delays: [4, 4, 4],
    samples: gradients(),
  }),
  'a gradient with ordered dithering, global palette from samples': () => ({
    options: { width: 48, height: 32, ...opaqueGlobal, dither: 'ordered' },
    frames: gradients(),
    delays: [4, 4, 4],
    samples: gradients(),
  }),
  'a gradient with Floyd–Steinberg dithering, a palette per frame': () => ({
    options: { width: 48, height: 32, transparent: false, dither: 'floyd', palette: 'frame' },
    frames: gradients(),
    delays: [4, 4, 4],
  }),
  'noise that fills the LZW table, a palette per frame': () => {
    const random = seededRandom(42);
    const noise = frame(96, 96, () => [
      randomInt(random, 0, 255),
      randomInt(random, 0, 255),
      randomInt(random, 0, 255),
      255,
    ]);
    return {
      options: { width: 96, height: 96, transparent: false, dither: 'none', palette: 'frame' },
      frames: [noise],
      delays: [1],
    };
  },
  'no frames': () => ({
    options: { width: 4, height: 3, ...opaqueGlobal, dither: 'none' },
    frames: [],
    delays: [],
  }),
};

describe('the bytes GifAnimationEncoder writes', () => {
  it('writes the file in the snapshot for a single 2 × 2 frame', async () => {
    const { bytes } = await encode(
      { width: 2, height: 2, ...opaqueGlobal, dither: 'none' },
      [frame(2, 2, (x, y) => opaque((x + y) % 2 ? BLUE : RED))],
      [10],
    );
    expect(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ')).toMatchSnapshot();
  });

  it.each(Object.keys(ANIMATIONS))('writes the file in the snapshot for %s', async (name) => {
    expect(await fingerprint(ANIMATIONS[name]())).toMatchSnapshot();
  });
});
