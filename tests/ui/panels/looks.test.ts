/**
 * Tests the Looks tab's logic in src/ui/panels/looks.ts: reading a looks file, loading looks from files (named
 * apart, and all or none), saving them to a file, renaming and deleting a look, and deleting damaged stored looks,
 * each with what the user is asked and told.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCENE } from '../../../src/core/defaults.ts';
import type { Look } from '../../../src/core/types/project.ts';
import { UserError } from '../../../src/core/errors.ts';
import { saveBlob } from '../../../src/platform/files.ts';
import { log } from '../../../src/platform/log.ts';
import {
  LooksError,
  type LooksSaver,
  lookFromScene,
  NOT_A_LOOKS_FILE,
  toLooksFile,
} from '../../../src/project/looks.ts';
import { confirmDialog, promptDialog } from '../../../src/ui/dialogs/modal.ts';
import {
  deleteLook,
  deleteStoredLooks,
  importLooks,
  readLooksFile,
  renameLook,
  saveLooksFile,
} from '../../../src/ui/panels/looks.ts';
import { notify } from '../../../src/ui/toast.ts';

vi.mock('../../../src/platform/files', () => ({ saveBlob: vi.fn(), pickFiles: vi.fn() }));
vi.mock('../../../src/ui/dialogs/modal', () => ({ confirmDialog: vi.fn(), promptDialog: vi.fn() }));
vi.mock('../../../src/ui/toast', () => ({
  notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../src/platform/log', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

const look = (name: string): Look => lookFromScene(name, DEFAULT_SCENE, { includeCamera: false });
const looksFile = (name: string, looks: Look[]) => new File([JSON.stringify(toLooksFile(looks))], name);

describe('readLooksFile', () => {
  it('gives the looks of a looks file', async () => {
    expect(await readLooksFile(looksFile('looks.json', [look('Warm'), look('Cool')]))).toEqual([
      look('Warm'),
      look('Cool'),
    ]);
  });

  it('refuses a file that is not JSON as not a looks file', async () => {
    await expect(readLooksFile(new File(['not json'], 'looks.json'))).rejects.toThrow(new LooksError(NOT_A_LOOKS_FILE));
  });

  it('refuses a file that cannot be read with a UserError that says what to check', async () => {
    const unreadable = { name: 'looks.json', text: () => Promise.reject(new Error('locked')) } as unknown as File;
    const error = await readLooksFile(unreadable).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UserError);
    expect((error as Error).message).toMatch(/^The file could not be read: .* then load it again\.$/u);
  });
});

describe('importLooks', () => {
  it('takes the looks of every file, named apart from the list and from each other', async () => {
    const files = [looksFile('a.json', [look('Warm'), look('Cool')]), looksFile('b.json', [look('warm')])];
    const imported = await importLooks(files, [look('Cool')]);
    expect(imported?.map((l) => l.name)).toEqual(['Warm', 'Cool 2', 'warm 2']);
  });

  it('takes no look when one file fails, and shows which', async () => {
    const files = [looksFile('a.json', [look('Warm')]), new File(['{}'], 'broken.json')];
    expect(await importLooks(files, [])).toBeNull();
    expect(notify.error).toHaveBeenCalledWith('Could not load looks', `broken.json: ${NOT_A_LOOKS_FILE}`);
    expect(log.warn).toHaveBeenCalledWith('Could not load looks from broken.json', expect.any(UserError));
  });
});

describe('saveLooksFile', () => {
  it('saves the looks as a looks file and names it in a toast', async () => {
    vi.mocked(saveBlob).mockResolvedValue('my-looks.json');
    await saveLooksFile([look('Warm')]);
    const [blob, name, filters] = vi.mocked(saveBlob).mock.calls[0];
    expect(JSON.parse(await blob.text())).toEqual(toLooksFile([look('Warm')]));
    expect(name).toBe('mockup-director-looks.json');
    expect(filters).toEqual([{ name: 'JSON', extensions: ['json'] }]);
    expect(notify.success).toHaveBeenCalledWith('Saved', 'my-looks.json');
  });

  it('says there is nothing to save without looks, and asks for no file', async () => {
    await saveLooksFile([]);
    expect(saveBlob).not.toHaveBeenCalled();
    expect(notify.info).toHaveBeenCalledWith('You have no saved looks yet. Save the current look first.');
  });

  it('tells nothing when the file dialog is canceled, and shows a failed write', async () => {
    vi.mocked(saveBlob).mockResolvedValueOnce(null);
    await saveLooksFile([look('Warm')]);
    expect(notify.success).not.toHaveBeenCalled();
    vi.mocked(saveBlob).mockRejectedValueOnce(new UserError('The disk is full. Free some space, then try again.'));
    await saveLooksFile([look('Warm')]);
    expect(notify.error).toHaveBeenCalledWith(
      'Could not save the looks file',
      'The disk is full. Free some space, then try again.',
    );
  });
});

describe('renameLook', () => {
  it('gives the look the name typed, made unique', async () => {
    const looks = [look('Warm'), look('Cool')];
    vi.mocked(promptDialog).mockResolvedValue('cool');
    expect(await renameLook(looks, 0)).toBe(true);
    expect(looks.map((l) => l.name)).toEqual(['cool 2', 'Cool']);
    expect(vi.mocked(promptDialog).mock.calls[0][0]).toMatchObject({ title: 'Rename look', value: 'Warm' });
  });

  it('keeps the name when the dialog is canceled', async () => {
    const looks = [look('Warm')];
    vi.mocked(promptDialog).mockResolvedValue(null);
    expect(await renameLook(looks, 0)).toBe(false);
    expect(looks).toEqual([look('Warm')]);
  });
});

describe('deleteLook', () => {
  it('deletes the look once the user confirms', async () => {
    const looks = [look('Warm'), look('Cool')];
    vi.mocked(confirmDialog).mockResolvedValue(true);
    expect(await deleteLook(looks, 1)).toBe(true);
    expect(looks).toEqual([look('Warm')]);
    expect(vi.mocked(confirmDialog).mock.calls[0][0]).toMatchObject({ title: 'Delete look “Cool”?', danger: true });
  });

  it('keeps the look when the user cancels', async () => {
    const looks = [look('Warm')];
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await deleteLook(looks, 0)).toBe(false);
    expect(looks).toEqual([look('Warm')]);
  });
});

describe('deleteStoredLooks', () => {
  const saver = (result: 'saved' | 'kept' | 'failed') =>
    ({ save: vi.fn(), replaceDamaged: vi.fn(() => result) }) as unknown as LooksSaver;

  it('deletes the damaged looks once the user confirms, and says so', async () => {
    const s = saver('saved');
    vi.mocked(confirmDialog).mockResolvedValue(true);
    expect(await deleteStoredLooks(s)).toBe(true);
    expect(s.replaceDamaged).toHaveBeenCalled();
    expect(notify.success).toHaveBeenCalledWith('Deleted the saved looks');
  });

  it('tells and logs every failure to delete them', async () => {
    vi.mocked(confirmDialog).mockResolvedValue(true);
    for (let i = 0; i < 2; i++) {
      await deleteStoredLooks(saver('failed'));
    }
    expect(notify.error).toHaveBeenCalledTimes(2);
    expect(notify.error).toHaveBeenCalledWith(
      'Could not delete the saved looks',
      'The storage for looks is full or blocked. Save your looks to a file to keep them.',
    );
    expect(log.error).toHaveBeenCalledTimes(2);
  });

  it('deletes nothing when the user cancels', async () => {
    const s = saver('saved');
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await deleteStoredLooks(s)).toBe(false);
    expect(s.replaceDamaged).not.toHaveBeenCalled();
  });
});
