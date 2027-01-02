/**
 * The browser window's generic title bar, drawn on a canvas: window buttons, back and forward, the
 * address pill with a padlock and a domain, and the menu.
 */
import type * as THREE from 'three';
import { clamp } from '../../../core/math.ts';
import { makeCanvas, modelTexture } from '../../textures.ts';

interface ChromePalette {
  bar: string;
  line: string;
  pill: string;
  pillLine: string;
  text: string;
  icon: string;
  body: string;
  buttonsGray: [string, string, string];
}

export const PALETTES: Record<'light' | 'dark', ChromePalette> = {
  light: {
    bar: '#ececef',
    line: '#cfd1d6',
    pill: '#ffffff',
    pillLine: '#d5d7dc',
    text: '#3b3e44',
    icon: '#7f828a',
    body: '#dcdde1',
    buttonsGray: ['#c3c5ca', '#c3c5ca', '#c3c5ca'],
  },
  dark: {
    bar: '#2c2d31',
    line: '#18191c',
    pill: '#1c1d20',
    pillLine: '#3b3c41',
    text: '#d9dadd',
    icon: '#8e9097',
    body: '#26272b',
    buttonsGray: ['#55575d', '#55575d', '#55575d'],
  },
};

/** Muted generic red / amber / green window buttons. */
const BUTTON_COLORS: [string, string, string] = ['#e5695e', '#e8b64c', '#5fbd65'];

/**
 * Rounded-rectangle path from its top-left corner (x, y), size w × h and corner radius r
 * (CanvasRenderingContext2D.roundRect needs Safari 16+).
 */
function roundRectPath(
  g: CanvasRenderingContext2D,
  { x, y, w, h, r }: { x: number; y: number; w: number; h: number; r: number },
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0);
  g.lineTo(x + w, y + h - rr);
  g.arc(x + w - rr, y + h - rr, rr, 0, Math.PI / 2);
  g.lineTo(x + rr, y + h);
  g.arc(x + rr, y + h - rr, rr, Math.PI / 2, Math.PI);
  g.lineTo(x, y + rr);
  g.arc(x + rr, y + rr, rr, Math.PI, (3 * Math.PI) / 2);
  g.closePath();
}

/** What every part of the bar is drawn with: the context, the bar's width, its height u, its middle cy and the palette. */
interface Bar {
  g: CanvasRenderingContext2D;
  wPx: number;
  u: number;
  cy: number;
  pal: ChromePalette;
}

/** The bar's background and the separator line at its bottom. */
function drawBackground({ g, wPx, u, pal }: Bar): void {
  g.fillStyle = pal.bar;
  g.fillRect(0, 0, wPx, u);
  g.fillStyle = pal.line;
  g.fillRect(0, u - Math.max(2, u * 0.025), wPx, Math.max(2, u * 0.025));
}

/** The three window buttons from x unless `buttons` is 'none'; returns the x after them. */
function drawWindowButtons({ g, u, cy, pal }: Bar, x: number, buttons: string): number {
  if (buttons === 'none') {
    return x;
  }
  const cols = buttons === 'color' ? BUTTON_COLORS : pal.buttonsGray;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.arc(x + i * u * 0.4, cy, u * 0.125, 0, Math.PI * 2);
    g.fillStyle = cols[i];
    g.fill();
  }
  return x + (2 * u * 0.4 + u * 0.6);
}

/** The back / forward chevrons from x; returns the x after them. */
function drawChevrons({ g, u, cy, pal }: Bar, x: number): number {
  g.strokeStyle = pal.icon;
  g.lineWidth = Math.max(2, u * 0.055);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const ch = u * 0.13;
  for (let i = 0; i < 2; i++) {
    const dir = i === 0 ? -1 : 1;
    const px = x + i * u * 0.5;
    g.beginPath();
    g.moveTo(px - dir * ch * 0.5, cy - ch);
    g.lineTo(px + dir * ch * 0.5, cy);
    g.lineTo(px - dir * ch * 0.5, cy + ch);
    g.stroke();
  }
  return x + (u * 0.5 + u * 0.4);
}

/** The "more" menu: three dots on the right. */
function drawMenu({ g, wPx, u, cy, pal }: Bar): void {
  g.fillStyle = pal.icon;
  for (let i = -1; i <= 1; i++) {
    g.beginPath();
    g.arc(wPx - u * 0.6, cy + i * u * 0.13, u * 0.04, 0, Math.PI * 2);
    g.fill();
  }
}

/** Sets the largest font, from 0.29 u down to 8 px, at which `text` fits in `maxWidth`. */
function fitFont(g: CanvasRenderingContext2D, text: string, u: number, maxWidth: number): void {
  let fs = Math.round(u * 0.29);
  const font = (s: number) => `500 ${s}px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`;
  g.font = font(fs);
  while (g.measureText(text).width > maxWidth && fs > 8) {
    fs -= 1;
    g.font = font(fs);
  }
}

/** The domain with a generic padlock (shackle arc + body) before it, centered in the pill from pl, pw wide. */
function drawDomain(bar: Bar, text: string, [pl, pw]: [number, number]): void {
  const { g, u, cy, pal } = bar;
  fitFont(g, text, u, pw - u * 1.2);
  const tw = g.measureText(text).width;
  const lockW = u * 0.16;
  const gap = u * 0.1;
  const start = pl + pw / 2 - (lockW + gap + tw) / 2;
  const lx = start + lockW / 2;
  g.strokeStyle = pal.icon;
  g.lineWidth = Math.max(1.5, u * 0.03);
  g.beginPath();
  g.arc(lx, cy - u * 0.03, lockW * 0.32, Math.PI, 0);
  g.stroke();
  g.fillStyle = pal.icon;
  roundRectPath(g, { x: start, y: cy - u * 0.03, w: lockW, h: u * 0.13, r: u * 0.025 });
  g.fill();
  g.fillStyle = pal.text;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(text, start + lockW + gap, cy + u * 0.01);
}

/** The centered address pill between x and the menu, and its domain unless `address` is 'empty'; nothing when it does not fit. */
function drawAddress(bar: Bar, x: number, address: string): void {
  const { g, wPx, u, cy, pal } = bar;
  const right = wPx - u * 1.1;
  const pw = Math.min(wPx * 0.5, right - x - u * 0.3);
  if (pw <= u) {
    return;
  }
  const ph = u * 0.58;
  const pl = clamp((wPx - pw) / 2, x + u * 0.2, right - pw);
  roundRectPath(g, { x: pl, y: cy - ph / 2, w: pw, h: ph, r: ph / 2 });
  g.fillStyle = pal.pill;
  g.fill();
  g.lineWidth = Math.max(1.5, u * 0.018);
  g.strokeStyle = pal.pillLine;
  g.stroke();
  const text = address === 'empty' ? '' : address;
  if (text) {
    drawDomain(bar, text, [pl, pw]);
  }
}

/**
 * Window chrome bar drawn on a per-build canvas (wMm × hMm area): window buttons, back/forward
 * chevrons, centered address pill with a small padlock + domain, a "more" menu and a separator.
 * Drawn upright; CanvasTexture keeps flipY = true, so v = 0 is the bottom of the drawing.
 */
export function chromeTexture(
  wMm: number,
  hMm: number,
  pal: ChromePalette,
  buttons: string,
  address: string,
): THREE.CanvasTexture {
  const wPx = 3072;
  const hPx = clamp(Math.round((wPx * hMm) / wMm), 24, 1024);
  const { canvas, g } = makeCanvas(wPx, hPx);
  if (g) {
    const bar: Bar = { g, wPx, u: hPx, cy: hPx / 2, pal };
    drawBackground(bar);
    const x = drawChevrons(bar, drawWindowButtons(bar, hPx * 0.5, buttons));
    drawMenu(bar);
    if (address !== 'none') {
      drawAddress(bar, x, address);
    }
  }
  return modelTexture(canvas);
}
