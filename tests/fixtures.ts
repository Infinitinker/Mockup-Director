/** Shared test data: project states and image assets that need no browser. */
import type * as THREE from 'three';
import { vi } from 'vitest';
import type { Artwork, ProjectState } from '../src/core/types/project.ts';
import { DEFAULT_RENDER, DEFAULT_SCENE, cloneScene } from '../src/core/defaults.ts';

/** An empty project with the given model. */
export function projectState(modelId = 'box'): ProjectState {
  return { modelId, params: {}, artwork: {}, scene: cloneScene(DEFAULT_SCENE), render: { ...DEFAULT_RENDER } };
}

export interface FakeImage {
  asset: Artwork;
  dispose: ReturnType<typeof vi.fn>;
}

/** An image asset whose texture is only a dispose() spy. */
export function fakeImage(name = 'art.png'): FakeImage {
  const dispose = vi.fn();
  const texture = { dispose, image: undefined } as unknown as THREE.Texture;
  return { asset: { name, dataUrl: 'data:image/png;base64,', width: 1, height: 1, texture }, dispose };
}
