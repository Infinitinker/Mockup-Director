/**
 * Tests how the batch dialog in src/ui/dialogs/batch/index.ts writes the ZIP file: where the user chooses, with a
 * toast naming it, and what it reports when the user cancels or the write fails.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserError } from '../../../../src/core/errors.ts';
import { saveBlob } from '../../../../src/platform/files.ts';
import type { ZipWriter } from '../../../../src/render/zip.ts';
import { saveZip } from '../../../../src/ui/dialogs/batch/index.ts';
import { notify } from '../../../../src/ui/toast.ts';

vi.mock('../../../../src/platform/files', () => ({ saveBlob: vi.fn(), pickFiles: vi.fn() }));
vi.mock('../../../../src/ui/toast', () => ({
  notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../../src/platform/log', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

const zip = new Blob(['PK'], { type: 'application/zip' });
const images = { finish: () => zip } as unknown as ZipWriter;

describe('saveZip', () => {
  it('saves the ZIP file under a batch name and names it in a toast', async () => {
    vi.mocked(saveBlob).mockResolvedValue('mockup-director-batch.zip');
    expect(await saveZip(images)).toEqual({ kind: 'written', name: 'mockup-director-batch.zip' });
    const [blob, name, filters] = vi.mocked(saveBlob).mock.calls[0];
    expect(blob).toBe(zip);
    expect(name).toMatch(/^mockup-director-batch-.*\.zip$/u);
    expect(filters).toEqual([{ name: 'ZIP', extensions: ['zip'] }]);
    expect(notify.success).toHaveBeenCalledWith('ZIP file written', 'mockup-director-batch.zip');
  });

  it('reports a canceled file dialog without a toast', async () => {
    vi.mocked(saveBlob).mockResolvedValue(null);
    expect(await saveZip(images)).toEqual({ kind: 'canceled' });
    expect(notify.success).not.toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('shows a failed write and reports it', async () => {
    vi.mocked(saveBlob).mockRejectedValue(new UserError('The disk is full. Free some space, then try again.'));
    expect(await saveZip(images)).toEqual({ kind: 'failed' });
    expect(notify.error).toHaveBeenCalledWith(
      'Could not write the ZIP file',
      'The disk is full. Free some space, then try again.',
    );
  });
});
