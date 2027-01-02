/**
 * A stage state for the stage's tests, without WebGL: the real scene, cameras, reflection, fit points and camera
 * events, with a renderer, lights and ground shadow that record what they are asked to do, and a view of a given size.
 */
import * as THREE from 'three';
import { cloneScene, DEFAULT_SCENE } from '../../../src/core/defaults.ts';
import { Reflection } from '../../../src/scene/reflection.ts';
import type { ShadowLayout } from '../../../src/scene/shadows/layout.ts';
import { CameraEvents } from '../../../src/scene/stage/cameraEvents.ts';
import { computeModelInfo, EMPTY_INFO, FitPoints } from '../../../src/scene/stage/modelInfo.ts';
import type { StageState } from '../../../src/scene/stage/state.ts';

/** The GPU's limits the fake renderer reports: its largest texture and renderbuffer, and its largest viewport. */
export interface FakeGpu {
  maxTextureSize: number;
  maxRenderbufferSize: number;
  maxViewport: number;
}

/** What the fake renderer, lights and shadow were asked to do, in order, as text. */
export interface StageRecord {
  calls: string[];
  /** The shadow layouts the ground shadow was updated with. */
  shadowLayouts: ShadowLayout[];
}

const MAX_RENDERBUFFER_SIZE = 0x84_e8;
const MAX_VIEWPORT_DIMS = 0x0d_3a;

/** A renderer that keeps its pixel ratio and size and records its calls. */
function fakeRenderer(record: StageRecord, gpu: FakeGpu): THREE.WebGLRenderer {
  let pixelRatio = 1;
  const size = new THREE.Vector2(300, 150);
  const renderer = {
    domElement: { width: 300, height: 150 },
    capabilities: { maxTextureSize: gpu.maxTextureSize },
    getContext: () => ({
      MAX_RENDERBUFFER_SIZE,
      MAX_VIEWPORT_DIMS,
      getParameter: (p: number) =>
        p === MAX_RENDERBUFFER_SIZE ? gpu.maxRenderbufferSize : new Int32Array([gpu.maxViewport, gpu.maxViewport]),
    }),
    getPixelRatio: () => pixelRatio,
    setPixelRatio: (ratio: number) => {
      record.calls.push(`setPixelRatio(${ratio})`);
      pixelRatio = ratio;
    },
    getSize: (target: THREE.Vector2) => target.copy(size),
    setSize: (w: number, h: number) => {
      record.calls.push(`setSize(${w},${h})`);
      size.set(w, h);
    },
    render: (_scene: THREE.Scene, camera: THREE.Camera) => {
      record.calls.push(`render(${camera.type})`);
    },
  };
  return renderer as unknown as THREE.WebGLRenderer;
}

/** Lights whose key light shines from above, front and right, at intensity 1. */
function fakeLights(record: StageRecord): StageState['lights'] {
  const lightDir = new THREE.Vector3(0.4, 0.8, 0.45).normalize();
  const lights = {
    update: (_s: unknown, yaw: number) => {
      record.calls.push(`lights.update(${yaw})`);
      return { lightDir, keyIntensity: 1 };
    },
  };
  return lights as unknown as StageState['lights'];
}

/** A ground shadow that records its updates. */
function fakeShadow(record: StageRecord): StageState['shadow'] {
  const shadow = {
    mesh: new THREE.Object3D(),
    update: (_model: unknown, layout: ShadowLayout, maxRes: number) => {
      record.calls.push(`shadow.update(${maxRes})`);
      record.shadowLayouts.push(layout);
    },
    setOpacity: (opacity: number) => {
      record.calls.push(`shadow.setOpacity(${opacity})`);
    },
  };
  return shadow as unknown as StageState['shadow'];
}

/** A box standing on the floor, 100 × 80 × 40 mm, as the stage's model. */
export function boxModel(): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(100, 80, 40), new THREE.MeshStandardMaterial());
  mesh.position.y = 40;
  return mesh;
}

/** A stage state with a view `width` × `height` CSS pixels, holding `model` when given. */
export function fakeStageState({
  width = 800,
  height = 600,
  model = null,
  gpu = { maxTextureSize: 16_384, maxRenderbufferSize: 16_384, maxViewport: 16_384 },
}: {
  width?: number;
  height?: number;
  model?: THREE.Object3D | null;
  gpu?: FakeGpu;
} = {}): { state: StageState; record: StageRecord } {
  const record: StageRecord = { calls: [], shadowLayouts: [] };
  const perspCam = new THREE.PerspectiveCamera(24, 1, 1, 10_000);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 10_000);
  const scene = new THREE.Scene();
  const holder = new THREE.Group();
  const reflection = new Reflection();
  scene.add(holder, reflection.group);
  const info = model ? computeModelInfo(model) : EMPTY_INFO;
  if (model) {
    holder.add(model);
    reflection.setModel(model, info.height);
  }
  const state: StageState = {
    wrapper: { clientWidth: width, clientHeight: height } as HTMLElement,
    renderer: fakeRenderer(record, gpu),
    scene,
    lights: fakeLights(record),
    holder,
    reflection,
    shadow: fakeShadow(record),
    perspCam,
    orthoCam,
    fitPoints: new FitPoints(),
    events: new CameraEvents(),
    activeCam: perspCam,
    settings: cloneScene(DEFAULT_SCENE),
    model,
    info,
    rafId: 0,
    disposed: false,
    contextLost: false,
    anim: null,
  };
  return { state, record };
}
