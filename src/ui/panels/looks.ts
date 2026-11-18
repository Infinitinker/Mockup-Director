/**
 * "Looks" tab: named looks – built-in and the user's own, loaded from and saved to a JSON file, with a
 * note when the stored looks could not be read and a warning when they cannot be saved.
 */
import type { Look } from '../../core/types/project.ts';
import { UserError } from '../../core/errors.ts';
import type { AppContext } from '../context.ts';
import { h, nextId } from '../dom.ts';
import { errorMessage, logShownError } from '../errors.ts';
import { ICONS } from '../icons.ts';
import { iconButton } from '../controls/buttons.ts';
import { section } from '../controls/section.ts';
import { confirmDialog, promptDialog } from '../dialogs/modal.ts';
import { notify } from '../toast.ts';
import { saveBlob, pickFiles } from '../../platform/files.ts';
import { log } from '../../platform/log.ts';
import { safeStorage } from '../../platform/storage.ts';
import {
  BUILTIN_LOOKS,
  LOOKS_FILE_NAME,
  LooksError,
  type LooksSaver,
  MAX_LOOK_NAME,
  NOT_A_LOOKS_FILE,
  applyLook,
  createLooksSaver,
  loadLooks,
  lookFromScene,
  parseLooksFile,
  type StoredLooksState,
  toLooksFile,
  uniqueName,
} from '../../project/looks.ts';

/** What the Looks tab says when the stored looks are damaged. */
const STORED_LOOKS_DAMAGED =
  'Your saved looks are damaged and could not be read. Until you delete them, looks you save here are not kept after Mockup Director closes: save your looks to a file to keep them.';

/** What the Looks tab says when the stored looks come from a newer version. */
const STORED_LOOKS_NEWER =
  'Your saved looks come from a newer Mockup Director: update Mockup Director to use them. Until then, looks you save here are not kept after Mockup Director closes: save your looks to a file to keep them.';

/** The valid looks of a chosen looks file. Throws a UserError when the file cannot be read. */
async function readLooksFile(f: File): Promise<Look[]> {
  let text: string;
  try {
    text = await f.text();
  } catch (e) {
    throw new UserError(
      'The file could not be read: it may have been moved, deleted or locked. Check that it still exists and can be opened, then load it again.',
      { cause: e },
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new LooksError(NOT_A_LOOKS_FILE, { cause: e });
  }
  return parseLooksFile(json);
}

function swatch(look: Look['scene']): HTMLElement {
  const b = look.background;
  const bg = { gradient: `linear-gradient(180deg, ${b.color}, ${b.color2})`, color: b.color, transparent: '' }[b.mode];
  return h('span', {
    class: `look-swatch${b.mode === 'transparent' ? ' checkerboard' : ''}`,
    style: bg ? `background:${bg}` : undefined,
    attrs: { 'aria-hidden': 'true' },
  });
}

/** What the user is told when the stored looks could not be read; only damaged ones can be deleted, with `onDelete`. */
function storedNote(stored: StoredLooksState, onDelete: () => void): HTMLElement | null {
  if (stored === 'ok') {
    return null;
  }
  const note = h('p', {
    class: 'ctl-note warn-note',
    text: stored === 'newer' ? STORED_LOOKS_NEWER : STORED_LOOKS_DAMAGED,
  });
  if (stored === 'newer') {
    return note;
  }
  return h(
    'div',
    {},
    note,
    h(
      'div',
      { class: 'ctl-actions' },
      iconButton(ICONS.trash, 'Delete saved looks', onDelete, {
        cls: 'btn-small',
        text: 'Delete saved looks',
      }),
    ),
  );
}

/** Asks whether to delete the damaged stored looks and deletes them, telling how that went; true when asked to. */
async function deleteStoredLooks(saver: LooksSaver): Promise<boolean> {
  const ok = await confirmDialog({
    title: 'Delete the saved looks?',
    message: 'This cannot be undone. From then on, your looks are kept after Mockup Director closes.',
    okLabel: 'Delete',
    danger: true,
  });
  if (!ok) {
    return false;
  }
  // An explicit command: its failure is always reported, not only the first time.
  if (saver.replaceDamaged() === 'failed') {
    log.error('Could not delete the saved looks');
    notify.error(
      'Could not delete the saved looks',
      'The storage for looks is full or blocked. Save your looks to a file to keep them.',
    );
  } else {
    notify.success('Deleted the saved looks');
  }
  return true;
}

/** Asks for a new name for the user's look at `index` and gives it, made unique; resolves true when it did. */
async function renameLook(looks: Look[], index: number): Promise<boolean> {
  const v = await promptDialog({
    title: 'Rename look',
    label: 'Look name',
    value: looks[index].name,
    okLabel: 'Rename',
  });
  if (!v) {
    return false;
  }
  looks[index] = { ...looks[index], name: uniqueName(v, looks, index) };
  return true;
}

/** Asks whether to delete the user's look at `index` and deletes it; resolves true when it did. */
async function deleteLook(looks: Look[], index: number): Promise<boolean> {
  const ok = await confirmDialog({
    title: `Delete look “${looks[index].name}”?`,
    message: 'This cannot be undone.',
    okLabel: 'Delete',
    danger: true,
  });
  if (!ok) {
    return false;
  }
  looks.splice(index, 1);
  return true;
}

/** A look's row: the button that applies it, then `actions`. */
function lookRow(name: string, scene: Look['scene'], onApply: () => void, actions: HTMLElement[]): HTMLElement {
  const applyBtn = h(
    'button',
    {
      class: 'look-apply',
      title: 'Apply look',
      attrs: { type: 'button' },
      on: { click: onApply },
    },
    swatch(scene),
    h('span', { class: 'look-name', text: name }),
    scene.camera ? h('span', { class: 'look-tag', text: '+ camera' }) : null,
  );
  return h('li', { class: 'look-row' }, applyBtn, h('span', { class: 'look-actions' }, ...actions));
}

/** The Save current look section; `onSave` gets the name typed, trimmed, and whether to include the camera. */
function saveSection(onSave: (name: string, includeCamera: boolean) => void): HTMLElement {
  const nameId = nextId('pn');
  const camId = nextId('pc');
  const nameInput = h('input', {
    class: 'text-input',
    attrs: {
      id: nameId,
      type: 'text',
      maxlength: MAX_LOOK_NAME,
      placeholder: 'e.g. Bright studio – client X',
      autocomplete: 'off',
    },
  });
  const camInput = h('input', { attrs: { id: camId, type: 'checkbox' } });
  const save = () => onSave(nameInput.value.trim(), camInput.checked);
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      save();
    }
  });
  const saveButton = h(
    'button',
    { class: 'btn btn-primary btn-small', attrs: { type: 'button' }, on: { click: save } },
    h('span', { class: 'btn-icon', html: ICONS.plus }),
    h('span', { class: 'btn-text', text: 'Save look' }),
  );
  return section('looks.save', 'Save current look', [
    h(
      'div',
      { class: 'ctl' },
      h('label', { class: 'ctl-label', text: 'Look name', attrs: { for: nameId } }),
      nameInput,
    ),
    h('label', { class: 'check-row', attrs: { for: camId } }, camInput, h('span', { text: 'Also save the camera' })),
    h('div', { class: 'ctl-actions' }, saveButton),
  ]);
}

/**
 * The looks of the files, named apart from `looks` and from each other. Every file is read before any look is
 * taken, so a file that fails (shown) leaves the list as it was: then it resolves null.
 */
async function importLooks(files: File[], looks: Look[]): Promise<Look[] | null> {
  const imported: Look[] = [];
  for (const f of files) {
    try {
      for (const look of await readLooksFile(f)) {
        imported.push({ ...look, name: uniqueName(look.name, [...looks, ...imported]) });
      }
    } catch (e) {
      logShownError(`Could not load looks from ${f.name}`, e);
      notify.error('Could not load looks', `${f.name}: ${errorMessage(e)}`);
      return null;
    }
  }
  return imported;
}

/** Saves the user's looks to a looks file the user picks. */
async function saveLooksFile(looks: Look[]): Promise<void> {
  try {
    if (looks.length === 0) {
      notify.info('You have no saved looks yet. Save the current look first.');
      return;
    }
    const blob = new Blob([JSON.stringify(toLooksFile(looks), null, 2)], { type: 'application/json' });
    const saved = await saveBlob(blob, LOOKS_FILE_NAME, [{ name: 'JSON', extensions: ['json'] }]);
    if (saved) {
      notify.success('Saved', saved);
    }
  } catch (e) {
    logShownError('Could not save the looks file', e);
    notify.error('Could not save the looks file', errorMessage(e));
  }
}

export function createLooksPanel(ctx: AppContext): { el: HTMLElement } {
  const el = h('div', { class: 'panel panel-looks' });
  const user = loadLooks(safeStorage);
  const { looks } = user;

  const saver = createLooksSaver(user, safeStorage);
  // One warning while saving keeps failing, not one per change.
  const persist = () => {
    if (saver.save().warn) {
      log.warn('Could not save looks');
      notify.warning(
        'Could not save looks',
        'The storage for looks is full or blocked. Delete looks you no longer need, or save your looks to a file to keep them.',
      );
    }
  };
  /** Saves and shows the user's looks after a change. */
  const changed = () => {
    persist();
    refresh();
  };

  const apply = (look: Look['scene'], name: string) => {
    const kinds: ('scene' | 'camera')[] = look.camera ? ['scene', 'camera'] : ['scene'];
    ctx.store.update(kinds, (s) => {
      s.scene = applyLook(s.scene, look);
    });
    notify.success(`Applied look “${name}”`);
  };

  /** A row of the user's looks, which can be renamed and deleted. */
  const userRow = (look: Look, index: number) =>
    lookRow(look.name, look.scene, () => apply(look.scene, look.name), [
      iconButton(
        ICONS.pencil,
        'Rename…',
        async () => {
          if (await renameLook(looks, index)) {
            changed();
          }
        },
        { cls: 'btn-icon-only btn-ghost' },
      ),
      iconButton(
        ICONS.trash,
        'Delete',
        async () => {
          if (await deleteLook(looks, index)) {
            changed();
          }
        },
        { cls: 'btn-icon-only btn-ghost' },
      ),
    ]);

  const saveLook = (typed: string, includeCamera: boolean) => {
    const name = uniqueName(typed || 'My look', looks);
    looks.push(lookFromScene(name, ctx.store.state.scene, { includeCamera }));
    persist();
    notify.success(`Saved look “${name}”`);
    refresh();
  };

  /** The user's looks, or a note when there are none, with the buttons that load and save looks files. */
  const userSection = (note: HTMLElement | null) => {
    const userList = h('ul', { class: 'look-list', attrs: { role: 'list' } });
    looks.forEach((look, i) => {
      userList.appendChild(userRow(look, i));
    });
    const emptyState = note ? null : h('p', { class: 'empty-state small', text: 'You have no saved looks yet.' });
    return section('looks.user', 'My looks', [
      looks.length > 0 ? userList : emptyState,
      h(
        'div',
        { class: 'ctl-actions' },
        iconButton(ICONS.upload, 'Load looks from a JSON file…', () => void loadLooksFile(), {
          cls: 'btn-small',
          text: 'Load from file…',
        }),
        iconButton(ICONS.download, 'Save my looks to a JSON file…', () => void saveLooksFile(looks), {
          cls: 'btn-small',
          text: 'Save to file…',
        }),
      ),
    ]);
  };

  const refresh = () => {
    el.replaceChildren();
    const saveSec = saveSection(saveLook);
    const note = storedNote(user.stored, async () => {
      if (await deleteStoredLooks(saver)) {
        refresh();
      }
    });
    const userSec = userSection(note);
    const builtinList = h('ul', { class: 'look-list', attrs: { role: 'list' } });
    for (const look of BUILTIN_LOOKS) {
      builtinList.appendChild(lookRow(look.name, look.scene, () => apply(look.scene, look.name), []));
    }
    const builtinSection = section('looks.builtin', 'Built-in looks', [builtinList]);

    // Above every section, so a collapsed section never hides it.
    el.append(...(note ? [note] : []), saveSec, userSec, builtinSection);
  };

  const loadLooksFile = async () => {
    try {
      const files = await pickFiles('.json,application/json', { multiple: true });
      if (files.length === 0) {
        return;
      }
      const imported = await importLooks(files, looks);
      if (!imported) {
        return;
      }
      if (imported.length === 0) {
        notify.warning('No looks were found. Choose a looks file saved from the Looks tab.');
        return;
      }
      looks.push(...imported);
      persist();
      refresh();
      notify.success(`Loaded looks: ${imported.length}`);
    } catch (e) {
      logShownError('Could not load looks', e);
      notify.error('Could not load looks', errorMessage(e));
    }
  };

  refresh();
  return { el };
}
