/**
 * Checks src-tauri/tauri.conf.json against the files it must agree with (package.json and LICENSE), the
 * one license of the app, the GPL-3.0-or-later, in package.json, Cargo.toml and LICENSE, and the
 * identifier and data folder of each build: the release, the app run from source and the end-to-end tests.
 */
import { describe, expect, it } from 'vitest';
import license from '../LICENSE?raw';
import pkg from '../package.json' with { type: 'json' };
import cargo from '../src-tauri/Cargo.toml?raw';
import tauri from '../src-tauri/tauri.conf.json' with { type: 'json' };
import dev from '../src-tauri/tauri.dev.conf.json' with { type: 'json' };
import e2e from '../src-tauri/tauri.e2e.conf.json' with { type: 'json' };
import { E2E_DATA_FOLDER } from './e2e/folders.ts';

describe('tauri.conf.json', () => {
  it('reads the version from package.json, the only version', () => {
    expect(tauri.version).toBe('../package.json');
  });

  it('has the copyright line of LICENSE', () => {
    const line = license.split(/\r?\n/u).find((text) => text.startsWith('Copyright'));
    expect(tauri.bundle.copyright).toBe(line);
  });
});

describe('the license', () => {
  it('has one license, the GPL-3.0-or-later', () => {
    expect(pkg.license).toBe('GPL-3.0-or-later');
    expect(cargo).toMatch(/^license = "GPL-3\.0-or-later"$/mu);
    expect(license).toContain('GNU GENERAL PUBLIC LICENSE');
    expect(license).toContain('Version 3, 29 June 2007');
  });
});

describe('each build', () => {
  it('keeps its data in a folder named after the app', () => {
    expect(tauri.app.appDirectoriesOverride).toBe(`$LOCALDATA/${tauri.productName}`);
    expect(dev.app.appDirectoriesOverride).toBe(`$LOCALDATA/${tauri.productName} Dev`);
    expect(e2e.app.appDirectoriesOverride).toBe(`$LOCALDATA/${E2E_DATA_FOLDER}`);
    expect(E2E_DATA_FOLDER).toBe(`${tauri.productName} E2E`);
  });

  it('has its own identifier, which names its single-instance lock', () => {
    expect(dev.identifier).toBe(`${tauri.identifier}.dev`);
    expect(e2e.identifier).toBe(`${tauri.identifier}.e2e`);
  });
});
