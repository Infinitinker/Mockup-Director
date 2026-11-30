/**
 * Tests comparing file paths in src/platform/paths.ts as each system does, with the system passed in, so all three
 * run on any system.
 */
import { describe, expect, it } from 'vitest';
import { samePath } from '../../src/platform/paths.ts';

describe('samePath', () => {
  it('on Windows, ignores case and takes / and \\ alike', () => {
    expect(samePath('C:\\Projects\\Box.mdproj', 'c:/projects/BOX.MDPROJ', 'windows')).toBe(true);
    expect(samePath('C:\\Projects\\Box.mdproj', 'C:\\Projects\\Box 2.mdproj', 'windows')).toBe(false);
  });

  it('on macOS, ignores case and how accented letters are composed', () => {
    expect(samePath('/Users/a/Box.mdproj', '/users/A/box.MDPROJ', 'macos')).toBe(true);
    expect(samePath('/Users/a/Ok\u0142adka Caf\u00e9.mdproj', '/Users/a/ok\u0142adka cafe\u0301.mdproj', 'macos')).toBe(
      true,
    );
    expect(samePath('/Users/a/Box.mdproj', '/Users/a\\Box.mdproj', 'macos')).toBe(false);
  });

  it('on Linux, compares exactly', () => {
    expect(samePath('/home/a/Box.mdproj', '/home/a/Box.mdproj', 'linux')).toBe(true);
    expect(samePath('/home/a/Box.mdproj', '/home/a/box.mdproj', 'linux')).toBe(false);
  });
});
