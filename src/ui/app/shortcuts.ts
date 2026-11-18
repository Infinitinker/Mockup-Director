/**
 * Keyboard shortcuts: ⌘ on macOS, Ctrl elsewhere.
 *  ⌘N / ⌘T new project tab · ⌘O open · ⌘S save · ⇧⌘S save as · ⌘W close the tab · ⌘E render · ⌘Z undo ·
 *  ⇧⌘Z redo (also Ctrl+Y off-mac) · 1–6 preset views.
 *  Next / previous tab: Ctrl+Tab / Ctrl+Shift+Tab and Ctrl+PageDown / Ctrl+PageUp everywhere (also on
 *  macOS, like its browsers), plus ⇧⌘] / ⇧⌘[ on macOS.
 */
import { isTextEditing } from '../dom.ts';
import { isMac } from '../../platform/system.ts';
import type { AppContext } from '../context.ts';
import { VIEW_PRESETS } from '../../scene/views.ts';

/** The code of a digit key 1–9 on the number row or the keypad, and its digit. */
const DIGIT_CODE = /^(?:Digit|Numpad)(?<digit>[1-9])$/u;
/** A key that types a digit 1–9. */
const DIGIT_KEY = /^(?<digit>[1-9])$/u;

export function installShortcuts(ctx: AppContext): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) {
      return;
    }
    // Ignore while a modal dialog is open.
    if (document.querySelector('.modal-backdrop:not(.closing)')) {
      return;
    }
    const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const a = ctx.commands;

    if (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Tab' || e.key === 'PageDown' || e.key === 'PageUp')) {
      e.preventDefault();
      a.switchProject(e.key === 'PageUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1);
      return;
    }
    if (isMac && e.metaKey && e.shiftKey && !e.altKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
      e.preventDefault();
      a.switchProject(e.code === 'BracketLeft' ? -1 : 1);
      return;
    }

    if (mod && !e.altKey) {
      switch (key) {
        case 'n':
        case 't':
          e.preventDefault();
          void a.newProject();
          return;
        case 'w':
          e.preventDefault();
          void a.closeProject();
          return;
        case 'o':
          e.preventDefault();
          void a.openProject();
          return;
        case 's':
          e.preventDefault();
          void (e.shiftKey ? a.saveProjectAs() : a.saveProject());
          return;
        case 'e':
          e.preventDefault();
          void a.renderImage();
          return;
        case 'z':
          // Inside text fields keep the native text undo.
          if (isTextEditing(e.target)) {
            return;
          }
          e.preventDefault();
          if (e.shiftKey) {
            a.redo();
          } else {
            a.undo();
          }
          return;
        case 'y':
          if (isMac || isTextEditing(e.target)) {
            return;
          }
          e.preventDefault();
          a.redo();
          return;
      }
      return;
    }

    if (!e.metaKey && !e.ctrlKey && !e.altKey && !isTextEditing(e.target)) {
      // e.code keeps digits working on keyboard layouts where the number row needs Shift.
      const digit = (DIGIT_CODE.exec(e.code) ?? DIGIT_KEY.exec(e.key))?.groups?.digit;
      if (digit) {
        const idx = Number(digit) - 1;
        if (idx < VIEW_PRESETS.length) {
          e.preventDefault();
          a.setView(idx);
        }
      }
    }
  };
  globalThis.addEventListener('keydown', onKey);
  return () => globalThis.removeEventListener('keydown', onKey);
}
