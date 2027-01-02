/**
 * Tests tools/msys2-packages.mjs on a fake MSYS2 folder in a temp folder: reading packages from a sync
 * database (a tar, handed in uncompressed) and from the local one, pacman's version order, following
 * dependencies through what packages provide, writing and reading the list, its URLs, and comparing it
 * with the installed packages.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  available,
  closure,
  compareVersions,
  differences,
  installed,
  PackageError,
  parseList,
  provider,
  readList,
  satisfies,
  tarFiles,
  urls,
  write,
} from '../../tools/msys2-packages.mjs';

const P = 'mingw-w64-x86_64-';

/** A package's `desc` file, as pacman's databases write it. */
function desc(name: string, version: string, { depends = [] as string[], provides = [] as string[] } = {}): string {
  const field = (key: string, values: string[]) => (values.length > 0 ? `%${key}%\n${values.join('\n')}\n\n` : '');
  return `%NAME%\n${name}\n\n%VERSION%\n${version}\n\n%DESC%\nA test package\n\n${field('PROVIDES', provides)}${field('DEPENDS', depends)}`;
}

/** One tar entry's header, ustar, with the name and size alone filled in. */
function tarHeader(name: string, size: number, type = '0'): Buffer {
  const block = Buffer.alloc(512);
  block.write(name.slice(0, 100), 0, 'utf8');
  block.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 'latin1');
  block.write(type, 156, 'latin1');
  block.write('ustar\0', 257, 'latin1');
  return block;
}

/** A tar archive of the given files, each padded to whole blocks, with the two blocks of zeros at the end. */
function tar(files: Record<string, string>, { paxNames = false } = {}): Buffer {
  const parts: Buffer[] = [];
  const add = (name: string, body: Buffer, type = '0') => {
    parts.push(tarHeader(name, body.length, type), body, Buffer.alloc((512 - (body.length % 512)) % 512));
  };
  for (const [name, text] of Object.entries(files)) {
    if (paxNames) {
      const record = ` path=${name}\n`;
      const length = record.length + String(record.length + 3).length;
      add('PaxHeader', Buffer.from(`${length}${record}`), 'x');
      add('short', Buffer.from(text));
    } else {
      add(name, Buffer.from(text));
    }
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

let root: string;
let list: string;
let database: Buffer;
const decompress = () => database;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'msys2-packages-'));
  list = join(root, 'msys2-packages.txt');
  mkdirSync(join(root, 'var/lib/pacman/sync'), { recursive: true });
  mkdirSync(join(root, 'var/lib/pacman/local'), { recursive: true });
  writeFileSync(join(root, 'var/lib/pacman/sync/mingw64.db'), 'compressed');
  utimesSync(join(root, 'var/lib/pacman/sync/mingw64.db'), new Date(0), new Date('2026-11-12T23:30:00Z'));
  database = tar({
    [`${P}gcc-16.2.0-6/desc`]: desc(`${P}gcc`, '16.2.0-6', {
      depends: [`${P}binutils`, `${P}libgcc=16.2.0-6`, `${P}cc-libs>=1.0`],
    }),
    [`${P}binutils-2.47-4/desc`]: desc(`${P}binutils`, '2.47-4', { depends: [`${P}zlib`] }),
    [`${P}libgcc-16.2.0-6/desc`]: desc(`${P}libgcc`, '16.2.0-6'),
    [`${P}runtime-1~2.0-1/desc`]: desc(`${P}runtime`, '1~2.0-1', { provides: [`${P}cc-libs=2.0`] }),
    [`${P}zlib-1.4-2/desc`]: desc(`${P}zlib`, '1.4-2'),
    [`${P}unused-1.0-1/desc`]: desc(`${P}unused`, '1.0-1'),
  });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Installs a package in the fake MSYS2's local database. */
function install(name: string, version: string): void {
  mkdirSync(join(root, 'var/lib/pacman/local', `${name}-${version}`));
  writeFileSync(join(root, 'var/lib/pacman/local', `${name}-${version}`, 'desc'), desc(name, version));
}

describe('reading the databases', () => {
  it('reads every package of the sync database, with what it depends on and provides', () => {
    const packages = available(root, decompress);
    expect(packages.size).toBe(6);
    expect(packages.get(`${P}runtime`)).toEqual({
      name: `${P}runtime`,
      version: '1~2.0-1',
      depends: [],
      provides: [`${P}cc-libs=2.0`],
    });
    expect(packages.get(`${P}gcc`)?.depends).toHaveLength(3);
  });

  it('reads a tar whose names are in pax headers', () => {
    const files = tarFiles(tar({ [`${'a'.repeat(120)}/desc`]: 'text' }, { paxNames: true }));
    expect([...files]).toEqual([[`${'a'.repeat(120)}/desc`, 'text']]);
  });

  it('reads the installed packages from the local database', () => {
    install(`${P}zlib`, '1.3.2-2');
    install('pacman', '7.1.0-1');
    expect([...installed(root).values()].map((p) => `${p.name} ${p.version}`)).toEqual([
      `${P}zlib 1.3.2-2`,
      'pacman 7.1.0-1',
    ]);
  });

  it('says where MSYS2 should be when its database is missing', () => {
    rmSync(join(root, 'var'), { recursive: true });
    expect(() => available(root, decompress)).toThrow(/set MSYS2_ROOT/u);
    expect(() => installed(root)).toThrow(/set MSYS2_ROOT/u);
  });
});

describe('compareVersions', () => {
  it.each([
    ['1.0', '1.0', 0],
    ['1.10', '1.9', 1],
    ['1.0-2', '1.0-10', -1],
    ['1~1.0-1', '9.0-1', 1],
    ['1~1.0-1', '2~0.1-1', -1],
    ['1.0a', '1.0', -1],
    ['1.0', '1.0.1', -1],
    ['1.0.r5', '1.0.5', -1],
    ['1.001', '1.1', 0],
    ['16.2.0-6', '16.2.0', 0],
  ])('orders %s against %s as %i', (left, right, order) => {
    expect(compareVersions(left, right)).toBe(order);
    expect(compareVersions(right, left)).toBe(order === 0 ? 0 : -order);
  });

  it('checks a constraint', () => {
    expect(satisfies('2.0', '>=', '1.0')).toBe(true);
    expect(satisfies('2.0', '<', '1.0')).toBe(false);
    expect(satisfies('16.2.0-6', '=', '16.2.0-6')).toBe(true);
  });
});

describe('following the dependencies', () => {
  it('takes every package the roots depend on, met by name or through what a package provides', () => {
    const names = closure(available(root, decompress), [`${P}gcc`]).map((p) => p.name);
    expect(names).toEqual([`${P}binutils`, `${P}gcc`, `${P}libgcc`, `${P}runtime`, `${P}zlib`]);
  });

  it('fails on a dependency the database lacks, or holds too old', () => {
    const packages = available(root, decompress);
    expect(() => provider(packages, `${P}missing`)).toThrow(PackageError);
    expect(() => provider(packages, `${P}missing`)).toThrow(/is not in MSYS2's MINGW64 package database/u);
    expect(() => provider(packages, `${P}zlib>=2.0`)).toThrow(
      `${P}zlib>=2.0 is needed, and the database has ${P}zlib 1.4-2. Update MSYS2, then run this again.`,
    );
    expect(() => provider(packages, `${P}cc-libs>=3`)).toThrow(/the database has mingw-w64-x86_64-runtime 1~2.0-1/u);
  });
});

describe('write', () => {
  it('writes the roots and their dependencies with the database date, and keeps the roots', () => {
    expect(write(list, root, { add: ['gcc'], decompress })).toHaveLength(5);
    const text = readFileSync(list, 'utf8');
    expect(text).toContain("from MSYS2's package\n# database of 2026-11-12:");
    expect(text.split('\n').filter((line) => line && !line.startsWith('#'))).toEqual([
      `${P}binutils 2.47-4`,
      `${P}gcc 16.2.0-6 root`,
      `${P}libgcc 16.2.0-6`,
      `${P}runtime 1~2.0-1`,
      `${P}zlib 1.4-2`,
    ]);
    write(list, root, { add: [`${P}unused`], decompress });
    expect(
      readList(list)
        .filter((item) => item.root)
        .map((item) => item.name),
    ).toEqual([`${P}gcc`, `${P}unused`]);
    write(list, root, { remove: ['unused'], decompress });
    expect(readList(list).map((item) => item.name)).not.toContain(`${P}unused`);
  });

  it('refuses to remove what is not a root, and a list without roots', () => {
    expect(() => write(list, root, { remove: ['gcc'], decompress })).toThrow(
      'Not a root of the list: mingw-w64-x86_64-gcc.',
    );
    expect(() => write(list, root, { decompress })).toThrow('The list has no roots: name one with --add.');
  });

  it('refuses a root that is only provided by another package, or has a version constraint', () => {
    expect(() => write(list, root, { add: ['cc-libs'], decompress })).toThrow(
      "Not the name of a package in MSYS2's MINGW64 package database: mingw-w64-x86_64-cc-libs.",
    );
    expect(() => write(list, root, { add: ['gcc>=16'], decompress })).toThrow(
      "Not the name of a package in MSYS2's MINGW64 package database: mingw-w64-x86_64-gcc>=16.",
    );
    expect(existsSync(list)).toBe(false);
  });

  it('refuses a line that is not a package', () => {
    expect(() => parseList('# comment\nname 1.0 extra\n', 'list.txt')).toThrow(
      /^list\.txt:2: expected <name> <version>/u,
    );
  });
});

describe('urls', () => {
  it('gives the repository URL of each package file', () => {
    expect(urls(parseList(`${P}gcc 16.2.0-6 root\n${P}runtime 1~2.0-1\n`, 'list.txt'))).toEqual([
      `https://repo.msys2.org/mingw/mingw64/${P}gcc-16.2.0-6-any.pkg.tar.zst`,
      `https://repo.msys2.org/mingw/mingw64/${P}runtime-1~2.0-1-any.pkg.tar.zst`,
    ]);
  });
});

describe('differences', () => {
  const listed = parseList(`${P}gcc 16.2.0-6 root\n${P}zlib 1.4-2\n${P}binutils 2.47-4\n`, 'list.txt');

  it('names each listed package missing or at another version', () => {
    install(`${P}gcc`, '16.2.0-6');
    install(`${P}zlib`, '1.3.2-2');
    install(`${P}python`, '3.14.1-1');
    expect(differences(listed, installed(root), { exact: false })).toEqual([
      `${P}zlib 1.4-2 is listed and 1.3.2-2 is installed`,
      `${P}binutils 2.47-4 is listed and not installed`,
    ]);
  });

  it('also names each MINGW64 package installed and not listed when exact', () => {
    for (const item of listed) {
      install(item.name, item.version);
    }
    install(`${P}python`, '3.14.1-1');
    install('pacman', '7.1.0-1');
    expect(differences(listed, installed(root), { exact: false })).toEqual([]);
    expect(differences(listed, installed(root), { exact: true })).toEqual([
      `${P}python 3.14.1-1 is installed and not listed`,
    ]);
  });
});
