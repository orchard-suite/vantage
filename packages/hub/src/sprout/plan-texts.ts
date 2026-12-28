/**
 * What a refresh of a plan is handed before it reads a line of code
 * (VAN-3211): every open item's own words, what each stands on and beside,
 * and the open work around them that the plan does not hold. The items are
 * read together, so a cause behind several of them shows, and handing them
 * over once costs a fraction of a call for each. The whole is held to a
 * size: past it an item is a line, and the agent reads it itself.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { findItem, reachOf, visibleWhere } from '../tracking/access.ts';
import { stateOf } from '../tracking/kinds.ts';
import { bodyOf, notes } from '../tracking/read.ts';
import { relatedOf } from '../tracking/related.ts';

/** The most characters of one item's description, of one of its notes, and of all of them together. */
const BODY_MAX = 6_000;
const NOTE_MAX = 700;
const WHOLE_MAX = 90_000;
/** How many of an item's newest notes are handed over, and how many entries of one kind of link. */
const NOTES = 2;
const LINKS = 8;
/** How many open items around the plan are listed. */
const AROUND = 60;
/** How many items are read at once. */
const AT_ONCE = 6;

const cut = (text: string, max: number, more: string): string => (text.length <= max ? text : `${text.slice(0, max).trimEnd()}\n[cut here; the rest: ${more}]`);

/** One item as the refresh reads it: where it stands, when it was written, what holds it and what it holds, its description, and its last notes. */
async function itemText(ctx: AppContext, p: Principal, key: string, written: string | undefined): Promise<string> {
  const f = await findItem(ctx, p, key);
  const s = f.item;
  const [near, body, said] = await Promise.all([relatedOf(ctx, p, f, LINKS), bodyOf(ctx, s), s.notes ? notes(ctx, f, { limit: NOTES }) : undefined]);
  const labels = ['type', 'priority', 'size', 'feature'].flatMap((l) => (s.labels[l] === undefined || s.labels[l] === null ? [] : [`${l} ${s.labels[l]}`]));
  const links = near.links.map((g) => `${g.label}: ${g.targets.slice(0, LINKS).map((t) => `${t.text}${t.title ? ` (${t.title}${t.state ? `; ${t.state.text}` : ''})` : ''}`).join('; ')}${g.targets.length > LINKS ? `; and ${g.targets.length - LINKS} more` : ''}`);
  return [
    `### ${s.key}: ${s.title}`,
    [stateOf(f.kind.definition, s.state)?.text ?? s.state, ...labels, ...(written ? [`last written ${written}`] : [])].join(', '),
    ...(near.chain.length ? [`Part of: ${near.chain.map((c) => `${c.key} (${c.title})`).join(', in ')}`] : []),
    ...(near.parts.length ? [`Its parts: ${near.parts.map((x) => `${x.key} (${x.title}; ${x.stateText})`).join('; ')}${near.partsTotal > near.parts.length ? `; and ${near.partsTotal - near.parts.length} more` : ''}`] : []),
    ...links,
    '',
    cut(body?.trim() || 'It has no description.', BODY_MAX, `vantage_read ${s.key}`),
    ...(said?.lines.length ? ['', `Its last notes, newest first${said.total > said.lines.length ? ` (${said.lines.length} of ${said.total})` : ''}:`, ...said.lines.map((x) => cut(x.replace(/^### /, ''), NOTE_MAX, `vantage_read ${s.key}#notes`))] : []),
  ].join('\n');
}

/** Every open item's own words, in the plan's order; the ones past the size are named, to be read one by one. */
export async function planTexts(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<{ readonly text: string; readonly unread: readonly string[] }> {
  const rows = await ctx.dbRead.query<{ key: string; at: Date }>("select i.key, max(e.at) as at from items i join item_events e on e.item_id = i.id where i.org_id = $1 and i.key = any($2::text[]) and (e.type = 'created' or (e.type = 'changed' and (e.data ? 'bodyId' or e.data ? 'title'))) group by i.key", [p.orgId, [...keys]]);
  const written = new Map(rows.map((r) => [r.key, dayOf(r.at)]));
  const out: string[] = [];
  let size = 0;
  let at = 0;
  while (at < keys.length && size < WHOLE_MAX) {
    const some = await Promise.all(keys.slice(at, at + AT_ONCE).map((k) => itemText(ctx, p, k, written.get(k))));
    out.push(...some);
    size += some.reduce((n, x) => n + x.length, 0);
    at += some.length;
  }
  return { text: out.join('\n\n'), unread: keys.slice(at) };
}

interface AroundRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly plan: string | null;
  readonly how: readonly string[];
}

/** The open work the plan does not hold that stands beside what it does: linked either way, under the same item, or on the same feature, each with how; what touches the most of the plan first. */
export async function workAround(ctx: AppContext, p: Principal, planId: string): Promise<{ readonly lines: readonly string[]; readonly more: number }> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<AroundRow & { total: number }>(
    `with held as (select id, key, parent_id, labels ->> 'feature' as feature from items where org_id = $1 and plan_id = $2 and class not in ('done', 'parked')),
          near(id, how) as (
            select l.target, h.key || case l.rel when 'waits-on' then ' waits on it' when 'part-of' then ' is part of it' else ' links to it (' || l.rel || ')' end from held h join item_links l on l.item_id = h.id
            union select l.item_id, case l.rel when 'waits-on' then 'it waits on ' when 'part-of' then 'it is part of ' else 'it links (' || l.rel || ') to ' end || h.key from held h join item_links l on l.target = h.id
            union select i.id, 'it is under the same item as ' || h.key from held h join items i on i.parent_id = h.parent_id
            union select i.id, 'it changes the same feature as ' || h.key from held h join items i on i.org_id = $1 and i.labels ->> 'feature' = h.feature)
     select i.key, i.title, i.state, pl.key as plan, array_agg(n.how order by n.how) as how, count(*) over ()::int as total
       from near n join items i on i.id = n.id join item_kinds k on k.id = i.kind_id left join items pl on pl.id = i.plan_id
      where i.org_id = $1 and i.class not in ('done', 'parked') and i.plan_id is distinct from $2 and k.root not in ('plan', 'proposal', 'goal', 'milestone', 'order') and ${vis.sql}
      group by i.id, i.key, i.title, i.state, pl.key order by count(*) desc, i.key limit ${AROUND}`,
    [p.orgId, planId, ...vis.params],
  );
  const how = (r: AroundRow): string => `${r.how.slice(0, 4).join('; ')}${r.how.length > 4 ? `; and ${r.how.length - 4} more ties` : ''}`;
  return { lines: rows.map((r) => `- ${r.key}: ${r.title} (${r.state}${r.plan ? `, in ${r.plan}` : ', in no plan'}): ${how(r)}`), more: (rows[0]?.total ?? 0) - rows.length };
}
