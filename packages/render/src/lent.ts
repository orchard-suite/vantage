/**
 * A page read beside a picture of another document (VAN-3110). The page
 * names the picture `document>view`; that document lends it, under that
 * same id, beside the bundle's own views and out of every list of them.
 * In the hub the viewer borrows it from the other document's own bundle.
 * A copy that stands alone has no hub to ask, so it carries both sides:
 * a page's copy holds the picture it walks, and a diagram's copy holds
 * the pages that walk its pictures.
 */
import { splitAway } from '@vantage/model/away';

/** As much of a view's entry as lending reads. */
export interface Lendable {
  readonly id: string;
  readonly kind: string;
  readonly beside?: string | undefined;
}

export interface Lent<V, K> {
  readonly document: string;
  readonly views: readonly V[];
  readonly kit?: K;
}

/** A document's entries as another document's copy reads them. */
export interface Lender<V, K> {
  readonly document: string;
  readonly views: readonly V[];
  readonly kit?: K | undefined;
}

const isPicture = (v: Lendable): boolean => v.kind !== 'doc' && v.kind !== 'deck' && v.kind !== 'walkthrough' && v.kind !== 'roadmap' && v.kind !== 'goals';

/** The views of other documents these pages are read beside, by document. */
export function wanted(views: readonly Lendable[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const v of views) {
    const at = v.kind === 'doc' && v.beside !== undefined ? splitAway(v.beside) : undefined;
    if (at) out.set(at.document, (out.get(at.document) ?? new Set()).add(at.ref));
  }
  return out;
}

/** What a document lends: its pictures under the ids a page names them with. A page or a deck is no picture, and is left out. In a copy the picture is `here`, so its link stays in the copy. */
export function lend<V extends Lendable, K>(document: string, views: readonly V[], kit: K | undefined, here = false): Lent<V, K> {
  return { document, views: views.filter(isPicture).map((v) => ({ ...v, id: `${document}>${v.id}`, away: { document, view: v.id, ...(here ? { here } : {}) } })), ...(kit !== undefined ? { kit } : {}) };
}

/** The pages of another document that walk a picture of `self`, as views of a copy of `self`: read beside its own view, and naming its boxes with its own slug. */
export function storiesIn<V extends Lendable>(self: string, document: string, views: readonly V[]): V[] {
  return views.flatMap((v) => {
    const at = v.kind === 'doc' && v.beside !== undefined ? splitAway(v.beside) : undefined;
    if (!at || at.document !== self) return [];
    const { group: _group, ...rest } = v as V & { group?: string };
    return [{ ...rest, id: `${document}>${v.id}`, beside: at.ref, asDocument: self } as unknown as V];
  });
}

/** A bundle as a copy that stands alone: with the pictures its pages walk, and the pages that walk its pictures. */
export function carried<B extends { readonly views: readonly V[] }, V extends Lendable, K>(bundle: B, self: string | undefined, others: readonly Lender<V, K>[]): B {
  const asked = wanted(bundle.views);
  const lent = others.flatMap((o) => {
    const ids = asked.get(o.document);
    const l = ids ? lend(o.document, o.views.filter((v) => ids.has(v.id)), o.kit, true) : undefined;
    return l?.views.length ? [l] : [];
  });
  const stories = self === undefined ? [] : others.flatMap((o) => storiesIn(self, o.document, o.views));
  if (!lent.length && !stories.length) return bundle;
  return { ...bundle, views: [...bundle.views, ...stories], ...(lent.length ? { lent } : {}) };
}
