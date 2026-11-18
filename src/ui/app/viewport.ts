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

export function createViewportShell(): ViewportShell {
  const host = h('div', { class: 'stage-host' });
  const overlay = h('div', { class: 'drop-overlay', attrs: { 'aria-hidden': 'true' } });
  const bar = h('div', { class: 'viewbar glass', attrs: { role: 'toolbar' } });
  const hint = h('div', { class: 'viewport-hint' });
  const errorBox = h('div', { class: 'viewport-error', attrs: { role: 'alert', hidden: true } });
  const el = h('main', { class: 'viewport' }, host, hint, errorBox, bar, overlay);

  let ctx: AppContext | null = null;
  let controls: Control[] = [];

  const setCamera = (patch: Partial<CameraSettings>) => {
    if (!ctx) {
      return;
    }
    ctx.store.update(['camera'], (s) => {
      s.scene.camera = { ...s.scene.camera, ...patch };
    });
  };

  const refreshBar = () => {
    if (!ctx) {
      return;
    }
    const c = ctx;
    bar.setAttribute('aria-label', 'View');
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
    const reset = h(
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
    const proj = segmentedControl<CameraSettings['projection']>({
      compact: true,
      ariaLabel: 'Projection',
      options: [
        { value: 'perspective', label: '', icon: ICONS.perspective, title: 'Perspective' },
        { value: 'orthographic', label: '', icon: ICONS.ortho, title: 'Orthographic' },
      ],
      get: () => c.store.state.scene.camera.projection,
      set: (v) => setCamera({ projection: v }),
    });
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
    proj.el.title = 'Projection';
    bg.el.title = 'Preview background';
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
    overlay.replaceChildren(
      h(
        'div',
        { class: 'drop-card' },
        h('span', { class: 'drop-icon', html: ICONS.image }),
        h('div', { text: 'Drop artwork: it fills the empty slots of the model.' }),
      ),
    );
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
    if (!ctx) {
      return;
    }
    const files = Array.from(e.dataTransfer?.files ?? []);
    const project = files.find(isProjectFile);
    if (project) {
      void ctx.commands.openProject(project);
      return;
    }
    const artwork = files.filter(isImageFile);
    if (artwork.length > 0) {
      void ctx.commands.assignArtwork(artwork);
    }
  });

  return {
    el,
    host,
    mount(c: AppContext) {
      ctx = c;
      refreshBar();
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
