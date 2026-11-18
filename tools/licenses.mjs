#!/usr/bin/env node
/**
 * Checks the license of every npm package in package-lock.json against ALLOWED (npm run licenses),
 * and exits with code 1 when a package has a license outside it (e.g. AGPL or GPL-2.0-only) or none that
 * BUILD_ONLY_EXCEPTIONS does not accept, or when an exception matches no installed package.
 * Rust crates are checked by cargo-deny (src-tauri/deny.toml); tools/notices.mjs writes the notices.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

/** The word AND in a license expression. */
const AND = /\bAND\b/u;
/** AND between the parts of a license expression. */
const AND_SEPARATOR = /\s+AND\s+/u;
/** OR between the choices of a license expression. */
const OR_SEPARATOR = /\s+OR\s+/u;
/** The `git+` before a repository's address. */
const GIT_PREFIX = /^git\+/u;
/** The `.git` after a repository's address. */
const GIT_SUFFIX = /\.git$/u;
/** A package's folder up to its name. */
const NODE_MODULES_PATH = /^.*node_modules\//u;

/**
 * An entry of package-lock.json's `packages`, keyed by its folder: the fields this check reads, and
 * the root entry's `name` (unread: the name comes from the folder), so a lock with it type-checks.
 * @typedef {{ name?: string, version?: string, license?: string, dev?: boolean, resolved?: string, integrity?: string }} LockEntry
 */

/**
 * The parts of package-lock.json this check reads.
 * @typedef {{ packages?: Record<string, LockEntry> }} PackageLock
 */

/**
 * The parts of an installed package's package.json this check reads.
 * @typedef {{ license?: string | { type?: string }, repository?: string | { url?: string } }} Manifest
 */

/**
 * An npm package as npmPackages lists it.
 * @typedef {object} NpmPackage
 * @property {string} path The folder, relative to the project.
 * @property {string} name
 * @property {string | undefined} version
 * @property {string | null} license An SPDX expression, or null when the package names none.
 * @property {string | null} repository
 * @property {boolean} shipped Whether it is a production dependency, bundled into the app.
 * @property {string | null} resolved The URL of its archive in the registry, from the lock.
 * @property {string | null} integrity The archive's checksum, from the lock (`sha512-<base64>`).
 */

/**
 * What checkLicenses found.
 * @typedef {object} LicenseCheck
 * @property {NpmPackage[]} bad The packages with a license outside ALLOWED, or none, that no exception accepts.
 * @property {NpmPackage[]} excepted The build-only packages an exception accepts.
 * @property {string[]} stale The exceptions (`name@version`) that match no installed package.
 */

/**
 * The licenses compatible with the app's GPL-3.0-or-later: permissive licenses, MPL-2.0, the LGPL 2.1 and
 * 3.0, the GPL-2.0-or-later, and the GPL-3.0, only and or-later. Never AGPL or GPL-2.0-only.
 */
export const ALLOWED = new Set([
  'MIT',
  'MIT-0',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'ISC',
  'Zlib',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'CC-BY-4.0',
  'Python-2.0',
  'Unlicense',
  'MPL-2.0',
  'LGPL-2.1-only',
  'LGPL-2.1-or-later',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'GPL-2.0-or-later',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
]);

/**
 * Build-only packages whose license is outside ALLOWED, accepted because they never ship: each by its
 * exact name and version (`name@version`), with the reason. An exception applies only to a package that
 * is a dev dependency alone (`dev` in package-lock.json, so no shipped package depends on it); another
 * version of the package is checked as usual, and an exception that matches no installed package fails
 * the check, so that it is removed.
 * @type {ReadonlyMap<string, string>}
 */
export const BUILD_ONLY_EXCEPTIONS = new Map([
  ['argparse@3.0.4', 'PSF-2.0, a permissive license; the end-to-end test runner (mocha, via js-yaml) uses it'],
  ['css-value@0.0.1', 'names no license; WebdriverIO parses CSS values with it in the end-to-end tests'],
  ['spdx-exceptions@2.5.0', 'CC-BY-3.0, a license for data; the WebdriverIO CLI checks license names with it'],
]);

/**
 * Whether an SPDX expression like "MIT", "(MIT OR Apache-2.0)" or "MIT AND Zlib" can be met with the
 * licenses `accepts` takes: a choice when one of them is taken, a combination only when all are.
 * @param {string | null | undefined} expr
 * @param {(id: string) => boolean} accepts
 * @returns {boolean}
 */
export function satisfies(expr, accepts) {
  if (!expr || typeof expr !== 'string') {
    return false;
  }
  const clean = expr.replace(/[()]/gu, ' ').trim();
  if (AND.test(clean)) {
    return clean.split(AND_SEPARATOR).every((p) => satisfies(p, accepts));
  }
  return clean.split(OR_SEPARATOR).some((id) => accepts(id.trim()));
}

/**
 * Accepts SPDX expressions like "MIT", "(MIT OR Apache-2.0)", "MIT AND Zlib" whose licenses ALLOWED holds.
 * @param {string | null} expr
 * @returns {boolean}
 */
export function isAllowed(expr) {
  return satisfies(expr, (id) => ALLOWED.has(id));
}

/**
 * A JSON file, parsed but not checked.
 * @param {string} path
 * @returns {unknown}
 */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * The package.json of an installed package, or null when it is not installed (an optional platform binary).
 * @param {string} path
 * @returns {Manifest | null}
 */
function manifestOf(path) {
  try {
    return /** @type {Manifest} */ (readJson(join(path, 'package.json')));
  } catch {
    return null;
  }
}

/**
 * A package's license: from package-lock.json, else from its package.json.
 * @param {LockEntry} entry
 * @param {Manifest | null} manifest
 * @returns {string | null}
 */
function licenseOf(entry, manifest) {
  if (typeof entry.license === 'string') {
    return entry.license;
  }
  if (typeof manifest?.license === 'string') {
    return manifest.license;
  }
  if (typeof manifest?.license?.type === 'string') {
    return manifest.license.type;
  }
  return null;
}

/**
 * A package's repository URL, without `git+` and `.git`.
 * @param {Manifest | null} manifest
 * @returns {string | null}
 */
function repositoryOf(manifest) {
  const repo = manifest?.repository;
  const url = typeof repo === 'string' ? repo : repo?.url;
  return url ? url.replace(GIT_PREFIX, '').replace(GIT_SUFFIX, '') : null;
}

/**
 * Every package in package-lock.json, sorted by name: its folder, version, license and repository.
 * `shipped` marks the production dependencies, which are bundled into the app.
 * @param {PackageLock} [lock]
 * @returns {NpmPackage[]}
 */
export function npmPackages(lock = /** @type {PackageLock} */ (readJson('package-lock.json'))) {
  /** @type {NpmPackage[]} */
  const packages = [];
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (!path) {
      continue; // the root project itself
    }
    const manifest = manifestOf(path);
    packages.push({
      path,
      name: path.replace(NODE_MODULES_PATH, ''),
      version: entry.version,
      license: licenseOf(entry, manifest),
      repository: repositoryOf(manifest),
      shipped: !entry.dev,
      resolved: entry.resolved ?? null,
      integrity: entry.integrity ?? null,
    });
  }
  // Not localeCompare: the order must be the same on every machine.
  return packages.sort((a, b) => Number(a.name > b.name) - Number(a.name < b.name));
}

/**
 * A package's key in BUILD_ONLY_EXCEPTIONS.
 * @param {NpmPackage} p
 * @returns {string}
 */
function keyOf(p) {
  return `${p.name}@${p.version}`;
}

/**
 * Checks the packages' licenses: a license outside ALLOWED, or none, is accepted only for a build-only
 * package that an exception names by its exact name and version.
 * @param {NpmPackage[]} packages
 * @param {ReadonlyMap<string, string>} [exceptions] The reasons, by `name@version`.
 * @returns {LicenseCheck}
 */
export function checkLicenses(packages, exceptions = BUILD_ONLY_EXCEPTIONS) {
  const outside = packages.filter((p) => !isAllowed(p.license));
  const excepted = outside.filter((p) => !p.shipped && exceptions.has(keyOf(p)));
  const installed = new Set(packages.map(keyOf));
  return {
    bad: outside.filter((p) => !excepted.includes(p)),
    excepted,
    stale: [...exceptions.keys()].filter((key) => !installed.has(key)),
  };
}

function main() {
  const packages = npmPackages();
  printChecked(packages);
  const { bad, excepted, stale } = checkLicenses(packages);
  printExceptions(excepted);
  printBad(bad);
  printStale(stale);
  if (bad.length > 0 || stale.length > 0) {
    process.exit(1);
  }
  console.log(
    excepted.length > 0
      ? `All npm licenses are allowed, apart from ${excepted.length} build-only exceptions.`
      : 'All npm licenses are allowed.',
  );
}

/**
 * Prints how many packages were checked, and the license of each one the app ships.
 * @param {NpmPackage[]} packages
 */
function printChecked(packages) {
  const shipped = packages.filter((p) => p.shipped);
  console.log(`npm packages checked: ${packages.length} (${shipped.length} shipped in the app)`);
  for (const p of shipped) {
    console.log(`  ${p.name}@${p.version}  ${p.license}`);
  }
}

/**
 * Prints the build-only exceptions in use, with their reasons.
 * @param {NpmPackage[]} excepted
 */
function printExceptions(excepted) {
  if (excepted.length === 0) {
    return;
  }
  console.log(`
Build-only exceptions (${excepted.length}):`);
  for (const p of excepted) {
    console.log(`  ${keyOf(p)}  ${BUILD_ONLY_EXCEPTIONS.get(keyOf(p))}`);
  }
}

/**
 * Prints the packages whose license is not allowed or missing.
 * @param {NpmPackage[]} bad
 */
function printBad(bad) {
  if (bad.length === 0) {
    return;
  }
  console.error(`
Disallowed or missing licenses (${bad.length}):`);
  for (const p of bad) {
    console.error(`  ${p.name}@${p.version}  ${p.license ?? '(none)'}${p.shipped ? '  [shipped]' : ''}`);
  }
}

/**
 * Prints the exceptions that match no installed package.
 * @param {string[]} stale
 */
function printStale(stale) {
  if (stale.length === 0) {
    return;
  }
  console.error(`
Exceptions that match no installed package, to remove from BUILD_ONLY_EXCEPTIONS (${stale.length}):`);
  for (const key of stale) {
    console.error(`  ${key}`);
  }
}

// Run as a script, not imported (by tools/notices.mjs, tools/sources.mjs and the tests).
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
