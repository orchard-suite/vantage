/**
 * A finished item's showcase, as its events and its state hold it
 * (VAN-3143): one page for people who were not there, made by a job from
 * what the hub holds or by a person, or a verdict that it gets none. It
 * imports nothing, so the fold reads it.
 */

/** Who gave a verdict: the showcase job, or a person (or an agent acting for one). */
export type ShowcaseBy = 'job' | 'person';

/**
 * One verdict. `version` is what the item's pieces and releases were when
 * it was given: a job's verdict stands until they move. `removed` marks a
 * page a person took away, which no job puts back.
 */
export type ShowcaseVerdict =
  | { readonly verdict: 'made'; readonly fileId: string; readonly name: string; readonly sentence: string; readonly by: ShowcaseBy; readonly version: string }
  | { readonly verdict: 'none'; readonly reason: string; readonly by: ShowcaseBy; readonly version: string; readonly removed?: true };

/** The newest verdict on an item, with when it was given; a page counts its editions. */
export type Showcase = ShowcaseVerdict & { readonly at: string; readonly edition?: number };

/** The verdict an item holds after one more: a page takes the next edition. */
export function showcaseAfter(before: Showcase | null, v: ShowcaseVerdict, at: string): Showcase {
  const editions = before?.edition ?? 0;
  return v.verdict === 'made' ? { ...v, at, edition: editions + 1 } : { ...v, at, ...(editions ? { edition: editions } : {}) };
}

/** What a picture on an item shows: the screen it is of, whether it is from before or after the change, and the data it was taken on, which is test or demo data. */
export interface Shot {
  readonly screen: string;
  readonly when: 'before' | 'after';
  readonly data?: string;
}

/** A shot as a caller sends it. */
export interface ShotInput {
  readonly screen: string;
  readonly when: 'before' | 'after';
  readonly data?: string | undefined;
}

/** The shot kept from what a caller sent: trimmed, with no empty data. */
export const shotOf = (i: ShotInput): Shot => ({ screen: i.screen.trim(), when: i.when, ...(i.data?.trim() ? { data: i.data.trim() } : {}) });

/** A shot in a line of text: `picture: after, Checkout (on Demo shop)`. */
export const shotText = (s: Shot): string => `picture: ${s.when}, ${s.screen}${s.data ? ` (on ${s.data})` : ''}`;

/** The line of a picture that met a criterion, which is of the finished work: `picture: after, proves line 2`. With no number, the line was reworded since. */
export const proofShotText = (line: number | undefined): string => `picture: after, ${line === undefined ? 'proved a line reworded since' : `proves line ${line}`}`;

/** The longest a page's first sentence runs: one line a list shows and a search finds. */
export const SHOWCASE_SENTENCE_MAX = 240;
/** The longest a reason for no page runs. */
export const SHOWCASE_REASON_MAX = 240;
