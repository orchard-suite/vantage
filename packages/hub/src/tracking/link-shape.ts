/**
 * The links an item holds (VAN-3006): each relation's name, a link's
 * shape, and the parent a `part-of` link names. `about` names a thing in
 * the estate's catalog, as a bound box names it (VAN-3160).
 */
export const LINK_RELS = ['came-from', 'part-of', 'waits-on', 'toward', 'relates', 'duplicates', 'threatens', 'became', 'follows', 'box', 'view', 'decision', 'proof', 'adds', 'changes', 'retires', 'about'] as const;
export type LinkRel = (typeof LINK_RELS)[number];

/** One link an item holds; a goal's `part-of` may carry its share of that parent, 0 to 100 (VAN-3104). */
export interface ItemLink {
  readonly rel: LinkRel;
  readonly target: string;
  readonly share?: number;
}

/** The item an item's first `part-of` link names, as its parent: its place in the tree. A goal may hold more (VAN-3104). */
export function parentOf(s: { readonly links: readonly ItemLink[] }): string | null {
  return s.links.find((l) => l.rel === 'part-of')?.target ?? null;
}
