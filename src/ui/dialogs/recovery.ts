/**
 * The recovery dialog: the stored copies of the projects that were open but could not be reopened
 * (kept copies, ../../tabs/sessionRecords), one row each, where the user saves a copy to a project file
 * or deletes it, and opens one that Mockup Director closed while reopening. A copy the user does none of that to
 * is kept and offered again at the next start.
 */
import { saveBlob } from '../../platform/files.ts';
import { panelDialog } from './modal.ts';
import { append, clear, h } from '../dom.ts';
import { errorMessage, logShownError } from '../errors.ts';
import { PROJECT_FILE_FILTER } from '../../project/format.ts';
import {
  type InterruptedKeptCopy,
  type KeptCopy,
  keptCopyFileName,
  keptCopyFileText,
} from '../../tabs/sessionRecords.ts';

/** What the dialog asks the session to do with a copy. */
export interface CopyCommands {
  /** Removes a copy from the app's storage; rejects with a UserError when it stays stored. */
  forget: (id: string) => Promise<void>;
  /**
   * Opens an interrupted copy in a tab; artwork that cannot be decoded is left out and reported. Rejects only on
   * an unexpected failure, and the copy then stays offered.
   */
  open: (copy: InterruptedKeptCopy) => Promise<void>;
  /** Why a copy must not be saved to the file at `path`, named `name` (an open tab holds it), or null. */
  refuse: (path: string, name: string) => string | null;
}

/** Numbers the rows, so the ids their buttons refer to stay unique however often the dialog opens. */
let nextRowId = 0;

const REASON_TEXT: Record<KeptCopy['reason'], string> = {
  newer: 'From a newer Mockup Director',
  damaged: 'Damaged',
  interrupted: 'Mockup Director closed while reopening it',
};

/** Why the copy was not reopened, and when it was stored if its record says. */
function detailText(copy: KeptCopy): string {
  const reason = REASON_TEXT[copy.reason];
  if (copy.savedAt === null) {
    return reason;
  }
  const when = new Date(copy.savedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  return `${reason} – autosaved ${when}`;
}

/**
 * A small button of a row; its click handler runs the row's action. `describedBy` lists the ids of
 * the texts that say which copy it acts on (and what it does), for screen readers.
 */
function rowButton(
  label: string,
  describedBy: string,
  onClick: () => void,
  { danger = false }: { danger?: boolean } = {},
): HTMLButtonElement {
  return h('button', {
    class: danger ? 'btn btn-small btn-danger' : 'btn btn-small',
    text: label,
    attrs: { type: 'button', 'aria-describedby': describedBy },
    on: { click: onClick },
  });
}

/** One copy: its name, why it was not reopened, its buttons and what became of it. */
function copyRow(copy: KeptCopy, { forget, open, refuse }: CopyCommands): HTMLLIElement {
  const rowId = `recovery-copy-${nextRowId++}`;
  const nameId = `${rowId}-name`;
  const detailId = `${rowId}-detail`;
  const confirmId = `${rowId}-confirm`;
  const describedBy = `${nameId} ${detailId}`;
  const name = copy.name || 'Untitled';
  const actions = h('div', { class: 'recovery-actions' });
  const status = h('div', { class: 'recovery-status', attrs: { 'aria-live': 'polite' } });
  const row = h(
    'li',
    { class: 'recovery-row' },
    h(
      'div',
      { class: 'recovery-info' },
      h('div', { class: 'recovery-name', text: name, attrs: { id: nameId } }),
      h('div', { class: 'recovery-detail', text: detailText(copy), attrs: { id: detailId } }),
    ),
    actions,
    status,
  );

  const showStatus = (text: string, { detail, error = false }: { detail?: string; error?: boolean } = {}) => {
    clear(status);
    status.classList.toggle('is-error', error);
    append(status, h('div', { text }), detail ? h('div', { class: 'recovery-status-detail', text: detail }) : null);
  };
  const setBusy = (busy: boolean) => {
    for (const b of actions.querySelectorAll('button')) {
      b.disabled = busy;
    }
  };
  /** Leaves the row without buttons; focus moves to the dialog's own button. */
  const finish = (text: string) => {
    clear(actions);
    actions.classList.remove('is-confirming');
    showStatus(text);
    row.closest('.dialog')?.querySelector<HTMLButtonElement>('.dialog-actions .btn')?.focus();
  };

  const showChoices = (focus: 'open' | 'delete' | null = null) => {
    const openButton = copy.reason === 'interrupted' ? rowButton('Open', describedBy, () => void openCopy(copy)) : null;
    const save = rowButton('Save to file…', describedBy, () => void saveToFile());
    const del = rowButton('Delete…', describedBy, showConfirm);
    clear(actions);
    actions.classList.remove('is-confirming');
    append(actions, openButton, save, del);
    if (focus) {
      (focus === 'open' ? (openButton ?? save) : del).focus();
    }
  };
  const showConfirm = () => {
    clear(status);
    const question = h('span', {
      class: 'recovery-confirm',
      text: `Delete the copy of “${name}”? This cannot be undone.`,
      attrs: { id: confirmId },
    });
    const confirm = rowButton('Delete for good', confirmId, () => void deleteCopy(), { danger: true });
    clear(actions);
    actions.classList.add('is-confirming');
    append(
      actions,
      question,
      rowButton('Cancel', describedBy, () => showChoices('delete')),
      confirm,
    );
    confirm.focus();
  };

  const saveToFile = async () => {
    clear(status);
    setBusy(true);
    let saved: string | null;
    try {
      const blob = new Blob([keptCopyFileText(copy.record)], { type: 'application/json' });
      saved = await saveBlob(blob, keptCopyFileName(copy.name), [PROJECT_FILE_FILTER], {
        confirmed: true,
        refuse,
      });
    } catch (e) {
      setBusy(false);
      logShownError('Could not save the copy', e);
      showStatus('Could not save the copy', { detail: errorMessage(e), error: true });
      return;
    }
    if (!saved) {
      setBusy(false);
      return;
    }
    try {
      await forget(copy.id);
    } catch (e) {
      setBusy(false);
      logShownError('Saved a copy, but could not remove it', e);
      showStatus(`Saved as “${saved}”, but the copy could not be removed`, { detail: errorMessage(e), error: true });
      return;
    }
    finish(`Saved as “${saved}”.`);
  };

  const openCopy = async (interrupted: InterruptedKeptCopy) => {
    clear(status);
    setBusy(true);
    try {
      await open(interrupted);
    } catch (e) {
      showChoices('open');
      logShownError('Could not open the copy', e);
      showStatus('Could not open the copy', { detail: errorMessage(e), error: true });
      return;
    }
    finish('Opened in a tab.');
  };

  const deleteCopy = async () => {
    setBusy(true);
    try {
      await forget(copy.id);
    } catch (e) {
      showChoices('delete');
      logShownError('Could not delete the copy', e);
      showStatus('Could not delete the copy', { detail: errorMessage(e), error: true });
      return;
    }
    finish('Deleted.');
  };

  showChoices();
  return row;
}

/**
 * Shows the copies that could not be reopened, each with Save to file… and Delete…, and Open for those
 * Mockup Director closed while reopening; `commands.forget` removes a copy from the app's storage once it was
 * saved or deleted, `commands.open` opens one in a tab. Resolves when the dialog is closed.
 */
export function openRecoveryDialog(copies: readonly KeptCopy[], commands: CopyCommands): Promise<void> {
  return panelDialog({
    title: 'Some projects that were open could not be reopened',
    message:
      'Mockup Director keeps a copy of each. Save a copy to a file to keep it, or delete it. The ones Mockup Director closed while reopening can also be opened here, in a tab. The copies you leave are kept and offered again at the next start. The ones from a newer Mockup Director open once you update it.',
    body: h('ul', { class: 'recovery-list' }, ...copies.map((c) => copyRow(c, commands))),
    closeLabel: 'Close',
    className: 'dialog-recovery',
  });
}
