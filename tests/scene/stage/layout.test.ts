/**
 * Tests src/scene/stage/layout.ts on a stage without WebGL: the camera a solved framing configures, the lights,
 * ground shadow and reflection for a camera, and the view laid out for the preview (with its zoom and pan) and for a
 * render (without them, and framing the whole shadow).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CameraSettings, SceneSettings } from '../../../src/core/types/scene.ts';
import { fitCamera } from '../../../src/scene/framing.ts';
import type { ShadowRect } from '../../../src/scene/shadows/layout.ts';
import { applyCamera, layoutEffects, layoutScene } from '../../../src/scene/stage/layout.ts';
import { boxModel, fakeStageState } from './fakeStage.ts';

const ASPECT = 1.5;
const SLACK = 1.1;

function camera(changes: Partial<CameraSettings> = {}): CameraSettings {
  return { yaw: -30, pitch: 15, roll: 0, fov: 28, projection: 'perspective', zoom: 1, panX: 0, panY: 0, ...changes };
}

/** Whether every corner of `rect` on the floor is inside the camera's view. */
function inView(cam: THREE.Camera, rect: ShadowRect): boolean {
  return [
    [rect.minX, rect.minZ],
    [rect.maxX, rect.minZ],
    [rect.minX, rect.maxZ],
    [rect.maxX, rect.maxZ],
  ].every(([x, z]) => {
    const p = new THREE.Vector3(x, 0, z).project(cam);
    return Math.abs(p.x) <= 1 + 1e-9 && Math.abs(p.y) <= 1 + 1e-9;
  });
}

describe('applyCamera', () => {
  it('sets the perspective camera to the framing, the field of view and the zoom, and makes it active', () => {
    const { state } = fakeStageState();
    state.activeCam = state.orthoCam;
    const cam = camera();
    const fit = fitCamera(state.info.samples, state.info.pivot, cam, ASPECT, SLACK);
    const c = applyCamera(state, cam, ASPECT, fit, 1.5);
    expect(c).toBe(state.perspCam);
    expect(state.activeCam).toBe(state.perspCam);
    expect(state.perspCam).toMatchObject({ fov: 28, aspect: ASPECT, near: fit.near, far: fit.far, zoom: 1.5 });
    expect(state.perspCam.position.equals(fit.position)).toBe(true);
    expect(state.perspCam.quaternion.equals(fit.quaternion)).toBe(true);
  });

  it('sizes the orthographic camera to the framing’s half height and the aspect ratio', () => {
    const { state } = fakeStageState();
    const cam = camera({ projection: 'orthographic' });
    const fit = fitCamera(state.info.samples, state.info.pivot, cam, ASPECT, SLACK);
    const c = applyCamera(state, cam, ASPECT, fit, 1);
    const hh = fit.orthoHalfHeight;
    expect(c).toBe(state.orthoCam);
    expect(state.activeCam).toBe(state.orthoCam);
    expect(state.orthoCam).toMatchObject({ left: -hh * ASPECT, right: hh * ASPECT, top: hh, bottom: -hh, zoom: 1 });
  });
});

describe('layoutEffects', () => {
  const effects = { yaw: -30, aboveFloor: true, shadowRes: 512 };

  it('places the lights for the yaw and shows the shadow and the reflection of a model', () => {
    const { state, record } = fakeStageState({ model: boxModel() });
    const layout = layoutEffects(state, state.settings, effects);
    expect(layout).not.toBeNull();
    expect(record.calls).toEqual(['lights.update(-30)', 'shadow.update(512)', 'shadow.setOpacity(0.45)']);
    expect(record.shadowLayouts).toEqual([layout]);
    expect(state.shadow.mesh.visible).toBe(true);
    expect(state.reflection.group.visible).toBe(true);
  });

  it('hides the shadow without a model, when it is off or clear, and below the floor', () => {
    const keep = () => undefined;
    const cases: { model: THREE.Object3D | null; change: (s: SceneSettings) => void; aboveFloor: boolean }[] = [
      { model: null, change: keep, aboveFloor: true },
      { model: boxModel(), change: (s) => Object.assign(s.shadow, { enabled: false }), aboveFloor: true },
      { model: boxModel(), change: (s) => Object.assign(s.shadow, { opacity: 0 }), aboveFloor: true },
      { model: boxModel(), change: keep, aboveFloor: false },
    ];
    for (const { model, change, aboveFloor } of cases) {
      const { state, record } = fakeStageState({ model });
      change(state.settings);
      expect(layoutEffects(state, state.settings, { ...effects, aboveFloor })).toBeNull();
      expect(record.calls).toEqual(['lights.update(-30)']);
      expect(state.shadow.mesh.visible).toBe(false);
    }
  });

  it('hides the reflection below the floor', () => {
    const { state } = fakeStageState({ model: boxModel() });
    layoutEffects(state, state.settings, { ...effects, aboveFloor: false });
    expect(state.reflection.group.visible).toBe(false);
  });
});

describe('layoutScene', () => {
  it('applies the zoom and the pan in the preview', () => {
    const { state } = fakeStageState({ model: boxModel() });
    state.settings.camera = camera({ zoom: 2, panX: 0.5, panY: -0.25 });
    layoutScene(state, { aspect: ASPECT, slack: SLACK, shadowRes: 512 }, { mode: 'preview' });
    const c = state.perspCam;
    expect(c.zoom).toBe(2);
    expect(c.view).toMatchObject({ enabled: true, fullWidth: 1500, fullHeight: 1000, offsetX: -375, offsetY: -125 });
  });

  it('clears the view offset in the preview when there is no pan', () => {
    const { state } = fakeStageState({ model: boxModel() });
    state.perspCam.setViewOffset(100, 100, 10, 10, 100, 100);
    state.settings.camera = camera({ zoom: 2 });
    layoutScene(state, { aspect: ASPECT, slack: SLACK, shadowRes: 512 }, { mode: 'preview' });
    expect(state.perspCam.view?.enabled ?? false).toBe(false);
  });

  it('ignores the zoom and the pan in a render', () => {
    const { state } = fakeStageState({ model: boxModel() });
    state.settings.camera = camera({ zoom: 2, panX: 0.5, panY: -0.25 });
    layoutScene(state, { aspect: ASPECT, slack: SLACK, shadowRes: 2048 }, { mode: 'render' });
    expect(state.perspCam.zoom).toBe(1);
    expect(state.perspCam.view?.enabled ?? false).toBe(false);
  });

  it('frames the whole shadow in a render and the contact shadow in the preview', () => {
    for (const mode of ['preview', 'render'] as const) {
      const { state, record } = fakeStageState({ model: boxModel() });
      state.settings.camera = camera({ pitch: 40 });
      state.settings.shadow.softness = 1;
      layoutScene(state, { aspect: ASPECT, slack: 1, shadowRes: 512 }, { mode });
      const [layout] = record.shadowLayouts;
      expect(inView(state.activeCam, mode === 'render' ? layout.visible : layout.contactVisible)).toBe(true);
    }
  });

  it('uses the orthographic camera when the projection asks for it', () => {
    const { state } = fakeStageState({ model: boxModel() });
    state.settings.camera = camera({ projection: 'orthographic' });
    layoutScene(state, { aspect: ASPECT, slack: SLACK, shadowRes: 512 }, { mode: 'render' });
    expect(state.activeCam).toBe(state.orthoCam);
  });
});
