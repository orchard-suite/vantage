/**
 * An office file read and changed by its parts (VAN-5028). An office file
 * is a zip: the list of its parts is at its end, and each part can be
 * fetched alone. So the hub fetches the words and never the pictures, and
 * a change sends the file back with every part it did not touch copied
 * from the store as it stands, byte for byte, without the hub ever holding
 * the whole file.
 */
import { zipSync } from 'fflate';
import { OfficeError } from '../../../office/src/ooxml.ts';

/** Reads the file from `from` up to `to`. */
export type ReadPart = (from: number, to: number) => Promise<Uint8Array>;
/** Streams the file from `from` up to `to`. */
export type StreamPart = (from: number, to: number) => Promise<ReadableStream<Uint8Array>>;

/** One part: its path, its line in the zip's list, and where its bytes lie. */
export interface Entry {
  readonly path: string;
  readonly line: Uint8Array;
  readonly from: number;
  readonly to: number;
  /** Its size once unpacked. */
  readonly unpacked: number;
}

const END = 0x06054b50;
const LINE = 0x02014b50;
const END_SIZE = 22;
/** The most a zip's end may hold: its fixed part and a note of 64 KB. */
const TAIL = 65_535 + END_SIZE;
/** Parts this near each other are fetched in one read. */
const NEAR = 256 << 10;
const AT_ONCE = 4;
const BIG = 0xffffffff;

const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The parts a zip lists, in the order their bytes lie. */
export async function entriesOf(size: number, read: ReadPart): Promise<Entry[]> {
  const tailFrom = Math.max(0, size - TAIL);
  const tail = await read(tailFrom, size);
  const tv = view(tail);
  let end = tail.length - END_SIZE;
  while (end >= 0 && tv.getUint32(end, true) !== END) end -= 1;
  if (end < 0) throw new OfficeError('it is not a zip inside');
  const count = tv.getUint16(end + 10, true);
  const length = tv.getUint32(end + 12, true);
  const from = tv.getUint32(end + 16, true);
  if (from === BIG || length === BIG || count === 0xffff || from + length > size) throw new OfficeError('it holds more parts than are read here');
  const list = from >= tailFrom ? tail.subarray(from - tailFrom, from - tailFrom + length) : await read(from, from + length);
  const lv = view(list);
  const found: { path: string; line: Uint8Array; from: number; unpacked: number }[] = [];
  for (let at = 0, n = 0; n < count; n++) {
    if (at + 46 > list.length || lv.getUint32(at, true) !== LINE) throw new OfficeError('the list of its parts is broken');
    const names = lv.getUint16(at + 28, true);
    const whole = 46 + names + lv.getUint16(at + 30, true) + lv.getUint16(at + 32, true);
    const offset = lv.getUint32(at + 42, true);
    if (offset === BIG) throw new OfficeError('it holds more than is read here');
    found.push({ path: new TextDecoder().decode(list.subarray(at + 46, at + 46 + names)), line: list.slice(at, at + whole), from: offset, unpacked: lv.getUint32(at + 24, true) });
    at += whole;
  }
  found.sort((a, b) => a.from - b.from);
  return found.map((e, i) => ({ ...e, to: found[i + 1]?.from ?? from }));
}

/** The list of a zip whose parts lie where `at` says, and its end. */
function listOf(lines: readonly { readonly line: Uint8Array; readonly at: number }[], from: number): Uint8Array {
  const moved = lines.map(({ line, at }) => {
    const l = line.slice();
    view(l).setUint32(42, at, true);
    return l;
  });
  const length = moved.reduce((n, l) => n + l.length, 0);
  const end = new Uint8Array(END_SIZE);
  const v = view(end);
  v.setUint32(0, END, true);
  v.setUint16(8, lines.length, true);
  v.setUint16(10, lines.length, true);
  v.setUint32(12, length, true);
  v.setUint32(16, from, true);
  return new Uint8Array(Buffer.concat([...moved, end]));
}

/** A small zip of the parts wanted, each as the file holds it. */
export async function slimZip(entries: readonly Entry[], read: ReadPart, wanted: (e: Entry) => boolean): Promise<Uint8Array> {
  const keep = entries.filter(wanted);
  const runs: { from: number; to: number; parts: Entry[] }[] = [];
  for (const e of keep) {
    const last = runs.at(-1);
    if (last && e.from - last.to <= NEAR) {
      last.to = e.to;
      last.parts.push(e);
    } else runs.push({ from: e.from, to: e.to, parts: [e] });
  }
  const got = new Map<string, Uint8Array>();
  let next = 0;
  const one = async (): Promise<void> => {
    for (let r = runs[next++]; r; r = runs[next++]) {
      const bytes = await read(r.from, r.to);
      for (const e of r.parts) got.set(e.path, bytes.subarray(e.from - r.from, e.to - r.from));
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, runs.length) }, one));
  let at = 0;
  const lines = keep.map((e) => {
    const here = at;
    at += e.to - e.from;
    return { line: e.line, at: here };
  });
  return new Uint8Array(Buffer.concat([...keep.map((e) => got.get(e.path)!), listOf(lines, at)]));
}

/**
 * The file again with the parts in `changed` new, or gone where null, as a
 * stream: every other part is copied from the store as it stands.
 */
export async function* changedZip(entries: readonly Entry[], stream: StreamPart, changed: Readonly<Record<string, Uint8Array | null>>): AsyncGenerator<Uint8Array> {
  let at = 0;
  const lines: { line: Uint8Array; at: number }[] = [];
  const fresh = async (path: string, bytes: Uint8Array): Promise<Uint8Array> => {
    const small = zipSync({ [path]: bytes }, { level: 6 });
    const [e] = await entriesOf(small.length, async (from, to) => small.subarray(from, to));
    lines.push({ line: e!.line, at });
    const part = small.subarray(e!.from, e!.to);
    at += part.length;
    return part;
  };
  for (let i = 0; i < entries.length; ) {
    const e = entries[i]!;
    if (e.path in changed) {
      const now = changed[e.path];
      if (now) yield await fresh(e.path, now);
      i += 1;
      continue;
    }
    // Untouched parts that lie side by side cross in one read.
    let to = e.to;
    const from = e.from;
    const start = at;
    for (; i < entries.length && !(entries[i]!.path in changed); i++) {
      lines.push({ line: entries[i]!.line, at: start + entries[i]!.from - from });
      to = entries[i]!.to;
    }
    let left = to - from;
    for await (const chunk of (await stream(from, to)) as unknown as AsyncIterable<Uint8Array>) {
      left -= chunk.length;
      yield chunk;
    }
    if (left !== 0) throw new OfficeError('the file did not cross whole');
    at += to - from;
  }
  const had = new Set(entries.map((e) => e.path));
  for (const [path, now] of Object.entries(changed)) if (now && !had.has(path)) yield await fresh(path, now);
  yield listOf(lines, at);
}

/** An async source as a stream, which stops it once its reader goes. */
export function streamOf(source: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await source.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await source.return(undefined);
    },
  });
}
