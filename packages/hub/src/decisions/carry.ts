/**
 * A waiting revision laid over the record as it reads now (VAN-3087). A
 * record may change while a revision of it waits. What the revision
 * changed is merged, line by line, onto the record as it reads now, so
 * its ruler accepts it in one act. Only lines both changed stop it: that
 * is a clash, and the revision goes back to its proposer.
 */
import { mergeText } from '../documents/merge.ts';
import { HttpError } from '../http.ts';
import { changedFields, parseRecordText } from '../text/record-text.ts';
import type { PendingRevisionRow } from './repo.ts';
import { contentOf } from './revision-text.ts';
import type { DecisionPatch } from './types.ts';

/** What a write answers its own checks with. No text keeps these, so they travel with the change as its writer sent them. */
export const ANSWERS: readonly string[] = ['changes', 'builds', 'reverses', 'carries', 'touches'] satisfies (keyof DecisionPatch)[];

export type Carried =
  | {
      readonly ok: true;
      /** The record changed since the revision was proposed, and the revision was merged onto it. */
      readonly moved: boolean;
      /** The write that lands when a ruler accepts. */
      readonly patch: DecisionPatch;
      /** The record's content with the revision applied. */
      readonly text: string;
    }
  | { readonly ok: false };

/**
 * The words its person said, three ways: the revision's added words are added, the ones it dropped are dropped,
 * and every other line the record holds now stays. A revision kept before the hub knew what it was made against only adds.
 */
function saidOf(r: PendingRevisionRow, said: readonly string[]): { said?: string[] } {
  const next = (r.patch as DecisionPatch).said;
  if (next === undefined) return {};
  const was = r.said ?? [];
  const dropped = was.filter((s) => !next.includes(s));
  return { said: [...said.filter((s) => !dropped.includes(s)), ...next.filter((s) => !was.includes(s) && !said.includes(s))] };
}

/** The revision over the record as it reads now: `now` is the record's content text, `said` the words it holds. */
export function carry(r: PendingRevisionRow, now: string, said: readonly string[]): Carried {
  const base = contentOf(r.base);
  const proposed = contentOf(r.proposed);
  const sent = r.patch as DecisionPatch;
  if (now === base) return { ok: true, moved: false, patch: { ...sent, ...saidOf(r, said) }, text: proposed };
  const merged = mergeText(base, now, proposed);
  if (!merged.ok) return { ok: false };
  let change: DecisionPatch;
  try {
    change = changedFields(parseRecordText(now), parseRecordText(merged.text));
  } catch (err) {
    // Lines that merge into a text that is no record changed one thing twice.
    if (err instanceof HttpError) return { ok: false };
    throw err;
  }
  const answers = Object.fromEntries(ANSWERS.flatMap((k) => (sent[k as keyof DecisionPatch] === undefined ? [] : [[k, sent[k as keyof DecisionPatch]]])));
  return { ok: true, moved: true, patch: { ...change, ...saidOf(r, said), ...answers } as DecisionPatch, text: merged.text };
}
