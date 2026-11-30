/**
 * Builds a folded print item from its configuration: the paper parameters, the faces (the
 * outside's placeholder while it is empty, plain paper on an empty 'inside'),
 * the hinged sheet in its pose, and the item on the floor (y = 0, centered on x/z, the front cover
 * facing +Z, turned slightly toward the camera for open poses).
 */
import * as THREE from 'three';
import type { ModelContext, ParamDef, ParamValues } from '../../../core/types/model.ts';
import { clamp } from '../../../core/math.ts';
import { castShadows, placeOnGround } from '../../geometry.ts';
import { num, str } from '../../params.ts';
import { G_MAT } from '../common.ts';
import { type Finish, type FinishDef, finishOf, PAPER_FINISH, printedMat, solidMat } from '../finishes.ts';
import { buildSheet, type FaceSpec, type FoldSpec, type UVFn } from './hingedSheet.ts';
import { orientSheet, type PoseSpec } from './pose.ts';

/** Cut edge of the paper – slightly darker than the face ; its own values, not those of the flat models' edgeMat. */
function edgeMat(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(0.9),
    roughness: 0.92,
    metalness: 0,
  });
}

interface FoldedConfig {
  widths: number[];
  height: number;
  base: number;
  folds: FoldSpec[];
  pose: PoseSpec;
  outUV: UVFn;
  inUV: UVFn;
  thickness: number;
  finish: FinishDef;
  paperColor: string;
}

/**
 * Builds a folded print item: the outside printed with its artwork or its placeholder, plain paper
 * on an empty 'inside'. Result is on the ground, casting shadows.
 */
export function buildFolded(ctx: ModelContext, cfg: FoldedConfig, name: string): THREE.Object3D {
  const f = cfg.finish;
  const solid = solidMat(cfg.paperColor, f);
  const n = cfg.widths.length;

  // An empty 'outside' shows its placeholder, which names each panel where it lies.
  const outMat = printedMat(ctx.getTexture('outside'), f);
  const outside: FaceSpec[] = cfg.widths.map(() => ({ mat: outMat, uv: cfg.outUV }));
  const inside: FaceSpec[] = [];
  const inMat = ctx.hasArtwork('inside') ? printedMat(ctx.getTexture('inside'), f) : solid;
  for (let i = 0; i < n; i++) {
    inside.push({ mat: inMat, uv: cfg.inUV });
  }

  const sheet = buildSheet({
    widths: cfg.widths,
    height: cfg.height,
    thickness: cfg.thickness,
    base: cfg.base,
    folds: cfg.folds,
    outside,
    inside,
    edgeMat: edgeMat(cfg.paperColor),
  });
  orientSheet(sheet, cfg.pose);

  const root = new THREE.Group();
  root.name = name;
  root.add(sheet.root);
  castShadows(root);
  placeOnGround(root);
  return root;
}

export const paperColorParam: ParamDef = {
  id: 'paperColor',
  type: 'color',
  label: 'Paper color (no artwork, edges)',
  group: G_MAT,
  default: '#f6f5f1',
};

/** Reads the common paper params. */
export function paperOf(p: ParamValues, defThickness: number, defFinish: Finish) {
  return {
    thickness: clamp(num(p, 'thickness', defThickness), 0.05, 1),
    finish: finishOf(p, PAPER_FINISH, defFinish),
    paperColor: str(p, 'paperColor', '#f6f5f1'),
  };
}
