/**
 * What the batch dialog shows once a batch has rendered: the count, what became of the ZIP file the
 * file dialog was asked for, whether it offers Try again…, and whether Escape closes it.
 */

/** What became of the ZIP file: written under a name, not written (the file dialog was canceled), or the write failed. */
export type ZipWrite = { kind: 'written'; name: string } | { kind: 'canceled' } | { kind: 'failed' };

/** The counts of a finished run that the result shows. */
export interface BatchCounts {
  done: number;
  total: number;
  /** Stopped by the user before all items were rendered. */
  canceled: boolean;
}

export interface BatchOutcome {
  /** The done count: "Done: 3 of 4." or "Stopped. Done: 2 of 4." */
  count: string;
  /** What became of the ZIP file, or null when nothing was rendered and no file dialog opened. */
  zip: string | null;
  /** The ZIP file could not be written, so the result offers Try again… next to Close. */
  retry: boolean;
  /** Escape closes the result like Close, except after a failed write, where the user chooses. */
  escapeCloses: boolean;
}

/** The result of a run that rendered `counts`, with what `write` did; `write` is null when nothing was rendered. */
export function batchOutcome(counts: BatchCounts, write: ZipWrite | null): BatchOutcome {
  const count = `${counts.canceled ? 'Stopped. ' : ''}Done: ${counts.done} of ${counts.total}.`;
  if (!write) {
    return { count, zip: null, retry: false, escapeCloses: true };
  }
  switch (write.kind) {
    case 'written':
      return { count, zip: `Wrote the ZIP file “${write.name}”.`, retry: false, escapeCloses: true };
    case 'canceled':
      return { count, zip: 'The ZIP file was not written.', retry: false, escapeCloses: true };
    case 'failed':
      return { count, zip: 'The ZIP file could not be written.', retry: true, escapeCloses: false };
  }
}
