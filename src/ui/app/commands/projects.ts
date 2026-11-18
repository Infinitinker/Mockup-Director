/**
 * The project commands: a new project, opening project files (each in its own tab, held back while a render runs),
 * saving to the tab's file or to one the user picks, closing with the unsaved-changes question, and switching tabs.
 */
import { freshProject } from '../../../tabs/index.ts';
import { type SavedFile, saveBlobAs, writeBlob } from '../../../platform/files.ts';
import { type OpenedProject, pickProjectFiles } from '../../../platform/opened.ts';
import {
  PROJECT_EXT,
  PROJECT_FILE_FILTER,
  hydrateProject,
  projectFileText,
  projectNameOf,
  projectWarning,
  readProjectFile,
  toProjectFile,
} from '../../../project/format.ts';
import type { CommandContext, Commands } from '../../context.ts';
import { choiceDialog } from '../../dialogs/modal.ts';
import { errorMessage, logShownError } from '../../errors.ts';
import { tabLabel } from '../tabbar.ts';
import { heldByAnotherTab, tabHolding } from '../tabFiles.ts';
import { notify } from '../../toast.ts';

export interface ProjectCommands
  extends Pick<
    Commands,
    'newProject' | 'openProject' | 'saveProject' | 'saveProjectAs' | 'closeProject' | 'switchProject'
  > {
  /**
   * Opens project files, each in its own tab that saves back to the file's path; the first may take the place of
   * an untouched new tab. A file that cannot be opened is reported and skipped; one whose parts were left out
   * opens with a warning.
   */
  openProjectFiles: (projects: OpenedProject[]) => Promise<void>;
}

/** Reports a project file that could not be opened. */
function reportOpenFailure(e: unknown, fileName?: string): void {
  logShownError(fileName ? `Could not open the project ${fileName}` : 'Could not open the project', e);
  notify.error('Could not open the project', fileName ? `${fileName}: ${errorMessage(e)}` : errorMessage(e));
}

/** The project commands; project files that arrive during a render open when it ends. */
export function createProjectCommands({
  store,
  tabs,
  renderBusy,
}: Pick<CommandContext, 'store' | 'tabs' | 'renderBusy'>): ProjectCommands {
  /** Project files that arrived while a render ran; they open when it ends. */
  let waitingFiles: OpenedProject[] = [];

  const openProjectFiles = async (projects: OpenedProject[]): Promise<void> => {
    if (projects.length === 0) {
      return;
    }
    if (renderBusy.value) {
      waitingFiles.push(...projects);
      notify.info(`Projects to open: ${projects.length}. They open when the render ends.`);
      return;
    }
    document.body.classList.add('is-busy');
    try {
      for (const { file: f, path } of projects) {
        // A file that a tab holds is not read again: that tab is shown instead.
        const holder = path === null ? undefined : tabHolding(tabs, path);
        if (holder) {
          if (!renderBusy.value) {
            tabs.activate(holder.id);
          }
          continue;
        }
        try {
          const { file, report } = await readProjectFile(f);
          const { state, failed } = await hydrateProject(file);
          const name = projectNameOf(f.name);
          // A render may have started while the file was read: the stage must keep its project.
          if (renderBusy.value) {
            tabs.add(state, { name, path, activate: false });
          } else if (tabs.activeIsPristine()) {
            store.replace(state, 'project');
            tabs.markActiveOpened(name, path);
          } else {
            tabs.add(state, { name, path });
          }
          notify.success('Project opened', f.name);
          const warning = projectWarning(report, failed, 'file');
          if (warning) {
            notify.warning(warning, f.name);
          }
        } catch (e) {
          reportOpenFailure(e, f.name);
        }
      }
    } finally {
      document.body.classList.remove('is-busy');
    }
  };

  renderBusy.subscribe((busy) => {
    if (busy || waitingFiles.length === 0) {
      return;
    }
    const files = waitingFiles;
    waitingFiles = [];
    void openProjectFiles(files);
  });

  /**
   * Saves the tab's project: to its file, or, with `ask` or when it has none, to a file the user picks, which
   * becomes its file. Resolves true when it was saved.
   */
  const save = async (tabId: string, { ask = false }: { ask?: boolean } = {}): Promise<boolean> => {
    try {
      // Everything is taken from the tab now: other tabs may become active while the save dialog
      // is open (a project opened from the system), and edits may continue while it writes.
      const tab = tabs.tab(tabId);
      if (!tab) {
        return false;
      }
      tabs.activate(tabId);
      const revision = store.revision;
      const blob = new Blob([projectFileText(toProjectFile(store.state))], { type: 'application/json' });
      let saved: SavedFile | null;
      if (tab.path && !ask) {
        saved = { name: await writeBlob(blob, tab.path), path: tab.path };
      } else {
        // The dialog starts in the folder of the tab's file, when it has one.
        const suggested = tab.path ?? `${tab.name || 'project'}.${PROJECT_EXT}`;
        // A file that another tab holds is refused: a project file is open in at most one tab.
        saved = await saveBlobAs(blob, suggested, [PROJECT_FILE_FILTER], {
          refuse: (path, name) => (tabHolding(tabs, path, tabId) ? heldByAnotherTab(name) : null),
        });
      }
      if (!saved) {
        return false;
      }
      tabs.markSaved(tabId, revision, projectNameOf(saved.name), saved.path);
      notify.success('Project saved', saved.name);
      return true;
    } catch (e) {
      logShownError('Could not save the project', e);
      notify.error('Could not save the project', errorMessage(e));
      return false;
    }
  };

  const commands: ProjectCommands = {
    openProjectFiles,

    async newProject() {
      if (renderBusy.value) {
        return;
      }
      tabs.add(freshProject(store.state.modelId));
    },

    async openProject(file?: File) {
      try {
        if (file) {
          return await openProjectFiles([{ file, path: null }]);
        }
        const { projects, errors } = await pickProjectFiles(`.${PROJECT_EXT}`);
        for (const error of errors) {
          reportOpenFailure(error);
        }
        await openProjectFiles(projects);
      } catch (e) {
        reportOpenFailure(e);
      }
    },

    saveProject: (tabId = tabs.activeId) => save(tabId),

    saveProjectAs: () => save(tabs.activeId, { ask: true }),

    async closeProject(tabId = tabs.activeId) {
      if (renderBusy.value) {
        return;
      }
      const tab = tabs.tab(tabId);
      if (!tab) {
        return;
      }
      if (tab.dirty) {
        // Show the project the question is about.
        tabs.activate(tabId);
        const choice = await choiceDialog({
          title: `Save changes to “${tabLabel(tab)}”?`,
          message: 'Your changes will be lost if you do not save them.',
          choices: [
            // Saving asks where only for a project without a file.
            { id: 'save', label: tab.path ? 'Save' : 'Save…', primary: true },
            { id: 'discard', label: 'Do not save', danger: true },
            { id: 'cancel', label: 'Cancel' },
          ],
        });
        // The tab may have been closed meanwhile; save exactly this tab, whatever is active now.
        if (!tabs.tab(tabId)) {
          return;
        }
        if (choice === 'save') {
          if (!(await commands.saveProject(tabId))) {
            return;
          }
        } else if (choice !== 'discard') {
          return;
        }
      }
      tabs.close(tabId);
    },

    switchProject(step) {
      if (renderBusy.value) {
        return;
      }
      tabs.cycle(step);
    },
  };
  return commands;
}
