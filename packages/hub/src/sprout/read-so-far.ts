/**
 * How far a plan's check has come (VAN-3211), read from its conversation.
 * The hub hands the agent every item's text at once, so the count is of
 * the items it is through with: it says one line for each, which starts
 * with the item's key. An item it opened by itself counts too, by the call
 * that named it alone or by what a read answered (`=== SHOP-12  version`).
 */
import type { Db } from '../db/db.ts';

/** A line of the agent's own words that is about one item: it starts with the item's key, bold, linked, or in a list as it may be. */
const VERDICT = /(?:^|\n)[\s>*_[\]\-\d.)]*([A-Z][A-Z0-9]*-\d+)/g;

/** The items the agent's own words and its reads are through with, of these keys. */
export function throughWith(said: string, calls: readonly string[], read: readonly string[], keys: readonly string[]): number {
  const through = new Set([...said.matchAll(VERDICT)].map((m) => m[1]!));
  for (const k of read) through.add(k);
  for (const c of calls) {
    const named = keys.filter((k) => new RegExp(`\\b${k}\\b`, 'i').test(c));
    if (named.length === 1) through.add(named[0]!);
  }
  return keys.filter((k) => through.has(k)).length;
}

/** How many of these items a check is through with since it was last spoken to. */
export async function readSoFar(db: Db, r: { readonly id: string }, keys: readonly string[]): Promise<number> {
  if (!keys.length) return 0;
  const rows = await db.query<{ kind: string; words: string | null }>(
    `select e.body ->> 'kind' as kind,
            case e.body ->> 'kind' when 'text' then e.body ->> 'delta' when 'tool.started' then e.body ->> 'input'
              else (select string_agg(m[1], ' ') from regexp_matches(e.body ->> 'output', '=== ([A-Z][A-Z0-9]*-[0-9]+)', 'g') m) end as words
       from sprout_events e
      where e.conversation_id = $1 and e.body ->> 'kind' in ('text', 'tool.started', 'tool.ended')
        and e.seq > coalesce((select max(s.seq) from sprout_events s where s.conversation_id = $1 and s.body ->> 'kind' = 'sent'), 0)
      order by e.seq`,
    [r.id],
  );
  // Its words between two calls are one piece, so a line starts fresh after each call.
  const said = rows.map((x) => (x.kind === 'text' ? (x.words ?? '') : '\n')).join('');
  const of = (kind: string): string[] => rows.flatMap((x) => (x.kind === kind && x.words ? [x.words] : []));
  return throughWith(said, of('tool.started'), of('tool.ended').flatMap((x) => x.split(' ')), keys);
}
