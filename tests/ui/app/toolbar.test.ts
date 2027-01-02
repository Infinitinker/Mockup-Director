/**
 * Tests the tooltip of the app's name in src/ui/app/toolbar.ts: the version, then the license and copyright.
 */
import { describe, expect, it } from 'vitest';
import { brandTitle } from '../../../src/ui/app/toolbar.ts';

describe('brandTitle', () => {
  it('names the version, then the license and the copyright', () => {
    expect(brandTitle('1.2.3').split('\n')).toEqual([
      'Mockup Director 1.2.3',
      'Free software under the GPL-3.0-or-later. Copyright © 2026 Infinitinker.',
    ]);
  });
});
