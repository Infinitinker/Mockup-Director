/**
 * Tests the placeholders of empty slots in src/core/placeholder.ts: the slot's label in the middle of a framed
 * gradient, or a ring for a disc; for a template that names panels, each panel framed and named where it lies, laid
 * out for the model's parameters; the textures cached and shared, with only the last panel layouts kept; and a
 * UserError when there is no memory to draw one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../src/core/errors.ts';
import { getPlaceholderTexture } from '../../src/core/placeholder.ts';
import type { PrintTemplate, SlotDef } from '../../src/core/types/model.ts';
import { recordingContext } from '../models/fakeContext.ts';

/** What was drawn on each canvas made, in order. */
let drawings: { width: number; height: number; calls: string[] }[];
let withContext: boolean;

beforeEach(() => {
  drawings = [];
  withContext = true;
  vi.stubGlobal('document', {
    createElement: () => {
      const drawing = { width: 300, height: 150, calls: [] as string[] };
      drawings.push(drawing);
      const ctx = recordingContext((call) => drawing.calls.push(call));
      ctx.createLinearGradient = () => ({ addColorStop: () => undefined });
      drawing.calls.length = 0;
      return Object.assign(drawing, { getContext: () => (withContext ? ctx : null) });
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const slot = (id: string, aspect = 2): SlotDef => ({ id, label: `Label of ${id}`, aspect });

/** A dieline of three panels side by side, `w` mm wide each and 100 mm high, with 5 mm of bleed. */
function threePanels(w: number): PrintTemplate {
  return {
    widthMm: 3 * w + 10,
    heightMm: 110,
    bleedMm: 5,
    regions: ['Left', 'Front', 'Right'].map((label, i) => ({ xMm: 5 + i * w, yMm: 5, wMm: w, hMm: 100, label })),
  };
}

const texts = (calls: string[]) => calls.filter((c) => c.startsWith('fillText('));

describe('getPlaceholderTexture', () => {
  it('names the slot in the middle of a framed gradient of its aspect', () => {
    const tex = getPlaceholderTexture(slot('plain'), null);
    const [d] = drawings;
    expect([d.width, d.height]).toEqual([1024, 512]);
    expect(texts(d.calls)).toEqual(['fillText(Label of plain,512,256)']);
    expect(d.calls.filter((c) => c.startsWith('strokeRect('))).toHaveLength(1);
    expect(tex.userData.placeholder).toBe(true);
  });

  it('draws a ring for a disc', () => {
    getPlaceholderTexture(slot('disc', 1), { widthMm: 120, heightMm: 120, circle: { outerMm: 120, innerMm: 15 } });
    expect(drawings[0].calls.some((c) => c.startsWith('arc('))).toBe(true);
    expect(drawings[0].calls.some((c) => c.startsWith('strokeRect('))).toBe(false);
  });

  it('frames and names each panel of a template where the panel lies', () => {
    getPlaceholderTexture(slot('net'), threePanels(100));
    const [d] = drawings;
    expect([d.width, d.height]).toEqual([1024, Math.round(1024 / (310 / 110))]);
    const sx = 1024 / 310;
    const sy = d.height / 110;
    const cy = 5 * sy + (100 * sy) / 2;
    expect(texts(d.calls)).toEqual(
      ['Left', 'Front', 'Right'].map((label, i) => `fillText(${label},${(5 + i * 100) * sx + (100 * sx) / 2},${cy})`),
    );
    expect(d.calls.filter((c) => c.startsWith('strokeRect('))).toHaveLength(3);
  });

  it('keeps a template with one panel to the slot’s label', () => {
    const template = threePanels(100);
    getPlaceholderTexture(slot('single'), { ...template, regions: (template.regions ?? []).slice(0, 1) });
    expect(texts(drawings[0].calls)).toEqual(['fillText(Label of single,512,256)']);
  });

  it('draws each placeholder once and shares it', () => {
    const a = getPlaceholderTexture(slot('shared'), null);
    const b = getPlaceholderTexture(slot('shared-net'), threePanels(100));
    expect(getPlaceholderTexture(slot('shared'), null)).toBe(a);
    expect(getPlaceholderTexture(slot('shared-net'), threePanels(100))).toBe(b);
    expect(drawings).toHaveLength(2);
  });

  it('draws the panels again when the parameters change their layout', () => {
    const a = getPlaceholderTexture(slot('resized'), threePanels(100));
    const b = getPlaceholderTexture(slot('resized'), threePanels(120));
    expect(b).not.toBe(a);
    const sx = 1024 / 370;
    expect(texts(drawings[1].calls)[1]).toBe(
      `fillText(Front,${(5 + 120) * sx + (120 * sx) / 2},${5 * (drawings[1].height / 110) + (100 * (drawings[1].height / 110)) / 2})`,
    );
  });

  it('keeps the last 16 panel layouts and disposes the one used longest ago', () => {
    const first = getPlaceholderTexture(slot('many'), threePanels(10));
    const disposed = vi.fn();
    first.addEventListener('dispose', disposed);
    const second = getPlaceholderTexture(slot('many'), threePanels(11));
    for (let w = 12; w < 26; w++) {
      getPlaceholderTexture(slot('many'), threePanels(w));
    }
    // Using the first again makes the second the one used longest ago.
    expect(getPlaceholderTexture(slot('many'), threePanels(10))).toBe(first);
    getPlaceholderTexture(slot('many'), threePanels(26));
    expect(disposed).not.toHaveBeenCalled();
    expect(getPlaceholderTexture(slot('many'), threePanels(11))).not.toBe(second);
  });

  it('refuses with a UserError when the canvas gets no memory', () => {
    withContext = false;
    expect(() => getPlaceholderTexture(slot('no-memory'), null)).toThrow(UserError);
  });
});
