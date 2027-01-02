/**
 * The camera changes the stage reports through StageAPI.onCameraChange(): its listeners, a change waiting for the
 * next frame, and the camera emitted last, so that its echo coming back through applySettings() is recognized.
 */
import type { CameraSettings } from '../../core/types/scene.ts';
import { cameraEquals } from '../camera.ts';
import { log } from '../../platform/log.ts';

/** Cameras closer than this count as an echo of the one the stage emitted. */
const ECHO_TOLERANCE = 1e-6;
/** How long after the last emission an applied camera may still be its echo, in milliseconds. */
const ECHO_WINDOW_MS = 500;

export class CameraEvents {
  private readonly listeners = new Set<(c: CameraSettings) => void>();
  private pending = false;
  /** The camera emitted last – a stale echo of it from applySettings() is ignored. */
  private lastEmitted: CameraSettings | null = null;
  private lastEmitTime = 0;

  /** Call `cb` with every camera the stage reports; returns the function that stops it. */
  subscribe(cb: (c: CameraSettings) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** A gesture changed the camera: report it after the next frame. */
  markChanged(): void {
    this.pending = true;
  }

  /** Report `camera` to every listener, if a change is waiting. */
  flush(camera: CameraSettings): void {
    if (!this.pending) {
      return;
    }
    this.pending = false;
    const c = { ...camera };
    this.lastEmitted = c;
    this.lastEmitTime = performance.now();
    for (const cb of [...this.listeners]) {
      try {
        cb({ ...c });
      } catch (err) {
        log.error('A camera listener failed', err);
      }
    }
  }

  /**
   * Whether `camera` is a stale echo of the camera emitted LAST (interface sliders following a drag), while a gesture
   * runs or shortly after. Only the most recent emission is matched: an older emitted camera arriving here is a
   * deliberate change (undo/redo, a view from the view bar) and must be applied.
   */
  isEcho(camera: CameraSettings, gestureActive: boolean): boolean {
    const recentlyActive = gestureActive || performance.now() - this.lastEmitTime < ECHO_WINDOW_MS;
    return recentlyActive && this.lastEmitted !== null && cameraEquals(this.lastEmitted, camera, ECHO_TOLERANCE);
  }

  /** Forget every listener. */
  clear(): void {
    this.listeners.clear();
  }
}
