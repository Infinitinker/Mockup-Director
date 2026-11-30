/**
 * The limits on artwork in src/core/images.ts: files over the byte limit are refused before they are read, images
 * over the pixel limit before they are decoded (or, when the header does not say, once decoded, before they are
 * drawn), with messages that name the file, its size and the limit; every failure to read a file or make its data URL
 * is a UserError, with texts that fit a batch render as well; one image is loaded at a time; and the steps that
 * downscale an image never make a canvas side longer than the engines can draw; and the cropped copies of an
 * artwork's texture, which are kept and freed with it; and which files may be artwork, and what a file picker offers
 * for it. Node decodes no image: the decoders are stand-ins here.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/core/errors.ts';
import type { Artwork } from '../../src/core/types/project.ts';
import {
  ARTWORK_ACCEPT,
  MAX_ARTWORK_BYTES,
  MAX_ARTWORK_PIXELS,
  checkArtworkBytes,
  checkArtworkPixels,
  cropRepeat,
  croppedTexture,
  disposeArtwork,
  downscaleSteps,
  isArtworkFile,
  loadArtworkDataUrl,
  loadArtworkFile,
} from '../../src/core/images.ts';

/** The first 24 bytes of a PNG of `w` × `h` pixels: the signature and the IHDR chunk up to the height. */
function pngHeader(w: number, h: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

/** The first bytes of an AVIF file, a format whose size imageSize does not read. */
const AVIF = new Uint8Array([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0]);

/**
 * A FileReader class to stub the global with: `readAsDataURL` calls `read`, then at once fails with `error` when
 * one is given, or makes an AVIF data URL.
 */
function fakeFileReader(options: { read?: () => void; error?: DOMException } = {}) {
  return class {
    result: string | null = null;
    error: DOMException | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL(): void {
      options.read?.();
      if (options.error) {
        this.error = options.error;
        queueMicrotask(() => this.onerror?.());
      } else {
        this.result = 'data:image/avif;base64,';
        queueMicrotask(() => this.onload?.());
      }
    }
  };
}

const dataUrlOf = (b: Uint8Array) => `data:image/png;base64,${Buffer.from(b).toString('base64')}`;

/** The error `promise` rejects with; fails when it resolves. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('nothing was thrown');
    },
    (e: unknown) => e,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isArtworkFile', () => {
  const file = (name: string, type = '') => new File([], name, { type });

  it('takes artwork by its type or its extension', () => {
    expect(isArtworkFile(file('scan.txt', 'image/png'))).toBe(true);
    for (const name of [
      'a.png',
      'a.JPG',
      'a.jpeg',
      'a.webp',
      'a.gif',
      'a.svg',
      'a.avif',
      'a.heic',
      'a.heif',
      'a.bmp',
    ]) {
      expect(isArtworkFile(file(name)), name).toBe(true);
    }
    expect(isArtworkFile(file('a.tif'))).toBe(true);
    expect(isArtworkFile(file('a.TIFF'))).toBe(true);
    for (const name of ['a.txt', 'a.pdf', 'a.png.txt', 'png']) {
      expect(isArtworkFile(file(name)), name).toBe(false);
    }
  });

  it('is what the file pickers offer for artwork', () => {
    expect(ARTWORK_ACCEPT).toBe('image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.avif,.heic,.heif,.bmp,.tif,.tiff');
  });
});

describe('checkArtworkBytes', () => {
  it('takes a file up to the limit', () => {
    expect(() => checkArtworkBytes('a.png', 0)).not.toThrow();
    expect(() => checkArtworkBytes('a.png', MAX_ARTWORK_BYTES)).not.toThrow();
  });

  it('refuses a larger file, naming it, its size and the limit', () => {
    expect(() => checkArtworkBytes('scan.tif', MAX_ARTWORK_BYTES + 1)).toThrow(
      new UserError(
        'The file “scan.tif” is 101 MB, more than Mockup Director can use (100 MB). Save it as a smaller file, for example with fewer pixels, then choose it again.',
      ),
    );
    expect(() => checkArtworkBytes('scan.tif', MAX_ARTWORK_BYTES + 1)).toThrow(UserError);
  });
});

describe('checkArtworkPixels', () => {
  it('takes an image up to the limit, an A1 poster at 300 dpi included', () => {
    expect(() => checkArtworkPixels('a.png', { width: 7016, height: 9933 })).not.toThrow();
    expect(() => checkArtworkPixels('a.png', { width: 10_000, height: MAX_ARTWORK_PIXELS / 10_000 })).not.toThrow();
  });

  it('refuses a larger image, naming it, its size and the limit', () => {
    expect(() => checkArtworkPixels('x.png', { width: 20_000, height: 20_000 })).toThrow(
      new UserError(
        'The artwork file “x.png” is 20,000 × 20,000 pixels, more than Mockup Director can use (100 megapixels). Scale it down, then choose it again.',
      ),
    );
    expect(() => checkArtworkPixels('x.png', { width: 10_001, height: 10_000 })).toThrow(UserError);
  });
});

describe('loadArtworkFile', () => {
  it('refuses a file over the byte limit without reading it', async () => {
    const arrayBuffer = vi.fn();
    const file = { name: 'big.png', size: MAX_ARTWORK_BYTES + 1, type: 'image/png', arrayBuffer } as unknown as File;
    const error = await rejectionOf(loadArtworkFile(file));
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toMatch(/^The file “big\.png” is 101 MB/u);
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it('refuses an image whose header is over the pixel limit before making its data URL', async () => {
    const readAsDataURL = vi.fn();
    vi.stubGlobal('FileReader', fakeFileReader({ read: readAsDataURL }));
    const error = await rejectionOf(loadArtworkFile(new File([pngHeader(20_000, 20_000)], 'x.png')));
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toMatch(/^The artwork file “x\.png” is 20,000 × 20,000 pixels/u);
    expect(readAsDataURL).not.toHaveBeenCalled();
  });

  it('refuses a file that cannot be read with a UserError', async () => {
    const failure = new DOMException('The file could not be read', 'NotReadableError');
    const file = {
      name: 'gone.png',
      size: 10,
      type: '',
      arrayBuffer: () => Promise.reject(failure),
    } as unknown as File;
    const error = await rejectionOf(loadArtworkFile(file));
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toBe(
      'The file “gone.png” could not be read. Check that it still exists and can be opened, then choose it again.',
    );
    expect((error as UserError).cause).toBe(failure);
  });

  it('turns a failure to make the data URL into a UserError that says what to do', async () => {
    const failure = new DOMException('Out of memory', 'NotReadableError');
    vi.stubGlobal('FileReader', fakeFileReader({ error: failure }));
    const error = await rejectionOf(loadArtworkFile(new File([pngHeader(100, 100)], 'a.png')));
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toBe(
      'The file “a.png” could not be loaded: there is likely not enough memory. Close other projects or choose a smaller file.',
    );
    expect((error as UserError).cause).toBe(failure);
  });
});

describe('loadArtworkFile with an image whose header does not say its size', () => {
  it('refuses a decoded bitmap over the pixel limit before drawing it, and closes it', async () => {
    const close = vi.fn();
    vi.stubGlobal('FileReader', fakeFileReader());
    vi.stubGlobal('createImageBitmap', async () => ({ width: 20_000, height: 20_000, close }));
    const error = await rejectionOf(loadArtworkFile(new File([AVIF], 'x.avif')));
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toMatch(/^The artwork file “x\.avif” is 20,000 × 20,000 pixels/u);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('refuses a decoded image element over the pixel limit before drawing it', async () => {
    vi.stubGlobal('FileReader', fakeFileReader());
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 30_000;
        naturalHeight = 10_000;
        onload: (() => void) | null = null;
        set src(_url: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    const error = await rejectionOf(loadArtworkFile(new File([AVIF], 'y.avif')));
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toMatch(/^The artwork file “y\.avif” is 30,000 × 10,000 pixels/u);
  });
});

describe('loading one image at a time', () => {
  it('starts reading a file only when the load before it has ended, even when that one failed', async () => {
    let failFirst: (e: unknown) => void = () => undefined;
    const first = {
      name: 'a.png',
      size: 10,
      type: '',
      arrayBuffer: () =>
        new Promise<ArrayBuffer>((_resolve, reject) => {
          failFirst = reject;
        }),
    } as unknown as File;
    const secondRead = vi.fn(() => Promise.reject(new Error('gone')));
    const second = { name: 'b.png', size: 10, type: '', arrayBuffer: secondRead } as unknown as File;
    const loads = [rejectionOf(loadArtworkFile(first)), rejectionOf(loadArtworkFile(second))];
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(secondRead).not.toHaveBeenCalled();
    failFirst(new Error('gone'));
    const [a, b] = await Promise.all(loads);
    expect(a).toBeInstanceOf(UserError);
    expect(b).toBeInstanceOf(UserError);
    expect(secondRead).toHaveBeenCalledTimes(1);
  });
});

describe('loadArtworkDataUrl', () => {
  it('refuses artwork whose header is over the pixel limit before decoding it', async () => {
    const error = await rejectionOf(loadArtworkDataUrl(dataUrlOf(pngHeader(30_000, 10_000)), 'cover.png'));
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toMatch(/^The artwork file “cover\.png” is 30,000 × 10,000 pixels/u);
  });

  it('refuses a damaged data URL', async () => {
    const error = await rejectionOf(loadArtworkDataUrl('not a data URL', 'cover.png'));
    expect(error).toBeInstanceOf(UserError);
    expect((error as UserError).message).toMatch(/is damaged/u);
  });
});

describe('downscaleSteps', () => {
  it('draws an image no larger than the texture once, at its own size', () => {
    expect(downscaleSteps(4096, 1000)).toEqual([{ width: 4096, height: 1000 }]);
    expect(downscaleSteps(1, 1)).toEqual([{ width: 1, height: 1 }]);
  });

  it('halves a large image until it is within 2× of the texture, then draws the texture', () => {
    expect(downscaleSteps(8000, 6000)).toEqual([{ width: 4096, height: 3072 }]);
    expect(downscaleSteps(20_000, 5000)).toEqual([
      { width: 10_000, height: 2500 },
      { width: 5000, height: 1250 },
      { width: 4096, height: 1024 },
    ]);
  });

  it('first scales a very wide or tall image so no side is over 16,384 px, then halves it', () => {
    expect(downscaleSteps(100_000, 1000)).toEqual([
      { width: 16_384, height: 164 },
      { width: 8192, height: 82 },
      { width: 4096, height: 41 },
    ]);
    expect(downscaleSteps(2500, 40_000)).toEqual([
      { width: 1024, height: 16_384 },
      { width: 512, height: 8192 },
      { width: 256, height: 4096 },
    ]);
  });

  it('never makes a canvas side longer than 16,384 px or shorter than the texture’s, for any image within the limit', () => {
    for (const [w, h] of [
      [100_000_000, 1],
      [1, 100_000_000],
      [10_000, 10_000],
      [32_769, 3051],
      [65_535, 1525],
      [7016, 9933],
    ]) {
      const steps = downscaleSteps(w, h);
      const last = steps[steps.length - 1];
      expect(Math.max(last.width, last.height), `${w} × ${h}`).toBe(Math.min(4096, Math.max(w, h)));
      for (const step of steps) {
        expect(Math.max(step.width, step.height), `${w} × ${h}`).toBeLessThanOrEqual(16_384);
        expect(step.width).toBeGreaterThanOrEqual(last.width);
        expect(step.height).toBeGreaterThanOrEqual(last.height);
      }
    }
  });
});

describe('cropRepeat', () => {
  it('keeps the middle of a wider image and the middle of a taller one', () => {
    expect(cropRepeat(2, 1)).toEqual([0.5, 1]);
    expect(cropRepeat(0.5, 1)).toEqual([1, 0.5]);
    expect(cropRepeat(1, 1)).toEqual([1, 1]);
  });
});

describe('croppedTexture', () => {
  const artwork = (width: number, height: number): Artwork => ({
    name: 'art.png',
    dataUrl: 'data:image/png;base64,',
    width,
    height,
    texture: new THREE.Texture(),
  });

  it('shows the centered crop, sharing the image of the artwork', () => {
    const art = artwork(2000, 1000);
    const copy = croppedTexture(art, 1);
    expect(copy).not.toBe(art.texture);
    expect(copy.source).toBe(art.texture.source);
    expect(copy.repeat.toArray()).toEqual([0.5, 1]);
    expect(copy.offset.toArray()).toEqual([0.25, 0]);
    expect(art.texture.repeat.toArray()).toEqual([1, 1]);
  });

  it('keeps one copy per aspect ratio for every model built from the artwork', () => {
    const art = artwork(1000, 2000);
    expect(croppedTexture(art, 1)).toBe(croppedTexture(art, 1.000_01));
    expect(croppedTexture(art, 1)).not.toBe(croppedTexture(art, 0.75));
  });

  it('frees the copies with the artwork', () => {
    const art = artwork(1000, 2000);
    const copy = croppedTexture(art, 1);
    const freed = vi.spyOn(copy, 'dispose');
    disposeArtwork(art);
    expect(freed).toHaveBeenCalledOnce();
    expect(croppedTexture(art, 1)).not.toBe(copy);
  });
});
