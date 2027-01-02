#!/usr/bin/env node
/**
 * Draws the Mockup Director app icon and writes the icon files in use: those bundle.icon in
 * src-tauri/tauri.conf.json lists (the Windows .ico, also used by the installer, the macOS .icns
 * and the PNGs for Linux), the toolbar logo src/ui/app-logo.svg and the README's docs/images/icon.png.
 *
 *   npm run icons                        regenerate them all
 *   npm run icons -- --preview FILE.png  also write a preview sheet (sizes on light and dark)
 *
 * tools/icon-drawing.mjs draws the picture. Sizes up to 32 px get its small drawing. The .icns has the
 * macOS shape, and every other file the round one.
 *
 * Rendering uses @resvg/resvg-js (MPL-2.0, dev dependency only).
 */
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { iconSvg } from './icon-drawing.mjs';

const OUT_DIR = 'src-tauri/icons';
const LOGO_SVG = 'src/ui/app-logo.svg'; // toolbar logo + favicon
const README_ICON = 'docs/images/icon.png';
const SMALL = 32; // sizes up to this one get the small drawing

/** @typedef {{ size: number, png: Buffer }} IcoEntry One image of a .ico file. */
/** @typedef {{ type: string, png: Buffer }} IcnsEntry One image of a .icns file, with its type code. */

/**
 * Renders an SVG to a PNG of the given width.
 * @param {string} svg
 * @param {number} size
 */
function render(svg, size) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size }, shapeRendering: 2 }).render().asPng();
}

/**
 * Windows .ico with PNG-compressed entries (supported since Windows Vista).
 * @param {IcoEntry[]} entries
 */
function ico(entries) {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, o);
    header.writeUInt8(size >= 256 ? 0 : size, o + 1);
    header.writeUInt8(0, o + 2);
    header.writeUInt8(0, o + 3);
    header.writeUInt16LE(1, o + 4);
    header.writeUInt16LE(32, o + 6);
    header.writeUInt32LE(png.length, o + 8);
    header.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...entries.map((e) => e.png)]);
}

/**
 * macOS .icns with PNG entries.
 * @param {IcnsEntry[]} entries
 */
function icns(entries) {
  const chunks = entries.map(({ type, png }) => {
    const h = Buffer.alloc(8);
    h.write(type, 0, 'ascii');
    h.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([h, png]);
  });
  const body = Buffer.concat(chunks);
  const h = Buffer.alloc(8);
  h.write('icns', 0, 'ascii');
  h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}

/**
 * Writes a file, creating its folder, and reports it.
 * @param {string} path
 * @param {string | Buffer} data
 */
function write(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  console.log(`wrote ${path} (${data.length} B)`);
}

const svgs = {
  macDetailed: iconSvg({ shape: 'mac', small: false }),
  macSmall: iconSvg({ shape: 'mac', small: true }),
  roundDetailed: iconSvg({ shape: 'round', small: false }),
  roundSmall: iconSvg({ shape: 'round', small: true }),
};
/**
 * The round icon as a PNG of the given size.
 * @param {number} size
 */
const round = (size) => render(size <= SMALL ? svgs.roundSmall : svgs.roundDetailed, size);
/**
 * The macOS icon as a PNG of the given size.
 * @param {number} size
 */
const mac = (size) => render(size <= SMALL ? svgs.macSmall : svgs.macDetailed, size);

// The small logo in the app's toolbar and the browser favicon. It is inlined into the page, so its ids
// have a prefix of their own; src/ui/icons.ts gives it its size.
write(LOGO_SVG, iconSvg({ shape: 'round', small: true, idPrefix: 'mdlogo-' }));

// PNGs (round), the ones bundle.icon in tauri.conf.json lists: the Linux packages install them as
// the app's icons, and on Linux the first one is the window icon.
const pngs = {
  '32x32.png': 32,
  '128x128.png': 128,
  '128x128@2x.png': 256,
};
for (const [name, size] of Object.entries(pngs)) {
  write(join(OUT_DIR, name), round(size));
}

// The icon at the top of README.md.
write(README_ICON, round(256));

write(join(OUT_DIR, 'icon.ico'), ico([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: round(size) }))));

write(
  join(OUT_DIR, 'icon.icns'),
  icns([
    { type: 'icp4', png: mac(16) },
    { type: 'icp5', png: mac(32) },
    { type: 'ic11', png: mac(32) }, // 16@2x
    { type: 'icp6', png: mac(64) },
    { type: 'ic12', png: mac(64) }, // 32@2x
    { type: 'ic07', png: mac(128) },
    { type: 'ic08', png: mac(256) },
    { type: 'ic13', png: mac(256) }, // 128@2x
    { type: 'ic09', png: mac(512) },
    { type: 'ic14', png: mac(512) }, // 256@2x
    { type: 'ic10', png: mac(1024) }, // 512@2x
  ]),
);

// Optional preview sheet: every size on a light and a dark background.
const pi = process.argv.indexOf('--preview');
if (pi !== -1 && process.argv[pi + 1]) {
  const sizes = [16, 24, 32, 64, 128, 256];
  /**
   * A PNG placed on the sheet at left, top with size s.
   * @param {Buffer} png
   * @param {number} left
   * @param {number} top
   * @param {number} s
   */
  const cell = (png, left, top, s) =>
    `<image x="${left}" y="${top}" width="${s}" height="${s}" href="data:image/png;base64,${png.toString('base64')}"/>`;
  let row = '';
  let x = 20;
  for (const s of sizes) {
    row += cell(mac(s), x, 20 + (256 - s), s) + cell(round(s), x, 316 + (256 - s), s);
    row += cell(mac(s), x, 612 + (256 - s), s) + cell(round(s), x, 908 + (256 - s), s);
    x += s + 30;
  }
  const W = x;
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="1184" viewBox="0 0 ${W} 1184">
  <rect width="${W}" height="592" fill="#ececee"/><rect y="592" width="${W}" height="592" fill="#1e1e20"/>${row}</svg>`;
  write(process.argv[pi + 1], new Resvg(sheet).render().asPng());
}
