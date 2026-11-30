/**
 * Camera orientation + exact "fit the composition" math.
 *
 * The camera orbits the model's bounding-box center (the pivot). Its ORIENTATION comes only from
 * yaw / pitch / roll; its POSITION is then solved so that a given point cloud (model vertices,
 * the visible part of the reflection and the visible part of the ground shadow) fits the view
 * exactly, centered, with a configurable slack. Zoom and pan are applied afterwards on the
 * projection (lens zoom + view offset), so they never change the perspective.
 */
import * as THREE from 'three';
import type { CameraSettings } from '../core/types/scene.ts';

const DEG = Math.PI / 180;
let scratch = new Float64Array(0);

/** Orthonormal camera basis for the given angles (camera looks along -back). */
interface CameraBasis {
  right: THREE.Vector3;
  up: THREE.Vector3;
  /** Unit vector from the pivot toward the camera. */
  back: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/**
 * yaw: 0 = camera on +Z, + = toward +X (model's right side visible).
 * pitch: + = camera above, looking down.
 * roll: rotation of the camera around its viewing axis; positive roll turns the camera
 *       counter-clockwise, so the model appears rotated CLOCKWISE on screen.
 */
export function cameraBasis(cam: Pick<CameraSettings, 'yaw' | 'pitch' | 'roll'>): CameraBasis {
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(-cam.pitch * DEG, cam.yaw * DEG, cam.roll * DEG, 'YXZ'),
  );
  return {
    right: new THREE.Vector3(1, 0, 0).applyQuaternion(q),
    up: new THREE.Vector3(0, 1, 0).applyQuaternion(q),
    back: new THREE.Vector3(0, 0, 1).applyQuaternion(q),
    quaternion: q,
  };
}

export interface FitResult {
  /** Camera world position. */
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  near: number;
  far: number;
  /** Orthographic only: half height of the frustum (before zoom). */
  orthoHalfHeight: number;
}

/** The smallest and largest camera-frame coordinates of a point cloud. */
interface FrameBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/** Bounds that every point widens: a point cloud before its first point. */
function openBounds(): FrameBounds {
  return {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    minZ: Number.POSITIVE_INFINITY,
    maxZ: Number.NEGATIVE_INFINITY,
  };
}

/** The 100 mm cube framed when there are no points at all. */
const EMPTY_BOUNDS: FrameBounds = { minX: -50, maxX: 50, minY: -50, maxY: 50, minZ: -50, maxZ: 50 };

/** Widens `b` to hold the camera-frame point (x, y, z). */
function includePoint(b: FrameBounds, x: number, y: number, z: number): void {
  if (x < b.minX) {
    b.minX = x;
  }
  if (x > b.maxX) {
    b.maxX = x;
  }
  if (y < b.minY) {
    b.minY = y;
  }
  if (y > b.maxY) {
    b.maxY = y;
  }
  if (z < b.minZ) {
    b.minZ = z;
  }
  if (z > b.maxZ) {
    b.maxZ = z;
  }
}

/** The largest side of the bounds, never zero. */
function boundsExtent(b: FrameBounds): number {
  return Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ, 1e-3);
}

/** The world position of a camera offset by (ox, oy) from the pivot and `d` back from it. */
function cameraPosition(pivot: THREE.Vector3, basis: CameraBasis, ox: number, oy: number, d: number): THREE.Vector3 {
  return pivot.clone().addScaledVector(basis.right, ox).addScaledVector(basis.up, oy).addScaledVector(basis.back, d);
}

/** The frame a fit is solved in: the pivot, the camera basis, and the orientation the result carries. */
interface FitFrame {
  pivot: THREE.Vector3;
  basis: CameraBasis;
  quaternion: THREE.Quaternion;
}

/** An orthographic camera centered on the bounds, its frustum just holding them times `slack`. */
function fitOrthographic(
  b: FrameBounds,
  { pivot, basis, quaternion }: FitFrame,
  aspect: number,
  slack: number,
): FitResult {
  const extent = boundsExtent(b);
  const halfW = (b.maxX - b.minX) / 2;
  const halfH = (b.maxY - b.minY) / 2;
  const d = b.maxZ + extent + 10;
  return {
    position: cameraPosition(pivot, basis, (b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, d),
    quaternion,
    near: Math.max(0.01, d - b.maxZ - extent * 0.5),
    far: d - b.minZ + extent * 0.5,
    orthoHalfHeight: Math.max(halfH, halfW / Math.max(aspect, 1e-6), extent * 1e-3) * slack,
  };
}

/** Where a perspective camera sits and how deep the points lie in front of it. */
interface PerspectivePlacement {
  ox: number;
  oy: number;
  d: number;
  minDepth: number;
  maxDepth: number;
}

/** The perspective camera for a placement, with clipping planes around the points' depths. */
function perspectiveResult(p: PerspectivePlacement, { pivot, basis, quaternion }: FitFrame, extent: number): FitResult {
  return {
    position: cameraPosition(pivot, basis, p.ox, p.oy, p.d),
    quaternion,
    // Generous margins: the shadow plane is a bit larger than the fitted points.
    near: Math.max(p.maxDepth * 1e-4, p.minDepth * 0.25),
    far: p.maxDepth * 1.6 + extent,
    orthoHalfHeight: 0,
  };
}

/** Points in the camera frame: coordinates along right (qx), up (qy) and back (qz) from the pivot. */
interface FramePoints {
  n: number;
  qx: Float64Array;
  qy: Float64Array;
  qz: Float64Array;
  bounds: FrameBounds;
}

/**
 * Projects world-space points into the camera frame once (the scratch buffers are reused between
 * calls: this runs every frame while the user orbits).
 */
function toCameraFrame(points: Float32Array | number[], pivot: THREE.Vector3, basis: CameraBasis): FramePoints {
  const { right, up, back } = basis;
  const n = Math.floor(points.length / 3);
  if (scratch.length < n * 3) {
    scratch = new Float64Array(Math.max(n * 3, scratch.length * 2));
  }
  const qx = scratch.subarray(0, n);
  const qy = scratch.subarray(n, n * 2);
  const qz = scratch.subarray(n * 2, n * 3);
  const bounds = openBounds();
  for (let i = 0; i < n; i++) {
    const px = points[i * 3] - pivot.x;
    const py = points[i * 3 + 1] - pivot.y;
    const pz = points[i * 3 + 2] - pivot.z;
    qx[i] = px * right.x + py * right.y + pz * right.z;
    qy[i] = px * up.x + py * up.y + pz * up.z;
    qz[i] = px * back.x + py * back.y + pz * back.z;
    includePoint(bounds, qx[i], qy[i], qz[i]);
  }
  return { n, qx, qy, qz, bounds: n === 0 ? { ...EMPTY_BOUNDS } : bounds };
}

/** The smallest camera distance at which every point fits the half-angle tangents tx and ty. */
function fitDistance(q: FramePoints, tx: number, ty: number, extent: number): number {
  let ax = Number.NEGATIVE_INFINITY;
  let bx = Number.NEGATIVE_INFINITY;
  let ay = Number.NEGATIVE_INFINITY;
  let by = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < q.n; i++) {
    ax = Math.max(ax, q.qz[i] + q.qx[i] / tx);
    bx = Math.max(bx, q.qz[i] - q.qx[i] / tx);
    ay = Math.max(ay, q.qz[i] + q.qy[i] / ty);
    by = Math.max(by, q.qz[i] - q.qy[i] / ty);
  }
  if (q.n === 0) {
    ax = 100;
    bx = 100;
    ay = 100;
    by = 100;
  }
  // The camera must also stay clearly in front of every point.
  return Math.max((ax + bx) / 2, (ay + by) / 2, q.bounds.maxZ + extent * 0.05);
}

/** The lateral offset at distance `d`: the centers of the feasible intervals. */
function fitOffset(q: FramePoints, d: number, tx: number, ty: number): { ox: number; oy: number } {
  let loX = Number.NEGATIVE_INFINITY;
  let hiX = Number.POSITIVE_INFINITY;
  let loY = Number.NEGATIVE_INFINITY;
  let hiY = Number.POSITIVE_INFINITY;
  for (let i = 0; i < q.n; i++) {
    const depth = d - q.qz[i];
    loX = Math.max(loX, q.qx[i] - tx * depth);
    hiX = Math.min(hiX, q.qx[i] + tx * depth);
    loY = Math.max(loY, q.qy[i] - ty * depth);
    hiY = Math.min(hiY, q.qy[i] + ty * depth);
  }
  return { ox: q.n ? (loX + hiX) / 2 : 0, oy: q.n ? (loY + hiY) / 2 : 0 };
}

/** How near and how far the points lie in front of a camera at distance `d`. */
function depthRange(q: FramePoints, d: number): { minDepth: number; maxDepth: number } {
  if (q.n === 0) {
    return { minDepth: d * 0.5, maxDepth: d * 1.5 };
  }
  let minDepth = Number.POSITIVE_INFINITY;
  let maxDepth = 0;
  for (let i = 0; i < q.n; i++) {
    const depth = d - q.qz[i];
    if (depth < minDepth) {
      minDepth = depth;
    }
    if (depth > maxDepth) {
      maxDepth = depth;
    }
  }
  return { minDepth, maxDepth };
}

/** The half-angle tangents of a perspective camera's view, narrowed by `slack`. */
function viewTangents(fovDeg: number, aspect: number, slack: number): { tx: number; ty: number } {
  const fov = THREE.MathUtils.clamp(fovDeg, 1, 120) * DEG;
  const ty = Math.tan(fov / 2) / slack;
  return { tx: ty * aspect, ty };
}

/**
 * Solve the camera position for an exact fit of `points` (flat xyz array, world space).
 *
 * Perspective: in the camera frame (q = coordinates relative to the pivot along right/up/back) the
 * camera sits at (ox, oy, d). A point fits horizontally iff |q.x - ox| <= tx * (d - q.z) with
 * tx = tan(hfov/2). The smallest d for which a common ox exists is separable:
 *     d >= ( max_i(q.z + q.x/tx) + max_j(q.z - q.x/tx) ) / 2
 * (same for y with ty). ox / oy are then the center of the feasible interval, which gives equal
 * angular margins on both sides. O(n), exact for the given points.
 *
 * `slack` > 1 leaves free space around the composition (1.0 = touching the frame edges).
 */
export function fitCamera(
  points: Float32Array | number[],
  pivot: THREE.Vector3,
  cam: Pick<CameraSettings, 'yaw' | 'pitch' | 'roll' | 'fov' | 'projection'>,
  aspect: number,
  slack: number,
): FitResult {
  const basis = cameraBasis(cam);
  const q = toCameraFrame(points, pivot, basis);
  const s = Math.max(1, slack);
  if (cam.projection === 'orthographic') {
    return fitOrthographic(q.bounds, { pivot, basis, quaternion: basis.quaternion }, aspect, s);
  }
  const extent = boundsExtent(q.bounds);
  const { tx, ty } = viewTangents(cam.fov, aspect, s);
  let d = fitDistance(q, tx, ty, extent);
  const { ox, oy } = fitOffset(q, d, tx, ty);
  if (!Number.isFinite(d)) {
    d = extent * 3;
  }
  return perspectiveResult({ ox, oy, d, ...depthRange(q, d) }, { pivot, basis, quaternion: basis.quaternion }, extent);
}

/**
 * Streaming version of fitCamera() for ONE camera framing that fits the UNION of many point clouds
 * (animations). Every cloud may be rotated around the vertical axis through the pivot
 * before it is measured – rotating the points by +a in front of a fixed camera is exactly the same
 * as orbiting the camera by -a, so one fit in the base camera's frame is valid for every frame.
 *
 * All the quantities fitCamera() needs are maxima / minima of LINEAR functions of the camera-frame
 * coordinates, so they can be accumulated point by point without storing the union:
 *   d     >= ( max(q.z + q.x/tx) + max(q.z - q.x/tx) ) / 2           (same for y)
 *   loX    = max(q.x + tx*q.z) - tx*d,  hiX = min(q.x - tx*q.z) + tx*d   (same for y)
 * The result is identical to fitCamera() on the concatenated (rotated) points.
 */
export class UnionFit {
  private readonly basis: CameraBasis;
  private readonly tx: number;
  private readonly ty: number;
  private readonly ortho: boolean;
  private readonly slack: number;
  private readonly aspect: number;
  private n = 0;
  private readonly bounds = openBounds();
  private ax = Number.NEGATIVE_INFINITY;
  private bx = Number.NEGATIVE_INFINITY;
  private ay = Number.NEGATIVE_INFINITY;
  private by = Number.NEGATIVE_INFINITY;
  private lx = Number.NEGATIVE_INFINITY;
  private hx = Number.POSITIVE_INFINITY;
  private ly = Number.NEGATIVE_INFINITY;
  private hy = Number.POSITIVE_INFINITY;

  private readonly pivot: THREE.Vector3;

  constructor(
    pivot: THREE.Vector3,
    cam: Pick<CameraSettings, 'yaw' | 'pitch' | 'roll' | 'fov' | 'projection'>,
    aspect: number,
    slack: number,
  ) {
    this.pivot = pivot;
    this.basis = cameraBasis(cam);
    this.ortho = cam.projection === 'orthographic';
    this.slack = Math.max(1, slack);
    this.aspect = Math.max(aspect, 1e-6);
    const { tx, ty } = viewTangents(cam.fov, this.aspect, this.slack);
    this.tx = tx;
    this.ty = ty;
  }

  /**
   * Add world-space points (flat xyz), rotated by `angleDeg` around the vertical axis through the
   * pivot (+ = counter-clockwise seen from above, the same sense as THREE's rotation about +Y).
   */
  add(points: Float32Array | number[], angleDeg = 0, count = Math.floor(points.length / 3)): void {
    const { right, up, back } = this.basis;
    const { pivot } = this;
    const c = Math.cos(angleDeg * DEG);
    const s = Math.sin(angleDeg * DEG);
    for (let i = 0; i < count; i++) {
      const px0 = points[i * 3] - pivot.x;
      const py = points[i * 3 + 1] - pivot.y;
      const pz0 = points[i * 3 + 2] - pivot.z;
      // Ry(angle): x' = x cos + z sin, z' = -x sin + z cos
      const px = px0 * c + pz0 * s;
      const pz = -px0 * s + pz0 * c;
      const x = px * right.x + py * right.y + pz * right.z;
      const y = px * up.x + py * up.y + pz * up.z;
      const z = px * back.x + py * back.y + pz * back.z;
      includePoint(this.bounds, x, y, z);
      this.includeDistance(x, y, z);
      this.includeOffset(x, y, z);
    }
    this.n += Math.max(0, count);
  }

  /** Widens the maxima that give the camera distance. */
  private includeDistance(x: number, y: number, z: number): void {
    const zx = x / this.tx;
    const zy = y / this.ty;
    if (z + zx > this.ax) {
      this.ax = z + zx;
    }
    if (z - zx > this.bx) {
      this.bx = z - zx;
    }
    if (z + zy > this.ay) {
      this.ay = z + zy;
    }
    if (z - zy > this.by) {
      this.by = z - zy;
    }
  }

  /** Narrows the feasible lateral offsets, without their distance terms. */
  private includeOffset(x: number, y: number, z: number): void {
    const xz = this.tx * z;
    const yz = this.ty * z;
    if (x + xz > this.lx) {
      this.lx = x + xz;
    }
    if (x - xz < this.hx) {
      this.hx = x - xz;
    }
    if (y + yz > this.ly) {
      this.ly = y + yz;
    }
    if (y - yz < this.hy) {
      this.hy = y - yz;
    }
  }

  /** The camera framing for the BASE camera (rotate it by the frame's camera yaw offset to use it). */
  result(): FitResult {
    const { pivot, n, basis } = this;
    const bounds = n === 0 ? EMPTY_BOUNDS : this.bounds;
    if (this.ortho) {
      return fitOrthographic(bounds, { pivot, basis, quaternion: basis.quaternion.clone() }, this.aspect, this.slack);
    }
    const extent = boundsExtent(bounds);
    let d = n ? Math.max((this.ax + this.bx) / 2, (this.ay + this.by) / 2, bounds.maxZ + extent * 0.05) : 100;
    if (!Number.isFinite(d)) {
      d = extent * 3;
    }
    // Center of the feasible interval [lx - tx*d, hx + tx*d] – the d terms cancel.
    const placement: PerspectivePlacement = {
      ox: n ? (this.lx + this.hx) / 2 : 0,
      oy: n ? (this.ly + this.hy) / 2 : 0,
      d,
      minDepth: n ? d - bounds.maxZ : d * 0.5,
      maxDepth: n ? d - bounds.minZ : d * 1.5,
    };
    return perspectiveResult(placement, { pivot, basis, quaternion: basis.quaternion.clone() }, extent);
  }
}
