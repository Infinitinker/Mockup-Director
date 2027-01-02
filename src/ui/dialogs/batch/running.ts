/**
 * The batch dialog's running phase: the progress, a note while the batch stops, and Cancel, which asks it to stop
 * after the current item.
 */
import { h } from '../../dom.ts';
import { textButton } from '../../controls/buttons.ts';
import { createProgress } from '../../controls/progress.ts';

export interface RunningPhase {
  /** Fills the dialog's content and actions with the phase. */
  show: () => void;
  /** Shows the item at `index` of `total`, called `label`, as the one being rendered. */
  setProgress: (index: number, total: number, label: string) => void;
  /** Asks the batch to stop after the current item, and shows the phase again; nothing once that was asked. */
  cancel: () => void;
  /** True once the batch was asked to stop. */
  isCanceled: () => boolean;
  /** Starts a new run, which was not asked to stop. */
  reset: () => void;
}

/** The running phase of one dialog, shown in its `content` and `actions`. */
export function createRunning(content: HTMLElement, actions: HTMLElement): RunningPhase {
  // The progress, updated in place while running.
  const progress = createProgress({ className: 'batch-progress', textClassName: 'batch-progress-text' });
  const stoppingNote = h('p', { class: 'ctl-note', text: 'Stopping after the current item…', attrs: { hidden: true } });
  let cancelRequested = false;

  const show = () => {
    stoppingNote.hidden = !cancelRequested;
    content.replaceChildren(progress.el, stoppingNote);
    const cancel = textButton('Cancel', '', () => {
      cancelRequested = true;
      cancel.disabled = true;
      stoppingNote.hidden = false;
    });
    cancel.disabled = cancelRequested;
    actions.replaceChildren(cancel);
  };

  return {
    show,
    setProgress: (index, total, label) => progress.set(index / total, `${index + 1} / ${total}: ${label}`),
    cancel: () => {
      if (cancelRequested) {
        return;
      }
      cancelRequested = true;
      show();
    },
    isCanceled: () => cancelRequested,
    reset: () => {
      cancelRequested = false;
    },
  };
}
