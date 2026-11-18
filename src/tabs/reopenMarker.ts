/**
 * The marker that keeps a crash while reopening the session from repeating at every start: the ids
 * of the stored tabs whose reopening started but did not finish, kept in localStorage under
 * `mockup-director.session.reopening` as a JSON array. The reopening leaves the tabs it marks as kept
 * copies (`readSession` in ./sessionRecords) instead of decoding them again, so a project whose artwork
 * crashes the web engine is offered in the recovery dialog, and the others reopen. A marked copy the user
 * opens there is marked like a reopened tab until it has been drawn, so a crash marks it again.
 * A value that cannot be read is ignored and logged; one that cannot be written leaves the reopening
 * as it would be without the marker (`safeStorage` logs the failure).
 */
import type { KeyValueStorage } from '../core/types/project.ts';
import { log } from '../platform/log.ts';

/** The localStorage key of the marker. */
export const REOPENING_KEY = 'mockup-director.session.reopening';

/** The ids in a stored marker; the ones that are not usable are left out, and logged. */
function readIds(stored: string | null): Set<string> {
  if (stored === null) {
    return new Set();
  }
  let raw: unknown;
  try {
    raw = JSON.parse(stored);
  } catch (e) {
    log.warn('The list of the projects being reopened is damaged; it is ignored', e);
    return new Set();
  }
  if (!Array.isArray(raw)) {
    log.warn('The list of the projects being reopened is not a list; it is ignored');
    return new Set();
  }
  const ids = raw.filter((id): id is string => typeof id === 'string' && id !== '');
  if (ids.length < raw.length) {
    log.warn(`The list of the projects being reopened has unusable entries: ${raw.length - ids.length}`);
  }
  return new Set(ids);
}

/**
 * The marker of one start: reads the marked ids once, then `keepOnly` keeps the marked ids that stay kept
 * copies, `begin` adds the tabs about to be decoded (the reopened ones, or a marked copy the user opens),
 * `finish` takes them out once they are drawn, `cancel` takes them out when the window closes first, and
 * `forget` takes out a marked id the user saved to a file or deleted. The key is removed when no id is left.
 */
export class ReopenMarker {
  /** The ids of the tabs whose reopening did not finish at the last start: they are not decoded again. */
  readonly marked: ReadonlySet<string>;
  /** The marked ids that stay in the marker. */
  private staying: Set<string>;
  /** The ids of the tabs being reopened, from `begin` until `finish` or `cancel`; none are kept. */
  private readonly reopening = new Set<string>();

  private readonly storage: KeyValueStorage;

  constructor(storage: KeyValueStorage) {
    this.storage = storage;
    this.marked = readIds(storage.get(REOPENING_KEY));
    this.staying = new Set(this.marked);
  }

  /**
   * Keeps of the marked ids only those among `keptIds` (the kept copies, which the session keeps without opening them):
   * the others have no stored copy any more.
   */
  keepOnly(keptIds: readonly string[]): void {
    const still = new Set(keptIds);
    const staying = [...this.staying].filter((id) => still.has(id));
    if (staying.length === this.staying.size) {
      return;
    }
    this.staying = new Set(staying);
    this.write();
  }

  /** Marks the tabs whose reopening starts now; a marked copy among them is now being reopened. */
  begin(ids: readonly string[]): void {
    for (const id of ids) {
      this.staying.delete(id);
      this.reopening.add(id);
    }
    this.write();
  }

  /**
   * Takes out the tabs that were reopened and drawn, or whose reopening failed without a crash: the next
   * start reopens them as usual.
   */
  finish(ids: readonly string[]): void {
    for (const id of ids) {
      this.reopening.delete(id);
    }
    this.write();
  }

  /**
   * Takes the tabs being reopened out, the marked ones stay: the window is closing before they are drawn,
   * which is no crash, so the next start reopens them as usual. Does nothing when none is being reopened.
   */
  cancel(): void {
    if (this.reopening.size === 0) {
      return;
    }
    this.reopening.clear();
    this.write();
  }

  /** Takes out a marked id once the user saved its copy to a file or deleted it. */
  forget(id: string): void {
    if (this.staying.delete(id)) {
      this.write();
    }
  }

  private write(): void {
    const ids = [...this.staying, ...this.reopening];
    if (ids.length > 0) {
      this.storage.set(REOPENING_KEY, JSON.stringify(ids));
    } else {
      this.storage.remove(REOPENING_KEY);
    }
  }
}
