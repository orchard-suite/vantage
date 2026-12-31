/**
 * The pages a diagram's docs contract counts (VAN-3110). A diagram holds
 * no page, so its contract reads the pages of the other documents of its
 * workspace: every page that names one of its boxes says the box is
 * explained, and the pages that walk its pictures, or that the contract
 * asks for by name, are held to its checks. Who renders says which
 * documents name this one ({@link AwaySource.readers}); a file on disk
 * has none, and its contract reads its own pages alone.
 */
import type { Model } from '@vantage/model';
import { splitAway, type AwaySource } from './away.ts';
import type { DocPage } from './doc.ts';

export interface ReaderPage {
  /** The page in this document's words: the boxes and views it names here, by their own ids. */
  readonly page: DocPage;
  /** The page walks a picture of this document, or its contract asks for it: the contract's checks read it. */
  readonly held: boolean;
  /** What the page's own document ties to files, as it writes them: the page, or `page#section`. */
  readonly tied: ReadonlySet<string>;
}

/** Just the references into `self`, by their ids there. */
function here(refs: readonly string[], self: string): string[] {
  return refs.flatMap((r) => {
    const at = splitAway(r);
    return at && at.document === self ? [at.ref] : [];
  });
}

/** A view a section shows, in this document's words: its own id here, `document>view` anywhere else. */
function shown(ref: string, self: string, document: string): string {
  const at = splitAway(ref);
  if (!at) return `${document}>${ref}`;
  return at.document === self ? at.ref : ref;
}

/** The pages of other documents the contract counts, each by `document>view`. */
export function readerPages(model: Model, away: AwaySource | undefined, pagesOf: (model: Model, document: string) => ReadonlyMap<string, DocPage>): Map<string, ReaderPage> {
  const out = new Map<string, ReaderPage>();
  const self = away?.self;
  if (!away || self === undefined) return out;
  const asked = new Set(model.docs?.pages ?? []);
  for (const document of away.readers?.() ?? []) {
    const theirs: Model | undefined = document === self ? undefined : away.model(document);
    if (!theirs) continue;
    const pages = pagesOf(theirs, document);
    for (const v of theirs.views) {
      const page = v.kind === 'doc' ? pages.get(v.id) : undefined;
      if (!page) continue;
      const id = `${document}>${v.id}`;
      const walks = v.kind === 'doc' && v.beside !== undefined && splitAway(v.beside)?.document === self;
      // A section's boxes are this document's; a view it shows counts wherever it is, as it did when the page was a view here.
      const sections = page.sections.map((s) => ({ ...s, nodes: here(s.nodes, self), views: s.views.map((r) => shown(r, self, document)) }));
      const nodes = page.away.flatMap((m) => (m.document === self && m.kind === 'box' ? [m.id] : []));
      if (!walks && !asked.has(id) && !nodes.length) continue;
      const tied = new Set([...theirs.evidence, ...theirs.supports].map((e) => e.to).filter((to) => to === v.id || to.startsWith(`${v.id}#`)));
      out.set(id, { page: { ...page, nodes, sections }, held: walks || asked.has(id), tied });
    }
  }
  return out;
}
