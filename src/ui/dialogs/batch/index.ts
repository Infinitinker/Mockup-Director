/**
 * The batch render dialog: the user chooses a mode and its files or views (setup.ts), starts the batch,
 * follows its progress, then writes the ZIP file where the user chooses. While it runs the stage belongs to
 * the batch (BatchHost, src/render/batch/), and Escape cancels instead of closing.
 */
import {
  runBatch,
  type BatchHost,
  type BatchItem,
  type BatchResult,
  type ItemNote,
} from '../../../render/batch/index.ts';
import { buildBatchItems } from '../../../render/batch/items.ts';
import { zipFileName } from '../../../render/fileNames.ts';
import type { ZipWriter } from '../../../render/zip.ts';
import { PROJECT_EXT, readProjectToRender } from '../../../project/format.ts';
import { saveBlob } from '../../../platform/files.ts';
import type { AppContext } from '../../context.ts';
import { append, type Child, h, nextFrame, nextId } from '../../dom.ts';
import { errorMessage, logShownError } from '../../errors.ts';
import { textButton } from '../../controls/buttons.ts';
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
import { type BatchOutcome, batchOutcome, type ZipWrite } from './outcome.ts';
import { createRunning, type RunningPhase } from './running.ts';
import { trapFocus } from '../focusTrap.ts';
import { log } from '../../../platform/log.ts';

let dialogOpen = false;

/** `writing`: the file dialog for the ZIP file is open. */
type Phase = 'setup' | 'running' | 'writing' | 'result';

/** The last run without its images. */
type RunResult = Omit<BatchResult, 'zip'>;

/** The dialog's elements: the phases fill its content and actions. */
interface DialogFrame {
  backdrop: HTMLElement;
  dialog: HTMLElement;
  content: HTMLElement;
  actions: HTMLElement;
}

function dialogFrame(): DialogFrame {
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
  return { backdrop, dialog, content, actions };
}

/** Shows the dialog, fading in, with the focus on its first enabled primary button, or else its first button. */
function showDialog({ backdrop, dialog, actions }: DialogFrame): void {
  document.body.appendChild(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('show'));
  (
    actions.querySelector<HTMLButtonElement>('.btn-primary:not(:disabled)') ??
    dialog.querySelector<HTMLElement>('button')
  )?.focus();
}

/** Removes the dialog, fading out, and gives the focus back to `prevFocus`. */
function removeDialog(backdrop: HTMLElement, prevFocus: HTMLElement | null): void {
  backdrop.classList.remove('show');
  backdrop.classList.add('closing');
  setTimeout(() => backdrop.remove(), 160);
  try {
    prevFocus?.focus();
  } catch (e) {
    log.warn('Cannot give the focus back after the batch dialog closed', e);
  }
}

/** The errors or warnings of a run, under `title`; null when there are none. */
function noteList(title: string, notes: ItemNote[], cls: string): HTMLElement | null {
  if (notes.length === 0) {
    return null;
  }
  const list = h('ul', { class: `batch-notes ${cls}` });
  for (const n of notes) {
    list.appendChild(h('li', {}, h('strong', { text: n.label }), h('span', { text: `: ${n.message}` })));
  }
  return h('div', { class: 'batch-notes-wrap' }, h('div', { class: 'ctl-label', text: title }), list);
}

/** What the result shows: the count, what became of the ZIP file, and the errors and warnings. */
function resultParts(r: RunResult, outcome: BatchOutcome): Child[] {
  return [
    h('p', { class: `batch-status${r.errors.length > 0 ? ' has-errors' : ''}`, text: outcome.count }),
    outcome.zip ? h('p', { class: 'batch-status', text: outcome.zip }) : null,
    r.done === 0 ? h('p', { class: 'ctl-note warn-note', text: 'No images were created.' }) : null,
    noteList(`Errors: ${r.errors.length}`, r.errors, 'is-error'),
    noteList(`Warnings: ${r.warnings.length}`, r.warnings, 'is-warning'),
  ];
}

/**
 * Fills the dialog's content with the result of the run `r`, whose ZIP file `write` became, and its actions with
 * Close, and Try again… after a failed write; no actions while the file dialog is open (`writing`).
 */
function showResult(
  { content, actions }: { content: HTMLElement; actions: HTMLElement },
  r: RunResult,
  write: ZipWrite | null,
  { writing, close, retry }: { writing: boolean; close: () => void; retry: () => void },
): void {
  const outcome = batchOutcome(r, write);
  content.replaceChildren();
  append(content, ...resultParts(r, outcome));
  if (writing) {
    actions.replaceChildren();
  } else if (outcome.retry) {
    actions.replaceChildren(textButton('Close', '', close), textButton('Try again…', 'btn-primary', retry));
  } else {
    actions.replaceChildren(textButton('Close', 'btn-primary', close));
  }
}

/**
 * The items to render with the current choice, with the stage taken for the batch; none when there are none, or
 * when another render runs (told).
 */
function beginItems(ctx: Pick<AppContext, 'store'>, choice: SetupChoice, host: BatchHost): BatchItem[] {
  const items = buildBatchItems(ctx.store.state, batchRequest(choice.mode, choice.slotId), readProjectToRender);
  if (items.length === 0) {
    return [];
  }
  if (!host.begin()) {
    notify.warning('Another render is running. Wait for it to finish.');
    return [];
  }
  return items;
}

/** Renders the batch's items, showing its progress in `running`, which can stop it; item errors are logged. */
function renderItems(
  items: BatchItem[],
  host: BatchHost,
  stage: AppContext['stage'],
  running: RunningPhase,
): Promise<BatchResult> {
  return runBatch(items, host, stage, {
    onProgress: (i, label) => running.setProgress(i, items.length, label),
    isCanceled: running.isCanceled,
    nextFrame,
    describeError: (label, e) => {
      logShownError(`Could not render the batch item ${label}`, e);
      return errorMessage(e);
    },
  });
}

/** Asks where to write the ZIP file, as Render image… does, and writes it; a failure is shown. */
async function saveZip(images: ZipWriter): Promise<ZipWrite> {
  try {
    const name = await saveBlob(images.finish(), zipFileName(), [{ name: 'ZIP', extensions: ['zip'] }]);
    if (name) {
      notify.success('ZIP file written', name);
    }
    return name ? { kind: 'written', name } : { kind: 'canceled' };
  } catch (e) {
    logShownError('Could not write the ZIP file', e);
    notify.error('Could not write the ZIP file', errorMessage(e));
    return { kind: 'failed' };
  }
}

/**
 * Adds dropped files to the lists of their kind and switches to the mode they belong to. When both kinds are
 * dropped, a file mode that is already shown stays; from "many views" the projects win. Returns false, with a
 * warning, when none of the files is supported.
 */
function takeDroppedFiles(choice: SetupChoice, files: File[]): boolean {
  const projects = files.filter(isProjectFile);
  const artwork = files.filter((f) => !isProjectFile(f) && isArtworkFile(f));
  if (projects.length === 0 && artwork.length === 0) {
    notify.warning(`These files are not supported. Drop artwork files or project files (.${PROJECT_EXT}).`);
    return false;
  }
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
  return true;
}

/** Takes files dropped onto the dialog while `accepts` is true, marking it as a drop target meanwhile. */
function acceptDrops(dialog: HTMLElement, accepts: () => boolean, onDrop: (files: File[]) => void): void {
  dialog.addEventListener('dragover', (e) => {
    if (!accepts()) {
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
    if (accepts()) {
      onDrop(Array.from(e.dataTransfer?.files ?? []));
    }
  });
}

/** Open the batch render dialog (no-op while it is already open). */
export function openBatchDialog(ctx: Pick<AppContext, 'store' | 'stage'>, host: BatchHost): void {
  if (dialogOpen) {
    return;
  }
  dialogOpen = true;

  const choice: SetupChoice = { mode: storedMode(), slotId: defaultSlot(ctx.store.state.modelId) };
  let phase: Phase = 'setup';
  /** The last run without its images, which `zip` holds until they are written or dropped. */
  let result: RunResult | null = null;
  let zip: ZipWriter | null = null;
  /** What became of the ZIP file; null until the file dialog has closed, and when nothing was rendered. */
  let write: ZipWrite | null = null;

  const prevFocus = document.activeElement as HTMLElement | null;
  const frame = dialogFrame();
  const { backdrop, dialog, content, actions } = frame;
  const running = createRunning(content, actions);

  const setup = createSetup({
    ctx,
    content,
    actions,
    choice,
    refresh: () => refresh(),
    close: () => close(),
    start: () => void start(),
  });

  const refresh = () => {
    if (phase === 'setup') {
      setup.refresh();
    } else if (phase === 'running') {
      running.show();
    } else if (result) {
      showResult({ content, actions }, result, write, {
        writing: phase === 'writing',
        close,
        retry: () => void writeZip(),
      });
    }
  };

  const start = async () => {
    if (phase !== 'setup') {
      return;
    }
    const items = beginItems(ctx, choice, host);
    if (items.length === 0) {
      return;
    }
    try {
      phase = 'running';
      running.reset();
      write = null;
      running.setProgress(0, items.length, items[0].label);
      refresh();
      actions.querySelector('button')?.focus();
      ({ zip, ...result } = await renderItems(items, host, ctx.stage, running));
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
   * Writes the ZIP file where the user chooses. A canceled file dialog drops the images; after a failed write they
   * are kept for Try again….
   */
  const writeZip = async () => {
    const images = zip;
    if (!images || phase !== 'result') {
      return;
    }
    phase = 'writing';
    refresh();
    write = await saveZip(images);
    if (write.kind !== 'failed') {
      zip = null;
    }
    phase = 'result';
    refresh();
    actions.querySelector<HTMLButtonElement>('.btn-primary')?.focus();
  };

  acceptDrops(
    dialog,
    () => phase === 'setup',
    (files) => {
      if (takeDroppedFiles(choice, files)) {
        refresh();
      }
    },
  );

  /**
   * Escape closes the setup and the result, and asks a running batch to stop. While the file dialog is open, and
   * after a failed write, it does nothing: the user chooses Try again… or Close.
   */
  const onEscape = () => {
    if (phase === 'setup' || (phase === 'result' && result && batchOutcome(result, write).escapeCloses)) {
      close();
    } else if (phase === 'running') {
      running.cancel();
    }
  };

  // Open and close.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onEscape();
    } else if (e.key === 'Tab') {
      trapFocus(dialog, e, (x) => !x.hasAttribute('disabled') && x.tabIndex !== -1);
    }
  };

  function close(): void {
    if (phase === 'running' || phase === 'writing') {
      return;
    }
    document.removeEventListener('keydown', onKey);
    zip = null; // release the encoded images
    result = null;
    dialogOpen = false;
    removeDialog(backdrop, prevFocus);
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
  showDialog(frame);
}
