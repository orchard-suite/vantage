/**
 * A page read beside a picture of another document (VAN-3110). The page
 * names the picture `document>view`; that document lends it, and the
 * viewer keeps it under that same id, beside the bundle's own views and
 * out of every list of them.
 */
import { splitAway } from '@vantage/model/away';
import type { LayoutKit } from '@vantage/render/engine';
import type { BundleLent, BundleView } from './bundle.ts';

/** The views of other documents these pages are read beside, by document. */
export function wanted(views: readonly BundleView[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const v of views) {
    const at = v.kind === 'doc' && v.beside !== undefined ? splitAway(v.beside) : undefined;
    if (at) out.set(at.document, (out.get(at.document) ?? new Set()).add(at.ref));
  }
  return out;
}

/** What a document lends: its pictures under the ids a page names them with. A page or a deck is no picture, and is left out. */
export function lend(document: string, views: readonly BundleView[], kit: LayoutKit | undefined): BundleLent {
  const pictures = views.filter((v) => v.kind !== 'doc' && v.kind !== 'deck' && v.kind !== 'walkthrough' && v.kind !== 'roadmap');
  return { document, views: pictures.map((v) => ({ ...v, id: `${document}>${v.id}`, away: { document, view: v.id } })), ...(kit ? { kit } : {}) };
}
