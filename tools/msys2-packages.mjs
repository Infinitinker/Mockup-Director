#!/usr/bin/env node
/**
 * Keeps tools/msys2-packages.txt, the exact MSYS2 MINGW64 packages Mockup Director is built with on
 * Windows. MSYS2 has no dated snapshots, so the list names each package's exact version, and CI
 * installs those files from MSYS2's repository. The list holds its roots, marked "root", and every
 * package they depend on, followed through each package's dependencies and what each package provides,
 * as pacman resolves them. It reads pacman's database files under MSYS2_ROOT (C:\msys64 when it is not
 * set), so it needs no pacman.
 *
 * Run it from the repository root:
 *
 *     node tools/msys2-packages.mjs write [--add ROOT] [--remove ROOT]
 *     node tools/msys2-packages.mjs urls
 *     node tools/msys2-packages.mjs check [--exact]
 *
 * write recomputes the list from MSYS2's MINGW64 package database (the sync database pacman -Sy
 * downloads, not the installed packages), with roots added or removed, and fails on a dependency the
 * database lacks or holds at a version that does not meet the dependency's constraint. urls prints the
 * repository's URL of each listed package's file. check prints every listed package that is not
 * installed at its version, and exits with 1 if there is one; with --exact, CI's check, the installed
 * MINGW64 packages must also be exactly the listed ones.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** The start of every MINGW64 package's name. */
export const PREFIX = 'mingw-w64-x86_64-';
export const REPOSITORY = 'https://repo.msys2.org/mingw/mingw64';
const LIST = fileURLToPath(new URL('msys2-packages.txt', import.meta.url));
const DEFAULT_ROOT = 'C:\\msys64';
const ROOT_MARK = 'root';
const DEPENDENCY = /^(?<name>[^<>=]+)(?:(?<operator><=|>=|<|>|=)(?<version>.+))?$/u;
const LINE_END = /\r?\n/u;
const SPACES = /\s+/u;
const FROM_NUL = /\0.*$/su;
const PAX_PATH = /(?:^|\n)\d+ path=(?<path>[^\n]*)\n/u;
const LEADING_ZEROS = /^0+/u;
const DIGITS = /^\d+$/u;
const TAR_BLOCK = 512;

/**
 * The list's header: what it is and how it is refreshed.
 * @param {string} date
 * @returns {string}
 */
function header(date) {
  return `# The MSYS2 MINGW64 packages Mockup Director is built with on Windows, from MSYS2's package
# database of ${date}: the roots, marked "root", and every package they depend on, one per line as
# pacman -Q prints it. CI installs exactly these files from MSYS2's repository and fails on any other
# version.
#
# Refreshed by hand, in a build: commit of its own, before each release, as "Pinned toolchains" in
# docs/development.md describes:
#     node tools/msys2-packages.mjs write
`;
}

/** A list that can't be written or read, or a database that can't be read, with what to do about it. */
export class PackageError extends Error {}

/**
 * A package as pacman's database describes it.
 * @typedef {{ name: string, version: string, depends: string[], provides: string[] }} Package
 */

/**
 * A package of the list.
 * @typedef {{ name: string, version: string, root: boolean }} Listed
 */

/**
 * Gives the text of a package database file, compressed as MSYS2 serves it.
 * @typedef {(file: string) => Buffer} Decompress
 */

/**
 * The fields of a pacman database file: each %NAME% line and the lines under it up to a blank one.
 * @param {string} text
 * @returns {Map<string, string[]>}
 */
export function fields(text) {
  /** @type {Map<string, string[]>} */
  const found = new Map();
  /** @type {string[] | null} */
  let current = null;
  for (const line of text.split(LINE_END)) {
    if (line.length > 1 && line.startsWith('%') && line.endsWith('%')) {
      const name = line.slice(1, -1);
      current = found.get(name) ?? [];
      found.set(name, current);
    } else if (!line) {
      current = null;
    } else if (current) {
      current.push(line);
    }
  }
  return found;
}

/**
 * The package a `desc` file describes.
 * @param {string} text
 * @param {string} where  the file, for the error
 * @returns {Package}
 */
export function parseDesc(text, where) {
  const values = fields(text);
  const name = values.get('NAME')?.[0];
  const version = values.get('VERSION')?.[0];
  if (!(name && version)) {
    throw new PackageError(`${where} names no package and version: MSYS2's package database is damaged.`);
  }
  return { name, version, depends: values.get('DEPENDS') ?? [], provides: values.get('PROVIDES') ?? [] };
}

/**
 * The text of each file in a tar archive, by path. It reads the ustar fields, a pax header's path and
 * GNU's long names, which is what pacman's databases use.
 * @param {Buffer} tar
 * @returns {Map<string, string>}
 */
export function tarFiles(tar) {
  /** @type {Map<string, string>} */
  const files = new Map();
  /** @type {string | null} */
  let longName = null;
  let offset = 0;
  while (offset + TAR_BLOCK <= tar.length) {
    const block = tar.subarray(offset, offset + TAR_BLOCK);
    if (block.every((byte) => byte === 0)) {
      break;
    }
    const entry = tarEntry(block);
    const body = tar.subarray(offset + TAR_BLOCK, offset + TAR_BLOCK + entry.size).toString('utf8');
    const name = longName ?? entry.name;
    longName = null;
    if (entry.type === 'L') {
      longName = body.replace(FROM_NUL, '');
    } else if (entry.type === 'x') {
      longName = PAX_PATH.exec(body)?.groups?.path ?? null;
    } else if (entry.type === '0') {
      files.set(name, body);
    }
    offset += TAR_BLOCK + Math.ceil(entry.size / TAR_BLOCK) * TAR_BLOCK;
  }
  return files;
}

/**
 * What a tar entry's header block says: its name (with the ustar prefix), size and type.
 * @param {Buffer} block
 * @returns {{ name: string, size: number, type: string }}
 */
function tarEntry(block) {
  /** @param {number} start @param {number} length */
  const field = (start, length) =>
    block
      .subarray(start, start + length)
      .toString('utf8')
      .replace(FROM_NUL, '');
  const ustar = block.subarray(257, 263).toString('latin1') === 'ustar\0';
  const prefix = ustar ? field(345, 155) : '';
  return {
    name: prefix ? `${prefix}/${field(0, 100)}` : field(0, 100),
    size: Number.parseInt(field(124, 12).trim() || '0', 8),
    type: field(156, 1) || '0',
  };
}

/**
 * Where pacman keeps its databases.
 * @param {string} msys2Root
 * @returns {string}
 */
function pacmanFolder(msys2Root) {
  return join(msys2Root, 'var', 'lib', 'pacman');
}

/**
 * The sync database of MINGW64 packages, the one pacman -Sy downloads.
 * @param {string} msys2Root
 * @returns {string}
 */
function syncDatabase(msys2Root) {
  const database = join(pacmanFolder(msys2Root), 'sync', 'mingw64.db');
  if (!existsSync(database)) {
    throw new PackageError(
      `MSYS2's MINGW64 package database is not in ${database}: set MSYS2_ROOT to the folder MSYS2 is in.`,
    );
  }
  return database;
}

/**
 * Decompresses a database with MSYS2's own zstd.
 * @param {string} msys2Root
 * @returns {Decompress}
 */
export function zstd(msys2Root) {
  return (file) => execFileSync(join(msys2Root, 'usr', 'bin', 'zstd.exe'), ['-dc', file], { maxBuffer: 2 ** 30 });
}

/**
 * Every package MSYS2's MINGW64 package database holds, by name.
 * @param {string} msys2Root
 * @param {Decompress} decompress
 * @returns {Map<string, Package>}
 */
export function available(msys2Root, decompress) {
  const database = syncDatabase(msys2Root);
  /** @type {Map<string, Package>} */
  const packages = new Map();
  for (const [path, text] of tarFiles(decompress(database))) {
    if (path.endsWith('/desc')) {
      const item = parseDesc(text, `${database}: ${path}`);
      packages.set(item.name, item);
    }
  }
  return packages;
}

/**
 * Every installed package, by name, read from pacman's local database.
 * @param {string} msys2Root
 * @returns {Map<string, Package>}
 */
export function installed(msys2Root) {
  const local = join(pacmanFolder(msys2Root), 'local');
  if (!existsSync(local)) {
    throw new PackageError(
      `MSYS2's database of installed packages is not in ${local}: set MSYS2_ROOT to the folder MSYS2 is in.`,
    );
  }
  /** @type {Map<string, Package>} */
  const packages = new Map();
  for (const entry of readdirSync(local).sort(compareText)) {
    const desc = join(local, entry, 'desc');
    if (existsSync(desc)) {
      const item = parseDesc(readFileSync(desc, 'utf8'), desc);
      packages.set(item.name, item);
    }
  }
  return packages;
}

/**
 * Orders text by its UTF-16 code units, as JavaScript's default sort does.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareText(a, b) {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

/** @param {string} c */
const isDigit = (c) => c >= '0' && c <= '9';
/** @param {string} c */
const isAlpha = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
/** @param {string} c */
const isAlnum = (c) => isDigit(c) || isAlpha(c);

/**
 * The index of the first character from `start` on that is not wanted.
 * @param {string} text
 * @param {number} start
 * @param {(c: string) => boolean} wanted
 * @returns {number}
 */
function skip(text, start, wanted) {
  let i = start;
  while (i < text.length && wanted(text.charAt(i))) {
    i++;
  }
  return i;
}

/**
 * Compares the parts left after the last common run, as pacman's rpmvercmp ends: a version with more
 * left is newer, unless what it has more of starts with a letter, so 1.0a is older than 1.0.
 * @param {string} restLeft
 * @param {string} restRight
 * @returns {number}
 */
function compareRest(restLeft, restRight) {
  if (!(restLeft || restRight)) {
    return 0;
  }
  if ((!restLeft && !isAlpha(restRight.charAt(0))) || isAlpha(restLeft.charAt(0))) {
    return -1;
  }
  return 1;
}

/**
 * Compares two runs of digits as numbers, or two runs of letters as text: -1, 0 or 1.
 * @param {string} first
 * @param {string} second
 * @param {boolean} numeric
 * @returns {number}
 */
function compareRun(first, second, numeric) {
  const a = numeric ? first.replace(LEADING_ZEROS, '') : first;
  const b = numeric ? second.replace(LEADING_ZEROS, '') : second;
  if (numeric && a.length !== b.length) {
    return a.length > b.length ? 1 : -1;
  }
  if (a === b) {
    return 0;
  }
  return a > b ? 1 : -1;
}

/**
 * Compares two parts of a version as pacman's rpmvercmp does: -1, 0 or 1. Runs of digits and of
 * letters are compared in turn, numbers as numbers; a run of digits is newer than one of letters.
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
export function comparePart(left, right) {
  if (left === right) {
    return 0;
  }
  const at = { one: 0, two: 0 };
  while (at.one < left.length && at.two < right.length) {
    const order = compareNextRun(left, right, at);
    if (order === null) {
      break;
    }
    if (order) {
      return order;
    }
  }
  return compareRest(left.slice(at.one), right.slice(at.two));
}

/**
 * One step of rpmvercmp: skips the separators, then compares the next run of digits or letters in
 * each version and moves past them. Null when either version ends in its separators.
 * @param {string} left
 * @param {string} right
 * @param {{ one: number, two: number }} at  where each version is read, moved on
 * @returns {number | null}
 */
function compareNextRun(left, right, at) {
  const separatorOne = at.one;
  const separatorTwo = at.two;
  at.one = skip(left, at.one, (c) => !isAlnum(c));
  at.two = skip(right, at.two, (c) => !isAlnum(c));
  if (at.one === left.length || at.two === right.length) {
    return null;
  }
  if (at.one - separatorOne !== at.two - separatorTwo) {
    return at.one - separatorOne < at.two - separatorTwo ? -1 : 1;
  }
  const startOne = at.one;
  const startTwo = at.two;
  const numeric = isDigit(left.charAt(at.one));
  const kind = numeric ? isDigit : isAlpha;
  at.one = skip(left, at.one, kind);
  at.two = skip(right, at.two, kind);
  const second = right.slice(startTwo, at.two);
  if (!second) {
    return numeric ? 1 : -1;
  }
  return compareRun(left.slice(startOne, at.one), second, numeric);
}

/**
 * A version's epoch, version and release: 1~3.0.10-1 is ["1", "3.0.10", "1"]. MSYS2 writes the epoch
 * with ~ where pacman elsewhere writes :; a version without one has the epoch 0.
 * @param {string} version
 * @returns {[string, string, string | null]}
 */
function splitVersion(version) {
  const tilde = version.indexOf('~');
  const epoch = tilde > 0 ? version.slice(0, tilde) : '';
  const hasEpoch = DIGITS.test(epoch);
  const rest = hasEpoch ? version.slice(tilde + 1) : version;
  const dash = rest.lastIndexOf('-');
  return dash < 0
    ? [hasEpoch ? epoch : '0', rest, null]
    : [hasEpoch ? epoch : '0', rest.slice(0, dash), rest.slice(dash + 1)];
}

/**
 * Compares two package versions, [epoch~]version[-release], as pacman does: -1, 0 or 1. The releases
 * are compared only when both versions have one, so 16.2.0-6 meets =16.2.0.
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
export function compareVersions(left, right) {
  const [leftEpoch, leftVersion, leftRelease] = splitVersion(left);
  const [rightEpoch, rightVersion, rightRelease] = splitVersion(right);
  const order = comparePart(leftEpoch, rightEpoch) || comparePart(leftVersion, rightVersion);
  if (order || leftRelease === null || rightRelease === null) {
    return order;
  }
  return comparePart(leftRelease, rightRelease);
}

/**
 * Whether a version meets a dependency's constraint, such as >= 1.2.
 * @param {string} version
 * @param {string} operator
 * @param {string} wanted
 * @returns {boolean}
 */
export function satisfies(version, operator, wanted) {
  const order = compareVersions(version, wanted);
  switch (operator) {
    case '=':
      return order === 0;
    case '<':
      return order < 0;
    case '<=':
      return order <= 0;
    case '>':
      return order > 0;
    default:
      return order >= 0;
  }
}

/**
 * The package that meets a dependency: the package of that name, or one that provides it.
 * @param {Map<string, Package>} packages
 * @param {string} dependency
 * @returns {Package}
 */
export function provider(packages, dependency) {
  const groups = DEPENDENCY.exec(dependency)?.groups;
  if (!groups?.name) {
    throw new PackageError(`"${dependency}" is not a dependency pacman's database writes.`);
  }
  const { name, operator, version: wanted } = groups;
  /** @type {[Package, string | null][]} */
  const candidates = [];
  const named = packages.get(name);
  if (named) {
    candidates.push([named, named.version]);
  }
  for (const item of [...packages.values()].sort((a, b) => compareText(a.name, b.name))) {
    for (const provided of item.provides) {
      const [providedName, providedVersion] = provided.split('=');
      if (providedName === name) {
        candidates.push([item, providedVersion ?? null]);
      }
    }
  }
  if (candidates.length === 0) {
    throw new PackageError(`${name} is not in MSYS2's MINGW64 package database. Update MSYS2, then run this again.`);
  }
  const met = candidates.find(
    ([, version]) => !(operator && wanted) || (version !== null && satisfies(version, operator, wanted)),
  );
  if (met) {
    return met[0];
  }
  const versions = candidates.map(([item]) => `${item.name} ${item.version}`).join(', ');
  throw new PackageError(
    `${dependency} is needed, and the database has ${versions}. Update MSYS2, then run this again.`,
  );
}

/**
 * The roots and every package they depend on, sorted by name.
 * @param {Map<string, Package>} packages
 * @param {Iterable<string>} roots
 * @returns {Package[]}
 */
export function closure(packages, roots) {
  /** @type {Map<string, Package>} */
  const found = new Map();
  const waiting = [...roots].map((root) => provider(packages, root));
  for (let item = waiting.pop(); item; item = waiting.pop()) {
    if (!found.has(item.name)) {
      found.set(item.name, item);
      waiting.push(...item.depends.map((dependency) => provider(packages, dependency)));
    }
  }
  return [...found.values()].sort((a, b) => compareText(a.name, b.name));
}

/**
 * A root's full package name: gcc becomes mingw-w64-x86_64-gcc.
 * @param {string} root
 * @returns {string}
 */
export function fullName(root) {
  return root.startsWith(PREFIX) ? root : PREFIX + root;
}

/**
 * The packages of the list's text, without its comments.
 * @param {string} text
 * @param {string} where  the list's file, for the error
 * @returns {Listed[]}
 */
export function parseList(text, where) {
  /** @type {Listed[]} */
  const listed = [];
  text.split(LINE_END).forEach((line, index) => {
    if (!line || line.startsWith('#')) {
      return;
    }
    const parts = line.split(SPACES);
    const [name, version, mark] = parts;
    if (!(name && version) || parts.length > 3 || (mark !== undefined && mark !== ROOT_MARK)) {
      throw new PackageError(`${where}:${index + 1}: expected <name> <version>, then ${ROOT_MARK} for a root: ${line}`);
    }
    listed.push({ name, version, root: mark === ROOT_MARK });
  });
  return listed;
}

/**
 * The packages of the list file.
 * @param {string} path
 * @returns {Listed[]}
 */
export function readList(path) {
  return parseList(readFileSync(path, 'utf8'), path);
}

/**
 * The day of the MINGW64 package database pacman last downloaded, in UTC, as YYYY-MM-DD.
 * @param {string} msys2Root
 * @returns {string}
 */
export function databaseDate(msys2Root) {
  return statSync(syncDatabase(msys2Root)).mtime.toISOString().slice(0, 10);
}

/**
 * The list's file: its header, then each package, the roots marked.
 * @param {Package[]} packages
 * @param {Set<string>} roots
 * @param {string} date
 * @returns {string}
 */
export function listText(packages, roots, date) {
  const lines = packages.map((item) => `${item.name} ${item.version}${roots.has(item.name) ? ` ${ROOT_MARK}` : ''}`);
  return `${header(date)}${lines.join('\n')}\n`;
}

/**
 * Writes the list again from MSYS2's MINGW64 package database, with roots added or removed. An added
 * root must be a package's own name: only those are marked as roots in the list, so a name another
 * package provides, or one with a version constraint, would be lost on the next write.
 * @param {string} path
 * @param {string} msys2Root
 * @param {{ add?: string[], remove?: string[], decompress?: Decompress }} [options]
 * @returns {Package[]}
 */
export function write(path, msys2Root, { add = [], remove = [], decompress = zstd(msys2Root) } = {}) {
  const roots = new Set(existsSync(path) ? readList(path).flatMap((item) => (item.root ? [item.name] : [])) : []);
  const missing = remove.map(fullName).filter((root) => !roots.has(root));
  if (missing.length > 0) {
    throw new PackageError(`Not a root of the list: ${missing.sort(compareText).join(', ')}.`);
  }
  const database = available(msys2Root, decompress);
  const unknown = add.map(fullName).filter((root) => !database.has(root));
  if (unknown.length > 0) {
    throw new PackageError(
      `Not the name of a package in MSYS2's MINGW64 package database: ${unknown.sort(compareText).join(', ')}. Name the package itself, without a version.`,
    );
  }
  for (const root of add) {
    roots.add(fullName(root));
  }
  for (const root of remove) {
    roots.delete(fullName(root));
  }
  if (roots.size === 0) {
    throw new PackageError('The list has no roots: name one with --add.');
  }
  const packages = closure(database, [...roots].sort(compareText));
  writeFileSync(path, listText(packages, roots, databaseDate(msys2Root)));
  return packages;
}

/**
 * The repository's URL of each listed package's file.
 * @param {Listed[]} listed
 * @returns {string[]}
 */
export function urls(listed) {
  return listed.map((item) => `${REPOSITORY}/${item.name}-${item.version}-any.pkg.tar.zst`);
}

/**
 * Every listed package that is not installed at its version; with `exact`, also every installed
 * MINGW64 package that is not listed.
 * @param {Listed[]} listed
 * @param {Map<string, Package>} packages
 * @param {{ exact: boolean }} options
 * @returns {string[]}
 */
export function differences(listed, packages, { exact }) {
  /** @type {string[]} */
  const found = [];
  for (const item of listed) {
    const installedVersion = packages.get(item.name)?.version;
    if (installedVersion === undefined) {
      found.push(`${item.name} ${item.version} is listed and not installed`);
    } else if (installedVersion !== item.version) {
      found.push(`${item.name} ${item.version} is listed and ${installedVersion} is installed`);
    }
  }
  if (exact) {
    const names = new Set(listed.map((item) => item.name));
    for (const name of [...packages.keys()].sort(compareText)) {
      if (name.startsWith(PREFIX) && !names.has(name)) {
        found.push(`${name} ${packages.get(name)?.version} is installed and not listed`);
      }
    }
  }
  return found;
}

/**
 * Where MSYS2 is: MSYS2_ROOT, else C:\msys64.
 * @returns {string}
 */
function configuredRoot() {
  return process.env.MSYS2_ROOT || DEFAULT_ROOT;
}

/**
 * Runs a command of the tool.
 * @param {string[]} args
 */
function main(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      add: { type: 'string', multiple: true, default: [] },
      remove: { type: 'string', multiple: true, default: [] },
      exact: { type: 'boolean', default: false },
    },
  });
  const [command] = positionals;
  if (command === 'write') {
    const packages = write(LIST, configuredRoot(), { add: values.add, remove: values.remove });
    console.log(`Wrote ${packages.length} packages to tools/msys2-packages.txt.`);
  } else if (command === 'urls') {
    console.log(urls(readList(LIST)).join('\n'));
  } else if (command === 'check') {
    const found = differences(readList(LIST), installed(configuredRoot()), { exact: values.exact });
    if (found.length > 0) {
      console.log(`${found.join('\n')}\n\n${found.length} differences from tools/msys2-packages.txt.`);
      process.exit(1);
    }
    console.log('The installed packages match tools/msys2-packages.txt.');
  } else {
    throw new PackageError(
      'Usage: node tools/msys2-packages.mjs write [--add ROOT] [--remove ROOT] | urls | check [--exact]',
    );
  }
}

// Run as a script, not imported (by the tests). Node resolves links (symlinks, junctions, short names) in
// the URL of the script it runs, so the path it was started with is resolved the same way.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof PackageError)) {
      throw error;
    }
    console.error(process.env.GITHUB_ACTIONS ? `::error::${error.message}` : `error: ${error.message}`);
    process.exit(1);
  }
}
