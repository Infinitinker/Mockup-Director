/**
 * buildKeepCase: the DVD or Blu-ray keep case, a plastic case with a printed paper insert under a
 * clear sleeve film; the composites reuse it.
 *
 * Coordinate frame (see CONVENTIONS in core/types/model.ts): millimeters, case standing upright on
 * y = 0, centered on x/z, FRONT cover faces +Z, the SPINE is on the left when looking at the
 * front (-X side), the open edge on the right (+X).
 */
import * as THREE from 'three';
import type { ModelContext, ParamValues } from '../../../core/types/model.ts';
import { clamp } from '../../../core/math.ts';
import { clearPlastic, printMaterial } from '../../materials.ts';
import { bool, num, str } from '../../params.ts';
import { plasticMaterial, roundedRect, roundedSlab, seamMaterial } from './plastic.ts';
import { crossSection, halfLenTo, openEdgeLine, openEdgeOutline, ribbon, slicePath, type Pt } from './ribbon.ts';
import {
  BAND_PROUD,
  BLEED,
  edgeRadius,
  FILM_OFFSET,
  FINISH_ROUGHNESS,
  PLASTICS,
  type PlasticDef,
  SHEET_OFFSET,
  SPECS,
  thicknessOf,
  type KeepCaseVariant,
} from './specs.ts';

/** The case's outline: width, body height, thickness, long-edge radius, front-view corner radius and the band's proud. */
interface CaseShape {
  W: number;
  Hbody: number;
  T: number;
  r: number;
  rc: number;
  ob: number;
}

function caseShape(ctx: ModelContext, variant: KeepCaseVariant): CaseShape {
  const spec = SPECS[variant];
  const T = thicknessOf(ctx.params, variant);
  const r = edgeRadius(T); // rounded long edges (spine / side edges)
  const ob = BAND_PROUD;
  return {
    W: spec.width,
    // Blu-ray: the band's outer surface defines the full height, the body sits just inside it.
    Hbody: spec.band ? spec.height - ob : spec.height,
    T,
    r,
    rc: clamp(num(ctx.params, 'cornerRadius', 3), r + 0.4, 6), // front-view corner radius
    ob,
  };
}

/** The plastic body. */
function caseBody(c: CaseShape, plastic: PlasticDef): THREE.Mesh {
  const { W, Hbody, T, r, rc } = c;
  const body = new THREE.Mesh(
    roundedSlab(roundedRect({ x: [-W / 2 + r, W / 2 - r], y: [r, Hbody - r] }, { top: rc - r, bottom: rc - r }), T, r),
    plasticMaterial(plastic),
  );
  body.name = 'case';
  body.castShadow = true;
  return body;
}

/** The printed insert's path round the case, its bottom, top and trim height, its panels' width and half its length. */
interface InsertLayout {
  sheet: Pt[];
  y0: number;
  y1: number;
  hi: number;
  pw: number;
  /** Spine center -> open-edge end of each panel. */
  halfLen: number;
}

function insertLayout(spec: (typeof SPECS)[KeepCaseVariant], c: CaseShape): InsertLayout {
  const pw = spec.panelWidth;
  const y0 = spec.insertBottom;
  const halfLen = c.T / 2 + pw;
  return {
    sheet: crossSection(c.W, c.T, c.r, SHEET_OFFSET, halfLen),
    y0,
    y1: y0 + spec.insertHeight,
    hi: spec.insertHeight,
    pw,
    halfLen,
  };
}

/** The insert's paper under the sleeve: printed with artwork, or plain in the side color. */
interface PaperLook {
  printed: (map: THREE.Texture) => THREE.Material;
  plain: () => THREE.Material;
}

function paperLook(p: ParamValues, gloss: number): PaperLook {
  const paperRough = FINISH_ROUGHNESS[str(p, 'coverFinish', 'satin')] ?? FINISH_ROUGHNESS.satin;
  const sideColor = str(p, 'sideColor', '#1c1c1f');
  const clearcoat = 0.35 + 0.65 * gloss;
  const clearcoatRoughness = 0.02 + (1 - gloss) * 0.35;
  return {
    printed: (map) => {
      const m = printMaterial(map, { roughness: paperRough, gloss: clearcoat });
      m.clearcoatRoughness = clearcoatRoughness;
      return m;
    },
    plain: () =>
      new THREE.MeshPhysicalMaterial({
        color: sideColor,
        roughness: paperRough,
        metalness: 0,
        clearcoat,
        clearcoatRoughness,
      }),
  };
}

function sheetMesh(geo: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.castShadow = true;
  return m;
}

/**
 * The printed insert: one wrap image (Back | Spine | Front) or separate panels. Arc length is mapped
 * 1:1, so the spine region of the artwork covers exactly the spine and the folds sit on the rounded
 * edges. With no artwork at all the panels are used, so the placeholder label lands on the FRONT (a
 * centered wrap placeholder would put its label on the spine).
 */
function printedInsert(ctx: ModelContext, c: CaseShape, ins: InsertLayout, look: PaperLook): THREE.Mesh[] {
  const { T } = c;
  const { sheet, y0, y1, pw } = ins;
  const sTotal = sheet[sheet.length - 1].s;
  const sSpine0 = sTotal / 2 - T / 2; // fold back | spine
  const sSpine1 = sTotal / 2 + T / 2; // fold spine | front
  const hTot = ins.hi + 2 * BLEED;
  const v = (y: number) => (BLEED + (y - y0)) / hTot;
  if (ctx.hasArtwork('cover')) {
    // Template x (mm from the trim-left edge) for a path position.
    const tplX = (s: number) => s - (sSpine0 - pw);
    const wTot = 2 * pw + T + 2 * BLEED;
    const geo = ribbon(sheet, 'xz', { width: [y0, y1], uv: (s, y) => [(BLEED + tplX(s)) / wTot, v(y)] });
    return [sheetMesh(geo, look.printed(ctx.getTexture('cover')), 'cover')];
  }
  const panel = (s0: number, s1: number, width: number) =>
    ribbon(slicePath(sheet, s0, s1), 'xz', {
      width: [y0, y1],
      uv: (s, y) => [(BLEED + (s - s0)) / (width + 2 * BLEED), v(y)],
    });
  const orPlain = (slot: string) => (ctx.hasArtwork(slot) ? look.printed(ctx.getTexture(slot)) : look.plain());
  return [
    sheetMesh(panel(sSpine1, sTotal, pw), look.printed(ctx.getTexture('front')), 'front'),
    sheetMesh(panel(sSpine0, sSpine1, T), orPlain('spine'), 'spine'),
    sheetMesh(panel(0, sSpine0, pw), orPlain('back'), 'back'),
  ];
}

/** The reverse (white) side of the paper insert, visible through a see-through case. */
function insertReverse(c: CaseShape, ins: InsertLayout): THREE.Mesh {
  const inner = crossSection(c.W, c.T, c.r, SHEET_OFFSET - 0.05, ins.halfLen);
  const back = new THREE.Mesh(
    ribbon(inner, 'xz', { width: [ins.y0, ins.y1], inward: true }),
    new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.85, metalness: 0 }),
  );
  back.name = 'insert-reverse';
  return back;
}

/** A subtle raised rounded-rectangle frame (no logo/text) centered on the flat band face, front and back. */
function bandEmboss(c: CaseShape, yBand: number, bandMat: THREE.Material): THREE.Mesh[] {
  const { W, Hbody, T, r, ob } = c;
  const capLo = yBand + r + ob + 0.6;
  const capHi = Hbody - r;
  const cy = (capLo + capHi) / 2;
  const ph = Math.min(7.5, (capHi - capLo) * 0.55);
  const pwE = Math.min(66, W * 0.48);
  const ring = roundedRect({ x: [-pwE / 2, pwE / 2], y: [cy - ph / 2, cy + ph / 2] }, { top: ph / 2, bottom: ph / 2 });
  const inset = 0.9;
  ring.holes.push(
    roundedRect(
      { x: [-pwE / 2 + inset, pwE / 2 - inset], y: [cy - ph / 2 + inset, cy + ph / 2 - inset] },
      { top: ph / 2 - inset, bottom: ph / 2 - inset },
    ),
  );
  const emb = new THREE.ExtrudeGeometry(ring, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 1,
    curveSegments: 8,
  });
  emb.translate(0, 0, T / 2 + ob - 0.03);
  const embBack = emb.clone().rotateY(Math.PI); // pill is symmetric in x
  const e1 = new THREE.Mesh(emb, bandMat);
  const e2 = new THREE.Mesh(embBack, bandMat);
  e1.name = 'band-emboss-front';
  e2.name = 'band-emboss-back';
  // Drawn after the depth-writing band so the far-side emboss is not seen through it.
  e1.renderOrder = 1;
  e2.renderOrder = 1;
  return [e1, e2];
}

/**
 * The Blu-ray case's molded top band from yBand up, with its emboss when `emboss` is on. It overlaps
 * the top of the insert slightly (as on real cases, the sheet tucks under it).
 */
function topBand(c: CaseShape, yBand: number, look: { color: string; emboss: boolean }): THREE.Mesh[] {
  const { W, Hbody, T, r, rc, ob } = c;
  const bandMat = new THREE.MeshPhysicalMaterial({
    color: look.color,
    roughness: 0.14,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.88,
    // Writes depth so parts behind the band (back emboss, sleeve film) do not draw over it.
    depthWrite: true,
  });
  // Same base outline as the body's top part, grown by an extra BAND_PROUD all round.
  const bandBase = roundedRect(
    { x: [-W / 2 + r, W / 2 - r], y: [yBand + r + ob, Hbody - r] },
    { top: rc - r, bottom: 0.6 },
  );
  const band = new THREE.Mesh(roundedSlab(bandBase, T + 2 * ob, r + ob), bandMat);
  band.name = 'band';
  band.castShadow = true;
  return look.emboss ? [band, ...bandEmboss(c, yBand, bandMat)] : [band];
}

/** Where the sleeve film reaches: its open-edge end in x and its bottom and top. */
interface FilmExtent {
  endX: number;
  fy0: number;
  fy1: number;
}

function filmExtent(c: CaseShape, ins: InsertLayout, banded: boolean): FilmExtent {
  const sheetFrontEndX = ins.sheet[ins.sheet.length - 1].a;
  return {
    endX: Math.min(sheetFrontEndX + 1.0, c.W / 2 - c.r - 0.2),
    fy0: Math.max(c.r + 0.1, ins.y0 - 0.8),
    fy1: banded ? ins.y1 + 0.5 : Math.min(c.Hbody - c.r - 0.1, ins.y1 + 0.8),
  };
}

/** The clear sleeve film over the insert. */
function sleeveFilm(c: CaseShape, f: FilmExtent, gloss: number): THREE.Mesh {
  const { W, T, r } = c;
  const film = new THREE.Mesh(
    ribbon(crossSection(W, T, r, FILM_OFFSET, halfLenTo(W, T, r, FILM_OFFSET, f.endX)), 'xz', {
      width: [f.fy0, f.fy1],
    }),
    clearPlastic({ opacity: 0.035 + 0.04 * gloss, roughness: 0.03 + (1 - gloss) * 0.3 }),
  );
  film.name = 'sleeve';
  film.renderOrder = 1;
  return film;
}

/** Faint frosted lines where the film is welded to the case (bottom, open edges and, without a band, the top). */
function sleeveWelds(c: CaseShape, f: FilmExtent, banded: boolean): THREE.Mesh[] {
  const { W, T, r } = c;
  const { fy0, fy1 } = f;
  const weldOff = FILM_OFFSET + 0.015;
  const weldPath = crossSection(W, T, r, weldOff, halfLenTo(W, T, r, weldOff, f.endX));
  const wTotal = weldPath[weldPath.length - 1].s;
  const weldW = 0.7;
  const weldGeos: THREE.BufferGeometry[] = [
    ribbon(weldPath, 'xz', { width: [fy0, fy0 + weldW] }),
    ribbon(slicePath(weldPath, wTotal - weldW, wTotal), 'xz', { width: [fy0, fy1] }),
    ribbon(slicePath(weldPath, 0, weldW), 'xz', { width: [fy0, fy1] }),
  ];
  if (!banded) {
    weldGeos.push(ribbon(weldPath, 'xz', { width: [fy1 - weldW, fy1] }));
  }
  const weldMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.5,
    metalness: 0,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  return weldGeos.map((g) => {
    const m = new THREE.Mesh(g, weldMat);
    m.name = 'sleeve-weld';
    m.renderOrder = 2;
    return m;
  });
}

/**
 * The mold parting line along the top and the open edge; on a banded case on the band (which is
 * BAND_PROUD further out) and on the body below it, from yBand.
 */
function partingLines(c: CaseShape, plastic: PlasticDef, band: { on: boolean; yBand: number }): THREE.Mesh[] {
  const { W, Hbody, r, rc, ob } = c;
  const seamOff = 0.03;
  const seamHalf = 0.35;
  const seamMat = seamMaterial(plastic);
  const xr = W / 2 - rc;
  const xStart = -W / 2 + r + 0.8; // stops where the spine hinge begins
  const seams: Pt[][] = band.on
    ? [
        openEdgeOutline(
          { xr, yTop: Hbody - rc, rc },
          { offset: ob + seamOff, xStart, yStop: band.yBand + r + ob + 0.6 },
        ),
        openEdgeLine(W / 2 + seamOff, band.yBand, rc),
      ]
    : [openEdgeOutline({ xr, yTop: Hbody - rc, rc }, { offset: seamOff, xStart, yStop: rc })];
  return seams.map((s) => {
    const m = new THREE.Mesh(ribbon(s, 'xy', { width: [-seamHalf, seamHalf] }), seamMat);
    m.name = 'parting-line';
    return m;
  });
}

/** DVD / Blu-ray keep case with wrap-around cover sheet. Root on the ground, front = +Z, mm. */
export function buildKeepCase(ctx: ModelContext, variant: KeepCaseVariant): THREE.Object3D {
  const spec = SPECS[variant];
  const p = ctx.params;
  const c = caseShape(ctx, variant);
  const plastic = PLASTICS[str(p, 'plastic', spec.defaultPlastic)] ?? PLASTICS[spec.defaultPlastic];
  const gloss = clamp(num(p, 'sleeveGloss', 85), 0, 100) / 100;
  const ins = insertLayout(spec, c);

  const root = new THREE.Group();
  root.name = variant === 'dvd' ? 'DVD keep case' : 'Blu-ray keep case';
  root.add(caseBody(c, plastic), ...printedInsert(ctx, c, ins, paperLook(p, gloss)));
  if (plastic.opacity !== undefined) {
    root.add(insertReverse(c, ins));
  }
  const yBand = ins.y1 - 2;
  if (spec.band) {
    root.add(
      ...topBand(c, yBand, {
        color: str(p, 'bandColor', '#1d62cc'),
        emboss: bool(p, 'bandEmboss', { fallback: true }),
      }),
    );
  }
  const film = filmExtent(c, ins, spec.band);
  root.add(sleeveFilm(c, film, gloss), ...sleeveWelds(c, film, spec.band));
  root.add(...partingLines(c, plastic, { on: spec.band, yBand }));
  return root;
}
