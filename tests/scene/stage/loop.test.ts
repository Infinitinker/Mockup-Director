/**
 * Tests src/scene/stage/loop.ts on a stage without WebGL: one frame at a time, scheduled on demand and skipped while
 * the stage is gone, its context is lost or an animation renders; each frame lays out the preview, renders it and
 * reports a camera change; and the renderer follows the view's size and the display's pixel ratio.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelFrame, frameNow, invalidate, resize, viewSize } from '../../../src/scene/stage/loop.ts';
import type { AnimationHandle } from '../../../src/scene/stage/animation.ts';
import { boxModel, fakeStageState } from './fakeStage.ts';

/** The frames requested and not run or canceled yet, by request id. */
let frames: Map<number, () => void>;
let nextId: number;

/** Runs the frames requested so far. */
function runFrames(): void {
  const due = [...frames.values()];
  frames.clear();
  for (const f of due) {
    f();
  }
}

beforeEach(() => {
  frames = new Map();
  nextId = 1;
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => {
    frames.set(nextId, f);
    return nextId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('window', { devicePixelRatio: 1 });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('viewSize', () => {
  it('is the view’s size, at least 1 × 1', () => {
    expect(viewSize(fakeStageState({ width: 640, height: 360 }).state)).toEqual({ w: 640, h: 360 });
    expect(viewSize(fakeStageState({ width: 0, height: 0 }).state)).toEqual({ w: 1, h: 1 });
  });
});

describe('invalidate', () => {
  it('schedules one frame however often it is called, and the frame renders the preview', () => {
    const { state, record } = fakeStageState({ model: boxModel() });
    invalidate(state);
    invalidate(state);
    expect(frames.size).toBe(1);
    expect(state.rafId).toBe(1);
    runFrames();
    expect(state.rafId).toBe(0);
    expect(record.calls.filter((c) => c.startsWith('render('))).toEqual(['render(PerspectiveCamera)']);
    invalidate(state);
    expect(frames.size).toBe(1);
  });

  it('lays out the preview for the view’s aspect ratio', () => {
    const { state } = fakeStageState({ width: 900, height: 300 });
    invalidate(state);
    runFrames();
    expect(state.perspCam.aspect).toBe(3);
  });

  it('reports a camera change after the frame that shows it', () => {
    const { state } = fakeStageState();
    const seen = vi.fn();
    state.events.subscribe(seen);
    state.events.markChanged();
    invalidate(state);
    expect(seen).not.toHaveBeenCalled();
    runFrames();
    expect(seen).toHaveBeenCalledWith(state.settings.camera);
  });

  it('schedules nothing once the stage is disposed', () => {
    const { state } = fakeStageState();
    state.disposed = true;
    invalidate(state);
    expect(frames.size).toBe(0);
  });

  it('renders nothing while the context is lost or an animation renders', () => {
    for (const change of [{ contextLost: true }, { anim: {} as AnimationHandle }]) {
      const { state, record } = fakeStageState();
      Object.assign(state, change);
      invalidate(state);
      runFrames();
      expect(state.rafId).toBe(0);
      expect(record.calls).toEqual([]);
    }
  });
});

describe('cancelFrame and frameNow', () => {
  it('cancelFrame forgets the scheduled frame', () => {
    const { state, record } = fakeStageState();
    invalidate(state);
    cancelFrame(state);
    expect(state.rafId).toBe(0);
    runFrames();
    expect(record.calls).toEqual([]);
  });

  it('frameNow renders at once in place of the scheduled frame', () => {
    const { state, record } = fakeStageState();
    invalidate(state);
    frameNow(state);
    expect(record.calls.filter((c) => c.startsWith('render('))).toHaveLength(1);
    expect(frames.size).toBe(0);
    expect(state.rafId).toBe(0);
  });
});

describe('resize', () => {
  it('sizes the renderer to the view and the pixel ratio, at most 2, and schedules a frame', () => {
    vi.stubGlobal('window', { devicePixelRatio: 3 });
    const { state, record } = fakeStageState({ width: 640, height: 360 });
    resize(state);
    expect(record.calls).toEqual(['setPixelRatio(2)', 'setSize(640,360)']);
    expect(frames.size).toBe(1);
  });

  it('leaves the renderer alone when nothing changed', () => {
    const { state, record } = fakeStageState({ width: 640, height: 360 });
    resize(state);
    record.calls.length = 0;
    resize(state);
    expect(record.calls).toEqual([]);
  });

  it('takes a pixel ratio of 1 when the display reports none', () => {
    vi.stubGlobal('window', { devicePixelRatio: 0 });
    const { state, record } = fakeStageState({ width: 300, height: 150 });
    state.renderer.setPixelRatio(1.5);
    record.calls.length = 0;
    resize(state);
    expect(record.calls).toEqual(['setPixelRatio(1)']);
  });

  it('does nothing once the stage is disposed', () => {
    const { state, record } = fakeStageState({ width: 640, height: 360 });
    state.disposed = true;
    resize(state);
    expect(record.calls).toEqual([]);
    expect(frames.size).toBe(0);
  });
});
