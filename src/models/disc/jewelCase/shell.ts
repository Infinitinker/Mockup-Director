/**
 * The clear polystyrene parts of the CD jewel case: the lid with its hinge ridges, flanges, hinge
 * knuckles and pins and the booklet tabs, and the standard case's clear base shell. Root frame as in
 * build.ts: mm, front = +Z.
 */
import * as THREE from 'three';
import { roundedRectShape } from '../../geometry.ts';
import { clearPlastic } from '../../materials.ts';
import { BOOKLET, CX, CY, H, type Layout, W } from './layout.ts';
import { boxGeo, cornerShape, extrudeXZ } from './shapes.ts';

/**
 * Shared clear-plastic materials: faces are nearly invisible, the cut edges of the acrylic-like
 * polystyrene catch more light (as on a real case).
 */
export interface ClearPlastic {
  face: THREE.Material;
  edge: THREE.Material;
}

export function clearPlasticPair(): ClearPlastic {
  return {
    face: clearPlastic({ tint: '#f5f9fa', opacity: 0.1, roughness: 0.03 }),
    edge: clearPlastic({ tint: '#dbe7e6', opacity: 0.42, roughness: 0.08 }),
  };
}

/** The outer shell draws last among the transparents. */
const SHELL_ORDER = 10;

function shellMesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], name?: string): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = SHELL_ORDER;
  if (name) {
    m.name = name;
  }
  return m;
}

/** Box materials: the two large faces on the given axis = face, the rest = edge. */
function boxMats(c: ClearPlastic, axis: 'x' | 'y' | 'z'): THREE.Material[] {
  const f = (a: 'x' | 'y' | 'z') => (a === axis ? c.face : c.edge);
  return [f('x'), f('x'), f('y'), f('y'), f('z'), f('z')];
}

/** Knuckle width (x). */
const KNUCKLE_W = 7;

/** The lid plate, the hinge strip's ridges on its front left edge and its top / bottom flanges, which wrap over the base. */
function lidPlate(Ly: Layout, c: ClearPlastic): THREE.Mesh[] {
  const lidGeo = new THREE.ExtrudeGeometry(roundedRectShape(W, H, 1.2), {
    depth: Ly.lid1 - Ly.lid0,
    bevelEnabled: false,
    curveSegments: 6,
  });
  lidGeo.translate(0, CY, Ly.lid0);
  const out = [shellMesh(lidGeo, [c.face, c.edge], 'lid')];
  for (let i = 0; i < 5; i++) {
    const x = -69.2 + i * 1.45;
    out.push(shellMesh(boxGeo({ x: [x - 0.3, x + 0.3], y: [3, H - 3], z: [Ly.lid1, Ly.ribTop] }), c.edge));
  }
  const kW = KNUCKLE_W;
  out.push(
    shellMesh(boxGeo({ x: [-W / 2 + kW, W / 2], y: [H - 1.2, H], z: [Ly.flange0, Ly.lid0] }), boxMats(c, 'y')),
    shellMesh(boxGeo({ x: [-W / 2 + kW, W / 2], y: [0, 1.2], z: [Ly.flange0, Ly.lid0] }), boxMats(c, 'y')),
  );
  return out;
}

/** The hinge knuckles at the top-left and bottom-left corners and the pins they snap onto. */
function hinge(Ly: Layout, c: ClearPlastic): THREE.Mesh[] {
  const kr = Ly.knuckleR;
  const kProfile = () => cornerShape(-W / 2, -W / 2 + KNUCKLE_W, Ly.knuckle0, Ly.lid0, [kr, 0.4, 0.4, 0.6]);
  const kLen = 10.5;
  const out = [
    shellMesh(extrudeXZ(kProfile(), 0, kLen), [c.face, c.edge]),
    shellMesh(extrudeXZ(kProfile(), H - kLen, H), [c.face, c.edge]),
  ];
  const pinR = Math.max(0.8, kr * 0.45);
  const pinZ = Math.min(Ly.lid0 - pinR - 0.3, Ly.knuckle0 + kr);
  for (const [y0, y1] of [
    [kLen, kLen + 2.5],
    [H - kLen - 2.5, H - kLen],
  ]) {
    const pin = new THREE.CylinderGeometry(pinR, pinR, y1 - y0, 20);
    pin.translate(-W / 2 + kr, (y0 + y1) / 2, pinZ);
    out.push(shellMesh(pin, c.edge));
  }
  return out;
}

/** The booklet tabs: small clips at the right edge and under the hinge strip. */
function bookletTabs(Ly: Layout, c: ClearPlastic): THREE.Mesh[] {
  return [25, H - 25].flatMap((yc) => [
    shellMesh(
      boxGeo({
        x: [CX + BOOKLET / 2 - 0.8, CX + BOOKLET / 2 + 2.8],
        y: [yc - 5, yc + 5],
        z: [Ly.booklet0 - 0.3, Ly.lid0],
      }),
      boxMats(c, 'z'),
    ),
    shellMesh(
      boxGeo({
        x: [CX - BOOKLET / 2 - 2.2, CX - BOOKLET / 2 + 1.6],
        y: [yc - 5, yc + 5],
        z: [Ly.booklet0 - 0.3, Ly.lid0],
      }),
      boxMats(c, 'z'),
    ),
  ]);
}

/** The lid with its hinge and booklet tabs. */
export function lidShell(Ly: Layout, c: ClearPlastic): THREE.Mesh[] {
  return [...lidPlate(Ly, c), ...hinge(Ly, c), ...bookletTabs(Ly, c)];
}

/** The standard case's clear base shell: back plate + left/right spine walls (the inlay spines show through them). */
export function baseShell(Ly: Layout, c: ClearPlastic): THREE.Mesh[] {
  const half = Ly.depth / 2;
  return [
    shellMesh(boxGeo({ x: [-W / 2, W / 2], y: [0, H], z: [-half, Ly.backPlateFront] }), boxMats(c, 'z'), 'base-back'),
    shellMesh(
      boxGeo({ x: [W / 2 - 1.6, W / 2], y: [1.2, H - 1.2], z: [Ly.backPlateFront, Ly.booklet1] }),
      boxMats(c, 'x'),
    ),
    shellMesh(
      boxGeo({ x: [-W / 2, -W / 2 + 1.6], y: [1.2, H - 1.2], z: [Ly.backPlateFront, Ly.booklet1] }),
      boxMats(c, 'x'),
    ),
  ];
}
