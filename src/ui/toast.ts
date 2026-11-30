/**
 * Non-blocking notifications (a stack centered below the toolbar). Errors stay longer and repeated identical
 * messages are de-duplicated (e.g. a model failing on every slider step).
 */
import { h } from './dom.ts';
import { ICONS } from './icons.ts';
import { log } from '../platform/log.ts';

type ToastKind = 'info' | 'success' | 'error' | 'warning';

/** The log level of each kind, when the interface is not mounted yet. */
const LOG_LEVEL = { info: 'info', success: 'info', warning: 'warn', error: 'error' } as const;
/** How long each kind stays on screen, ms. */
const DURATION_MS: Record<ToastKind, number> = { info: 3200, success: 3200, warning: 5500, error: 7000 };

let container: HTMLElement | null = null;
const recent = new Map<string, number>();

export function mountToasts(parent: HTMLElement): void {
  container = h('div', { class: 'toasts', attrs: { 'aria-live': 'polite', 'aria-atomic': 'false' } });
  parent.appendChild(container);
}

function toast(kind: ToastKind, title: string, detail?: string): void {
  const key = `${kind}|${title}|${detail ?? ''}`;
  const now = Date.now();
  const last = recent.get(key);
  if (last && now - last < 3000) {
    return;
  }
  recent.set(key, now);
  if (recent.size > 50) {
    recent.clear();
  }

  if (!container) {
    // The interface is not mounted yet – at least log it.
    log[LOG_LEVEL[kind]](`${title}${detail ? `: ${detail}` : ''}`);
    return;
  }
  const icon = { info: ICONS.info, success: ICONS.check, warning: ICONS.warn, error: ICONS.warn }[kind];
  const el = h(
    'div',
    { class: `toast toast-${kind}`, attrs: { role: kind === 'error' ? 'alert' : 'status' } },
    h('span', { class: 'toast-icon', html: icon }),
    h(
      'div',
      { class: 'toast-body' },
      h('div', { class: 'toast-title', text: title }),
      detail ? h('div', { class: 'toast-detail', text: detail }) : null,
    ),
  );
  const close = h('button', {
    class: 'toast-close',
    html: ICONS.close,
    title: 'Close',
    label: 'Close',
    attrs: { type: 'button' },
    on: { click: () => dismiss() },
  });
  el.appendChild(close);
  container.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));

  let gone = false;
  const dismiss = () => {
    if (gone) {
      return;
    }
    gone = true;
    el.classList.remove('show');
    el.classList.add('hide');
    setTimeout(() => el.remove(), 250);
  };
  setTimeout(dismiss, DURATION_MS[kind]);
  // Keep at most 4 toasts on screen.
  while (container.children.length > 4) {
    container.firstElementChild?.remove();
  }
}

export const notify = {
  info: (title: string, detail?: string) => toast('info', title, detail),
  success: (title: string, detail?: string) => toast('success', title, detail),
  warning: (title: string, detail?: string) => toast('warning', title, detail),
  error: (title: string, detail?: string) => toast('error', title, detail),
};
