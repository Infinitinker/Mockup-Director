/**
 * What kind of image some bytes are: the MIME type from their first bytes (`sniffMime`), and the type and bytes
 * a data URL holds (`parseDataUrl`).
 */

/** A data URL's head: `data:`, then its type and parameters up to the comma. */
const DATA_URL_HEAD = /^data:(?<meta>[^,]*?),/iu;
/** The `;base64` that ends a data URL's parameters when its data is base64. */
const BASE64_PARAM = /;base64$/iu;
/** The image brands of a HEIF file (HEIC and its relatives) in its `ftyp` box. */
const HEIF_BRAND = /^(?:heic|heix|hevc|heim|heis|mif1|msf1)$/u;
/** An `<svg` tag. */
const SVG_TAG = /<svg[\s>]/u;
/** A control character, which marks a binary file. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters mark a binary file, not SVG text.
const CONTROL_CHARACTER = /[\x00-\x08]/u;
/** The extension of an SVG file, compressed or not. */
const SVG_EXTENSION = /\.svgz?$/iu;

/** Parse a data: URL into bytes (base64 or percent-encoded). */
export function parseDataUrl(url: string): { mime: string; bytes: Uint8Array<ArrayBuffer> } | null {
  const m = DATA_URL_HEAD.exec(url);
  if (!m?.groups) {
    return null;
  }
  const { meta } = m.groups;
  const body = url.slice(m[0].length);
  const isB64 = BASE64_PARAM.test(meta);
  const mime = (meta.replace(BASE64_PARAM, '').split(';')[0] || 'application/octet-stream').toLowerCase();
  try {
    if (isB64) {
      const bin = atob(body.replace(/\s+/gu, ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return { mime, bytes };
    }
    const enc = new TextEncoder().encode(decodeURIComponent(body));
    const bytes = new Uint8Array(enc.length);
    bytes.set(enc);
    return { mime, bytes };
  } catch {
    return null;
  }
}

/**
 * Determine the real MIME type from magic bytes (file.type is often empty or wrong,
 * e.g. files without extension or from some file pickers). Falls back to the declared type.
 */
export function sniffMime(b: Uint8Array, declared: string, name = ''): string {
  const binary = binaryMime(b);
  if (binary) {
    return binary;
  }
  if (isSvgText(b)) {
    return 'image/svg+xml';
  }
  if (declared) {
    return declared.toLowerCase();
  }
  if (SVG_EXTENSION.test(name)) {
    return 'image/svg+xml';
  }
  return 'application/octet-stream';
}

/** The type of a binary image format from its signature at the start of `b`, or null when none matches. */
function binaryMime(b: Uint8Array): string | null {
  const at = (o: number, ...v: number[]) => v.every((x, i) => b[o + i] === x);
  const ascii = (o: number, s: string) => at(o, ...Array.from(s, (c) => c.charCodeAt(0)));
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) {
    return 'image/png';
  }
  if (at(0, 0xff, 0xd8, 0xff)) {
    return 'image/jpeg';
  }
  if (ascii(0, 'GIF8')) {
    return 'image/gif';
  }
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) {
    return 'image/webp';
  }
  const brand = ascii(4, 'ftyp') ? ftypMime(b) : null;
  if (brand) {
    return brand;
  }
  if (ascii(0, 'BM')) {
    return 'image/bmp';
  }
  if (at(0, 0x49, 0x49, 0x2a, 0x00) || at(0, 0x4d, 0x4d, 0x00, 0x2a)) {
    return 'image/tiff';
  }
  return null;
}

/** The image type the brand in an ISO media file's `ftyp` box names (AVIF or HEIF), or null for other brands. */
function ftypMime(b: Uint8Array): string | null {
  const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
  if (brand === 'avif' || brand === 'avis') {
    return 'image/avif';
  }
  if (HEIF_BRAND.test(brand)) {
    return 'image/heic';
  }
  return null;
}

/** SVG: text starting (after optional BOM / whitespace / XML prolog / comments) with <svg. */
function isSvgText(b: Uint8Array): boolean {
  const head = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(0, 2048)).toLowerCase();
  return SVG_TAG.test(head) && !CONTROL_CHARACTER.test(head);
}
