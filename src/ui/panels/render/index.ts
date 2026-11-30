/**
 * The Render tab with its two render types:
 *  - Image: output size, margin, sizing mode, format, quality and background (the toolbar's
 *    Render button always renders this image) plus "Batch render…", which opens the batch
 *    dialog (src/ui/dialogs/batch/: many mockups with these settings → one ZIP); see image.ts;
 *  - Animation: its motion, size, GIF / WebP / MP4 options, its own Render button
 *    and a progress indicator with Cancel while the animation is rendered; see animation.ts.
 */
import type { AnimationFormat } from '../../../core/types/render.ts';
import { hasAny } from '../../../tabs/store.ts';
import { safeStorage } from '../../../platform/storage.ts';
import type { AppContext } from '../../context.ts';
import type { AddControl, Control } from '../../controls/index.ts';
import { segmentedControl } from '../../controls/segmented.ts';
import { h } from '../../dom.ts';
import { ICONS } from '../../icons.ts';
import { animationSections } from './animation.ts';
import { createAnimationProgress } from './animationProgress.ts';
import { animationOf } from './settings.ts';
import { animationDims, createAspectLock, imageDims } from './size.ts';
import { imageSections } from './image.ts';

const TYPE_KEY = 'mockup-director.ui.renderType';

/** The render type; its values are stored as `mockup-director.ui.renderType`. */
type RenderType = 'image' | 'animation';

/**
 * Disables a render button while any render runs (`busy`), and shows it busy, saying Rendering…, while its own render
 * runs; otherwise it says `idleText`.
 */
function showRendering(btn: HTMLButtonElement, busy: boolean, rendering: boolean, idleText: string): void {
  btn.disabled = busy;
  btn.classList.toggle('busy', rendering);
  const text = btn.querySelector('.btn-text');
  if (text) {
    text.textContent = rendering ? 'Rendering…' : idleText;
  }
}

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
      ariaLabel: 'Render type',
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
      ({ parts, animBtn } = animation);
    } else {
      const image = imageSections(ctx, imageTarget, lock, add);
      ({ parts, imageBtn, batchBtn } = image);
    }
    el.append(typeCtl.el, ...parts, progress.el);
    updateBusy(ctx.renderBusy.value);
    progress.update(ctx.animationProgress.value);
  };

  const updateBusy = (busy: boolean) => {
    const animating = busy && ctx.animationProgress.value !== null;
    if (imageBtn) {
      showRendering(imageBtn, busy, busy && !animating, 'Render image…');
    }
    if (batchBtn) {
      batchBtn.disabled = busy;
    }
    if (animBtn) {
      showRendering(animBtn, busy, animating, 'Render animation…');
    }
  };

  const syncAll = () => {
    for (const c of controls) {
      c.sync();
    }
  };
  ctx.store.subscribe((e) => {
    if (hasAny(e, 'render', 'scene')) {
      if (renderType === 'animation' && animationOf(ctx).format !== shownFormat) {
        refresh();
      }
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
