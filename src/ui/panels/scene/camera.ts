/**
 * The Scene tab's Camera section: rotation, tilt, roll, projection, field of view, zoom, pan and Reset view.
 */
import type { CameraSettings } from '../../../core/types/scene.ts';
import type { AppContext } from '../../context.ts';
import { h } from '../../dom.ts';
import type { AddControl, Control } from '../../controls/index.ts';
import { numberControl } from '../../controls/number.ts';
import { section } from '../../controls/section.ts';
import { segmentedControl } from '../../controls/segmented.ts';
import { sceneOf } from './settings.ts';

/** Sets one camera setting. */
function setCamera<K extends keyof CameraSettings>(ctx: AppContext, k: K, v: CameraSettings[K]): void {
  ctx.store.update(['camera'], (s) => {
    s.scene.camera = { ...s.scene.camera, [k]: v };
  });
}

/** The pan of the view along one axis, in percent. */
function panControl(ctx: AppContext, label: string, key: 'panX' | 'panY'): Control {
  return numberControl({
    label,
    min: -1,
    max: 1,
    step: 0.01,
    factor: 100,
    unit: '%',
    decimals: 0,
    get: () => sceneOf(ctx).camera[key],
    set: (v) => setCamera(ctx, key, v),
  });
}

/** The section; its controls are registered through `add`. */
export function cameraSection(ctx: AppContext, add: AddControl): HTMLElement {
  const cam = <K extends keyof CameraSettings>(k: K, v: CameraSettings[K]) => setCamera(ctx, k, v);
  return section('scene.camera', 'Camera', [
    add(
      numberControl({
        label: 'Rotation',
        min: -180,
        max: 180,
        step: 1,
        unit: '°',
        get: () => sceneOf(ctx).camera.yaw,
        set: (v) => cam('yaw', v),
      }),
    ).el,
    add(
      numberControl({
        label: 'Tilt',
        min: -30,
        max: 89,
        step: 1,
        unit: '°',
        inputMin: -89,
        get: () => sceneOf(ctx).camera.pitch,
        set: (v) => cam('pitch', v),
      }),
    ).el,
    add(
      numberControl({
        label: 'Roll',
        min: -45,
        max: 45,
        step: 0.5,
        unit: '°',
        inputMin: -180,
        inputMax: 180,
        get: () => sceneOf(ctx).camera.roll,
        set: (v) => cam('roll', v),
      }),
    ).el,
    add(
      segmentedControl<CameraSettings['projection']>({
        label: 'Projection',
        options: [
          { value: 'perspective', label: 'Perspective' },
          { value: 'orthographic', label: 'Orthographic' },
        ],
        get: () => sceneOf(ctx).camera.projection,
        set: (v) => cam('projection', v),
      }),
    ).el,
    add(
      numberControl({
        label: 'Perspective strength (FOV)',
        title: 'A small angle gives a flat telephoto look, a large one a strong perspective.',
        min: 5,
        max: 75,
        step: 1,
        unit: '°',
        get: () => sceneOf(ctx).camera.fov,
        set: (v) => cam('fov', v),
        disabled: () => sceneOf(ctx).camera.projection === 'orthographic',
      }),
    ).el,
    add(
      numberControl({
        label: 'Zoom',
        min: 0.3,
        max: 4,
        step: 0.01,
        factor: 100,
        unit: '%',
        decimals: 0,
        get: () => sceneOf(ctx).camera.zoom,
        set: (v) => cam('zoom', v),
      }),
    ).el,
    add(panControl(ctx, 'Horizontal pan', 'panX')).el,
    add(panControl(ctx, 'Vertical pan', 'panY')).el,
    h(
      'div',
      { class: 'ctl-actions' },
      h('button', {
        class: 'btn btn-small',
        text: 'Reset view',
        attrs: { type: 'button' },
        on: { click: () => ctx.commands.resetView() },
      }),
    ),
  ]);
}
