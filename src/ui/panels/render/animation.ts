/**
 * The Animation render type of the Render tab: its motion, its size, the summary and
 * the Render animation… button; the format section is in animationFormat.ts.
 */
import type { AnimationSettings } from '../../../core/types/render.ts';
import { MAX_ANIMATION_DURATION, MIN_ANIMATION_DURATION } from '../../../core/defaults.ts';
import { clamp } from '../../../core/math.ts';
import { ANIMATION_FORMAT_LABEL, animationFormatSupport } from '../../../render/formats.ts';
import { frameCountOf, maxFpsFor, maxMarginFor, maxSizeFor, outputSizeOf } from '../../../render/animation/settings.ts';
import type { AppContext } from '../../context.ts';
import type { AddControl } from '../../controls/index.ts';
import { numberControl } from '../../controls/number.ts';
import { section } from '../../controls/section.ts';
import { segmentedControl } from '../../controls/segmented.ts';
import { switchControl } from '../../controls/switch.ts';
import { h } from '../../dom.ts';
import { ICONS } from '../../icons.ts';
import { formatNumber } from '../../numbers.ts';
import { formatSection } from './animationFormat.ts';
import { animationOf, updateAnimation } from './settings.ts';
import { sizeRows, type AspectLock, type DimTarget } from './size.ts';

const ANIM_SIZE_PRESETS = [480, 640, 800, 1080, 1200, 1920];

const USE_VIEW_HINT =
  'Off: the whole composition always fits. On: the preview’s zoom and pan are applied on top of the fixed framing, which may crop it.';

/** The motion type with its note, and the swing's angle and easing, shown only for a swing. */
function motionTypeControls(ctx: AppContext, add: AddControl): HTMLElement[] {
  const an = () => animationOf(ctx);
  const updA = (fn: (a: AnimationSettings) => void) => updateAnimation(ctx, fn);
  const motion = add(
    segmentedControl<AnimationSettings['motion']>({
      label: 'Motion type',
      options: [
        { value: 'loop', label: '360° turn' },
        { value: 'swing', label: 'Swing' },
      ],
      get: () => an().motion,
      set: (v) =>
        updA((a) => {
          a.motion = v;
        }),
    }),
  );
  const motionNote = h('p', { class: 'ctl-note' });
  add({
    el: motionNote,
    sync: () => {
      motionNote.textContent =
        an().motion === 'loop'
          ? 'The model turns a full 360° at constant speed: the animation loops seamlessly.'
          : `The model turns back and forth by ±${an().swingAngle}° around the current view.`;
    },
  });
  const swingAngle = add(
    numberControl({
      label: 'Swing angle (±)',
      min: 5,
      max: 90,
      step: 1,
      unit: '°',
      inputMin: 1,
      inputMax: 180,
      get: () => an().swingAngle,
      set: (v) =>
        updA((a) => {
          a.swingAngle = Math.round(clamp(v, 1, 180));
        }),
    }),
  );
  const easing = add(
    segmentedControl<AnimationSettings['easing']>({
      label: 'Easing',
      options: [
        { value: 'sine', label: 'Smooth (sine)' },
        { value: 'linear', label: 'Linear' },
      ],
      get: () => an().easing,
      set: (v) =>
        updA((a) => {
          a.easing = v;
        }),
    }),
  );
  add({
    el: swingAngle.el,
    sync: () => {
      const swing = an().motion === 'swing';
      swingAngle.el.hidden = !swing;
      easing.el.hidden = !swing;
    },
  });
  return [motion.el, motionNote, swingAngle.el, easing.el];
}

/** The direction of the turn, the duration and the frame rate. */
function timingControls(ctx: AppContext, add: AddControl): HTMLElement[] {
  const an = () => animationOf(ctx);
  const updA = (fn: (a: AnimationSettings) => void) => updateAnimation(ctx, fn);
  const direction = add(
    segmentedControl<AnimationSettings['direction']>({
      label: 'Direction (seen from above)',
      options: [
        { value: 'cw', label: 'Clockwise' },
        { value: 'ccw', label: 'Counterclockwise' },
      ],
      get: () => an().direction,
      set: (v) =>
        updA((a) => {
          a.direction = v;
        }),
    }),
  );
  const duration = add(
    numberControl({
      label: 'Duration',
      min: MIN_ANIMATION_DURATION,
      max: MAX_ANIMATION_DURATION,
      step: 0.5,
      unit: 's',
      decimals: 1,
      get: () => an().duration,
      set: (v) =>
        updA((a) => {
          a.duration = clamp(Math.round(v * 10) / 10, MIN_ANIMATION_DURATION, MAX_ANIMATION_DURATION);
        }),
    }),
  );
  const fps = add(
    numberControl({
      label: 'Frames per second',
      min: 5,
      max: maxFpsFor(an().format), // the panel is refreshed when the format changes
      step: 1,
      unit: 'fps',
      inputMin: 1,
      get: () => an().fps,
      set: (v) =>
        updA((a) => {
          a.fps = Math.round(clamp(v, 1, maxFpsFor(a.format)));
        }),
    }),
  );
  return [direction.el, duration.el, fps.el];
}

/** The Motion section: how the model moves, how long and how smoothly, and whether the preview's zoom and pan count. */
function motionSection(ctx: AppContext, add: AddControl): HTMLElement {
  const an = () => animationOf(ctx);
  const updA = (fn: (a: AnimationSettings) => void) => updateAnimation(ctx, fn);
  const typeControls = motionTypeControls(ctx, add);
  const timing = timingControls(ctx, add);
  const useView = add(
    switchControl({
      label: 'Zoom & pan from the preview',
      title: USE_VIEW_HINT,
      get: () => an().useViewZoomPan,
      set: (v) =>
        updA((a) => {
          a.useViewZoomPan = v;
        }),
    }),
  );
  return section('render.anim.motion', 'Motion', [
    h('p', {
      class: 'ctl-note',
      text: 'The animation starts from the current view: the camera angle, light, shadow and reflection are kept, and the framing is fixed for all frames.',
    }),
    ...typeControls,
    ...timing,
    useView.el,
    h('p', { class: 'ctl-note', text: USE_VIEW_HINT }),
  ]);
}

/** The Size section: the size rows, the format's largest size, the size an MP4 file gets, and the margin. */
function sizeSection(ctx: AppContext, dims: DimTarget, lock: AspectLock, add: AddControl): HTMLElement {
  const an = () => animationOf(ctx);
  const updA = (fn: (a: AnimationSettings) => void) => updateAnimation(ctx, fn);
  const rows = sizeRows(ANIM_SIZE_PRESETS, dims, lock, add);
  const maxNote = h('p', { class: 'ctl-note' });
  add({
    el: maxNote,
    sync: () => {
      maxNote.textContent = `${ANIMATION_FORMAT_LABEL[an().format]} allows at most ${maxSizeFor(an().format)} px per side.`;
    },
  });
  const evenNote = h('p', { class: 'ctl-note warn-note' });
  add({
    el: evenNote,
    sync: () => {
      const a = an();
      const o = outputSizeOf(a);
      evenNote.hidden = !(a.format === 'mp4' && (o.width !== a.width || o.height !== a.height));
      evenNote.textContent = `MP4 needs even dimensions: the file will be ${o.width} × ${o.height} px.`;
    },
  });
  const margin = add(
    numberControl({
      label: 'Margin',
      min: 0,
      max: 200,
      step: 1,
      unit: 'px',
      inputMax: 944,
      get: () => an().margin,
      set: (v) =>
        updA((a) => {
          a.margin = Math.round(clamp(v, 0, maxMarginFor(a.width, a.height)));
        }),
    }),
  );
  return section('render.anim.size', 'Size', [rows.aspects, rows.sizes, rows.dims, maxNote, evenNote, margin.el]);
}

/** The summary of the animation's settings, and the Render animation… button. */
function renderFooter(ctx: AppContext, add: AddControl): { footer: HTMLElement; animBtn: HTMLButtonElement } {
  const summary = h('div', { class: 'render-summary' });
  add({
    el: summary,
    sync: () => {
      const a = animationOf(ctx);
      const o = outputSizeOf(a);
      summary.textContent = `${o.width} × ${o.height} px · ${ANIMATION_FORMAT_LABEL[a.format]} · ${formatNumber(a.duration, a.duration % 1 ? 1 : 0)} s · Frames: ${frameCountOf(a)}`;
    },
  });
  const animBtn = h(
    'button',
    {
      class: 'btn btn-primary btn-large render-btn',
      title: 'Render animation…',
      attrs: { type: 'button' },
      on: { click: () => void ctx.commands.renderAnimation() },
    },
    h('span', { class: 'spinner small' }),
    h('span', { class: 'btn-icon', html: ICONS.render }),
    h('span', { class: 'btn-text', text: 'Render animation…' }),
  );
  const footer = h('div', { class: 'render-footer' }, summary, animBtn);
  return { footer, animBtn };
}

/** The sections of the Animation render type, and its button (its busy state is the tab's). */
export function animationSections(
  ctx: AppContext,
  dims: DimTarget,
  lock: AspectLock,
  add: AddControl,
): { parts: HTMLElement[]; animBtn: HTMLButtonElement } {
  const support = animationFormatSupport();
  const motion = motionSection(ctx, add);
  const size = sizeSection(ctx, dims, lock, add);
  const formatPart = formatSection(ctx, support, add);
  const { footer, animBtn } = renderFooter(ctx, add);
  return { parts: [motion, size, formatPart, footer], animBtn };
}
