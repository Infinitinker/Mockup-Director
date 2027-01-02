/**
 * Tests tools/icon-drawing.mjs on the rendered picture: how far the drawing reaches on each badge, that it
 * is centered there, and that the ids in its SVG carry the prefix.
 */
import { Resvg } from '@resvg/resvg-js';
import { describe, expect, it } from 'vitest';
import { iconSvg } from '../../tools/icon-drawing.mjs';

const CANVAS = 1024;

/** The distance and the direction of every near-black, opaque pixel from the middle: the drawing and its outline. */
function darkPixels(svg: string): { distance: number; angle: number }[] {
  const { pixels } = new Resvg(svg, { fitTo: { mode: 'width', value: CANVAS } }).render();
  const found: { distance: number; angle: number }[] = [];
  for (let i = 0; i < CANVAS * CANVAS; i++) {
    const [red, green, blue, alpha] = pixels.subarray(4 * i, 4 * i + 4);
    if (alpha === 255 && Math.max(red, green, blue) < 48) {
      const x = (i % CANVAS) + 0.5 - CANVAS / 2;
      const y = Math.floor(i / CANVAS) + 0.5 - CANVAS / 2;
      found.push({ distance: Math.hypot(x, y), angle: Math.atan2(y, x) });
    }
  }
  return found;
}

/** The widest turn between neighboring directions around the middle, in radians. */
function widestGap(angles: number[]): number {
  const sorted = [...angles].sort((a, b) => a - b);
  return Math.max(...sorted.map((angle, i) => (sorted[i + 1] ?? sorted[0] + 2 * Math.PI) - angle));
}

describe('iconSvg', () => {
  it.each([
    { shape: 'round', small: false, reach: 430 },
    { shape: 'round', small: true, reach: 430 },
    { shape: 'mac', small: false, reach: 392 },
    { shape: 'mac', small: true, reach: 400 },
  ] as const)('reaches $reach px from the middle of the badge ($shape, small: $small)', ({ shape, small, reach }) => {
    const dark = darkPixels(iconSvg({ shape, small }));
    const farthest = dark.reduce((most, { distance }) => Math.max(most, distance), 0);
    expect(Math.abs(farthest - reach)).toBeLessThan(2);
    // The drawing touches that circle on all sides, with no gap of half a turn: no smaller circle holds it.
    const touching = dark.filter(({ distance }) => distance > reach - 2).map(({ angle }) => angle);
    expect(widestGap(touching)).toBeLessThan(Math.PI + 0.02);
  });

  it('starts every id with the prefix and refers only to ids it defines', () => {
    const svg = iconSvg({ shape: 'round', small: true, idPrefix: 'logo-' });
    const ids = [...svg.matchAll(/id="(?<id>[^"]+)"/gu)].map((match) => match.groups?.id);
    const references = [...svg.matchAll(/url\(#(?<id>[^)]+)\)/gu)].map((match) => match.groups?.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => id?.startsWith('logo-'))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(references.filter((id) => !ids.includes(id))).toEqual([]);
  });
});
