#!/usr/bin/env node
/**
 * Writes THIRD-PARTY-NOTICES.md: the license texts of the app's dependencies on every system. Every
 * package of the app and the Windows ZIP contain it next to LICENSE (docs/licenses.md).
 *
 *   node tools/notices.mjs           write it (npm run notices)
 *   node tools/notices.mjs --check   fail unless it is up to date (the Licenses check in CI)
 *
 * It takes the parts of the Windows app that come from no package manager, the npm packages bundled
 * into the interface, and the Rust crates (through cargo-about, with the allowed licenses and the shipped
 * targets of src-tauri/deny.toml). Their texts are the license files the packages contain, or else the
 * texts kept in tools/licenses/. A shipped part without a license text, or a kept text nothing uses,
 * stops it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmPackages } from './licenses.mjs';
import process from 'node:process';

/** The `@` before a scoped package's name. */
const SCOPE_AT = /^@/u;
/** A line break, LF or CRLF. */
const LINE_BREAK = /\r?\n/u;
/** A TOML comment to the end of its line. */
const TOML_COMMENT = /#.*$/u;
/** A TOML table's header, such as `[licenses]`. */
const TOML_TABLE = /^\[[^\]]*\]$/u;
/** A plain TOML string in double quotes, and its text. */
const TOML_STRING = /^"(?<text>[^"\\]*)"$/u;
/** The name of a license file: `LICENSE`, `LICENCE` or `COPYING`, maybe with a suffix such as `-MIT`. */
const LICENSE_FILE = /^(?:licen[cs]e|copying)(?:[-._][\w.-]*)?$/iu;
/** An SPDX document, which is not a license text. */
const SPDX_FILE = /\.spdx$/iu;

export const NOTICES = 'THIRD-PARTY-NOTICES.md';
export const KEPT = 'tools/licenses';
/** cargo-deny's configuration, the one list of the allowed Rust licenses and the shipped targets. */
export const DENY = 'src-tauri/deny.toml';

/** The version the notices are made with; .github/actions/notices installs the same one. */
export const CARGO_ABOUT = '0.9.3';

/** Parts of the Windows app that come from no package manager, each with its text in tools/licenses. */
export const BUNDLED = [
  {
    title: 'Microsoft Edge WebView2 SDK: WebView2Loader.dll',
    file: 'webview2-sdk.txt',
    about:
      "The Windows app ships WebView2Loader.dll, which starts the WebView2 runtime. It comes from Microsoft's WebView2 SDK, through the webview2-com-sys crate.",
    source: 'https://www.nuget.org/packages/Microsoft.Web.WebView2',
  },
  {
    title: 'MinGW-w64 runtime',
    file: 'mingw-w64-runtime.txt',
    about:
      'The Windows app is built with MinGW-w64 GCC, whose runtime is linked into it. The GCC runtime library (libgcc) is under the GPL-3.0 with the GCC Runtime Library Exception, which puts no conditions on the program.',
    source: 'https://www.mingw-w64.org',
  },
];

/** The libraries the AppImage contains besides the app, which this file does not list. */
export const APPIMAGE =
  'The AppImage also contains libraries of the Linux system it is built on (Ubuntu 22.04): GTK 3, WebKitGTK and their dependencies, many under the LGPL. They are not listed here: each release lists them in MockupDirector-<version>-linux-x86_64-appimage-libraries.md, next to the AppImage, with the package each comes from, its version, its copyright file and where to get its source code.';

/** @typedef {{ file: string, text: string }} LicenseText A license file and its text. */

/**
 * @typedef {object} NpmEntry An npm package the app ships, with its license texts.
 * @property {string} name
 * @property {string | undefined} version
 * @property {string | null} license
 * @property {string | null} repository
 * @property {LicenseText[]} texts
 */

/**
 * @typedef {object} BundledEntry A part of the Windows app from no package manager, with its license text.
 * @property {string} title
 * @property {string} about
 * @property {string} source
 * @property {string} text
 */

/**
 * The kept text of an npm package that ships no license file: @scope/name → scope-name.txt.
 * @param {string} name
 * @returns {string}
 */
export function keptFile(name) {
  return `${name.replace(SCOPE_AT, '').replace('/', '-')}.txt`;
}

/**
 * LF line ends, no trailing spaces, no blank lines around: the same text on every system.
 * @param {string} text
 * @returns {string}
 */
export function normalize(text) {
  return text
    .replace(/\r\n?/gu, '\n')
    .replace(/[ \t]+$/gmu, '')
    .trim();
}

/**
 * A code block that a run of backticks in the text cannot close.
 * @param {string} text
 * @returns {string}
 */
function fenced(text) {
  const longest = Math.max(2, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

/**
 * The shipped npm packages with their license texts: the files each package contains, or else its
 * kept text. `kept` maps the file names in tools/licenses to their texts. Returns the entries, the
 * kept files used, and an error for each package without a text.
 * @param {NpmEntry[]} packages
 * @param {Map<string, string>} kept
 * @returns {{ entries: NpmEntry[], used: Set<string>, errors: string[] }}
 */
export function npmEntries(packages, kept) {
  /** @type {NpmEntry[]} */
  const entries = [];
  /** @type {Set<string>} */
  const used = new Set();
  /** @type {string[]} */
  const errors = [];
  for (const p of packages) {
    let { texts } = p;
    if (texts.length === 0) {
      const file = keptFile(p.name);
      if (kept.has(file)) {
        texts = [{ file, text: /** @type {string} */ (kept.get(file)) }];
        used.add(file);
      } else {
        const source = p.repository ?? `https://www.npmjs.com/package/${p.name}`;
        errors.push(
          `${p.name} ${p.version} contains no license file. Copy its ${p.license} license from ${source} to ${KEPT}/${file}.`,
        );
      }
    }
    entries.push({ ...p, texts });
  }
  return { entries, used, errors };
}

/**
 * The whole notices file; `rust` is cargo-about's part, rendered with src-tauri/about.hbs.
 * @param {{ bundled: BundledEntry[], npm: NpmEntry[], rust: string }} parts
 * @returns {string}
 */
export function renderNotices({ bundled, npm, rust }) {
  const parts = [
    '# Third-party notices',
    "Mockup Director is free software under the GPL-3.0-or-later (LICENSE). It contains the third-party software listed here, whose licenses require these notices to come with every copy of the app. Libraries under the MPL, LGPL or GPL are included unchanged; their source code is at the address given with each, and in each release's `MockupDirector-<version>-sources.zip`.",
    'This file is written by `npm run notices` (tools/notices.mjs) from the dependencies; do not edit it by hand.',
    '## Windows app',
  ];
  for (const b of bundled) {
    parts.push(`### ${b.title}`, b.about, `Source: ${b.source}`, fenced(normalize(b.text)));
  }
  parts.push('## JavaScript packages');
  for (const p of npm) {
    parts.push(`### ${p.name} ${p.version} (${p.license})`);
    if (p.repository) {
      parts.push(`Source: ${p.repository}`);
    }
    for (const t of p.texts) {
      if (p.texts.length > 1) {
        parts.push(`${t.file}:`);
      }
      parts.push(fenced(normalize(t.text)));
    }
  }
  parts.push(normalize(rust), '## Linux AppImage', APPIMAGE);
  return `${parts.join('\n\n')}\n`;
}

/**
 * The strings of the array `key` in the table `[section]` of a TOML text. Reads what deny.toml holds:
 * an array of plain double-quoted strings, on one line or several, with comments. Throws when the
 * table or the key is missing, or the array is empty or holds anything else.
 * @param {string} text
 * @param {string} section
 * @param {string} key
 * @returns {string[]}
 */
export function tomlStrings(text, section, key) {
  const name = `\`${key}\` in [${section}]`;
  const where = `${name} of ${DENY}`;
  const lines = text.split(LINE_BREAK).map((line) => line.replace(TOML_COMMENT, '').trim());
  let inSection = false;
  for (let i = 0; i < lines.length; i++) {
    const line = /** @type {string} */ (lines[i]);
    if (TOML_TABLE.test(line)) {
      inSection = line === `[${section}]`;
      continue;
    }
    const start = inSection ? line.match(new RegExp(`^${key}\\s*=\\s*\\[(.*)$`, 'u')) : null;
    if (!start) {
      continue;
    }
    let body = /** @type {string} */ (start[1]);
    while (!body.includes(']') && i + 1 < lines.length) {
      body += ` ${lines[++i]}`;
    }
    if (!body.includes(']')) {
      throw new Error(`The array ${where} is not closed with ].`);
    }
    const items = body
      .slice(0, body.indexOf(']'))
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    const values = items.map((item) => {
      const value = TOML_STRING.exec(item)?.groups?.text;
      if (value === undefined) {
        throw new Error(`${where} holds ${item}, not a plain string in double quotes.`);
      }
      return value;
    });
    if (values.length === 0) {
      throw new Error(`${where} is empty.`);
    }
    return values;
  }
  throw new Error(`${DENY} has no ${name}: the notices take cargo-about's configuration from it.`);
}

/**
 * cargo-about's configuration: the licenses it accepts and the targets it reads are deny.toml's
 * `[licenses] allow` and `[graph] targets`, so both tools check the same.
 * @param {string} deny the text of deny.toml
 * @returns {string}
 */
export function aboutConfig(deny) {
  /** @param {string[]} values */
  const array = (values) => `[\n${values.map((v) => `  "${v}",`).join('\n')}\n]`;
  return [
    `# cargo-about configuration, made by tools/notices.mjs from ${DENY} for one run.`,
    `accepted = ${array(tomlStrings(deny, 'licenses', 'allow'))}`,
    `targets = ${array(tomlStrings(deny, 'graph', 'targets'))}`,
    // Only cargo-about has these. Dev dependencies never ship; build dependencies are listed, as the
    // code they generate goes into the app; our own crate is not a third party.
    'ignore-dev-dependencies = true',
    'ignore-build-dependencies = false',
    'private = { ignore = true }',
    '',
  ].join('\n');
}

/**
 * The license files a package folder contains: LICENSE, or LICENSE-MIT and LICENSE-APACHE for two licenses.
 * @param {string} path
 * @returns {LicenseText[]}
 */
function licenseFiles(path) {
  if (!existsSync(path)) {
    return [];
  }
  return readdirSync(path)
    .filter((f) => LICENSE_FILE.test(f) && !SPDX_FILE.test(f))
    .sort()
    .map((file) => ({ file, text: readFileSync(join(path, file), 'utf8') }));
}

/**
 * Runs cargo-about with the arguments; `ok` is false when it could not run or failed.
 * @param {string[]} args
 * @returns {{ ok: boolean, out: string, err: string }}
 */
function cargoAbout(args) {
  const run = spawnSync('cargo', ['about', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (run.error || run.status !== 0) {
    return { ok: false, out: run.stdout ?? '', err: run.stderr || String(run.error) };
  }
  return { ok: true, out: run.stdout, err: run.stderr };
}

/**
 * Runs `cargo about generate` at the pinned version with the configuration made from deny.toml (aboutConfig),
 * and returns what it writes: the notices with the template, or the shipped crates with `--format json`
 * (tools/sources.mjs).
 * @param {string[]} output the template, or `--format json`
 * @returns {string}
 */
export function aboutGenerate(output) {
  const install = `Install it with: cargo install cargo-about@${CARGO_ABOUT} --locked --features cli`;
  const version = cargoAbout(['--version']);
  if (!version.ok) {
    throw new Error(`cargo-about ${CARGO_ABOUT} is needed for the Rust crates. ${install}`);
  }
  if (version.out.trim() !== `cargo-about ${CARGO_ABOUT}`) {
    throw new Error(
      `The Rust crates are listed with cargo-about ${CARGO_ABOUT}, not ${version.out.trim()}. ${install}`,
    );
  }
  // Into a file: on Windows, cargo-about refuses to write to a pipe when PowerShell started it.
  const folder = mkdtempSync(join(tmpdir(), 'mockup-director-about-'));
  try {
    const config = join(folder, 'cargo-about.toml');
    writeFileSync(config, aboutConfig(readFileSync(DENY, 'utf8')));
    const file = join(folder, 'output');
    const generated = cargoAbout([
      'generate',
      '--fail',
      '--manifest-path',
      'src-tauri/Cargo.toml',
      '--config',
      config,
      '--output-file',
      file,
      ...output,
    ]);
    if (!generated.ok) {
      throw new Error(`cargo-about could not list the Rust crates:\n${generated.err}`);
    }
    return readFileSync(file, 'utf8');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * The notices file, from the kept texts, the npm packages and cargo-about; throws listing every missing text.
 * @returns {string}
 */
function build() {
  const kept = new Map(readdirSync(KEPT).map((file) => [file, readFileSync(join(KEPT, file), 'utf8')]));
  /** @type {string[]} */
  const errors = [];
  const bundled = BUNDLED.map((b) => {
    if (!kept.has(b.file)) {
      errors.push(`${KEPT}/${b.file} is missing: it holds the license of ${b.title}.`);
    }
    return { ...b, text: kept.get(b.file) ?? '' };
  });
  const shipped = npmPackages()
    .filter((p) => p.shipped)
    .map((p) => ({ ...p, texts: licenseFiles(p.path) }));
  const npm = npmEntries(shipped, kept);
  errors.push(...npm.errors);
  const used = new Set([...BUNDLED.map((b) => b.file), ...npm.used]);
  for (const file of kept.keys()) {
    if (!used.has(file)) {
      errors.push(`${KEPT}/${file} is not needed by anything the app ships: delete it.`);
    }
  }
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }
  return renderNotices({ bundled, npm: npm.entries, rust: aboutGenerate(['src-tauri/about.hbs']) });
}

/**
 * Writes the notices file, or with --check fails unless it is up to date.
 * @param {string[]} args
 */
function main(args) {
  try {
    const notices = build();
    if (!args.includes('--check')) {
      writeFileSync(NOTICES, notices);
      console.log(`${NOTICES} written.`);
      return;
    }
    const current = existsSync(NOTICES) ? readFileSync(NOTICES, 'utf8') : '';
    if (current !== notices) {
      const now = notices.split('\n');
      const was = current.split('\n');
      let line = 0;
      while (now[line] === was[line]) {
        line++;
      }
      console.error(
        `${NOTICES} does not match the dependencies (first difference in line ${line + 1}). Run npm run notices and commit the file.`,
      );
      process.exit(1);
    }
    console.log(`${NOTICES} is up to date.`);
  } catch (error) {
    console.error(/** @type {Error} */ (error).message);
    process.exit(1);
  }
}

// Run as a script, not imported (by the tests).
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
