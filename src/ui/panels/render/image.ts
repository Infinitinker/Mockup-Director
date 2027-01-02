/**
 * The Image render type of the Render tab: size, format and background, the summary, and the
 * Render image… and Batch render… buttons.
 */
import type { ImageFormat, RenderSettings } from '../../../core/types/render.ts';
import { MAX_RENDER_SIZE } from '../../../core/defaults.ts';
import { clamp } from '../../../core/math.ts';
import { IMAGE_FORMAT_LABEL, supportsWebpEncoding } from '../../../render/formats.ts';
import { WEBP_IMAGE_UNSUPPORTED } from '../../../render/image.ts';
import type { AppContext } from '../../context.ts';
import type { AddControl } from '../../controls/index.ts';
import { numberControl } from '../../controls/number.ts';
import { section } from '../../controls/section.ts';
import { segmentedControl } from '../../controls/segmented.ts';
import { h, shortcutLabel } from '../../dom.ts';
import { ICONS } from '../../icons.ts';
import { renderSettingsOf, updateRenderSettings } from './settings.ts';
import { sizeRows, type AspectLock, type DimTarget } from './size.ts';

const SIZE_PRESETS = [800, 1200, 1600, 2000, 3000, 4000];

const SIZING_HINT: Record<RenderSettings['sizing'], string> = {
  canvas: 'The image has exactly the given size, with the composition centered.',
  trim: 'The image is cropped to the composition plus the margin: one side is usually smaller.',
};

/** The Size section: the size rows, the margin and the sizing mode with its note. */
function sizeSection(ctx: AppContext, dims: DimTarget, lock: AspectLock, add: AddControl): HTMLElement {
  const ex = () => renderSettingsOf(ctx);
  const upd = (fn: (e: RenderSettings) => void) => updateRenderSettings(ctx, fn);
  const rows = sizeRows(SIZE_PRESETS, dims, lock, add);
  const margin = add(
    numberControl({
      label: 'Margin',
      min: 0,
      max: 400,
      step: 1,
      unit: 'px',
      inputMax: MAX_RENDER_SIZE / 2 - 1,
      get: () => ex().margin,
      set: (v) =>
        upd((e) => {
          e.margin = Math.round(clamp(v, 0, Math.floor(Math.min(e.width, e.height) / 2) - 1));
        }),
    }),
  );
  const sizing = add(
    segmentedControl<RenderSettings['sizing']>({
      label: 'Sizing',
      options: [
        {
          value: 'canvas',
          label: 'Fit to canvas',
          title: SIZING_HINT.canvas,
        },
        {
          value: 'trim',
          label: 'Trim to composition',
          title: SIZING_HINT.trim,
        },
      ],
      get: () => ex().sizing,
      set: (v) =>
        upd((e) => {
          e.sizing = v;
        }),
    }),
  );
  const sizingNote = h('p', { class: 'ctl-note' });
  add({
    el: sizingNote,
    sync: () => {
      sizingNote.textContent = SIZING_HINT[ex().sizing];
    },
  });

  return section('render.size', 'Size', [
    rows.aspects,
    rows.sizes,
    rows.dims,
    h('p', { class: 'ctl-note', text: `The largest size is ${MAX_RENDER_SIZE} × ${MAX_RENDER_SIZE} px.` }),
    margin.el,
    sizing.el,
    sizingNote,
  ]);
}

/** The Format & background section: the format, its quality, the background, and their notes. */
function formatSection(ctx: AppContext, add: AddControl): HTMLElement {
  const ex = () => renderSettingsOf(ctx);
  const upd = (fn: (e: RenderSettings) => void) => updateRenderSettings(ctx, fn);
  const webp = supportsWebpEncoding();
  const format = add(
    segmentedControl<ImageFormat>({
      label: 'Format',
      options: [
        { value: 'png', label: 'PNG' },
        { value: 'jpeg', label: 'JPEG' },
        {
          value: 'webp',
          label: 'WebP',
          disabled: !webp,
          title: webp ? 'WebP' : WEBP_IMAGE_UNSUPPORTED,
        },
      ],
      get: () => ex().format,
      set: (v) =>
        upd((e) => {
          e.format = v;
        }),
    }),
  );
  const quality = add(
    numberControl({
      label: 'Quality',
      min: 0.5,
      max: 1,
      step: 0.01,
      factor: 100,
      unit: '%',
      decimals: 0,
      inputMin: 0.1,
      get: () => ex().quality,
      set: (v) =>
        upd((e) => {
          e.quality = v;
        }),
    }),
  );
  add({
    el: quality.el,
    sync: () => {
      quality.el.hidden = ex().format === 'png';
    },
  });
  const background = add(
    segmentedControl<RenderSettings['background']>({
      label: 'Background',
      options: [
        { value: 'transparent', label: 'Transparent', title: 'Transparent (checkerboard)' },
        { value: 'scene', label: 'As preview' },
      ],
      get: () => ex().background,
      set: (v) =>
        upd((e) => {
          e.background = v;
        }),
    }),
  );
  const jpegNote = h('p', {
    class: 'ctl-note warn-note',
    text: 'JPEG has no transparency: the background will be white.',
  });
  add({
    el: jpegNote,
    sync: () => {
      jpegNote.hidden = !(ex().format === 'jpeg' && ex().background === 'transparent');
    },
  });
  return section('render.format', 'Format & background', [
    format.el,
    webp ? null : h('p', { class: 'ctl-note', text: WEBP_IMAGE_UNSUPPORTED }),
    quality.el,
    background.el,
    jpegNote,
  ]);
}

/** The summary of the render settings, and the Render image… and Batch render… buttons. */
function renderFooter(
  ctx: AppContext,
  add: AddControl,
): { footer: HTMLElement; imageBtn: HTMLButtonElement; batchBtn: HTMLButtonElement } {
  const summary = h('div', { class: 'render-summary' });
  add({
    el: summary,
    sync: () => {
      const e = renderSettingsOf(ctx);
      const fmt = IMAGE_FORMAT_LABEL[e.format];
      const transparent = e.background === 'transparent' && e.format !== 'jpeg';
      const size = e.sizing === 'trim' ? `up to ${e.width} × ${e.height} px (trimmed)` : `${e.width} × ${e.height} px`;
      summary.textContent = `${size} · ${fmt} · ${transparent ? 'transparent background' : 'with background'}`;
    },
  });
  const imageBtn = h(
    'button',
    {
      class: 'btn btn-primary btn-large render-btn',
      title: `Render image… (${shortcutLabel('E')})`,
      attrs: { type: 'button' },
      on: { click: () => void ctx.commands.renderImage() },
    },
    h('span', { class: 'spinner small' }),
    h('span', { class: 'btn-icon', html: ICONS.render }),
    h('span', { class: 'btn-text', text: 'Render image…' }),
  );
  const batchBtn = h(
    'button',
    {
      class: 'btn batch-btn',
      title: 'Renders many mockups at once into one ZIP file, with the current render settings.',
      attrs: { type: 'button' },
      on: { click: () => ctx.commands.openBatchRender() },
    },
    h('span', { class: 'btn-icon', html: ICONS.folderImg }),
    h('span', { class: 'btn-text', text: 'Batch render…' }),
  );
  const footer = h('div', { class: 'render-footer' }, summary, imageBtn, batchBtn);
  return { footer, imageBtn, batchBtn };
}

/** The sections of the Image render type, and its two buttons (their busy state is the tab's). */
export function imageSections(
  ctx: AppContext,
  dims: DimTarget,
  lock: AspectLock,
  add: AddControl,
): { parts: HTMLElement[]; imageBtn: HTMLButtonElement; batchBtn: HTMLButtonElement } {
  const size = sizeSection(ctx, dims, lock, add);
  const format = formatSection(ctx, add);
  const { footer, imageBtn, batchBtn } = renderFooter(ctx, add);
  return { parts: [size, format, footer], imageBtn, batchBtn };
}
