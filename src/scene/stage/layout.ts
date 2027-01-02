/**
 * Laying out the stage for a view: the lights, ground shadow and reflection for a camera yaw, and the camera fitted
 * to the composition, with the preview's zoom and pan.
 */
import type * as THREE from 'three';
import type { CameraSettings, SceneSettings } from '../../core/types/scene.ts';
import { fitCamera, type FitResult } from '../framing.ts';
import { computeShadowLayout, type ShadowLayout } from '../shadows/layout.ts';
import type { StageState } from './state.ts';

/** The ground shadow's texture resolution cap in the preview. */
export const PREVIEW_SHADOW_RES = 1024;
/** The ground shadow's texture resolution cap in renders. */
export const RENDER_SHADOW_RES = 2048;

/** Configure (and activate) the camera for a solved framing. The caller updates the projection. */
export function applyCamera(
  state: StageState,
  cam: CameraSettings,
  aspect: number,
  fit: FitResult,
  zoom: number,
): THREE.PerspectiveCamera | THREE.OrthographicCamera {
  const { perspCam, orthoCam } = state;
  let c: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  if (cam.projection === 'orthographic') {
    const hh = fit.orthoHalfHeight;
    orthoCam.left = -hh * aspect;
    orthoCam.right = hh * aspect;
    orthoCam.top = hh;
    orthoCam.bottom = -hh;
    c = orthoCam;
  } else {
    perspCam.fov = cam.fov;
    perspCam.aspect = aspect;
    c = perspCam;
  }
  c.near = fit.near;
  c.far = fit.far;
  c.zoom = zoom;
  c.position.copy(fit.position);
  c.quaternion.copy(fit.quaternion);
  c.updateMatrixWorld(true);
  state.activeCam = c;
  return c;
}

/**
 * Lights, environment rotation, ground shadow and reflection for a camera yaw.
 * Returns the shadow layout (null = no shadow).
 */
export function layoutEffects(
  state: StageState,
  s: SceneSettings,
  { yaw, aboveFloor, shadowRes }: { yaw: number; aboveFloor: boolean; shadowRes: number },
): ShadowLayout | null {
  const { info, model, shadow } = state;
  const { lightDir, keyIntensity } = state.lights.update(s, yaw, info.pivot, info.size);

  let shadowLayout: ShadowLayout | null = null;
  const shadowOn = Boolean(model) && s.shadow.enabled && s.shadow.opacity > 0 && aboveFloor;
  if (shadowOn) {
    shadowLayout = computeShadowLayout({ bounds: info.bounds, lightDir, softness: s.shadow.softness, keyIntensity });
    shadow.update(model, shadowLayout, shadowRes);
    shadow.setOpacity(s.shadow.opacity);
  }
  shadow.mesh.visible = shadowOn;

  state.reflection.update(s.reflection, { visible: aboveFloor });
  return shadowLayout;
}

/** Pan = shift of the (zoomed) view by a fraction of its half size; content follows +panX right, +panY up. */
function applyPan(c: THREE.PerspectiveCamera | THREE.OrthographicCamera, cam: CameraSettings, aspect: number): void {
  if (cam.panX === 0 && cam.panY === 0) {
    c.clearViewOffset();
    return;
  }
  const fw = 1000 * aspect;
  const fh = 1000;
  c.setViewOffset(fw, fh, (-cam.panX * fw) / 2, (cam.panY * fh) / 2, fw, fh);
}

/**
 * Update lights, shadow, reflection and camera for a view of the given aspect ratio.
 * The preview applies zoom / pan; renders ignore them.
 */
export function layoutScene(
  state: StageState,
  { aspect, slack, shadowRes }: { aspect: number; slack: number; shadowRes: number },
  { mode }: { mode: 'preview' | 'render' },
): void {
  const { settings: s, reflection, info } = state;
  const interactive = mode === 'preview';
  const cam = s.camera;
  // Floor effects only make sense when the camera is above the floor.
  const aboveFloor = cam.pitch >= 0;

  const shadowLayout = layoutEffects(state, s, { yaw: cam.yaw, aboveFloor, shadowRes });
  const reflOn = reflection.group.visible;

  // Preview framing ignores the key-light shadow (it moves with the light); renders include it.
  const shadowFit = shadowLayout && (interactive ? shadowLayout.contactVisible : shadowLayout.visible);
  const pts = state.fitPoints.build(
    info.samples,
    reflOn ? reflection.visibleDepth(s.reflection) : null,
    Math.max(0, s.reflection.gap),
    shadowFit,
  );
  const fit = fitCamera(pts, info.pivot, cam, aspect, slack);
  const c = applyCamera(state, cam, aspect, fit, interactive ? cam.zoom : 1);
  if (interactive) {
    applyPan(c, cam, aspect);
  } else {
    c.clearViewOffset();
  }
  c.updateProjectionMatrix();
}
