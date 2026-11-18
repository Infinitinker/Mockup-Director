/**
 * Reads a GIF file into its blocks for the tests: the logical screen, color tables, application
 * and graphic control extensions and images with their LZW data decoded. Strict: unknown block
 * introducers, misplaced extensions, wrong pixel counts and bytes after the trailer all throw.
 */
import { concatBytes, decodeLzw, readSubBlocks } from './lzwDecoder.ts';

/** A graphic control extension. */
export interface GifControl {
  disposal: number;
  userInput: boolean;
  hasTransparency: boolean;
  delayCs: number;
  transparentIndex: number;
  /** The reserved bits of the packed byte. */
  reserved: number;
}

/** An application extension, such as NETSCAPE2.0. */
export interface GifApplication {
  /** Identifier and authentication code, 11 characters. */
  identifier: string;
  blocks: Uint8Array[];
}

/** An image with its decoded pixel indices. */
export interface GifImage {
  control: GifControl | null;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Local color table (RGB triples), if the image has one. */
  localColorTable: Uint8Array | null;
  /** The packed byte of the image descriptor. */
  packed: number;
  minCodeSize: number;
  indices: Uint8Array;
  clearCodes: number;
}

/** A whole GIF file. */
export interface GifFile {
  signature: string;
  width: number;
  height: number;
  /** The packed byte of the logical screen descriptor. */
  packed: number;
  globalColorTable: Uint8Array | null;
  backgroundIndex: number;
  aspectRatio: number;
  applications: GifApplication[];
  images: GifImage[];
  /** Block kinds in file order: 'application', 'image' or 'extension:<label>'. */
  order: string[];
}

/** Reads little-endian fields from a GIF file, failing when it ends early. */
class ByteReader {
  readonly bytes: Uint8Array;
  offset = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  /** Throws unless `count` more bytes follow. */
  need(count: number): void {
    if (this.offset + count > this.bytes.length) {
      throw new Error(`GIF ends at ${this.bytes.length}, needed ${count} bytes at ${this.offset}`);
    }
  }

  u8(): number {
    this.need(1);
    return this.bytes[this.offset++];
  }

  u16(): number {
    this.need(2);
    const v = this.bytes[this.offset] | (this.bytes[this.offset + 1] << 8);
    this.offset += 2;
    return v;
  }

  ascii(length: number): string {
    this.need(length);
    const text = String.fromCharCode(...this.bytes.subarray(this.offset, this.offset + length));
    this.offset += length;
    return text;
  }

  /** Reads the color table whose size the packed byte `fields` gives. */
  colorTable(fields: number): Uint8Array {
    const length = 3 << ((fields & 7) + 1);
    this.need(length);
    const t = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return t;
  }

  /** Reads data sub-blocks up to and including the terminator. */
  subBlocks(): Uint8Array[] {
    const sub = readSubBlocks(this.bytes, this.offset);
    this.offset = sub.end;
    return sub.blocks;
  }
}

/** The header and logical screen descriptor, with the global color table. */
type GifScreen = Omit<GifFile, 'applications' | 'images' | 'order'>;

/** The blocks read so far, and a graphic control extension waiting for its image. */
interface GifBlocks {
  applications: GifApplication[];
  images: GifImage[];
  order: string[];
  control: GifControl | null;
}

function readScreen(r: ByteReader): GifScreen {
  const signature = r.ascii(6);
  const width = r.u16();
  const height = r.u16();
  const packed = r.u8();
  const backgroundIndex = r.u8();
  const aspectRatio = r.u8();
  const globalColorTable = packed & 0x80 ? r.colorTable(packed) : null;
  return { signature, width, height, packed, globalColorTable, backgroundIndex, aspectRatio };
}

function readControl(r: ByteReader): GifControl {
  if (r.u8() !== 4) {
    throw new Error('graphic control extension size is not 4');
  }
  const flags = r.u8();
  const delayCs = r.u16();
  const transparentIndex = r.u8();
  if (r.u8() !== 0) {
    throw new Error('graphic control extension has no terminator');
  }
  return {
    disposal: (flags >> 2) & 7,
    userInput: (flags & 2) !== 0,
    hasTransparency: (flags & 1) !== 0,
    delayCs,
    transparentIndex,
    reserved: flags >> 5,
  };
}

function readApplication(r: ByteReader): GifApplication {
  if (r.u8() !== 11) {
    throw new Error('application extension header size is not 11');
  }
  const identifier = r.ascii(11);
  return { identifier, blocks: r.subBlocks() };
}

/** Reads the extension after its introducer into `blocks`. */
function readExtension(r: ByteReader, blocks: GifBlocks): void {
  const label = r.u8();
  if (label === 0xf9) {
    if (blocks.control) {
      throw new Error('two graphic control extensions before one image');
    }
    blocks.control = readControl(r);
  } else if (label === 0xff) {
    blocks.applications.push(readApplication(r));
    blocks.order.push('application');
  } else {
    r.subBlocks();
    blocks.order.push(`extension:${label.toString(16)}`);
  }
}

/** Reads the image after its introducer into `blocks`, decoding its pixels. */
function readImage(r: ByteReader, blocks: GifBlocks): void {
  const left = r.u16();
  const top = r.u16();
  const w = r.u16();
  const h = r.u16();
  const imagePacked = r.u8();
  const localColorTable = imagePacked & 0x80 ? r.colorTable(imagePacked) : null;
  const minCodeSize = r.u8();
  const decoded = decodeLzw(minCodeSize, concatBytes(r.subBlocks()));
  if (decoded.indices.length !== w * h) {
    throw new Error(`image ${blocks.images.length} has ${decoded.indices.length} pixels, expected ${w * h}`);
  }
  blocks.images.push({
    control: blocks.control,
    left,
    top,
    width: w,
    height: h,
    localColorTable,
    packed: imagePacked,
    minCodeSize,
    indices: decoded.indices,
    clearCodes: decoded.clearCodes,
  });
  blocks.control = null;
  blocks.order.push('image');
}

/** Throws unless the trailer ends the file and no graphic control extension waits for an image. */
function checkTrailer(r: ByteReader, blocks: GifBlocks): void {
  if (r.offset !== r.bytes.length) {
    throw new Error(`${r.bytes.length - r.offset} bytes follow the trailer`);
  }
  if (blocks.control) {
    throw new Error('graphic control extension without an image');
  }
}

/** Reads `bytes` as a GIF file. */
export function readGif(bytes: Uint8Array): GifFile {
  const r = new ByteReader(bytes);
  const screen = readScreen(r);
  const blocks: GifBlocks = { applications: [], images: [], order: [], control: null };
  for (;;) {
    const introducer = r.u8();
    if (introducer === 0x3b) {
      checkTrailer(r, blocks);
      return { ...screen, applications: blocks.applications, images: blocks.images, order: blocks.order };
    }
    if (introducer === 0x21) {
      readExtension(r, blocks);
    } else if (introducer === 0x2c) {
      readImage(r, blocks);
    } else {
      throw new Error(`unknown block introducer 0x${introducer.toString(16)} at ${r.offset - 1}`);
    }
  }
}
