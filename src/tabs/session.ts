/**
 * The session saver: keeps every open tab in a SessionStore (IndexedDB in the app, ./sessionDb), so
 * the app comes back with the same tabs after it was closed (or crashed). It works out which tab
 * records to write and delete; the records themselves are built and read in ./sessionRecords.
 */
import type { ProjectFile } from '../core/types/project.ts';
import type { TabSnapshot } from './index.ts';
import { toProjectFile } from '../project/format.ts';
import { buildIndex, type IndexRecord, type IndexTab } from './sessionRecords.ts';

const noop = (): void => undefined;

/** A tab record a save writes. */
export interface TabPut {
  id: string;
  file: ProjectFile;
}

/** Where the saver writes the session: IndexedDB in the app (`indexedDbSessionStore` in ./sessionDb). */
export interface SessionStore {
  /**
   * Writes the index and the tab records of `puts`, and deletes the tab records of `deletes`, all
   * or nothing. Rejects with a UserError when it cannot: SESSION_NEWER when the stored index comes
   * from a newer version, which is then left alone.
   */
  write: (index: IndexRecord, puts: readonly TabPut[], deletes: readonly string[]) => Promise<void>;
}

interface PreparedTab extends TabPut {
  revision: number;
}

interface SaveRequest {
  /** The open tabs in tab order. */
  open: IndexTab[];
  activeId: string;
  /** Tabs whose revision differed from the last written one when the save was requested, or that were being written. */
  changed: PreparedTab[];
}

/**
 * Writes the session. A tab's record is written only when its revision changed since this saver
 * last wrote it. Records of closed tabs are deleted, but only those this saver owns: written by it
 * or adopted from the reopened session. The kept copies of the reopening are written into every
 * index, after the open tabs, and their records are deleted only when the user chose to (`forget`), or become
 * an open tab's when the user opened the copy (`reopen`).
 * Saves never overlap: a save requested while one runs waits for it, and several such requests are
 * merged into one that writes the latest tabs (their promises settle together).
 */
export class SessionSaver {
  /** Tab id -> the revision of the record this saver last wrote for it. */
  private written = new Map<string, number>();
  /**
   * Tab id -> the revision the running save writes. A save requested meanwhile serializes these
   * tabs too: an undo may bring back the revision that was written before.
   */
  private readonly writing = new Map<string, number>();
  /** Ids of the tab records this saver may delete when their tab is closed. */
  private readonly owned = new Set<string>();

  /** Entries of the reopened session whose copy is not opened (./sessionRecords): in every index, their records kept. */
  private kept: readonly IndexTab[] = [];
  /**
   * Kept copy id -> the save that leaves it out of the index and deletes its record. The ids
   * are taken when a write starts, so a write includes every id whose promise is that write's.
   */
  private readonly forgetting = new Map<string, Promise<void>>();
  /** Settles when the running save (if any) has ended. Never rejects. */
  private tail: Promise<void> = Promise.resolve();
  private queued: SaveRequest | null = null;
  private queuedDone: Promise<void> | null = null;

  private readonly store: SessionStore;

  constructor(store: SessionStore) {
    this.store = store;
  }

  /** Takes ownership of the records of reopened tabs, and keeps the kept copies. */
  adopt(ids: readonly string[], kept: readonly IndexTab[]): void {
    for (const id of ids) {
      this.owned.add(id);
    }
    this.kept = kept.map(({ id, name, path, dirty }) => ({ id, name, path, dirty }));
  }

  /**
   * Moves a kept copy to the open tabs, once the user opened its copy in a tab with the same id: it is
   * no longer written as a kept copy, and its record, kept as it is, becomes the tab's, written by the
   * next save and deleted when the tab is closed. A save requested before lists it as an open tab, without
   * writing its record. Does nothing for an id that is not a kept copy.
   */
  reopen(id: string): void {
    const entry = this.kept.find((t) => t.id === id);
    if (!entry) {
      return;
    }
    this.kept = this.kept.filter((t) => t.id !== id);
    this.owned.add(id);
    // The queued save read the tabs before this one was added: without it, it would delete its record as closed.
    if (this.queued && !this.queued.open.some((t) => t.id === id)) {
      this.queued.open.push(entry);
    }
  }

  save(tabs: readonly TabSnapshot[], activeId: string): Promise<void> {
    // Projects are serialized now: the store edits the active state in place, so a snapshot read
    // later could hold newer content than its revision says.
    this.queued = {
      open: tabs.map(({ id, name, path, dirty }) => ({ id, name, path, dirty })),
      activeId,
      changed: tabs
        .filter((t) => this.written.get(t.id) !== t.revision || this.writing.has(t.id))
        .map((t) => ({ id: t.id, revision: t.revision, file: toProjectFile(t.state) })),
    };
    if (!this.queuedDone) {
      const done = this.tail.then(() => this.writeQueued());
      this.queuedDone = done;
      this.tail = done.then(noop, noop);
    }
    return this.queuedDone;
  }

  /**
   * Forgets a kept copy once the user saved its copy to a file or deleted it: saves the given
   * tabs with an index that leaves the entry out, and deletes its record in the same transaction.
   * When that write fails, the entry and its record stay, as if nothing had been asked.
   */
  forget(id: string, tabs: readonly TabSnapshot[], activeId: string): Promise<void> {
    if (!this.kept.some((t) => t.id === id)) {
      return Promise.resolve();
    }
    const pending = this.forgetting.get(id);
    if (pending) {
      return pending;
    }
    const done = this.save(tabs, activeId);
    // The write starts later, after the running one (a `then` never runs at once), and takes the id then.
    this.forgetting.set(id, done);
    return done;
  }

  private async writeQueued(): Promise<void> {
    const request = this.queued;
    this.queued = null;
    this.queuedDone = null;
    if (!request) {
      return;
    }
    // The save that ran before this one may have written some of them already.
    const changed = request.changed.filter((p) => this.written.get(p.id) !== p.revision);
    const forgotten = [...this.forgetting.keys()];
    const index = buildIndex(
      request.open,
      request.activeId,
      this.kept.filter((t) => !this.forgetting.has(t.id)),
    );
    // The index lists the kept copies too, so only owned records of closed tabs are deleted.
    const listed = new Set(index.tabs.map((t) => t.id));
    const closedIds = [...this.owned].filter((id) => !listed.has(id));

    // Before the first await, so that a save requested during the write sees it.
    for (const p of changed) {
      this.writing.set(p.id, p.revision);
    }
    try {
      await this.store.write(
        index,
        changed.map(({ id, file }) => ({ id, file })),
        [...closedIds, ...forgotten],
      );
    } finally {
      this.writing.clear();
      // Written or not, these are settled: a failed write kept their records, so they stay kept copies.
      for (const id of forgotten) {
        this.forgetting.delete(id);
      }
    }

    this.kept = this.kept.filter((t) => !forgotten.includes(t.id));
    const next = new Map<string, number>();
    for (const t of index.tabs) {
      const revision = this.written.get(t.id);
      if (revision !== undefined) {
        next.set(t.id, revision);
      }
    }
    for (const p of changed) {
      next.set(p.id, p.revision);
    }
    this.written = next;
    for (const p of changed) {
      this.owned.add(p.id);
    }
    for (const id of closedIds) {
      this.owned.delete(id);
    }
  }
}
