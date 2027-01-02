/**
 * Tests src/scene/stage/cameraEvents.ts: a camera change reaches the listeners once, after the frame that shows it,
 * a failing listener is logged without stopping the others, and only the camera emitted last, while a gesture runs or
 * shortly after, counts as its echo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCENE } from '../../../src/core/defaults.ts';
import type { CameraSettings } from '../../../src/core/types/scene.ts';
import { log } from '../../../src/platform/log.ts';
import { CameraEvents } from '../../../src/scene/stage/cameraEvents.ts';

vi.mock('../../../src/platform/log', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const at = (yaw: number): CameraSettings => ({ ...DEFAULT_SCENE.camera, yaw });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('CameraEvents', () => {
  it('reports a change once, at the next flush, to every listener', () => {
    const events = new CameraEvents();
    const a = vi.fn();
    const b = vi.fn();
    events.subscribe(a);
    events.subscribe(b);
    events.flush(at(10));
    expect(a).not.toHaveBeenCalled();
    events.markChanged();
    events.flush(at(20));
    events.flush(at(30));
    expect(a.mock.calls).toEqual([[at(20)]]);
    expect(b.mock.calls).toEqual([[at(20)]]);
  });

  it('gives each listener its own copy of the camera', () => {
    const events = new CameraEvents();
    const seen: CameraSettings[] = [];
    events.subscribe((c) => {
      c.yaw = 99;
    });
    events.subscribe((c) => seen.push(c));
    const camera = at(20);
    events.markChanged();
    events.flush(camera);
    expect(seen).toEqual([at(20)]);
    expect(camera.yaw).toBe(20);
    expect(events.isEcho(at(20), true)).toBe(true);
  });

  it('stops calling a listener that unsubscribed, and every listener after clear()', () => {
    const events = new CameraEvents();
    const a = vi.fn();
    const b = vi.fn();
    const stopA = events.subscribe(a);
    events.subscribe(b);
    stopA();
    events.markChanged();
    events.flush(at(20));
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    events.clear();
    events.markChanged();
    events.flush(at(30));
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('logs a listener that fails and still calls the others', () => {
    const events = new CameraEvents();
    const failure = new Error('listener failed');
    const after = vi.fn();
    events.subscribe(() => {
      throw failure;
    });
    events.subscribe(after);
    events.markChanged();
    events.flush(at(20));
    expect(log.error).toHaveBeenCalledWith('A camera listener failed', failure);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('takes the camera emitted last for an echo during a gesture and for half a second after', () => {
    const events = new CameraEvents();
    expect(events.isEcho(at(20), true)).toBe(false);
    events.markChanged();
    events.flush(at(20));
    expect(events.isEcho(at(20), false)).toBe(true);
    expect(events.isEcho(at(20 + 1e-7), false)).toBe(true);
    expect(events.isEcho(at(21), false)).toBe(false);
    vi.advanceTimersByTime(499);
    expect(events.isEcho(at(20), false)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(events.isEcho(at(20), false)).toBe(false);
    expect(events.isEcho(at(20), true)).toBe(true);
  });

  it('does not take an older emitted camera for an echo', () => {
    const events = new CameraEvents();
    events.markChanged();
    events.flush(at(20));
    events.markChanged();
    events.flush(at(30));
    expect(events.isEcho(at(20), true)).toBe(false);
    expect(events.isEcho(at(30), true)).toBe(true);
  });
});
