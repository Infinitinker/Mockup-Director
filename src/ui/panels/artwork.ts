/**
 * "Artwork" tab: one card per artwork slot of the current model.
 */
import type { ModelDefinition, SlotDef } from '../../core/types/model.ts';
import type { Artwork } from '../../core/types/project.ts';
import { getModel } from '../../models/registry.ts';
import type { AppContext } from '../context.ts';
import { formatNumber } from '../numbers.ts';
import { h } from '../dom.ts';
import { ICONS } from '../icons.ts';
import { completeParams } from '../../models/params.ts';
import { aspectMismatch, expectedAspects } from '../../models/slots.ts';
import { hasAny } from '../../tabs/store.ts';
import { log } from '../../platform/log.ts';

/** Small cached thumbnails (data URLs of a downscaled copy) so refreshes don't decode huge images. */
const thumbCache = new WeakMap<Artwork, string>();
const THUMB = 240;
/** The extensions of the image files the artwork takes, for files that come without a type. */
const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|gif|bmp|tiff?|avif|heic|svg)$/iu;

function thumbnailFor(a: Artwork): string {
  const hit = thumbCache.get(a);
  if (hit) {
    return hit;
  }
  let url = a.dataUrl;
  try {
    const img = a.texture.image as unknown;
    const drawable =
      img instanceof HTMLImageElement ||
      img instanceof HTMLCanvasElement ||
      (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) ||
      (typeof OffscreenCanvas !== 'undefined' && img instanceof OffscreenCanvas);
    if (drawable && a.width > 0 && a.height > 0) {
      const s = Math.min(1, THUMB / Math.max(a.width, a.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(a.width * s));
      c.height = Math.max(1, Math.round(a.height * s));
      const g = c.getContext('2d');
      if (g) {
        g.imageSmoothingQuality = 'high';
        // The source image is the original upright artwork (texture flipping happens on the GPU).
        g.drawImage(img as CanvasImageSource, 0, 0, c.width, c.height);
        url = c.toDataURL('image/png');
      }
    }
  } catch (e) {
    log.warn('Cannot draw the thumbnail of an artwork, so the artwork itself is shown', e);
    url = a.dataUrl;
  }
  thumbCache.set(a, url);
  return url;
}

/** A slot's thumbnail: its artwork or an empty icon, a spinner while a file loads, and the aspect `badge`. */
function slotThumb(asset: Artwork | undefined, loading: boolean, badge: HTMLElement): HTMLElement {
  const thumb = h('div', { class: 'slot-thumb checkerboard' });
  if (asset) {
    thumb.appendChild(h('img', { attrs: { src: thumbnailFor(asset), alt: asset.name, draggable: 'false' } }));
  } else {
    thumb.appendChild(h('span', { class: 'slot-empty-icon', html: ICONS.image }));
  }
  if (loading) {
    thumb.appendChild(h('span', { class: 'spinner', attrs: { 'aria-label': 'Loading…' } }));
  }
  thumb.appendChild(badge);
  return thumb;
}

/** The badge that warns of an artwork whose aspect ratio differs from the slot's; hidden until then. */
function aspectBadge(): HTMLElement {
  const badge = h('span', { class: 'warn-badge', html: ICONS.warn, attrs: { hidden: true } });
  badge.appendChild(h('span', { text: 'Aspect' }));
  return badge;
}

/** The artwork's file name and size, or a note that the slot is empty. */
function fileLine(asset: Artwork | undefined): HTMLElement {
  return asset
    ? h(
        'div',
        { class: 'slot-file', title: asset.name },
        h('span', { class: 'slot-filename', text: asset.name }),
        h('span', { class: 'slot-size', text: `${asset.width} × ${asset.height} px` }),
      )
    : h('div', { class: 'slot-file empty', text: 'No artwork: drop a file here.' });
}

/** A slot's buttons: Choose…, Remove artwork when it has some, and Template… when it has a print template. */
function slotActions(ctx: AppContext, slot: SlotDef, asset: Artwork | undefined): HTMLElement {
  return h(
    'div',
    { class: 'slot-actions' },
    h('button', {
      class: 'btn btn-small',
      text: 'Choose…',
      title: `Choose artwork for “${slot.label}”…`,
      attrs: { type: 'button' },
      on: { click: () => void ctx.commands.pickArtworkFor(slot.id) },
    }),
    asset
      ? h(
          'button',
          {
            class: 'btn btn-small btn-icon-only',
            title: 'Remove artwork',
            label: 'Remove artwork',
            attrs: { type: 'button' },
            on: { click: () => ctx.commands.removeArtwork(slot.id) },
          },
          h('span', { class: 'btn-icon', html: ICONS.trash }),
        )
      : null,
    slot.template
      ? h(
          'button',
          {
            class: 'btn btn-small',
            title: 'Render print template… (PNG, 300 dpi)',
            attrs: { type: 'button' },
            on: { click: () => void ctx.commands.renderTemplateFile(slot.id) },
          },
          h('span', { class: 'btn-icon', html: ICONS.template }),
          h('span', { class: 'btn-text', text: 'Template…' }),
        )
      : null,
  );
}

/** What the aspect badge says: the artwork's and the expected aspect ratios, and how the artwork is shown. */
function aspectWarning(slot: SlotDef, model: ModelDefinition, asset: Artwork, expected: number[]): string {
  const exp = expected.map((x) => formatNumber(x, 3)).join(' / ');
  let shown = 'its center is shown, cropped to fit. For an exact fit, design it on the print template (Template…)';
  if (slot.fitsArtwork) {
    shown = model.params.some((p) => p.id === 'fit')
      ? 'Artwork fit in the Model tab says whether it is cropped or stretched'
      : 'its center is shown, cropped to fit the screen';
  }
  return `The artwork's aspect ratio (${formatNumber(asset.width / asset.height, 3)}) differs from the expected one (${exp}) by more than 3%: ${shown}.`;
}

/** Takes an image file dropped directly onto a card, marking the card while files are dragged over it. */
function acceptCardDrops(cardEl: HTMLElement, onDrop: (file: File | undefined) => void): void {
  let depth = 0;
  cardEl.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) {
      return;
    }
    e.preventDefault();
    depth += 1;
    cardEl.classList.add('drop-target');
  });
  cardEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  cardEl.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) {
      cardEl.classList.remove('drop-target');
    }
  });
  cardEl.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    depth = 0;
    cardEl.classList.remove('drop-target');
    onDrop(
      Array.from(e.dataTransfer?.files ?? []).find((f) => f.type.startsWith('image/') || IMAGE_EXTENSION.test(f.name)),
    );
  });
}

export function createArtworkPanel(ctx: AppContext): { el: HTMLElement } {
  const el = h('div', { class: 'panel panel-artwork' });
  /** Re-checked on params changes (template size may depend on dimensions). */
  let warnUpdaters: (() => void)[] = [];

  const card = (slot: SlotDef, modelId: string): HTMLElement => {
    const s = ctx.store.state;
    const asset = s.artwork[modelId]?.[slot.id];
    const loading = ctx.loadingSlots.value.has(`${modelId}/${slot.id}`);
    const badge = aspectBadge();
    const thumb = slotThumb(asset, loading, badge);
    const cardEl = h(
      'div',
      { class: `slot-card${asset ? ' filled' : ''}`, attrs: { 'data-slot': slot.id } },
      thumb,
      h(
        'div',
        { class: 'slot-info' },
        h('div', { class: 'slot-name', text: slot.label }),
        slot.hint ? h('div', { class: 'slot-hint', text: slot.hint }) : null,
        fileLine(asset),
        slotActions(ctx, slot, asset),
      ),
    );

    // Aspect-ratio warning.
    const updateWarn = () => {
      if (!asset) {
        return;
      }
      const model = getModel(modelId);
      const params = completeParams(model, ctx.store.state.params[modelId]);
      const expected = expectedAspects(slot, params);
      const bad = aspectMismatch(asset.width, asset.height, expected);
      badge.hidden = !bad;
      cardEl.classList.toggle('warn', bad);
      if (bad) {
        badge.title = aspectWarning(slot, model, asset, expected);
      }
    };
    updateWarn();
    warnUpdaters.push(updateWarn);

    // An empty list makes assignArtwork show an "unsupported file" hint.
    acceptCardDrops(cardEl, (file) => void ctx.commands.assignArtwork(file ? [file] : [], [slot.id]));
    // Double-click on the thumbnail opens the file picker – a common shortcut in design tools.
    thumb.addEventListener('dblclick', () => void ctx.commands.pickArtworkFor(slot.id));
    return cardEl;
  };

  const refresh = () => {
    el.replaceChildren();
    warnUpdaters = [];
    const s = ctx.store.state;
    const model = getModel(s.modelId);
    if (model.slots.length === 0) {
      el.appendChild(h('p', { class: 'empty-state', text: 'This model has no artwork slots.' }));
      return;
    }
    // Mention print templates only when this model actually offers one (screens/devices do not).
    const hasTemplates = model.slots.some((sl) => Boolean(sl.template));
    el.appendChild(
      h('p', {
        class: 'panel-intro',
        text: hasTemplates
          ? 'Drop a file on a card or on the preview. A template is a 300 dpi PNG with trim and bleed guides.'
          : 'Drop a file on a card or on the preview.',
      }),
    );
    for (const slot of model.slots) {
      el.appendChild(card(slot, model.id));
    }
  };

  ctx.store.subscribe((e) => {
    if (hasAny(e, 'model', 'artwork')) {
      refresh();
    } else if (e.kinds.has('params')) {
      for (const u of warnUpdaters) {
        u();
      }
    }
  });
  ctx.loadingSlots.subscribe(() => refresh());
  refresh();
  return { el };
}
