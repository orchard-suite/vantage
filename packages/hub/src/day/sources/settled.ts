/**
 * The asks a person settled in their day: each one spans from when it came
 * to them to when they settled it, so the asks lane shows how long work
 * waited on them as well as what still waits. A question they answered
 * came when it was asked of them; an approval or a decline came when the
 * item reached the state it waited in; a record they approved came with
 * the revision they approved. Read from the hub's own history, so Today
 * draws it before the person's tools answer.
 */
import type { Activity, DaySource, Settled } from '../activity.ts';
import { itemHref } from '../../web/item-href.ts';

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
}

export const settledSource: DaySource = {
  name: 'settled',
  live: false,
  kinds: ['asked'],
  async read(ctx, p, w) {
    // Read by item (VAN-3122): the items touched since the day began, then each one's settling event in it by the person.
    // A move counts when it settled what waited on them: an approval, or a proposal declined, after someone else moved it there.
    const items = await ctx.dbRead.query<Row>(
      `select e.id, i.key, i.title, ws.slug, coalesce(q.at, prev.at, i.created_at) as came, e.at,
              case when e.type = 'answered' then 'answered' when e.data ->> 'to' = 'declined' then 'declined' else 'approved' end as how
         from items i
         join workspaces ws on ws.id = i.workspace_id and ws.disabled_at is null
         join lateral (
           select x.id, x.at, x.type, x.data, x.position from item_events x
            where x.item_id = i.id and x.at >= $2 and x.at < $3 and x.actor_id = $4
              and (x.type = 'answered' or (x.type = 'moved' and (x.data ->> 'grade' = 'approved' or x.data ->> 'to' = 'declined')))
            order by x.position limit 20
         ) e on true
         left join lateral (select x.at from item_events x where x.item_id = i.id and x.type = 'asked' and x.data ->> 'id' = e.data ->> 'asked' limit 1) q on e.type = 'answered'
         left join lateral (select x.at, x.actor_id from item_events x where x.item_id = i.id and x.position < e.position and x.type = 'moved' order by x.position desc limit 1) prev on e.type = 'moved'
        where i.org_id = $1 and i.updated_at >= $2 and (e.type = 'answered' or coalesce(prev.actor_id, '') <> $4)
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
    const of = (r: Row, lane: NonNullable<Activity['lane']>, href: string): Activity => ({ id: `settled:${r.id}`, kind: 'asked', at: r.came.toISOString(), end: r.at.toISOString(), title: r.title, who: [], key: r.key, href, lane, settled: r.how });
    return {
      activity: [
        ...items.map((r) => of(r, r.how === 'answered' ? 'answer' : 'approve', itemHref(r.slug, r.key))),
        ...records.map((r) => of(r, 'decide', `/w/${encodeURIComponent(r.slug)}/decisions/${encodeURIComponent(r.key)}`)),
      ],
    };
  },
};
