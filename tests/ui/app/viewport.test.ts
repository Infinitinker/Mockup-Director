/**
 * Tests the viewport's file drops in src/ui/app/viewport.ts: a dropped project file opens, otherwise the dropped
 * images go into the model's slots, and the viewport is marked while files are dragged over it, through nested
 * enters and leaves.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../../src/ui/context.ts';
import { acceptFileDrops, openDropped } from '../../../src/ui/app/viewport.ts';
import { dragEvent, fakeElement } from '../fakeElement.ts';

const file = (name: string, type = '') => new File([], name, { type });

function fakeCommands() {
  const commands = { openProject: vi.fn(async () => undefined), assignArtwork: vi.fn(async () => undefined) };
  return { ctx: { commands } as unknown as Pick<AppContext, 'commands'>, commands };
}

describe('openDropped', () => {
  it('opens the first project file and ignores the rest', () => {
    const { ctx, commands } = fakeCommands();
    const project = file('Cover.mdproj');
    openDropped(ctx, [file('front.png', 'image/png'), project, file('Other.mdproj')]);
    expect(commands.openProject.mock.calls).toEqual([[project]]);
    expect(commands.assignArtwork).not.toHaveBeenCalled();
  });

  it('puts the image files into the slots, known by their type or their extension', () => {
    const { ctx, commands } = fakeCommands();
    const images = [file('a.png', 'image/png'), file('b.JPEG'), file('c.heic'), file('d.heif'), file('e.svg')];
    openDropped(ctx, [...images, file('notes.txt', 'text/plain')]);
    expect(commands.assignArtwork.mock.calls).toEqual([[images]]);
    expect(commands.openProject).not.toHaveBeenCalled();
  });

  it('does nothing for files it does not take', () => {
    const { ctx, commands } = fakeCommands();
    openDropped(ctx, [file('notes.txt', 'text/plain'), file('archive.zip')]);
    openDropped(ctx, []);
    expect(commands.assignArtwork).not.toHaveBeenCalled();
    expect(commands.openProject).not.toHaveBeenCalled();
  });
});

describe('acceptFileDrops', () => {
  it('marks the viewport while files are over it, through nested enters and leaves', () => {
    const { el, classes, fire } = fakeElement();
    acceptFileDrops(el, vi.fn());
    const drag = dragEvent([file('a.png')]);
    fire('dragenter', drag);
    fire('dragenter', drag);
    expect(classes.has('dragging')).toBe(true);
    fire('dragleave', drag);
    expect(classes.has('dragging')).toBe(true);
    fire('dragleave', drag);
    expect(classes.has('dragging')).toBe(false);
  });

  it('ignores a drag without files', () => {
    const { el, classes, fire } = fakeElement();
    acceptFileDrops(el, vi.fn());
    fire('dragenter', dragEvent([], ['text/plain']));
    expect(classes.has('dragging')).toBe(false);
  });

  it('offers to copy the files dragged over it', () => {
    const { el, fire } = fakeElement();
    acceptFileDrops(el, vi.fn());
    const drag = dragEvent([file('a.png')]);
    fire('dragover', drag);
    expect(drag.dataTransfer.dropEffect).toBe('copy');
  });

  it('hands the dropped files on and clears the mark, however many enters came before', () => {
    const { el, classes, fire } = fakeElement();
    const onDrop = vi.fn();
    acceptFileDrops(el, onDrop);
    const files = [file('a.png'), file('b.png')];
    fire('dragenter', dragEvent(files));
    fire('dragenter', dragEvent(files));
    fire('drop', dragEvent(files));
    expect(onDrop.mock.calls).toEqual([[files]]);
    expect(classes.has('dragging')).toBe(false);
    fire('dragenter', dragEvent(files));
    expect(classes.has('dragging')).toBe(true);
    fire('dragleave', dragEvent(files));
    expect(classes.has('dragging')).toBe(false);
  });
});
