/**
 * The preview's rendering, on demand: invalidate() schedules a single frame, nothing runs while the scene is idle,
 * and the renderer follows the size of the view.
 */
import * as THREE from 'three';
import { PREVIEW_SHADOW_RES, layoutScene } from './layout.ts';
import type { StageState } from './state.ts';

/** Preview: composition fills ~85% of the view at zoom 1. */
const PREVIEW_SLACK = 1.18;

/** The view's size in CSS pixels, at least 1 × 1. */
export function viewSize(state: StageState): { w: number; h: number } {
  return { w: Math.max(1, state.wrapper.clientWidth), h: Math.max(1, state.wrapper.clientHeight) };
}

/** Render the preview and report a camera change the frame shows. */
function frame(state: StageState): void {
  state.rafId = 0;
  if (state.disposed || state.contextLost) {
    return;
  }
  // While an animation is rendered the viewport shows a frozen snapshot; repaint at the end.
  if (state.anim) {
    return;
  }
  const { w, h } = viewSize(state);
  layoutScene(state, { aspect: w / h, slack: PREVIEW_SLACK, shadowRes: PREVIEW_SHADOW_RES }, { mode: 'preview' });
  state.renderer.render(state.scene, state.activeCam);
  state.events.flush(state.settings.camera);
}

/** Schedule a frame, unless one is scheduled already. */
export function invalidate(state: StageState): void {
  if (state.disposed || state.rafId) {
    return;
  }
  state.rafId = requestAnimationFrame(() => frame(state));
}

/** Forget the scheduled frame. */
export function cancelFrame(state: StageState): void {
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
  }
}

/** Render the on-screen view right now (inside the current task). */
export function frameNow(state: StageState): void {
  cancelFrame(state);
  frame(state);
}

/** Match the renderer to the view's size and the display's pixel ratio, then schedule a frame. */
export function resize(state: StageState): void {
  if (state.disposed) {
    return;
  }
  const { renderer } = state;
  const { w, h } = viewSize(state);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (renderer.getPixelRatio() !== dpr) {
    renderer.setPixelRatio(dpr);
  }
  const cur = renderer.getSize(new THREE.Vector2());
  if (cur.x !== w || cur.y !== h) {
    renderer.setSize(w, h, false);
  }
  invalidate(state);
}
