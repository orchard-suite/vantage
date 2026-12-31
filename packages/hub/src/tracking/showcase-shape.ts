/**
 * A finished item's showcase, as its events and its state hold it
 * (VAN-3143): one page for people who were not there, made by a job from
 * what the hub holds or by a person, or a verdict that it gets none. It
 * imports nothing, so the fold reads it.
 */

/** Who gave a verdict: the showcase job, or a person (or an agent acting for one). */
export type ShowcaseBy = 'job' | 'person';

/**
 * One verdict. A person may also ask for a page (`asked`) and take the ask
 * back (`unasked`). `version` is what the item's pieces and releases were when
 * it was given: a job's verdict stands until they move. `removed` marks a
 * page a person took away, which no job puts back.
 */
export type ShowcaseVerdict =
  | { readonly verdict: 'made'; readonly fileId: string; readonly name: string; readonly sentence: string; readonly by: ShowcaseBy; readonly version: string }
  | { readonly verdict: 'none'; readonly reason: string; readonly by: ShowcaseBy; readonly version: string; readonly removed?: true }
  | { readonly verdict: 'asked'; readonly audience?: string; readonly by: ShowcaseBy; readonly version: string }
  | { readonly verdict: 'unasked'; readonly by: ShowcaseBy; readonly version: string };

type NoPage = Extract<ShowcaseVerdict, { verdict: 'none' }> & { readonly at: string; readonly edition?: number };

/** A person's ask for a page on this item: who it is for, when they said, and when they asked. It outlives each page made, so later work updates it. */
export interface ShowcaseAsk {
  readonly audience?: string;
  readonly at: string;
}

/**
 * What an item holds: its newest verdict, with when it was given; a page
 * counts its editions. `asked` is an ask no page answers yet, and `was` the
 * verdict of none it was asked over, which stands again if the ask is taken
 * back.
 */
export type Showcase = Exclude<ShowcaseVerdict, { verdict: 'unasked' }> & { readonly at: string; readonly edition?: number; readonly ask?: ShowcaseAsk; readonly was?: NoPage };

/** What an item holds after one more verdict: a page takes the next edition and keeps the ask, and a verdict of none ends it. */
export function showcaseAfter(before: Showcase | null, v: ShowcaseVerdict, at: string): Showcase | null {
  const edition = before?.edition ? { edition: before.edition } : {};
  switch (v.verdict) {
    case 'made':
      return { ...v, at, edition: (before?.edition ?? 0) + 1, ...(before?.ask ? { ask: before.ask } : {}) };
    case 'none':
      return { ...v, at, ...edition };
    case 'asked': {
      const ask = { ...(v.audience ? { audience: v.audience } : {}), at };
      if (before?.verdict === 'made') return { ...before, ask };
      const was = before?.verdict === 'none' ? { verdict: before.verdict, reason: before.reason, by: before.by, version: before.version, at: before.at, ...(before.removed ? { removed: before.removed } : {}), ...edition } : before?.was;
      return { ...v, at, ...edition, ask, ...(was ? { was } : {}) };
    }
    case 'unasked': {
      if (before?.verdict !== 'made') return before?.was ?? null;
      const { ask: _over, ...page } = before;
      return page;
    }
  }
}

/** The longest an ask's words on who the page is for run. */
export const SHOWCASE_AUDIENCE_MAX = 240;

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

/** A shot as a person reads it under its picture: `Checkout, after the change, on Demo shop`. */
export const shotSays = (s: Shot): string => `${s.screen}, ${s.when} the change${s.data ? `, on ${s.data}` : ''}`;

/** The line of a picture that met a criterion, which is of the finished work: `picture: after, proves line 2`. With no number, the line was reworded since. */
export const proofShotText = (line: number | undefined): string => `picture: after, ${line === undefined ? 'proved a line reworded since' : `proves line ${line}`}`;

/** The longest a page's first sentence runs: one line a list shows and a search finds. */
export const SHOWCASE_SENTENCE_MAX = 240;
/** The longest a reason for no page runs. */
export const SHOWCASE_REASON_MAX = 240;
