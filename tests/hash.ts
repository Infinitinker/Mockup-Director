/** A 64-bit FNV-1a hash for tests that pin a result by snapshot: integers, bytes and text, fed in order. */

/** FNV-1a's 32-bit prime and two offset bases, for two hashes of the same input that together give 64 bits. */
const FNV_PRIME = 0x01_00_01_93;
const FNV_BASES = [0x81_1c_9d_c5, 0x05_0c_5d_1f] as const;

export interface Hash {
  /** Adds each value as a 32-bit integer. */
  add: (values: Iterable<number>) => void;
  /** Adds each code point of `text`. */
  addText: (text: string) => void;
  /** The hash so far, as 16 hex digits. */
  hex: () => string;
}

export function fnvHash(): Hash {
  const state: number[] = [...FNV_BASES];
  const addWord = (word: number) => {
    for (let lane = 0; lane < state.length; lane++) {
      let h = state[lane];
      for (let shift = 0; shift < 32; shift += 8) {
        h = Math.imul(h ^ ((word >>> shift) & 0xff), FNV_PRIME);
      }
      state[lane] = h;
    }
  };
  return {
    add: (values) => {
      for (const v of values) {
        addWord(v | 0);
      }
    },
    addText: (text) => {
      for (const ch of text) {
        addWord(ch.codePointAt(0) ?? 0);
      }
    },
    hex: () => state.map((h) => (h >>> 0).toString(16).padStart(8, '0')).join(''),
  };
}
