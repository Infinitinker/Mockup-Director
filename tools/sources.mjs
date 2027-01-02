#!/usr/bin/env node
/**
 * Writes a release's sources file (docs/licenses.md, "Source code"):
 *
 *   node tools/sources.mjs <version> <folder>
 *
 * <folder>/MockupDirector-<version>-sources.zip holds the app's code at the commit checked out
 * (MockupDirector-<version>.tar.gz, from git archive), the source archive of every shipped library
 * under the MPL, LGPL or GPL in third-party/<name>-<version>/, as its registry serves it, and a
 * README.txt. The npm packages come from package-lock.json, the crates from cargo-about with the
 * notices' configuration (tools/notices.mjs). Every archive is checked against its checksum in the
 * lockfile. It stops, naming what is wrong, when a download fails, a checksum differs, or a library
 * has no checksum to check it with. The zip is written by the system's zip.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmPackages, satisfies } from './licenses.mjs';
import { aboutGenerate } from './notices.mjs';
import process from 'node:process';

/** The license ids whose libraries the sources file carries. */
const COPYLEFT_ID = /^(?:MPL|LGPL|GPL)-/u;
/** An npm package's sha512 integrity, and its digest. */
const SHA512_INTEGRITY = /^sha512-(?<digest>.+)$/u;
/** The `@` before a scoped package's name. */
const SCOPE_AT = /^@/u;
/** A version as the command line may give it: letters, digits, dots, plus and hyphens. */
const VERSION_ARGUMENT = /^[\w.+-]+$/u;

/**
 * A shipped library under the MPL, LGPL or GPL, and its source archive.
 * @typedef {object} Library
 * @property {string} name
 * @property {string} version
 * @property {'npm' | 'crates.io'} registry
 * @property {string} url Where the registry serves the archive.
 * @property {string} file The archive's file name.
 * @property {'sha512' | 'sha256'} algorithm The lockfile's checksum: its algorithm,
 * @property {'base64' | 'hex'} encoding its encoding
 * @property {string} digest and its value.
 */

/**
 * The parts of cargo-about's JSON this tool reads: each crate and the license expression it is under.
 * @typedef {{ crates: { package: { name: string, version: string }, license?: string }[] }} AboutJson
 */

/**
 * Whether a license expression binds the library to the MPL, LGPL or GPL: true unless some choice of
 * its alternatives is free of them. `MIT OR MPL-2.0` is not; `MIT AND MPL-2.0` is.
 * @param {string | null | undefined} expr
 * @returns {boolean}
 */
export function isCopyleft(expr) {
  return Boolean(expr) && !satisfies(expr, (id) => !COPYLEFT_ID.test(id));
}

/**
 * The shipped npm packages under the MPL, LGPL or GPL, with the archive at their `resolved` URL.
 * @param {import('./licenses.mjs').NpmPackage[]} packages
 * @returns {Library[]}
 */
export function npmLibraries(packages) {
  /** @type {string[]} */
  const errors = [];
  /** @type {Library[]} */
  const libraries = [];
  for (const p of packages) {
    if (!p.shipped || !isCopyleft(p.license)) {
      continue;
    }
    const digest = SHA512_INTEGRITY.exec(p.integrity ?? '')?.groups?.digest;
    if (!p.resolved || !p.version || !digest) {
      errors.push(`${p.name}@${p.version}: package-lock.json gives no resolved URL and sha512 integrity for it.`);
      continue;
    }
    libraries.push({
      name: p.name,
      version: p.version,
      registry: 'npm',
      url: p.resolved,
      file: new URL(p.resolved).pathname.split('/').pop() ?? '',
      algorithm: 'sha512',
      encoding: 'base64',
      digest,
    });
  }
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }
  return libraries;
}

/**
 * The checksums of the crates in Cargo.lock, by `name@version`.
 * @param {string} lock the text of Cargo.lock
 * @returns {Map<string, string>}
 */
export function cargoChecksums(lock) {
  /** @type {Map<string, string>} */
  const sums = new Map();
  for (const block of lock.split('[[package]]').slice(1)) {
    /** @param {string} key */
    const value = (key) => new RegExp(`^${key} = "([^"]*)"`, 'mu').exec(block)?.[1];
    const checksum = value('checksum');
    if (checksum) {
      sums.set(`${value('name')}@${value('version')}`, checksum);
    }
  }
  return sums;
}

/**
 * The crates cargo-about lists (the shipped ones) under the MPL, LGPL or GPL, with their archive on crates.io.
 * @param {AboutJson} about
 * @param {string} lock the text of Cargo.lock
 * @returns {Library[]}
 */
export function crateLibraries(about, lock) {
  const sums = cargoChecksums(lock);
  /** @type {string[]} */
  const errors = [];
  /** @type {Library[]} */
  const libraries = [];
  for (const c of about.crates) {
    if (!isCopyleft(c.license)) {
      continue;
    }
    const { name, version } = c.package;
    const digest = sums.get(`${name}@${version}`);
    if (!digest) {
      errors.push(`${name}@${version}: Cargo.lock gives no checksum for it.`);
      continue;
    }
    const file = `${name}-${version}.crate`;
    libraries.push({
      name,
      version,
      registry: 'crates.io',
      url: `https://static.crates.io/crates/${name}/${file}`,
      file,
      algorithm: 'sha256',
      encoding: 'hex',
      digest,
    });
  }
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }
  return libraries;
}

/**
 * The folder of a library in the sources file: @scope/name → scope-name.
 * @param {Library} library
 * @returns {string}
 */
function folderOf(library) {
  return `third-party/${library.name.replace(SCOPE_AT, '').replace('/', '-')}-${library.version}`;
}

/**
 * The paths in the sources file.
 * @param {string} version
 * @param {Library[]} libraries
 * @returns {string[]}
 */
export function zipPaths(version, libraries) {
  return [`MockupDirector-${version}.tar.gz`, ...libraries.map((l) => `${folderOf(l)}/${l.file}`), 'README.txt'];
}

/**
 * The sources file's README.txt, with CRLF line ends like the Windows ZIP's.
 * @param {string} version
 * @param {Library[]} libraries
 * @returns {string}
 */
export function readmeText(version, libraries) {
  return [
    `Mockup Director ${version}: the source code`,
    '',
    `MockupDirector-${version}.tar.gz holds the app's code at the commit this version was built from.`,
    'The app is under the license in its LICENSE file; its docs/development.md says how to build it.',
    '',
    'third-party/ holds the source code of the libraries in the app under the MPL, LGPL or GPL, each',
    'under its own license, as its registry serves it:',
    ...libraries.map((l) => `  ${l.name} ${l.version} (${l.registry})`),
    '',
  ].join('\r\n');
}

/**
 * Checks a downloaded archive against the lockfile's checksum.
 * @param {Library} library
 * @param {Buffer} bytes
 */
function check(library, bytes) {
  const digest = createHash(library.algorithm).update(bytes).digest(library.encoding);
  if (digest !== library.digest) {
    throw new Error(`${library.name}@${library.version}: ${library.url} does not match the lockfile's checksum.`);
  }
}

/**
 * Downloads a library's archive into the folder and checks it.
 * @param {Library} library
 * @param {string} folder
 */
async function download(library, folder) {
  let bytes;
  try {
    const response = await fetch(library.url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    bytes = Buffer.from(await response.arrayBuffer());
  } catch (e) {
    throw new Error(`${library.name}@${library.version}: ${library.url} could not be downloaded: ${e}`, { cause: e });
  }
  check(library, bytes);
  const path = join(folder, folderOf(library), library.file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
}

/**
 * Runs a command in a folder; throws with its output when it fails.
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 */
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error || result.status !== 0) {
    throw new Error(`${command} failed:\n${result.stderr || String(result.error)}`);
  }
}

/**
 * Writes the sources file of the version into the folder.
 * @param {string[]} args
 */
async function main(args) {
  const [version, folder] = args;
  if (!version || !folder || !VERSION_ARGUMENT.test(version)) {
    console.error('Usage: node tools/sources.mjs <version> <folder>');
    process.exit(1);
  }
  const stage = mkdtempSync(join(tmpdir(), 'mockup-director-sources-'));
  try {
    const libraries = [
      ...npmLibraries(npmPackages()),
      ...crateLibraries(
        /** @type {AboutJson} */ (JSON.parse(aboutGenerate(['--format', 'json']))),
        readFileSync('src-tauri/Cargo.lock', 'utf8'),
      ),
    ];
    const archive = join(stage, `MockupDirector-${version}.tar.gz`);
    run('git', ['archive', '--format=tar.gz', `--prefix=MockupDirector-${version}/`, '-o', archive, 'HEAD'], '.');
    for (const library of libraries) {
      await download(library, stage);
    }
    writeFileSync(join(stage, 'README.txt'), readmeText(version, libraries));
    mkdirSync(folder, { recursive: true });
    const zip = resolve(folder, `MockupDirector-${version}-sources.zip`);
    rmSync(zip, { force: true });
    run('zip', ['-X', '-r', zip, ...zipPaths(version, libraries)], stage);
    console.log(`${zip} written, with the sources of ${libraries.length} libraries:`);
    for (const l of libraries) {
      console.log(`  ${l.name} ${l.version} (${l.registry})`);
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// Run as a script, not imported (by the tests).
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
