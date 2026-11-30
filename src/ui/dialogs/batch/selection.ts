/**
 * What the batch dialog remembers: its mode between runs (localStorage), and the chosen files, views and slots
 * while the app runs; which dropped or picked files it takes, and the request it makes of them.
 */
import { getModel } from '../../../models/registry.ts';
import { VIEW_PRESETS } from '../../../scene/views.ts';
import { isProjectFileName } from '../../../project/format.ts';
import type { BatchMode, BatchRequest } from '../../../render/batch/items.ts';
import { safeStorage } from '../../../platform/storage.ts';

const MODE_KEY = 'mockup-director.ui.batchMode';
const ARTWORK_RE = /\.(?:png|jpe?g|webp|gif|svg|avif|heic|heif|bmp|tiff?)$/iu;

/** Selections survive closing and reopening the dialog while the app runs. */
export const selection = {
  artworkFiles: [] as File[],
  projectFiles: [] as File[],
  /** index 0 = current view, 1.. = VIEW_PRESETS[i - 1] */
  views: [true, ...VIEW_PRESETS.map(() => true)],
  ownSettings: false,
  /** modelId → last slot chosen in "many artwork files" mode */
  slots: new Map<string, string>(),
};

/** The mode last chosen, `artwork` when none was stored. */
export function storedMode(): BatchMode {
  const stored = safeStorage.get(MODE_KEY);
  return stored === 'views' || stored === 'projects' ? stored : 'artwork';
}

export function storeMode(mode: BatchMode): void {
  safeStorage.set(MODE_KEY, mode);
}

export const isArtworkFile = (f: File) => f.type.startsWith('image/') || ARTWORK_RE.test(f.name);
export const isProjectFile = (f: File) => isProjectFileName(f.name);
const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

/** `list` with those of `files` it does not hold yet (same name, size and date), in order; a new array. */
export function addUnique(list: File[], files: File[]): File[] {
  const seen = new Set(list.map(fileKey));
  const out = [...list];
  for (const f of files) {
    const k = fileKey(f);
    if (seen.has(k)) {
      continue;
    }
    seen.add(k);
    out.push(f);
  }
  return out;
}

/**
 * Adds the files it takes to the lists of their kind and returns the mode they belong to, coming from `mode`: when
 * both kinds come, a file mode stays, and from "many views" the projects win. Null when it takes none of the files.
 */
export function takeFiles(mode: BatchMode, files: File[]): BatchMode | null {
  const projects = files.filter(isProjectFile);
  const artwork = files.filter((f) => !isProjectFile(f) && isArtworkFile(f));
  if (projects.length === 0 && artwork.length === 0) {
    return null;
  }
  if (projects.length > 0) {
    selection.projectFiles = addUnique(selection.projectFiles, projects);
  }
  if (artwork.length > 0) {
    selection.artworkFiles = addUnique(selection.artworkFiles, artwork);
  }
  if (artwork.length === 0) {
    return 'projects';
  }
  if (projects.length === 0) {
    return 'artwork';
  }
  return mode === 'views' ? 'projects' : mode;
}

/** Default slot in "many artwork files" mode: the remembered one, else 'front' when present, else the first slot. */
export function defaultSlot(modelId: string): string {
  const model = getModel(modelId);
  const remembered = selection.slots.get(model.id);
  if (remembered && model.slots.some((s) => s.id === remembered)) {
    return remembered;
  }
  return model.slots.find((s) => s.id === 'front')?.id ?? model.slots[0]?.id ?? '';
}

/** What a batch in `mode` renders, from the selection; `slotId` is the slot that varies in "many artwork files" mode. */
export function batchRequest(mode: BatchMode, slotId: string): BatchRequest {
  switch (mode) {
    case 'artwork':
      return { mode, slotId, files: selection.artworkFiles };
    case 'views':
      return { mode, views: [...selection.views] };
    case 'projects':
      return { mode, files: selection.projectFiles, ownSettings: selection.ownSettings };
  }
}
