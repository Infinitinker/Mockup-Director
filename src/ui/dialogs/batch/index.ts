/**
 * The batch render dialog: the user chooses a mode and its files or views (setup.ts), starts the batch,
 * follows its progress, then writes the ZIP file where the user chooses. While it runs the stage belongs to
 * the batch (BatchHost, src/render/batch/), and Escape cancels instead of closing.
 */
import { runBatch, type BatchHost, type BatchResult, type ItemNote } from '../../../render/batch/index.ts';
import { buildBatchItems } from '../../../render/batch/items.ts';
import { zipFileName } from '../../../render/fileNames.ts';
import type { ZipWriter } from '../../../render/zip.ts';
import { PROJECT_EXT, readProjectToRender } from '../../../project/format.ts';
import { saveBlob } from '../../../platform/files.ts';
import type { AppContext } from '../../context.ts';
import { append, h, nextFrame, nextId } from '../../dom.ts';
import { errorMessage, logShownError } from '../../errors.ts';
import { textButton } from '../../controls/buttons.ts';
import { createProgress } from '../../controls/progress.ts';
import { notify } from '../../toast.ts';
import {
  addUnique,
  batchRequest,
  defaultSlot,
  isArtworkFile,
  isProjectFile,
  selection,
  storeMode,
  storedMode,
} from './selection.ts';
import { createSetup, type SetupChoice } from './setup.ts';
import { batchOutcome, type ZipWrite } from './outcome.ts';
import { log } from '../../../platform/log.ts';

let dialogOpen = false;

/** `writing`: the file dialog for the ZIP file is open. */
type Phase = 'setup' | 'running' | 'writing' | 'result';

/** Open the batch render dialog (no-op while it is already open). */
export function openBatchDialog(ctx: Pick<AppContext, 'store' | 'stage'>, host: BatchHost): void {
  if (dialogOpen) {
    return;
  }
  dialogOpen = true;

  const choice: SetupChoice = { mode: storedMode(), slotId: defaultSlot(ctx.store.state.modelId) };
  let phase: Phase = 'setup';
  let cancelRequested = false;
  /** The last run without its images, which `zip` holds until they are written or dropped. */
  let result: Omit<BatchResult, 'zip'> | null = null;
  let zip: ZipWriter | null = null;
  /** What became of the ZIP file; null until the file dialog has closed, and when nothing was rendered. */
  let write: ZipWrite | null = null;

  const prevFocus = document.activeElement as HTMLElement | null;
  const titleId = nextId('batch-title');
  const content = h('div', { class: 'batch-content' });
  const actions = h('div', { class: 'dialog-actions' });
  const dialog = h(
    'div',
    { class: 'dialog dialog-batch', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId } },
    h('h2', { class: 'dialog-title', text: 'Batch render', attrs: { id: titleId } }),
    content,
    actions,
  );
  const backdrop = h('div', { class: 'modal-backdrop' }, dialog);

  // The progress, updated in place while running.
  const progress = createProgress({ className: 'batch-progress', textClassName: 'batch-progress-text' });
  const stoppingNote = h('p', { class: 'ctl-note', text: 'Stopping after the current item…', attrs: { hidden: true } });

  const setProgress = (index: number, total: number, label: string) =>
    progress.set(index / total, `${index + 1} / ${total}: ${label}`);

  const setup = createSetup({
    ctx,
    content,
    actions,
    choice,
    refresh: () => refresh(),
    close: () => close(),
    start: () => void start(),
  });

  const showRunning = () => {
    stoppingNote.hidden = !cancelRequested;
    content.replaceChildren(progress.el, stoppingNote);
    const cancel = textButton('Cancel', '', () => {
      cancelRequested = true;
      cancel.disabled = true;
      stoppingNote.hidden = false;
    });
    cancel.disabled = cancelRequested;
    actions.replaceChildren(cancel);
  };

  const noteList = (title: string, notes: ItemNote[], cls: string): HTMLElement | null => {
    if (notes.length === 0) {
      return null;
    }
    const list = h('ul', { class: `batch-notes ${cls}` });
    for (const n of notes) {
      list.appendChild(h('li', {}, h('strong', { text: n.label }), h('span', { text: `: ${n.message}` })));
    }
    return h('div', { class: 'batch-notes-wrap' }, h('div', { class: 'ctl-label', text: title }), list);
  };

  const showResult = () => {
    const r = result;
    if (!r) {
      return;
    }
    const outcome = batchOutcome(r, write);
    content.replaceChildren();
    append(
      content,
      h('p', { class: `batch-status${r.errors.length > 0 ? ' has-errors' : ''}`, text: outcome.count }),
      outcome.zip ? h('p', { class: 'batch-status', text: outcome.zip }) : null,
      r.done === 0 ? h('p', { class: 'ctl-note warn-note', text: 'No images were created.' }) : null,
      noteList(`Errors: ${r.errors.length}`, r.errors, 'is-error'),
      noteList(`Warnings: ${r.warnings.length}`, r.warnings, 'is-warning'),
    );
    if (phase === 'writing') {
      actions.replaceChildren();
    } else if (outcome.retry) {
      actions.replaceChildren(
        textButton('Close', '', close),
        textButton('Try again…', 'btn-primary', () => void writeZip()),
      );
    } else {
      actions.replaceChildren(textButton('Close', 'btn-primary', close));
    }
  };

  const refresh = () => {
    if (phase === 'setup') {
      setup.refresh();
    } else if (phase === 'running') {
      showRunning();
    } else {
      showResult();
    }
  };

  const start = async () => {
    if (phase !== 'setup') {
      return;
    }
    const items = buildBatchItems(ctx.store.state, batchRequest(choice.mode, choice.slotId), readProjectToRender);
    if (items.length === 0) {
      return;
    }
    if (!host.begin()) {
      notify.warning('Another render is running. Wait for it to finish.');
      return;
    }
    try {
      phase = 'running';
      cancelRequested = false;
      write = null;
      setProgress(0, items.length, items[0].label);
      refresh();
      actions.querySelector('button')?.focus();
      ({ zip, ...result } = await runBatch(items, host, ctx.stage, {
        onProgress: (i, label) => setProgress(i, items.length, label),
        isCanceled: () => cancelRequested,
        nextFrame,
        describeError: (label, e) => {
          logShownError(`Could not render the batch item ${label}`, e);
          return errorMessage(e);
        },
      }));
    } catch (e) {
      // runBatch() reports item errors itself; this is an unexpected failure of the batch as a whole.
      logShownError('The batch could not be rendered', e);
      host.end(); // idempotent – runBatch() normally calls host.end() itself
      notify.error('The batch could not be rendered', errorMessage(e));
      result = null;
      phase = 'setup';
      refresh();
      return;
    }
    phase = 'result';
    if (result?.done) {
      await writeZip();
      return;
    }
    zip = null;
    refresh();
    actions.querySelector<HTMLButtonElement>('.btn-primary')?.focus();
  };

  /**
   * Asks where to write the ZIP file, as Render image… does, and writes it. A canceled file dialog drops
   * the images; after a failed write they are kept for Try again….
   */
  const writeZip = async () => {
    const images = zip;
    if (!images || phase !== 'result') {
      return;
    }
    phase = 'writing';
    refresh();
    try {
      const name = await saveBlob(images.finish(), zipFileName(), [{ name: 'ZIP', extensions: ['zip'] }]);
      write = name ? { kind: 'written', name } : { kind: 'canceled' };
      if (name) {
        notify.success('ZIP file written', name);
      }
    } catch (e) {
      logShownError('Could not write the ZIP file', e);
      notify.error('Could not write the ZIP file', errorMessage(e));
      write = { kind: 'failed' };
    }
    if (write.kind !== 'failed') {
      zip = null;
    }
    phase = 'result';
    refresh();
    actions.querySelector<HTMLButtonElement>('.btn-primary')?.focus();
  };

  // Drop files onto the dialog.
  dialog.addEventListener('dragover', (e) => {
    if (phase !== 'setup') {
      return;
    }
    e.preventDefault();
    dialog.classList.add('is-drop-target');
  });
  dialog.addEventListener('dragleave', (e) => {
    if (e.target === dialog) {
      dialog.classList.remove('is-drop-target');
    }
  });
  dialog.addEventListener('drop', (e) => {
    e.preventDefault();
    dialog.classList.remove('is-drop-target');
    if (phase !== 'setup') {
      return;
    }
    const files = Array.from(e.dataTransfer?.files ?? []);
    const projects = files.filter(isProjectFile);
    const artwork = files.filter((f) => !isProjectFile(f) && isArtworkFile(f));
    if (projects.length === 0 && artwork.length === 0) {
      notify.warning(`These files are not supported. Drop artwork files or project files (.${PROJECT_EXT}).`);
      return;
    }
    // Switch to the mode the dropped files belong to. When both kinds are dropped, a file mode that is
    // already shown stays; from "many views" the projects win.
    if (projects.length > 0) {
      selection.projectFiles = addUnique(selection.projectFiles, projects);
    }
    if (artwork.length > 0) {
      selection.artworkFiles = addUnique(selection.artworkFiles, artwork);
    }
    if (artwork.length === 0) {
      choice.mode = 'projects';
    } else if (projects.length === 0) {
      choice.mode = 'artwork';
    } else if (choice.mode === 'views') {
      choice.mode = 'projects';
    }
    storeMode(choice.mode);
    refresh();
  });

  // Open and close.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (phase === 'setup') {
        close();
      } else if (phase === 'result' && result && batchOutcome(result, write).escapeCloses) {
        close();
      } else if (phase === 'running' && !cancelRequested) {
        cancelRequested = true;
        showRunning();
      }
      // While the file dialog is open, and after a failed write, Escape does nothing: the user chooses
      // Try again… or Close.
    } else if (e.key === 'Tab') {
      const focusables = Array.from(dialog.querySelectorAll<HTMLElement>('button, input, select, textarea')).filter(
        (x) => !x.hasAttribute('disabled') && x.tabIndex !== -1,
      );
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      // Focus can fall back to <body> when a refresh removes the focused element – pull it back in.
      if (!dialog.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  function close(): void {
    if (phase === 'running' || phase === 'writing') {
      return;
    }
    document.removeEventListener('keydown', onKey);
    backdrop.classList.remove('show');
    backdrop.classList.add('closing');
    setTimeout(() => backdrop.remove(), 160);
    zip = null; // release the encoded images
    result = null;
    dialogOpen = false;
    try {
      prevFocus?.focus();
    } catch (e) {
      log.warn('Cannot give the focus back after the batch dialog closed', e);
    }
  }

  // On the document (not the backdrop) so Escape also works when nothing inside the dialog has focus.
  // Global shortcuts ignore keys while a .modal-backdrop is present (see app/shortcuts.ts).
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop && phase === 'setup') {
      close();
    }
  });
  refresh();
  document.body.appendChild(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('show'));
  (
    actions.querySelector<HTMLButtonElement>('.btn-primary:not(:disabled)') ??
    dialog.querySelector<HTMLElement>('button')
  )?.focus();
}
