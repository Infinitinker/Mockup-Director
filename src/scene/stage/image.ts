/**
 * Rendering the stage into an image of any size for StageAPI.renderToCanvas(): off-screen in tiles, smaller and
 * scaled up when the GPU cannot render the size asked for, and with the background painted unless it is transparent.
 */
import * as THREE from 'three';
import type { RenderOptions } from '../../core/types/scene.ts';
import { UserError } from '../../core/errors.ts';
import { finite } from '../../core/math.ts';
import { paintBackground } from '../background.ts';
import { gpuLimits, renderSize, renderTiles } from './tiles.ts';
import { RENDER_SHADOW_RES, layoutScene } from './layout.ts';
import { frameNow } from './loop.ts';
import type { StageState } from './state.ts';

/** Render: tight framing with a little slack – the image render crops to the content afterwards. */
const RENDER_SLACK = 1.04;

/** A canvas and its 2D context. */
interface Canvas2d {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

/** A canvas of the given size, or a UserError with `memoryMessage` when the browser cannot give it memory. */
function createCanvas(width: number, height: number, memoryMessage: string): Canvas2d {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new UserError(memoryMessage);
  }
  return { canvas, ctx };
}

/** The canvas the tiles are drawn into: the output, or a smaller one when the GPU renders smaller. */
function tileCanvas(out: Canvas2d, scale: number, width: number, height: number): Canvas2d {
  if (scale >= 1) {
    return out;
  }
  return createCanvas(width, height, 'Not enough memory for an image this large. Choose a smaller size.');
}

/** Lays out the scene for the render and draws it into `target` in tiles, at the target's size. */
function drawTiles(state: StageState, target: Canvas2d, tile: number): void {
  const { width, height } = target.canvas;
  state.renderer.setPixelRatio(1);
  layoutScene(state, { aspect: width / height, slack: RENDER_SLACK, shadowRes: RENDER_SHADOW_RES }, { mode: 'render' });
  renderTiles(state.renderer, state.scene, state.activeCam, target.ctx, { width, height, tile });
}

/** Scales the smaller rendering up into the output. */
function scaleUp(out: Canvas2d, small: HTMLCanvasElement): void {
  out.ctx.imageSmoothingEnabled = true;
  out.ctx.imageSmoothingQuality = 'high';
  out.ctx.drawImage(small, 0, 0, small.width, small.height, 0, 0, out.canvas.width, out.canvas.height);
}

/** Render the stage into a new canvas of the size the options ask for. */
export function renderImage(state: StageState, o: RenderOptions): HTMLCanvasElement {
  const W = Math.max(1, Math.round(finite(o.width, 1)));
  const H = Math.max(1, Math.round(finite(o.height, 1)));
  if (state.disposed || state.contextLost) {
    throw new UserError('The 3D preview is not available right now. Try again in a moment.');
  }
  const { renderer } = state;
  const out = createCanvas(
    W,
    H,
    'The image could not be rendered: there may not be enough graphics memory. Choose a smaller size.',
  );
  if (!o.transparent) {
    paintBackground(out.ctx, W, H, state.settings.background);
  }
  const { limit, tile } = gpuLimits(renderer);
  // If the GPU cannot render this big, render smaller and scale up into the exact size.
  const { scale, width: RW, height: RH } = renderSize(W, H, limit);
  const target = tileCanvas(out, scale, RW, RH);
  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  try {
    drawTiles(state, target, tile);
    if (target !== out) {
      scaleUp(out, target.canvas);
    }
  } finally {
    state.activeCam.clearViewOffset();
    renderer.setPixelRatio(prevRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    // Repaint the viewport in the same task so the on-screen canvas never shows a tile.
    frameNow(state);
  }
  return out.canvas;
}
