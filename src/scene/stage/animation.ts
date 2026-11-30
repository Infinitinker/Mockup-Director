/**
 * The stage's half of an animation, behind StageAPI.beginAnimation(): one fixed framing that fits every
 * frame, a frozen viewport while the frames are rendered, and each frame rendered off-screen. The angles and delays
 * of the frames come from src/render/animation/motion.ts.
 *
 * An animation turns the CAMERA around the vertical axis through the model's center. Because the light
 * rig, the environment rotation and the key-light shadow are all camera-relative, this is exactly
 * what a product turning on a turntable in front of a fixed studio looks like: highlights stay
 * put, the shadow swings around the product consistently and the floor reflection (a mirror
 * about y = 0) is correct in every frame. The model itself is never touched.
 *
 * Framing: every frame is the base view rotated by Ry(-angle) around the pivot, so measuring the
 * point clouds rotated by +angle in the BASE camera's frame gives one fit (UnionFit) that is
 * valid for all frames – the composition is fixed and never cropped.
 */
import * as THREE from 'three';
import type {
  AnimationFramingOptions,
  AnimationRenderSession,
  CameraSettings,
  SceneSettings,
} from '../../core/types/scene.ts';
import { cloneScene } from '../../core/defaults.ts';
import { UserError } from '../../core/errors.ts';
import { finite } from '../../core/math.ts';
import { UnionFit, type FitResult } from '../framing.ts';
import { computeShadowLayout } from '../shadows/layout.ts';
import type { Reflection } from '../reflection.ts';
import type { FitPoints, ModelInfo } from './modelInfo.ts';
import { keyIntensity, keyLightDir } from './lighting.ts';
import { gpuLimits, renderSize, renderTiles } from './tiles.ts';
import { log } from '../../platform/log.ts';

const DEG = Math.PI / 180;

/**
 * Animation: same slack as images. Animations are NOT cropped to the alpha bounds afterwards (that
 * would make the composition breathe), so the slack also keeps the soft shadow's faint tails in.
 */
const ANIM_SLACK = 1.04;

/** A running animation, as the stage keeps it: the viewport is frozen while it exists. */
export interface AnimationHandle {
  end: () => void;
}

/** What an animation needs from the stage; the functions read the stage's state at the moment they are called. */
export interface AnimationHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly wrapper: HTMLElement;
  readonly reflection: Reflection;
  readonly fitPoints: FitPoints;
  isDisposed: () => boolean;
  isContextLost: () => boolean;
  settings: () => SceneSettings;
  model: () => THREE.Object3D | null;
  info: () => ModelInfo;
  /** Render the on-screen view right now. */
  frameNow: () => void;
  resize: () => void;
  /** Forget the pointers down. */
  cancelGestures: () => void;
  /** Lights, shadow and reflection for a camera yaw, at the render's shadow resolution. */
  layoutRenderEffects: (s: SceneSettings, view: { yaw: number; aboveFloor: boolean }) => void;
  /** Configure (and activate) the camera for a solved framing. */
  applyCamera: (
    cam: CameraSettings,
    aspect: number,
    fit: FitResult,
    zoom: number,
  ) => THREE.PerspectiveCamera | THREE.OrthographicCamera;
  /** The camera applyCamera activated last. */
  activeCamera: () => THREE.PerspectiveCamera | THREE.OrthographicCamera;
  /** The running animation, if there is one. */
  animation: () => AnimationHandle | null;
  setAnimation: (handle: AnimationHandle | null) => void;
}

/** The angles of the frames: values that are not finite numbers become 0, and no angles become one frame at 0. */
export function animationAngles(angles: unknown): number[] {
  const out = (Array.isArray(angles) ? angles : []).map((a) => finite(a, 0));
  if (out.length === 0) {
    out.push(0);
  }
  return out;
}

/**
 * One framing for the union of all frames: the model and reflection points `basePts` (fixed in world space) seen at
 * every angle, and with `shadow` the key-light shadow of each frame.
 */
export function animationFit(
  basePts: Float32Array,
  angles: readonly number[],
  snap: SceneSettings,
  info: Pick<ModelInfo, 'bounds' | 'pivot'>,
  { aspect, shadow }: { aspect: number; shadow: boolean },
): FitResult {
  const baseCam = snap.camera;
  const key = keyIntensity(snap.light);
  const union = new UnionFit(info.pivot, baseCam, aspect, ANIM_SLACK);
  const dir = new THREE.Vector3();
  const corners = new Float32Array(12);
  const seen = new Set<number>();
  for (const a of angles) {
    const k = Math.round(a * 1e6);
    if (seen.has(k)) {
      continue; // swings repeat every angle twice
    }
    seen.add(k);
    union.add(basePts, a);
    if (shadow) {
      // The key-light shadow follows the camera-relative light: its rectangle differs per frame.
      keyLightDir(snap, baseCam.yaw - a, dir);
      const r = computeShadowLayout({
        bounds: info.bounds,
        lightDir: dir,
        softness: snap.shadow.softness,
        keyIntensity: key,
      }).visible;
      corners.set([r.minX, 0, r.minZ, r.maxX, 0, r.minZ, r.minX, 0, r.maxZ, r.maxX, 0, r.maxZ]);
      union.add(corners, a);
    }
  }
  return union.result();
}

/** The size of the frames, and the smaller size the GPU renders them at when it cannot render that one. */
interface FrameSize {
  width: number;
  height: number;
  renderWidth: number;
  renderHeight: number;
  /** Below 1 when the frames are rendered smaller and scaled up. */
  scale: number;
  tile: number;
}

/** What every frame of an animation shares, fixed when it starts. */
interface AnimationPlan {
  /** Snapshot: later interface changes must not leak into a running animation. */
  snap: SceneSettings;
  angles: number[];
  size: FrameSize;
  aspect: number;
  startModel: THREE.Object3D | null;
  startInfo: ModelInfo;
  aboveFloor: boolean;
  useZoomPan: boolean;
  /** The framing of the base camera; each frame turns it by its angle. */
  baseFit: FitResult;
}

/** A running animation: its plan and what ending it frees or puts back. */
interface AnimationRun {
  plan: AnimationPlan;
  overlay: HTMLCanvasElement;
  /** Only needed when the GPU cannot render the requested size (rendered smaller, scaled up). */
  low: HTMLCanvasElement | null;
  ended: boolean;
  prevRatio: number;
  prevSize: THREE.Vector2;
  handle: AnimationHandle;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** The size of the frames the options ask for, and the size the GPU renders them at. */
function frameSize(renderer: THREE.WebGLRenderer, o: AnimationFramingOptions): FrameSize {
  const width = Math.max(1, Math.round(finite(o.width, 1)));
  const height = Math.max(1, Math.round(finite(o.height, 1)));
  const { limit, tile } = gpuLimits(renderer);
  const { scale, width: renderWidth, height: renderHeight } = renderSize(width, height, limit);
  return { width, height, renderWidth, renderHeight, scale, tile };
}

/** Snapshots the scene and solves the one framing for the union of all frames. */
function planAnimation(host: AnimationHost, o: AnimationFramingOptions): AnimationPlan {
  const { reflection } = host;
  const angles = animationAngles(o.angles);
  const size = frameSize(host.renderer, o);
  const aspect = size.renderWidth / size.renderHeight;
  const snap = cloneScene(host.settings());
  const startModel = host.model();
  const startInfo = host.info();
  const aboveFloor = snap.camera.pitch >= 0;

  reflection.update(snap.reflection, { visible: aboveFloor });
  const reflDepth = reflection.group.visible ? reflection.visibleDepth(snap.reflection) : null;
  // Model + reflection samples are fixed in world space (copy: FitPoints reuses its buffer).
  const basePts = host.fitPoints.build(startInfo.samples, reflDepth, Math.max(0, snap.reflection.gap), null).slice();
  const shadowOn = Boolean(startModel) && snap.shadow.enabled && snap.shadow.opacity > 0 && aboveFloor;
  const baseFit = animationFit(basePts, angles, snap, startInfo, { aspect, shadow: shadowOn });
  const useZoomPan = Boolean(o.useViewZoomPan);
  return { snap, angles, size, aspect, startModel, startInfo, aboveFloor, useZoomPan, baseFit };
}

/** Covers the viewport with a copy of its last picture, so the animation's frames never show. */
function freezeViewport(host: AnimationHost): HTMLCanvasElement {
  const canvas = host.renderer.domElement;
  host.frameNow(); // fresh pixels in the drawing buffer – copied below in the same task
  const overlay = document.createElement('canvas');
  overlay.width = canvas.width;
  overlay.height = canvas.height;
  try {
    overlay.getContext('2d')?.drawImage(canvas, 0, 0);
  } catch (e) {
    // An empty overlay still hides the animation's frames, only without the last picture.
    log.warn('Cannot copy the 3D preview onto the overlay that hides the animation’s frames', e);
  }
  overlay.className = 'mockup-director-stage-freeze';
  overlay.setAttribute('aria-hidden', 'true');
  Object.assign(overlay.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    width: '100%',
    height: '100%',
    cursor: 'progress',
    touchAction: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  host.wrapper.appendChild(overlay);
  host.cancelGestures();
  return overlay;
}

/** Ends the animation once: frees its canvases, puts the renderer back and shows the viewport again. */
function endAnimation(host: AnimationHost, run: AnimationRun): void {
  if (run.ended) {
    return;
  }
  run.ended = true;
  if (host.animation() === run.handle) {
    host.setAnimation(null);
  }
  run.overlay.remove();
  run.overlay.width = 0;
  run.overlay.height = 0;
  if (run.low) {
    run.low.width = 0;
    run.low.height = 0;
    run.low = null;
  }
  if (host.isDisposed()) {
    return;
  }
  host.activeCamera().clearViewOffset();
  host.renderer.setPixelRatio(run.prevRatio);
  host.renderer.setSize(run.prevSize.x, run.prevSize.y, false);
  host.resize(); // the viewport may have been resized meanwhile
  host.frameNow();
}

/** Refuses a frame once the animation has ended, or when the model or the 3D preview changed. */
function checkFrameAllowed(host: AnimationHost, run: AnimationRun): void {
  if (run.ended) {
    throw new Error('The animation session has ended.');
  }
  if (host.isDisposed() || host.isContextLost() || host.model() !== run.plan.startModel) {
    throw new UserError(
      'The model changed or the 3D preview was reset while the animation was being rendered. Render the animation again.',
    );
  }
}

/** A 2D context, or the error for a canvas the browser could not give memory for. */
function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new UserError('Not enough memory for an animation this large. Reduce the size.');
  }
  return ctx;
}

/** Sizes the target canvas for a frame and clears it. */
function prepareTarget(target: HTMLCanvasElement, size: FrameSize): CanvasRenderingContext2D {
  if (target.width !== size.width) {
    target.width = size.width;
  }
  if (target.height !== size.height) {
    target.height = size.height;
  }
  const ctx = context2d(target);
  ctx.clearRect(0, 0, size.width, size.height);
  return ctx;
}

/** The context the tiles are drawn into: the target's, or the smaller canvas's when the frames are scaled up. */
function tileContext(run: AnimationRun, outCtx: CanvasRenderingContext2D): CanvasRenderingContext2D {
  const { scale, renderWidth, renderHeight } = run.plan.size;
  if (scale >= 1) {
    return outCtx;
  }
  if (!run.low) {
    run.low = document.createElement('canvas');
    run.low.width = renderWidth;
    run.low.height = renderHeight;
  }
  const ctx = context2d(run.low);
  ctx.clearRect(0, 0, renderWidth, renderHeight);
  return ctx;
}

/** The base framing turned around the vertical pivot axis by the camera yaw offset -angle. */
function frameFit(plan: AnimationPlan, angle: number): FitResult {
  const { baseFit, startInfo } = plan;
  const dq = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -angle * DEG);
  const position = baseFit.position.clone().sub(startInfo.pivot).applyQuaternion(dq).add(startInfo.pivot);
  const quaternion = dq.clone().multiply(baseFit.quaternion);
  return { ...baseFit, position, quaternion };
}

/** Renders the frame at `angle` into `ctx` in tiles, with the view's zoom and pan when the plan uses them. */
function drawFrame(host: AnimationHost, plan: AnimationPlan, angle: number, ctx: CanvasRenderingContext2D): void {
  const { snap, size, useZoomPan } = plan;
  const baseCam = snap.camera;
  const { renderWidth: RW, renderHeight: RH } = size;
  host.renderer.setPixelRatio(1);
  host.layoutRenderEffects(snap, { yaw: baseCam.yaw - angle, aboveFloor: plan.aboveFloor });
  host.applyCamera(baseCam, plan.aspect, frameFit(plan, angle), useZoomPan ? baseCam.zoom : 1);
  const shiftX = useZoomPan ? (-baseCam.panX * RW) / 2 : 0;
  const shiftY = useZoomPan ? (baseCam.panY * RH) / 2 : 0;
  renderTiles(host.renderer, host.scene, host.activeCamera(), ctx, {
    width: RW,
    height: RH,
    tile: size.tile,
    shiftX,
    shiftY,
  });
}

/** Renders frame `index` of the animation into `target`, at the frames' full size. */
function renderAnimationFrame(host: AnimationHost, run: AnimationRun, index: number, target: HTMLCanvasElement): void {
  checkFrameAllowed(host, run);
  const { angles, size } = run.plan;
  const i = THREE.MathUtils.clamp(Math.round(finite(index, 0)), 0, angles.length - 1);
  const outCtx = prepareTarget(target, size);
  const ctx = tileContext(run, outCtx);
  try {
    drawFrame(host, run.plan, angles[i], ctx);
    if (run.low) {
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = 'high';
      outCtx.drawImage(run.low, 0, 0, size.renderWidth, size.renderHeight, 0, 0, size.width, size.height);
    }
  } finally {
    host.activeCamera().clearViewOffset();
    host.activeCamera().updateProjectionMatrix();
  }
}

/** Start rendering an animation on the stage; it ends any animation that runs. */
export function startAnimation(host: AnimationHost, o: AnimationFramingOptions): AnimationRenderSession {
  if (host.isDisposed() || host.isContextLost()) {
    throw new UserError('The 3D preview is not available right now. Try again in a moment.');
  }
  host.animation()?.end();
  const plan = planAnimation(host, o);
  const run: AnimationRun = {
    plan,
    overlay: freezeViewport(host),
    low: null,
    ended: false,
    prevRatio: host.renderer.getPixelRatio(),
    prevSize: host.renderer.getSize(new THREE.Vector2()),
    handle: { end: () => endAnimation(host, run) },
  };
  host.setAnimation(run.handle);
  return {
    frameCount: plan.angles.length,
    renderFrame: (index, target) => renderAnimationFrame(host, run, index, target),
    end: run.handle.end,
  };
}
