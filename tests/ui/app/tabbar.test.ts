/**
 * Tests the tab bar's logic in src/ui/app/tabbar.ts: the name a project tab shows (the project's name, or "Untitled"
 * numbered from the second on), the tab the arrow, Home and End keys move to, closing a tab with the middle button,
 * and scrolling the strip to show a tab.
 */
import { describe, expect, it, vi } from 'vitest';
import type { TabInfo } from '../../../src/tabs/index.ts';
import { focusTarget, middleClickClose, revealInStrip, tabLabel } from '../../../src/ui/app/tabbar.ts';
import { Signal } from '../../../src/ui/dom.ts';

const tab = (name: string, untitledNumber: number): TabInfo => ({
  id: 'tab-1',
  name,
  path: null,
  untitledNumber,
  dirty: false,
  active: true,
});

describe('tabLabel', () => {
  it("shows the project's name", () => {
    expect(tabLabel(tab('Album cover', 0))).toBe('Album cover');
    expect(tabLabel(tab('Album cover', 3))).toBe('Album cover');
  });

  it('calls the first project never saved "Untitled" and numbers the others', () => {
    expect(tabLabel(tab('', 1))).toBe('Untitled');
    expect(tabLabel(tab('', 2))).toBe('Untitled 2');
    expect(tabLabel(tab('', 12))).toBe('Untitled 12');
  });
});

describe('focusTarget', () => {
  const ids = ['a', 'b', 'c'];

  it('moves right and left, wrapping around at the ends', () => {
    expect(focusTarget('ArrowRight', ids, 0)).toBe('b');
    expect(focusTarget('ArrowRight', ids, 2)).toBe('a');
    expect(focusTarget('ArrowLeft', ids, 1)).toBe('a');
    expect(focusTarget('ArrowLeft', ids, 0)).toBe('c');
  });

  it('moves to the first tab with Home and the last with End', () => {
    expect(focusTarget('Home', ids, 1)).toBe('a');
    expect(focusTarget('End', ids, 1)).toBe('c');
  });

  it('moves nowhere for other keys', () => {
    expect(focusTarget('Enter', ids, 1)).toBeUndefined();
    expect(focusTarget('ArrowUp', ids, 1)).toBeUndefined();
  });
});

describe('middleClickClose', () => {
  /** A mouse event of `button`, which records whether its default was prevented. */
  const press = (button: number) => ({ button, preventDefault: vi.fn() }) as unknown as MouseEvent;

  function setup({ busy = false }: { busy?: boolean } = {}) {
    const onClose = vi.fn();
    const close = middleClickClose({ onClose, busy: new Signal(busy) });
    return { onClose, close };
  }

  it('closes a tab pressed and released with the middle button, without auto-scrolling', () => {
    const { onClose, close } = setup();
    const down = press(1);
    close.on('a').mousedown(down);
    close.on('a').mouseup(press(1));
    expect(down.preventDefault).toHaveBeenCalled();
    expect(onClose.mock.calls).toEqual([['a']]);
  });

  it('closes nothing when the button is released over another tab or after a cancel', () => {
    const { onClose, close } = setup();
    close.on('a').mousedown(press(1));
    close.on('b').mouseup(press(1));
    close.on('a').mousedown(press(1));
    close.cancel();
    close.on('a').mouseup(press(1));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves the other buttons alone', () => {
    const { onClose, close } = setup();
    const down = press(0);
    close.on('a').mousedown(down);
    close.on('a').mouseup(press(0));
    expect(down.preventDefault).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes nothing while a render runs', () => {
    const { onClose, close } = setup({ busy: true });
    close.on('a').mousedown(press(1));
    close.on('a').mouseup(press(1));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('revealInStrip', () => {
  /** A strip 300 px wide scrolled to `scrollLeft`, and a tab 100 px wide at `offsetLeft`. */
  function reveal(scrollLeft: number, offsetLeft: number): number {
    const list = { scrollLeft, clientWidth: 300 } as HTMLElement;
    revealInStrip(list, { offsetLeft, offsetWidth: 100 } as HTMLElement);
    return list.scrollLeft;
  }

  it('leaves the strip where it is when the tab is in view, with 4 px to spare', () => {
    expect(reveal(100, 104)).toBe(100);
    expect(reveal(100, 296)).toBe(100);
  });

  it('scrolls left to a tab before the view and right to a tab after it', () => {
    expect(reveal(100, 50)).toBe(46);
    expect(reveal(100, 400)).toBe(204);
  });
});
