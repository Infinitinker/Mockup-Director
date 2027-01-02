/**
 * The system the app runs on, as far as the interface needs to know it.
 */

/** The systems Mockup Director runs on. */
export type System = 'windows' | 'macos' | 'linux';

const platform =
  (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
  navigator.platform ||
  navigator.userAgent;

/** True on macOS (and Apple's mobile systems), where shortcuts use ⌘ instead of Ctrl. */
export const isMac: boolean = /Mac|iPhone|iPad|iPod/iu.test(platform);

/** Windows's platform strings. */
const WINDOWS = /Win/iu;

/** The system the app runs on, from the same platform string: one that is neither Windows nor Apple's is Linux. */
export const system: System = systemOf();

function systemOf(): System {
  if (WINDOWS.test(platform)) {
    return 'windows';
  }
  return isMac ? 'macos' : 'linux';
}
