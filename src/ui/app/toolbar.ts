/**
 * Top toolbar (unified macOS-style title bar). The background is a Tauri drag region; the app's name
 * shows its version and license (brandTitle).
 */
import { h, shortcutLabel } from '../dom.ts';
import { ICONS, LOGO_SVG } from '../icons.ts';
import type { AppContext } from '../context.ts';
import { version } from '../../../package.json';

/** The tooltip of the app's name: its version, then its license and copyright. */
export function brandTitle(appVersion: string): string {
  return `Mockup Director ${appVersion}
Free software under the GPL-3.0-or-later. Copyright © 2026 Infinitinker.`;
}

export function createToolbar(ctx: AppContext): { el: HTMLElement } {
  // "deep": with current Tauri 2.x the whole header (incl. children such as the logo, separators and
  // gaps between buttons) drags the window; buttons/inputs are still excluded by Tauri's drag.js.
  // The per-child attributes below keep older drag.js versions (exact-target match) working too.
  const el = h('header', { class: 'toolbar', attrs: { 'data-tauri-drag-region': 'deep' } });
  const a = ctx.commands;

  const tbButton = (icon: string, text: string, title: string, onClick: () => void) =>
    h(
      'button',
      { class: 'tb-btn', title, label: title, attrs: { type: 'button' }, on: { click: onClick } },
      h('span', { class: 'btn-icon', html: icon }),
      h('span', { class: 'tb-text', text }),
    );

  const undoBtn = tbButton(ICONS.undo, 'Undo', `Undo (${shortcutLabel('Z')})`, () => a.undo());
  const redoBtn = tbButton(ICONS.redo, 'Redo', `Redo (${shortcutLabel('Z', { shift: true })})`, () => a.redo());
  const renderBtn = h(
    'button',
    {
      class: 'btn btn-primary tb-render',
      title: `Render image… (${shortcutLabel('E')})`,
      attrs: { type: 'button' },
      on: { click: () => void a.renderImage() },
    },
    h('span', { class: 'btn-icon', html: ICONS.render }),
    h('span', { class: 'btn-text', text: 'Render…' }),
  );
  el.append(
    h('div', { class: 'tb-traffic', attrs: { 'data-tauri-drag-region': true } }),
    h(
      'div',
      { class: 'tb-brand', title: brandTitle(version), attrs: { 'data-tauri-drag-region': true } },
      h('span', { class: 'tb-logo', html: LOGO_SVG, attrs: { 'data-tauri-drag-region': true } }),
      h('span', { class: 'tb-name', text: 'Mockup Director', attrs: { 'data-tauri-drag-region': true } }),
    ),
    h('div', { class: 'tb-sep', attrs: { 'data-tauri-drag-region': true } }),
    h(
      'div',
      { class: 'tb-group', attrs: { 'data-tauri-drag-region': true } },
      tbButton(ICONS.newDoc, 'New', `New project (${shortcutLabel('N')})`, () => void a.newProject()),
      tbButton(ICONS.open, 'Open…', `Open project… (${shortcutLabel('O')})`, () => void a.openProject()),
      tbButton(ICONS.save, 'Save', `Save project (${shortcutLabel('S')})`, () => void a.saveProject()),
      tbButton(
        ICONS.saveAs,
        'Save as…',
        `Save project as… (${shortcutLabel('S', { shift: true })})`,
        () => void a.saveProjectAs(),
      ),
    ),
    h('div', { class: 'tb-sep', attrs: { 'data-tauri-drag-region': true } }),
    h('div', { class: 'tb-group', attrs: { 'data-tauri-drag-region': true } }, undoBtn, redoBtn),
    h('div', { class: 'tb-flex', attrs: { 'data-tauri-drag-region': true } }),
    renderBtn,
  );

  const updateHistory = () => {
    undoBtn.disabled = !ctx.store.canUndo;
    redoBtn.disabled = !ctx.store.canRedo;
  };
  const updateBusy = (busy: boolean) => {
    renderBtn.disabled = busy;
    renderBtn.classList.toggle('busy', busy);
  };

  ctx.store.onHistoryChange(updateHistory);
  ctx.renderBusy.subscribe(updateBusy);
  updateHistory();
  updateBusy(ctx.renderBusy.value);
  return { el };
}
