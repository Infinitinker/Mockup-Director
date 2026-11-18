/**
 * File I/O that works both in the Tauri v2 desktop shell and in a browser (dev mode / web preview).
 *
 * Desktop save contract (the save commands in src-tauri/src/saves.rs):
 *   const id = await invoke('save_open', { path, replace });
 *   await invoke('save_write', <raw bytes>, { headers: { 'x-save-id': String(id) } }); // once per chunk, in order
 *   await invoke('save_commit', { id, size }); // or, after a failure, invoke('save_abort', { id })
 * The file is sent in chunks of SAVE_CHUNK_BYTES, so a batch ZIP of several gigabytes is never one
 * message or one buffer; the raw bodies avoid JSON-encoding the bytes. The shell writes a temporary
 * file and puts it in place on commit, so a failed save leaves an existing file as it was; it
 * refuses an empty chunk, and a commit whose `size` (the blob's) is not what it received.
 * `replace` is true for the path as the save dialog returned it, whose replacing the dialog asked
 * about. When the dialog's path lacked the extension and `ensureExtension` added it, the dialog did
 * not ask about that name: `replace` is false, the shell refuses a file already there
 * (`already-exists`), and the dialog is shown again with the corrected name, so it asks itself.
 * A failed command rejects with a `CommandError`, which `fromCommandError` turns into a `UserError`
 * naming the file (a malformed call, `invalid-request`, becomes a plain `Error`).
 */
import { invoke } from '@tauri-apps/api/core';
import { UserError } from '../core/errors.ts';
import { fromCommandError, isCommandError } from './commandErrors.ts';
import { inDesktopApp } from './desktop.ts';
import { log } from './log.ts';

interface FileFilter {
  name: string;
  extensions: string[];
}

/** A saved file: its name (without its folder), and its full path in the desktop app (null in a browser). */
export interface SavedFile {
  name: string;
  path: string | null;
}

/** How sure saveBlob must be of the write, and which files it must not write. */
interface SaveOptions {
  /** Only resolve with a name once the file is known to be written: never fall back to a download. */
  confirmed?: boolean;
  /**
   * Why the file the user picked, at `path` and named `name`, must not be written, or null to write it. A reason
   * rejects with a `UserError` that says it, and nothing is written. Only the desktop app knows the path.
   */
  refuse?: (path: string, name: string) => string | null;
}

const UNCONFIRMED_SAVE =
  'This browser cannot confirm that the file was saved, so the copy is kept. Save it from the desktop app, or from a browser that has a save dialog.';

/**
 * Asks where to save and writes the blob. Resolves with the saved file, whose name the user may have
 * changed in the save dialog, or null if the user canceled. A classic browser download cannot report
 * either, so it resolves with the suggested name; with `confirmed`, a browser that can only download,
 * or a browser save that fails, rejects with a `UserError` instead. A file the desktop app cannot
 * write rejects with a `UserError` naming the file.
 */
export async function saveBlobAs(
  blob: Blob,
  suggestedName: string,
  filters: FileFilter[],
  opts: SaveOptions = {},
): Promise<SavedFile | null> {
  if (inDesktopApp()) {
    return saveInDesktopApp(blob, suggestedName, filters, opts);
  }
  const name = await saveInBrowser(blob, suggestedName, filters, opts);
  return name === null ? null : { name, path: null };
}

/** As `saveBlobAs`, resolving with the saved file's name only. */
export async function saveBlob(
  blob: Blob,
  suggestedName: string,
  filters: FileFilter[],
  opts: SaveOptions = {},
): Promise<string | null> {
  return (await saveBlobAs(blob, suggestedName, filters, opts))?.name ?? null;
}

/**
 * Writes the blob to `path` in the desktop app, replacing the file there without asking; resolves
 * with the file's name. A file it cannot write rejects with a `UserError` naming the file.
 */
export async function writeBlob(blob: Blob, path: string): Promise<string> {
  const name = fileNameOf(path);
  try {
    await writeInDesktopApp(blob, { path, name }, { replace: true });
  } catch (e) {
    throw fromCommandError(e, 'save');
  }
  return name;
}

/** The separator of a Windows or POSIX path. */
const PATH_SEPARATOR = /[\\/]/u;
/** What an extension may start with in a filter: `*.` or `.`. */
const EXTENSION_PREFIX = /^\*?\./u;

/** The last part of a path: the file name. */
function fileNameOf(path: string): string {
  return path.split(PATH_SEPARATOR).pop() ?? path;
}

/** Let the user pick file(s). `accept` like "image/*" or ".mdproj". */
export function pickFiles(accept: string, { multiple = false }: { multiple?: boolean } = {}): Promise<File[]> {
  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    // Must be in the document for WebKit to open the panel reliably; keep it invisible.
    input.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');

    let settled = false;
    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (files: File[]) => {
      if (settled) {
        return;
      }
      settled = true;
      globalThis.clearTimeout(focusTimer);
      window.removeEventListener('focus', onFocus);
      input.remove();
      resolve(files);
    };
    const current = () => (input.files ? Array.from(input.files) : []);

    input.addEventListener('change', () => finish(current()));
    // 'cancel' fires in Safari ≥ 16.4 / Chrome ≥ 113 / Firefox ≥ 91 when the panel is dismissed.
    input.addEventListener('cancel', () => finish([]));
    // Fallback for older engines: the window regains focus when the panel closes. 'change'
    // may arrive slightly after 'focus', so give it a grace period before treating it as cancel.
    const onFocus = () => {
      globalThis.clearTimeout(focusTimer);
      focusTimer = globalThis.setTimeout(() => finish(current()), 1500);
    };

    document.body.appendChild(input);
    // Register the focus fallback only after the panel had a chance to take focus.
    globalThis.setTimeout(() => {
      if (!settled) {
        window.addEventListener('focus', onFocus);
      }
    }, 100);
    input.click();
  });
}

/** The largest chunk of a file sent to the desktop shell at once (8 MiB). */
export const SAVE_CHUNK_BYTES = 8 * 1024 * 1024;

/** The request header that names the save a chunk belongs to (`SAVE_ID_HEADER` in src-tauri/src/saves.rs). */
const SAVE_ID_HEADER = 'x-save-id';

/** The `[start, end)` byte ranges that split a file of `size` bytes into chunks, in order; none for an empty file. */
export function chunkRanges(size: number, chunkBytes = SAVE_CHUNK_BYTES): [number, number][] {
  const ranges: [number, number][] = [];
  for (let start = 0; start < size; start += chunkBytes) {
    ranges.push([start, Math.min(start + chunkBytes, size)]);
  }
  return ranges;
}

/**
 * Shows the save dialog and writes the blob where the user chose. A name the dialog returned
 * without the extension gets it, and must not replace a file the dialog did not ask about: when a
 * file of the corrected name is there, the dialog is shown again with that name, so it asks. A file that
 * `opts.refuse` refuses is not written.
 */
async function saveInDesktopApp(
  blob: Blob,
  suggestedName: string,
  filters: FileFilter[],
  opts: SaveOptions,
): Promise<SavedFile | null> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  const dialogFilters = filters.map((f) => ({ name: f.name, extensions: f.extensions.map(stripDot) }));
  let defaultPath = suggestedName;
  for (;;) {
    const picked = await save({ defaultPath, filters: dialogFilters });
    if (!picked) {
      return null; // canceled
    }
    const path = ensureExtension(picked, filters, suggestedName);
    const replace = path === picked;
    const name = fileNameOf(path) || suggestedName;
    const refused = opts.refuse?.(path, name);
    if (refused) {
      throw new UserError(refused);
    }
    try {
      await writeInDesktopApp(blob, { path, name }, { replace });
      return { name, path };
    } catch (e) {
      if (!replace && isCommandError(e) && e.kind === 'already-exists') {
        defaultPath = path;
        continue;
      }
      throw fromCommandError(e, 'save');
    }
  }
}

/**
 * Writes the blob to `path` through the shell's save commands, one chunk at a time, so at most one
 * chunk is in memory besides the blob. When a chunk cannot be read or written, the save is aborted.
 * Unless `replace` is set, a file already at `path` is refused (`already-exists`).
 */
async function writeInDesktopApp(
  blob: Blob,
  { path, name }: { path: string; name: string },
  { replace }: { replace: boolean },
): Promise<void> {
  const id = await invoke<number>('save_open', { path, replace });
  try {
    for (const [start, end] of chunkRanges(blob.size)) {
      const bytes = await readChunk(blob, start, end, name);
      await invoke('save_write', bytes, { headers: { [SAVE_ID_HEADER]: String(id) } });
    }
  } catch (e) {
    try {
      await invoke('save_abort', { id });
    } catch (abortError) {
      log.warn(`Cannot abort the save of “${name}”`, abortError);
    }
    throw e;
  }
  // The save ends with the commit, also when it fails: nothing to abort then.
  await invoke('save_commit', { id, size: blob.size });
}

async function readChunk(blob: Blob, start: number, end: number, name: string): Promise<ArrayBuffer> {
  try {
    return await blob.slice(start, end).arrayBuffer();
  } catch (e) {
    throw new UserError(
      `“${name}” could not be saved: Mockup Director could not read what it was saving. Try again; if it fails again, restart Mockup Director.`,
      { cause: e },
    );
  }
}

/**
 * The macOS save panel normally appends the extension, but users can delete it, and the GTK dialog
 * on Linux adds none; make sure the file keeps an extension from the filters (otherwise a file
 * manager or an image editor will not recognize it).
 */
function ensureExtension(path: string, filters: FileFilter[], suggestedName: string): string {
  const exts = filters.flatMap((f) => f.extensions.map((e) => stripDot(e).toLowerCase()));
  if (exts.length === 0 || exts.includes('*')) {
    return path;
  }
  const base = path.split(PATH_SEPARATOR).pop() ?? path;
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  if (ext && exts.includes(ext)) {
    return path;
  }
  const sugExt = suggestedName.includes('.')
    ? suggestedName.slice(suggestedName.lastIndexOf('.') + 1).toLowerCase()
    : '';
  return `${path}.${exts.includes(sugExt) ? sugExt : exts[0]}`;
}

function stripDot(e: string): string {
  return e.replace(EXTENSION_PREFIX, '');
}

interface SavePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<{
    name: string;
    createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
  }>;
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  json: 'application/json',
  mdproj: 'application/json',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

async function saveInBrowser(
  blob: Blob,
  suggestedName: string,
  filters: FileFilter[],
  opts: SaveOptions,
): Promise<string | null> {
  const w = globalThis as unknown as SavePickerWindow;
  if (typeof w.showSaveFilePicker !== 'function' && opts.confirmed) {
    throw new UserError(UNCONFIRMED_SAVE);
  }
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const types = filters
        .filter((f) => f.extensions.length > 0 && !f.extensions.includes('*'))
        .map((f) => {
          const exts = f.extensions.map((e) => `.${stripDot(e).toLowerCase()}`);
          const mime = blob.type || MIME_BY_EXT[exts[0].slice(1)] || 'application/octet-stream';
          return { description: f.name, accept: { [mime]: exts } };
        });
      const handle = await w.showSaveFilePicker(types.length > 0 ? { suggestedName, types } : { suggestedName });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return handle.name;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null; // user canceled
      }
      if (opts.confirmed) {
        throw new UserError(UNCONFIRMED_SAVE, { cause: err });
      }
      // NotAllowedError/SecurityError (e.g. user activation expired after a long render),
      // unsupported types… → fall through to a classic download.
      log.warn('The save dialog could not save the file, so it is downloaded instead', err);
    }
  }
  downloadBlob(blob, suggestedName);
  return suggestedName;
}

/** Trigger a classic browser download (cannot detect cancel – always "saved"). */
function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke later: revoking synchronously can abort the download in Safari.
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
