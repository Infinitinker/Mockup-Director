/**
 * Placeholder artwork for empty slots: a gradient with a frame (round for a disc) and the slot's label, or, when the
 * slot's print template names two or more panels, a frame and a label for each panel where it lies, so that a
 * dieline or a folded sheet shows on every face what goes there. The textures are cached and shared.
 */
import * as THREE from 'three';
import { UserError } from './errors.ts';
import type { PrintTemplate, SlotDef, TemplateRegion } from './types/model.ts';

/** The placeholders of a whole slot, by slot id, aspect and shape: few, kept for the whole run. */
const cache = new Map<string, THREE.Texture>();
/**
 * The placeholders drawn panel by panel, by their layout, least recently used first. Their layout follows the model's
 * parameters, so only the last few are kept; an evicted one is disposed (a mesh that still shows it uploads it again).
 */
const panelCache = new Map<string, THREE.Texture>();
const PANEL_CACHE_SIZE = 16;

const LONG_SIDE = 1024;
const FONT = '-apple-system, "Segoe UI", Helvetica, Arial, sans-serif';

/**
 * Neutral placeholder artwork for an empty slot, laid out by `template`, the slot's print template for the model's
 * current parameters (null when it has none). Owned by this module: models never dispose it.
 */
export function getPlaceholderTexture(slot: SlotDef, template: PrintTemplate | null): THREE.Texture {
  const regions = template?.regions ?? [];
  if (template && regions.length >= 2) {
    return panelPlaceholder(slot, template, regions);
  }
  const circle = Boolean(template?.circle);
  const key = `${slot.id}|${slot.aspect.toFixed(3)}|${circle ? 'c' : 'r'}`;
  const hit = cache.get(key);
  if (hit) {
    return hit;
  }
  const { canvas, g } = gradientCanvas(slot.aspect);
  const s = Math.min(canvas.width, canvas.height);
  const inset = s * 0.04;
  if (circle) {
    g.lineWidth = Math.max(2, s * 0.012);
    g.beginPath();
    g.arc(canvas.width / 2, canvas.height / 2, s / 2 - inset, 0, Math.PI * 2);
    g.stroke();
  } else {
    frame(g, { x: 0, y: 0, w: canvas.width, h: canvas.height });
  }
  label(g, slot.label || slot.id, { x: 0, y: 0, w: canvas.width, h: canvas.height });
  const tex = placeholderTexture(canvas);
  cache.set(key, tex);
  return tex;
}

/** The placeholder of a slot whose template names panels: each panel framed and named where it lies. */
function panelPlaceholder(slot: SlotDef, template: PrintTemplate, regions: TemplateRegion[]): THREE.Texture {
  const mm = (v: number) => v.toFixed(1);
  const key = [
    slot.id,
    mm(template.widthMm),
    mm(template.heightMm),
    ...regions.map((r) => `${mm(r.xMm)},${mm(r.yMm)},${mm(r.wMm)},${mm(r.hMm)},${r.label}`),
  ].join('|');
  const hit = panelCache.get(key);
  if (hit) {
    panelCache.delete(key);
    panelCache.set(key, hit);
    return hit;
  }
  const { canvas, g } = gradientCanvas(template.widthMm / template.heightMm);
  const sx = canvas.width / template.widthMm;
  const sy = canvas.height / template.heightMm;
  for (const r of regions) {
    const box = { x: r.xMm * sx, y: r.yMm * sy, w: r.wMm * sx, h: r.hMm * sy };
    frame(g, box);
    label(g, r.label, box);
  }
  const tex = placeholderTexture(canvas);
  panelCache.set(key, tex);
  if (panelCache.size > PANEL_CACHE_SIZE) {
    const [oldest, evicted] = panelCache.entries().next().value as [string, THREE.Texture];
    panelCache.delete(oldest);
    evicted.dispose();
  }
  return tex;
}

/** A rectangle on the canvas, in pixels. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A canvas of `aspect`, its long side 1024 px, filled with the placeholder's gradient. */
function gradientCanvas(aspect: number): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const a = Math.max(0.05, Math.min(20, aspect));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(8, a >= 1 ? LONG_SIDE : Math.round(LONG_SIDE * a));
  canvas.height = Math.max(8, a >= 1 ? Math.round(LONG_SIDE / a) : LONG_SIDE);
  const g = canvas.getContext('2d');
  if (!g) {
    throw new UserError('Not enough memory to draw the placeholder of an empty slot. Close other tabs and try again.');
  }
  const grad = g.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, '#eef0f4');
  grad.addColorStop(1, '#c9ced8');
  g.fillStyle = grad;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = 'rgba(70,80,100,0.35)';
  return { canvas, g };
}

/** A thin frame just inside `box`. */
function frame(g: CanvasRenderingContext2D, box: Box): void {
  const s = Math.min(box.w, box.h);
  const inset = s * 0.04;
  g.lineWidth = Math.max(2, s * 0.012);
  g.strokeRect(box.x + inset, box.y + inset, box.w - inset * 2, box.h - inset * 2);
}

/** `text` in the middle of `box`, as large as fits in 85 % of its width and 11 % of its shorter side. */
function label(g: CanvasRenderingContext2D, text: string, box: Box): void {
  g.fillStyle = 'rgba(55,65,85,0.75)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let fontSize = Math.round(Math.min(box.w, box.h) * 0.11);
  g.font = `600 ${fontSize}px ${FONT}`;
  while (g.measureText(text).width > box.w * 0.85 && fontSize > 10) {
    fontSize -= 2;
    g.font = `600 ${fontSize}px ${FONT}`;
  }
  g.fillText(text, box.x + box.w / 2, box.y + box.h / 2);
}

/** The sRGB texture of a placeholder canvas, marked as a placeholder. */
function placeholderTexture(canvas: HTMLCanvasElement): THREE.Texture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.userData.placeholder = true;
  return tex;
}
