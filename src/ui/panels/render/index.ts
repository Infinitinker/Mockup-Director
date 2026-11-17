/**
 * The Render tab with its two render types:
 *  - Image: output size, margin, sizing mode, format, quality and background (the toolbar's
 *    Export button always exports this image) plus "Batch export…", which opens the batch
 *    export dialog (src/ui/dialogs/batch/: many mockups with these settings → one ZIP); see image.ts;
 *  - Animation: turntable motion, size, GIF / WebP / MP4 options, its own Export button
 *    and a progress indicator with Cancel while the animation is rendered; see animation.ts.
 */
import type { AnimationFormat } from '../../../core/types/render';
import { hasAny } from '../../../documents/store';
import { safeStorage } from '../../../platform/storage';
import type { AppContext } from '../../context';
import type { AddControl, Control } from '../../controls';
import { segmentedControl } from '../../controls/segmented';
import { h } from '../../dom';
import { ICONS } from '../../icons';
import { animationSections } from './animation';
import { createAnimationProgress } from './animationProgress';
import { animationOf } from './settings';
import { animationDims, createAspectLock, imageDims } from './size';
import { imageSections } from './image';

const TYPE_KEY = 'mockup-director.ui.renderType';

/** The render type; its values are stored as `mockup-director.ui.renderType`. */
type RenderType = 'image' | 'animation';

export function createRenderPanel(ctx: AppContext): { el: HTMLElement } {
  const el = h('div', { class: 'panel panel-render' });
  let controls: Control[] = [];
  const lock = createAspectLock();
  let renderType: RenderType = safeStorage.get(TYPE_KEY) === 'animation' ? 'animation' : 'image';
  let imageBtn: HTMLButtonElement | null = null;
  let animBtn: HTMLButtonElement | null = null;
  let batchBtn: HTMLButtonElement | null = null;
  /** Format the animation controls were built for (limits such as the fps range depend on it). */
  let shownFormat: AnimationFormat | null = null;

  const imageTarget = imageDims(ctx);
  const animTarget = animationDims(ctx);
  const progress = createAnimationProgress(ctx);

  const refresh = () => {
    el.replaceChildren();
    controls = [];
    imageBtn = null;
    animBtn = null;
    batchBtn = null;
    const add: AddControl = (c) => {
      controls.push(c);
      return c;
    };

    const typeCtl = segmentedControl<RenderType>({
      ariaLabel: 'Export type',
      compact: true,
      options: [
        { value: 'image', label: 'Image', icon: ICONS.image },
        { value: 'animation', label: 'Animation', icon: ICONS.reset },
      ],
      get: () => renderType,
      set: (v) => {
        renderType = v;
        safeStorage.set(TYPE_KEY, v);
        refresh();
        syncAll();
      },
    });
    typeCtl.el.classList.add('render-type');

    let parts: HTMLElement[];
    if (renderType === 'animation') {
      shownFormat = animationOf(ctx).format;
      const animation = animationSections(ctx, animTarget, lock, add);
      parts = animation.parts;
      animBtn = animation.animBtn;
    } else {
      const image = imageSections(ctx, imageTarget, lock, add);
      parts = image.parts;
      imageBtn = image.imageBtn;
      batchBtn = image.batchBtn;
    }
    el.append(typeCtl.el, ...parts, progress.el);
    updateBusy(ctx.renderBusy.value);
    progress.update(ctx.animationProgress.value);
  };

  const updateBusy = (busy: boolean) => {
    const animating = busy && ctx.animationProgress.value !== null;
    if (imageBtn) {
      imageBtn.disabled = busy;
      imageBtn.classList.toggle('busy', busy && !animating);
      const text = imageBtn.querySelector('.btn-text');
      if (text) text.textContent = busy && !animating ? 'Exporting…' : 'Export image…';
    }
    if (batchBtn) batchBtn.disabled = busy;
    if (animBtn) {
      animBtn.disabled = busy;
      animBtn.classList.toggle('busy', animating);
      const text = animBtn.querySelector('.btn-text');
      if (text) text.textContent = animating ? 'Exporting…' : 'Export animation…';
    }
  };

  const syncAll = () =>
    controls.forEach((c) => {
      c.sync();
    });
  ctx.store.subscribe((e) => {
    if (hasAny(e, 'render', 'scene')) {
      if (renderType === 'animation' && animationOf(ctx).format !== shownFormat) refresh();
      syncAll();
    }
  });
  ctx.renderBusy.subscribe(updateBusy);
  ctx.animationProgress.subscribe((p) => {
    progress.update(p);
    updateBusy(ctx.renderBusy.value);
  });
  refresh();
  syncAll();
  return { el };
}
