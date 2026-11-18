/**
 * The artwork commands: loading artwork files into the model's slots (empty slots first, as long as the project stays
 * within the size a project file can hold), choosing a file for one slot, removing artwork, and rendering a slot's
 * print template.
 */
import type { ModelDefinition } from '../../../core/types/model.ts';
import type { Artwork, ArtworkMap, ProjectState } from '../../../core/types/project.ts';
import { disposeArtwork, loadArtworkFile } from '../../../core/images.ts';
import { getModel } from '../../../models/registry.ts';
import { completeParams } from '../../../models/params.ts';
import { checkArtworkFits } from '../../../project/format.ts';
import { renderTemplateDetailed } from '../../../render/templates/index.ts';
import { templateFileName } from '../../../render/fileNames.ts';
import { pickFiles, saveBlob } from '../../../platform/files.ts';
import type { CommandContext, Commands } from '../../context.ts';
import { errorMessage, logShownError } from '../../errors.ts';
import { notify } from '../../toast.ts';

type ArtworkCommands = Pick<Commands, 'assignArtwork' | 'pickArtworkFor' | 'removeArtwork' | 'renderTemplateFile'>;

/** A file to decode for a slot, and what the slot held when the command started. */
interface SlotFile {
  slotId: string;
  file: File;
  was: Artwork | undefined;
}

/** A decoded file for a slot. */
interface LoadedFile extends SlotFile {
  art: Artwork;
}

/** Shows an error toast with the title `title` and the message of `e`, and logs it. */
function showFailure(title: string, e: unknown): void {
  logShownError(title, e);
  notify.error(title, errorMessage(e));
}

/**
 * Marks slots (`modelId/slotId`) as loading in `loadingSlots` while commands decode files for them; a slot stays
 * marked while any command counts it.
 */
function slotLoading(loadingSlots: CommandContext['loadingSlots']): {
  start: (keys: string[]) => void;
  end: (keys: string[]) => void;
} {
  /** How many running commands mark each slot as loading. */
  const loadingCounts = new Map<string, number>();
  /** Adds `step` to the count of each slot and publishes the slots that are loading. */
  const countLoading = (keys: string[], step: 1 | -1) => {
    for (const k of keys) {
      const count = (loadingCounts.get(k) ?? 0) + step;
      if (count > 0) {
        loadingCounts.set(k, count);
      } else {
        loadingCounts.delete(k);
      }
    }
    loadingSlots.set(new Set(loadingCounts.keys()));
  };
  return { start: (keys) => countLoading(keys, 1), end: (keys) => countLoading(keys, -1) };
}

/** False, with a warning, when there are no files or the model has no slots to put them in. */
function canTakeFiles(model: ModelDefinition, files: File[]): boolean {
  if (files.length === 0) {
    notify.warning('This file type is not supported. Choose an artwork file, such as PNG, JPEG or WebP.');
    return false;
  }
  if (model.slots.length === 0) {
    notify.warning('This model has no artwork slots. Choose a model that takes artwork.');
    return false;
  }
  return true;
}

/**
 * The slots that `count` files go to: the given slots that the model has, or else the empty slots first (in slot
 * order), then the filled ones from the primary slot on.
 */
function targetSlots(model: ModelDefinition, imgs: ArtworkMap[string], count: number, slotIds?: string[]): string[] {
  if (slotIds) {
    return slotIds.filter((id) => model.slots.some((s) => s.id === id)).slice(0, count);
  }
  const empty = model.slots.filter((s) => !imgs[s.id]).map((s) => s.id);
  const filled = model.slots.filter((s) => Boolean(imgs[s.id])).map((s) => s.id);
  return [...empty, ...filled].slice(0, count);
}

/**
 * Pairs the files with the slots they go to, and with what each slot holds now: one that holds something else once
 * the files are decoded is left as it is then. Files beyond the slots are skipped, with a note.
 */
function slotFiles(model: ModelDefinition, imgs: ArtworkMap[string], files: File[], slotIds?: string[]): SlotFile[] {
  const targets = targetSlots(model, imgs, files.length, slotIds);
  if (files.length > targets.length) {
    notify.info(`Skipped files: ${files.length - targets.length}. The model has no more slots for them.`);
  }
  return targets.map((slotId, i) => ({ slotId, file: files[i], was: imgs[slotId] }));
}

/** Decodes the files one after another, so that only one full-size image is in memory at once; failures are shown. */
async function decodeFiles(pairs: SlotFile[]): Promise<LoadedFile[]> {
  const loaded: LoadedFile[] = [];
  for (const pair of pairs) {
    try {
      loaded.push({ ...pair, art: await loadArtworkFile(pair.file) });
    } catch (e) {
      showFailure(`Could not load “${pair.file.name}”`, e);
    }
  }
  return loaded;
}

/**
 * The decoded artwork that goes into the tab's state `target`, by slot. Artwork for a slot that holds something else
 * by now, or that would make the project too big (shown), is disposed.
 */
function fittingArtwork(target: ProjectState, modelId: string, loaded: LoadedFile[]): Record<string, Artwork> {
  // Decided on the tab's state as it is, so that the tab is shown only when artwork goes in.
  const own = { ...(target.artwork[modelId] ?? {}) };
  const artwork: ArtworkMap = { ...target.artwork, [modelId]: own };
  const added: Record<string, Artwork> = {};
  for (const { slotId, file, was, art } of loaded) {
    if (target.artwork[modelId]?.[slotId] !== was) {
      disposeArtwork(art);
      continue;
    }
    try {
      checkArtworkFits(artwork, modelId, slotId, art);
    } catch (e) {
      disposeArtwork(art);
      showFailure(`Could not add “${file.name}”`, e);
      continue;
    }
    own[slotId] = art;
    added[slotId] = art;
  }
  return added;
}

/**
 * The artwork commands; the slots being decoded are marked in `loadingSlots`. A slot whose artwork changes while
 * a command decodes files for it (another drop or Choose… finished first) keeps that artwork.
 */
export function createArtworkCommands({
  store,
  tabs,
  loadingSlots,
}: Pick<CommandContext, 'store' | 'tabs' | 'loadingSlots'>): ArtworkCommands {
  const loading = slotLoading(loadingSlots);

  /** Puts the artwork into the model's slots in the tab `tabId`, shown, as one undo step. */
  const putArtwork = (tabId: string, model: ModelDefinition, added: Record<string, Artwork>) => {
    tabs.activate(tabId);
    store.endBurst();
    store.update(['artwork'], (s) => {
      s.artwork[model.id] = { ...(s.artwork[model.id] ?? {}), ...added };
    });
    store.endBurst();
    if (model.id !== store.state.modelId) {
      notify.info(`Artwork assigned to “${model.name}”`);
    }
  };

  const commands: ArtworkCommands = {
    async assignArtwork(files, slotIds) {
      const model = getModel(store.state.modelId);
      if (!canTakeFiles(model, files)) {
        return;
      }
      const pairs = slotFiles(model, store.state.artwork[model.id] ?? {}, files, slotIds);
      // Decoding takes a while: the artwork belongs to this tab, even if another one is shown by then.
      const tabId = tabs.activeId;
      const keys = pairs.map((p) => `${model.id}/${p.slotId}`);
      loading.start(keys);
      try {
        const loaded = await decodeFiles(pairs);
        if (loaded.length === 0) {
          return;
        }
        const target = tabs.state(tabId);
        if (!target) {
          // The tab was closed meanwhile.
          for (const { art } of loaded) {
            disposeArtwork(art);
          }
          return;
        }
        const added = fittingArtwork(target, model.id, loaded);
        if (Object.keys(added).length > 0) {
          putArtwork(tabId, model, added);
        }
      } finally {
        loading.end(keys);
      }
    },

    async pickArtworkFor(slotId) {
      try {
        const files = await pickFiles('image/*');
        if (files.length > 0) {
          await commands.assignArtwork(files.slice(0, 1), [slotId]);
        }
      } catch (e) {
        logShownError('Could not pick the file', e);
        notify.error('Could not pick the file', errorMessage(e));
      }
    },

    removeArtwork(slotId) {
      const id = store.state.modelId;
      store.endBurst();
      store.update(['artwork'], (s) => {
        const m = { ...(s.artwork[id] ?? {}) };
        delete m[slotId];
        s.artwork[id] = m;
      });
      store.endBurst();
    },

    async renderTemplateFile(slotId) {
      try {
        const s = store.state;
        const model = getModel(s.modelId);
        const slot = model.slots.find((x) => x.id === slotId);
        if (!slot) {
          return;
        }
        const params = completeParams(model, s.params[model.id]);
        const res = await renderTemplateDetailed(slot, 300, params);
        if (!res) {
          notify.warning('This slot has no print template.');
          return;
        }
        // The name carries the dpi the template was rendered at: very large templates get less.
        const name = templateFileName(model.id, slot, res.dpi, params);
        const saved = await saveBlob(res.blob, name, [{ name: 'PNG', extensions: ['png'] }]);
        if (saved) {
          notify.success('Print template rendered', saved);
        }
      } catch (e) {
        logShownError('The print template could not be rendered', e);
        notify.error('The print template could not be rendered', errorMessage(e));
      }
    },
  };
  return commands;
}
