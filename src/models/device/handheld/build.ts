/**
 * Building a phone or a tablet from its spec: frame, front and back glass, the lit screen, cameras,
 * side buttons and, for the tablet, the stylus beside it.
 *
 * Coordinate frame (see CONVENTIONS in core/types/model.ts): millimeters. The device is built in a
 * PORTRAIT local frame – width along X, height along Y, thickness along Z, centered on the origin,
 * the SCREEN facing +Z. For landscape the whole device group is rotated +90° about Z
 * (counter-clockwise seen from the front: the portrait top goes to the LEFT). The screen UVs are
 * computed in that rotated (world-aligned) frame, so the image always reads upright for the chosen
 * orientation. Finally the composition is put on the ground (standing on its edge), front = +Z.
 *
 * Construction (all meshes fresh per build, geometries/materials reused within a build):
 *  - metal (or ceramic/plastic) FRAME: rounded-rectangle slab with rounded edges (custom profile
 *    sweep, see slabGeometry),
 *  - FRONT GLASS: very dark slab with a "2.5D" rounded top edge, sitting on the frame,
 *  - SCREEN: flat rounded rectangle just above the glass. Lit look: map + emissiveMap = the same
 *    texture, emissive white, dark base color, clearcoat for glass reflections,
 *  - phone: frosted BACK GLASS; tablet: the frame forms a metal unibody back,
 *  - generic side buttons, optional punch-hole / bezel front camera, generic rear camera module
 *    (rounded rectangle with 1–2 lenses + flash, `rearCamera.ts`), tablet: optional generic stylus
 *    lying in front.
 *
 * Designs are deliberately generic (no logos, no brand-specific camera layouts or notches).
 */
import * as THREE from 'three';
import type { ModelContext } from '../../../core/types/model.ts';
import { clamp } from '../../../core/math.ts';
import { castShadows, placeOnGround, planarUVs } from '../../geometry.ts';
import { bool, num, str } from '../../params.ts';
import { type Dims, orientedScreen, resolveDims } from './dims.ts';
import { rearCamera } from './rearCamera.ts';
import { type DeviceSpec, FINISHES, GLASS_INSET, SCREEN_LIFT } from './spec.ts';
import { buildStylus } from './stylus.ts';
import { buttonGeometry, edgeArc, type ProfilePt, roundedShape, slabGeometry } from './sweep.ts';

/**
 * UV sub-rectangle that makes the image COVER a target of the given aspect (center crop), so
 * images of a different aspect are never distorted.
 */
function coverRect(tex: THREE.Texture, targetAspect: number): [number, number, number, number] {
  const img = tex.image as { width?: number; height?: number } | null | undefined;
  const iw = img?.width ?? 0;
  const ih = img?.height ?? 0;
  if (!iw || !ih) {
    return [0, 0, 1, 1];
  }
  const ia = iw / ih;
  if (Math.abs(ia / targetAspect - 1) < 0.005) {
    return [0, 0, 1, 1];
  }
  if (ia > targetAspect) {
    const k = targetAspect / ia;
    return [0.5 - k / 2, 0, 0.5 + k / 2, 1];
  }
  const k = ia / targetAspect;
  return [0, 0.5 - k / 2, 1, 0.5 + k / 2];
}

/** The body's materials: the frame, the front glass and the back (frosted glass or metal unibody). */
interface BodyMaterials {
  frameMat: THREE.Material;
  glassMat: THREE.Material;
  backMat: THREE.Material;
}

function bodyMaterials(
  spec: DeviceSpec,
  finish: (typeof FINISHES)[string],
  colors: { frame: string; back: string },
): BodyMaterials {
  const frameMat = new THREE.MeshPhysicalMaterial({
    color: colors.frame,
    metalness: finish.metalness,
    roughness: finish.roughness,
    clearcoat: finish.metalness < 0.5 ? 0.6 : 0.15,
    clearcoatRoughness: 0.2,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#050506',
    metalness: 0,
    roughness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  });
  const backMat =
    spec.backGlassT > 0
      ? // Frosted back glass.
        new THREE.MeshPhysicalMaterial({
          color: colors.back,
          metalness: 0,
          roughness: 0.48,
          clearcoat: 0.7,
          clearcoatRoughness: 0.32,
        })
      : // Bead-blasted metal unibody back (same metal as the frame, a bit rougher).
        new THREE.MeshPhysicalMaterial({
          color: colors.back,
          metalness: finish.metalness,
          roughness: Math.min(0.6, finish.roughness + 0.14),
        });
  return { frameMat, glassMat, backMat };
}

/** The frame's extent in z (back zf0 to front zf1, under the front glass), its height and its front / back edge roundings. */
interface FrameLayout {
  zf0: number;
  zf1: number;
  frameT: number;
  eFront: number;
  eBack: number;
}

function frameLayout(spec: DeviceSpec, T: number): FrameLayout {
  const gB = spec.backGlassT;
  const zf0 = -T / 2 + gB;
  const zf1 = T / 2 - spec.glassT;
  const frameT = zf1 - zf0;
  const eFront = Math.min(0.45, frameT / 2 - 0.05);
  // Phones: small radius under the back glass; tablets: softly rounded metal back edge.
  const eBack = gB > 0 ? eFront : clamp(frameT * 0.4, 0.5, 2.2);
  return { zf0, zf1, frameT, eFront, eBack };
}

/** A mesh with a name. */
function named(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], name: string): THREE.Mesh {
  return Object.assign(new THREE.Mesh(geo, mat), { name });
}

/** The frame (body). With a metal back the frame's back cap IS the visible back, so it uses the back material. */
function frameMesh(spec: DeviceSpec, d: Dims, f: FrameLayout, mats: BodyMaterials): THREE.Mesh {
  const gB = spec.backGlassT;
  const frameProfile: ProfilePt[] = [...edgeArc(f.zf0, f.eBack, -1).reverse(), ...edgeArc(f.zf1, f.eFront, 1)];
  // Geometry groups: 0 = sides + front cap (frame material), 1 = back cap (back material).
  const frameGeo = slabGeometry({ w: d.W, h: d.H, r: d.r }, frameProfile, {
    start: gB === 0,
    end: true,
    startGroup: 1,
  });
  return named(frameGeo, gB === 0 ? [mats.frameMat, mats.backMat] : mats.frameMat, 'frame');
}

/**
 * The front glass, a vertical side from the frame up, then a quarter-round "2.5D" edge into the
 * flat top; and on a phone the back glass.
 */
function glassMeshes(spec: DeviceSpec, d: Dims, f: FrameLayout, mats: BodyMaterials): THREE.Mesh[] {
  const { T } = d;
  const eg = spec.glassEdge;
  const outline = { w: d.W - 2 * GLASS_INSET, h: d.H - 2 * GLASS_INSET, r: d.r - GLASS_INSET };
  const glassProfile: ProfilePt[] = [{ d: 0, z: f.zf1 - 0.05, a: 0 }, ...edgeArc(T / 2, eg, 1)];
  const out = [named(slabGeometry(outline, glassProfile, { start: false, end: true }), mats.glassMat, 'front-glass')];
  if (spec.backGlassT > 0) {
    const backProfile: ProfilePt[] = [{ d: 0, z: f.zf0 + 0.05, a: 0 }, ...edgeArc(-T / 2, eg, -1)];
    out.push(named(slabGeometry(outline, backProfile, { start: false, end: true }), mats.backMat, 'back-glass'));
  }
  return out;
}

/** The lit screen: a flat rounded rectangle just above the glass, its image upright in the chosen orientation. */
function litScreen(ctx: ModelContext, d: Dims): THREE.Mesh {
  const p = ctx.params;
  const tex = ctx.getTexture('screen');
  const [ow, oh] = orientedScreen(d);
  const screenGeo = new THREE.ShapeGeometry(roundedShape(d.sw, d.sh, d.sr), 24);
  // UV orientation: projected in the WORLD-aligned frame of the chosen orientation – u grows to
  // the right, v upwards as seen from the front (+Z), so the image is upright and not mirrored.
  // For landscape the geometry is temporarily rotated like the device group (+90° about Z),
  // projected, and rotated back (rotation does not touch the UV attribute).
  if (d.landscape) {
    screenGeo.rotateZ(Math.PI / 2);
  }
  planarUVs(screenGeo, { u: 'x', v: 'y' }, { u: [-ow / 2, ow / 2], v: [-oh / 2, oh / 2] }, coverRect(tex, ow / oh));
  if (d.landscape) {
    screenGeo.rotateZ(-Math.PI / 2);
  }
  screenGeo.translate(0, 0, d.T / 2 + SCREEN_LIFT);
  const matte = str(p, 'screenFinish', 'glossy') === 'matte';
  const screenMat = new THREE.MeshPhysicalMaterial({
    color: '#1e1e1e',
    map: tex,
    emissive: '#ffffff',
    emissiveMap: tex,
    emissiveIntensity: clamp(num(p, 'brightness', 90), 0, 150) / 100,
    metalness: 0,
    roughness: matte ? 0.55 : 0.16,
    clearcoat: matte ? 0.5 : 1,
    clearcoatRoughness: matte ? 0.4 : 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  return named(screenGeo, screenMat, 'screen');
}

/** The front camera, a punch hole in the screen or a dot in the bezel, and its lens; none when it is off. */
function frontCamera(d: Dims): THREE.Mesh[] {
  if (!d.cam) {
    return [];
  }
  const zc = d.T / 2 + (d.cam.inScreen ? SCREEN_LIFT : 0) + 0.04;
  const holeMat = new THREE.MeshPhysicalMaterial({
    color: '#020203',
    roughness: 0.15,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: '#18202e',
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const hole = new THREE.CircleGeometry(d.cam.r, 32).translate(d.cam.x, d.cam.y, zc);
  const lens = new THREE.CircleGeometry(d.cam.r * 0.42, 24).translate(d.cam.x, d.cam.y, zc + 0.02);
  return [named(hole, holeMat, 'front-camera'), named(lens, lensMat, 'front-camera-lens')];
}

/** The side buttons' width, protrusion, center in z and material. */
interface ButtonPlace {
  bw: number;
  prot: number;
  zMid: number;
  mat: THREE.Material;
}

/**
 * Buttons are centered on the VERTICAL part of the side wall (between the back and front edge
 * roundings), so they never sit over the strongly rounded metal back edge of the tablet.
 */
function buttonPlace(f: FrameLayout, mat: THREE.Material): ButtonPlace {
  const wall0 = f.zf0 + f.eBack;
  const wall1 = f.zf1 - f.eFront;
  const bw = clamp(Math.min(f.frameT * 0.42, wall1 - wall0 + 0.6), 1.2, 2.6);
  return { bw, prot: 0.55, zMid: (wall0 + wall1) / 2, mat };
}

/**
 * A button of length len on the right side (+X), centered at height y: rotateY(+90°) maps local +Z
 * (protrusion) -> +X, local x (bw) -> -Z.
 */
function rightButton(b: ButtonPlace, W: number, [len, y]: [number, number], name: string): THREE.Mesh {
  const g = buttonGeometry(len, b.bw, b.prot)
    .rotateY(Math.PI / 2)
    .translate(W / 2, y, b.zMid);
  return named(g, b.mat, name);
}

/**
 * A phone's volume rocker above the power key, both on the right side (clear of the ground in
 * landscape, where the right side becomes the top). The rocker's top end is kept on the straight
 * part of the side (below the corner arc), otherwise a large corner radius on a short body would
 * leave it floating beside the receding corner.
 */
function phoneButtons(d: Dims, b: ButtonPlace): THREE.Mesh[] {
  const { W, H, r } = d;
  const volLen = H * 0.16;
  const volTop = Math.min(H * 0.38, H / 2 - r - 2);
  const powLen = H * 0.085;
  const powTop = volTop - volLen - H * 0.0575;
  return [
    rightButton(b, W, [volLen, volTop - volLen / 2], 'volume-button'),
    rightButton(b, W, [powLen, powTop - powLen / 2], 'power-button'),
  ];
}

/** A tablet's volume key on the right side and its power key on the top edge near the right corner. */
function tabletButtons(d: Dims, b: ButtonPlace): THREE.Mesh[] {
  const { W, H, r } = d;
  const volume = rightButton(b, W, [H * 0.09, H / 2 - r - 6 - H * 0.045], 'volume-button');
  // Power key: rotateX(-90°) maps local +Z -> +Y.
  const len = H * 0.07;
  const g = buttonGeometry(len, b.bw, b.prot)
    .rotateZ(Math.PI / 2) // outline: len along X, bw along Y
    .rotateX(-Math.PI / 2)
    .translate(W / 2 - r - 6 - len / 2, H / 2, b.zMid);
  return [volume, named(g, b.mat, 'power-button')];
}

/** The generic side buttons, in the frame's material. */
function sideButtons(spec: DeviceSpec, d: Dims, f: FrameLayout, frameMat: THREE.Material): THREE.Mesh[] {
  const b = buttonPlace(f, frameMat);
  return spec.kind === 'phone' ? phoneButtons(d, b) : tabletButtons(d, b);
}

/** The stylus lying on the ground in front of the placed device, slightly turned for a natural look. */
function stylusInFront(device: THREE.Object3D, frameColor: string): THREE.Object3D {
  device.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(device, true);
  const dark = new THREE.Color(frameColor).getHSL({ h: 0, s: 0, l: 0 }).l < 0.3;
  const stylus = buildStylus({ dark });
  stylus.position.set(0, 0, box.max.z + 16);
  stylus.rotation.y = -0.1;
  return stylus;
}

export function buildDevice(ctx: ModelContext, spec: DeviceSpec): THREE.Object3D {
  const p = ctx.params;
  const d = resolveDims(spec, p);

  const finishId = str(p, 'frame', spec.defaultFrame);
  const finish = FINISHES[finishId] ?? FINISHES[spec.defaultFrame];
  const custom = finishId === 'custom' ? str(p, 'frameColor', '#7a7f88') : null;
  const frameColor = custom ?? finish.frame;
  const backColor = custom ?? finish.back;
  const mats = bodyMaterials(spec, finish, { frame: frameColor, back: backColor });
  const f = frameLayout(spec, d.T);

  const root = new THREE.Group();
  root.name = spec.kind === 'phone' ? 'Smartphone' : 'Tablet';
  const device = new THREE.Group();
  device.name = 'device';
  root.add(device);
  device.add(frameMesh(spec, d, f, mats), ...glassMeshes(spec, d, f, mats), litScreen(ctx, d), ...frontCamera(d));
  if (bool(p, 'buttons', { fallback: true })) {
    device.add(...sideButtons(spec, d, f, mats.frameMat));
  }
  if (bool(p, 'rearCamera', { fallback: true })) {
    device.add(...rearCamera(spec, d, { mat: mats.backMat, color: backColor }));
  }
  if (d.landscape) {
    device.rotation.z = Math.PI / 2;
  }
  placeOnGround(device);

  if (spec.kind === 'tablet' && bool(p, 'stylus', { fallback: false })) {
    root.add(stylusInFront(device, frameColor));
  }

  castShadows(root);
  placeOnGround(root);
  return root;
}
