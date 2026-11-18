/**
 * The hinged print sheet of the folded print models, built in the "sheet frame":
 *  - The FLAT sheet lies in the XY plane, OUTSIDE face toward +Z, INSIDE face toward -Z, paper
 *    thickness from z = -t (inside) to z = 0 (outside). Panels are laid out along X, left to right
 *    as seen from the outside; fold lines are parallel to Y. X = 0 is the left trim edge of the
 *    outside artwork, Y = 0 the bottom trim edge.
 *  - Every panel is a separate hinged segment (its own Group). Folds rotate the child panel about
 *    an axis parallel to Y that sits just beyond the paper surface the panel folds toward, so a
 *    closed fold stacks the panels exactly (plus a tiny gap) and a bent strip ("bend") of the
 *    right radius fills the crease.
 *  - UVs are taken from ONE mapping of the flat sheet (X, Y) -> (u, v) per side, so every panel's
 *    UV range is exactly its slice of the artwork. Outside: u grows with X. Inside: the sheet is
 *    "turned over like a book page" (around the vertical axis), so u grows with -X and the inside
 *    image reads normally when seen from the inside (`horizontalUV`). Greeting cards and brochures
 *    with the fold at the TOP use a vertical spread instead (see singleFold.ts).
 */
import * as THREE from 'three';
import { clamp } from '../../../core/math.ts';
import { BLEED } from '../templates.ts';

/** Air gap between stacked layers of a closed fold (avoids z-fighting), mm. */
export const LAYER_GAP = 0.03;
/** Segments of a crease bend. */
const ARC_SEGS = 8;

const deg = THREE.MathUtils.degToRad;

type Uv = [number, number];
/** Maps a point of the FLAT sheet (X, Y in mm, see header) to texture UVs. */
export type UVFn = (X: number, Y: number) => Uv;

/** One column of a quad strip: segment a-b with its normal and UVs. */
interface StripCol {
  a: THREE.Vector3;
  b: THREE.Vector3;
  n: THREE.Vector3;
  uvA: Uv;
  uvB: Uv;
}

/** Accumulates quad strips into one indexed BufferGeometry (one per panel + material). */
class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];

  /**
   * Adds a strip of quads between consecutive columns. The triangle winding is chosen so the
   * front side faces along the columns' normal (checked on the first quad).
   */
  strip(cols: StripCol[]): void {
    if (cols.length < 2) {
      return;
    }
    const base = this.pos.length / 3;
    for (const c of cols) {
      this.pos.push(c.a.x, c.a.y, c.a.z, c.b.x, c.b.y, c.b.z);
      this.nor.push(c.n.x, c.n.y, c.n.z, c.n.x, c.n.y, c.n.z);
      this.uv.push(c.uvA[0], c.uvA[1], c.uvB[0], c.uvB[1]);
    }
    const m0 = cols[0].a.clone().add(cols[0].b);
    const m1 = cols[1].a.clone().add(cols[1].b);
    const along = m1.sub(m0);
    const across = cols[0].b.clone().sub(cols[0].a);
    const flip = along.cross(across).dot(cols[0].n) < 0;
    for (let i = 0; i < cols.length - 1; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (flip) {
        this.idx.push(a, b, c, c, b, d);
      } else {
        this.idx.push(a, c, b, c, d, b);
      }
    }
  }

  build(): THREE.BufferGeometry | null {
    if (this.idx.length === 0) {
      return null;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setIndex(this.idx);
    return geo;
  }
}

export interface FaceSpec {
  mat: THREE.Material;
  uv: UVFn;
}

/** 'in' = the panel folds toward the INSIDE face (valley seen from inside), 'out' = toward the outside. */
type FoldDir = 'in' | 'out';

export interface FoldSpec {
  dir: FoldDir;
  /** Opening (dihedral) angle in degrees: 0 = closed (panels stacked), 180 = flat. */
  open: number;
  /** Clearance between the hinge axis and the paper surface, mm (nesting depth of the layer). */
  gap: number;
}

interface SheetSpec {
  /** Panel widths along X, left to right as seen from the outside. */
  widths: number[];
  /** Sheet size along Y (along the fold lines). */
  height: number;
  thickness: number;
  /** Panel that is not rotated (its frame is the sheet frame). */
  base: number;
  /** folds[i] joins panel i and panel i + 1. */
  folds: FoldSpec[];
  outside: FaceSpec[];
  inside: FaceSpec[];
  edgeMat: THREE.Material;
}

export interface Sheet {
  root: THREE.Group;
  /** Panel frames; a panel's outside normal is +Z of its frame, its hinge to the base side at local x = 0. */
  frames: THREE.Group[];
}

/** The sheet while it is built: its spec, each panel's left edge in sheet X, frame and frame origin, and its mesh builders. */
interface SheetState {
  spec: SheetSpec;
  /** Sheet X of each panel's left edge. */
  x0: number[];
  frames: THREE.Group[];
  /** Sheet X of each frame's local x = 0. */
  origin: number[];
  outB: MeshBuilder[];
  inB: MeshBuilder[];
  edgeB: MeshBuilder[];
}

/** A fold's hinge in the parent's frame: its sheet X and local x, the axis's z and the rotation about it. */
interface Hinge {
  hingeX: number;
  hx: number;
  zc: number;
  rot: number;
}

/** The hinge between `parent` and `child`. */
function hingeOf(st: SheetState, parent: number, child: number): Hinge {
  const right = child > parent;
  const fold = st.spec.folds[Math.min(parent, child)];
  const hingeX = right ? st.x0[child] : st.x0[parent];
  const theta = deg(180 - clamp(fold.open, 0, 180));
  // Axis just outside the surface the panel folds onto (inside face at z = -t, outside at z = 0).
  const zc = fold.dir === 'in' ? -st.spec.thickness - fold.gap : fold.gap;
  // Rotation about +Y: x -> (cos, 0, -sin). Right chain: +theta folds toward -Z (inside).
  // Left chain (panel extends to -x): the sign is reversed.
  const towardInside = fold.dir === 'in';
  return { hingeX, hx: hingeX - st.origin[parent], zc, rot: right === towardInside ? theta : -theta };
}

/** A point at depth dz from the hinge axis (dz along the axis's local z before rotating), turned by phi, at height y. */
function aroundHinge(h: Hinge, dz: number, phi: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(h.hx + dz * Math.sin(phi), y, h.zc + dz * Math.cos(phi));
}

/**
 * One paper surface of a crease bend at depth dz from the axis, its normal's z sign nz. Its UVs
 * repeat the artwork at the fold line (u const), so the crease shows that color.
 */
function creaseSurface(
  h: Hinge,
  H: number,
  surface: { dz: number; nz: number; face: FaceSpec },
  builder: MeshBuilder,
): void {
  const { dz, nz, face } = surface;
  if (Math.abs(dz) < 1e-5) {
    return;
  }
  const uvA = face.uv(h.hingeX, 0);
  const uvB = face.uv(h.hingeX, H);
  const cols: StripCol[] = [];
  for (let k = 0; k <= ARC_SEGS; k++) {
    const phi = (h.rot * k) / ARC_SEGS;
    cols.push({
      a: aroundHinge(h, dz, phi, 0),
      b: aroundHinge(h, dz, phi, H),
      n: new THREE.Vector3(nz * Math.sin(phi), 0, nz * Math.cos(phi)),
      uvA,
      uvB,
    });
  }
  builder.strip(cols);
}

/**
 * The crease bend at hinge h, in the parent's frame and with the parent's face materials: both paper
 * surfaces swept around the axis (radius = distance to the axis), and the paper edge at the top and
 * bottom (annular sector between both surfaces).
 */
function addCrease(st: SheetState, parent: number, h: Hinge): void {
  const { spec } = st;
  const H = spec.height;
  const dzOut = -h.zc;
  const dzIn = -spec.thickness - h.zc;
  creaseSurface(h, H, { dz: dzOut, nz: 1, face: spec.outside[parent] }, st.outB[parent]);
  creaseSurface(h, H, { dz: dzIn, nz: -1, face: spec.inside[parent] }, st.inB[parent]);
  for (const [y, ny] of [
    [0, -1],
    [H, 1],
  ] as const) {
    const cols: StripCol[] = [];
    for (let k = 0; k <= ARC_SEGS; k++) {
      const phi = (h.rot * k) / ARC_SEGS;
      cols.push({
        a: aroundHinge(h, dzIn, phi, y),
        b: aroundHinge(h, dzOut, phi, y),
        n: new THREE.Vector3(0, ny, 0),
        uvA: [0, 0],
        uvB: [0, 0],
      });
    }
    st.edgeB[parent].strip(cols);
  }
}

/** Hangs panel `child` on panel `parent` at their shared fold, and adds the crease bend unless the fold is flat. */
function attach(st: SheetState, parent: number, child: number): void {
  const h = hingeOf(st, parent, child);
  const pivot = new THREE.Group();
  pivot.position.set(h.hx, 0, h.zc);
  pivot.rotation.y = h.rot;
  st.frames[parent].add(pivot);
  const frame = new THREE.Group();
  frame.position.set(0, 0, -h.zc);
  pivot.add(frame);
  st.frames[child] = frame;
  st.origin[child] = h.hingeX;
  if (Math.abs(h.rot) >= 1e-5) {
    addCrease(st, parent, h);
  }
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The cut edges of panel i between local x lx0 and lx1: top, bottom and the free outer edge of the first / last panel. */
function addCutEdges(st: SheetState, i: number, [lx0, lx1]: [number, number]): void {
  const { height: H, thickness: t } = st.spec;
  const edge = st.edgeB[i];
  for (const [y, ny] of [
    [0, -1],
    [H, 1],
  ] as const) {
    edge.strip([
      { a: V(lx0, y, -t), b: V(lx0, y, 0), n: V(0, ny, 0), uvA: [0, 0], uvB: [0, 0] },
      { a: V(lx1, y, -t), b: V(lx1, y, 0), n: V(0, ny, 0), uvA: [0, 0], uvB: [0, 0] },
    ]);
  }
  const freeEdge = (x: number, nx: number) =>
    edge.strip([
      { a: V(x, 0, -t), b: V(x, 0, 0), n: V(nx, 0, 0), uvA: [0, 0], uvB: [0, 0] },
      { a: V(x, H, -t), b: V(x, H, 0), n: V(nx, 0, 0), uvA: [0, 0], uvB: [0, 0] },
    ]);
  if (i === 0) {
    freeEdge(lx0, -1);
  }
  if (i === st.x0.length - 1) {
    freeEdge(lx1, 1);
  }
}

/** The flat faces and cut edges of panel i. */
function addPanelFaces(st: SheetState, i: number): void {
  const { widths, height: H, thickness: t } = st.spec;
  const lx0 = st.x0[i] - st.origin[i];
  const lx1 = lx0 + widths[i];
  const X0 = st.x0[i];
  const X1 = st.x0[i] + widths[i];
  const fo = st.spec.outside[i];
  const fi = st.spec.inside[i];
  // Outside face (z = 0, normal +Z): UVs straight from the flat-sheet mapping.
  st.outB[i].strip([
    { a: V(lx0, 0, 0), b: V(lx0, H, 0), n: V(0, 0, 1), uvA: fo.uv(X0, 0), uvB: fo.uv(X0, H) },
    { a: V(lx1, 0, 0), b: V(lx1, H, 0), n: V(0, 0, 1), uvA: fo.uv(X1, 0), uvB: fo.uv(X1, H) },
  ]);
  // Inside face (z = -t, normal -Z): the inside mapping already mirrors X, so seen from -Z it reads normally.
  st.inB[i].strip([
    { a: V(lx0, 0, -t), b: V(lx0, H, -t), n: V(0, 0, -1), uvA: fi.uv(X0, 0), uvB: fi.uv(X0, H) },
    { a: V(lx1, 0, -t), b: V(lx1, H, -t), n: V(0, 0, -1), uvA: fi.uv(X1, 0), uvB: fi.uv(X1, H) },
  ]);
  addCutEdges(st, i, [lx0, lx1]);
}

/** Adds panel i's outside, inside and edge meshes (those that have any triangles) to its frame. */
function addPanelMeshes(st: SheetState, i: number): void {
  const parts: [MeshBuilder, THREE.Material, string][] = [
    [st.outB[i], st.spec.outside[i].mat, 'outside'],
    [st.inB[i], st.spec.inside[i].mat, 'inside'],
    [st.edgeB[i], st.spec.edgeMat, 'edge'],
  ];
  for (const [b, mat, name] of parts) {
    const geo = b.build();
    if (!geo) {
      continue;
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `panel${i + 1}-${name}`;
    st.frames[i].add(mesh);
  }
}

/**
 * Builds the hinged sheet. Panels right of `base` hang at their left edge (local x 0..w), panels
 * left of it at their right edge (local x -w..0). Each crease bend is built in the parent's frame
 * around the hinge axis and uses the parent's face material.
 */
export function buildSheet(spec: SheetSpec): Sheet {
  const { widths, base } = spec;
  const n = widths.length;
  const x0: number[] = [];
  let acc = 0;
  for (const w of widths) {
    x0.push(acc);
    acc += w;
  }
  const root = new THREE.Group();
  root.name = 'sheet';
  const st: SheetState = {
    spec,
    x0,
    frames: new Array<THREE.Group>(n),
    origin: new Array<number>(n).fill(0),
    outB: widths.map(() => new MeshBuilder()),
    inB: widths.map(() => new MeshBuilder()),
    edgeB: widths.map(() => new MeshBuilder()),
  };
  st.frames[base] = new THREE.Group();
  st.origin[base] = x0[base];
  root.add(st.frames[base]);

  for (let i = base + 1; i < n; i++) {
    attach(st, i - 1, i);
  }
  for (let i = base - 1; i >= 0; i--) {
    attach(st, i + 1, i);
  }
  for (let i = 0; i < n; i++) {
    addPanelFaces(st, i);
    addPanelMeshes(st, i);
  }
  return { root, frames: st.frames };
}

/**
 * Horizontal spread mapping (panels side by side): outside u grows with X, inside u with -X
 * (turned over around the vertical axis); v grows with Y (v = 0 is the image bottom).
 */
export function horizontalUV(W: number, H: number): { out: UVFn; inn: UVFn } {
  const tw = W + 2 * BLEED;
  const th = H + 2 * BLEED;
  return {
    out: (X, Y) => [(BLEED + X) / tw, (BLEED + Y) / th],
    inn: (X, Y) => [(BLEED + W - X) / tw, (BLEED + Y) / th],
  };
}
