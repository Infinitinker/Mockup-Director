/**
 * Builds a hardcover or paperback: the printed cover over the boards (one wrap or front, spine and
 * back), the inside of the cover, the page block and the hardcover's headbands.
 *
 * The printed artwork is mapped by ARC LENGTH along the outer surface of the cover's cross-section
 * (`coverParts.ts`): the wrap image is exactly the flat cover sheet that would be wrapped round the
 * book (Back | Spine | Front).
 */
import * as THREE from 'three';
import type { ModelContext } from '../../core/types/model.ts';
import { clamp } from '../../core/math.ts';
import { castShadows, placeOnGround } from '../geometry.ts';
import { bool, colorOf } from '../params.ts';
import { type BookGeom, type BookKind, bookGeom, bookProfile } from './cover.ts';
import { type CoverFrame, coverFrame, coverInside, coverPart } from './coverParts.ts';
import { coverMaterial, finishOf } from './finish.ts';
import { pageBlockUVs, pageMaterial } from './pageEdges.ts';
import { BLEED } from './templates.ts';

const { PI } = Math;

/** The cross-section of a rounded-and-backed block: a convex spine (left) and the matching concave fore-edge (right). */
function roundedBlockPoints(g: BookGeom): [number, number][] {
  const { P, W } = g;
  const pts: [number, number][] = [];
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const z = -P / 2 + (P * i) / N;
    pts.push([g.xsC - Math.sqrt(Math.max(g.Rpb * g.Rpb - z * z, 0)), z]);
  }
  for (let i = 0; i <= N; i++) {
    const z = P / 2 - (P * i) / N;
    pts.push([W + g.xsC - Math.sqrt(Math.max(g.Rpb * g.Rpb - z * z, 0)), z]);
  }
  return pts;
}

/** The cross-section of a flat-spined block; for a paperback the spine corners follow the cover's corner rounding. */
function flatBlockPoints(g: BookGeom): [number, number][] {
  const { P, W } = g;
  const r = g.kind === 'soft' ? clamp(g.rc - g.tb - g.gapS, 0, P / 2 - 0.01) : 0;
  const pts: [number, number][] = [
    [W, -P / 2],
    [W, P / 2],
  ];
  if (r <= 0) {
    pts.push([0, P / 2], [0, -P / 2]);
    return pts;
  }
  for (let i = 0; i <= 4; i++) {
    const t = PI / 2 + ((PI / 2) * i) / 4;
    pts.push([r + r * Math.cos(t), P / 2 - r + r * Math.sin(t)]);
  }
  for (let i = 0; i <= 4; i++) {
    const t = PI + ((PI / 2) * i) / 4;
    pts.push([r + r * Math.cos(t), -P / 2 + r + r * Math.sin(t)]);
  }
  return pts;
}

/** Page block cross-section as a Shape in (x, -z) – extruded along +Z then rotated up to +Y. */
function pageBlockShape(g: BookGeom): THREE.Shape {
  const pts = g.rounded ? roundedBlockPoints(g) : flatBlockPoints(g); // (x, z)
  return new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
}

function buildPageBlock(g: BookGeom, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(pageBlockShape(g), { depth: g.H, bevelEnabled: false, curveSegments: 4 });
  // Shape (x, -z) extruded along +Z by H  ->  rotateX(-90°): world y = extrusion, world z = -shapeY.
  geo.rotateX(-PI / 2);
  geo.translate(0, g.yBlock, 0);
  pageBlockUVs(geo);
  const m = new THREE.Mesh(geo, mat);
  m.name = 'pages';
  return m;
}

/** Head- and tail-bands: thin rolled cords glued to the top and bottom of a hardcover spine. */
function buildHeadbands(g: BookGeom, color: string): THREE.Mesh[] {
  const r = 0.75;
  const zMax = g.P / 2 - 0.25;
  const pts: THREE.Vector3[] = [];
  const N = 10;
  for (let i = 0; i <= N; i++) {
    const z = -zMax + (2 * zMax * i) / N;
    const x = g.rounded ? g.xsC - Math.sqrt(Math.max(g.Rpb * g.Rpb - z * z, 0)) + 0.8 : 0.8;
    pts.push(new THREE.Vector3(x, 0, z));
  }
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, r, 6, false);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0 });
  const top = new THREE.Mesh(geo, mat);
  top.position.y = g.yBlock + g.H - 0.2;
  const bottom = new THREE.Mesh(geo, mat);
  bottom.position.y = g.yBlock + 0.2;
  top.name = 'headband';
  bottom.name = 'tailband';
  return [top, bottom];
}

/** The material a cover part gets for an artwork slot. */
type SlotMaterial = (slot: string) => THREE.Material;

/** The cover as one wrap image: Back | Spine | Front. */
function wrapCover(f: CoverFrame, printed: SlotMaterial): THREE.Mesh[] {
  const wTot = f.wrapLen + 2 * BLEED;
  return [
    coverPart(f, [0, f.last], printed('cover'), (s) => (BLEED + s) / wTot, {
      name: 'cover',
      backForeEdge: true,
      frontForeEdge: true,
    }),
  ];
}

/**
 * The cover as separate panels between the spine folds `fold0` (back) and `fold1` (front); the
 * front always shows an image (placeholder when empty), empty spine / back fall back to a solid
 * color.
 */
function panelCovers(
  f: CoverFrame,
  [fold0, fold1]: [number, number],
  printed: SlotMaterial,
  orSide: SlotMaterial,
): THREE.Mesh[] {
  const b = BLEED;
  const s0 = f.O[fold0].s;
  const s1 = f.O[fold1].s;
  const fw = f.wrapLen - s1 + 2 * b;
  const sw = s1 - s0 + 2 * b;
  const bw = s0 + 2 * b;
  return [
    coverPart(f, [fold1, f.last], printed('front'), (s) => (b + s - s1) / fw, { name: 'front', frontForeEdge: true }),
    coverPart(f, [fold0, fold1], orSide('spine'), (s) => (b + s - s0) / sw, { name: 'spine' }),
    coverPart(f, [0, fold0], orSide('back'), (s) => (b + s) / bw, { name: 'back', backForeEdge: true }),
  ];
}

export function buildBook(ctx: ModelContext, kind: BookKind): THREE.Object3D {
  const p = ctx.params;
  const g = bookGeom(p, kind);
  const outer = bookProfile(g, 0);
  const inner = bookProfile(g, -g.tb);
  const f = coverFrame(g, outer.prof.nodes, inner.prof.nodes);

  const finish = finishOf(p, kind === 'hard' ? 'matte' : 'gloss');
  const sideColor = colorOf(p, 'sideColor', kind === 'hard' ? '#2c3445' : '#ece9e2');
  const printed: SlotMaterial = (slot) => coverMaterial(finish, { map: ctx.getTexture(slot) });
  const orSide: SlotMaterial = (slot) =>
    ctx.hasArtwork(slot) ? printed(slot) : coverMaterial(finish, { color: sideColor });

  const root = new THREE.Group();
  root.name = kind === 'hard' ? 'Hardcover book' : 'Paperback book';
  const cover = ctx.hasArtwork('cover')
    ? wrapCover(f, printed)
    : panelCovers(f, [outer.marks.fold0, outer.marks.fold1], printed, orSide);
  root.add(...cover);
  root.add(coverInside(f, kind));

  root.add(buildPageBlock(g, pageMaterial(colorOf(p, 'pageColor', kind === 'hard' ? '#f3ecdc' : '#f1ead8'))));
  if (kind === 'hard' && bool(p, 'headband', { fallback: true })) {
    root.add(...buildHeadbands(g, colorOf(p, 'headbandColor', '#8a1c22')));
  }

  castShadows(root);
  placeOnGround(root);
  return root;
}
