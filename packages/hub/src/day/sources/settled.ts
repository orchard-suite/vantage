/**
 * The asks a person settled in their day: each one spans from when it came
 * to them to when they settled it, so the asks lane shows how long work
 * waited on them as well as what still waits. A question they answered
 * came when it was asked of them; an approval or a decline came when the
 * item reached the state it waited in; a record they approved came with
 * the revision they approved. Where an agent took the item up after, the
 * ask names that run: what the person's yes started. Read from the hub's
 * own history, so Today draws it before the person's tools answer.
 */
import type { Activity, DaySource, Settled } from '../activity.ts';
import { itemHref } from '../../web/item-href.ts';
import { runHref } from '../../floor/words.ts';
import { actorRows } from '../../models/actor-events.ts';

/** The most settled asks one day reads. */
const SETTLED = 120;

interface Row {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly slug: string;
  readonly came: Date;
  readonly at: Date;
  readonly how: Settled;
  readonly took_at?: Date | null;
  readonly took_run?: string | null;
}

export const settledSource: DaySource = {
  name: 'settled',
  live: false,
  kinds: ['asked'],
  async read(ctx, p, w) {
    // The person's own answers and moves of the day come from the kept rows, then the log is read by position alone (VAN-3122).
    // A move counts when it settled what waited on them: an approval, or a proposal declined, after someone else moved it there.
    const items = await ctx.dbRead.query<Row>(
      `select e.id, i.key, i.title, ws.slug, coalesce(q.at, prev.at, i.created_at) as came, e.at,
              case when e.type = 'answered' then 'answered' when e.data ->> 'to' = 'declined' then 'declined' else 'approved' end as how,
              t.at as took_at, t.run as took_run
         from (select a.position, a.at from ${actorRows('$1', '$4')} a where a.at >= $2 and a.at < $3 and a.type in ('answered', 'moved')) mine
         join item_events e on e.position = mine.position and e.at = mine.at
         join items i on i.id = e.item_id
         join workspaces ws on ws.id = i.workspace_id and ws.disabled_at is null
         left join lateral (select x.at from item_events x where x.item_id = i.id and x.type = 'asked' and x.data ->> 'id' = e.data ->> 'asked' limit 1) q on e.type = 'answered'
         left join lateral (select x.at, x.actor_id from item_events x where x.item_id = i.id and x.position < e.position and x.type = 'moved' order by x.position desc limit 1) prev on e.type = 'moved'
         left join lateral (select x.at, x.data ->> 'run' as run from item_events x where x.item_id = i.id and x.type = 'claimed' and x.position > e.position and x.at < $3 and coalesce(x.data ->> 'agentId', '') <> '' order by x.position limit 1) t on coalesce(e.data ->> 'to', '') <> 'declined'
        where (e.type = 'answered' or e.data ->> 'grade' = 'approved' or e.data ->> 'to' = 'declined')
          and (e.type = 'answered' or coalesce(prev.actor_id, '') <> $4)
        order by e.at limit $5`,
      [p.orgId, w.start, w.end, p.userId, SETTLED],
    );
    const records = await ctx.dbRead.query<Row>(
      `select a.decision_id as id, r.prefix || '-' || lpad(d.number::text, 4, '0') as key, d.title, ws.slug, coalesce(v.created_at, d.created_at) as came, a.at, 'approved' as how
         from decision_approvals a
         join decisions d on d.id = a.decision_id and d.org_id = $1
         join decision_registries r on r.id = d.registry_id
         join workspaces ws on ws.id = r.workspace_id and ws.disabled_at is null
         left join decision_revisions v on v.id = a.revision_id
        where a.user_id = $2 and a.at >= $3 and a.at < $4
        order by a.at limit $5`,
      [p.orgId, p.userId, w.start, w.end, SETTLED],
    );
    const of = (r: Row, lane: NonNullable<Activity['lane']>, href: string): Activity => ({ id: `settled:${r.id}`, kind: 'asked', at: r.came.toISOString(), end: r.at.toISOString(), title: r.title, who: [], key: r.key, href, lane, settled: r.how, ...(r.took_at ? { started: { at: r.took_at.toISOString(), key: r.key, href: r.took_run ? runHref(r.took_run) : href } } : {}) });
    return {
      activity: [
        ...items.map((r) => of(r, r.how === 'answered' ? 'answer' : 'approve', itemHref(r.slug, r.key))),
        ...records.map((r) => of(r, 'decide', `/w/${encodeURIComponent(r.slug)}/decisions/${encodeURIComponent(r.key)}`)),
      ],
    };
  },
};
