/**
 * The passages an amend pick swaps (VAN-0015, VAN-3072). A better way is
 * one pick however many sentences it changes: its first swap is the pick's
 * `old` and `new`, and each further one sits in `more`. Its rulers take
 * the whole way in one act, so a record never stands half changed while
 * the rest of the same way waits as challenges of their own.
 */
import type { ConflictPick, ConflictSwap } from '../standards/repo.ts';

/** The fields of a record a swap may change. */
export const SWAP_FIELDS = ['decision', 'context', 'consequences'] as const;
export type SwapField = (typeof SWAP_FIELDS)[number];
export type SwapText = Readonly<Record<SwapField, string>>;

/** The most passages one pick swaps. */
export const SWAPS_MAX = 12;

/** Every swap of an amend pick, in its order. */
export const swapsOf = (pick: Pick<ConflictPick, 'old' | 'new' | 'more'> | null | undefined): readonly ConflictSwap[] =>
  pick?.old !== undefined && pick.new !== undefined ? [{ old: pick.old, new: pick.new }, ...(pick.more ?? [])] : [];

/** The field of a record's text that holds a passage once, word for word. */
export function fieldHolding(row: SwapText, old: string): SwapField | undefined {
  const fields = SWAP_FIELDS.filter((f) => row[f].includes(old));
  return fields.length === 1 && row[fields[0]!].split(old).length === 2 ? fields[0] : undefined;
}

/** A record's text after every swap, in order; or the first swap whose words are not once in it by then. */
export function applySwaps(row: SwapText, swaps: readonly ConflictSwap[]): { readonly text: SwapText; readonly changed: readonly SwapField[] } | { readonly missing: ConflictSwap; readonly at: number } {
  const text: Record<SwapField, string> = { decision: row.decision, context: row.context, consequences: row.consequences };
  const changed = new Set<SwapField>();
  for (const [at, s] of swaps.entries()) {
    const field = fieldHolding(text, s.old);
    if (!field) return { missing: s, at };
    text[field] = text[field].replace(s.old, () => s.new);
    changed.add(field);
  }
  return { text, changed: [...changed] };
}

/** A record's text with every swap taken back, newest first: what an undo of a settlement restores. */
export const undoSwaps = (row: SwapText, swaps: readonly ConflictSwap[]): ReturnType<typeof applySwaps> => applySwaps(row, [...swaps].reverse().map((s) => ({ old: s.new, new: s.old })));
