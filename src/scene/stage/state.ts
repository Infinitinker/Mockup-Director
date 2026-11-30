/**
 * The stage's state, in one object that createStage() owns and the stage's modules share: its parts (the element,
 * the renderer, the scene and what is in it, the cameras) and what changes while it runs, and building it.
 */
import * as THREE from 'three';
import type { SceneSettings } from '../../core/types/scene.ts';
import { DEFAULT_SCENE, cloneScene } from '../../core/defaults.ts';
import { GroundShadow } from '../shadows/index.ts';
import { Reflection, REFLECTION_LAYER } from '../reflection.ts';
import { applyCssBackground } from '../background.ts';
import { EMPTY_INFO, FitPoints, type ModelInfo } from './modelInfo.ts';
import { StudioLights } from './lighting.ts';
import type { AnimationHandle } from './animation.ts';
import { CameraEvents } from './cameraEvents.ts';

export interface StageState {
  /** The stage's element: it fills the container and holds the canvas. */
  readonly wrapper: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly lights: StudioLights;
  /** Identity transform – the model is its only child. */
  readonly holder: THREE.Group;
  readonly reflection: Reflection;
  readonly shadow: GroundShadow;
  readonly perspCam: THREE.PerspectiveCamera;
  readonly orthoCam: THREE.OrthographicCamera;
  readonly fitPoints: FitPoints;
  readonly events: CameraEvents;
  /** The camera applyCamera() configured last. */
  activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  settings: SceneSettings;
  model: THREE.Object3D | null;
  info: ModelInfo;
  /** The scheduled frame's request id, 0 when none is scheduled. */
  rafId: number;
  disposed: boolean;
  contextLost: boolean;
  /** The running animation (the viewport is frozen while it exists). */
  anim: AnimationHandle | null;
}

/** The stage's element, filling `container`. */
function createWrapper(container: HTMLElement): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'mockup-director-stage';
  Object.assign(wrapper.style, {
    position: 'relative',
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  } satisfies Partial<CSSStyleDeclaration>);
  container.appendChild(wrapper);
  return wrapper;
}

/** The renderer, with its transparent canvas filling `wrapper`. */
function createRenderer(wrapper: HTMLElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = false; // shadows are rendered by GroundShadow
  renderer.setClearColor(0x00_00_00, 0);
  const canvas = renderer.domElement;
  Object.assign(canvas.style, {
    display: 'block',
    width: '100%',
    height: '100%',
    touchAction: 'none',
    cursor: 'grab',
    outline: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  (canvas.style as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect = 'none';
  canvas.style.userSelect = 'none';
  wrapper.appendChild(canvas);
  return renderer;
}

/** The perspective and the orthographic camera, both seeing the reflection. */
function createCameras(): { perspCam: THREE.PerspectiveCamera; orthoCam: THREE.OrthographicCamera } {
  const perspCam = new THREE.PerspectiveCamera(24, 1, 1, 10_000);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 10_000);
  for (const c of [perspCam, orthoCam]) {
    c.layers.enable(REFLECTION_LAYER);
  }
  return { perspCam, orthoCam };
}

/** Build the stage inside `container`: the renderer, the scene with the lights, reflection and shadow, and no model. */
export function createStageState(container: HTMLElement): StageState {
  const wrapper = createWrapper(container);
  const renderer = createRenderer(wrapper);
  const scene = new THREE.Scene();
  scene.background = null;
  const lights = new StudioLights(renderer, scene);
  const holder = new THREE.Group();
  holder.name = 'mockup-director-model-holder';
  scene.add(holder);
  const reflection = new Reflection();
  scene.add(reflection.group);
  const shadow = new GroundShadow(renderer);
  scene.add(shadow.mesh);
  const { perspCam, orthoCam } = createCameras();
  const state: StageState = {
    wrapper,
    renderer,
    scene,
    lights,
    holder,
    reflection,
    shadow,
    perspCam,
    orthoCam,
    fitPoints: new FitPoints(),
    events: new CameraEvents(),
    activeCam: perspCam,
    settings: cloneScene(DEFAULT_SCENE),
    model: null,
    info: EMPTY_INFO,
    rafId: 0,
    disposed: false,
    contextLost: false,
    anim: null,
  };
  applyCssBackground(wrapper, state.settings.background);
  return state;
}
