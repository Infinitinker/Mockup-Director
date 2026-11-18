/**
 * GIF LZW compression (variable-length codes, 12-bit maximum, clear code when the table is full).
 *
 * Code size rule (the classic, decoder-compatible "compress" behavior): a code is always written
 * with the CURRENT size; afterwards, if the next free code no longer fits (nextCode > 2^size - 1)
 * and size < 12, the size grows by one. After a clear code the size returns to minCodeSize + 1.
 * Output is packed LSB-first and split into data sub-blocks of at most 255 bytes, terminated by a
 * zero-length block.
 */

const MAX_CODES = 4096;

/** Reusable LZW encoder (keeps its 1M-entry string table between frames). */
export class LzwEncoder {
  /** table[prefix * 256 + byte] = code + 1 (0 = empty). */
  private readonly table = new Uint16Array(MAX_CODES * 256);
  /** Slots used since the last reset – cleared one by one instead of zeroing the whole table. */
  private readonly used = new Int32Array(MAX_CODES);
  private usedCount = 0;

  // Code state of the image being compressed.
  private minSize = 2;
  private size = 3;
  private nextCode = 0;

  // Bit packer state.
  private buf = new Uint8Array(1 << 16);
  private len = 0;
  private acc = 0;
  private accBits = 0;

  /**
   * Compress `indices` (every value < 2^minCodeSize) and return the complete image-data payload:
   * the LZW minimum code size byte, the data sub-blocks and the block terminator.
   */
  encode(indices: Uint8Array, minCodeSize: number): Uint8Array {
    this.minSize = Math.max(2, Math.min(8, minCodeSize));
    const clear = 1 << this.minSize;
    const eoi = clear + 1;
    this.len = 0;
    this.acc = 0;
    this.accBits = 0;
    this.reset();
    this.restartCodes();

    this.write(clear);
    if (indices.length > 0) {
      this.compress(indices);
    }
    this.write(eoi);
    if (this.accBits > 0) {
      this.push(this.acc & 0xff);
    }
    return this.subBlocks();
  }

  /** Write the codes of `indices` (at least one), each the longest string the table knows. */
  private compress(indices: Uint8Array): void {
    const { table } = this;
    const n = indices.length;
    let prefix = indices[0];
    for (let i = 1; i < n; i++) {
      const k = indices[i];
      const slot = prefix * 256 + k;
      const hit = table[slot];
      if (hit) {
        prefix = hit - 1;
        continue;
      }
      this.write(prefix);
      this.addCode(slot);
      prefix = k;
    }
    this.write(prefix);
    // The decoder adds one more entry after reading this code; keep its code size in sync.
    if (this.nextCode < MAX_CODES && this.nextCode + 1 > 1 << this.size && this.size < 12) {
      this.size++;
    }
  }

  /** Give the string at `slot` the next code, or write a clear code and start over when the table is full. */
  private addCode(slot: number): void {
    if (this.nextCode < MAX_CODES) {
      // The code becomes known to the decoder one step later – grow the size when the new
      // next code would not fit any more (see the module comment).
      this.table[slot] = this.nextCode + 1;
      this.used[this.usedCount++] = slot;
      this.nextCode++;
      if (this.nextCode > 1 << this.size && this.size < 12) {
        this.size++;
      }
    } else {
      this.write(1 << this.minSize);
      this.reset();
      this.restartCodes();
    }
  }

  /** The code size and the next free code after a clear code. */
  private restartCodes(): void {
    this.size = this.minSize + 1;
    this.nextCode = (1 << this.minSize) + 2;
  }

  /** Pack `code` with the current code size, LSB-first. */
  private write(code: number): void {
    this.acc |= code << this.accBits;
    this.accBits += this.size;
    while (this.accBits >= 8) {
      this.push(this.acc & 0xff);
      this.acc >>>= 8;
      this.accBits -= 8;
    }
  }

  /** The packed bytes as the image-data payload: the minimum code size, the sub-blocks and the terminator. */
  private subBlocks(): Uint8Array {
    const data = this.buf.subarray(0, this.len);
    const blocks = Math.ceil(data.length / 255);
    const out = new Uint8Array(1 + data.length + blocks + 1);
    out[0] = this.minSize;
    let o = 1;
    for (let i = 0; i < data.length; i += 255) {
      const chunk = Math.min(255, data.length - i);
      out[o++] = chunk;
      out.set(data.subarray(i, i + chunk), o);
      o += chunk;
    }
    out[o] = 0;
    return out;
  }

  private reset(): void {
    for (let i = 0; i < this.usedCount; i++) {
      this.table[this.used[i]] = 0;
    }
    this.usedCount = 0;
  }

  private push(byte: number): void {
    if (this.len >= this.buf.length) {
      const next = new Uint8Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    this.buf[this.len++] = byte;
  }
}
