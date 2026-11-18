/**
 * A strict GIF LZW decoder for the tests: reads data sub-blocks and expands the variable-length
 * codes back to pixel indices, failing on anything a conforming decoder would reject or that
 * shows the encoder out of step (codes past the table, missing end code, stray bytes).
 */

/** The data sub-blocks that follow an image or extension header. */
export interface SubBlocks {
  /** The payload of each sub-block, in order (without the size bytes). */
  blocks: Uint8Array[];
  /** Offset just after the zero-length block terminator. */
  end: number;
}

/** The result of decoding one image's LZW data. */
export interface LzwDecoded {
  indices: Uint8Array;
  /** Clear codes read, the leading one included. */
  clearCodes: number;
  /** The largest code size used, in bits. */
  largestCodeSize: number;
  /** The number of codes read, clear and end codes included. */
  codes: number;
}

const MAX_CODES = 4096;

/** Reads sub-blocks starting at `offset` up to and including the terminator. */
export function readSubBlocks(bytes: Uint8Array, offset: number): SubBlocks {
  const blocks: Uint8Array[] = [];
  let o = offset;
  for (;;) {
    if (o >= bytes.length) {
      throw new Error(`sub-blocks at ${offset} have no terminator`);
    }
    const size = bytes[o++];
    if (size === 0) {
      return { blocks, end: o };
    }
    if (o + size > bytes.length) {
      throw new Error(`sub-block at ${o - 1} runs past the end`);
    }
    blocks.push(bytes.slice(o, o + size));
    o += size;
  }
}

/** Joins byte arrays. */
export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Reads least-significant-bit-first codes from LZW data and checks what follows the last one. */
class CodeReader {
  private readonly data: Uint8Array;
  private bitPos = 0;
  /** The largest code size read, in bits. */
  largestCodeSize = 0;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  /** Reads a code of `bits` bits. */
  read(bits: number): number {
    if (this.bitPos + bits > this.data.length * 8) {
      throw new Error('LZW data ends before the end code');
    }
    this.largestCodeSize = Math.max(this.largestCodeSize, bits);
    let value = 0;
    for (let k = 0; k < bits; k++, this.bitPos++) {
      value |= ((this.data[this.bitPos >> 3] >> (this.bitPos & 7)) & 1) << k;
    }
    return value;
  }

  /** Throws unless only zero padding bits follow the codes read. */
  checkEnd(): void {
    const usedBytes = Math.ceil(this.bitPos / 8);
    if (usedBytes !== this.data.length) {
      throw new Error(`${this.data.length - usedBytes} bytes follow the end code`);
    }
    if (this.bitPos & 7 && this.data[usedBytes - 1] >> (this.bitPos & 7)) {
      throw new Error('padding bits after the end code are set');
    }
  }
}

/** The LZW string table: each code is a prefix code followed by one byte. */
class StringTable {
  private readonly prefix = new Int16Array(MAX_CODES).fill(-1);
  private readonly suffix = new Uint8Array(MAX_CODES);
  private readonly minCodeSize: number;
  /** The current code size, in bits. */
  size = 0;
  /** The next free code. */
  next = 0;

  constructor(minCodeSize: number) {
    this.minCodeSize = minCodeSize;
    for (let i = 0; i < 1 << minCodeSize; i++) {
      this.suffix[i] = i;
    }
    this.reset();
  }

  /** Empties the table, as a clear code does. */
  reset(): void {
    this.size = this.minCodeSize + 1;
    this.next = (1 << this.minCodeSize) + 2;
  }

  /** The first byte of the string of `code`. */
  first(code: number): number {
    let c = code;
    while (this.prefix[c] >= 0) {
      c = this.prefix[c];
    }
    return this.suffix[c];
  }

  /** Appends the string of `code` to `out`. */
  write(code: number, out: number[]): void {
    const string: number[] = [];
    for (let c = code; c >= 0; c = this.prefix[c]) {
      string.push(this.suffix[c]);
    }
    for (let i = string.length - 1; i >= 0; i--) {
      out.push(string[i]);
    }
  }

  /** Adds the string of `previous` followed by `byte`, widening the codes when the table needs it. */
  add(previous: number, byte: number): void {
    if (this.next >= MAX_CODES) {
      return;
    }
    this.prefix[this.next] = previous;
    this.suffix[this.next] = byte;
    this.next++;
    if (this.next === 1 << this.size && this.size < 12) {
      this.size++;
    }
  }
}

/** Writes the first code after a clear code, which must be a pixel. */
function decodeFirst(code: number, clear: number, table: StringTable, out: number[]): void {
  if (code > clear) {
    throw new Error(`first code ${code} after a clear code is not a pixel`);
  }
  table.write(code, out);
}

/** Writes `code`, which follows `previous`, and adds the table entry the two make. */
function decodeAfter(code: number, previous: number, table: StringTable, out: number[]): void {
  if (code > table.next || (code === table.next && table.next >= MAX_CODES)) {
    throw new Error(`code ${code} is past the table (${table.next})`);
  }
  if (code === table.next) {
    const firstByte = table.first(previous);
    table.write(previous, out);
    out.push(firstByte);
    table.add(previous, firstByte);
  } else {
    const firstByte = table.first(code);
    table.write(code, out);
    table.add(previous, firstByte);
  }
}

/** Decodes LZW `data` (the joined sub-blocks) written with `minCodeSize`. */
export function decodeLzw(minCodeSize: number, data: Uint8Array): LzwDecoded {
  if (minCodeSize < 2 || minCodeSize > 8) {
    throw new Error(`minimum code size ${minCodeSize} is out of range`);
  }
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  const reader = new CodeReader(data);
  const table = new StringTable(minCodeSize);
  const out: number[] = [];
  let previous = -1;
  let clearCodes = 0;
  let codes = 0;
  if (reader.read(table.size) !== clear) {
    throw new Error('LZW data does not start with a clear code');
  }
  clearCodes++;
  codes++;
  for (;;) {
    const code = reader.read(table.size);
    codes++;
    if (code === clear) {
      clearCodes++;
      table.reset();
      previous = -1;
      continue;
    }
    if (code === end) {
      break;
    }
    if (previous < 0) {
      decodeFirst(code, clear, table, out);
    } else {
      decodeAfter(code, previous, table, out);
    }
    previous = code;
  }
  reader.checkEnd();
  return { indices: Uint8Array.from(out), clearCodes, largestCodeSize: reader.largestCodeSize, codes };
}
