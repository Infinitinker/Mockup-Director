/**
 * The picture of the app icon as SVG, which tools/draw-icon.mjs renders into the icon files.
 *
 * The picture: a product box (the mockup) whose front is a director's slate, with a band of stripes
 * along its top edge and a striped clapper arm lifted open. The dark box has a darker outline and a
 * light edge at the top, and stands on a blue badge that stays light nearly to its rim. The detailed
 * drawing adds the slate's chalk fields and red record dot, tape over the box, and an arm with
 * thickness on a metal hinge. At small sizes those would blur, so the small drawing has a bolder
 * outline, fewer and wider stripes, and one large red dot.
 *
 * The badge has two shapes:
 *  - round, transparent outside the circle;
 *  - mac, Apple's rounded square (824 px on the 1024 px canvas) with a soft shadow. Since macOS 26
 *    icons that are not this shape are shown on a gray plate.
 *
 * The size rule: the smallest circle around the solid parts of the drawing, its outline included, is
 * centered on the badge, and its radius is ROUND_REACH (on macOS MAC_REACH). The scale is computed
 * from the drawing's own points, so a changed drawing keeps the size.
 */

const CANVAS = 1024;
const CENTER = CANVAS / 2;
const BADGE_RADIUS = 500;
/** How far the drawing reaches from the center of the round badge: 86% of its radius. */
const ROUND_REACH = 0.86 * BADGE_RADIUS;
/** The same on the macOS shape, in pixels of the canvas, for the detailed and the small drawing. */
const MAC_REACH = { detailed: 392, small: 400 };
const MAC_BODY = { margin: 100, radius: 185 };

/** How far the edges of the front drop toward the right, per unit of width. */
const RISE = 0.34;
/** How far a stripe leans to the left from its top to its bottom, as a share of the band's height. */
const STRIPE_LEAN = 0.95;

const RING = '#123f86';
const RIM_LIGHT = '#e3f2ff';
const OUTLINE = '#08090d';
const SILHOUETTE = '#0b0c10';
const RECORD_DOT = '#ff5e54';
const RECORD_GLOW = '#ff463a';
/** @type {Shade} */
const FRONT = ['#2c303c', '#111217'];
/** @type {Shade} */
const SIDE = ['#1e212a', '#090a0d'];
/** @type {Shade} */
const STRIPE_LIGHT = ['#ffffff', '#ced6e4'];
/** @type {Shade} */
const STRIPE_DARK = ['#262934', '#0c0d12'];

/** @typedef {[number, number]} Point A point on the canvas, as [x, y], with y growing downward. */
/** @typedef {(x: number, y: number) => Point} PointAt Maps coordinates on a face to the canvas. */
/** @typedef {[string, string]} Shade The colors at the top and the bottom of a shaded shape. */
/** @typedef {{ x: number, y: number, radius: number }} Circle */
/**
 * @typedef {object} Box The proportions of the product box.
 * @property {Point} corner The top-left corner of the front.
 * @property {number} width The width of the front.
 * @property {number} height The height of the front.
 * @property {Point} depth The way from a point on the front to the one behind it on the back.
 */
/**
 * @typedef {object} Arm The proportions of the clapper arm.
 * @property {number} angle How far the arm is lifted open, in degrees.
 * @property {number} length
 * @property {number} height
 * @property {number} gap The space between the closed arm and the top edge of the front.
 * @property {number} corner The radius of its corners.
 */
/**
 * @typedef {object} Drawing
 * @property {string} markup The SVG elements.
 * @property {Point[]} solid Points on the outer edge of its solid parts, outline included.
 */
/**
 * @typedef {object} Definitions Collects what goes into the SVG's <defs>.
 * @property {(element: (id: string) => string) => string} add Adds an element with a new id and returns the reference to it.
 * @property {() => string} markup
 */
/**
 * @typedef {object} IconOptions
 * @property {'round' | 'mac'} shape The outline of the badge.
 * @property {boolean} small Whether to use the drawing for small sizes.
 * @property {string} [idPrefix] What every id starts with, for an SVG that is put into a page.
 */

/**
 * @param {string} idPrefix
 * @returns {Definitions}
 */
function definitions(idPrefix) {
  /** @type {string[]} */
  const elements = [];
  return {
    add: (element) => {
      const id = `${idPrefix}${elements.length + 1}`;
      elements.push(element(id));
      return `url(#${id})`;
    },
    markup: () => `<defs>\n${elements.join('\n')}\n</defs>`,
  };
}

/**
 * A number with at most one decimal, for SVG attributes.
 * @param {number} value
 */
const short = (value) => String(Math.round(value * 10) / 10);
/**
 * Connected points as SVG path data.
 * @param {Point[]} points
 */
const line = (points) => `M${points.map(([x, y]) => `${short(x)} ${short(y)}`).join('L')}`;
/**
 * A closed shape as SVG path data.
 * @param {Point[]} points
 */
const closed = (points) => `${line(points)}Z`;

/**
 * The points, moved by the given way.
 * @param {Point[]} points
 * @param {Point} way
 * @returns {Point[]}
 */
const moved = (points, [dx, dy]) => points.map(([x, y]) => [x + dx, y + dy]);

/**
 * The top and the bottom of a shape.
 * @param {Point[]} points
 * @returns {[number, number]}
 */
function heightRange(points) {
  const ys = points.map(([, y]) => y);
  return [Math.min(...ys), Math.max(...ys)];
}

/**
 * Points on a circle.
 * @param {Point} center
 * @param {number} radius
 * @returns {Point[]}
 */
function circlePoints([cx, cy], radius) {
  const count = 24;
  return Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count;
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
  });
}

/**
 * A rectangle with rounded corners on a face, from its top-left corner at 0, 0.
 * @param {PointAt} at
 * @param {number} width
 * @param {number} height
 * @param {number} radius
 * @param {number} [bottomRadius] The radius of the two lower corners.
 * @returns {Point[]}
 */
function roundedRectangle(at, width, height, radius, bottomRadius = radius) {
  const steps = 6;
  /** @type {[number, number, number, number][]} */
  const corners = [
    [width - radius, radius, radius, -90],
    [width - bottomRadius, height - bottomRadius, bottomRadius, 0],
    [bottomRadius, height - bottomRadius, bottomRadius, 90],
    [radius, radius, radius, 180],
  ];
  return corners.flatMap(([cx, cy, r, start]) =>
    Array.from({ length: r === 0 ? 1 : steps + 1 }, (_, i) => {
      const angle = ((start + (90 * i) / steps) * Math.PI) / 180;
      return at(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
    }),
  );
}

/**
 * The convex outline around the points.
 * @param {Point[]} points
 * @returns {Point[]}
 */
function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  /** @param {Point[]} ordered */
  const half = (ordered) => {
    /** @type {Point[]} */
    const edge = [];
    for (const p of ordered) {
      while (edge.length > 1) {
        const [a, b] = edge.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) {
          break;
        }
        edge.pop();
      }
      edge.push(p);
    }
    return edge.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/**
 * The outline of a flat shape given depth: all it covers on its way from front to back.
 * @param {Point[]} points
 * @param {Point} depth
 */
const extruded = (points, depth) => hull([...points, ...moved(points, depth)]);

/**
 * The circle through three points.
 * @param {Point} a
 * @param {Point} b
 * @param {Point} c
 * @returns {Circle}
 */
function circleThrough(a, b, c) {
  const [bx, by] = [b[0] - a[0], b[1] - a[1]];
  const [cx, cy] = [c[0] - a[0], c[1] - a[1]];
  const d = 2 * (bx * cy - by * cx);
  const x = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d;
  const y = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
  return { x: a[0] + x, y: a[1] + y, radius: Math.hypot(x, y) };
}

/**
 * The smallest circle around the points. A point outside the circle so far lies on the edge of the
 * next one, so each loop fixes one more point on the edge.
 * @param {Point[]} points
 * @returns {Circle}
 */
function smallestCircle(points) {
  const corners = hull(points);
  /** @type {Circle} */
  let circle = { x: 0, y: 0, radius: -1 };
  /** @param {Point} p */
  const outside = (p) => Math.hypot(p[0] - circle.x, p[1] - circle.y) > circle.radius + 1e-6;
  corners.forEach((a, i) => {
    if (!outside(a)) {
      return;
    }
    circle = { x: a[0], y: a[1], radius: 0 };
    corners.slice(0, i).forEach((b, j) => {
      if (!outside(b)) {
        return;
      }
      circle = {
        x: (a[0] + b[0]) / 2,
        y: (a[1] + b[1]) / 2,
        radius: Math.hypot(a[0] - b[0], a[1] - b[1]) / 2,
      };
      for (const c of corners.slice(0, j)) {
        if (outside(c)) {
          circle = circleThrough(a, b, c);
        }
      }
    });
  });
  return circle;
}

/**
 * A color between two, as #rrggbb.
 * @param {string} from
 * @param {string} to
 * @param {number} share
 */
function mix(from, to, share) {
  const channels = [1, 3, 5].map((i) => {
    const [a, b] = [from, to].map((color) => Number.parseInt(color.slice(i, i + 2), 16));
    return Math.round(a + (b - a) * share)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

/**
 * The reference to a clip path of the given shape.
 * @param {Definitions} defs
 * @param {Point[]} points
 */
const clipTo = (defs, points) => defs.add((id) => `<clipPath id="${id}"><path d="${closed(points)}"/></clipPath>`);

/**
 * The reference to a blur filter.
 * @param {Definitions} defs
 * @param {number} deviation
 */
const blur = (defs, deviation) =>
  defs.add(
    (id) =>
      `<filter id="${id}" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="${deviation}"/></filter>`,
  );

/**
 * The reference to a gradient from the top of a shape to its bottom.
 * @param {Definitions} defs
 * @param {Point[]} points
 * @param {Shade} shade
 */
function shading(defs, points, [top, bottom]) {
  const [y1, y2] = heightRange(points);
  return defs.add(
    (id) =>
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${short(y1)}" x2="0" y2="${short(y2)}"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`,
  );
}

/**
 * A shape shaded from top to bottom.
 * @param {Definitions} defs
 * @param {Point[]} points
 * @param {Shade} shade
 */
const shaded = (defs, points, shade) => `<path d="${closed(points)}" fill="${shading(defs, points, shade)}"/>`;

/**
 * A flat shape with an outline of the same color around it.
 * @param {Point[]} points
 * @param {number} width
 * @param {string} [color]
 */
const outlined = (points, width, color = OUTLINE) =>
  `<path d="${closed(points)}" fill="${color}" stroke="${color}" stroke-width="${2 * width}" stroke-linejoin="round"/>`;

/**
 * The points on the outer edge of an outline of the given width.
 * @param {Point[]} points
 * @param {number} width
 */
const outlineEdge = (points, width) => points.flatMap((p) => circlePoints(p, width));

/**
 * Light from above on the upper edges of a shape, fading out downward.
 * @param {Definitions} defs
 * @param {Point[]} points
 * @param {number} width The height of the lit edge.
 * @param {number} reach How far down the light fades out, as a share of the shape's height.
 * @param {string} [color]
 */
function litEdge(defs, points, width, reach, color = RIM_LIGHT) {
  const [top, bottom] = heightRange(points);
  const light = defs.add(
    (id) =>
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${short(top)}" x2="0" y2="${short(top + (bottom - top) * reach)}"><stop stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient>`,
  );
  // What the shape covers and the same shape a little lower does not.
  return `<path clip-path="${clipTo(defs, points)}" fill="${light}" fill-rule="evenodd" d="${closed(points)}${closed(moved(points, [0, width]))}"/>`;
}

/**
 * The stripes of a clapper in a band on a face.
 * @param {Definitions} defs
 * @param {PointAt} at
 * @param {{ width: number, height: number, pitch: number, outline: Point[] }} band Its size, the width of a light and a dark stripe together, and its outline.
 */
function stripes(defs, at, { width, height, pitch, outline }) {
  const lean = height * STRIPE_LEAN;
  let light = '';
  for (let x = -pitch / 2; x < width + lean; x += pitch) {
    light += closed([at(x, 0), at(x + pitch / 2, 0), at(x + pitch / 2 - lean, height), at(x - lean, height)]);
  }
  return `${shaded(defs, outline, STRIPE_DARK)}
<path clip-path="${clipTo(defs, outline)}" d="${light}" fill="${shading(defs, outline, STRIPE_LIGHT)}"/>`;
}

/**
 * Maps coordinates on the front of a box to the canvas: x along its top edge, y down.
 * @param {Box} box
 * @returns {PointAt}
 */
const frontOf =
  ({ corner }) =>
  (x, y) => [corner[0] + x, corner[1] + x * RISE + y];

/**
 * Maps coordinates on the lifted arm to the canvas. It turns around the front's top-left corner.
 * @param {PointAt} front
 * @param {Arm} arm
 * @returns {PointAt}
 */
function armOf(front, { angle, height, gap }) {
  const turn = (angle * Math.PI) / 180;
  return (x, y) => {
    const up = y - gap - height;
    return front(x * Math.cos(turn) + up * Math.sin(turn), up * Math.cos(turn) - x * Math.sin(turn));
  };
}

/**
 * The three faces of a box, with its outline.
 * @param {Definitions} defs
 * @param {Box} box
 * @param {{ outline: number, top: Shade, onFaces?: string }} look The width of the outline, the shade of the top face, and what lies on the top and the side.
 */
function boxFaces(defs, box, { outline, top, onFaces = '' }) {
  const { width, height, depth } = box;
  const front = frontOf(box);
  /** @type {PointAt} */
  const back = (x, y) => moved([front(x, y)], depth)[0];
  const face = roundedRectangle(front, width, height, 16);
  const silhouette = extruded(face, depth);
  // The faces end a little before the edges between them, which show the dark silhouette.
  const side = [front(width - 3, 8), back(width, 8), back(width, height - 10), front(width - 3, height - 4)];
  const lid = [front(4, 2), back(8, 0), back(width - 6, 0), front(width - 2, 4)];
  return {
    silhouette,
    markup: `${outlined(silhouette, outline)}
<path d="${closed(silhouette)}" fill="${SILHOUETTE}"/>
<g clip-path="${clipTo(defs, silhouette)}">
${shaded(defs, side, SIDE)}
${shaded(defs, lid, top)}
${onFaces}
</g>
${shaded(defs, face, FRONT)}`,
  };
}

/**
 * The record dot on the front, with its glow.
 * @param {Definitions} defs
 * @param {PointAt} front
 * @param {{ center: Point, radius: number, glow: number, strength: number }} dot The glow is its blur.
 */
function recordDot(defs, front, { center, radius, glow, strength }) {
  const [x, y] = front(...center);
  /**
   * @param {number} r
   * @param {string} color
   */
  const disc = (r, color) =>
    `<circle r="${r}" transform="matrix(1 ${RISE} 0 1 ${short(x)} ${short(y)})" fill="${color}"/>`;
  return `<g opacity="${strength}" filter="${blur(defs, glow)}">${disc(radius + 7, RECORD_GLOW)}</g>
${disc(radius, RECORD_DOT)}`;
}

/**
 * The tape that closes the box: over the middle of the top face, with the lid's seam showing through,
 * and a little way down the side.
 * @param {Definitions} defs
 * @param {Box} box
 */
function tape(defs, box) {
  const { width, depth } = box;
  const front = frontOf(box);
  /**
   * A point at the given share of the depth behind the one on the front.
   * @param {number} x
   * @param {number} y
   * @param {number} share
   */
  const behind = (x, y, share) => moved([front(x, y)], [depth[0] * share, depth[1] * share])[0];
  const [near, far] = [0.42, 0.58];
  const over = [behind(0, 0, near), behind(width, 0, near), behind(width, 0, far), behind(0, 0, far)];
  const down = [behind(width, 0, near), behind(width, 0, far), behind(width, 92, far), behind(width, 92, near)];
  return `<path d="${closed(over)}" fill="#565d70"/>
<path d="${line([behind(3, 0, 0.5), behind(width - 3, 0, 0.5)])}" stroke="#1c1f28" stroke-width="4" stroke-linecap="round"/>
${shaded(defs, down, ['#3e4352', '#282c37'])}`;
}

/**
 * The fields ruled on the slate, with a chalk line written in each but the last, which has the
 * record dot.
 * @param {Definitions} defs
 * @param {Box} box
 */
function slateFields(defs, box) {
  const { width, height } = box;
  const front = frontOf(box);
  /**
   * @param {number} x1
   * @param {number} y1
   * @param {number} x2
   * @param {number} y2
   */
  const between = (x1, y1, x2, y2) => line([front(x1, y1), front(x2, y2)]);
  const [left, right, bottom] = [26, width - 26, height - 26];
  const [first, second, third] = [102, 188, 272];
  const [half, dotField] = [width * 0.5, width * 0.62];
  const rules = [
    ...[first, second, third, bottom].map((y) => between(left, y, right, y)),
    ...[left, right].map((x) => between(x, first, x, bottom)),
    between(half, first, half, second),
    between(dotField, third, dotField, bottom),
  ];
  const writing = [
    between(44, 146, 112, 146),
    between(half + 20, 146, half + 92, 146),
    between(44, 232, 224, 232),
    between(44, 316, 160, 316),
  ];
  return `<g fill="none" stroke-linecap="round">
<path d="${rules.join('')}" stroke="#80889c" stroke-width="5"/>
<path d="${writing.join('')}" stroke="#dee6f2" stroke-width="11"/>
</g>
${recordDot(defs, front, { center: [dotField + 52, 315], radius: 20, glow: 16, strength: 0.7 })}`;
}

/**
 * The metal plate the arm turns on, with its two screws.
 * @param {Definitions} defs
 * @param {PointAt} front
 */
function hinge(defs, front) {
  const plate = [front(2, -34), front(30, -42), front(54, 10), front(46, 40), front(2, 40)];
  /** @type {[Point, number][]} */
  const screws = [
    [front(19, -14), 11],
    [front(25, 20), 9],
  ];
  const heads = screws.map(([[x, y], radius]) => {
    const head = shading(defs, circlePoints([x, y], radius), ['#ecf0f8', '#788092']);
    /** @type {Point[]} */
    const slot = [
      [x - radius * 0.5, y + radius * 0.3],
      [x + radius * 0.5, y - radius * 0.3],
    ];
    return `<circle cx="${short(x)}" cy="${short(y)}" r="${radius + 1}" fill="${head}" stroke="#22252e" stroke-width="2"/>
<path d="${line(slot)}" stroke="#282c36" stroke-width="4" stroke-linecap="round"/>`;
  });
  return `${outlined(plate, 4)}
${shaded(defs, plate, ['#b0b8ca', '#545a6a'])}
${litEdge(defs, plate, 6, 0.5, '#ffffff')}
${heads.join('\n')}`;
}

/**
 * The drawing for sizes above 32 px.
 * @param {Definitions} defs
 * @returns {Drawing}
 */
function detailedDrawing(defs) {
  /** @type {Box} */
  const box = { corner: [236, 372], width: 334, height: 384, depth: [206, -82] };
  const { width, height } = box;
  const front = frontOf(box);
  const pitch = width / 5.5;
  const outline = 4;
  const faces = boxFaces(defs, box, { outline, top: ['#404656', '#262a35'], onFaces: tape(defs, box) });

  const bandHeight = height * 0.17;
  const band = roundedRectangle(front, width, bandHeight, 16, 0);

  const arm = { angle: 32, length: width * 1.05, height: bandHeight * 0.94, gap: 8, corner: 10 };
  const armAt = armOf(front, arm);
  const armFace = roundedRectangle(armAt, arm.length, arm.height, arm.corner);
  const slab = extruded(armFace, [20, -9]);
  const slabOutline = 3;

  return {
    solid: [...outlineEdge(faces.silhouette, outline), ...outlineEdge(slab, slabOutline)],
    markup: `${faces.markup}
${slateFields(defs, box)}
${stripes(defs, front, { width, height: bandHeight, pitch, outline: band })}
<path d="${line([front(2, bandHeight + 2), front(width - 2, bandHeight + 2)])}" stroke="${OUTLINE}" stroke-width="5"/>
${litEdge(defs, faces.silhouette, 11, 0.6)}
<path d="${line([front(width - 1, 18), front(width - 1, height - 20)])}" stroke="#788298" stroke-opacity="0.7" stroke-width="4" stroke-linecap="round"/>
<g clip-path="${clipTo(defs, faces.silhouette)}"><path d="${closed(moved(slab, [6, 30]))}" opacity="0.55" filter="${blur(defs, 12)}"/></g>
${outlined(slab, slabOutline)}
${shaded(defs, slab, ['#96a0b4', '#3c4250'])}
${stripes(defs, armAt, { width: arm.length, height: arm.height, pitch, outline: armFace })}
${litEdge(defs, slab, 6, 0.9)}
${hinge(defs, front)}`,
  };
}

/**
 * The drawing for sizes up to 32 px.
 * @param {Definitions} defs
 * @returns {Drawing}
 */
function smallDrawing(defs) {
  /** @type {Box} */
  const box = { corner: [214, 360], width: 362, height: 392, depth: [222, -90] };
  const { width, height } = box;
  const front = frontOf(box);
  const pitch = width / 3.5;
  const outline = 10;
  const faces = boxFaces(defs, box, { outline, top: ['#4a5061', '#2e323e'] });

  const bandHeight = height * 0.25;
  const band = roundedRectangle(front, width, bandHeight, 16, 0);

  const arm = { angle: 33, length: width * 1.05, height: bandHeight * 0.95, gap: 12, corner: 12 };
  const armAt = armOf(front, arm);
  const armFace = roundedRectangle(armAt, arm.length, arm.height, arm.corner);
  const armOutline = 12;

  return {
    solid: [...outlineEdge(faces.silhouette, outline), ...outlineEdge(armFace, armOutline)],
    markup: `${faces.markup}
${stripes(defs, front, { width, height: bandHeight, pitch, outline: band })}
${recordDot(defs, front, { center: [width / 2, 250], radius: 62, glow: 22, strength: 0.8 })}
${litEdge(defs, faces.silhouette, 16, 0.4)}
${outlined(armFace, armOutline)}
${stripes(defs, armAt, { width: arm.length, height: arm.height, pitch, outline: armFace })}`,
  };
}

/**
 * Places a drawing by the size rule (see the top of this file).
 * @param {Drawing} drawing
 * @param {number} reach
 */
function placed({ solid, markup }, reach) {
  const circle = smallestCircle(solid);
  const scale = reach / circle.radius;
  return `<g transform="translate(${CENTER} ${CENTER}) scale(${scale.toFixed(4)}) translate(${short(-circle.x)} ${short(-circle.y)})">
${markup}
</g>`;
}

/**
 * The blue of the badge: light in the middle, and darker only close to the edge.
 * @param {Definitions} defs
 */
function badgeBlue(defs) {
  const [middle, edge] = ['#3b93f7', '#2268cf'];
  /** @type {[number, string][]} */
  const stops = [
    [0, '#a9d5ff'],
    [0.25, '#6cb8ff'],
    [0.6, middle],
  ];
  for (const share of [0.25, 0.5, 0.75, 1]) {
    stops.push([0.6 + 0.4 * share, mix(middle, edge, share ** 2)]);
  }
  return defs.add(
    (id) =>
      `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="452" cy="352" r="650">${stops
        .map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`)
        .join('')}</radialGradient>`,
  );
}

/**
 * The badge with its ring inside the edge.
 * @param {Definitions} defs
 * @param {IconOptions['shape']} shape
 */
function badge(defs, shape) {
  const blue = badgeBlue(defs);
  if (shape === 'round') {
    const ring = 14;
    return `<circle cx="${CENTER}" cy="${CENTER}" r="${BADGE_RADIUS - ring / 2}" fill="${blue}" stroke="${RING}" stroke-width="${ring}"/>`;
  }
  const ring = 12;
  const { margin, radius } = MAC_BODY;
  const size = CANVAS - 2 * margin;
  const inset = margin + ring / 2;
  return `<rect x="${margin}" y="${margin + 14}" width="${size}" height="${size}" rx="${radius}" opacity="0.32" filter="${blur(defs, 14)}"/>
<rect x="${inset}" y="${inset}" width="${size - ring}" height="${size - ring}" rx="${radius - ring / 2}" fill="${blue}" stroke="${RING}" stroke-width="${ring}"/>`;
}

/**
 * The app icon as an SVG document. It has no fixed size, only its 1024 px canvas.
 * @param {IconOptions} options
 */
export function iconSvg({ shape, small, idPrefix = 'i' }) {
  const defs = definitions(idPrefix);
  const background = badge(defs, shape);
  const drawing = small ? smallDrawing(defs) : detailedDrawing(defs);
  const reach = shape === 'round' ? ROUND_REACH : MAC_REACH[small ? 'small' : 'detailed'];
  const picture = placed(drawing, reach);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS} ${CANVAS}">
${defs.markup()}
${background}
${picture}
</svg>
`.replace(/\n{2,}/gu, '\n');
}
