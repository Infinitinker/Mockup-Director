/**
 * Tests saving and opening projects: Save writes to the tab's file without asking and asks only for a project
 * without one, Save as always asks and the file picked becomes the tab's, a canceled or failed save leaves the
 * tab unsaved, a project picked with Open… opens with its file's path, and a project file is open in at most one
 * tab.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../../../src/core/errors.ts';
import { Store } from '../../../../src/tabs/store.ts';
import { Tabs } from '../../../../src/tabs/index.ts';
import { saveBlobAs, writeBlob } from '../../../../src/platform/files.ts';
import { pickProjectFiles } from '../../../../src/platform/opened.ts';
import { projectFileText, toProjectFile } from '../../../../src/project/format.ts';
import { createProjectCommands } from '../../../../src/ui/app/commands/projects.ts';
import { Signal } from '../../../../src/ui/dom.ts';
import { notify } from '../../../../src/ui/toast.ts';
import { projectState } from '../../../fixtures.ts';

vi.mock('../../../../src/platform/files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/platform/files')>()),
  saveBlobAs: vi.fn(),
  writeBlob: vi.fn(),
}));
vi.mock('../../../../src/platform/opened', () => ({ pickProjectFiles: vi.fn() }));
vi.mock('../../../../src/ui/toast', () => ({
  notify: { error: vi.fn(), warning: vi.fn(), info: vi.fn(), success: vi.fn() },
}));

const BOX = '/projects/Box.mdproj';

beforeEach(() => {
  // Opening marks the page busy; the tests run without a DOM.
  vi.stubGlobal('document', { body: { classList: { add: vi.fn(), remove: vi.fn() } } });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const store = new Store(projectState('box'));
  const tabs = new Tabs(store, () => projectState('box'));
  const commands = createProjectCommands({ store, tabs, renderBusy: new Signal(false) });
  return { store, tabs, commands };
}

/** One change to the active project, so its tab has something to save. */
function change(store: Store): void {
  store.update(['params'], (s) => {
    s.params.box = { width: 120 };
  });
  store.endBurst();
}

/** A tab that holds the project of the file at `path`, with a change not saved yet. */
function openedTab(store: Store, tabs: Tabs, path: string): string {
  tabs.markActiveOpened('Box', path);
  change(store);
  return tabs.activeId;
}

/** The paths the faked save dialog wrote to. */
let written: string[] = [];

/**
 * Makes the save dialog pick `path` and act as saveBlobAs does in the desktop app: a path it refuses is not
 * written. How paths are compared on each system is tested in tests/platform/paths.test.ts.
 */
function pickInSaveDialog(path: string, name: string): void {
  written = [];
  vi.mocked(saveBlobAs).mockImplementation(async (_blob, _suggested, _filters, opts) => {
    const refused = opts?.refuse?.(path, name);
    if (refused) {
      throw new UserError(refused);
    }
    written.push(path);
    return { name, path };
  });
}

describe('saveProject', () => {
  it('asks where to save a project without a file, and saves it there from then on', async () => {
    const { store, tabs, commands } = setup();
    change(store);
    vi.mocked(saveBlobAs).mockResolvedValue({ name: 'Box.mdproj', path: BOX });

    expect(await commands.saveProject()).toBe(true);
    expect(saveBlobAs).toHaveBeenCalledWith(
      expect.any(Blob),
      'project.mdproj',
      [expect.objectContaining({ extensions: ['mdproj'] })],
      { refuse: expect.any(Function) },
    );
    expect(tabs.tab(tabs.activeId)).toMatchObject({ name: 'Box', path: BOX, dirty: false });

    change(store);
    vi.mocked(writeBlob).mockResolvedValue('Box.mdproj');
    expect(await commands.saveProject()).toBe(true);
    expect(saveBlobAs).toHaveBeenCalledTimes(1);
    expect(writeBlob).toHaveBeenCalledWith(expect.any(Blob), BOX);
    expect(tabs.tab(tabs.activeId)?.dirty).toBe(false);
  });

  it("writes the project's file to its path", async () => {
    const { store, tabs, commands } = setup();
    const id = openedTab(store, tabs, BOX);
    vi.mocked(writeBlob).mockResolvedValue('Box.mdproj');

    expect(await commands.saveProject(id)).toBe(true);
    const blob = vi.mocked(writeBlob).mock.calls[0][0];
    expect(await blob.text()).toBe(projectFileText(toProjectFile(store.state)));
    expect(saveBlobAs).not.toHaveBeenCalled();
    expect(notify.success).toHaveBeenCalledWith('Project saved', 'Box.mdproj');
  });

  it('keeps the tab unsaved when its file cannot be written', async () => {
    const { store, tabs, commands } = setup();
    const id = openedTab(store, tabs, BOX);
    vi.mocked(writeBlob).mockRejectedValue(new UserError('“Box.mdproj” could not be saved: the folder is gone.'));

    expect(await commands.saveProject(id)).toBe(false);
    expect(tabs.tab(id)).toMatchObject({ path: BOX, dirty: true });
    expect(notify.error).toHaveBeenCalledWith(
      'Could not save the project',
      '“Box.mdproj” could not be saved: the folder is gone.',
    );
  });

  it('keeps the tab unsaved when the save dialog is canceled', async () => {
    const { store, tabs, commands } = setup();
    change(store);
    vi.mocked(saveBlobAs).mockResolvedValue(null);

    expect(await commands.saveProject()).toBe(false);
    expect(tabs.tab(tabs.activeId)).toMatchObject({ name: '', path: null, dirty: true });
  });
});

describe('saveProjectAs', () => {
  it('asks even for a project with a file, starting at that file, and saves to the new file from then on', async () => {
    const { store, tabs, commands } = setup();
    const id = openedTab(store, tabs, BOX);
    vi.mocked(saveBlobAs).mockResolvedValue({ name: 'Box copy.mdproj', path: '/projects/Box copy.mdproj' });

    expect(await commands.saveProjectAs()).toBe(true);
    expect(saveBlobAs).toHaveBeenCalledWith(expect.any(Blob), BOX, expect.any(Array), expect.any(Object));
    expect(writeBlob).not.toHaveBeenCalled();
    expect(tabs.tab(id)).toMatchObject({ name: 'Box copy', path: '/projects/Box copy.mdproj', dirty: false });
  });

  it('refuses a file that another tab holds, writing nothing, and keeps the tab as it was', async () => {
    const { store, tabs, commands } = setup();
    const other = openedTab(store, tabs, BOX);
    tabs.add(projectState('box'));
    const id = openedTab(store, tabs, '/projects/Disc.mdproj');
    pickInSaveDialog(BOX, 'Box.mdproj');

    expect(await commands.saveProjectAs()).toBe(false);
    expect(written).toEqual([]);
    expect(notify.error).toHaveBeenCalledWith(
      'Could not save the project',
      'The project file “Box.mdproj” is open in another tab. Save under another name, or close that tab first.',
    );
    expect(tabs.tab(id)).toMatchObject({ name: 'Box', path: '/projects/Disc.mdproj', dirty: true });
    expect(tabs.tab(other)).toMatchObject({ path: BOX });
  });

  it("saves to the tab's own file", async () => {
    const { store, tabs, commands } = setup();
    const id = openedTab(store, tabs, BOX);
    pickInSaveDialog(BOX, 'Box.mdproj');

    expect(await commands.saveProjectAs()).toBe(true);
    expect(written).toEqual([BOX]);
    expect(tabs.tab(id)).toMatchObject({ path: BOX, dirty: false });
  });

  it('keeps the tab on its file when the dialog is canceled', async () => {
    const { store, tabs, commands } = setup();
    const id = openedTab(store, tabs, BOX);
    vi.mocked(saveBlobAs).mockResolvedValue(null);

    expect(await commands.saveProjectAs()).toBe(false);
    expect(tabs.tab(id)).toMatchObject({ name: 'Box', path: BOX, dirty: true });
  });
});

describe('openProject', () => {
  it("opens the picked projects with their files' paths and reports the files that could not be read", async () => {
    const { tabs, commands } = setup();
    const text = projectFileText(toProjectFile(projectState('box')));
    const unreadable = new UserError('“Lost.mdproj” could not be found.');
    vi.mocked(pickProjectFiles).mockResolvedValue({
      projects: [{ file: new File([text], 'Box.mdproj'), path: BOX }],
      errors: [unreadable],
    });

    await commands.openProject();
    expect(tabs.list()).toEqual([expect.objectContaining({ name: 'Box', path: BOX, dirty: false })]);
    expect(notify.error).toHaveBeenCalledWith('Could not open the project', '“Lost.mdproj” could not be found.');
  });

  it('switches to the tab that holds a picked file instead of opening it again', async () => {
    const { store, tabs, commands } = setup();
    const holder = openedTab(store, tabs, BOX);
    tabs.add(projectState('box'));
    const text = projectFileText(toProjectFile(projectState('box')));
    vi.mocked(pickProjectFiles).mockResolvedValue({
      projects: [{ file: new File([text], 'Box.mdproj'), path: BOX }],
      errors: [],
    });

    await commands.openProject();
    expect(tabs.list()).toHaveLength(2);
    expect(tabs.activeId).toBe(holder);
    expect(tabs.tab(holder)?.dirty).toBe(true);
    expect(notify.success).not.toHaveBeenCalled();
  });

  it('opens a file picked twice at once in one tab', async () => {
    const { tabs, commands } = setup();
    const text = projectFileText(toProjectFile(projectState('box')));
    vi.mocked(pickProjectFiles).mockResolvedValue({
      projects: [
        { file: new File([text], 'Box.mdproj'), path: BOX },
        { file: new File([text], 'Box.mdproj'), path: BOX },
      ],
      errors: [],
    });

    await commands.openProject();
    expect(tabs.list()).toEqual([expect.objectContaining({ name: 'Box', path: BOX })]);
  });

  it('opens a dropped project without a path, so saving it asks where', async () => {
    const { tabs, commands } = setup();
    const text = projectFileText(toProjectFile(projectState('box')));

    await commands.openProject(new File([text], 'Box.mdproj'));
    expect(pickProjectFiles).not.toHaveBeenCalled();
    expect(tabs.list()).toEqual([expect.objectContaining({ name: 'Box', path: null })]);
  });
});
