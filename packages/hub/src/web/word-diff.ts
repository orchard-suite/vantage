/**
 * Two texts side by side, each word marked when only that side says it: the
 * longest run of words both share in order is common, every other word is
 * one side's own. Pure, so a compare in the browser marks the same words.
 */

/** One word of a side, and whether only this side says it. */
export interface Word {
  readonly t: string;
  readonly own: boolean;
}

/** Past this many words a side, the compare marks nothing rather than spend the work. */
export const DIFF_MAX = 600;

const key = (w: string): string => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Each side's words, the ones only it says marked own. */
export function wordDiff(a: string, b: string): { readonly a: readonly Word[]; readonly b: readonly Word[] } {
  const x = a.split(/\s+/).filter(Boolean);
  const y = b.split(/\s+/).filter(Boolean);
  if (x.length > DIFF_MAX || y.length > DIFF_MAX) return { a: x.map((t) => ({ t, own: false })), b: y.map((t) => ({ t, own: false })) };
  const n = x.length;
  const m = y.length;
  // The length of the common run from each pair of places to the end, one row at a time.
  const len: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i]![j] = key(x[i]!) === key(y[j]!) ? len[i + 1]![j + 1]! + 1 : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
  const ownA = new Array<boolean>(n).fill(true);
  const ownB = new Array<boolean>(m).fill(true);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (key(x[i]!) === key(y[j]!)) {
      ownA[i++] = false;
      ownB[j++] = false;
    } else if (len[i + 1]![j]! >= len[i]![j + 1]!) i++;
    else j++;
  }
  return { a: x.map((t, k) => ({ t, own: ownA[k]! })), b: y.map((t, k) => ({ t, own: ownB[k]! })) };
}
