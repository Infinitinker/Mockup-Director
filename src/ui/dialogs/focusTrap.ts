/**
 * The focus trap of the modal dialogs: Tab and Shift+Tab keep the focus inside the dialog, wrapping at its ends.
 */

/**
 * Keeps Tab and Shift+Tab inside `dialog`, among its controls that `canFocus` accepts, wrapping at its ends.
 * Returns false, and does nothing, when it has no such control.
 */
export function trapFocus(dialog: HTMLElement, e: KeyboardEvent, canFocus: (el: HTMLElement) => boolean): boolean {
  const focusables = Array.from(dialog.querySelectorAll<HTMLElement>('button, input, select, textarea')).filter(
    canFocus,
  );
  if (focusables.length === 0) {
    return false;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  // Focus falls back to <body> when the focused element is replaced or removed: pull it back in.
  if (!dialog.contains(document.activeElement)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
  return true;
}
