/**
 * The generic rear camera of a phone or a tablet: a rounded module at the portrait top on the back,
 * its lenses, the flash and a microphone hole, in the device's portrait local frame (see build.ts).
 */
import * as THREE from 'three';
import { clamp } from '../../../core/math.ts';
import type { Dims } from './dims.ts';
import type { DeviceSpec } from './spec.ts';
import { edgeArc, type ProfilePt, slabGeometry } from './sweep.ts';

/** Where the module sits: its center, the scale of its spec, the back surface, how far the module stands proud of it and its outer face. */
interface ModulePlace {
  mx: number;
  my: number;
  s: number;
  zBack: number;
  bump: number;
  zEnd: number;
}

function modulePlace(spec: DeviceSpec, d: Dims): ModulePlace {
  const rs = spec.rear;
  const s = clamp(d.W / spec.width.def, 0.75, 1.25);
  // Module at the portrait top on the local +X side = top-LEFT when looking at the back.
  const zBack = -d.T / 2;
  const bump = Math.min(rs.bump, d.T * 0.2);
  return {
    mx: d.W / 2 - rs.margin * s - (rs.w * s) / 2,
    my: d.H / 2 - rs.margin * s - (rs.h * s) / 2,
    s,
    zBack,
    bump,
    zEnd: zBack - bump,
  };
}

/** The module's raised body: glossy glass on a glass back, else the back's own material. */
function cameraModule(spec: DeviceSpec, m: ModulePlace, back: { mat: THREE.Material; color: string }): THREE.Mesh {
  const rs = spec.rear;
  const em = Math.min(0.5, m.bump * 0.6);
  const modProfile: ProfilePt[] = [{ d: 0, z: m.zBack + 0.25, a: 0 }, ...edgeArc(m.zEnd, em, -1)];
  const modMat =
    spec.backGlassT > 0
      ? new THREE.MeshPhysicalMaterial({
          color: back.color,
          metalness: 0,
          roughness: 0.2,
          clearcoat: 1,
          clearcoatRoughness: 0.05,
        })
      : back.mat;
  const geo = slabGeometry({ w: rs.w * m.s, h: rs.h * m.s, r: rs.r * m.s }, modProfile, {
    start: false,
    end: true,
  }).translate(m.mx, m.my, 0);
  return Object.assign(new THREE.Mesh(geo, modMat), { name: 'camera-module' });
}

/** A ring, a glass and a pupil for each lens of the module. */
function lenses(spec: DeviceSpec, m: ModulePlace): THREE.Mesh[] {
  const rs = spec.rear;
  const ringMat = new THREE.MeshPhysicalMaterial({ color: '#1b1b1e', metalness: 0.85, roughness: 0.3 });
  const lensGlass = new THREE.MeshPhysicalMaterial({
    color: '#07080b',
    roughness: 0.08,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
  });
  const pupilMat = new THREE.MeshPhysicalMaterial({
    color: '#1d2638',
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
  });
  const lr = rs.lensR * m.s;
  const ringH = 0.5;
  // Lens geometries are shared between the lenses of this build. Circles face -Z (rotateY π;
  // they are rotationally symmetric, so the mirroring is irrelevant).
  const ringGeo = new THREE.CylinderGeometry(lr, lr, ringH, 48).rotateX(Math.PI / 2);
  const glassGeo = new THREE.CircleGeometry(lr * 0.8, 40).rotateY(Math.PI);
  const pupilGeo = new THREE.CircleGeometry(lr * 0.36, 32).rotateY(Math.PI);
  const zRing = m.zEnd - ringH / 2 + 0.1;
  const zFace = m.zEnd - ringH + 0.1;
  return rs.lenses.flatMap(([lx, ly]) => {
    const x = m.mx + lx * m.s;
    const y = m.my + ly * m.s;
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(x, y, zRing);
    ring.name = 'lens-ring';
    const glass = new THREE.Mesh(glassGeo, lensGlass);
    glass.position.set(x, y, zFace - 0.03);
    glass.name = 'lens';
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(x, y, zFace - 0.06);
    pupil.name = 'lens-pupil';
    return [ring, glass, pupil];
  });
}

/** The flash, inside the module when its x offset is 0, otherwise on the back beside it, and a microphone hole next to it. */
function flashAndMicrophone(spec: DeviceSpec, m: ModulePlace): THREE.Mesh[] {
  const rs = spec.rear;
  const fx = m.mx + rs.flash[0] * m.s;
  const fy = m.my + rs.flash[1] * m.s;
  const onModule = rs.flash[0] === 0;
  const fz = (onModule ? m.zEnd : m.zBack) - 0.04;
  // Decals 0.04 mm off the surface: polygonOffset keeps them free of z-fighting from afar.
  const decal = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const flashMat = new THREE.MeshPhysicalMaterial({
    color: '#f2ecdc',
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    ...decal,
  });
  const flashGeo = new THREE.CircleGeometry(rs.flashR * m.s, 28).rotateY(Math.PI).translate(fx, fy, fz);
  // Tiny microphone hole next to the flash (offset scaled with the module so it stays on its
  // flat face on small tablets).
  const micMat = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.8, ...decal });
  const micGeo = new THREE.CircleGeometry(0.45, 16).rotateY(Math.PI).translate(fx, fy - (rs.flashR + 2.2) * m.s, fz);
  return [
    Object.assign(new THREE.Mesh(flashGeo, flashMat), { name: 'flash' }),
    Object.assign(new THREE.Mesh(micGeo, micMat), { name: 'microphone' }),
  ];
}

/** The rear camera's meshes; `back` is the device's back material and color. */
export function rearCamera(spec: DeviceSpec, d: Dims, back: { mat: THREE.Material; color: string }): THREE.Mesh[] {
  const m = modulePlace(spec, d);
  return [cameraModule(spec, m, back), ...lenses(spec, m), ...flashAndMicrophone(spec, m)];
}
