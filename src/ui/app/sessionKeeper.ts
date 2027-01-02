/**
 * Keeps the session: autosaves the open tabs a moment after each change and before the window closes, reopens
 * them at start, and offers the stored copies that were not reopened in the recovery dialog, where the
 * interrupted ones can be opened. Autosave stays off until the reopening has read the stored tabs. The tabs being
 * reopened, and a copy being opened from the dialog, are marked (ReopenMarker) until the active tab has been
 * drawn, so that a crash while reopening them makes the next start offer them as copies instead of reopening
 * them again; closing the window before then is no crash and takes them out of the marker. An app that ends
 * without a close request (quit from the macOS menu or Dock, logging out, a shutdown) is taken for a crash.
 */
import type { ProjectState } from '../../core/types/project.ts';
import { SessionSaver } from '../../tabs/session.ts';
import { indexedDbSessionStore, loadSession } from '../../tabs/sessionDb.ts';
import { ReopenMarker } from '../../tabs/reopenMarker.ts';
import {
  type IndexTab,
  type InterruptedKeptCopy,
  type KeptCopy,
  type LoadedSession,
  SESSION_DAMAGED,
  type SessionTab,
} from '../../tabs/sessionRecords.ts';
import type { Tabs } from '../../tabs/index.ts';
import { type ProjectReport, hydrateProject, projectWarning } from '../../project/format.ts';
import { onWindowClose } from '../../platform/window.ts';
import { safeStorage } from '../../platform/storage.ts';
import { openRecoveryDialog } from '../dialogs/recovery.ts';
import { freePath, heldByAnotherTab, tabHolding } from './tabFiles.ts';
import { paintedFrame, type Signal } from '../dom.ts';
import { errorMessage, logShownError } from '../errors.ts';
import { notify } from '../toast.ts';
import { log } from '../../platform/log.ts';

const AUTOSAVE_MS = 1500;

/**
 * Settles once the active tab has been drawn: the preview builds its model in one frame and draws it in the
 * next, which uploads its artwork to the GPU; the frame after shows it was painted. Animation frames wait while
 * the window is hidden.
 */
function activeTabDrawn(): Promise<void> {
  return paintedFrame().then(paintedFrame).then(paintedFrame);
}

export interface SessionKeeper {
  /** Marks the session changed: it is saved a moment later, or when the reopening is done. */
  scheduleAutosave: () => void;
  /**
   * Reopens the tabs of the last session, then calls `whenDone`; autosave starts only if the stored tabs could
   * be read.
   */
  reopen: (whenDone: () => void) => void;
}

/** Settles once no render runs. */
function renderEnded(renderBusy: Signal<boolean>): Promise<void> {
  return new Promise((resolve) => {
    if (!renderBusy.value) {
      resolve();
      return;
    }
    const stop = renderBusy.subscribe((busy) => {
      if (busy) {
        return;
      }
      stop();
      resolve();
    });
  });
}

/**
 * Runs `work` with the tabs `ids` marked as being reopened, and unmarks them once the active tab has been drawn after
 * it. A failure is no crash: it unmarks them at once, so the next start tries them as usual.
 */
async function whileMarked<T>(marker: ReopenMarker, ids: string[], work: () => Promise<T>): Promise<T> {
  marker.begin(ids);
  let result: T;
  try {
    result = await work();
  } catch (e) {
    marker.finish(ids);
    throw e;
  }
  // The rest of the start does not wait for the drawing.
  void activeTabDrawn().then(() => marker.finish(ids));
  return result;
}

/** A stored tab to reopen, with its project's state. */
interface ReopenedTab extends IndexTab {
  state: ProjectState;
}

/** The stored tabs decoded, with what was left out of them all together. */
interface HydratedTabs {
  reopened: ReopenedTab[];
  leftOut: ProjectReport;
  failedArtwork: number;
}

/** Decodes the projects of the stored tabs, one after another. */
async function hydrateTabs(stored: SessionTab[]): Promise<HydratedTabs> {
  const reopened: ReopenedTab[] = [];
  let failedArtwork = 0;
  const leftOut = { settings: 0, artwork: 0 };
  for (const tab of stored) {
    const { state, failed } = await hydrateProject(tab.file);
    failedArtwork += failed;
    leftOut.settings += tab.report.settings;
    leftOut.artwork += tab.report.artwork;
    reopened.push({ id: tab.id, name: tab.name, path: tab.path, dirty: tab.dirty, state });
  }
  return { reopened, leftOut, failedArtwork };
}

/**
 * Adds the reopened tabs at the end, not shown. Of two tabs that hold one file (possible in a session from before
 * that was refused), the second opens without it.
 */
function addReopened(tabs: Tabs, reopened: ReopenedTab[]): void {
  for (const r of reopened) {
    const path = freePath(tabs, r.path);
    tabs.add(r.state, { id: r.id, name: r.name, path, dirty: r.dirty, activate: false, position: 'end' });
  }
}

/** Tells the user what the reopening did: the tabs it reopened, recovered or missed, and what it left out. */
function reportReopening(loaded: LoadedSession, { reopened, leftOut, failedArtwork }: HydratedTabs): void {
  const { indexDamaged, recovered, missing } = loaded;
  if (indexDamaged && reopened.length > 0) {
    notify.warning(SESSION_DAMAGED);
  } else if (recovered) {
    notify.warning(`Projects reopened from their stored copies: ${recovered}. Check them and save them to files.`);
  }
  if (reopened.length > 0) {
    notify.info(`Reopened the projects that were open: ${reopened.length}`);
  }
  if (missing) {
    notify.warning(`Projects that could not be reopened: ${missing}. Open them again from their files.`);
  }
  const warning = projectWarning(leftOut, failedArtwork, 'session');
  if (warning) {
    notify.warning(warning);
  }
}

/**
 * Reports how autosaves end: a lasting failure is logged once, not at every pause in editing, and a different one
 * again; a failure is shown once per run; and the log tells when autosave works again.
 */
function autosaveReporter(): { saved: () => void; failed: (e: unknown) => void } {
  /** Whether a failure was shown in this run. */
  let failureShown = false;
  /** The message of the failure last logged while autosave keeps failing; null while it works. */
  let lastFailure: string | null = null;
  return {
    saved() {
      if (lastFailure === null) {
        return;
      }
      lastFailure = null;
      log.info('Autosave works again');
    },
    failed(e) {
      const message = errorMessage(e);
      if (message !== lastFailure) {
        logShownError('Autosave failed', e);
      }
      lastFailure = message;
      // Once per run: the work is still open, but would not come back after a restart.
      if (!failureShown) {
        failureShown = true;
        notify.error(
          'Your open projects could not be saved for the next start. They are still open: save them to files to keep them.',
          message,
        );
      }
    },
  };
}

/**
 * Keeps the session of `tabs`: autosaves when the tabs change and before the window closes. `renderBusy` is set
 * while a render runs, which a copy opened from the recovery dialog waits for.
 */
export function keepSession(tabs: Tabs, renderBusy: Signal<boolean>): SessionKeeper {
  const session = new SessionSaver(indexedDbSessionStore);
  /** The stored tabs whose reopening did not finish at the last start, and the ones this start reopens. */
  const marker = new ReopenMarker(safeStorage);
  let reopening = true;
  /**
   * False until the last session is reopened, and for the whole run when it could not be: autosave
   * then stays off, so the stored tabs are kept for the next start instead of being overwritten. A
   * damaged index is no such failure: its tabs are reopened from their records, and the next save
   * writes a new index.
   */
  let sessionReadable = false;
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  let autosaveDirty = false;
  const autosaveResult = autosaveReporter();
  /** The save in progress (or the last one); the close flush waits for it. Never rejects. */
  let saving: Promise<void> = Promise.resolve();
  /** The stored copies the reopening did not open: the recovery dialog offers them once it is done. */
  let kept: KeptCopy[] = [];

  const autosaveNow = (): Promise<void> => {
    clearTimeout(autosaveTimer);
    if (!autosaveDirty || reopening || !sessionReadable) {
      return saving;
    }
    autosaveDirty = false;
    saving = session.save(tabs.snapshot(), tabs.activeId).then(autosaveResult.saved, autosaveResult.failed);
    return saving;
  };
  const scheduleAutosave = () => {
    autosaveDirty = true;
    // While the session is being reopened, only remember that there is unsaved work; the reopening
    // flushes it when done (writing now could overwrite the records we are still reading).
    if (reopening) {
      return;
    }
    clearTimeout(autosaveTimer);
    autosaveTimer = globalThis.setTimeout(() => void autosaveNow(), AUTOSAVE_MS);
  };
  // Tabs opened, closed, renamed or switched change the session too.
  tabs.subscribe(scheduleAutosave);
  onWindowClose(() => {
    // A reopening the window closes during did not crash: the next start reopens its tabs as usual. In a
    // browser this also runs when the page is hidden, so there a crash after that is not caught.
    marker.cancel();
    return autosaveNow();
  });

  /**
   * Removes a copy the user saved to a file or deleted in the recovery dialog from the session, with
   * the open tabs as they are now. Rejects when it stays stored.
   */
  function forgetKept(id: string): Promise<void> {
    const done = session.forget(id, tabs.snapshot(), tabs.activeId).then(() => marker.forget(id));
    // The close flush waits for it, like for an autosave.
    saving = done.catch(() => undefined);
    return done;
  }

  /**
   * Opens an interrupted copy in a tab with its id, as the reopening would have, and makes it an open tab of the
   * session again; its record is kept. Artwork that cannot be decoded is left out and reported. During a render
   * the tab is added when the render ends, since the stage must keep its project. Until it has been drawn it is
   * marked like a reopened tab, so a crash marks it again. Rejects only on an unexpected failure, and the copy
   * then stays a kept copy.
   */
  function openInterrupted(copy: InterruptedKeptCopy): Promise<void> {
    return whileMarked(marker, [copy.id], async () => {
      const { state, failed } = await hydrateProject(copy.project.file);
      if (renderBusy.value) {
        notify.info('The project opens when the render ends.');
        await renderEnded(renderBusy);
      }
      const initial = tabs.activeId;
      const replaceInitial = tabs.activeIsPristine();
      // When an open tab holds the copy's file, the copy opens without one.
      tabs.add(state, {
        id: copy.id,
        name: copy.name,
        path: freePath(tabs, copy.path),
        dirty: copy.dirty,
        position: 'end',
      });
      // Only now, in the same run as the tab was added: no save comes in between, and a failed add keeps the entry.
      session.reopen(copy.id);
      if (replaceInitial) {
        tabs.close(initial);
      }
      const warning = projectWarning(copy.project.report, failed, 'session');
      if (warning) {
        notify.warning(warning);
      }
    });
  }

  /** Refuses to save a copy to a file that an open tab holds, which would write over it. */
  function refuseHeld(path: string, name: string): string | null {
    return tabHolding(tabs, path) ? heldByAnotherTab(name) : null;
  }

  /**
   * Opens the stored tabs at the end of the tab strip and makes them the session's open tabs, with the kept copies,
   * and lets autosave write. The stored active tab is shown in place of the first tab while that is untouched.
   */
  async function adoptSession(loaded: LoadedSession): Promise<HydratedTabs> {
    const { session: stored } = loaded;
    const hydrated = await hydrateTabs(stored.tabs);
    const { reopened } = hydrated;
    // The user may already have started working in the first tab while we were loading: keep it.
    const initial = tabs.activeId;
    const replaceInitial = tabs.activeIsPristine() && reopened.length > 0;
    addReopened(tabs, reopened);
    // The kept copies stay in the index, and their records are deleted only when the user chooses to.
    session.adopt(
      reopened.map((r) => r.id),
      loaded.kept,
    );
    ({ kept } = loaded);
    // Nothing else may change: mark the session for the save that runs right after the reopening, so the
    // index is rewritten without the dropped entries and with every record it should list.
    if (loaded.repair) {
      autosaveDirty = true;
    }
    // Reopened without an error: autosave may write from now on.
    sessionReadable = true;
    if (replaceInitial) {
      tabs.activate(reopened.some((r) => r.id === stored.activeId) ? stored.activeId : reopened[0].id);
      tabs.close(initial);
    }
    return hydrated;
  }

  /** Reopens the tabs of the last session (their unsaved changes included). */
  async function reopenSession(): Promise<void> {
    // The tabs the marker marks come back as kept copies, without decoding their artwork.
    const loaded = await loadSession(marker.marked);
    if (!loaded) {
      marker.keepOnly([]);
      // Nothing was stored: autosave may write from now on.
      sessionReadable = true;
      return;
    }
    marker.keepOnly(loaded.kept.map((t) => t.id));
    // Until the reopened tabs are added and drawn, a crash makes the next start keep them as kept copies.
    const reopeningIds = loaded.session.tabs.map((t) => t.id);
    reportReopening(loaded, await whileMarked(marker, reopeningIds, () => adoptSession(loaded)));
  }

  return {
    scheduleAutosave,
    reopen(whenDone) {
      reopenSession()
        .catch((e) => {
          logShownError('Could not reopen the session', e);
          notify.error(
            'The projects that were open last time could not be reopened, and open projects are not saved automatically. Save them to files to keep them.',
            errorMessage(e),
          );
        })
        .finally(() => {
          reopening = false;
          // The reopening marked the session for a save (to repair the index), or edits made meanwhile
          // were only marked dirty: save them now.
          if (autosaveDirty) {
            void autosaveNow();
          }
          if (kept.length > 0) {
            void openRecoveryDialog(kept, { forget: forgetKept, open: openInterrupted, refuse: refuseHeld });
          }
          kept = [];
          whenDone();
        });
    },
  };
}
