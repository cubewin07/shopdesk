import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { SheetError } from './types';

const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRIES = 5000;

interface Entry {
  method: number;
  encrypted: boolean;
  crc: number;
  packed: number;
  size: number;
  at: number;
}

/**
 * The files inside a .zip, unpacked one at a time. The file is not trusted: what it says about its sizes is only a
 * claim, so unpacking itself stops once everything together passes `maxBytes`.
 */
export class Zip {
  private readonly entries = new Map<string, Entry>();
  private left: number;

  constructor(
    private readonly buf: Buffer,
    maxBytes: number,
  ) {
    this.left = maxBytes;
    try {
      this.readDirectory();
    } catch (e) {
      throw e instanceof SheetError ? e : new SheetError('broken', String(e));
    }
  }

  has(name: string): boolean {
    return this.entries.has(name.toLowerCase());
  }

  /** Null when the archive has no such file. */
  read(name: string): Buffer | null {
    const e = this.entries.get(name.toLowerCase());
    if (!e) return null;
    if (e.encrypted) throw new SheetError('password');
    if (e.size > this.left) throw new SheetError('too_big', `${name} unpacks to ${e.size}`);
    let out: Buffer;
    try {
      if (this.buf.readUInt32LE(e.at) !== LOCAL) throw new Error('no local header');
      const from = e.at + 30 + this.buf.readUInt16LE(e.at + 26) + this.buf.readUInt16LE(e.at + 28);
      if (from + e.packed > this.buf.length) throw new Error('cut short');
      const packed = this.buf.subarray(from, from + e.packed);
      if (e.method === 0) out = packed;
      else if (e.method === 8) out = inflateRawSync(packed, { maxOutputLength: Math.max(1, this.left) });
      else throw new Error(`method ${e.method}`);
    } catch (err) {
      if ((err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw new SheetError('too_big', name);
      throw new SheetError('broken', `${name}: ${String(err)}`);
    }
    if (out.length > this.left) throw new SheetError('too_big', name);
    if (crc32(out) !== e.crc) throw new SheetError('broken', `${name}: checksum`);
    this.left -= out.length;
    return out;
  }

  private readDirectory(): void {
    const b = this.buf;
    let end = b.length - 22;
    const stop = Math.max(0, b.length - 22 - 0xffff);
    while (end >= stop && b.readUInt32LE(end) !== END) end -= 1;
    if (end < stop || end < 0) throw new SheetError('broken', 'no end of archive');
    let count = b.readUInt16LE(end + 10);
    let at = b.readUInt32LE(end + 16);
    if (end >= 20 && b.readUInt32LE(end - 20) === LOCATOR64) {
      const end64 = Number(b.readBigUInt64LE(end - 12));
      if (b.readUInt32LE(end64) !== END64) throw new SheetError('broken', 'zip64');
      count = Number(b.readBigUInt64LE(end64 + 32));
      at = Number(b.readBigUInt64LE(end64 + 48));
    }
    if (count > MAX_ENTRIES) throw new SheetError('broken', `${count} files inside`);
    for (let i = 0; i < count; i++) {
      if (b.readUInt32LE(at) !== CENTRAL) throw new SheetError('broken', 'file list');
      const nameLength = b.readUInt16LE(at + 28);
      const extraLength = b.readUInt16LE(at + 30);
      const name = b.toString('utf8', at + 46, at + 46 + nameLength);
      const e: Entry = { encrypted: (b.readUInt16LE(at + 8) & 1) === 1, method: b.readUInt16LE(at + 10), crc: b.readUInt32LE(at + 16), packed: b.readUInt32LE(at + 20), size: b.readUInt32LE(at + 24), at: b.readUInt32LE(at + 42) };
      this.readExtra64(e, at + 46 + nameLength, extraLength);
      this.entries.set(name.replaceAll('\\', '/').replace(/^\//, '').toLowerCase(), e);
      at += 46 + nameLength + extraLength + b.readUInt16LE(at + 32);
    }
  }

  /** Sizes that don't fit 32 bits are written aside. Some programs do so for small files too. */
  private readExtra64(e: Entry, from: number, length: number): void {
    for (let p = from; p + 4 <= from + length; p += 4 + this.buf.readUInt16LE(p + 2)) {
      if (this.buf.readUInt16LE(p) !== 1) continue;
      let q = p + 4;
      for (const key of ['size', 'packed', 'at'] as const) {
        if (e[key] !== 0xffffffff) continue;
        e[key] = Number(this.buf.readBigUInt64LE(q));
        q += 8;
      }
      return;
    }
  }
}

/** Packs files into a .zip. */
export function writeZip(files: readonly { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const packed = deflateRawSync(f.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(LOCAL, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6); // names are UTF-8
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0x21, 12); // 1980-01-01: the same sheet makes the same file
    head.writeUInt32LE(crc32(f.data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(f.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    head.copy(central, 6, 4, 30);
    central.writeUInt32LE(at, 42);
    parts.push(head, name, packed);
    directory.push(central, name);
    at += head.length + name.length + packed.length;
  }
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
