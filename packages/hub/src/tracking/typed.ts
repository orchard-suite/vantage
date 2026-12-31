/**
 * How a search reads what a person has typed so far. The index of typed
 * words (`item_rows_typed`) holds three-letter pieces, so it finds the
 * few items that hold a word at once. Typed text with no three letters in a
 * row has no piece to look up: asked for it, the index would be read whole,
 * then every item after it.
 */
import type { FindQuery } from './where.ts';
import { likeText } from '../db/db.ts';

/** How many items a page of typed matches walks in the list's own order before it asks the index of typed words. */
const NEAR = 2000;

/** Three letters or digits in a row: the least the index can look up. */
const PIECE = /[\p{L}\p{N}]{3}/u;

/**
 * A column the index of typed words holds, as a condition reads it for this
 * text. Text the index has a piece of reads the column by the index. Shorter text
 * matches so many items that the list's own order reaches a page of them
 * soonest, so the column is written as the index does not know it.
 */
export function typedColumn(column: string, typed: string): string {
  return PIECE.test(typed) ? column : `(${column} || '')`;
}

/** The items (aliased `i`) typed text finds: by a key it begins, or by words their title holds. `at` places the text, safe for a pattern, among the statement's parameters. */
export function typedWhere(typed: string, at: (text: string) => string): string {
  const text = at(likeText(typed));
  return `(${typedColumn('i.key', typed)} ilike ${text} || '%' or ${typedColumn('i.title', typed)} ilike '%' || ${text} || '%')`;
}

/** What a list of typed matches asks for: its rows, and no total, since nothing shows one. */
export const typedQuery = (typed: string, limit: number, by: 'updated' | 'created'): FindQuery => ({ typed, limit, uncounted: true, sort: { by, desc: true } });

/**
 * How `find` reads a page of typed matches, or undefined for a list that is
 * none. A common word matches thousands of items, and a page of them sits
 * among the first few the list's order reaches; a rare one matches a few,
 * which the index finds at once. The database plans a statement once for
 * every word, so it cannot tell them apart, and this asks for both: the
 * first items in order, and every match only when those do not fill the
 * page. Either way the page is the same.
 */
export function typedPage(q: FindQuery, where: readonly string[], order: string, limit: number): { readonly before: string; readonly where: string } | undefined {
  const by = q.sort?.by;
  if (!q.typed?.trim() || !q.uncounted || q.discarded || q.offset || q.groupsOf || !q.sort || (by !== 'updated' && by !== 'created')) return undefined;
  const at = by === 'updated' ? 'active_at' : 'created_at';
  const first = /^\S+ (asc|desc)\b/.exec(order)![1]!;
  const page = (from: string, only = ''): string => `select i.id from ${from} i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')}${only} order by ${order} limit ${limit}`;
  return {
    before: `with near as materialized (${page(`(select * from items where org_id = $1 order by ${at} ${first} fetch first ${NEAR} rows with ties)`)}),
      hits as materialized (select id from near union all (${page('items', ` and (select count(*) from near) < ${limit}`)})) `,
    where: 'i.id = any(array(select id from hits))',
  };
}
