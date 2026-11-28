/**
 * Advance widths from a TrueType face, so a style's own font measures the
 * way it draws (VAN-3034). Reads only what widths need: the em size from
 * `head`, the glyph count with advances from `hhea`, the advances from
 * `hmtx`, and the character map from `cmap` (formats 4 and 12). The widths
 * come back as a share of the font size, by character, for the characters
 * the house face's table measures.
 */
import { INTER } from '@vantage/layout';

/** The characters a width table holds: those the house face's table holds. */
const CHARS = Object.keys(INTER.regular);

/** Widths by character as a share of the size; undefined when the bytes are not a TrueType face with the tables widths need. */
export function ttfWidths(bytes: Uint8Array): Record<string, number> | undefined {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12) return undefined;
  const tag = v.getUint32(0);
  if (tag !== 0x00010000 && tag !== 0x74727565) return undefined;
  const tables = new Map<string, number>();
  const count = v.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    if (at + 16 > bytes.length) return undefined;
    tables.set(String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!), v.getUint32(at + 8));
  }
  const head = tables.get('head'), hhea = tables.get('hhea'), hmtx = tables.get('hmtx'), cmap = tables.get('cmap');
  if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined) return undefined;
  try {
    const em = v.getUint16(head + 18);
    const metrics = v.getUint16(hhea + 34);
    const glyphOf = characterMap(v, cmap);
    const advance = (g: number): number => v.getUint16(hmtx + 4 * Math.min(g, metrics - 1));
    const out: Record<string, number> = {};
    for (const ch of CHARS) {
      const g = glyphOf(ch.codePointAt(0)!);
      if (g !== undefined) out[ch] = Math.round((advance(g) / em) * 10000) / 10000;
    }
    return out;
  } catch {
    return undefined;
  }
}

/** The glyph for a code point, from the best Unicode subtable: format 12 (any plane), else format 4 (the basic plane). */
function characterMap(v: DataView, cmap: number): (cp: number) => number | undefined {
  const n = v.getUint16(cmap + 2);
  let f4: number | undefined, f12: number | undefined;
  for (let i = 0; i < n; i++) {
    const platform = v.getUint16(cmap + 4 + i * 8), encoding = v.getUint16(cmap + 6 + i * 8);
    const sub = cmap + v.getUint32(cmap + 8 + i * 8);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const format = v.getUint16(sub);
    if (format === 12) f12 = sub;
    else if (format === 4) f4 = sub;
  }
  if (f12 !== undefined) {
    const sub = f12;
    const groups = v.getUint32(sub + 12);
    return (cp) => {
      for (let i = 0; i < groups; i++) {
        const at = sub + 16 + i * 12;
        const start = v.getUint32(at), end = v.getUint32(at + 4);
        if (cp >= start && cp <= end) return v.getUint32(at + 8) + (cp - start);
      }
      return undefined;
    };
  }
  if (f4 === undefined) return () => undefined;
  const sub = f4;
  const segs = v.getUint16(sub + 6) / 2;
  const ends = sub + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, offsets = deltas + segs * 2;
  return (cp) => {
    if (cp > 0xffff) return undefined;
    for (let i = 0; i < segs; i++) {
      if (cp > v.getUint16(ends + i * 2)) continue;
      const start = v.getUint16(starts + i * 2);
      if (cp < start) return undefined;
      const delta = v.getInt16(deltas + i * 2);
      const ro = v.getUint16(offsets + i * 2);
      if (ro === 0) return (cp + delta) & 0xffff;
      const g = v.getUint16(offsets + i * 2 + ro + (cp - start) * 2);
      return g === 0 ? undefined : (g + delta) & 0xffff;
    }
    return undefined;
  };
}
