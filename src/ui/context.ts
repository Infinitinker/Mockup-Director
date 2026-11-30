/**
 * Shared context passed to every interface component: the store, the stage and the app-level commands, and what the
 * commands work on, among them the contract of the 3D preview.
 */
import type { StageAPI } from '../core/types/scene.ts';
import type { Coalescer, Signal } from './dom.ts';
import type { Store } from '../tabs/store.ts';
import type { Tabs } from '../tabs/index.ts';
import type { AnimationProgress } from '../render/animation/index.ts';

export type TabId = 'artwork' | 'model' | 'scene' | 'render' | 'looks';

export interface Commands {
  selectModel: (id: string) => void;
  /** A new project in a new tab. */
  newProject: () => Promise<void>;
  /**
   * Opens a project file (one dropped on the window, which has no path to save back to) in its own tab (an
   * untouched new tab is reused). Without a file: asks for project files.
   */
  openProject: (file?: File) => Promise<void>;
  /**
   * Saves a tab's project (the active one by default) to its file, asking where only when it has none. Resolves
   * true when it was saved.
   */
  saveProject: (tabId?: string) => Promise<boolean>;
  /** Saves the active tab's project to a file the user picks. Resolves true when it was saved. */
  saveProjectAs: () => Promise<boolean>;
  /** Closes a project tab (the active one by default), asking first when it has unsaved changes. */
  closeProject: (tabId?: string) => Promise<void>;
  /** Switches to the next (+1) or previous (-1) project tab. */
  switchProject: (step: 1 | -1) => void;
  renderImage: () => Promise<void>;
  /** Render + save the animation (Render panel → Animation). */
  renderAnimation: () => Promise<void>;
  /** Cancel a running animation render (no-op otherwise). */
  cancelAnimation: () => void;
  /** Open the batch render dialog (many mockups → one ZIP file). */
  openBatchRender: () => void;
  undo: () => void;
  redo: () => void;
  /** Apply preset view by index into VIEW_PRESETS (src/scene/views.ts). */
  setView: (index: number) => void;
  resetView: () => void;
  /** Load files into slots of the current model. Without slotIds: fill empty slots in slot order. */
  assignArtwork: (files: File[], slotIds?: string[]) => Promise<void>;
  pickArtworkFor: (slotId: string) => Promise<void>;
  removeArtwork: (slotId: string) => void;
  renderTemplateFile: (slotId: string) => Promise<void>;
  showTab: (tab: TabId) => void;
}

export interface AppContext {
  store: Store;
  stage: StageAPI;
  commands: Commands;
  /** true while a render is running */
  renderBusy: Signal<boolean>;
  /** Progress of a running animation render (null when none is running). */
  animationProgress: Signal<AnimationProgress | null>;
  /** "modelId/slotId" keys of slots whose artwork is being decoded */
  loadingSlots: Signal<ReadonlySet<string>>;
}

/** The 3D preview the commands flush and hold; `createPreview` in app/preview.ts makes it. */
export interface Preview {
  /** The stage, or the stand-in that refuses to render when WebGL does not work. */
  readonly stage: StageAPI;
  /** Rebuilds the active project's model; while the model is locked, the rebuild waits. */
  readonly rebuild: Coalescer;
  /** Applies the project's scene settings; skipped while a batch render drives the stage. */
  readonly applyScene: Coalescer;
  /** True while an animation or a batch render renders from the stage. */
  readonly modelLocked: boolean;
  /** True while a batch render drives the stage. */
  readonly batchActive: boolean;
  /** Locks the model for an animation render: rebuilds asked for meanwhile wait. */
  lockModel: () => void;
  /** Unlocks it and schedules a rebuild that was asked for meanwhile. */
  unlockModel: () => void;
  /** Hands the stage to a batch render: the model is locked and the scene settings are not applied. */
  beginBatch: () => void;
  /** Puts the project back on the stage after a batch render: its scene settings and a rebuild of its model. */
  endBatch: () => void;
  /** Keeps the renderer sized to the host. */
  followSize: () => void;
}

/**
 * What the commands work on: the app context without the commands themselves, the open tabs, and the 3D preview
 * they flush and hold. Each command module takes only the parts it names.
 */
export interface CommandContext extends Omit<AppContext, 'commands'> {
  tabs: Tabs;
  preview: Preview;
}
