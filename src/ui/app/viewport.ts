/**
 * Center viewport: the stage host, floating view bar and the file drop overlay.
 */
import { h } from '../dom.ts';
import { ICONS } from '../icons.ts';
import type { AppContext } from '../context.ts';
import { VIEW_PRESETS } from '../../scene/views.ts';
import { hasAny } from '../../tabs/store.ts';
import { isProjectFileName } from '../../project/format.ts';
import type { BackgroundSettings, CameraSettings } from '../../core/types/scene.ts';
import { applyCssBackground } from '../../scene/background.ts';
import type { Control } from '../controls/index.ts';
import { segmentedControl } from '../controls/segmented.ts';

interface ViewportShell {
  el: HTMLElement;
  /** Element the stage renders into. */
  host: HTMLElement;
  mount: (ctx: AppContext) => void;
  showError: (message: string) => void;
}

/** CSS background for the preview (also visible when the stage renders with alpha). */
function applyPreviewBackground(el: HTMLElement, bg: BackgroundSettings): void {
  // Same implementation as the stage wrapper and the image render (scene/background.ts), so the host
  // (visible only before the stage exists or when WebGL is unavailable) can never drift from them.
  el.classList.remove('checkerboard');
  applyCssBackground(el, bg);
}

/** The extensions of the image files the artwork takes, for files that come without a type. */
const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|gif|bmp|tiff?|avif|heic|svg)$/iu;

function isImageFile(f: File): boolean {
  return f.type.startsWith('image/') || IMAGE_EXTENSION.test(f.name);
}
function isProjectFile(f: File): boolean {
  return isProjectFileName(f.name);
}

/** The buttons of the preset views, numbered by their shortcut keys. */
function viewButtons(c: AppContext): HTMLElement {
  const views = h('div', { class: 'vb-group' });
  VIEW_PRESETS.forEach((v, i) => {
    views.appendChild(
      h('button', {
        class: 'vb-btn',
        text: v.label,
        title: `${v.label} (${i + 1})`,
        attrs: { type: 'button' },
        on: { click: () => c.commands.setView(i) },
      }),
    );
  });
  return views;
}

function resetButton(c: AppContext): HTMLElement {
  return h(
    'button',
    {
      class: 'vb-btn vb-icon',
      title: 'Reset view',
      label: 'Reset view',
      attrs: { type: 'button' },
      on: { click: () => c.commands.resetView() },
    },
    h('span', { class: 'btn-icon', html: ICONS.reset }),
  );
}

/** The camera's projection: perspective or orthographic. */
function projectionControl(c: AppContext): Control {
  const proj = segmentedControl<CameraSettings['projection']>({
    compact: true,
    ariaLabel: 'Projection',
    options: [
      { value: 'perspective', label: '', icon: ICONS.perspective, title: 'Perspective' },
      { value: 'orthographic', label: '', icon: ICONS.ortho, title: 'Orthographic' },
    ],
    get: () => c.store.state.scene.camera.projection,
    set: (v) =>
      c.store.update(['camera'], (s) => {
        s.scene.camera = { ...s.scene.camera, projection: v };
      }),
  });
  proj.el.title = 'Projection';
  return proj;
}

/** The background's mode, which the preview shows. */
function backgroundControl(c: AppContext): Control {
  const bg = segmentedControl<BackgroundSettings['mode']>({
    compact: true,
    ariaLabel: 'Preview background',
    options: [
      { value: 'transparent', label: '', icon: ICONS.checker, title: 'Transparent (checkerboard)' },
      { value: 'color', label: '', icon: ICONS.fill, title: 'Color' },
      { value: 'gradient', label: '', icon: ICONS.gradient, title: 'Gradient' },
    ],
    get: () => c.store.state.scene.background.mode,
    set: (v) =>
      c.store.update(['scene'], (s) => {
        s.scene.background.mode = v;
      }),
  });
  bg.el.title = 'Preview background';
  return bg;
}

/** What the drop overlay shows while files are dragged over the viewport. */
function dropCard(): HTMLElement {
  return h(
    'div',
    { class: 'drop-card' },
    h('span', { class: 'drop-icon', html: ICONS.image }),
    h('div', { text: 'Drop artwork: it fills the empty slots of the model.' }),
  );
}

/** Opens a dropped project file, or else puts the dropped image files into the model's slots. */
export function openDropped(ctx: Pick<AppContext, 'commands'>, files: File[]): void {
  const project = files.find(isProjectFile);
  if (project) {
    void ctx.commands.openProject(project);
    return;
  }
  const artwork = files.filter(isImageFile);
  if (artwork.length > 0) {
    void ctx.commands.assignArtwork(artwork);
  }
}

/** Takes files dropped on `el`, which has the class `dragging` while files are dragged over it. */
export function acceptFileDrops(el: HTMLElement, onDrop: (files: File[]) => void): void {
  let dragDepth = 0;
  const hasFiles = (e: DragEvent) =>
    e.dataTransfer !== null && Array.from(e.dataTransfer.types || []).includes('Files');
  el.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) {
      return;
    }
    e.preventDefault();
    dragDepth += 1;
    el.classList.add('dragging');
  });
  el.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) {
      return;
    }
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  el.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      el.classList.remove('dragging');
    }
  });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    el.classList.remove('dragging');
    onDrop(Array.from(e.dataTransfer?.files ?? []));
  });
}

export function createViewportShell(): ViewportShell {
  const host = h('div', { class: 'stage-host' });
  const overlay = h('div', { class: 'drop-overlay', attrs: { 'aria-hidden': 'true' } });
  const bar = h('div', { class: 'viewbar glass', attrs: { role: 'toolbar' } });
  const hint = h('div', { class: 'viewport-hint' });
  const errorBox = h('div', { class: 'viewport-error', attrs: { role: 'alert', hidden: true } });
  const el = h('main', { class: 'viewport' }, host, hint, errorBox, bar, overlay);

  let ctx: AppContext | null = null;
  let controls: Control[] = [];

  const refreshBar = (c: AppContext) => {
    bar.setAttribute('aria-label', 'View');
    const views = viewButtons(c);
    const reset = resetButton(c);
    const proj = projectionControl(c);
    const bg = backgroundControl(c);
    controls = [proj, bg];
    bar.append(
      views,
      h('div', { class: 'vb-sep' }),
      reset,
      h('div', { class: 'vb-sep' }),
      proj.el,
      h('div', { class: 'vb-sep' }),
      bg.el,
    );
    hint.textContent = 'Drag to orbit, Shift-drag to pan, scroll or pinch to zoom, and double-click to reset the view.';
    overlay.replaceChildren(dropCard());
  };

  const sync = () => {
    if (!ctx) {
      return;
    }
    for (const c of controls) {
      c.sync();
    }
    applyPreviewBackground(host, ctx.store.state.scene.background);
  };

  // Dropping artwork and project files on the viewport.
  acceptFileDrops(el, (files) => {
    if (ctx) {
      openDropped(ctx, files);
    }
  });

  return {
    el,
    host,
    mount(c: AppContext) {
      ctx = c;
      refreshBar(c);
      sync();
      c.store.subscribe((e) => {
        if (hasAny(e, 'scene', 'camera')) {
          sync();
        }
      });
    },
    showError(message: string) {
      errorBox.hidden = false;
      errorBox.textContent = message;
    },
  };
}
