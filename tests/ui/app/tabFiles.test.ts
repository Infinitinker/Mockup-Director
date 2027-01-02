/**
 * Tests which open tab holds a project file in src/ui/app/tabFiles.ts, and the path a project about to open in a tab
 * may keep: a session from 0.1.0-beta.1 may hold two tabs with one file, and the recovery dialog may open a kept copy
 * whose file an open tab holds; in both, the project that comes second opens without a file.
 */
import { describe, expect, it } from 'vitest';
import { Store } from '../../../src/tabs/store.ts';
import { Tabs } from '../../../src/tabs/index.ts';
import { freePath, tabHolding } from '../../../src/ui/app/tabFiles.ts';
import { projectState } from '../../fixtures.ts';

const BOX = '/projects/Box.mdproj';

function setup() {
  const store = new Store(projectState('box'));
  return new Tabs(store, () => projectState('box'));
}

describe('tabHolding', () => {
  it('finds the tab whose file is at the path, leaving out the one asked to', () => {
    const tabs = setup();
    tabs.markActiveOpened('Box', BOX);
    const holder = tabs.activeId;
    tabs.add(projectState('box'));
    expect(tabHolding(tabs, BOX)?.id).toBe(holder);
    expect(tabHolding(tabs, BOX, holder)).toBeUndefined();
    expect(tabHolding(tabs, '/projects/Disc.mdproj')).toBeUndefined();
  });
});

describe('freePath', () => {
  it('opens the second of two stored tabs with one file without it', () => {
    const tabs = setup();
    for (const path of [BOX, BOX]) {
      tabs.add(projectState('box'), { name: 'Box', path: freePath(tabs, path) });
    }
    expect(tabs.list().map((t) => t.path)).toEqual([null, BOX, null]);
  });

  it('opens a kept copy whose file an open tab holds without it, and keeps its changes', () => {
    const tabs = setup();
    tabs.markActiveOpened('Box', BOX);
    tabs.add(projectState('box'), { name: 'Box', path: freePath(tabs, BOX), dirty: true });
    expect(tabs.tab(tabs.activeId)).toMatchObject({ name: 'Box', path: null, dirty: true });
  });

  it('keeps a path that no tab holds, and none', () => {
    const tabs = setup();
    expect(freePath(tabs, BOX)).toBe(BOX);
    expect(freePath(tabs, null)).toBeNull();
  });
});
