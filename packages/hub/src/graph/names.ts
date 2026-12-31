/**
 * How the graph names a thing to one reader (VAN-3221): its title, its
 * address, and its page. A thing they may not open has no name, and says
 * only that it is there.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { addressesOf, permanentPath } from '../identity/things.ts';
import { itemLink, recordLink, titledLink } from '../text/links.ts';
import type { Line } from './lines.ts';
import { openTo, thingsWithHomes } from './reach.ts';
import { under } from './shape.ts';

export interface Named {
  /** What to call it: its title, or its words. */
  readonly name: string;
  /** Its key, for a record and an item. */
  readonly key?: string;
  /** Its address in the hub, which the next read takes. */
  readonly address?: string;
  readonly url?: string;
}

const HIDDEN: Named = { name: 'something you cannot open' };

/** Each thing's name, by its id; one the reader may not open, or that is gone, has none. */
export async function namesOf(ctx: AppContext, p: Principal, ids: Iterable<string>): Promise<Map<string, Named>> {
  const things = await thingsWithHomes(ctx, p.orgId, [...new Set(ids)]);
  const open = await openTo(ctx, p, things);
  const seen = [...things.values()].filter((t) => open.has(t.id) && t.deleted_at === null);
  if (!seen.length) return new Map();
  const [at, titles] = await Promise.all([
    addressesOf(ctx.dbRead, p.orgId, seen),
    ctx.dbRead.query<{ id: string; title: string | null; slug: string | null }>(
      `select t.id, w.slug, case t.kind when 'record' then (select title from decisions where id = t.id) when 'item' then (select title from item_rows where id = t.id)
              when 'document' then (select name from documents where id = t.id) else coalesce((select s.about from supports s where s.claim = t.id and s.slot in ('claim', 'evidence') and s.about <> '' limit 1), t.title, case when t.kind in ('page', 'view') then (select name from documents where id = t.home_id) end) end as title
         from things t left join workspaces w on w.id = t.workspace_id where t.id = any($1::text[])`,
      [seen.map((t) => t.id)],
    ),
  ]);
  const row = new Map(titles.map((r) => [r.id, r]));
  return new Map(
    seen.flatMap((t): [string, Named][] => {
      const address = at.get(t.id);
      if (!address) return [];
      const { title, slug } = row.get(t.id)!;
      if (t.kind === 'record' || t.kind === 'item') return [[t.id, { name: title ?? '', key: address, address, url: (t.kind === 'record' ? recordLink : itemLink)(ctx, slug ?? '', address) }]];
      return [[t.id, { name: title || address, address, url: `${ctx.config.PUBLIC_URL}${permanentPath(t.id)}` }]];
    }),
  );
}

/** What a line rests on, by name; undefined for a line in its writer's own words. */
export function sourceName(l: Line, names: ReadonlyMap<string, Named>): Named | undefined {
  const id = under(l);
  const written = l.slot === 'inherits' ? null : l.written_as;
  if (id) {
    const n = names.get(id);
    if (!n) return HIDDEN;
    return l.part ? { ...n, address: `${n.address}#${l.part}` } : n;
  }
  switch (l.source_kind) {
    case 'web':
      return { name: l.source!.replace(/^https?:\/\/(www\.)?/, ''), url: l.source! };
    case 'code':
      return { name: [l.source!.length === 40 ? `commit ${l.source!.slice(0, 7)}` : l.source!, l.files?.length ? l.files.join(', ') : ''].filter(Boolean).join(': ') };
    case 'standard':
      return { name: `${l.source}'s standard`, address: `standard/${l.source}` };
    case 'entity':
      return { name: written ?? l.part ?? '' };
    default:
      return written ? { name: written } : undefined;
  }
}

/** A name as an answer writes it: one ready link where it has a page. */
export function asLink(n: Named): string {
  if (n.key && n.url) return titledLink(n.key, n.name, n.url);
  return n.url ? `[${n.name.replace(/\[/g, '(').replace(/\]/g, ')')}](${n.url})` : n.name;
}
