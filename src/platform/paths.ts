/**
 * Comparing file paths as the system does: whether two paths name the same file.
 */
import { system as current, type System } from './system.ts';

/**
 * Whether `a` and `b` are the same file's path on `on`: on Windows without regard to case, with `/` and `\` alike;
 * on macOS without regard to case or to how accented letters are composed, as its file systems compare names; on
 * Linux exactly. Only the text is compared: links and relative paths are not resolved.
 */
export function samePath(a: string, b: string, on: System = current): boolean {
  if (on === 'linux') {
    return a === b;
  }
  return comparable(a, on) === comparable(b, on);
}

function comparable(path: string, on: 'windows' | 'macos'): string {
  if (on === 'windows') {
    return path.replace(/\\/gu, '/').toLowerCase();
  }
  return path.normalize('NFC').toLowerCase();
}
