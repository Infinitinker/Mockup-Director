/**
 * Tests tools/e2e-build.mjs: the arguments it gives the Tauri CLI, with --locked for Cargo.
 */
import { describe, expect, it } from 'vitest';
import { tauriArguments } from '../../tools/e2e-build.mjs';

const OWN = ['build', '--debug', '--no-bundle', '--features', 'e2e', '--config', 'src-tauri/tauri.e2e.conf.json'];

describe('tauriArguments', () => {
  it('passes --locked to Cargo when given no arguments', () => {
    expect(tauriArguments([])).toEqual([...OWN, '--', '--locked']);
  });

  it('keeps a Tauri argument before the -- it appends', () => {
    expect(tauriArguments(['--verbose'])).toEqual([...OWN, '--verbose', '--', '--locked']);
  });

  it('puts --locked right after a -- the arguments have, before their Cargo arguments', () => {
    expect(tauriArguments(['--verbose', '--', '--offline'])).toEqual([
      ...OWN,
      '--verbose',
      '--',
      '--locked',
      '--offline',
    ]);
  });

  it('does not pass --locked twice', () => {
    expect(tauriArguments(['--', '--locked'])).toEqual([...OWN, '--', '--locked']);
  });
});
