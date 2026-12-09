/**
 * A reference into another document (VAN-3040), as a page, a slide, or a
 * doc view's `beside` writes it: the document's slug, then `>`, then what
 * it would be called in that document. A document of another workspace is
 * named `workspace/document`; a page only links a view there, and draws
 * and names only documents of its own workspace (VANW-910).
 */

/** A reference as written, split at its document: `map>seam/catalog` is `map` and `seam/catalog`. */
export interface AwayRef {
  readonly document: string;
  readonly ref: string;
}

const SLUG = /^(?:[a-z0-9][a-z0-9-]*\/)?[a-z0-9][a-z0-9-]*$/i;

/** Whether a reference's document is in another workspace: `workspace/document`. */
export const elsewhereDocument = (document: string): boolean => document.includes('/');

/** The document a reference names and what it names there, or undefined for a reference to its own document. */
export function splitAway(ref: string): AwayRef | undefined {
  const at = ref.indexOf('>');
  if (at <= 0) return undefined;
  const document = ref.slice(0, at).trim();
  return SLUG.test(document) ? { document, ref: ref.slice(at + 1).trim() } : undefined;
}
