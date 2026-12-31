/**
 * The card the hub's pulse opens (VAN-5067 point 4): the numbers of the top
 * bar, today against yesterday, what the day added up to, and what just
 * happened. The whole hub's part is one read each process keeps for a few
 * seconds, so a room of people opening the card costs one. What a reader
 * may open is asked for the few things it names alone; everything else is a
 * line with no name (VAN-3081).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { dayOf, dayStart, timeZone } from '../day.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { blended, reachOf, visibleWhere } from '../tracking/access.ts';
import { itemHref } from '../web/item-href.ts';
import { hubPulse } from './hub-pulse.ts';
import { HALF_HOURS, type PulseCard, type PulseLine } from './model.ts';

/** How long one process keeps the whole hub's part. */
const KEEP_MS = 10_000;
/** The lines the card shows. */
const LINES = 4;
/** How many of the newest events the lines are looked for in: the feed's end, never a search of it. */
const FEED_END = 600;

/** A line before anyone's access is asked: what it names, for the hub alone. */
interface Happened {
  readonly at: Date;
  readonly what: PulseLine['what'];
  readonly builder: boolean;
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly slug: string;
  readonly workspaceId: string;
}

type Whole = Omit<PulseCard, 'just'> & { readonly just: readonly Happened[] };

/** The newest work shipped and started, one line an item, read from the end of the feed. */
async function workJustNow(db: Db, orgId: string): Promise<Happened[]> {
  return db.query<Happened>(
    `select at, what, builder, id, key, title, slug, "workspaceId" from (
       select distinct on (i.id) e.position, e.at, case e.type when 'moved' then 'shipped' else 'started' end as what,
              e.type = 'claimed' or e.agent_id is not null or e.run is not null as builder,
              i.id, i.key, i.title, w.slug, w.id as "workspaceId"
         from (select position, at, type, item_id, agent_id, run, data from item_events where org_id = $1 order by position desc limit $2) e
         join items i on i.id = e.item_id join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
        where e.at > now() - interval '1 day' and coalesce(k.root, '') <> all($3::text[])
          and ((e.type = 'moved' and e.data ->> 'class' = 'done') or (e.type = 'claimed' and coalesce(e.data ->> 'agentId', '') <> ''))
        order by i.id, e.position desc) x
     order by position desc limit $4`,
    [orgId, FEED_END, [...NOT_WORK], LINES],
  );
}

const decidedJustNow = (db: Db, orgId: string): Promise<Happened[]> =>
  db.query<Happened>(
    `select d.accepted_at as at, 'decided' as what, d.accepted_via is not null as builder, d.id, r.prefix || '-' || lpad(d.number::text, 4, '0') as key, d.title, w.slug, w.id as "workspaceId"
       from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id
      where d.org_id = $1 and d.status = 'accepted' and d.accepted_at > now() - interval '1 day' order by d.accepted_at desc limit $2`,
    [orgId, LINES],
  );

/** Each day's events by the half hour of the hub's clock. */
async function halfHours(db: Db, orgId: string, today: string, yesterday: string, now: Date): Promise<Pick<PulseCard, 'today' | 'yesterday'>> {
  const rows = await db.query<{ day: string; half: number; events: number }>(
    `select to_char(t, 'YYYY-MM-DD') as day, (extract(hour from t) * 2 + floor(extract(minute from t) / 30))::int as half, sum(events)::int as events
       from (select minute at time zone $2 as t, events from hub_pulse where org_id = $1 and minute >= $3 and minute <= $4) m group by 1, 2`,
    [orgId, timeZone(), dayStart(dayStart(now).getTime() - 1), now],
  );
  const of = (day: string): number[] => {
    const out = Array.from({ length: HALF_HOURS }, () => 0);
    for (const r of rows) if (r.day === day) out[r.half] = r.events;
    return out;
  };
  const at = await db.query<{ half: number }>('select (extract(hour from t) * 2 + floor(extract(minute from t) / 30))::int as half from (select $1::timestamptz at time zone $2 as t) n', [now, timeZone()]);
  return { today: of(today).slice(0, (at[0]?.half ?? 0) + 1), yesterday: of(yesterday) };
}

async function wholeHub(ctx: AppContext, orgId: string): Promise<Whole> {
  const now = new Date();
  const start = dayStart(now);
  const today = dayOf(now);
  const [said, facts, decided, work, records] = await Promise.all([
    hubPulse(ctx).now(orgId),
    ctx.dbRead.query<{ fact: string; n: number }>("select fact, count(*)::int as n from work_facts where org_id = $1 and day = $2::date and fact in ('shipped', 'ask') group by fact", [orgId, today]),
    ctx.dbRead.query<{ n: number }>("select count(*)::int as n from decisions where org_id = $1 and status = 'accepted' and accepted_at >= $2", [orgId, start]),
    workJustNow(ctx.dbRead, orgId),
    decidedJustNow(ctx.dbRead, orgId),
  ]);
  const n = (fact: string): number => facts.find((f) => f.fact === fact)?.n ?? 0;
  return {
    now: said,
    // Read after the pulse, where its minutes were just summed, so a copy a moment behind never shows a shorter day.
    ...(await halfHours(ctx.db, orgId, today, dayOf(start.getTime() - 1), now)),
    done: { shipped: n('shipped'), decided: decided[0]?.n ?? 0, answered: n('ask') },
    just: [...work, ...records].sort((a, b) => +b.at - +a.at).slice(0, LINES),
  };
}

const kept = new WeakMap<Db, Map<string, { readonly at: number; readonly whole: Promise<Whole> }>>();

function whole(ctx: AppContext, orgId: string): Promise<Whole> {
  let orgs = kept.get(ctx.db);
  if (!orgs) kept.set(ctx.db, (orgs = new Map()));
  const had = orgs.get(orgId);
  if (had && Date.now() - had.at < KEEP_MS) return had.whole;
  const read = wholeHub(ctx, orgId);
  orgs.set(orgId, { at: Date.now(), whole: read });
  // A read that failed is nobody's answer for the next few seconds.
  read.catch(() => orgs.delete(orgId));
  return read;
}

/** The card as one reader may see it. */
export async function pulseCard(ctx: AppContext, p: Principal): Promise<PulseCard> {
  const w = await whole(ctx, p.orgId);
  const reach = blended(await reachOf(ctx, p));
  const sees = visibleWhere(reach, 2);
  const items = w.just.filter((h) => h.what !== 'decided').map((h) => h.id);
  const open = new Set(items.length ? (await ctx.dbRead.query<{ id: string }>(`select i.id from items i where i.id = any($1::text[]) and ${sees.sql}`, [items, ...sees.params])).map((r) => r.id) : []);
  const line = (h: Happened): PulseLine => {
    const said = { at: h.at.toISOString(), what: h.what, builder: h.builder };
    const decided = h.what === 'decided';
    if (decided ? !reach.roles.has(h.workspaceId) : !open.has(h.id)) return said;
    return { ...said, thing: { key: h.key, title: h.title, href: decided ? `/w/${encodeURIComponent(h.slug)}/decisions/${encodeURIComponent(h.key)}` : itemHref(h.slug, h.key) } };
  };
  return { ...w, just: w.just.map(line) };
}
