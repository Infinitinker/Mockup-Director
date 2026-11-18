/**
 * Tests the marker of the tabs being reopened (src/tabs/reopenMarker.ts) with a fake storage:
 * what it holds at start, what keepOnly, begin, finish, cancel and forget write (for the reopening, and for a marked
 * copy opened from the recovery dialog), and that a damaged value is ignored and logged, never thrown.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeyValueStorage } from '../../src/core/types/project.ts';
import { REOPENING_KEY, ReopenMarker } from '../../src/tabs/reopenMarker.ts';

/** A storage that keeps the items in a map, and refuses every write while `full` is set. */
function fakeStorage(stored?: string): KeyValueStorage & { items: Map<string, string>; full: boolean } {
  const items = new Map<string, string>(stored === undefined ? [] : [[REOPENING_KEY, stored]]);
  return {
    items,
    full: false,
    get(key) {
      return items.get(key) ?? null;
    },
    set(key, value) {
      if (this.full) {
        return false;
      }
      items.set(key, value);
      return true;
    },
    remove(key) {
      if (this.full) {
        return false;
      }
      items.delete(key);
      return true;
    },
  };
}

/** The ids the marker has stored; null when the key is not there. */
function storedIds(storage: { items: Map<string, string> }): unknown {
  const value = storage.items.get(REOPENING_KEY);
  return value === undefined ? null : JSON.parse(value);
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('ReopenMarker marking and taking out', () => {
  it('holds nothing when nothing is stored', () => {
    const marker = new ReopenMarker(fakeStorage());
    expect([...marker.marked]).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('holds the ids of the reopening that did not finish', () => {
    const marker = new ReopenMarker(fakeStorage('["a","b"]'));
    expect([...marker.marked]).toEqual(['a', 'b']);
  });

  it('keeps only the marked ids still kept, and marks the tabs being reopened next to them until drawn', () => {
    const storage = fakeStorage('["a","gone"]');
    const marker = new ReopenMarker(storage);
    // 'gone' was deleted meanwhile, and 'n' is a kept copy for another reason: neither was marked for it.
    marker.keepOnly(['a', 'n']);
    expect(storedIds(storage)).toEqual(['a']);
    marker.begin(['b', 'c']);
    expect(storedIds(storage)).toEqual(['a', 'b', 'c']);
    marker.finish(['b', 'c']);
    expect(storedIds(storage)).toEqual(['a']);
  });

  it('writes nothing when every marked id is still a kept copy', () => {
    const storage = fakeStorage('[ "a" ]');
    new ReopenMarker(storage).keepOnly(['a', 'b']);
    expect(storage.items.get(REOPENING_KEY)).toBe('[ "a" ]');
  });

  it('removes the key when the reopening is done and nothing is marked', () => {
    const storage = fakeStorage('["gone"]');
    const marker = new ReopenMarker(storage);
    marker.keepOnly([]);
    marker.begin(['a']);
    expect(storedIds(storage)).toEqual(['a']);
    marker.finish(['a']);
    expect(storage.items.has(REOPENING_KEY)).toBe(false);
  });

  it('does not mark a tab twice', () => {
    const storage = fakeStorage('["a"]');
    new ReopenMarker(storage).begin(['a', 'b']);
    expect(storedIds(storage)).toEqual(['a', 'b']);
  });

  it('marks a marked copy being opened until it is drawn, then takes it out', () => {
    const storage = fakeStorage('["a","b"]');
    const marker = new ReopenMarker(storage);
    marker.keepOnly(['a', 'b']);
    marker.begin(['a']);
    // A crash now marks it again at the next start.
    expect(storedIds(storage)).toEqual(['b', 'a']);
    // It is no marked copy any more: forgetting marked copies does not take it out.
    marker.forget('a');
    expect(storedIds(storage)).toEqual(['b', 'a']);
    marker.finish(['a']);
    expect(storedIds(storage)).toEqual(['b']);
  });

  it('keeps a copy being opened marked when the reopening that started before it finishes', () => {
    const storage = fakeStorage('["a"]');
    const marker = new ReopenMarker(storage);
    marker.keepOnly(['a']);
    marker.begin(['r']);
    marker.begin(['a']);
    marker.finish(['r']);
    expect(storedIds(storage)).toEqual(['a']);
    marker.finish(['a']);
    expect(storage.items.has(REOPENING_KEY)).toBe(false);
  });

  it('takes out a marked id the user saved or deleted, and removes the key with the last one', () => {
    const storage = fakeStorage('["a","b"]');
    const marker = new ReopenMarker(storage);
    marker.keepOnly(['a', 'b']);
    marker.forget('a');
    expect(storedIds(storage)).toEqual(['b']);
    marker.forget('other');
    expect(storedIds(storage)).toEqual(['b']);
    marker.forget('b');
    expect(storage.items.has(REOPENING_KEY)).toBe(false);
  });
});

describe('ReopenMarker when the window closes or a marked copy is forgotten meanwhile', () => {
  it('takes the tabs being reopened out when the window closes first, and keeps the marked ones', () => {
    const storage = fakeStorage('["a","h"]');
    const marker = new ReopenMarker(storage);
    marker.begin(['b', 'c']);
    // A marked copy being opened from the recovery dialog too.
    marker.begin(['h']);
    marker.cancel();
    expect(storedIds(storage)).toEqual(['a']);
    // The reopening may still end afterwards (a browser page shown again).
    marker.finish(['b', 'c']);
    expect(storedIds(storage)).toEqual(['a']);
  });

  it('removes the key when the window closes during a reopening that holds nothing', () => {
    const storage = fakeStorage();
    const marker = new ReopenMarker(storage);
    marker.begin(['a']);
    marker.cancel();
    expect(storage.items.has(REOPENING_KEY)).toBe(false);
  });

  it('writes nothing when the window closes with no reopen under way', () => {
    const storage = fakeStorage('["a","gone"]');
    const marker = new ReopenMarker(storage);
    marker.keepOnly(['a']);
    marker.begin(['b']);
    marker.finish(['b']);
    storage.items.set(REOPENING_KEY, 'untouched');
    marker.cancel();
    expect(storage.items.get(REOPENING_KEY)).toBe('untouched');
  });

  it('keeps the tabs being reopened marked when a marked copy is forgotten meanwhile', () => {
    const storage = fakeStorage('["a","b"]');
    const marker = new ReopenMarker(storage);
    marker.begin(['c']);
    marker.forget('a');
    expect(storedIds(storage)).toEqual(['b', 'c']);
    // The finish that follows does not bring the forgotten one back.
    marker.finish(['c']);
    expect(storedIds(storage)).toEqual(['b']);
  });
});

describe('ReopenMarker with a damaged value or a full storage', () => {
  it('ignores a damaged value and logs it', () => {
    for (const stored of ['not json', '{"a":1}', '"a"', 'null', '7']) {
      warn.mockClear();
      const marker = new ReopenMarker(fakeStorage(stored));
      expect([...marker.marked]).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
    }
  });

  it('leaves out the entries that are not ids, and logs them', () => {
    const marker = new ReopenMarker(fakeStorage('["a", 7, "", null, "b"]'));
    expect([...marker.marked]).toEqual(['a', 'b']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not throw when the marker cannot be written', () => {
    const storage = fakeStorage('["a"]');
    storage.full = true;
    const marker = new ReopenMarker(storage);
    marker.keepOnly([]);
    marker.begin(['b']);
    marker.finish(['b']);
    marker.forget('a');
    expect(storedIds(storage)).toEqual(['a']);
  });
});
