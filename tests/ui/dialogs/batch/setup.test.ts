/**
 * Tests the logic of the batch dialog's setup phase in src/ui/dialogs/batch/setup.ts: the line that sums up the
 * output settings, and how many images the batch renders in each mode.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RENDER } from '../../../../src/core/defaults.ts';
import type { RenderSettings } from '../../../../src/core/types/render.ts';
import { MODELS } from '../../../../src/models/registry.ts';
import { VIEW_PRESETS } from '../../../../src/scene/views.ts';
import { selection } from '../../../../src/ui/dialogs/batch/selection.ts';
import { itemCount, settingsSummary, type SetupHost } from '../../../../src/ui/dialogs/batch/setup.ts';

const webp = vi.hoisted(() => ({ supported: true }));

vi.mock('../../../../src/render/formats', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  supportsWebpEncoding: () => webp.supported,
}));

afterEach(() => {
  webp.supported = true;
  selection.artworkFiles = [];
  selection.projectFiles = [];
  selection.views = [true, ...VIEW_PRESETS.map(() => true)];
});

const settings = (changes: Partial<RenderSettings>): RenderSettings => ({
  ...DEFAULT_RENDER,
  sizing: 'canvas',
  ...changes,
});

describe('settingsSummary', () => {
  it('gives the size, the format and the background', () => {
    expect(settingsSummary(settings({ width: 1600, height: 1200, format: 'png', background: 'transparent' }))).toBe(
      '1600 × 1200 px · PNG · transparent background',
    );
    expect(settingsSummary(settings({ width: 800, height: 800, format: 'webp', background: 'scene' }))).toBe(
      '800 × 800 px · WebP · with background',
    );
  });

  it('says a trimmed size is an upper bound', () => {
    expect(settingsSummary(settings({ width: 1000, height: 500, sizing: 'trim', format: 'png' }))).toMatch(
      /^up to 1000 × 500 px \(trimmed\) · /u,
    );
  });

  it('gives JPEG a background even when the settings ask for a transparent one', () => {
    expect(settingsSummary(settings({ format: 'jpeg', background: 'transparent' }))).toMatch(
      / · JPEG · with background$/u,
    );
  });

  it('names PNG for WebP where the engine cannot encode WebP', () => {
    webp.supported = false;
    expect(settingsSummary(settings({ format: 'webp', background: 'transparent' }))).toMatch(
      / · PNG · transparent background$/u,
    );
  });
});

describe('itemCount', () => {
  const ctx = { store: { state: { modelId: MODELS[0].id } } } as SetupHost['ctx'];
  const file = (name: string) => new File([], name);

  it('counts the artwork files, the views chosen or the project files, by mode', () => {
    selection.artworkFiles = [file('a.png'), file('b.png')];
    selection.projectFiles = [file('a.mdproj')];
    selection.views = selection.views.map((_, i) => i % 2 === 0);
    expect(itemCount(ctx, { mode: 'artwork', slotId: 'front' })).toBe(2);
    expect(itemCount(ctx, { mode: 'projects', slotId: 'front' })).toBe(1);
    expect(itemCount(ctx, { mode: 'views', slotId: 'front' })).toBe(Math.ceil(selection.views.length / 2));
  });

  it('counts nothing before anything is chosen', () => {
    selection.views = selection.views.map(() => false);
    for (const mode of ['artwork', 'views', 'projects'] as const) {
      expect(itemCount(ctx, { mode, slotId: 'front' })).toBe(0);
    }
  });
});
