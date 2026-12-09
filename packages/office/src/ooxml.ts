/**
 * What Word and Excel files share (VAN-5028 point 2): a zip of XML parts.
 * A write changes only the parts it must, by editing their text in place,
 * so every part it does not understand (the label part among them) goes
 * back byte for byte, and a write that changes nothing hands back the very
 * bytes it read.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped } from 'fflate';

/** A file's parts by path, in the order the zip held them. */
export type Parts = Unzipped;

/** The parts of an office file, or an error that says it is not one. */
export function partsOf(bytes: Uint8Array, kind: string, main: string): Parts {
  let parts: Parts;
  try {
    parts = unzipSync(bytes);
  } catch {
    throw new OfficeError(`this is not a ${kind} file: it is not a zip`);
  }
  if (!(main in parts)) throw new OfficeError(`this is not a ${kind} file: it has no ${main}`);
  return parts;
}

/** A part as text, or none. */
export const partText = (parts: Parts, path: string): string | undefined => (parts[path] ? strFromU8(parts[path]!) : undefined);

/** The file again, with the parts named changed and the rest as they were, in their order; a part set to null is left out. */
export function rezip(parts: Parts, changed: Readonly<Record<string, string | null>>): Uint8Array {
  const out: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(parts)) {
    if (path in changed) {
      const t = changed[path];
      if (t !== null && t !== undefined) out[path] = strToU8(t);
    } else out[path] = bytes;
  }
  for (const [path, t] of Object.entries(changed)) if (!(path in parts) && t !== null && t !== undefined) out[path] = strToU8(t);
  return zipSync(out, { level: 6 });
}

/** A write the file cannot take, said for the person and the agent. */
export class OfficeError extends Error {}

export const escapeXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const NAMED: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : NAMED[e.toLowerCase()]!));

/** One element's place in a part's text: where its start tag begins and where its end tag ends. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/**
 * The outermost elements named `tag` between `from` and `to`, each with the
 * spans of the same tag nested inside it skipped over. Office writes no
 * comments or CDATA in these parts, so tags are found by their text.
 */
export function spans(text: string, tag: string, from = 0, to = text.length): Span[] {
  const open = new RegExp(`<${tag}(?=[\\s/>])[^>]*?(/?)>|</${tag}>`, 'g');
  open.lastIndex = from;
  const out: Span[] = [];
  let depth = 0;
  let start = 0;
  for (let m = open.exec(text); m && m.index < to; m = open.exec(text)) {
    if (m[0].startsWith('</')) {
      depth--;
      if (depth === 0) out.push({ start, end: m.index + m[0].length });
    } else if (m[1] === '/') {
      if (depth === 0) out.push({ start: m.index, end: m.index + m[0].length });
    } else {
      if (depth === 0) start = m.index;
      depth++;
    }
  }
  return out;
}

/** An attribute of a start tag. */
export function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name.replace(':', '\\:')}="([^"]*)"`).exec(tag);
  return m ? unescapeXml(m[1]!) : undefined;
}

/** Replaces spans of a text, given in any order, that never overlap. */
export function splice(text: string, edits: readonly { readonly span: Span; readonly with: string }[]): string {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.span.start - a.span.start)) out = out.slice(0, e.span.start) + e.with + out.slice(e.span.end);
  return out;
}

/**
 * The lines of `after` set against `before`, as the shortest list of kept,
 * dropped, and added lines; a dropped line followed by an added one is a
 * change. Each kept or changed line names the line it was.
 */
export type LineEdit = { readonly kind: 'keep' | 'change'; readonly was: number; readonly line: string } | { readonly kind: 'drop'; readonly was: number } | { readonly kind: 'add'; readonly line: string };

export function lineEdits(before: readonly string[], after: readonly string[]): LineEdit[] {
  // Trim the lines both share at each end, so a small change to a long file stays cheap.
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const a = before.slice(head, before.length - tail);
  const b = after.slice(head, after.length - tail);
  if (a.length * b.length > 4_000_000) throw new OfficeError('the change is too large to place line by line; change the file in smaller steps');
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const middle: LineEdit[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) middle.push({ kind: 'keep', was: head + i++, line: b[j++]! });
    else if (j < b.length && (i >= a.length || lcs[i]![j + 1]! > lcs[i + 1]![j]!)) middle.push({ kind: 'add', line: b[j++]! });
    else middle.push({ kind: 'drop', was: head + i++ });
  }
  // A run of dropped lines followed by a run of added ones is that many lines changed, in order.
  const paired: LineEdit[] = [];
  for (let k = 0; k < middle.length; ) {
    if (middle[k]!.kind !== 'drop') {
      paired.push(middle[k++]!);
      continue;
    }
    const drops: { was: number }[] = [];
    while (middle[k]?.kind === 'drop') drops.push(middle[k++] as { was: number });
    const adds: { line: string }[] = [];
    while (middle[k]?.kind === 'add') adds.push(middle[k++] as { line: string });
    const both = Math.min(drops.length, adds.length);
    for (let x = 0; x < both; x++) paired.push({ kind: 'change', was: drops[x]!.was, line: adds[x]!.line });
    for (const d of drops.slice(both)) paired.push({ kind: 'drop', was: d.was });
    for (const a of adds.slice(both)) paired.push({ kind: 'add', line: a.line });
  }
  return [...before.slice(0, head).map((line, was) => ({ kind: 'keep' as const, was, line })), ...paired, ...before.slice(before.length - tail).map((line, k) => ({ kind: 'keep' as const, was: before.length - tail + k, line }))];
}
