/**
 * buildJewelCase: the CD jewel case with its lid, booklet, base, inlay, tray and the optional disc
 * inside; the "CD case with disc" composite reuses it. The clear shell is in shell.ts, the inlay in
 * inlay.ts.
 */
import * as THREE from 'three';
import type { ModelContext } from '../../../core/types/model.ts';
import { castShadows } from '../../geometry.ts';
import { printMaterial } from '../../materials.ts';
import { bool, str } from '../../params.ts';
import { buildDisc } from '../build.ts';
import { discSlot } from '../label.ts';
import { inlayMeshes } from './inlay.ts';
import { BLEED, BOOKLET, BOOKLET_TEMPLATE, CX, CY, H, type Layout, LAYOUTS, W } from './layout.ts';
import { boxGeo, remapBoxFace, uvRect } from './shapes.ts';
import { baseShell, type ClearPlastic, clearPlasticPair, lidShell } from './shell.ts';
import { buildTray, trayMaterial } from './tray.ts';

/** The paper's roughness and the laminate's gloss. */
interface Paper {
  roughness: number;
  gloss: number;
}

const PAPER: Record<string, Paper> = {
  matte: { roughness: 0.78, gloss: 0 },
  satin: { roughness: 0.5, gloss: 0.3 },
  gloss: { roughness: 0.3, gloss: 0.9 },
};

/** Whether a tray of this color shows what is behind it. */
function seeThrough(trayColor: string): boolean {
  return trayColor === 'clear' || trayColor === 'smoke';
}

/** The booklet under the lid; its front face shows the trim area of the template (bleed falls outside the face). */
function booklet(ctx: ModelContext, Ly: Layout, paper: Paper): THREE.Mesh {
  const bt = Ly.booklet1 - Ly.booklet0;
  const bGeo = new THREE.BoxGeometry(BOOKLET, BOOKLET, bt);
  remapBoxFace(
    bGeo,
    4,
    uvRect(
      { x: BLEED, y: BLEED, w: BOOKLET, h: BOOKLET },
      { width: BOOKLET_TEMPLATE.widthMm, height: BOOKLET_TEMPLATE.heightMm },
    ),
  );
  bGeo.translate(CX, CY, (Ly.booklet0 + Ly.booklet1) / 2);
  const paperEdge = new THREE.MeshPhysicalMaterial({ color: '#f1efe9', roughness: 0.85 });
  const front = printMaterial(ctx.getTexture('booklet'), { roughness: paper.roughness, gloss: paper.gloss });
  const mesh = new THREE.Mesh(bGeo, [paperEdge, paperEdge, paperEdge, paperEdge, front, paperEdge]);
  mesh.name = 'booklet';
  return mesh;
}

/**
 * The base: on the slim case one piece in the tray's material (back plate + tray body between the
 * flanges), on the standard case the clear base shell with the tray in it.
 */
function base(Ly: Layout, slim: boolean, trayColor: string, c: ClearPlastic): THREE.Object3D[] {
  const trayMat = trayMaterial(trayColor);
  const trayOrder = seeThrough(trayColor) ? 1 : 0;
  if (!slim) {
    return [
      ...baseShell(Ly, c),
      buildTray(trayMat, { x: [-68.7, 68.7], y: [1.5, H - 1.5] }, Ly, { renderOrder: trayOrder }),
    ];
  }
  const back = new THREE.Mesh(
    boxGeo({ x: [-W / 2, W / 2], y: [0, H], z: [-Ly.depth / 2, Ly.backPlateFront] }),
    trayMat,
  );
  back.renderOrder = trayOrder;
  // The tray starts 0.1 mm in from the hinge side: at exactly x = -W/2 its rim wall would be
  // coplanar with the clear hinge knuckles' outer wall and z-fight there (speckles on the hinge).
  return [back, buildTray(trayMat, { x: [-W / 2 + 0.1, W / 2], y: [1.2, H - 1.2] }, Ly, { renderOrder: trayOrder })];
}

/** The inlay's outer side: the inlay artwork, or a plain card in inlayColor. */
function inlayOuter(ctx: ModelContext, paper: Paper): THREE.Material {
  if (ctx.hasArtwork('inlay')) {
    return printMaterial(ctx.getTexture('inlay'), { roughness: paper.roughness, gloss: paper.gloss });
  }
  return new THREE.MeshPhysicalMaterial({
    color: str(ctx.params, 'inlayColor', '#ffffff'),
    roughness: paper.roughness,
    clearcoat: paper.gloss,
    clearcoatRoughness: 0.1,
  });
}

/** The disc in the tray: buildDisc lies flat (label +Y); rotateX(+90°) turns the label to +Z with the artwork upright. */
function discInTray(ctx: ModelContext, Ly: Layout): THREE.Group {
  const holder = new THREE.Group();
  holder.rotation.x = Math.PI / 2;
  holder.position.set(CX, CY, Ly.trayFloor + Ly.hubH);
  holder.add(buildDisc(ctx, discSlot.id));
  return holder;
}

/** CD jewel case (front booklet + back inlay with spines). Root on the ground, front = +Z, mm. */
export function buildJewelCase(ctx: ModelContext): THREE.Object3D {
  const p = ctx.params;
  const slim = str(p, 'variant', 'standard') === 'slim';
  const Ly = slim ? LAYOUTS.slim : LAYOUTS.standard;
  const trayColor = str(p, 'trayColor', 'black');
  const trayIsSeeThrough = seeThrough(trayColor);
  const paper = PAPER[str(p, 'paperFinish', 'satin')] ?? PAPER.satin;

  const root = new THREE.Group();
  root.name = 'cd-jewel-case';
  const clear = clearPlasticPair();
  root.add(...lidShell(Ly, clear));
  if (bool(p, 'showBooklet', { fallback: true })) {
    root.add(booklet(ctx, Ly, paper));
  }
  root.add(...base(Ly, slim, trayColor, clear));

  // Inlay (tray card). Standard: always present (artwork, or a plain card in inlayColor). Slim:
  // only the back, and only when an inlay image is supplied and the base is see-through.
  if (!slim || (ctx.hasArtwork('inlay') && trayIsSeeThrough)) {
    const inner = new THREE.MeshPhysicalMaterial({ color: '#f1efe9', roughness: 0.85 });
    root.add(...inlayMeshes(Ly, { outer: inlayOuter(ctx, paper), inner }));
  }

  if (bool(p, 'showDisc', { fallback: false })) {
    root.add(discInTray(ctx, Ly));
  }

  castShadows(root);
  return root;
}
