/**
 * What the search page (VAN-5017) answers, and the words and addresses its
 * view draws with. Pure: the app draws the page from it in the browser.
 */
import type { PaletteHit } from '../palette/search.ts';

/** How many of each kind the page holds. */
export const SEARCH_EACH = 50;

export const SEARCH_KINDS = ['items', 'records', 'docs', 'bundles', 'people', 'spaces'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
export const KIND_WORD: Record<SearchKind, string> = { items: 'Items', records: 'Records', docs: 'Docs', bundles: 'Bundles', people: 'People', spaces: 'Spaces' };
export const KIND_ICON: Record<SearchKind, 'check' | 'record' | 'page' | 'layers' | 'users' | 'spaces'> = { items: 'check', records: 'record', docs: 'page', bundles: 'layers', people: 'users', spaces: 'spaces' };
/** What a hit's kind is called on its own row. */
export const KIND_ONE: Record<SearchKind, string> = { items: 'Item', records: 'Record', docs: 'Document', bundles: 'Bundle', people: 'Person', spaces: 'Space' };

export interface SearchRow extends PaletteHit {
  readonly kind: SearchKind;
  /** The space it lives in, by slug, for the space filter. */
  readonly space?: string;
  /** The passage that matched, as Postgres marked it. */
  readonly headline?: string;
  /** What a document or a record is, in a few words: "Deck, 8 slides", "Decision, accepted". */
  readonly line?: string;
  /** Why a document is out of date, its first reason, when it is (VAN-3047). */
  readonly stale?: string;
  /** It is out of its space's main list: archived, replaced, or for agents only. */
  readonly aside?: string;
  /** When it last changed, or the day it was decided. */
  readonly on?: string;
  /** A document's small picture of itself, where one is drawn. */
  readonly picture?: string;
}

export interface SearchModel {
  readonly q: string;
  readonly rows: readonly SearchRow[];
  /** The spaces the hits sit in, by slug and name. */
  readonly spaces: readonly { readonly slug: string; readonly name: string }[];
  /** The one kind shown, when the reader narrowed to it. */
  readonly only?: SearchKind;
  readonly space?: string;
  /** The hub's people have file tools, so the reader's own files are searched under what Vantage holds (VAN-5028). */
  readonly files?: boolean;
}

/** Reads the kind and space filters from the address. */
export function searchFilter(q: Readonly<Record<string, string | undefined>>): { only?: SearchKind; space?: string } {
  const only = SEARCH_KINDS.find((k) => k === q['kind']);
  return { ...(only ? { only } : {}), ...(q['space'] ? { space: q['space'] } : {}) };
}

/** The page's address with its kind or space changed; null takes one off. */
export function searchHref(m: Pick<SearchModel, 'q' | 'only' | 'space'>, change: { only?: SearchKind | null; space?: string | null }): string {
  const p = new URLSearchParams({ q: m.q });
  const kind = change.only === null ? undefined : (change.only ?? m.only);
  const space = change.space === null ? undefined : (change.space ?? m.space);
  if (kind) p.set('kind', kind);
  if (space) p.set('space', space);
  return `/search?${p.toString()}`;
}
