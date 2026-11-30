/**
 * Keyboard shortcuts: ⌘ on macOS, Ctrl elsewhere.
 *  ⌘N / ⌘T new project tab · ⌘O open · ⌘S save · ⇧⌘S save as · ⌘W close the tab · ⌘E render · ⌘Z undo ·
 *  ⇧⌘Z redo (also Ctrl+Y off-mac) · 1–6 preset views.
 *  Next / previous tab: Ctrl+Tab / Ctrl+Shift+Tab and Ctrl+PageDown / Ctrl+PageUp everywhere (also on
 *  macOS, like its browsers), plus ⇧⌘] / ⇧⌘[ on macOS.
 */
import { isTextEditing } from '../dom.ts';
import { isMac } from '../../platform/system.ts';
import type { AppContext, Commands } from '../context.ts';
import { VIEW_PRESETS } from '../../scene/views.ts';

/** The code of a digit key 1–9 on the number row or the keypad, and its digit. */
const DIGIT_CODE = /^(?:Digit|Numpad)(?<digit>[1-9])$/u;
/** A key that types a digit 1–9. */
const DIGIT_KEY = /^(?<digit>[1-9])$/u;

/** A shortcut with ⌘ (Ctrl): `when` says whether it applies (else the key is left alone), `run` acts. */
interface ModShortcut {
  when?: (e: KeyboardEvent) => boolean;
  run: (a: Commands, e: KeyboardEvent) => void;
}

const newProject: ModShortcut = { run: (a) => void a.newProject() };

/** The shortcuts with ⌘ (Ctrl), by key. */
const MOD_SHORTCUTS = new Map<string, ModShortcut>([
  ['n', newProject],
  ['t', newProject],
  ['w', { run: (a) => void a.closeProject() }],
  ['o', { run: (a) => void a.openProject() }],
  ['s', { run: (a, e) => void (e.shiftKey ? a.saveProjectAs() : a.saveProject()) }],
  ['e', { run: (a) => void a.renderImage() }],
  [
    'z',
    {
      // Inside text fields keep the native text undo.
      when: (e) => !isTextEditing(e.target),
      run: (a, e) => {
        if (e.shiftKey) {
          a.redo();
        } else {
          a.undo();
        }
      },
    },
  ],
  ['y', { when: (e) => !isMac && !isTextEditing(e.target), run: (a) => a.redo() }],
]);

/** The step to the next (1) or previous (-1) project tab that the key asks for, or 0. */
function tabStep(e: KeyboardEvent): -1 | 0 | 1 {
  if (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Tab' || e.key === 'PageDown' || e.key === 'PageUp')) {
    return e.key === 'PageUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1;
  }
  if (isMac && e.metaKey && e.shiftKey && !e.altKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
    return e.code === 'BracketLeft' ? -1 : 1;
  }
  return 0;
}

/** The shortcut with ⌘ (Ctrl) that the key asks for and that applies now, if any. */
function modShortcut(e: KeyboardEvent): ModShortcut | undefined {
  const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey) {
    return undefined;
  }
  const shortcut = MOD_SHORTCUTS.get(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  return shortcut && (shortcut.when?.(e) ?? true) ? shortcut : undefined;
}

/** The index of the preset view a plain digit key asks for, or undefined. */
function viewIndex(e: KeyboardEvent): number | undefined {
  if (e.metaKey || e.ctrlKey || e.altKey || isTextEditing(e.target)) {
    return undefined;
  }
  // e.code keeps digits working on keyboard layouts where the number row needs Shift.
  const digit = (DIGIT_CODE.exec(e.code) ?? DIGIT_KEY.exec(e.key))?.groups?.digit;
  if (!digit) {
    return undefined;
  }
  const idx = Number(digit) - 1;
  return idx < VIEW_PRESETS.length ? idx : undefined;
}

export function installShortcuts(ctx: AppContext): () => void {
  const onKey = (e: KeyboardEvent) => {
    // Ignore keys already handled or composing text, and every key while a modal dialog is open.
    if (e.defaultPrevented || e.isComposing || document.querySelector('.modal-backdrop:not(.closing)')) {
      return;
    }
    const a = ctx.commands;
    const step = tabStep(e);
    if (step !== 0) {
      e.preventDefault();
      a.switchProject(step);
      return;
    }
    const shortcut = modShortcut(e);
    if (shortcut) {
      e.preventDefault();
      shortcut.run(a, e);
      return;
    }
    const view = viewIndex(e);
    if (view !== undefined) {
      e.preventDefault();
      a.setView(view);
    }
  };
  globalThis.addEventListener('keydown', onKey);
  return () => globalThis.removeEventListener('keydown', onKey);
}
