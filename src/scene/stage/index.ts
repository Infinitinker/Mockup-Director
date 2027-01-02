/**
 * The 3D stage: the renderer and its canvas, the scene with the model, the lights, ground shadow and floor
 * reflection, camera framing for the preview and for image renders, and the StageAPI (src/core/types/scene.ts) the
 * app drives.
 *
 * Design notes
 *  - Rendering is ON DEMAND: invalidate() schedules a single requestAnimationFrame; nothing runs
 *    while the scene is idle.
 *  - Color pipeline: physically based lights, sRGB output, NeutralToneMapping (keeps print
 *    artwork colors faithful – only highlights near white are gently compressed).
 *  - The canvas is always transparent (scene.background = null). The preview background is
 *    painted with CSS on the wrapper element; renders paint it in 2D when requested.
 *  - The lighting is camera-relative (see lighting.ts).
 *  - The camera orbits the model's bounding-box center; its distance / lateral offset is solved
 *    every frame so the whole composition (model + visible reflection + visible shadow) fits
 *    exactly (see ../framing.ts). zoom = lens zoom, pan = view offset – neither changes perspective.
 */
import type * as THREE from 'three';
import type { SceneSettings, StageAPI } from '../../core/types/scene.ts';
import { cloneScene } from '../../core/defaults.ts';
import { disposeObject } from '../dispose.ts';
import { applyCssBackground } from '../background.ts';
import { sanitizeCamera } from '../camera.ts';
import { EMPTY_INFO, computeModelInfo } from './modelInfo.ts';
import { attachOrbit, type Orbit } from './orbit.ts';
import { startAnimation, type AnimationHost } from './animation.ts';
import { createStageState, type StageState } from './state.ts';
import { RENDER_SHADOW_RES, applyCamera, layoutEffects } from './layout.ts';
import { cancelFrame, frameNow, invalidate, resize, viewSize } from './loop.ts';
import { renderImage } from './image.ts';

/** Show `object` on the stage, disposing the model it showed before. */
function setModel(state: StageState, object: THREE.Object3D | null): void {
  if (state.disposed) {
    return;
  }
  const { holder, reflection } = state;
  reflection.setModel(null, 1);
  if (state.model) {
    holder.remove(state.model);
    if (state.model !== object) {
      disposeObject(state.model);
    }
  }
  state.model = object;
  if (object) {
    object.parent?.remove(object);
    holder.add(object);
    state.info = computeModelInfo(object);
  } else {
    state.info = EMPTY_INFO;
  }
  reflection.setModel(object, state.info.height);
  state.shadow.invalidate();
  invalidate(state);
}

/** Take new scene settings, keeping the stage's camera when the new one is only an echo of it. */
function applySettings(state: StageState, s: SceneSettings, orbit: Orbit): void {
  if (state.disposed) {
    return;
  }
  const next = cloneScene(s);
  let camera = sanitizeCamera(next.camera);
  if (state.events.isEcho(camera, orbit.isActive())) {
    ({ camera } = state.settings);
  }
  next.camera = { ...camera };
  state.settings = next;
  applyCssBackground(state.wrapper, state.settings.background);
  invalidate(state);
}

/** Stop rendering while the WebGL context is lost, and rebuild what it held when it comes back. */
function watchContext(state: StageState, signal: AbortSignal): void {
  const canvas = state.renderer.domElement;
  canvas.addEventListener(
    'webglcontextlost',
    (e: Event) => {
      e.preventDefault();
      state.contextLost = true;
      cancelFrame(state);
    },
    { signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      state.contextLost = false;
      state.lights.restoreContext();
      state.shadow.invalidate();
      invalidate(state);
    },
    { signal },
  );
}

/** What an animation needs from the stage, read from its state when it asks. */
function animationHost(state: StageState, orbit: Orbit): AnimationHost {
  const { renderer, scene, wrapper, reflection, fitPoints } = state;
  return {
    renderer,
    scene,
    wrapper,
    reflection,
    fitPoints,
    isDisposed: () => state.disposed,
    isContextLost: () => state.contextLost,
    settings: () => state.settings,
    model: () => state.model,
    info: () => state.info,
    frameNow: () => frameNow(state),
    resize: () => resize(state),
    cancelGestures: () => orbit.cancel(),
    layoutRenderEffects(s, { yaw, aboveFloor }) {
      layoutEffects(state, s, { yaw, aboveFloor, shadowRes: RENDER_SHADOW_RES });
    },
    applyCamera: (cam, aspect, fit, zoom) => applyCamera(state, cam, aspect, fit, zoom),
    activeCamera: () => state.activeCam,
    animation: () => state.anim,
    setAnimation(handle) {
      state.anim = handle;
    },
  };
}

/** Free everything the stage holds and remove it from the page. */
function disposeStage(state: StageState, { ro, abort }: { ro: ResizeObserver; abort: AbortController }): void {
  if (state.disposed) {
    return;
  }
  state.anim?.end();
  state.disposed = true;
  cancelFrame(state);
  ro.disconnect();
  abort.abort();
  state.events.clear();
  state.reflection.dispose();
  state.shadow.dispose();
  if (state.model) {
    state.holder.remove(state.model);
    disposeObject(state.model);
    state.model = null;
  }
  state.lights.dispose();
  state.renderer.dispose();
  state.renderer.forceContextLoss();
  state.wrapper.remove();
}

/** Create the 3D preview inside `container` (fills it). */
export function createStage(container: HTMLElement): StageAPI {
  const state = createStageState(container);
  const abort = new AbortController();
  const { signal } = abort;
  const orbit = attachOrbit(state.renderer.domElement, {
    signal,
    camera: () => state.settings.camera,
    viewSize: () => viewSize(state),
    changed: () => {
      state.events.markChanged();
      invalidate(state);
    },
  });
  watchContext(state, signal);
  const ro = new ResizeObserver(() => resize(state));
  ro.observe(container);
  // devicePixelRatio changes (moving between displays).
  window.addEventListener('resize', () => resize(state), { signal });
  resize(state);
  const host = animationHost(state, orbit);

  return {
    setModel: (object) => setModel(state, object),
    applySettings: (s) => applySettings(state, s, orbit),
    onCameraChange: (cb) => state.events.subscribe(cb),
    renderToCanvas: (o) => renderImage(state, o),
    resize: () => resize(state),
    beginAnimation: (o) => startAnimation(host, o),
    dispose: () => disposeStage(state, { ro, abort }),
  };
}
