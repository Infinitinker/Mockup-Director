/**
 * Tests src/scene/stage/image.ts on a stage without WebGL: an image of the size asked for, drawn in tiles the GPU
 * allows, rendered smaller and scaled up when the GPU cannot render that size, with the background painted unless it
 * is transparent; the renderer restored and the preview repainted afterwards, even when drawing fails; and the errors
 * a user sees when the stage or the memory is missing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../../src/core/errors.ts';
import { renderImage } from '../../../src/scene/stage/image.ts';
import { recordingContext } from '../../models/fakeContext.ts';
import { boxModel, type FakeGpu, fakeStageState } from './fakeStage.ts';

/** A canvas the fake document made: its size, and what was drawn on it, as text. */
interface DrawnCanvas {
  width: number;
  height: number;
  drawn: string[];
  getContext: (kind: string) => CanvasRenderingContext2D | null;
}

/** The canvases made so far, in order. */
let canvases: DrawnCanvas[];
/** Whether new canvases offer a 2D context. */
let withContext: boolean;

beforeEach(() => {
  canvases = [];
  withContext = true;
  vi.stubGlobal('document', {
    createElement(tag: string): DrawnCanvas {
      if (tag !== 'canvas') {
        throw new Error(`The fake document only creates canvases, not ${tag}.`);
      }
      const drawn: string[] = [];
      const ctx = recordingContext((call) => drawn.push(call));
      const canvas: DrawnCanvas = { width: 300, height: 150, drawn, getContext: () => (withContext ? ctx : null) };
      canvases.push(canvas);
      return canvas;
    },
  });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A stage with a model, a plain white background and the GPU's limits. */
function stage(gpu: FakeGpu = { maxTextureSize: 16_384, maxRenderbufferSize: 16_384, maxViewport: 16_384 }) {
  const made = fakeStageState({ model: boxModel(), gpu });
  made.state.settings.background = { mode: 'color', color: '#ffffff', color2: '#ffffff' };
  return made;
}

const renders = (calls: string[]) => calls.filter((c) => c.startsWith('render('));

describe('renderImage', () => {
  it('draws an image of the size asked for over the background, in the tiles the GPU allows', () => {
    const { state, record } = stage({ maxTextureSize: 16_384, maxRenderbufferSize: 16_384, maxViewport: 256 });
    const canvas = renderImage(state, { width: 600, height: 300, transparent: false });
    expect(canvases).toHaveLength(1);
    expect([canvas.width, canvas.height]).toEqual([600, 300]);
    const [out] = canvases;
    expect(out.drawn.slice(0, 2)).toEqual(['fillStyle=#ffffff', 'fillRect(0,0,600,300)']);
    const tiles = [0, 256].flatMap((y) =>
      [0, 256, 512].map((x) => {
        const [w, h] = [Math.min(256, 600 - x), Math.min(256, 300 - y)];
        return `drawImage(${String(state.renderer.domElement)},0,0,${w},${h},${x},${y},${w},${h})`;
      }),
    );
    expect(out.drawn.filter((c) => c.startsWith('drawImage('))).toEqual(tiles);
    expect(record.calls).toContain('setSize(88,44)');
  });

  it('paints no background for a transparent image', () => {
    const { state } = stage();
    renderImage(state, { width: 40, height: 30, transparent: true });
    expect(canvases[0].drawn.some((c) => c.startsWith('fillRect('))).toBe(false);
  });

  it('renders smaller and scales up into the exact size when the GPU cannot render it', () => {
    const { state } = stage({ maxTextureSize: 1000, maxRenderbufferSize: 16_384, maxViewport: 16_384 });
    const canvas = renderImage(state, { width: 2000, height: 1200, transparent: false });
    expect([canvas.width, canvas.height]).toEqual([2000, 1200]);
    const [out, small] = canvases;
    expect([small.width, small.height]).toEqual([1000, 600]);
    expect(out.drawn.slice(-3)).toEqual([
      'imageSmoothingEnabled=true',
      'imageSmoothingQuality=high',
      `drawImage(${String(small)},0,0,1000,600,0,0,2000,1200)`,
    ]);
  });

  it('rounds the size, and takes 1 for a size that is not a number', () => {
    const { state } = stage();
    const canvas = renderImage(state, { width: 10.6, height: Number.NaN, transparent: true });
    expect([canvas.width, canvas.height]).toEqual([11, 1]);
  });

  it('restores the renderer, clears the camera’s view offset and repaints the preview', () => {
    const { state, record } = stage();
    state.renderer.setPixelRatio(2);
    state.renderer.setSize(800, 600);
    record.calls.length = 0;
    renderImage(state, { width: 100, height: 100, transparent: true });
    expect(record.calls.slice(0, 2)).toEqual(['setPixelRatio(1)', `lights.update(${state.settings.camera.yaw})`]);
    const restored = record.calls.indexOf('setPixelRatio(2)');
    expect(record.calls.slice(restored, restored + 4)).toEqual([
      'setPixelRatio(2)',
      'setSize(800,600)',
      `lights.update(${state.settings.camera.yaw})`,
      'shadow.update(1024)',
    ]);
    expect(record.calls.slice(0, restored)).toContain('shadow.update(2048)');
    expect(renders(record.calls)).toHaveLength(2);
    expect(record.calls.at(-1)).toBe('render(PerspectiveCamera)');
    expect(state.activeCam.view?.enabled ?? false).toBe(false);
  });

  it('restores the renderer and repaints the preview when drawing fails', () => {
    const { state, record } = stage();
    state.renderer.setPixelRatio(2);
    const failure = new Error('drawing failed');
    const render = state.renderer.render.bind(state.renderer);
    let calls = 0;
    state.renderer.render = (scene, camera) => {
      render(scene, camera);
      calls++;
      if (calls === 1) {
        throw failure;
      }
    };
    expect(() => renderImage(state, { width: 100, height: 100, transparent: true })).toThrow(failure);
    expect(state.renderer.getPixelRatio()).toBe(2);
    expect(renders(record.calls)).toHaveLength(2);
  });

  it('refuses with a UserError while the stage is disposed or its context is lost', () => {
    for (const change of [{ disposed: true }, { contextLost: true }]) {
      const { state } = stage();
      Object.assign(state, change);
      expect(() => renderImage(state, { width: 100, height: 100, transparent: false })).toThrow(
        new UserError('The 3D preview is not available right now. Try again in a moment.'),
      );
    }
  });

  it('refuses with a UserError when the browser gives the canvas no memory', () => {
    const { state } = stage();
    withContext = false;
    expect(() => renderImage(state, { width: 100, height: 100, transparent: false })).toThrow(
      new UserError('The image could not be rendered: there may not be enough graphics memory. Choose a smaller size.'),
    );
  });
});
