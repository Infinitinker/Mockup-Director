/**
 * Tests the open tabs: adding, switching and closing them, when a tab is dirty, the snapshot the session saver
 * reads, the state of a tab without switching to it, and the state of a new project.
 */
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RENDER, DEFAULT_SCENE } from '../../src/core/defaults.ts';
import { MODELS, getModel } from '../../src/models/registry.ts';
import { Tabs, freshProject } from '../../src/tabs/index.ts';
import { Store } from '../../src/tabs/store.ts';
import { projectState, fakeImage } from '../fixtures.ts';

function setup(): { store: Store; tabs: Tabs } {
  const store = new Store(projectState());
  return { store, tabs: new Tabs(store, () => projectState()) };
}

/** One undo step: closes the change burst so the next edit is recorded separately. */
function edit(store: Store, value: number): void {
  store.update(['params'], (s) => {
    s.params.box = { width: value };
  });
  store.endBurst();
}

const ids = (tabs: Tabs) => tabs.list().map((t) => t.id);

describe('Tabs when adding', () => {
  it('starts with one clean, active, untitled tab', () => {
    const { tabs } = setup();
    const listed = tabs.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: tabs.activeId, name: '', untitledNumber: 1, dirty: false, active: true });
  });

  it('activates added tabs and numbers untitled ones 1, 2, …', () => {
    const { store, tabs } = setup();
    const second = tabs.add(projectState('dvd'));
    expect(tabs.activeId).toBe(second);
    expect(store.state.modelId).toBe('dvd');
    tabs.add(projectState());
    expect(tabs.list().map((t) => t.untitledNumber)).toEqual([1, 2, 3]);
    expect(
      tabs
        .list()
        .filter((t) => t.active)
        .map((t) => t.id),
    ).toEqual([tabs.activeId]);
  });

  it('adds a tab in the background when asked', () => {
    const { tabs } = setup();
    const first = tabs.activeId;
    const second = tabs.add(projectState(), { activate: false, name: 'Box' });
    expect(tabs.activeId).toBe(first);
    expect(tabs.tab(second)).toMatchObject({ name: 'Box', untitledNumber: 0, dirty: false, active: false });
  });
});

describe('Tabs when editing and saving', () => {
  it('is dirty after an edit, clean after saving and clean again after undoing to the saved point', () => {
    const { store, tabs } = setup();
    edit(store, 1);
    expect(tabs.list()[0].dirty).toBe(true);

    tabs.markSaved(tabs.activeId, store.revision, 'Box', null);
    expect(tabs.list()[0]).toMatchObject({ name: 'Box', untitledNumber: 0, dirty: false });

    edit(store, 2);
    expect(tabs.list()[0].dirty).toBe(true);
    store.undo();
    expect(tabs.list()[0].dirty).toBe(false);
    store.undo();
    expect(tabs.list()[0].dirty).toBe(true);
  });

  it("keeps the path of a tab's file: given when added, replaced when saved, in the tabs and the snapshot", () => {
    const { store, tabs } = setup();
    expect(tabs.list()[0].path).toBeNull();
    const opened = tabs.add(projectState(), { name: 'Box', path: '/projects/Box.mdproj' });
    expect(tabs.tab(opened)?.path).toBe('/projects/Box.mdproj');

    tabs.markSaved(opened, store.revision, 'Box copy', '/projects/Box copy.mdproj');
    expect(tabs.tab(opened)).toMatchObject({ name: 'Box copy', path: '/projects/Box copy.mdproj' });
    expect(tabs.snapshot().map((t) => t.path)).toEqual([null, '/projects/Box copy.mdproj']);

    tabs.activate(tabs.list()[0].id);
    tabs.markActiveOpened('Book', '/projects/Book.mdproj');
    expect(tabs.list()[0]).toMatchObject({ name: 'Book', path: '/projects/Book.mdproj', dirty: false });
  });

  it('keeps a tab dirty while another tab is active', () => {
    const { store, tabs } = setup();
    const first = tabs.activeId;
    edit(store, 1);
    tabs.add(projectState());
    expect(tabs.tab(first)?.dirty).toBe(true);
    expect(tabs.list()[1].dirty).toBe(false);
  });

  it('notifies listeners when the active tab becomes dirty, not on every edit', () => {
    const { store, tabs } = setup();
    const listener = vi.fn();
    tabs.subscribe(listener);
    edit(store, 1);
    edit(store, 2);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('marks the given tab saved, even when another tab became active during the save', () => {
    const { store, tabs } = setup();
    edit(store, 1);
    const first = tabs.activeId;
    const { revision } = store;
    // A project opened from the system while the save dialog is open becomes the active tab.
    const second = tabs.add(projectState());
    tabs.markSaved(first, revision, 'Box', null);
    expect(tabs.tab(first)).toMatchObject({ name: 'Box', dirty: false, active: false });
    expect(tabs.tab(second)).toMatchObject({ name: '', untitledNumber: 2, active: true });
  });

  it('keeps edits made while the file was written unsaved', () => {
    const { store, tabs } = setup();
    edit(store, 1);
    const { revision } = store;
    edit(store, 2);
    tabs.markSaved(tabs.activeId, revision, 'Box', null);
    expect(tabs.tab(tabs.activeId)).toMatchObject({ name: 'Box', dirty: true });
  });

  it('ignores marking a closed tab saved', () => {
    const { store, tabs } = setup();
    const first = tabs.activeId;
    tabs.add(projectState());
    tabs.close(first);
    expect(() => tabs.markSaved(first, store.revision, 'Box', null)).not.toThrow();
    expect(tabs.list().map((t) => t.name)).toEqual(['']);
  });
});

describe('Tabs when switching and closing', () => {
  it('lets listeners read the tabs while switching (the store notifies in the middle of a swap)', () => {
    const { store, tabs } = setup();
    edit(store, 10);
    const second = tabs.add(projectState());
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const seen: string[][] = [];
    tabs.subscribe(() => seen.push(tabs.list().map((t) => `${t.active ? '*' : ''}${t.dirty ? 'dirty' : 'clean'}`)));
    store.subscribe(() => tabs.list());
    tabs.cycle(-1);
    tabs.activate(second);
    expect(errors).not.toHaveBeenCalled();
    expect(seen).toEqual([
      ['*dirty', 'clean'],
      ['dirty', '*clean'],
    ]);
    errors.mockRestore();
  });

  it('switches tabs with activate() and wraps around with cycle()', () => {
    const { store, tabs } = setup();
    const first = tabs.activeId;
    const second = tabs.add(projectState('dvd'));
    const third = tabs.add(projectState('cd'));

    tabs.cycle(1);
    expect(tabs.activeId).toBe(first);
    expect(store.state.modelId).toBe('box');
    tabs.cycle(-1);
    expect(tabs.activeId).toBe(third);
    tabs.activate(second);
    expect(tabs.activeId).toBe(second);
    expect(store.state.modelId).toBe('dvd');
  });

  it('activates the next tab when the active one closes, or the previous one when it was last', () => {
    const { tabs } = setup();
    const first = tabs.activeId;
    const second = tabs.add(projectState());
    const third = tabs.add(projectState());

    tabs.activate(second);
    tabs.close(second);
    expect(ids(tabs)).toEqual([first, third]);
    expect(tabs.activeId).toBe(third);

    tabs.close(third);
    expect(ids(tabs)).toEqual([first]);
    expect(tabs.activeId).toBe(first);
  });

  it('disposes the artwork of a closed tab, and only that', () => {
    const { store, tabs } = setup();
    const closed = fakeImage('closed.png');
    const kept = fakeImage('kept.png');
    store.update(['artwork'], (s) => {
      s.artwork.box = { front: kept.asset };
    });
    store.endBurst();
    const other = tabs.add({ ...projectState(), artwork: { box: { front: closed.asset } } }, { activate: false });

    tabs.close(other);

    expect(closed.dispose).toHaveBeenCalledTimes(1);
    expect(kept.dispose).not.toHaveBeenCalled();
  });

  it('leaves one new empty tab when the last tab closes', () => {
    const { store, tabs } = setup();
    const first = tabs.activeId;
    edit(store, 1);

    tabs.close(first);

    const listed = tabs.list();
    expect(listed).toHaveLength(1);
    expect(listed[0].id).not.toBe(first);
    expect(listed[0]).toMatchObject({ name: '', dirty: false, active: true });
    expect(store.state.params).toEqual({});
    expect(store.canUndo).toBe(false);
  });
});

describe('Tabs when reading their state', () => {
  it('snapshot() returns every tab with its state and revision, in tab order', () => {
    const { store, tabs } = setup();
    const first = tabs.activeId;
    edit(store, 1);
    const firstRevision = store.revision;
    const second = tabs.add(projectState('dvd'), { name: 'Disc' });
    const secondRevision = store.revision;
    tabs.activate(first);

    const snap = tabs.snapshot();

    expect(snap.map((t) => t.id)).toEqual([first, second]);
    expect(snap[0]).toMatchObject({ name: '', dirty: true, revision: firstRevision });
    expect(snap[0].state.params.box).toEqual({ width: 1 });
    expect(snap[1]).toMatchObject({ name: 'Disc', dirty: false, revision: secondRevision });
    expect(snap[1].state.modelId).toBe('dvd');
  });

  it('state() returns the state of an active or a waiting tab without switching, and undefined for no tab', () => {
    const { store, tabs } = setup();
    const first = tabs.activeId;
    const second = tabs.add(projectState('dvd'));
    expect(tabs.state(second)).toBe(store.state);
    expect(tabs.state(first)?.modelId).toBe('box');
    expect(tabs.activeId).toBe(second);
    expect(tabs.state('none')).toBeUndefined();
  });

  it('activeIsPristine() is true only for an untouched, unnamed tab', () => {
    const { store, tabs } = setup();
    expect(tabs.activeIsPristine()).toBe(true);
    edit(store, 1);
    expect(tabs.activeIsPristine()).toBe(false);
    tabs.markSaved(tabs.activeId, store.revision, 'Box', null);
    expect(tabs.activeIsPristine()).toBe(false);
    tabs.add(projectState());
    expect(tabs.activeIsPristine()).toBe(true);
  });
});

describe('freshProject', () => {
  it("starts from the defaults with the model's camera over the default one", () => {
    const box = getModel('box');
    expect(freshProject('box')).toEqual({
      modelId: 'box',
      params: {},
      artwork: {},
      scene: { ...DEFAULT_SCENE, camera: { ...DEFAULT_SCENE.camera, ...box.defaultCamera } },
      render: DEFAULT_RENDER,
    });
  });

  it('takes the first model for an unknown id', () => {
    expect(freshProject('no-such-model').modelId).toBe(MODELS[0].id);
  });

  it('gives a copy: changing it leaves the defaults alone', () => {
    const project = freshProject('box');
    project.scene.camera.yaw = 123;
    project.scene.background.color = '#123456';
    project.render.width = 7;
    expect(DEFAULT_SCENE.camera.yaw).not.toBe(123);
    expect(DEFAULT_SCENE.background.color).toBe('#f4f5f7');
    expect(DEFAULT_RENDER.width).not.toBe(7);
  });
});
