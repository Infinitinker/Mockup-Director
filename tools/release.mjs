#!/usr/bin/env node
/**
 * The release rules, used by the build and release workflows in .github/workflows (see
 * docs/releasing.md). The version is the one in package.json, the app's only version.
 *
 *   node tools/release.mjs check [tag]
 *     Checks that the version is of the form 1.2.3, with no leading zeros, or a pre-release of it
 *     with -alpha.<n>, -beta.<n> or -rc.<n>, such as 0.3.0-beta.1, and, given a tag, that the tag is
 *     v<version>. Prints the version and whether it is a pre-release; in GitHub Actions also as the
 *     step outputs `version` and `prerelease`.
 *
 *   node tools/release.mjs files <windows|macos|linux> <folder>
 *     Checks that <folder> holds exactly the files that build makes for a release, as files.
 *
 *   node tools/release.mjs notes <folder> <notes.md>
 *     Checks that <folder> holds exactly the files of a release, and writes the release notes from
 *     tools/release-notes.md, with the SHA-256 checksum of every file.
 *
 * Exits with code 1 and a message saying what to fix when a rule is broken.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** A release's version: 1.2.3, or 1.2.3-alpha.1, -beta.1 or -rc.1, without leading zeros. */
const VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(?:0|[1-9]\d*))?$/u;

/**
 * The files of a release by the job that makes them (the three builds, the notices and the sources), in the order the
 * notes list them.
 * @type {Record<string, string[]>}
 */
export const PARTS = {
  windows: ['windows-x64-setup.exe', 'windows-x64.zip'],
  macos: ['macos-universal.dmg'],
  linux: ['linux-x86_64.AppImage', 'linux-x86_64.deb', 'linux-x86_64-appimage-libraries.md'],
  notices: ['third-party-notices.md'],
  sources: ['sources.zip'],
};

/**
 * The files of a release, or of one part of it.
 * @param {string} version
 * @param {string} [part] a key of PARTS
 * @returns {string[]}
 */
export function releaseFiles(version, part) {
  const suffixes = part === undefined ? Object.values(PARTS).flat() : PARTS[part];
  if (!suffixes) {
    throw new Error(`${part} is not a part of the release: ${Object.keys(PARTS).join(', ')}.`);
  }
  return suffixes.map((suffix) => `MockupDirector-${version}-${suffix}`);
}

/**
 * The outcome of checking the version: what is wrong, and when nothing is, the version, its tag and
 * whether it is a pre-release.
 * @typedef {object} VersionCheck
 * @property {string[]} errors
 * @property {string} [version]
 * @property {string} [tag]
 * @property {boolean} [prerelease]
 */

/**
 * The SHA-256 checksum of one release file, in hex.
 * @typedef {object} Checksum
 * @property {string} name
 * @property {string} sha256
 */

/**
 * The values the release notes template can use.
 * @typedef {object} NotesValues
 * @property {string} version
 * @property {string} tag
 * @property {string} repository the GitHub repository, as owner/name
 * @property {Checksum[]} checksums
 */

/**
 * Checks the version in package.json (and the tag, if there is one). Returns the version, the tag
 * and whether it is a pre-release, or the list of what is wrong.
 * @param {{ version: string | undefined, tag: string | undefined }} release
 * @returns {VersionCheck}
 */
export function checkVersion({ version, tag }) {
  if (!version) {
    return { errors: ['package.json has no version.'] };
  }
  const errors = [];
  if (!VERSION.test(version)) {
    errors.push(`The version ${version} is not of the form 1.2.3 or 1.2.3-beta.1.`);
  }
  if (tag !== undefined && tag !== `v${version}`) {
    errors.push(`The tag is ${tag}, but the version in package.json is ${version}: the tag must be v${version}.`);
  }
  if (errors.length > 0) {
    return { errors };
  }
  return { errors, version, tag: `v${version}`, prerelease: version.includes('-') };
}

/**
 * Checks that the folder holds exactly the files of the release, or of one part of it.
 * @param {string[]} names the names in the folder
 * @param {string} version
 * @param {string} [part] a key of PARTS
 * @returns {string[]} what is wrong
 */
export function checkFiles(names, version, part) {
  const expected = releaseFiles(version, part);
  const errors = expected.filter((f) => !names.includes(f)).map((f) => `${f} is missing.`);
  const of = part === undefined ? 'the release' : `the ${part} build`;
  for (const f of names) {
    if (!expected.includes(f)) {
      errors.push(`${f} is not a file of ${of}.`);
    }
  }
  return errors;
}

/**
 * The release notes: the template with its {placeholders} filled in.
 * @param {string} template
 * @param {NotesValues} notesValues
 * @returns {string}
 */
export function renderNotes(template, { version, tag, repository, checksums }) {
  /** @type {Record<string, string>} */
  const values = {
    version,
    tag,
    repository,
    download: `https://github.com/${repository}/releases/download/${tag}`,
    checksums: checksums.map(({ name, sha256: digest }) => `${digest}  ${name}`).join('\n'),
  };
  return template.replace(/\{(?<key>\w+)\}/gu, (_whole, key) => {
    if (!Object.hasOwn(values, key)) {
      throw new Error(`tools/release-notes.md uses {${key}}, which is not a known value.`);
    }
    return values[key];
  });
}

/**
 * The SHA-256 checksum of a file, in hex.
 * @param {string} path
 * @returns {string}
 */
function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * Prints the errors and exits with code 1.
 * @param {string[]} errors
 * @returns {never}
 */
function fail(errors) {
  for (const e of errors) {
    console.error(process.env.GITHUB_ACTIONS ? `::error::${e}` : `error: ${e}`);
  }
  process.exit(1);
}

/**
 * The version in package.json, its tag and whether it is a pre-release; exits with the errors when the version, or
 * the tag if there is one, is wrong.
 * @param {string | undefined} tag
 * @returns {{ version: string, tag: string, prerelease: boolean }}
 */
function readVersion(tag) {
  const { version } = /** @type {{ version?: string }} */ (
    JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  );
  const result = checkVersion({ version, tag });
  if (result.errors.length > 0) {
    fail(result.errors);
  }
  return {
    version: /** @type {string} */ (result.version),
    tag: /** @type {string} */ (result.tag),
    prerelease: /** @type {boolean} */ (result.prerelease),
  };
}

/**
 * The names in a folder of downloaded release files.
 * @param {string} folder
 * @returns {string[]}
 */
function listFolder(folder) {
  if (!existsSync(folder)) {
    fail([`${folder} does not exist: download the release files into it first.`]);
  }
  return readdirSync(folder);
}

/**
 * `check [tag]`: prints the version and whether it is a pre-release, and in GitHub Actions writes them as the step
 * outputs.
 * @param {string[]} args
 */
function runCheck([tag]) {
  const { version, prerelease } = readVersion(tag);
  console.log(`version ${version}${prerelease ? ' (pre-release)' : ''}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${version}
prerelease=${prerelease}
`,
    );
  }
}

/**
 * `files <part> <folder>`: checks that the folder holds exactly the part's files, as files.
 * @param {string[]} args
 */
function runFiles([part, folder]) {
  const { version } = readVersion(undefined);
  const names = listFolder(folder);
  const errors = checkFiles(names, version, part);
  for (const name of names) {
    if (!statSync(join(folder, name)).isFile()) {
      errors.push(`${name} did not arrive as a file.`);
    }
  }
  if (errors.length > 0) {
    fail(errors);
  }
  console.log(`the ${part} files of ${version} are complete: ${names.join(', ')}`);
}

/**
 * `notes <folder> <notes.md>`: checks that the folder holds exactly the release's files, and writes the notes with
 * their checksums.
 * @param {string[]} args
 */
function runNotes([folder, out]) {
  const { version, tag } = readVersion(undefined);
  const names = listFolder(folder);
  const errors = checkFiles(names, version);
  if (errors.length > 0) {
    fail(errors);
  }
  const checksums = releaseFiles(version).map((name) => ({ name, sha256: sha256(join(folder, name)) }));
  const template = readFileSync(join(ROOT, 'tools', 'release-notes.md'), 'utf8');
  const repository = process.env.GITHUB_REPOSITORY || 'Infinitinker/Mockup-Director';
  writeFileSync(out, renderNotes(template, { version, tag, repository, checksums }));
  console.log(`release notes written to ${out}`);
}

/**
 * The commands: which arguments each accepts, and what it runs.
 * @type {Record<string, { accepts: (args: string[]) => boolean, run: (args: string[]) => void }>}
 */
const COMMANDS = {
  check: { accepts: () => true, run: runCheck },
  files: { accepts: (args) => args.length === 2 && Object.hasOwn(PARTS, args[0]), run: runFiles },
  notes: { accepts: (args) => args.length === 2, run: runNotes },
};

/**
 * Runs the command named by the first argument.
 * @param {string[]} argv the arguments after the script
 */
function main([command, ...args]) {
  const entry = command !== undefined && Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined;
  if (!entry?.accepts(args)) {
    fail([
      'Usage: node tools/release.mjs check [tag] | files <windows|macos|linux> <folder> | notes <folder> <notes.md>',
    ]);
  }
  entry.run(args);
}

// Run as a script, not imported (by the tests). Node resolves links (symlinks, junctions, short names) in
// the URL of the script it runs, so the path it was started with is resolved the same way.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
