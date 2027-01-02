/**
 * Sizing SVG artwork before it is drawn: the intrinsic size of an SVG document from its width, height or
 * viewBox, and its root tag rewritten to an exact pixel size.
 */

/** The root `<svg …>` tag. */
const SVG_ROOT = /<svg\b[^>]*>/iu;
/** A viewBox attribute. */
const VIEW_BOX_ATTRIBUTE = /\sviewBox\s*=/iu;
/** A width or height attribute with its quoted value. */
const SIZE_ATTRIBUTES = /\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/giu;
/** The end of a self-closing tag. */
const SELF_CLOSING_END = /\/\s*>$/u;
/** The end of a tag, self-closing or not. */
const TAG_END = /\/?\s*>$/u;
/** A length in absolute units: its number and its unit, px when it has none. */
const LENGTH = /^\s*(?<value>[\d.]+)\s*(?<unit>px|pt|mm|cm|in)?\s*$/iu;
/** The separators between a viewBox's numbers. */
const VIEW_BOX_SEPARATOR = /[\s,]+/u;
/** CSS pixels per unit. */
const PX_PER_UNIT: Record<string, number> = { px: 1, pt: 96 / 72, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };

/**
 * Rewrite the root <svg> tag with width/height = (tw, th) px. If it has no viewBox, one is added
 * from its intrinsic size (vw, vh in user units = CSS px) so the drawing scales instead of clipping.
 */
export function sizeSvgRoot(svg: string, tw: number, th: number, vw: number, vh: number): string {
  const m = SVG_ROOT.exec(svg);
  if (!m) {
    return svg;
  }
  let [tag] = m;
  const hasViewBox = VIEW_BOX_ATTRIBUTE.test(tag);
  tag = tag.replace(SIZE_ATTRIBUTES, '');
  const selfClosing = SELF_CLOSING_END.test(tag);
  const head = tag.replace(TAG_END, '');
  const extra = ` width="${tw}" height="${th}"${hasViewBox ? '' : ` viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="none"`}`;
  tag = head + extra + (selfClosing ? '/>' : '>');
  return svg.slice(0, m.index) + tag + svg.slice(m.index + m[0].length);
}

/** Intrinsic size of an SVG document from width/height (absolute units) or the viewBox. */
export function svgIntrinsicSize(svg: string): { width: number; height: number } | null {
  const tag = SVG_ROOT.exec(svg)?.[0];
  if (!tag) {
    return null;
  }
  const attr = (n: string) => new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`, 'iu').exec(tag)?.[1];
  const toPx = (v?: string): number | null => {
    if (!v) {
      return null;
    }
    const m = LENGTH.exec(v);
    if (!m?.groups) {
      return null; // percentages etc. → fall back to viewBox
    }
    const n = Number.parseFloat(m.groups.value);
    const k = PX_PER_UNIT[(m.groups.unit ?? 'px').toLowerCase()];
    return n > 0 ? n * k : null;
  };
  const w = toPx(attr('width'));
  const h = toPx(attr('height'));
  const vb = attr('viewBox')?.trim().split(VIEW_BOX_SEPARATOR).map(Number);
  const vbOk = vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0;
  if (w && h) {
    return { width: w, height: h };
  }
  if (vbOk) {
    const ar = vb[2] / vb[3];
    if (w) {
      return { width: w, height: w / ar };
    }
    if (h) {
      return { width: h * ar, height: h };
    }
    return { width: vb[2], height: vb[3] };
  }
  return null;
}
