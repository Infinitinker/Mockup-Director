/**
 * Tests what the batch dialog shows after a run in src/ui/dialogs/batch/outcome.ts: the count, what became
 * of the ZIP file, when it offers Try again… and when Escape closes it.
 */
import { describe, expect, it } from 'vitest';
import { batchOutcome } from '../../../../src/ui/dialogs/batch/outcome.ts';

const finished = { done: 3, total: 4, canceled: false };

describe('batchOutcome', () => {
  it('names the ZIP file it wrote, and closes on Escape', () => {
    expect(batchOutcome(finished, { kind: 'written', name: 'batch.zip' })).toEqual({
      count: 'Done: 3 of 4.',
      zip: 'Wrote the ZIP file “batch.zip”.',
      retry: false,
      escapeCloses: true,
    });
  });

  it('says that the ZIP file was not written when the file dialog was canceled', () => {
    expect(batchOutcome(finished, { kind: 'canceled' })).toEqual({
      count: 'Done: 3 of 4.',
      zip: 'The ZIP file was not written.',
      retry: false,
      escapeCloses: true,
    });
  });

  it('offers Try again… after a failed write, and leaves Escape to the user’s choice', () => {
    expect(batchOutcome(finished, { kind: 'failed' })).toEqual({
      count: 'Done: 3 of 4.',
      zip: 'The ZIP file could not be written.',
      retry: true,
      escapeCloses: false,
    });
  });

  it('says nothing of a ZIP file when nothing was rendered', () => {
    expect(batchOutcome({ done: 0, total: 2, canceled: false }, null)).toEqual({
      count: 'Done: 0 of 2.',
      zip: null,
      retry: false,
      escapeCloses: true,
    });
  });

  it('says that a canceled run stopped', () => {
    expect(batchOutcome({ done: 2, total: 4, canceled: true }, { kind: 'written', name: 'a.zip' }).count).toBe(
      'Stopped. Done: 2 of 4.',
    );
  });
});
