/**
 * What a row of work says about starting it (VAN-5084), for a page of rows
 * in one read: where each stands, what a blocked one comes after, how much
 * a ready one frees, and whether a builder takes it from the reader. A
 * blocked row names the root of what is in its way, the work with nothing
 * in its own way, so a person goes straight to what to start first. Work
 * the reader may not see is said, never named.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from './access.ts';
import { ASKED, DATE_WAIT, UNAPPROVED, waitsSql, type Readiness } from './facts.ts';
import { READINESS_SQL } from './item-facts.ts';
import { OFF_THE_LIST } from '../web/off-the-list.ts';
import { goesHolding, handsOut } from './go.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { startsAt } from './start-asks.ts';

/** One thing a blocked row comes after: an item by its key where the reader may see it, else its words. */
export interface After {
  readonly text: string;
  readonly key?: string;
  /** The slug of the space that holds the item, for a link to its page. */
  readonly workspace?: string;
  readonly title?: string;
}

export interface StartRow {
  readonly stands: Readiness;
  /** The roots of what is in a blocked row's way. */
  readonly after: readonly After[];
  /** The day it starts, while it waits on that day. */
  readonly day?: string;
  /** How many open items wait on a ready row and on nothing else open. */
  readonly frees: number;
  /** A builder takes it, and the reader may hand it out. */
  readonly builds: boolean;
  /** Their press asks someone who may start builders there (VAN-2045). */
  readonly asks?: true;
  /** What holds a started row in line, where the reader may see it: the running plan that started it, or the item above it a person started. */
  readonly line?: { readonly key: string; readonly title: string; readonly workspace: string };
}

/** What a wait on something that is no item reads as. */
function wordsOf(target: string, name: string): string {
  if (target.startsWith('ticket:')) return target.split(':').slice(2).join(':') || 'a ticket';
  if (target.startsWith('run:')) return 'a run';
  if (target.startsWith('conflict:')) return 'a clash of records';
  return name;
}

/** Each row's start facts, by key. */
export async function startRows(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Map<string, StartRow>> {
  if (!keys.length) return new Map();
  const [reach, may] = await Promise.all([reachOf(ctx, p), startsAt(ctx, p)]);
  const rows = await ctx.dbRead.query<{ id: string; key: string; workspace_id: string; slug: string; root: string | null; stands: Readiness; day: string | null; asked: boolean; mine: boolean; gate: boolean }>(
    `select i.id, i.key, i.workspace_id, (select w.slug from workspaces w where w.id = i.workspace_id) as slug, k.root, ${READINESS_SQL} as stands, case when ${DATE_WAIT} then i.labels ->> 'start' end as day,
            ${ASKED} as asked, i.questions @> $3::jsonb as mine, ${UNAPPROVED} as gate
       from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = any($2::text[])`,
    [p.orgId, [...keys], JSON.stringify([{ to: [{ kind: 'user', id: p.userId }] }])],
  );
  const idsOf = (stands: Readiness): string[] => rows.filter((r) => r.stands === stands).map((r) => r.id);
  const [blocked, ready] = [idsOf('blocked'), idsOf('ready')];
  const vis = visibleWhere(reach, 2);
  // Every open wait under a blocked row, followed down; a wait pair is read once, so a loop of waits ends.
  const ends = blocked.length
    ? await ctx.dbRead.query<{ item_id: string; target: string; name: string; key: string | null; title: string | null; workspace: string | null; visible: boolean | null }>(
        `with recursive way (item_id, target) as (
           select l.item_id, l.target from ${WAIT_LINKS} l where l.item_id = any($1::text[]) and ${OPEN_WAIT}
           union
           select way.item_id, l.target from way join ${WAIT_LINKS} l on l.item_id = way.target where ${OPEN_WAIT}
         ), named as (select l.item_id, l.target, ${WAIT_NAME} as name from way l)
         select n.item_id, n.target, n.name, i.key, i.title, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace, (${vis.sql}) as visible
           from named n left join items i on i.id = n.target
          where not exists (select 1 from ${WAIT_LINKS} l where l.item_id = n.target and ${OPEN_WAIT})
          order by n.name`,
        [blocked, ...vis.params],
      )
    : [];
  // What a start frees is work: a plan waits on nothing a person starts.
  const frees = ready.length
    ? await ctx.dbRead.query<{ id: string; n: number }>(
        `select t.id, count(*)::int as n from items t join item_links l0 on l0.rel = 'waits-on' and l0.target = t.id join items i on i.id = l0.item_id join item_kinds ik on ik.id = i.kind_id
          where t.id = any($1::text[]) and i.class not in ('done', 'parked') and coalesce(ik.root, '') <> all($2::text[]) and not ${waitsSql('t.id')} group by t.id`,
        [ready, [...OFF_THE_LIST]],
      )
    : [];
  const freed = new Map(frees.map((f) => [f.id, Number(f.n)]));
  // A row in line names what started it: the running plan of its go, or the item above it whose go holds it; its own go alone names nothing more.
  const moving = idsOf('moving');
  const lines = moving.length
    ? await ctx.dbRead.query<{ item_id: string; key: string; title: string; workspace: string }>(
        `select m.id as item_id, i.key, i.title, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace
           from items m
           join lateral (select coalesce(h.go ->> 'plan', case when h.id <> m.id then h.id end) as id from items h where h.id in ${goesHolding('m.id')} order by h.id = m.id desc limit 1) hold on hold.id is not null
           join items i on i.id = hold.id
          where m.id = any($1::text[]) and coalesce((select f.held from item_facts f where f.item_id = m.id), true) and (${vis.sql})`,
        [moving, ...vis.params],
      )
    : [];
  const inLine = new Map(lines.map((l) => [l.item_id, { key: l.key, title: l.title, workspace: l.workspace }]));
  return new Map(
    rows.map((r) => {
      const after = ends
        .filter((e) => e.item_id === r.id)
        .map((e): After => (e.key === null ? { text: wordsOf(e.target, e.name) } : e.visible && e.workspace ? { text: e.key, key: e.key, workspace: e.workspace, ...(e.title ? { title: e.title } : {}) } : { text: 'other work' }));
      // Work the reader may not see is said once, however much of it there is.
      const waits = after.filter((a, i) => after.findIndex((b) => b.text === a.text) === i);
      // A question open on it, or the approval it has not had, is in its way too, and is given on its own page.
      const own = r.stands !== 'blocked' ? undefined : r.asked ? (r.mine ? 'your answer' : 'an answer') : r.gate ? 'its approval' : undefined;
      const said: After[] = own ? [{ text: own, key: r.key, workspace: r.slug }, ...waits] : waits;
      const builds = handsOut(p, reach.roles.get(r.workspace_id), r.root);
      const line = inLine.get(r.id);
      return [r.key, { stands: r.stands, after: said, ...(r.day ? { day: r.day } : {}), frees: freed.get(r.id) ?? 0, builds, ...(builds && !may(r.workspace_id) ? { asks: true as const } : {}), ...(line ? { line } : {}) }];
    }),
  );
}
