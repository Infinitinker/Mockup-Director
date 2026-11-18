/**
 * Whether the page runs inside the Tauri desktop shell or in a browser (dev mode / web preview): the one check the
 * other platform modules and the interface make before they use the shell.
 */
import { isTauri } from '@tauri-apps/api/core';

/** True when running inside the Tauri desktop shell. */
export function inDesktopApp(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}
