/**
 * The geometry every model builds, pinned by snapshot: for each model, at the defaults with and without artwork, with
 * every number parameter at its min and at its max, and with each select option, the count of meshes and vertices
 * and a hash of every mesh's vertices in world space, normals, UVs, triangles and material groups. A change to what
 * a model builds, such as a flipped sign, changes its hash; when the change is meant, update the snapshot.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModelDefinition, ParamValues } from '../../src/core/types/model.ts';
import { MODELS } from '../../src/models/registry.ts';
import { disposeObject } from '../../src/scene/dispose.ts';
import { fakeModelContext, stubCanvasDocument } from './fakeContext.ts';
import { paramValues, selectChoices } from './paramSets.ts';

/** Positions are compared to a thousandth of a millimeter, normals and UVs to a ten-thousandth. */
const POSITION_SCALE = 1000;
const DIRECTION_SCALE = 10_000;

/** FNV-1a's 32-bit prime and two offset bases, for two hashes of the same input that together give 64 bits. */
const FNV_PRIME = 0x01_00_01_93;
const FNV_BASES = [0x81_1c_9d_c5, 0x05_0c_5d_1f] as const;

/** A 64-bit FNV-1a hash of integers and text, fed in order, as 16 hex digits. */
function geometryHash(): {
  add: (values: Iterable<number>) => void;
  addText: (text: string) => void;
  hex: () => string;
} {
  const state: number[] = [...FNV_BASES];
  const addWord = (word: number) => {
    for (let lane = 0; lane < state.length; lane++) {
      let h = state[lane];
      for (let shift = 0; shift < 32; shift += 8) {
        h = Math.imul(h ^ ((word >>> shift) & 0xff), FNV_PRIME);
      }
      state[lane] = h;
    }
  };
  return {
    add: (values) => {
      for (const v of values) {
        addWord(v | 0);
      }
    },
    addText: (text) => {
      for (const ch of text) {
        addWord(ch.codePointAt(0) ?? 0);
      }
    },
    hex: () => state.map((h) => (h >>> 0).toString(16).padStart(8, '0')).join(''),
  };
}

/** `v` rounded to `scale`, with no negative zero, so that the same geometry always hashes the same. */
function rounded(v: number, scale: number): number {
  return Math.round(v * scale) + 0;
}

/** Adds the rounded values of `attribute`, each vertex transformed by `transform` when given, to `out`. */
function addAttribute(
  out: number[],
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined,
  { scale, transform }: { scale: number; transform?: (v: THREE.Vector3) => THREE.Vector3 },
): void {
  if (!attribute) {
    out.push(-1);
    return;
  }
  const v = new THREE.Vector3();
  for (let i = 0; i < attribute.count; i++) {
    if (transform) {
      transform(v.fromBufferAttribute(attribute, i));
      out.push(rounded(v.x, scale), rounded(v.y, scale), rounded(v.z, scale));
      continue;
    }
    for (let c = 0; c < attribute.itemSize; c++) {
      out.push(rounded(attribute.getComponent(i, c), scale));
    }
  }
}

/** A mesh's geometry in world space, as numbers to hash. */
function meshNumbers(mesh: THREE.Mesh): number[] {
  const { geometry } = mesh;
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const out: number[] = [];
  addAttribute(out, geometry.getAttribute('position'), {
    scale: POSITION_SCALE,
    transform: (v) => v.applyMatrix4(mesh.matrixWorld),
  });
  addAttribute(out, geometry.getAttribute('normal'), {
    scale: DIRECTION_SCALE,
    transform: (v) => v.applyMatrix3(normalMatrix).normalize(),
  });
  addAttribute(out, geometry.getAttribute('uv'), { scale: DIRECTION_SCALE });
  out.push(...(geometry.index ? Array.from(geometry.index.array) : [-1]));
  for (const g of geometry.groups) {
    out.push(g.start, g.count, g.materialIndex ?? 0);
  }
  return out;
}

/** The model built with `params`: its count of meshes and vertices, and a hash of their geometry. */
function geometryOf(model: ModelDefinition, params: ParamValues, options: { withArtwork: boolean }): string {
  const root = model.build(fakeModelContext(model, params, options).ctx);
  root.updateMatrixWorld(true);
  const hash = geometryHash();
  let meshes = 0;
  let vertices = 0;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) {
      return;
    }
    meshes++;
    vertices += o.geometry.getAttribute('position')?.count ?? 0;
    hash.addText(`${o.name}|${o.visible}|`);
    hash.add(meshNumbers(o));
  });
  disposeObject(root);
  return `meshes ${meshes}, vertices ${vertices}, ${hash.hex()}`;
}

/** One build of a model: its label in the snapshot, its parameters, and whether its slots have artwork. */
interface BuildCase {
  label: string;
  params: ParamValues;
  withArtwork: boolean;
}

/** The cases each model is built in. */
function cases(model: ModelDefinition): BuildCase[] {
  return [
    { label: 'defaults', params: paramValues(model, 'defaults'), withArtwork: true },
    { label: 'defaults without artwork', params: paramValues(model, 'defaults'), withArtwork: false },
    { label: 'all at min', params: paramValues(model, 'all at min'), withArtwork: true },
    { label: 'all at max', params: paramValues(model, 'all at max'), withArtwork: true },
    ...selectChoices(model).map(([label, params]) => ({ label, params, withArtwork: true })),
  ];
}

beforeAll(() => {
  stubCanvasDocument();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('the models’ geometry', () => {
  it.each(MODELS.map((m) => [m.id, m] as const))('%s builds the geometry in the snapshot', (_id, model) => {
    const built = Object.fromEntries(
      cases(model).map(({ label, params, withArtwork }) => [label, geometryOf(model, params, { withArtwork })]),
    );
    expect(built).toMatchSnapshot();
  });
});
