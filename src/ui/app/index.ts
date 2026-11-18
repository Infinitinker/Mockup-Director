/**
 * Starts the app: creates the store and the open tabs, the 3D preview, the session keeper and the commands, builds
 * the layout and wires them together. Every open project is a tab (../../tabs); the store works on the
 * active one, and the whole set of tabs is autosaved as a session (./sessionKeeper).
 */
import { MODELS } from '../../models/registry.ts';
import { Store, hasAny } from '../../tabs/store.ts';
import { Tabs, freshProject } from '../../tabs/index.ts';
import type { AnimationProgress } from '../../render/animation/index.ts';
import { inDesktopApp } from '../../platform/desktop.ts';
import { handleOpenedFiles } from '../../platform/opened.ts';
import { isMac } from '../../platform/system.ts';
import { setWindowTitle } from '../../platform/window.ts';
import { createArtworkCommands } from './commands/artwork.ts';
import { createRenderCommands } from './commands/rendering.ts';
import { createModelCommands } from './commands/model.ts';
import { createProjectCommands } from './commands/projects.ts';
import { createViewCommands } from './commands/view.ts';
import type { Commands, AppContext, TabId } from '../context.ts';
import { Signal, h } from '../dom.ts';
import { errorMessage, logShownError } from '../errors.ts';
import { createGallery } from './gallery.ts';
import { createInspector } from './inspector.ts';
import { createPreview } from './preview.ts';
import { keepSession } from './sessionKeeper.ts';
import { installShortcuts } from './shortcuts.ts';
import { createTabBar, tabLabel } from './tabbar.ts';
import { mountToasts, notify } from '../toast.ts';
import { createToolbar } from './toolbar.ts';
import { createViewportShell } from './viewport.ts';

export function startApp(root: HTMLElement): void {
  root.classList.add('app');
  // Only macOS draws traffic lights over the toolbar (titleBarStyle "Overlay"); Windows keeps its
  // native title bar, so no extra left inset there.
  root.classList.toggle('has-traffic-lights', isMac && inDesktopApp());
  mountToasts(document.body);

  const store = new Store(freshProject(MODELS[0].id));
  /** The open projects (tabs); the store holds the active one. */
  const tabs = new Tabs(store, () => freshProject(store.state.modelId));
  const renderBusy = new Signal(false);
  const animationProgress = new Signal<AnimationProgress | null>(null);
  const loadingSlots = new Signal<ReadonlySet<string>>(new Set());

  const viewport = createViewportShell();
  const preview = createPreview(store, viewport.host, (message) => viewport.showError(message));
  const session = keepSession(tabs, renderBusy);

  let showTab: (tab: TabId) => void = () => undefined;
  const { openProjectFiles, ...projectCommands } = createProjectCommands({ store, tabs, renderBusy });
  const commands: Commands = {
    ...createModelCommands({ store }),
    ...projectCommands,
    ...createRenderCommands({ store, renderBusy, animationProgress, preview }),
    undo() {
      store.undo();
    },
    redo() {
      store.redo();
    },
    ...createViewCommands({ store }),
    ...createArtworkCommands({ store, tabs, loadingSlots }),
    showTab(tab) {
      showTab(tab);
    },
  };

  store.subscribe((e) => {
    if (hasAny(e, 'model', 'params', 'artwork')) {
      preview.rebuild.schedule();
    }
    // Camera changes made in the viewport are already applied there – never push them back.
    if (e.kinds.has('scene') || (e.kinds.has('camera') && e.source !== 'stage')) {
      preview.applyScene.schedule();
    }
    if (hasAny(e, 'model', 'params', 'artwork', 'scene', 'camera', 'render')) {
      session.scheduleAutosave();
    }
  });

  const ctx: AppContext = { store, stage: preview.stage, commands, renderBusy, animationProgress, loadingSlots };

  const toolbar = createToolbar(ctx);
  const gallery = createGallery(ctx);
  const inspector = createInspector(ctx);
  const tabBar = createTabBar(tabs, {
    onNew: () => void commands.newProject(),
    onClose: (id) => void commands.closeProject(id),
    onActivate: (id) => {
      if (!renderBusy.value) {
        tabs.activate(id);
      }
    },
    busy: renderBusy,
  });
  showTab = inspector.show;
  viewport.mount(ctx);
  root.replaceChildren(
    toolbar.el,
    h(
      'div',
      { class: 'workspace' },
      gallery.el,
      h('div', { class: 'workspace-center' }, tabBar.el, viewport.el),
      inspector.el,
    ),
  );

  /** The window title names the active project, with a • when it has unsaved changes. */
  const updateTitle = () => {
    const tab = tabs.tab(tabs.activeId);
    setWindowTitle(tab ? `${tabLabel(tab)}${tab.dirty ? ' •' : ''} – Mockup Director` : 'Mockup Director');
  };
  tabs.subscribe(updateTitle);
  updateTitle();

  installShortcuts(ctx);

  // Dropping files outside the drop zones must not navigate the web view away.
  globalThis.addEventListener('dragover', (e) => e.preventDefault());
  globalThis.addEventListener('drop', (e) => e.preventDefault());
  globalThis.addEventListener('unhandledrejection', (e) => {
    notify.error('A command could not be finished', errorMessage(e.reason));
  });

  // Keep the renderer sized to its container.
  preview.followSize();

  // First frame, then the reopening of the last session.
  preview.applyScene.schedule();
  preview.applyScene.flush();
  preview.rebuild.schedule();
  preview.rebuild.flush();

  session.reopen(() => {
    // Projects the system asked to open (a double-clicked .mdproj), each in a tab.
    void handleOpenedFiles(
      (projects) => void openProjectFiles(projects),
      (e) => {
        logShownError('Could not open the project', e);
        notify.error('Could not open the project', errorMessage(e));
      },
    );
  });
}
