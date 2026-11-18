/**
 * The CD jewel case's inlay (tray card): the back panel and, on the standard case, the two spines
 * folded up beside the tray, each with its plain inner side. Root frame as in build.ts: mm, front = +Z.
 */
import * as THREE from 'three';
import { BLEED, CY, IH, INLAY_BACK, INLAY_H, INLAY_SPINE, IW, type Layout, X_FOLD_L, X_FOLD_R } from './layout.ts';
import { facingPlane, uvRect } from './shapes.ts';

/** The printed outer side and the plain inner side of the card. */
export interface InlaySides {
  outer: THREE.Material;
  inner: THREE.Material;
}

/** The back panel, printed on its outside (-Z), and its inner side. */
function inlayBack(Ly: Layout, m: InlaySides): THREE.Mesh[] {
  const backGeo = facingPlane(
    INLAY_BACK,
    INLAY_H,
    '-z',
    uvRect({ x: X_FOLD_L, y: BLEED, w: INLAY_BACK, h: INLAY_H }, { width: IW, height: IH }),
  );
  backGeo.translate(0, CY, Ly.inlayZ);
  const backMesh = new THREE.Mesh(backGeo, m.outer);
  backMesh.name = 'inlay-back';
  const backInner = facingPlane(INLAY_BACK, INLAY_H, '+z');
  backInner.translate(0, CY, Ly.inlayZ + 0.12);
  return [backMesh, new THREE.Mesh(backInner, m.inner)];
}

/** The two spines beside the tray and their inner sides. */
function inlaySpines(Ly: Layout, m: InlaySides): THREE.Mesh[] {
  const yc = CY;
  const zc = Ly.inlayZ + INLAY_SPINE / 2;
  const xs = INLAY_BACK / 2 + 0.05;
  // Template LEFT spine → case right side (+X); u runs front (+Z) → fold (back).
  const rightSide = facingPlane(
    INLAY_SPINE,
    INLAY_H,
    '+x',
    uvRect({ x: BLEED, y: BLEED, w: INLAY_SPINE, h: INLAY_H }, { width: IW, height: IH }),
  );
  rightSide.translate(xs, yc, zc);
  // Template RIGHT spine → hinge side (-X); u runs fold (back) → front (+Z).
  const leftSide = facingPlane(
    INLAY_SPINE,
    INLAY_H,
    '-x',
    uvRect({ x: X_FOLD_R, y: BLEED, w: INLAY_SPINE, h: INLAY_H }, { width: IW, height: IH }),
  );
  leftSide.translate(-xs, yc, zc);
  const r = new THREE.Mesh(rightSide, m.outer);
  r.name = 'inlay-spine-right';
  const l = new THREE.Mesh(leftSide, m.outer);
  l.name = 'inlay-spine-left';
  const ri = facingPlane(INLAY_SPINE, INLAY_H, '-x');
  ri.translate(xs - 0.12, yc, zc);
  const li = facingPlane(INLAY_SPINE, INLAY_H, '+x');
  li.translate(-xs + 0.12, yc, zc);
  return [r, l, new THREE.Mesh(ri, m.inner), new THREE.Mesh(li, m.inner)];
}

/** The inlay's meshes: the back, and the spines when the layout has them. */
export function inlayMeshes(Ly: Layout, m: InlaySides): THREE.Mesh[] {
  return Ly.spines ? [...inlayBack(Ly, m), ...inlaySpines(Ly, m)] : inlayBack(Ly, m);
}
