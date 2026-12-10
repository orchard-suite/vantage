/**
 * The list a page shows that the palette can narrow (VAN-5044): the work
 * list's filter bar says where its query goes and what it holds while it is
 * on the page, and the palette's Tab adds a clause to it. One list at a
 * time; a page with none leaves it empty.
 */
import { useEffect } from 'react';

/** A list's filter: where its query goes as a plain GET, the fields it keeps, and the query in force. */
export interface ListFilter {
  readonly action: string;
  readonly keep: Readonly<Record<string, string>>;
  readonly query: string;
}

let current: ListFilter | null = null;

/** The list on the page now, if any. */
export const listFilter = (): ListFilter | null => current;

/** Holds the page's list while the component that draws it is on the page. */
export function useListFilter(f: ListFilter): void {
  useEffect(() => {
    current = f;
    return () => {
      if (current === f) current = null;
    };
  }, [f]);
}

/** A phrase as one clause of words: in quotes when it holds a space, so it matches as one phrase. */
export const phraseClause = (phrase: string): string => (/\s/.test(phrase) && !phrase.includes('"') ? `"${phrase}"` : phrase);

/** The list's address with one clause added to its query; a clause it holds already is not added twice. */
export function filterHref(f: ListFilter, clause: string): string {
  const p = new URLSearchParams(f.keep);
  const query = f.query.includes(clause) ? f.query : [f.query, clause].filter(Boolean).join(' ');
  p.set('query', query);
  return `${f.action}?${p.toString()}`;
}
