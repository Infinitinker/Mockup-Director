/**
 * The meshes of a book's cover: each printed part (its outer face, the board edges at the top and
 * bottom and, at the fore-edges, the boards' rounded ends) and the inside of the cover.
 *
 * The printed artwork is mapped by arc length along the outer cross-section; the board edges and
 * fore-edge ends take the artwork's bleed, as the real cover sheet turns over the boards.
 */
import * as THREE from 'three';
import { clamp } from '../../core/math.ts';
import type { BookGeom, BookKind } from './cover.ts';
import { addRibbon, MeshBuilder, type PNode, Profile } from './profile.ts';
import { BLEED } from './templates.ts';

const { PI } = Math;
const ESEG = 4; // fore-edge rounding segments

/** The cover's cross-sections and how a point on them maps into the artwork. */
export interface CoverFrame {
  /** Outer and inner cross-sections, back fore-edge -> spine -> front fore-edge. */
  O: PNode[];
  I: PNode[];
  /** Index of the last node of O and I. */
  last: number;
  /** Arc length of the outer cross-section: the cover's developed width without bleed. */
  wrapLen: number;
  /** Cover height. */
  Hc: number;
  /** The rounded fore-edge ends of the front and back boards. */
  En: PNode[];
  Bn: PNode[];
  /** v of a height on the cover: y = 0 (bottom trim) -> bleed, y = Hc -> top trim. */
  V: (y: number) => number;
  /** How far the board edges reach into the bleed of the artwork. */
  k: number;
  /** Artwork position (mm from the back trim) of the end-piece nodes, squeezed into the bleed. */
  sE: (j: number) => number;
  sB: (j: number) => number;
  /** 0 on the outer cover surface -> 1 at the board's inner face (for the cap v). */
  depthOf: (z: number) => number;
}

/** Which fore-edge ends a printed part carries, and the name of its mesh. */
export interface PartEnds {
  name: string;
  backForeEdge?: boolean;
  frontForeEdge?: boolean;
}

/** The top or bottom board edge: its height, its normal's y and the v at a depth into the board. */
interface EdgeSide {
  y: number;
  ny: number;
  vAt: (depth: number) => number;
}

/**
 * The fore-edge end pieces (rounded board edges). Front: from the outer face round the fore-edge
 * down to the board's inner face. Back: from the board's inner face up the fore-edge round to the
 * outer face.
 */
function foreEdgeEnds(g: BookGeom, O: PNode[]): { En: PNode[]; Bn: PNode[] } {
  const last = O.length - 1;
  const E = new Profile().start(O[last].x, O[last].z, 0, 1);
  E.arc({ cx: g.xF - g.re, cz: g.Tz - g.re, r: g.re }, { from: PI / 2, to: 0, segments: ESEG });
  E.lineTo(g.xF, g.Tz - g.tb);
  const B = new Profile().start(g.xF, -g.Tz + g.tb, 1, 0);
  B.lineTo(g.xF, -g.Tz + g.re);
  B.arc({ cx: g.xF - g.re, cz: -g.Tz + g.re, r: g.re }, { from: 0, to: -PI / 2, segments: ESEG });
  return { En: E.nodes, Bn: B.nodes };
}

/** The frame of a cover with outer cross-section O and inner cross-section I. */
export function coverFrame(g: BookGeom, O: PNode[], I: PNode[]): CoverFrame {
  const last = O.length - 1;
  const wrapLen = O[last].s;
  const b = BLEED;
  const { Hc } = g;
  const hTot = Hc + 2 * b;
  const k = Math.min(g.tb, 0.9 * b);
  const { En, Bn } = foreEdgeEnds(g, O);
  const lenE = En[En.length - 1].s;
  const lenB = Bn[Bn.length - 1].s;
  return {
    O,
    I,
    last,
    wrapLen,
    Hc,
    En,
    Bn,
    V: (y) => (b + y) / hTot,
    k,
    sE: (j) => wrapLen + En[j].s * Math.min(1, k / Math.max(lenE, 1e-6)),
    sB: (j) => -(lenB - Bn[j].s) * Math.min(1, k / Math.max(lenB, 1e-6)),
    depthOf: (z) => clamp((g.Tz - Math.abs(z)) / g.tb, 0, 1),
  };
}

/** A fan closing the board corner at a fore-edge, around the inner corner `center`. */
function boardCornerFan(
  mb: MeshBuilder,
  f: CoverFrame,
  U: (s: number) => number,
  side: EdgeSide,
  end: { nodes: PNode[]; sOf: (j: number) => number; center: PNode },
): void {
  const { y, ny, vAt } = side;
  const { center } = end;
  const c = mb.vert(center.x, y, center.z, 0, ny, 0, U(center.s), vAt(1));
  let prev = -1;
  end.nodes.forEach((n, j) => {
    const vtx = mb.vert(n.x, y, n.z, 0, ny, 0, U(end.sOf(j)), vAt(f.depthOf(n.z)));
    if (prev >= 0) {
      mb.tri(c, prev, vtx);
    }
    prev = vtx;
  });
}

/** The board edge at the top or bottom of the part over O[i0..i1], with its corner fans. */
function addBoardEdge(
  mb: MeshBuilder,
  f: CoverFrame,
  part: { i0: number; i1: number; U: (s: number) => number; ends: PartEnds },
  top: boolean,
): void {
  const { O, I, Hc, V, k } = f;
  const { i0, i1, U, ends } = part;
  const side: EdgeSide = {
    y: top ? Hc : 0,
    ny: top ? 1 : -1,
    vAt: (depth) => V(top ? Hc + k * depth : -k * depth),
  };
  let prevO = -1;
  let prevI = -1;
  for (let i = i0; i <= i1; i++) {
    const u = U(O[i].s);
    const o = mb.vert(O[i].x, side.y, O[i].z, 0, side.ny, 0, u, side.vAt(0));
    const n = mb.vert(I[i].x, side.y, I[i].z, 0, side.ny, 0, u, side.vAt(1));
    if (prevO >= 0) {
      mb.quad(prevO, o, n, prevI);
    }
    prevO = o;
    prevI = n;
  }
  if (ends.frontForeEdge) {
    boardCornerFan(mb, f, U, side, { nodes: f.En, sOf: f.sE, center: { ...I[f.last], s: f.wrapLen } });
  }
  if (ends.backForeEdge) {
    boardCornerFan(mb, f, U, side, { nodes: f.Bn, sOf: f.sB, center: { ...I[0], s: 0 } });
  }
}

/**
 * One printed part of the cover: outer ribbon over O[i0..i1], the matching board edges (top /
 * bottom caps) and, optionally, the end pieces at the back and front fore-edges. U maps an artwork
 * position (mm from the back fore-edge trim along the outer surface, may run into the bleed) to the
 * texture u.
 */
export function coverPart(
  f: CoverFrame,
  [i0, i1]: [number, number],
  mat: THREE.Material,
  U: (s: number) => number,
  ends: PartEnds,
): THREE.Mesh {
  const { O, Hc, V } = f;
  const mb = new MeshBuilder();
  const slice = O.slice(i0, i1 + 1);
  // Outer face. UV: u runs along the developed cover (arc length), v up the height. The path
  // runs back fore-edge -> spine -> front fore-edge, i.e. left -> right as seen from outside on
  // every face (back seen from behind, spine from the left, front from the front), and y = 0 is
  // the image bottom, so no face is mirrored or upside-down.
  addRibbon(mb, slice, { y0: 0, y1: Hc }, { u: (i) => U(slice[i].s), v: V });

  // Board edges at the top (+Y) and bottom (-Y).
  for (const top of [true, false]) {
    addBoardEdge(mb, f, { i0, i1, U, ends }, top);
  }

  // Fore-edge faces of the boards (artwork continues into the side bleed).
  if (ends.frontForeEdge) {
    addRibbon(mb, f.En, { y0: 0, y1: Hc }, { u: (j) => U(f.sE(j)), v: V });
  }
  if (ends.backForeEdge) {
    addRibbon(mb, f.Bn, { y0: 0, y1: Hc }, { u: (j) => U(f.sB(j)), v: V });
  }

  const mesh = new THREE.Mesh(mb.geometry(), mat);
  mesh.name = ends.name;
  return mesh;
}

/** The inside of the cover: endpapers on a hardcover, the reverse of the cover card on a paperback. */
export function coverInside(f: CoverFrame, kind: BookKind): THREE.Mesh {
  const { En, Bn } = f;
  const mb = new MeshBuilder();
  const nodes: PNode[] = [{ ...Bn[0], nx: 0, nz: -1 }, ...f.I, { ...En[En.length - 1], nx: 0, nz: 1 }];
  addRibbon(mb, nodes, { y0: 0, y1: f.Hc }, { u: () => 0, v: () => 0, inward: true });
  const endpaper = new THREE.MeshStandardMaterial({
    color: kind === 'hard' ? '#efeadf' : '#f4f3ef',
    roughness: 0.85,
    metalness: 0,
  });
  const mesh = new THREE.Mesh(mb.geometry(), endpaper);
  mesh.name = 'cover-inside';
  return mesh;
}
