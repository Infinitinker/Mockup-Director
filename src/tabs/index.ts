/**
 * The open projects, one per tab. The store works on the active one; the others wait here as
 * OpenProjects (state, undo history, artwork). There is always at least one tab, and a new tab
 * starts from freshProject.
 *
 * A tab is "dirty" (changed since it was opened, created or saved) when its revision differs from
 * the one it was saved at; undoing back to that point makes it clean again.
 */
import type { ProjectState } from '../core/types/project.ts';
import { DEFAULT_RENDER, DEFAULT_SCENE, cloneScene } from '../core/defaults.ts';
import { getModel } from '../models/registry.ts';
import { supportsWebpEncoding } from '../render/formats.ts';
import { Store, type OpenProject } from './store.ts';
import { log } from '../platform/log.ts';

export interface TabInfo {
  readonly id: string;
  /** The project's name (its file name without the extension); '' for a project never saved. */
  readonly name: string;
  /** The full path of the project's file, which Save writes to; null when there is none to write to. */
  readonly path: string | null;
  /** For tabs without a name: 1 for the first ("Untitled"), 2 for "Untitled 2", … */
  readonly untitledNumber: number;
  readonly dirty: boolean;
  readonly active: boolean;
}

/** What the session autosave needs of a tab. */
export interface TabSnapshot {
  readonly id: string;
  readonly name: string;
  readonly path: string | null;
  readonly dirty: boolean;
  readonly revision: number;
  readonly state: ProjectState;
}

interface AddOptions {
  name?: string;
  /** The full path of the project's file. */
  path?: string | null;
  /** The tab starts with unsaved changes (e.g. reopened unsaved work). */
  dirty?: boolean;
  /** Switch to the new tab (default: true). */
  activate?: boolean;
  /** Keep this id (reopened tabs); a new one is made otherwise. */
  id?: string;
  /** Where the tab goes: next to the active tab (default), or last (reopening tabs in order). */
  position?: 'next' | 'end';
}

interface Entry {
  id: string;
  name: string;
  path: string | null;
  untitledNumber: number;
  /** The revision the tab was last saved (or opened / created) at; -1: never matches. */
  savedRevision: number;
  /** null while the tab is active: its project is in the store. */
  project: OpenProject | null;
}

let idCounter = 0;
const newId = () => `tab-${Date.now().toString(36)}-${(++idCounter).toString(36)}`;

export class Tabs {
  private entries: Entry[];
  private active: Entry;
  private readonly listeners = new Set<() => void>();
  private lastDirty: boolean;
  /** True during store.swap(): its change notification comes while the tabs are half switched. */
  private switching = false;

  private readonly store: Store;
  private readonly fresh: () => ProjectState;

  /**
   * @param store the store, holding the first tab's project
   * @param fresh makes the state of an empty project (for a new tab, or when the last tab closes)
   */
  constructor(store: Store, fresh: () => ProjectState) {
    this.store = store;
    this.fresh = fresh;
    this.active = {
      id: newId(),
      name: '',
      path: null,
      untitledNumber: 1,
      savedRevision: store.revision,
      project: null,
    };
    this.entries = [this.active];
    this.lastDirty = false;
    store.subscribe(() => {
      if (this.switching) {
        return;
      }
      // Edits only matter to the tabs when they change whether the active tab is dirty.
      const dirty = this.isDirty(this.active);
      if (dirty !== this.lastDirty) {
        this.lastDirty = dirty;
        this.emit();
      }
    });
  }

  /** Called when tabs are added, closed, renamed, switched or become dirty or clean. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get activeId(): string {
    return this.active.id;
  }

  list(): TabInfo[] {
    return this.entries.map((e) => ({
      id: e.id,
      name: e.name,
      path: e.path,
      untitledNumber: e.untitledNumber,
      dirty: this.isDirty(e),
      active: e === this.active,
    }));
  }

  tab(id: string): TabInfo | undefined {
    return this.list().find((t) => t.id === id);
  }

  /** The state of the tab `id`, whether it is active or not; undefined when there is no such tab. */
  state(id: string): ProjectState | undefined {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) {
      return undefined;
    }
    return entry === this.active ? this.store.state : parkedProject(entry).state;
  }

  /** True when the active tab is an untouched new project, which an opened file may replace. */
  activeIsPristine(): boolean {
    return this.active.name === '' && !this.isDirty(this.active) && !this.store.canUndo;
  }

  /** Adds a tab holding `state`; returns its id. */
  add(state: ProjectState, opts: AddOptions = {}): string {
    const project = Store.createOpenProject(state);
    const entry: Entry = {
      id: opts.id ?? newId(),
      name: opts.name ?? '',
      path: opts.path ?? null,
      untitledNumber: opts.name ? 0 : this.freeUntitledNumber(),
      savedRevision: opts.dirty ? -1 : project.revision,
      project,
    };
    const at = opts.position === 'end' ? this.entries.length : this.entries.indexOf(this.active) + 1;
    this.entries.splice(at, 0, entry);
    if (opts.activate ?? true) {
      this.activate(entry.id);
    } else {
      this.emit();
    }
    return entry.id;
  }

  /** Puts the tab's project into the store. */
  activate(id: string): void {
    const next = this.entries.find((e) => e.id === id);
    if (!next || next === this.active || !next.project) {
      return;
    }
    const incoming = next.project;
    this.switching = true;
    try {
      this.active.project = this.store.swap(incoming);
    } finally {
      this.switching = false;
    }
    next.project = null;
    this.active = next;
    this.lastDirty = this.isDirty(next);
    this.emit();
  }

  /** Switches to the next (+1) or previous (-1) tab, wrapping around. */
  cycle(step: 1 | -1): void {
    const i = this.entries.indexOf(this.active);
    const n = this.entries.length;
    this.activate(this.entries[(i + step + n) % n].id);
  }

  /** Closes a tab and frees its project. Closing the last tab leaves a new empty project. */
  close(id: string): void {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) {
      return;
    }
    if (this.entries.length === 1) {
      this.add(this.fresh());
    }
    if (entry === this.active) {
      const i = this.entries.indexOf(entry);
      const neighbor = this.entries[i + 1] ?? this.entries[i - 1];
      this.activate(neighbor.id);
    }
    this.entries = this.entries.filter((e) => e !== entry);
    if (entry.project) {
      Store.disposeOpenProject(entry.project);
    }
    this.emit();
  }

  /**
   * Records that a tab was saved under `name` to the file at `path` (null when the save could not
   * say where), as it was at `revision` (taken before the save started: edits made while the file
   * was written stay unsaved). Nothing happens when the tab was closed meanwhile.
   */
  markSaved(id: string, revision: number, name: string, path: string | null): void {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) {
      return;
    }
    entry.name = name;
    entry.path = path;
    entry.untitledNumber = 0;
    entry.savedRevision = revision;
    if (entry === this.active) {
      this.lastDirty = this.isDirty(entry);
    }
    this.emit();
  }

  /**
   * Records that the active tab now holds a project opened from a file (see Store.replace), at
   * `path` (null when there is none to save back to).
   */
  markActiveOpened(name: string, path: string | null): void {
    this.markSaved(this.active.id, this.store.revision, name, path);
  }

  /** Every tab with its current state, in tab order (for the session autosave). */
  snapshot(): TabSnapshot[] {
    return this.entries.map((e) => {
      const isActive = e === this.active;
      const state: ProjectState = isActive ? { ...this.store.state } : parkedProject(e).state;
      const revision = isActive ? this.store.revision : parkedProject(e).revision;
      return { id: e.id, name: e.name, path: e.path, dirty: this.isDirty(e), revision, state };
    });
  }

  private isDirty(e: Entry): boolean {
    const revision = e === this.active ? this.store.revision : parkedProject(e).revision;
    return revision !== e.savedRevision;
  }

  private freeUntitledNumber(): number {
    const used = new Set(this.entries.map((e) => e.untitledNumber));
    let n = 1;
    while (used.has(n)) {
      n++;
    }
    return n;
  }

  private emit(): void {
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch (e) {
        log.error('A tabs listener failed', e);
      }
    }
  }
}

/** The project of a tab that is not active (the active tab's project is in the store). */
function parkedProject(e: Entry): OpenProject {
  if (!e.project) {
    throw new Error(`The inactive tab ${e.id} has no project.`);
  }
  return e.project;
}

/** A fresh project for a model: defaults + the model's suggested camera. */
export function freshProject(modelId: string): ProjectState {
  const model = getModel(modelId);
  const scene = cloneScene(DEFAULT_SCENE);
  scene.camera = { ...scene.camera, ...(model.defaultCamera ?? {}) };
  const render = { ...DEFAULT_RENDER };
  if (render.format === 'webp' && !supportsWebpEncoding()) {
    render.format = 'png';
  }
  return { modelId: model.id, params: {}, artwork: {}, scene, render };
}
